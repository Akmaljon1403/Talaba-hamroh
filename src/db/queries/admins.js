import { getPool, query } from '../pool.js';
import { isAdmin, config } from '../../config/env.js';
import { ADMIN_ROLES, hasAdminPermission, isKnownAdminRole } from '../../bot/utils/adminPermissions.js';
import { insertAdminAuditEvent } from './adminAudit.js';

let roleCache = new Map();
let cacheExpiresAt = 0;
let refreshPromise = null;
const ROLE_CACHE_TTL_MS = 30_000;

async function refreshAdminRoleCache() {
  const result = await query('SELECT telegram_id, role FROM admins');
  const next = new Map();
  for (const row of result.rows) {
    const id = Number(row.telegram_id);
    if (Number.isSafeInteger(id) && id > 0 && isKnownAdminRole(row.role) && row.role !== ADMIN_ROLES.SUPER_ADMIN) next.set(id, row.role);
  }
  roleCache = next;
  cacheExpiresAt = Date.now() + ROLE_CACHE_TTL_MS;
}

async function ensureRoleCache() {
  if (Date.now() < cacheExpiresAt) return;
  if (!refreshPromise) {
    refreshPromise = refreshAdminRoleCache().catch((error) => {
      roleCache = new Map();
      cacheExpiresAt = Date.now() + 5_000;
      throw error;
    }).finally(() => { refreshPromise = null; });
  }
  await refreshPromise;
}

function validateManagedAdminId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Telegram ID musbat va xavfsiz butun son bo‘lishi kerak.');
  return id;
}

export async function resolveAdminRole(telegramId) {
  const id = Number(telegramId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (isAdmin(id)) return ADMIN_ROLES.SUPER_ADMIN;
  await ensureRoleCache();

  const cachedRole = roleCache.get(id);
  if (!cachedRole) return null;

  // Positive cached roles are revalidated on every update. New grants may
  // take up to the cache TTL to appear, but downgrades/revocations do not
  // leave a stale administrator session authorized on another Render instance.
  const current = await query(
    'SELECT role FROM admins WHERE telegram_id = $1 LIMIT 1',
    [id]
  );
  const currentRole = current.rows[0]?.role;
  if (!isKnownAdminRole(currentRole) || currentRole === ADMIN_ROLES.SUPER_ADMIN) {
    roleCache.delete(id);
    return null;
  }
  roleCache.set(id, currentRole);
  return currentRole;
}

export async function listManagedAdmins() {
  const result = await query('SELECT telegram_id, full_name, role, created_at FROM admins ORDER BY created_at ASC, telegram_id ASC');
  return result.rows.filter(row => Number.isSafeInteger(Number(row.telegram_id)) && Number(row.telegram_id) > 0 && !isAdmin(Number(row.telegram_id)) && isKnownAdminRole(row.role) && row.role !== ADMIN_ROLES.SUPER_ADMIN);
}

export function getSupportNotificationAdminIds(bootstrapAdminIds, managedRoles) {
  const eligibleManagedIds = [...managedRoles.entries()]
    .filter(([, role]) => role !== ADMIN_ROLES.SUPER_ADMIN && hasAdminPermission(role, 'support.manage'))
    .map(([telegramId]) => Number(telegramId));
  return [...new Set([...bootstrapAdminIds.map(Number), ...eligibleManagedIds])]
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

export async function listActiveAdminIds() {
  // Support recipients are security-sensitive: read current roles directly so
  // a role downgrade/revocation on another Render instance cannot leave a
  // viewer receiving private support notifications for the cache TTL.
  const result = await query('SELECT telegram_id, role FROM admins');
  const currentRoles = new Map();
  for (const row of result.rows) {
    const id = Number(row.telegram_id);
    if (Number.isSafeInteger(id) && id > 0 && isKnownAdminRole(row.role)) {
      currentRoles.set(id, row.role);
    }
  }
  return getSupportNotificationAdminIds(config.adminIds, currentRoles);
}

export async function grantAdminRole({ actorId, targetId, role, fullName = null }, poolOverride = null) {
  const actor = validateManagedAdminId(actorId);
  const target = validateManagedAdminId(targetId);
  if (isAdmin(target)) throw new Error('Bootstrap super-admin vakolatini bu panel orqali o‘zgartirib bo‘lmaydi.');
  if (![ADMIN_ROLES.ADMIN, ADMIN_ROLES.MODERATOR, ADMIN_ROLES.VIEWER].includes(role)) throw new Error('Ruxsat etilmagan administrator roli.');
  const name = fullName == null ? null : String(fullName).trim();
  if (name && name.length > 150) throw new Error('Administrator ismi 150 belgidan oshmasligi kerak.');
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO admins (telegram_id, full_name, role) VALUES ($1, $2, $3)
       ON CONFLICT (telegram_id) DO UPDATE SET full_name = COALESCE(EXCLUDED.full_name, admins.full_name), role = EXCLUDED.role`,
      [target, name || null, role]
    );
    if (role === ADMIN_ROLES.VIEWER) {
      await client.query(
        `UPDATE support_conversations SET assigned_admin_id = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE assigned_admin_id = $1 AND status = 'open'`,
        [target]
      );
    }
    await insertAdminAuditEvent(client, { actorId: actor, action: 'admin.role_granted', targetType: 'admin', targetId: target, metadata: { role } });
    await client.query('COMMIT');
    cacheExpiresAt = 0;
    return { telegramId: target, role };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[ADMIN ROLES] Rollback failed:', rollbackError.message); }
    throw error;
  } finally { client.release(); }
}

export async function revokeAdminRole({ actorId, targetId }, poolOverride = null) {
  const actor = validateManagedAdminId(actorId);
  const target = validateManagedAdminId(targetId);
  if (isAdmin(target)) throw new Error('Bootstrap super-admin vakolatini bu panel orqali bekor qilib bo‘lmay.');
  const client = await (poolOverride || getPool()).connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('DELETE FROM admins WHERE telegram_id = $1 RETURNING telegram_id', [target]);
    if (!result.rowCount) { await client.query('ROLLBACK'); return { revoked: false }; }
    await client.query(
      `UPDATE support_conversations SET assigned_admin_id = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE assigned_admin_id = $1 AND status = 'open'`,
      [target]
    );
    await insertAdminAuditEvent(client, { actorId: actor, action: 'admin.role_revoked', targetType: 'admin', targetId: target });
    await client.query('COMMIT');
    cacheExpiresAt = 0;
    return { revoked: true, telegramId: target };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { console.error('[ADMIN ROLES] Rollback failed:', rollbackError.message); }
    throw error;
  } finally { client.release(); }
}

export function resetAdminRoleCacheForTests() { roleCache = new Map(); cacheExpiresAt = 0; refreshPromise = null; }