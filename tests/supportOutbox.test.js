import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enqueueSupportMessage,
  closeSupportConversationAndQueueNotification
} from '../src/db/queries/supportOutbox.js';

function createFakePool({ failOn = null } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const text = String(sql).trim();
      calls.push({ sql: text, params });
      if (failOn && text.includes(failOn)) throw new Error('simulated outbox failure');
      if (text.startsWith('INSERT INTO support_messages')) {
        return { rowCount: 1, rows: [{ id: 77 }] };
      }
      if (text.startsWith('UPDATE support_conversations')) {
        return { rowCount: 1, rows: [{ user_id: 345 }] };
      }
      if (text.startsWith('INSERT INTO support_outbox')) {
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 1, rows: [] };
    },
    release() { released = true; }
  };
  return {
    calls,
    get released() { return released; },
    pool: { async connect() { return client; } }
  };
}

const validInput = {
  conversationId: 12,
  senderRole: 'user',
  senderId: 345,
  messageText: 'Assalomu alaykum',
  deliveries: [
    {
      recipientId: 678,
      messageText: 'Yangi yordam so‘rovi',
      replyMarkup: { inline_keyboard: [] },
      fallbackRecipientIds: [679]
    }
  ]
};

test('support message and outbox deliveries are committed in one transaction', async () => {
  const fake = createFakePool();
  const result = await enqueueSupportMessage(validInput, fake.pool);

  assert.deepEqual(result, { supportMessageId: 77, queuedDeliveries: 1 });
  const sql = fake.calls.map((call) => call.sql);
  assert.equal(sql[0], 'BEGIN');
  assert.ok(sql.some((statement) => statement.startsWith('INSERT INTO support_messages')));
  assert.ok(sql.some((statement) => statement.includes('UPDATE support_conversations SET updated_at')));
  assert.ok(sql.some((statement) => statement.startsWith('INSERT INTO support_outbox')));
  assert.equal(sql.at(-1), 'COMMIT');
  assert.equal(fake.released, true);
});

test('support outbox transaction rolls back if a delivery cannot be queued', async () => {
  const fake = createFakePool({ failOn: 'INSERT INTO support_outbox' });
  await assert.rejects(() => enqueueSupportMessage(validInput, fake.pool), /simulated outbox failure/);
  assert.ok(fake.calls.some((call) => call.sql === 'ROLLBACK'));
  assert.equal(fake.released, true);
});

test('support outbox rejects invalid roles, recipients, and oversized messages before opening a connection', async () => {
  const fake = createFakePool();
  await assert.rejects(
    () => enqueueSupportMessage({ ...validInput, senderRole: 'system' }, fake.pool),
    /yuboruvchi turi/
  );
  await assert.rejects(
    () => enqueueSupportMessage({ ...validInput, deliveries: [] }, fake.pool),
    /kamida bitta qabul qiluvchi/
  );
  await assert.rejects(
    () => enqueueSupportMessage({ ...validInput, messageText: 'x'.repeat(3501) }, fake.pool),
    /3500/
  );
  assert.equal(fake.calls.length, 0);
  assert.equal(fake.released, false);
});

test('closing a support conversation and queuing its notification are atomic', async () => {
  const fake = createFakePool();
  const result = await closeSupportConversationAndQueueNotification(
    12,
    'Suhbat yakunlandi.',
    fake.pool
  );

  assert.deepEqual(result, { userId: 345 });
  const sql = fake.calls.map((call) => call.sql);
  assert.equal(sql[0], 'BEGIN');
  assert.ok(sql.some((statement) => statement.startsWith('UPDATE support_conversations')));
  assert.ok(sql.some((statement) => statement.startsWith('DELETE FROM user_workflow_states')));
  assert.ok(sql.some((statement) => statement.startsWith('INSERT INTO support_outbox')));
  assert.equal(sql.at(-1), 'COMMIT');
  assert.equal(fake.released, true);
});

test('permanent failure queues fallback administrator recipients atomically', async () => {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = String(sql).trim();
      calls.push({ sql: statement, params });
      if (statement.startsWith('SELECT conversation_id')) {
        return {
          rowCount: 1,
          rows: [{
            conversation_id: 12,
            support_message_id: 77,
            message_text: 'Yangi murojaat',
            parse_mode: null,
            reply_markup: { inline_keyboard: [] },
            fallback_recipient_ids: [678, 679]
          }]
        };
      }
      if (statement.startsWith('INSERT INTO support_outbox')) return { rowCount: 1, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() { released = true; }
  };
  const pool = { async connect() { return client; } };

  const result = await (await import('../src/db/queries/supportOutbox.js'))
    .markSupportDeliveryFailed(99, 'bot was blocked', pool);

  assert.deepEqual(result, { failed: true, fallbackQueued: 2 });
  assert.equal(calls[0].sql, 'BEGIN');
  assert.ok(calls.some((call) => call.sql.startsWith('UPDATE support_outbox')));
  assert.equal(calls.filter((call) => call.sql.startsWith('INSERT INTO support_outbox')).length, 2);
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.equal(released, true);
});


test('administrator support replies are audited with the outbox transaction', async () => {
  const fake = createFakePool();
  await enqueueSupportMessage({
    ...validInput,
    senderRole: 'admin',
    senderId: 678,
    actorId: 678
  }, fake.pool);
  const sql = fake.calls.map(call => call.sql);
  assert.ok(sql.some(statement => statement.includes('INSERT INTO admin_audit_logs')));
  assert.equal(sql.at(-1), 'COMMIT');
});

test('support conversation closure audit failure rolls back closure and notification', async () => {
  const fake = createFakePool({ failOn: 'INSERT INTO admin_audit_logs' });
  await assert.rejects(() => closeSupportConversationAndQueueNotification(
    12, 'Suhbat yakunlandi.', 678, fake.pool
  ), /simulated outbox failure/);
  const sql = fake.calls.map(call => call.sql);
  assert.ok(sql.some(statement => statement.startsWith('UPDATE support_conversations')));
  assert.ok(sql.some(statement => statement.startsWith('INSERT INTO support_outbox')));
  assert.equal(sql.at(-1), 'ROLLBACK');
});
