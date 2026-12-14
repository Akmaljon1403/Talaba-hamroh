import { query } from '../pool.js';
import { isAdmin } from '../../config/env.js';
import { ADMIN_ROLES, isKnownAdminRole } from '../../bot/utils/adminPermissions.js';

export async function resolveAdminRole(telegramId) {
  const id = Number(telegramId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  // Environment-configured IDs are the immutable bootstrap super-admins.
  if (isAdmin(id)) return ADMIN_ROLES.SUPER_ADMIN;

  const result = await query(
    'SELECT role FROM admins WHERE telegram_id = $1 LIMIT 1',
    [id]
  );
  const role = result.rows[0]?.role;
  if (!isKnownAdminRole(role) || role === ADMIN_ROLES.SUPER_ADMIN) return null;
  return role;
}
