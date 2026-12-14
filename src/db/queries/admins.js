import { query } from '../pool.js';
import { isAdmin } from '../../config/env.js';
import { ADMIN_ROLES, isKnownAdminRole } from '../../bot/utils/adminPermissions.js';

let roleCache = new Map();
let cacheExpiresAt = 0;
let refreshPromise = null;
const ROLE_CACHE_TTL_MS = 30_000;

async function refreshAdminRoleCache() {
  const result = await query('SELECT telegram_id, role FROM admins');
  const next = new Map();
  for (const row of result.rows) {
    const id = Number(row.telegram_id);
    const role = row.role;
    if (Number.isSafeInteger(id) && id > 0 && isKnownAdminRole(role) && role !== ADMIN_ROLES.SUPER_ADMIN) {
      next.set(id, role);
    }
  }
  roleCache = next;
  cacheExpiresAt = Date.now() + ROLE_CACHE_TTL_MS;
}

export async function resolveAdminRole(telegramId) {
  const id = Number(telegramId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  // Environment-configured IDs are immutable bootstrap super-admins.
  if (isAdmin(id)) return ADMIN_ROLES.SUPER_ADMIN;

  if (Date.now() >= cacheExpiresAt) {
    if (!refreshPromise) {
      refreshPromise = refreshAdminRoleCache().finally(() => {
        refreshPromise = null;
      });
    }
    await refreshPromise;
  }

  return roleCache.get(id) || null;
}

// Isolated test hook; production code should never mutate the role cache directly.
export function resetAdminRoleCacheForTests() {
  roleCache = new Map();
  cacheExpiresAt = 0;
  refreshPromise = null;
}
