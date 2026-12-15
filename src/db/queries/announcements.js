import { query } from '../pool.js';

export async function createAnnouncement({ title, content, targetAudience, createdBy }) {
  const sql = `
    INSERT INTO announcements (title, content, target_audience, created_by)
    VALUES ($1, $2, $3, $4)
    RETURNING *;
  `;
  const res = await query(sql, [
    title.trim(),
    content.trim(),
    targetAudience || 'all',
    createdBy || null
  ]);
  return res.rows[0];
}

export async function getActiveAnnouncements(limit = 10, targetAudience = 'all', poolOverride = null) {
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 50)) : 10;
  const audience = typeof targetAudience === 'string' && /^[a-z0-9_-]{1,40}$/.test(targetAudience)
    ? targetAudience
    : 'all';
  const sql = `
    SELECT * FROM announcements
    WHERE is_active = TRUE
      AND (target_audience = 'all' OR target_audience = $1)
    ORDER BY created_at DESC, id DESC
    LIMIT $2;
  `;
  const db = poolOverride || { query };
  const res = await db.query(sql, [audience, safeLimit]);
  return res.rows;
}
