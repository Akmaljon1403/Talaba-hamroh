import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelBroadcastJob } from '../src/db/queries/broadcastJobs.js';

function fakePool({ jobExists = true } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = String(sql).trim();
      calls.push({ statement, params });
      if (statement.startsWith('UPDATE broadcast_jobs')) {
        return { rowCount: jobExists ? 1 : 0, rows: jobExists ? [{ id: params[0] }] : [] };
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

test('broadcast cancellation atomically cancels pending recipients and commits', async () => {
  const fake = fakePool();
  const result = await cancelBroadcastJob(42, 1001, fake.pool);
  assert.deepEqual(result, { cancelled: true, id: 42, cancelledBy: 1001 });
  const sql = fake.calls.map((call) => call.statement);
  assert.equal(sql[0], 'BEGIN');
  assert.ok(sql[1].includes("status = 'cancelled'"));
  assert.ok(sql[2].includes("status = 'pending'"));
  assert.ok(sql[3].includes('INSERT INTO admin_audit_logs'));
  assert.equal(sql[4], 'COMMIT');
  assert.equal(fake.released, true);
});

test('broadcast cancellation does not change completed or missing jobs', async () => {
  const fake = fakePool({ jobExists: false });
  const result = await cancelBroadcastJob(42, 1001, fake.pool);
  assert.deepEqual(result, { cancelled: false });
  assert.equal(fake.calls.at(-1).statement, 'ROLLBACK');
  assert.equal(fake.calls.length, 3);
  assert.equal(fake.released, true);
});

test('broadcast cancellation validates identifiers before opening a transaction', async () => {
  const fake = fakePool();
  await assert.rejects(() => cancelBroadcastJob(0, 1001, fake.pool), /IDsi noto‘g‘ri/);
  await assert.rejects(() => cancelBroadcastJob(42, -1, fake.pool), /IDsi noto‘g‘ri/);
  assert.equal(fake.calls.length, 0);
  assert.equal(fake.released, false);
});
