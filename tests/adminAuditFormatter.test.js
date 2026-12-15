import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAdminAuditEvents } from '../src/bot/utils/adminAuditFormatter.js';

function event(overrides = {}) {
  return {
    actor_telegram_id: 123456789,
    action: 'content.record_updated',
    target_type: 'book',
    target_id: '42',
    metadata: { entity: 'book', field: 'title' },
    created_at: '2026-12-15T04:00:00.000Z',
    ...overrides
  };
}

test('audit formatter renders readable lines and escapes untrusted HTML values', () => {
  const output = formatAdminAuditEvents([
    event({ target_id: '<script>alert(1)</script>', metadata: { title: '<b>Unsafe</b>' } })
  ]);
  assert.match(output, /\n   Bajaruvchi:/);
  assert.match(output, /&lt;script&gt;/);
  assert.match(output, /&lt;b&gt;Unsafe&lt;\/b&gt;/);
  assert.doesNotMatch(output, /<script>|<b>Unsafe<\/b>/);
});

test('audit formatter keeps entries intact and stays within Telegram message limit', () => {
  const events = Array.from({ length: 30 }, (_, index) => event({
    target_id: String(index + 1),
    metadata: { title: `Audit event ${index + 1} ${'x'.repeat(65)}` }
  }));
  const output = formatAdminAuditEvents(events);
  assert.ok(output.length <= 3900);
  assert.match(output, /Yana \d+ ta hodisa ko‘rsatilmagan/);
  assert.ok(output.endsWith('</i>'));
  assert.equal((output.match(/<b>/g) || []).length, (output.match(/<\/b>/g) || []).length);
  assert.equal((output.match(/<code>/g) || []).length, (output.match(/<\/code>/g) || []).length);
  assert.equal((output.match(/<i>/g) || []).length, (output.match(/<\/i>/g) || []).length);
});

test('audit formatter handles empty input and invalid dates', () => {
  assert.match(formatAdminAuditEvents([]), /Hozircha qayd etilgan amallar yo‘q/);
  assert.match(formatAdminAuditEvents([event({ created_at: 'not-a-date' })]), /Sana noma’lum/);
});

test('audit formatter respects a smaller requested limit without splitting markup', () => {
  const events = Array.from({ length: 10 }, (_, index) => event({ target_id: String(index) }));
  const output = formatAdminAuditEvents(events, 300);
  assert.ok(output.length <= 300);
  assert.equal((output.match(/<b>/g) || []).length, (output.match(/<\/b>/g) || []).length);
  assert.equal((output.match(/<code>/g) || []).length, (output.match(/<\/code>/g) || []).length);
  assert.equal((output.match(/<i>/g) || []).length, (output.match(/<\/i>/g) || []).length);
});
