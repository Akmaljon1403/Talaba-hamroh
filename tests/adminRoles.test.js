import test from 'node:test';
import assert from 'node:assert/strict';
import { grantAdminRole, revokeAdminRole, getSupportNotificationAdminIds } from '../src/db/queries/admins.js';

function fakePool({ failAudit = false, deleteRowCount = 1 } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = String(sql).trim();
      calls.push({ statement, params });
      if (failAudit && statement.includes('INSERT INTO admin_audit_logs')) {
        throw new Error('simulated audit insert failure');
      }
      if (statement.startsWith('DELETE FROM admins')) {
        return { rowCount: deleteRowCount, rows: deleteRowCount ? [{ telegram_id: params[0] }] : [] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() { released = true; }
  };
  return { calls, get released() { return released; }, pool: { async connect() { return client; } } };
}

test('grantAdminRole writes role and audit event in one transaction', async () => {
  const fake = fakePool();
  const result = await grantAdminRole({
    actorId: 123456701,
    targetId: 123456702,
    role: 'moderator',
    fullName: 'Test Moderator'
  }, fake.pool);
  assert.deepEqual(result, { telegramId: 123456702, role: 'moderator' });
  assert.equal(fake.calls[0].statement, 'BEGIN');
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO admins')));
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO admin_audit_logs')));
  assert.equal(fake.calls.at(-1).statement, 'COMMIT');
  assert.equal(fake.released, true);
});

test('grantAdminRole rolls back if its audit event cannot be written', async () => {
  const fake = fakePool({ failAudit: true });
  await assert.rejects(() => grantAdminRole({
    actorId: 123456701, targetId: 123456703, role: 'admin'
  }, fake.pool), /simulated audit insert failure/);
  assert.equal(fake.calls.at(-1).statement, 'ROLLBACK');
  assert.equal(fake.released, true);
});

test('grantAdminRole rejects unsupported roles before opening a connection', async () => {
  const fake = fakePool();
  await assert.rejects(() => grantAdminRole({
    actorId: 123456701, targetId: 123456704, role: 'super_admin'
  }, fake.pool), /Ruxsat etilmagan administrator roli/);
  assert.equal(fake.calls.length, 0);
});

test('revokeAdminRole records the revocation transactionally', async () => {
  const fake = fakePool();
  const result = await revokeAdminRole({ actorId: 123456701, targetId: 123456705 }, fake.pool);
  assert.deepEqual(result, { revoked: true, telegramId: 123456705 });
  assert.ok(fake.calls.some(call => call.statement.includes('DELETE FROM admins')));
  assert.ok(fake.calls.some(call => call.statement.includes('UPDATE support_conversations')));
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO admin_audit_logs')));
  assert.equal(fake.calls.at(-1).statement, 'COMMIT');
});

test('revokeAdminRole does not audit a missing administrator', async () => {
  const fake = fakePool({ deleteRowCount: 0 });
  const result = await revokeAdminRole({ actorId: 123456701, targetId: 123456706 }, fake.pool);
  assert.deepEqual(result, { revoked: false });
  assert.equal(fake.calls.some(call => call.statement.includes('INSERT INTO admin_audit_logs')), false);
  assert.equal(fake.calls.at(-1).statement, 'ROLLBACK');
});


test('support notifications exclude viewer roles but include admins and moderators', () => {
  const ids = getSupportNotificationAdminIds(
    [123456700, 123456701],
    new Map([
      [123456702, 'admin'],
      [123456703, 'moderator'],
      [123456704, 'viewer'],
      [123456705, 'super_admin']
    ])
  );
  assert.deepEqual(ids, [123456700, 123456701, 123456702, 123456703]);
});

test('support notification recipients are deduplicated and invalid bootstrap IDs are ignored', () => {
  const ids = getSupportNotificationAdminIds(
    [123456700, '123456700', -1],
    new Map([[123456701, 'admin']])
  );
  assert.deepEqual(ids, [123456700, 123456701]);
});
