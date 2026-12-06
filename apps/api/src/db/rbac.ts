import {
  AI_PERMISSION_ACTIONS,
  PERMISSION_ACTIONS,
  PERMISSION_RESOURCES,
  type PermissionAction,
  type PermissionResource,
  type SystemRole,
} from '@jobsetu/shared';
import { Permission, Role } from '../models';

type Key = `${PermissionResource}:${PermissionAction}` | '*:manage';

const all = (resource: PermissionResource): Key => `${resource}:manage`;

/** Default staff roles. `resource:manage` implies all actions on the resource. */
export const DEFAULT_ROLES: Record<SystemRole, { name: string; description: string; permissions: Key[] }> = {
  super_admin: {
    name: 'Super Admin',
    description: 'Unrestricted access, including staff, roles and system settings.',
    permissions: ['*:manage'],
  },
  admin: {
    name: 'Admin',
    description: 'Runs day-to-day platform operations across jobs, companies, content, users and moderation. Cannot manage staff, roles or system settings.',
    permissions: [
      ...(
        ['job', 'company', 'category', 'skill', 'location', 'article', 'user', 'employer', 'submission', 'report', 'analytics', 'import', 'notification'] as const
      ).map(all),
      'audit_log:read',
      'setting:read',
    ],
  },
  job_manager: {
    name: 'Job Manager',
    description: 'Creates, edits, verifies (approves submissions), publishes and expires jobs. Cannot delete or change settings.',
    permissions: [
      'job:create',
      'job:read',
      'job:update',
      'job:publish',
      'submission:read',
      'submission:approve',
      'company:read',
      'category:read',
      'skill:read',
      'location:read',
    ],
  },
  editor: {
    name: 'Editor',
    description: 'Writes content and edits jobs. Cannot publish articles or jobs, approve submissions, or delete anything.',
    permissions: [
      'article:create',
      'article:read',
      'article:update',
      'job:create',
      'job:read',
      'job:update',
      'company:read',
      'category:read',
      'skill:read',
      'location:read',
    ],
  },
  moderator: {
    name: 'Moderator',
    description: 'Reviews reported listings, companies and job submissions. Can edit company details and approve or reject submissions; cannot edit live jobs or verify companies.',
    permissions: [
      'job:read',
      'company:read',
      'company:update',
      'submission:read',
      'submission:approve',
      'report:read',
      'report:update',
      'employer:read',
    ],
  },
  analyst: {
    name: 'Analyst',
    description: 'Read-only access to jobs, companies and analytics, with export. Cannot change any record.',
    permissions: ['job:read', 'company:read', 'analytics:read', 'analytics:export'],
  },
};

/** Idempotently upserts every permission and the default roles. */
export async function syncRbac(): Promise<{ permissions: number; roles: number }> {
  const aiActions = new Set<PermissionAction>(AI_PERMISSION_ACTIONS);
  const keys: { resource: PermissionResource | '*'; action: PermissionAction }[] = [
    ...PERMISSION_RESOURCES.flatMap((resource) => {
      const actions = resource === 'ai' ? AI_PERMISSION_ACTIONS : PERMISSION_ACTIONS.filter((action) =>
        (!aiActions.has(action) || action === 'read' || action === 'manage')
        && (action !== 'import' && action !== 'reject' || resource === 'import' || (resource === 'job' && action === 'reject')));
      return actions.map((action) => ({ resource, action }));
    }),
    { resource: '*', action: 'manage' },
  ];

  await Permission.bulkWrite(
    keys.map(({ resource, action }) => ({
      updateOne: {
        filter: { key: `${resource}:${action}` },
        update: { $setOnInsert: { key: `${resource}:${action}`, resource, action } },
        upsert: true,
      },
    })),
  );

  const permissions = await Permission.find().select('_id key').lean();
  const idByKey = new Map(permissions.map((p) => [p.key, p._id]));

  // Role permissions are a default only at creation. Staff edit them through the permission matrix, and a
  // re-sync must never undo those edits. The Super Admin role is the exception: it always holds every permission.
  for (const [slug, role] of Object.entries(DEFAULT_ROLES)) {
    const defaults = role.permissions.map((k) => idByKey.get(k)).filter(Boolean);
    const set: Record<string, unknown> = { name: role.name, description: role.description, isSystem: true };
    if (slug === 'super_admin') set.permissions = defaults;
    await Role.updateOne(
      { slug },
      { $set: set, $setOnInsert: { slug, ...(slug === 'super_admin' ? {} : { permissions: defaults }) } },
      { upsert: true },
    );
  }

  return { permissions: permissions.length, roles: Object.keys(DEFAULT_ROLES).length };
}
