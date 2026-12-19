import test from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/db/migrate.js';

function createFakePool({ failOn = null } = {}) {
  const calls = [];
  const appliedVersions = new Set();
  let released = false;
  let failMatches = 0;

  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql).trim(), params });

      if (failOn && String(sql).includes(failOn)) {
        failMatches++;
        if (failMatches === 2) throw new Error('simulated migration failure');
      }
      if (String(sql).startsWith('SELECT 1 FROM schema_migrations')) {
        return { rowCount: appliedVersions.has(params[0]) ? 1 : 0, rows: [] };
      }
      if (String(sql).startsWith('INSERT INTO schema_migrations')) {
        appliedVersions.add(params[0]);
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {
      released = true;
    }
  };

  return {
    calls,
    appliedVersions,
    get released() { return released; },
    pool: { async connect() { return client; } }
  };
}

test('migration runner serializes and applies ordered migrations exactly once', async () => {
  const fake = createFakePool();

  const first = await runMigrations(fake.pool);
  assert.deepEqual(first, { success: true });
  assert.deepEqual([...fake.appliedVersions], [
    '001_initial_schema',
    '002_support_conversations',
    '003_durable_workflow_states',
    '004_durable_broadcast_jobs',
    '005_scoped_workflow_states',
    '006_support_outbox',
    '007_admin_audit_logs',
    '008_admin_roles'
  ]);
  assert.equal(fake.released, true);

  const sqlCalls = fake.calls.map((call) => call.sql);
  const beginIndex = sqlCalls.indexOf('BEGIN');
  const lockIndex = sqlCalls.findIndex((sql) => sql.includes('pg_advisory_xact_lock'));
  const schemaIndex = sqlCalls.findIndex((sql) => sql.includes('CREATE TABLE IF NOT EXISTS faculties'));
  const workflowVersionInsertIndex = fake.calls.findIndex((call) =>
    call.sql.startsWith('INSERT INTO schema_migrations') && call.params[0] === '003_durable_workflow_states'
  );
  const commitIndex = sqlCalls.indexOf('COMMIT');

  assert.ok(beginIndex >= 0);
  assert.ok(lockIndex > beginIndex);
  assert.ok(schemaIndex > lockIndex);
  assert.ok(workflowVersionInsertIndex > schemaIndex);
  assert.ok(commitIndex > workflowVersionInsertIndex);

  const firstMigrationExecutions = sqlCalls.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS faculties')).length;
  const supportSchemaExecutions = sqlCalls.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS support_conversations')).length;
  const workflowSchemaExecutions = sqlCalls.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS user_workflow_states')).length;
  const broadcastSchemaExecutions = sqlCalls.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS broadcast_jobs')).length;
  const scopedStateMigration = sqlCalls.some((sql) => sql.includes('ADD CONSTRAINT user_workflow_states_pkey PRIMARY KEY (user_id, scope)'));
  const supportOutboxExecutions = sqlCalls.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS support_outbox')).length;
  const adminAuditExecutions = sqlCalls.filter((sql) => sql.includes('CREATE TABLE IF NOT EXISTS admin_audit_logs')).length;
  assert.equal(firstMigrationExecutions, 1);
  // The initial schema contains these tables for fresh installs, and migration 002
  // repeats the idempotent DDL to upgrade databases created before support was added.
  assert.equal(supportSchemaExecutions, 2);
  assert.equal(workflowSchemaExecutions, 1);
  assert.equal(broadcastSchemaExecutions, 1);
  assert.equal(scopedStateMigration, true);
  assert.equal(supportOutboxExecutions, 1);
  assert.equal(adminAuditExecutions, 1);
  assert.ok(sqlCalls.some((sql) => sql.includes('admins_role_allowed_check')));
});

test('migration runner skips already applied versions', async () => {
  const fake = createFakePool();
  fake.appliedVersions.add('001_initial_schema');
  fake.appliedVersions.add('002_support_conversations');
  fake.appliedVersions.add('003_durable_workflow_states');
  fake.appliedVersions.add('004_durable_broadcast_jobs');
  fake.appliedVersions.add('005_scoped_workflow_states');
  fake.appliedVersions.add('006_support_outbox');
  fake.appliedVersions.add('007_admin_audit_logs');
  fake.appliedVersions.add('008_admin_roles');

  const result = await runMigrations(fake.pool);
  assert.deepEqual(result, { success: true });
  assert.equal(fake.calls.some((call) => call.sql.includes('CREATE TABLE IF NOT EXISTS faculties')), false);
  assert.equal(fake.calls.some((call) => call.sql.includes('CREATE TABLE IF NOT EXISTS support_conversations')), false);
  assert.ok(fake.calls.some((call) => call.sql === 'COMMIT'));
});

test('migration runner rolls back and releases the client after a migration failure', async () => {
  const fake = createFakePool({ failOn: 'CREATE TABLE IF NOT EXISTS support_conversations' });

  await assert.rejects(() => runMigrations(fake.pool), /simulated migration failure/);
  assert.ok(fake.calls.some((call) => call.sql === 'ROLLBACK'));
  assert.equal(fake.released, true);
});
