import test from 'node:test';
import assert from 'node:assert/strict';
import { getBooksByCoursePage } from '../src/db/queries/books.js';

function fakePool(total = 19) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes('COUNT(*)')) {
        return { rows: [{ total }], rowCount: 1 };
      }
      return { rows: [{ id: params[2] + 1, title: 'Book' }], rowCount: 1 };
    }
  };
}

test('course book pagination returns bounded pages and stable ordering', async () => {
  const pool = fakePool(19);
  const result = await getBooksByCoursePage(3, 2, pool);
  assert.deepEqual(
    { total: result.total, page: result.page, totalPages: result.totalPages, pageSize: result.pageSize },
    { total: 19, page: 2, totalPages: 3, pageSize: 8 }
  );
  assert.deepEqual(pool.calls[1].params, [3, 8, 8]);
  assert.match(pool.calls[1].sql, /ORDER BY title ASC, id ASC LIMIT \$2 OFFSET \$3/);
});

test('course book pagination clamps requested pages to the available range', async () => {
  const pool = fakePool(9);
  const result = await getBooksByCoursePage(1, 99, pool);
  assert.equal(result.page, 2);
  assert.equal(result.totalPages, 2);
  assert.deepEqual(pool.calls[1].params, [1, 8, 8]);
});

test('course book pagination rejects invalid course numbers before querying', async () => {
  const pool = fakePool();
  await assert.rejects(() => getBooksByCoursePage(7, 1, pool), /1 dan 6 gacha/);
  assert.equal(pool.calls.length, 0);
});
