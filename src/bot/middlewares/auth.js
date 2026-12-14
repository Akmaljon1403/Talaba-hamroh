import { upsertUser } from '../../db/queries/users.js';
import { resolveAdminRole } from '../../db/queries/admins.js';
import { getAdminPermissions } from '../utils/adminPermissions.js';

export async function authMiddleware(ctx, next) {
  if (ctx.from) {
    // Resolve the role on every update so revocations take effect immediately.
    // Bootstrap super-admins are resolved locally; other roles are read from PostgreSQL.
    try {
      const role = await resolveAdminRole(ctx.from.id);
      ctx.adminRole = role;
      const permissions = new Set(getAdminPermissions(role));
      ctx.hasPermission = (permission) => permissions.has(permission);
      ctx.isAdmin = Boolean(role);
    } catch (error) {
      ctx.adminRole = null;
      ctx.hasPermission = () => false;
      ctx.isAdmin = false;
      console.error('[AUTH MIDDLEWARE] Administrator role lookup failed; access denied:', error.message);
    }

    upsertUser(ctx.from).catch((err) => {
      console.error('[AUTH MIDDLEWARE] User update error:', err.message);
    });
  } else {
    ctx.adminRole = null;
    ctx.hasPermission = () => false;
    ctx.isAdmin = false;
  }

  await next();
}
