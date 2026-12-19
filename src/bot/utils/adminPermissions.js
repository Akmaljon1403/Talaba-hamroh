export const ADMIN_ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  MODERATOR: 'moderator',
  VIEWER: 'viewer'
});

const ROLE_PERMISSIONS = Object.freeze({
  super_admin: ['dashboard.read', 'unanswered.manage', 'feedback.manage', 'support.manage', 'broadcast.manage', 'content.manage', 'admin.manage'],
  admin: ['dashboard.read', 'unanswered.manage', 'feedback.manage', 'support.manage', 'broadcast.manage', 'content.manage'],
  moderator: ['unanswered.manage', 'feedback.manage', 'support.manage'],
  viewer: ['dashboard.read']
});

export function getAdminPermissions(role) {
  return Object.hasOwn(ROLE_PERMISSIONS, role) ? [...ROLE_PERMISSIONS[role]] : [];
}

export function hasAdminPermission(role, permission) {
  return Object.hasOwn(ROLE_PERMISSIONS, role) && ROLE_PERMISSIONS[role].includes(permission);
}

export function isKnownAdminRole(role) {
  return Object.hasOwn(ROLE_PERMISSIONS, role);
}

export function canAdmin(ctx, permission) {
  if (typeof ctx?.hasPermission === 'function') return ctx.hasPermission(permission);
  return Boolean(ctx?.isAdmin);
}
