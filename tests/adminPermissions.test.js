import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ROLES,
  getAdminPermissions,
  hasAdminPermission,
  isKnownAdminRole,
  canAdmin
} from '../src/bot/utils/adminPermissions.js';

test('administrator roles expose only their intended permission sets', () => {
  assert.equal(hasAdminPermission(ADMIN_ROLES.SUPER_ADMIN, 'admin.manage'), true);
  assert.equal(hasAdminPermission(ADMIN_ROLES.ADMIN, 'admin.manage'), false);
  assert.equal(hasAdminPermission(ADMIN_ROLES.ADMIN, 'broadcast.manage'), true);
  assert.equal(hasAdminPermission(ADMIN_ROLES.MODERATOR, 'support.manage'), true);
  assert.equal(hasAdminPermission(ADMIN_ROLES.MODERATOR, 'content.manage'), false);
  assert.equal(hasAdminPermission(ADMIN_ROLES.VIEWER, 'dashboard.read'), true);
  assert.equal(hasAdminPermission(ADMIN_ROLES.VIEWER, 'feedback.manage'), false);
});

test('unknown roles fail closed and return no permissions', () => {
  assert.equal(isKnownAdminRole('owner'), false);
  assert.deepEqual(getAdminPermissions('owner'), []);
  assert.equal(hasAdminPermission('owner', 'dashboard.read'), false);
});

test('canAdmin uses the resolved permission callback and supports legacy super-admin contexts', () => {
  assert.equal(canAdmin({ hasPermission: (permission) => permission === 'support.manage' }, 'support.manage'), true);
  assert.equal(canAdmin({ hasPermission: () => false, isAdmin: true }, 'support.manage'), false);
  assert.equal(canAdmin({ isAdmin: true }, 'content.manage'), true);
  assert.equal(canAdmin({ isAdmin: false }, 'content.manage'), false);
});


test('prototype property names are rejected as unknown administrator roles', () => {
  for (const role of ['toString', 'constructor', '__proto__']) {
    assert.deepEqual(getAdminPermissions(role), []);
    assert.equal(hasAdminPermission(role, 'admin.manage'), false);
    assert.equal(isKnownAdminRole(role), false);
  }
});
