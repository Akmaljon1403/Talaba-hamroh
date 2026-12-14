import test from 'node:test';
import assert from 'node:assert/strict';
import { insertAdminAuditEvent } from '../src/db/queries/adminAudit.js';

function fakeClient() {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      return { rowCount: 1, rows: [] };
    }
  };
}

test('audit event inserts actor, action, target and allowlisted metadata', async () => {
  const client = fakeClient();
  await insertAdminAuditEvent(client, {
    actorId: '12345',
    action: 'broadcast.created',
    targetType: 'broadcast_job',
    targetId: 17,
    metadata: { recipient_count: 240 }
  });

  assert.equal(client.calls.length, 1);
  assert.match(client.calls[0].sql, /INSERT INTO admin_audit_logs/);
  assert.deepEqual(client.calls[0].params, [
    12345, 'broadcast.created', 'broadcast_job', '17', '{"recipient_count":240}'
  ]);
});

test('audit event rejects invalid actors and unregistered actions', async () => {
  const client = fakeClient();
  await assert.rejects(() => insertAdminAuditEvent(client, {
    actorId: 0, action: 'broadcast.created'
  }), /Telegram IDsi noto‘g‘ri/);
  await assert.rejects(() => insertAdminAuditEvent(client, {
    actorId: 123, action: 'admin.deleted'
  }), /amal turi ruxsat etilmagan/);
  assert.equal(client.calls.length, 0);
});

test('audit event rejects message-like or unknown metadata fields', async () => {
  const client = fakeClient();
  await assert.rejects(() => insertAdminAuditEvent(client, {
    actorId: 123, action: 'broadcast.created',
    metadata: { message_text: 'Do not store user or broadcast message bodies' }
  }), /metadata maydoni ruxsat etilmagan/);
  await assert.rejects(() => insertAdminAuditEvent(client, {
    actorId: 123, action: 'broadcast.created',
    metadata: { recipient_count: -1 }
  }), /metadata qiymati noto‘g‘ri/);
  assert.equal(client.calls.length, 0);
});


import { runAuditedAdminMutation } from '../src/db/queries/adminAudit.js';
import { markFeedbackReviewed } from '../src/db/queries/feedback.js';
import { resolveUnansweredQuestion } from '../src/db/queries/unanswered.js';

function transactionalFakePool({ failAudit = false } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = String(sql).trim();
      calls.push({ statement, params });
      if (failAudit && statement.includes('INSERT INTO admin_audit_logs')) throw new Error('simulated audit failure');
      if (statement.startsWith('UPDATE feedback') || statement.startsWith('UPDATE unanswered_questions')) {
        return { rowCount: 1, rows: [{ id: params[0] }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() { released = true; }
  };
  return { calls, get released() { return released; }, pool: { async connect() { return client; } } };
}

test('audited admin mutation commits the business write and audit event atomically', async () => {
  const fake = transactionalFakePool();
  const result = await runAuditedAdminMutation({
    actorId: 123456789, action: 'content.record_updated', targetType: 'book', targetId: 42,
    metadata: { entity: 'book', field: 'title' },
    mutate: async client => { await client.query('UPDATE books SET title = $1 WHERE id = $2', ['New title', 42]); return { id: 42 }; }
  }, fake.pool);
  assert.deepEqual(result, { id: 42 });
  assert.ok(fake.calls.some(call => call.statement.includes('UPDATE books')));
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO admin_audit_logs')));
  assert.equal(fake.calls.at(-1).statement, 'COMMIT');
  assert.equal(fake.released, true);
});

test('audited admin mutation rolls back the business write if audit insertion fails', async () => {
  const fake = transactionalFakePool({ failAudit: true });
  await assert.rejects(() => runAuditedAdminMutation({
    actorId: 123456789, action: 'content.record_updated', targetType: 'book', targetId: 42,
    mutate: async client => { await client.query('UPDATE books SET title = $1 WHERE id = $2', ['New title', 42]); return { id: 42 }; }
  }, fake.pool), /simulated audit failure/);
  assert.equal(fake.calls.at(-1).statement, 'ROLLBACK');
  assert.equal(fake.released, true);
});

test('feedback review is audited in the same transaction', async () => {
  const fake = transactionalFakePool();
  assert.deepEqual(await markFeedbackReviewed(9, 123456789, fake.pool), { id: 9 });
  assert.ok(fake.calls.some(call => call.statement.includes('UPDATE feedback')));
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO admin_audit_logs')));
  assert.equal(fake.calls.at(-1).statement, 'COMMIT');
});

test('unanswered resolution rolls back if its audit event fails', async () => {
  const fake = transactionalFakePool({ failAudit: true });
  await assert.rejects(() => resolveUnansweredQuestion(10, 123456789, fake.pool), /simulated audit failure/);
  assert.ok(fake.calls.some(call => call.statement.includes('UPDATE unanswered_questions')));
  assert.equal(fake.calls.at(-1).statement, 'ROLLBACK');
});
