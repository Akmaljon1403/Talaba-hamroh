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
