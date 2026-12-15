import test from 'node:test';
import assert from 'node:assert/strict';
import { addBook } from '../src/db/queries/books.js';
import { addTeacher } from '../src/db/queries/teachers.js';

function fakePool({ failAudit = false } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = String(sql).trim();
      calls.push({ statement, params });
      if (failAudit && statement.includes('INSERT INTO admin_audit_logs')) throw new Error('simulated audit failure');
      if (statement.startsWith('INSERT INTO books')) return { rowCount: 1, rows: [{ id: 21, title: 'Anatomy' }] };
      if (statement.startsWith('INSERT INTO teachers')) return { rowCount: 1, rows: [{ id: 22, full_name: 'Test Teacher' }] };
      return { rowCount: 1, rows: [] };
    },
    release() { released = true; }
  };
  return { calls, get released() { return released; }, pool: { async connect() { return client; } } };
}

test('book creation and audit event commit atomically', async () => {
  const fake = fakePool();
  const result = await addBook({
    title: 'Anatomy', fileUrl: 'https://example.org/book.pdf', addedBy: 123456789
  }, fake.pool);
  assert.equal(result.id, 21);
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO books')));
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO admin_audit_logs')));
  assert.equal(fake.calls.at(-1).statement, 'COMMIT');
  assert.equal(fake.released, true);
});

test('teacher creation rolls back if audit insertion fails', async () => {
  const fake = fakePool({ failAudit: true });
  await assert.rejects(() => addTeacher({
    fullName: 'Test Teacher', addedBy: 123456789
  }, fake.pool), /simulated audit failure/);
  assert.ok(fake.calls.some(call => call.statement.includes('INSERT INTO teachers')));
  assert.equal(fake.calls.at(-1).statement, 'ROLLBACK');
  assert.equal(fake.released, true);
});


test('book creation rejects unsafe URLs and invalid courses before opening a transaction', async () => {
  const fake = fakePool();
  await assert.rejects(() => addBook({
    title: 'Unsafe book', fileUrl: 'javascript:alert(1)', addedBy: 123456789
  }, fake.pool), /xavfsiz HTTP yoki HTTPS/);
  await assert.rejects(() => addBook({
    title: 'Invalid course', fileUrl: 'https://example.org/book.pdf', course: 7, addedBy: 123456789
  }, fake.pool), /1 dan 6 gacha/);
  assert.equal(fake.calls.length, 0);
  assert.equal(fake.released, false);
});
