import { query, getPool } from '../pool.js';
import { insertAdminAuditEvent } from './adminAudit.js';

export async function searchTeachers(searchTerm) {
  const term = `%${searchTerm.trim()}%`;
  const sql = `
    SELECT t.*, d.name as department_name
    FROM teachers t
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE t.full_name ILIKE $1 
       OR d.name ILIKE $1 
       OR t.position ILIKE $1
    ORDER BY t.full_name ASC
    LIMIT 20;
  `;
  const res = await query(sql, [term]);
  return res.rows;
}

export async function getAllTeachers() {
  const sql = `
    SELECT t.*, d.name as department_name
    FROM teachers t
    LEFT JOIN departments d ON d.id = t.department_id
    ORDER BY t.full_name ASC;
  `;
  const res = await query(sql);
  return res.rows;
}

export async function addTeacher({ fullName, departmentId, position, contact, source, addedBy }, poolOverride = null) {
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `INSERT INTO teachers (full_name, department_id, position, official_contact, source)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [fullName.trim(), departmentId || null, position || "O'qituvchi", contact || null,
        source || 'Admin tomonidan kiritilgan']
    );
    const teacher = res.rows[0];
    await insertAdminAuditEvent(client, {
      actorId: addedBy, action: 'content.teacher_added', targetType: 'teacher', targetId: teacher.id,
      metadata: { title: String(teacher.full_name).slice(0, 80) }
    });
    await client.query('COMMIT');
    return teacher;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[TEACHERS] Rollback failed:', rollbackError.message); }
    throw error;
  } finally { client.release(); }
}

export async function deleteTeacher(id) {
  const res = await query('DELETE FROM teachers WHERE id = $1 RETURNING *;', [id]);
  return res.rows[0] || null;
}
