import { query, getPool } from '../pool.js';
import { insertAdminAuditEvent } from './adminAudit.js';

export async function searchBooks(searchTerm) {
  const term = `%${searchTerm.trim()}%`;
  const sql = `
    SELECT * FROM books
    WHERE title ILIKE $1 
       OR author ILIKE $1 
       OR subject_name ILIKE $1
    ORDER BY title ASC
    LIMIT 20;
  `;
  const res = await query(sql, [term]);
  return res.rows;
}

export async function getBooksByCourse(course) {
  const sql = `
    SELECT * FROM books
    WHERE course = $1
    ORDER BY title ASC;
  `;
  const res = await query(sql, [course]);
  return res.rows;
}

export async function getBooksByCoursePage(course, requestedPage = 1, poolOverride = null) {
  const safeCourse = Number(course);
  if (!Number.isInteger(safeCourse) || safeCourse < 1 || safeCourse > 6) {
    throw new Error('Kitob kursi 1 dan 6 gacha bo‘lishi kerak.');
  }
  const pageSize = 6;
  const db = poolOverride || { query };
  const countResult = await db.query(
    'SELECT COUNT(*)::int AS total FROM books WHERE course = $1',
    [safeCourse]
  );
  const total = Number(countResult.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageNumber = Number(requestedPage);
  const page = Number.isInteger(pageNumber) ? Math.max(1, Math.min(pageNumber, totalPages)) : 1;
  const offset = (page - 1) * pageSize;
  const result = await db.query(
    'SELECT * FROM books WHERE course = $1 ORDER BY title ASC, id ASC LIMIT $2 OFFSET $3',
    [safeCourse, pageSize, offset]
  );
  return { books: result.rows, total, page, totalPages, pageSize };
}

export async function addBook({ title, author, subjectName, course, fileUrl, source, addedBy }, poolOverride = null) {
  const normalizedTitle = String(title || '').trim();
  if (!normalizedTitle) throw new Error('Kitob nomi bo‘sh bo‘lishi mumkin emas.');
  if (typeof fileUrl !== 'string' || !fileUrl.trim()) throw new Error('Kitob uchun havola kiritilishi shart.');
  let safeFileUrl;
  try {
    const parsedUrl = new URL(fileUrl.trim());
    if (!['https:', 'http:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
      throw new Error('unsafe');
    }
    safeFileUrl = parsedUrl.href;
    if (safeFileUrl.length > 1000) throw new Error('too long');
  } catch {
    throw new Error('Kitob havolasi xavfsiz HTTP yoki HTTPS manzili bo‘lishi kerak.');
  }
  const normalizedCourse = course === null || course === undefined || course === '' ? null : Number(course);
  if (normalizedCourse !== null && (!Number.isInteger(normalizedCourse) || normalizedCourse < 1 || normalizedCourse > 6)) {
    throw new Error('Kitob kursi 1 dan 6 gacha bo‘lishi kerak.');
  }
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `INSERT INTO books (title, author, subject_name, course, file_url, source, added_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [normalizedTitle, author ? author.trim() : null, subjectName ? subjectName.trim() : null,
        normalizedCourse, safeFileUrl, source || 'Rasmiy ARM (library.fjsti.uz)', addedBy || null]
    );
    const book = res.rows[0];
    await insertAdminAuditEvent(client, {
      actorId: addedBy, action: 'content.book_added', targetType: 'book', targetId: book.id,
      metadata: { title: String(book.title).slice(0, 80) }
    });
    await client.query('COMMIT');
    return book;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[BOOKS] Rollback failed:', rollbackError.message); }
    throw error;
  } finally { client.release(); }
}

export async function deleteBook(id) {
  const res = await query('DELETE FROM books WHERE id = $1 RETURNING *;', [id]);
  return res.rows[0] || null;
}
