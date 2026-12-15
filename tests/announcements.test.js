import test from 'node:test';
import assert from 'node:assert/strict';
import { getActiveAnnouncements } from '../src/db/queries/announcements.js';

function fakePool(rows = []) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      return { rows, rowCount: rows.length };
    }
  };
}

test('active announcements are restricted to all-audience and the requested audience', async () => {
  const pool = fakePool([{ id: 1, target_audience: 'all' }, { id: 2, target_audience: 'pediatriya' }]);
  const result = await getActiveAnnouncements(10, 'pediatriya', pool);
  assert.equal(result.length, 2);
  assert.match(pool.calls[0].sql, /target_audience = 'all' OR target_audience = \$1/);
  assert.deepEqual(pool.calls[0].params, ['pediatriya', 10]);
});

test('announcement audience and result limit are validated and bounded', async () => {
  const pool = fakePool();
  await getActiveAnnouncements(500, 'Pediatriya; DROP TABLE users', pool);
  assert.deepEqual(pool.calls[0].params, ['all', 50]);
  await getActiveAnnouncements(-5, 'all', pool);
  assert.deepEqual(pool.calls[1].params, ['all', 1]);
});
