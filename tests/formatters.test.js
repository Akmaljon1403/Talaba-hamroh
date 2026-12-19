import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  formatDepartmentCard,
  formatClinicalBaseCard,
  formatTeacherCard,
  formatCalendarCard,
  formatBookCard,
  formatServiceCard,
  formatLibraryBookListItem
} from '../src/bot/utils/formatters.js';

test('escapeHtml prevents XSS injection', () => {
  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml('Tom & Jerry'), 'Tom &amp; Jerry');
});

test('formatDepartmentCard includes department details and official source', () => {
  const dept = {
    name: 'Kommunal va mehnat gigiyenasi',
    level: 'bakalavriat',
    head_name: 'Test Mudir',
    contact_phone: '90-123-45-67',
    subjects: [
      { name: 'Gigiyena', courses: '2-3', semesters: '4/5' }
    ]
  };
  const card = formatDepartmentCard(dept);
  assert.ok(card.includes('Kommunal va mehnat gigiyenasi'));
  assert.ok(card.includes('Test Mudir'));
  assert.ok(card.includes('90-123-45-67'));
  assert.ok(card.includes('Gigiyena'));
  assert.ok(card.includes('Manba: FJSTI'));
});

test('formatClinicalBaseCard formats rooms and total capacity correctly', () => {
  const base = {
    name: 'Uromed klinikasi',
    department_name: 'Urologiya va onkologiya',
    head_name: 'Yuldashov Fayzulla',
    contact_phone: '90-277-00-89',
    total_rooms: 5,
    total_capacity: 65,
    rooms: [
      { room_number: '1/1', room_type: 'Amaliy', capacity: 10 }
    ]
  };
  const card = formatClinicalBaseCard(base);
  assert.ok(card.includes('Uromed klinikasi'));
  assert.ok(card.includes('Yuldashov Fayzulla'));
  assert.ok(card.includes('65 nafar talaba'));
  assert.ok(card.includes('Xona <b>1/1</b>'));
});

test('formatCalendarCard includes weeks breakdown', () => {
  const item = {
    course: 1,
    direction_name: 'Davolash ishi',
    theory_weeks: 30,
    attestation_weeks: 4,
    internship_weeks: 5,
    credit_intro_weeks: 1,
    vacation_weeks: 11,
    state_exam_weeks: 0,
    gpa_weeks: 1,
    total_weeks: 52
  };
  const card = formatCalendarCard(item);
  assert.ok(card.includes('Davolash ishi (1-kurs)'));
  assert.ok(card.includes('Nazariy ta\'lim: <b>30</b> hafta'));
  assert.ok(card.includes('52 hafta'));
});

test('formatBookCard renders author and clickable link', () => {
  const book = {
    title: 'Odam anatomiyasi',
    author: 'B.X. Xamidov',
    subject_name: 'Anatomiya',
    course: 1,
    file_url: 'https://library.fjsti.uz/book/anatomiya',
    source: 'FJSTI ARM'
  };
  const card = formatBookCard(book);
  assert.ok(card.includes('Odam anatomiyasi'));
  assert.ok(card.includes('B.X. Xamidov'));
  assert.ok(card.includes('https://library.fjsti.uz/book/anatomiya'));
});


test('formatBookCard omits unsafe stored URLs and escapes dynamic text', () => {
  const card = formatBookCard({
    title: '<script>book</script>',
    author: 'A & B',
    file_url: 'javascript:alert(1)'
  });
  assert.match(card, /&lt;script&gt;book&lt;\/script&gt;/);
  assert.match(card, /A &amp; B/);
  assert.doesNotMatch(card, /href="javascript:/);
  assert.match(card, /Kitob havolasi mavjud emas yoki ko‘rsatish uchun juda uzun/);
});

test('formatServiceCard escapes admin-managed content and rejects unsafe source URLs', () => {
  const card = formatServiceCard({
    title: '<b>HEMIS</b>',
    content: 'Yo‘riqnoma <img src=x onerror=alert(1)>',
    source_url: 'data:text/html,unsafe',
    updated_at: '2026-12-15T00:00:00.000Z'
  });
  assert.match(card, /&lt;b&gt;HEMIS&lt;\/b&gt;/);
  assert.match(card, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(card, /href="data:/);
});

test('formatServiceCard allows safe HTTP(S) source URLs with escaped attributes', () => {
  const card = formatServiceCard({
    title: 'HEMIS',
    content: 'Rasmiy yo‘riqnoma',
    source_url: 'https://example.org/path?a=1&b=2',
    updated_at: '2026-12-15T00:00:00.000Z'
  });
  assert.match(card, /href="https:\/\/example\.org\/path\?a=1&amp;b=2"/);
});

test('formatLibraryBookListItem escapes title and author and omits unsafe links', () => {
  const item = formatLibraryBookListItem({
    title: '<b>Unsafe title</b>',
    author: '<i>Unknown</i>',
    file_url: 'https://user:pass@example.org/file.pdf'
  }, 0);
  assert.match(item, /&lt;b&gt;Unsafe title&lt;\/b&gt;/);
  assert.match(item, /&lt;i&gt;Unknown&lt;\/i&gt;/);
  assert.doesNotMatch(item, /href=/);
  assert.match(item, /Havola mavjud emas/);
});


test('formatLibraryBookListItem bounds unusually long catalog fields', () => {
  const item = formatLibraryBookListItem({
    title: 'T'.repeat(1000),
    author: 'A'.repeat(1000),
    file_url: 'https://example.org/book.pdf'
  }, 0);
  assert.ok(item.length < 400);
  assert.ok(item.includes('T'.repeat(100)));
  assert.ok(item.includes('A'.repeat(80)));
});


test('formatServiceCard stays within Telegram limits for escaped oversized content', () => {
  const card = formatServiceCard({
    title: 'T'.repeat(1800),
    content: '&'.repeat(3500),
    source_url: 'https://example.org/' + 'x'.repeat(900),
    updated_at: '2026-12-15T00:00:00.000Z'
  });
  assert.ok(card.length < 4096);
  assert.match(card, /Matnning qolgan qismi hajm cheklovi sabab ko‘rsatilmagan/);
});

test('six compact catalog items remain within Telegram message limits', () => {
  const text = Array.from({ length: 6 }, (_, index) => formatLibraryBookListItem({
    title: '&'.repeat(500),
    author: '<'.repeat(500),
    file_url: 'https://example.org/' + 'x'.repeat(300)
  }, index)).join('');
  assert.ok(text.length < 4096);
});


test('formatLibraryBookListItem explains when a safe URL exceeds display limits', () => {
  const item = formatLibraryBookListItem({
    title: 'Book',
    author: 'Author',
    file_url: 'https://example.org/' + 'x'.repeat(300)
  }, 0);
  assert.match(item, /Havola juda uzun/);
  assert.doesNotMatch(item, /href=/);
});


test('formatBookCard stays within Telegram message limits for oversized catalog data', () => {
  const card = formatBookCard({
    title: '&'.repeat(1800),
    author: '<'.repeat(1800),
    subject_name: '"'.repeat(1800),
    file_url: 'https://example.org/' + 'x'.repeat(1500),
    source: '&'.repeat(1800)
  });
  assert.ok(card.length < 4096);
  assert.match(card, /Kitob havolasi mavjud emas yoki ko‘rsatish uchun juda uzun/);
});


test('department and clinical-base cards bound long fields and list sizes', () => {
  const department = formatDepartmentCard({
    name: '&'.repeat(2000),
    head_name: '<'.repeat(2000),
    contact_phone: '"'.repeat(2000),
    location_notes: '&'.repeat(2000),
    subjects: Array.from({ length: 20 }, () => ({
      name: '&'.repeat(2000), courses: '1'.repeat(100), semesters: '2'.repeat(100)
    }))
  });
  assert.ok(department.length < 4096);
  assert.match(department, /va yana 12 ta fan/);

  const base = formatClinicalBaseCard({
    name: '&'.repeat(2000),
    department_name: '<'.repeat(2000),
    head_name: '"'.repeat(2000),
    contact_phone: '&'.repeat(2000),
    address: '<'.repeat(2000),
    rooms: Array.from({ length: 50 }, () => ({
      room_number: '&'.repeat(1000), room_type: '<'.repeat(1000), capacity: 20
    }))
  });
  assert.ok(base.length < 4096);
  assert.match(base, /Yana 40 ta xona/);
});

test('teacher cards bound all administrator-managed text fields', () => {
  const card = formatTeacherCard({
    full_name: '&'.repeat(2000),
    position: '<'.repeat(2000),
    department_name: '"'.repeat(2000),
    official_contact: '&'.repeat(2000),
    source: '<'.repeat(2000)
  });
  assert.ok(card.length < 4096);
});
