import type { AccountStatus, AdminAuditQuery, AdminEmployerListQuery, AdminEmployerStatusInput, AdminStaffRoleInput, AdminStatusChangeInput, AdminUserListQuery, AdminUserProfile, StaffInviteInput } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { AccountActivity, Admin, AuditLog, CompanyMember, Employer, JobAlert, Permission, Role, SavedJob, Session, User } from '../models';
import { ApiError } from '../utils/api-error';
import { hasPermission } from '../utils/permissions';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex } from '../utils/strings';
import { recordAudit } from './audit.service';
import { toCsv } from '../utils/csv';
import { authService } from './auth.service';
import { hashPassword } from '../utils/password';
import { generateOpaqueToken } from '../utils/tokens';
import type { RequestContextLite, StaffActor } from './admin-jobs.service';

const SUPER_ADMIN = 'super_admin';

/** Revokes every live refresh session for an account. Used when access is suspended or privileges change. */
async function revokeSessions(accountModel: 'User' | 'Employer' | 'Admin', accountId: Types.ObjectId | string, reason: 'account_suspended' | 'logout_all') {
  await Session.updateMany(
    { account: accountId, accountModel, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

interface StaffLean {
  _id: Types.ObjectId;
  name: string;
  email: string;
  status: string;
  role: { _id: Types.ObjectId; slug: string; name: string } | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
}

const toStaff = (a: StaffLean) => ({
  id: String(a._id),
  name: a.name,
  email: a.email,
  status: a.status,
  role: a.role ? { slug: a.role.slug, name: a.role.name } : null,
  lastLoginAt: a.lastLoginAt ? new Date(a.lastLoginAt).toISOString() : null,
  createdAt: new Date(a.createdAt).toISOString(),
});

type StaffRole = { _id: Types.ObjectId; slug: string; permissions: { key: string }[] };
function checkStaffAuthority(role: StaffRole, actor: StaffActor) {
  if ((role.slug === SUPER_ADMIN && actor.roleSlug !== SUPER_ADMIN) ||
    role.permissions.some(({ key }) => !hasPermission(actor.perms, key))) {
    throw ApiError.forbidden('This role exceeds your staff management permissions.');
  }
}

async function updateMembership(target: { _id: Types.ObjectId; role: Types.ObjectId; status: AccountStatus }, role: StaffRole,
  change: { role?: Types.ObjectId; status?: AccountStatus }) {
  const filter = { _id: target._id, role: target.role, status: target.status };
  const update = { $set: change, $inc: { credentialVersion: 1 } };
  if (role.slug !== SUPER_ADMIN || target.status !== 'active') {
    if (!(await Admin.updateOne(filter, update)).matchedCount) throw ApiError.conflict('Staff membership changed. Refresh and try again.');
    return;
  }
  // All removals write the same role document. MongoDB retries a competing transaction against the committed membership.
  await Admin.db.transaction(async (session) => {
    await Role.updateOne({ _id: role._id }, { $inc: { membershipRevision: 1 } }, { session });
    if (!(await Admin.exists({ role: role._id, status: 'active', _id: { $ne: target._id } }).session(session))) {
      throw ApiError.conflict('At least one active Super Admin must remain.');
    }
    if (!(await Admin.updateOne(filter, update, { session })).matchedCount) throw ApiError.conflict('Staff membership changed. Refresh and try again.');
  });
}

function registrationFilter({ registeredFrom, registeredTo }: Pick<AdminUserListQuery, 'registeredFrom' | 'registeredTo'>) {
  return registeredFrom || registeredTo ? { createdAt: {
    ...(registeredFrom && { $gte: new Date(`${registeredFrom}T00:00:00+05:30`) }),
    ...(registeredTo && { $lt: new Date(Date.parse(`${registeredTo}T00:00:00+05:30`) + 86_400_000) }),
  } } : {};
}

export const adminPeopleService = {
  async inviteStaff(input: StaffInviteInput, actor: StaffActor, context?: RequestContextLite) {
    if (await Admin.exists({ email: input.email })) throw ApiError.conflict('A staff account already uses this email address.');
    const role = await Role.findOne({ slug: input.role }).select('_id').lean();
    if (!role) throw ApiError.badRequest('The selected staff role is unavailable.');
    const account = await Admin.create({
      name: input.name, email: input.email, role: role._id, status: 'pending', passwordHash: await hashPassword(generateOpaqueToken()),
    });
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'staff.invite', resource: { type: 'Admin', id: account._id },
      changes: { after: { role: input.role } }, context,
    });
    await authService.forgotPassword('Admin', account.email);
    return { id: String(account._id), role: input.role };
  },

  async listEmployers(query: AdminEmployerListQuery) {
    const filter: Record<string, unknown> = registrationFilter(query);
    if (query.status === 'rejected') filter.reviewDecision = 'rejected';
    else if (query.status) {
      filter.status = query.status;
      if (query.status === 'suspended') filter.reviewDecision = { $ne: 'rejected' };
    }
    if (query.verified !== undefined) filter.emailVerifiedAt = query.verified ? { $type: 'date' } : null;
    if (query.q) {
      const term = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ name: term }, { email: term }, { companyName: term }];
    }
    const [rows, total] = await Promise.all([
      Employer.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(query.page, query.limit)).limit(query.limit)
        .select('name email status companyName designation emailVerifiedAt lastLoginAt createdAt reviewDecision reviewedAt').lean(),
      Employer.countDocuments(filter),
    ]);
    const memberships = rows.length ? await CompanyMember.find({ employer: { $in: rows.map((row) => row._id) }, removedAt: null })
      .select('employer role company').populate('company', 'name slug isVerified').sort({ createdAt: 1, _id: 1 })
      .lean<{ employer: Types.ObjectId; role: string; company: { _id: Types.ObjectId; name: string; slug: string; isVerified: boolean } | null }[]>() : [];
    const companies = new Map<string, { id: string; name: string; slug: string; verified: boolean; role: string }[]>();
    for (const membership of memberships) {
      if (!membership.company) continue;
      const key = String(membership.employer);
      const list = companies.get(key) ?? [];
      const company = membership.company;
      list.push({ id: String(company._id), name: company.name, slug: company.slug, verified: Boolean(company.isVerified), role: membership.role });
      companies.set(key, list);
    }
    return {
      items: rows.map((row) => ({
        id: String(row._id), name: row.name, email: row.email, status: row.reviewDecision === 'rejected' ? 'rejected' : row.status, companyName: row.companyName,
        emailVerified: Boolean(row.emailVerifiedAt), lastLoginAt: row.lastLoginAt, createdAt: row.createdAt,
        designation: row.designation ?? null, companies: companies.get(String(row._id)) ?? [], reviewedAt: row.reviewedAt ?? null,
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async setEmployerStatus(id: string, input: AdminEmployerStatusInput, actor: StaffActor, context?: RequestContextLite) {
    const employer = await Employer.findById(id).select('status emailVerifiedAt reviewDecision').lean();
    if (!employer) throw ApiError.notFound('Employer');
    const previous = employer.reviewDecision === 'rejected' ? 'rejected' : employer.status;
    if (previous === input.status) throw ApiError.conflict(`The employer is already ${input.status}.`);
    if (input.status === 'rejected' && employer.status !== 'pending') throw ApiError.conflict('Only a pending employer application can be rejected.');
    if (input.status === 'suspended' && employer.status !== 'active') throw ApiError.conflict('Suspend an active employer account or reject a pending application.');
    if (input.status === 'active' && !employer.emailVerifiedAt) throw ApiError.conflict('The employer must verify their email before account approval.');
    const status = input.status === 'rejected' ? 'suspended' : input.status;
    const decision = input.status === 'active' ? 'approved' : input.status === 'rejected' ? 'rejected' : null;
    const result = await Employer.updateOne({ _id: id, status: employer.status }, { $set: {
      status, ...(decision && { reviewDecision: decision, reviewedAt: new Date() }),
      ...(input.status === 'active' && { verifiedAt: new Date(), verifiedBy: actor.id }),
    } });
    if (!result.matchedCount) throw ApiError.conflict('The employer account changed. Refresh and try again.');
    if (status === 'suspended') await revokeSessions('Employer', id, 'account_suspended');
    const action = { suspended: 'suspend', rejected: 'reject', active: 'approve' }[input.status];
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: `employer.${action}`,
      resource: { type: 'Employer', id }, changes: { before: { status: previous }, after: { status: input.status } },
      metadata: { reason: input.reason ?? null }, context });
    return { id, status: input.status };
  },

  // ---------- users ----------

  async listUsers(query: AdminUserListQuery) {
    const filter: Record<string, unknown> = registrationFilter(query);
    if (query.status) filter.status = query.status;
    if (query.verified !== undefined) filter.emailVerifiedAt = query.verified ? { $type: 'date' } : null;
    if (query.q) {
      const re = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ name: re }, { email: re }];
    }
    const [rows, total] = await Promise.all([
      User.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .select('name email status emailVerifiedAt lastLoginAt createdAt')
        .lean<{ _id: Types.ObjectId; name: string; email: string; status: string; emailVerifiedAt?: Date | null; lastLoginAt?: Date | null; createdAt: Date }[]>(),
      User.countDocuments(filter),
    ]);
    return {
      items: rows.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        status: u.status,
        emailVerified: Boolean(u.emailVerifiedAt),
        lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
        createdAt: new Date(u.createdAt).toISOString(),
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async userProfile(id: string): Promise<AdminUserProfile> {
    const user = await User.findById(id).select('name email status createdAt emailVerifiedAt consent notificationPreferences').lean();
    if (!user) throw ApiError.notFound('Job seeker');
    const [savedJobs, alerts, activity] = await Promise.all([
      SavedJob.countDocuments({ user: id }),
      JobAlert.find({ user: id }).sort({ createdAt: -1 }).limit(50).select('frequency isActive').lean(),
      AccountActivity.find({ account: id, accountModel: 'User' }).sort({ createdAt: -1, _id: -1 }).limit(20)
        .select('type createdAt').lean(),
    ]);
    return {
      id, name: user.name, email: user.email, status: user.status, createdAt: user.createdAt.toISOString(),
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null, savedJobs,
      jobAlerts: alerts.map((alert) => ({ frequency: alert.frequency, active: alert.isActive })),
      consent: {
        marketingEmails: user.consent?.marketingEmails ?? false, personalization: user.consent?.personalization ?? true,
        analytics: user.consent?.analytics ?? false,
      },
      emailPreferences: {
        jobAlerts: user.notificationPreferences?.email?.jobAlerts ?? true,
        deadlineReminders: user.notificationPreferences?.email?.deadlineReminders ?? true,
        productUpdates: user.notificationPreferences?.email?.productUpdates ?? false,
      },
      activity: activity.map((event) => ({ id: String(event._id), type: event.type, at: event.createdAt.toISOString() })),
    };
  },

  async userSupport(id: string, action: 'revoke_sessions' | 'password_reset' | 'withdraw_marketing', actor: StaffActor, context?: RequestContextLite) {
    const user = await User.findById(id).select('email status').lean();
    if (!user) throw ApiError.notFound('Job seeker');
    if (action === 'password_reset') {
      if (user.status === 'suspended') throw ApiError.conflict('Reactivate this account before requesting a password reset.');
      await authService.forgotPassword('User', user.email);
    } else if (action === 'revoke_sessions') {
      await User.updateOne({ _id: user._id }, { $inc: { credentialVersion: 1 } });
      await revokeSessions('User', user._id, 'logout_all');
    } else {
      await User.updateOne({ _id: user._id }, { $set: {
        'consent.marketingEmails': false, 'consent.updatedAt': new Date(),
        'notificationPreferences.email.productUpdates': false, 'notificationSettings.categories.marketing': false,
        'notificationSettings.categories.newsletter': false,
      } });
    }
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: `user.${action}`,
      resource: { type: 'User', id: user._id }, context,
    });
    return { ok: true };
  },

  async exportUserProfile(id: string, actor: StaffActor, context?: RequestContextLite) {
    const profile = await this.userProfile(id);
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'user.export',
      resource: { type: 'User', id }, context });
    return profile;
  },

  /** Suspends or reactivates a job seeker. A suspension ends every session on the spot and blocks new sign-ins. */
  async setUserStatus(id: string, input: AdminStatusChangeInput, actor: StaffActor, context?: RequestContextLite) {
    const user = await User.findById(id);
    if (!user) throw ApiError.notFound('User');
    if (input.status === 'suspended' && !input.reason) throw ApiError.badRequest('Give a reason for suspension.');
    if (user.status === input.status) throw ApiError.conflict(`This account is already ${input.status}.`);
    const before = user.status;
    const result = await User.updateOne({ _id: user._id, status: before }, { $set: { status: input.status },
      ...(input.status === 'suspended' && { $inc: { credentialVersion: 1 } }) });
    if (!result.matchedCount) throw ApiError.conflict('The account status changed. Refresh and try again.');
    if (input.status === 'suspended') await revokeSessions('User', user._id, 'account_suspended');
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: input.status === 'suspended' ? 'user.suspend' : 'user.reactivate',
      resource: { type: 'User', id: user._id },
      changes: { before: { status: before }, after: { status: input.status } },
      metadata: { reason: input.reason ?? null },
      context,
    });
    return { id, status: input.status };
  },

  // ---------- staff ----------

  async listStaff() {
    const rows = await Admin.find({})
      .sort({ createdAt: 1 })
      .select('name email status role lastLoginAt createdAt')
      .populate<{ role: { _id: Types.ObjectId; slug: string; name: string } | null }>('role', 'slug name')
      .lean<StaffLean[]>();
    return rows.map(toStaff);
  },

  /**
   * Changes a staff member's role. Rules enforced here, not in the UI: nobody changes their own role, only a Super Admin
   * can grant or remove Super Admin, and the last active Super Admin is protected. Sessions end so the change is
   * applied at the next sign-in as well as on the next request.
   */
  async setStaffRole(targetId: string, input: AdminStaffRoleInput, actor: StaffActor, context?: RequestContextLite) {
    if (targetId === actor.id) throw ApiError.conflict('You cannot change your own role.');
    const target = await Admin.findById(targetId).select('_id role status').lean<{ _id: Types.ObjectId; role: Types.ObjectId; status: AccountStatus }>();
    if (!target) throw ApiError.notFound('Staff account');
    const [current, next] = await Promise.all([
      Role.findById(target.role).populate('permissions', 'key').lean<StaffRole>(),
      Role.findOne({ slug: input.role }).populate('permissions', 'key').lean<StaffRole>(),
    ]);
    if (!next) throw ApiError.badRequest('That role does not exist. Run the database sync to create the default roles.');
    if (current?.slug === next.slug) return this.getStaff(targetId);

    if (next.slug === SUPER_ADMIN || current?.slug === SUPER_ADMIN) {
      if (!hasPermission(actor.perms, '*:manage')) throw ApiError.forbidden('Only a Super Admin can grant or remove the Super Admin role.');
    }
    if (!current) throw ApiError.conflict('The assigned role is unavailable.');
    checkStaffAuthority(current, actor);
    checkStaffAuthority(next, actor);
    await updateMembership(target, current, { role: next._id });
    await revokeSessions('Admin', targetId, 'logout_all');
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'staff.role_change',
      resource: { type: 'Admin', id: targetId },
      changes: { before: { role: current?.slug ?? null }, after: { role: next.slug } },
      context,
    });
    return this.getStaff(targetId);
  },

  /** Suspends or reactivates a staff account. Suspension is enforced on every request, not only at sign-in. */
  async setStaffStatus(targetId: string, input: AdminStatusChangeInput, actor: StaffActor, context?: RequestContextLite) {
    if (targetId === actor.id) throw ApiError.conflict('You cannot suspend or reactivate your own account.');
    const target = await Admin.findById(targetId).select('status role');
    if (!target) throw ApiError.notFound('Staff account');
    if (target.status === input.status) throw ApiError.conflict(`This staff account is already ${input.status}.`);
    if (target.status === 'pending' && input.status === 'active') throw ApiError.conflict('The staff member must finish activation using their invitation.');
    const role = await Role.findById(target.role).populate('permissions', 'key').lean<StaffRole>();
    if (!role) throw ApiError.conflict('The assigned role is unavailable.');
    checkStaffAuthority(role, actor);
    const before = target.status;
    await updateMembership(target, role, { status: input.status });
    if (input.status === 'suspended') await revokeSessions('Admin', target._id, 'account_suspended');
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: input.status === 'suspended' ? 'staff.suspend' : 'staff.reactivate',
      resource: { type: 'Admin', id: target._id },
      changes: { before: { status: before }, after: { status: input.status } },
      metadata: { reason: input.reason ?? null },
      context,
    });
    return { id: targetId, status: input.status };
  },

  async revokeStaffSessions(id: string, actor: StaffActor, context?: RequestContextLite) {
    const target = await Admin.findById(id).select('role').lean();
    if (!target) throw ApiError.notFound('Staff account');
    const role = await Role.findById(target.role).populate('permissions', 'key').lean<StaffRole>();
    if (!role) throw ApiError.conflict('The assigned role is unavailable.');
    checkStaffAuthority(role, actor);
    await Admin.db.transaction(async session => {
      if (!(await Admin.updateOne({ _id: id, role: target.role }, { $inc: { credentialVersion: 1 } }, { session })).matchedCount) throw ApiError.conflict('The staff role changed.');
      await Session.updateMany({ accountModel: 'Admin', account: id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'logout_all' } }, { session });
      await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email, role: actor.roleSlug }, action: 'staff.revoke_sessions',
        resource: { type: 'Admin', id }, context }, session);
    });
  },
  async getStaff(id: string) {
    const row = await Admin.findById(id)
      .select('name email status role lastLoginAt createdAt')
      .populate<{ role: { _id: Types.ObjectId; slug: string; name: string } | null }>('role', 'slug name')
      .lean<StaffLean>();
    if (!row) throw ApiError.notFound('Staff account');
    return toStaff(row);
  },

  // ---------- roles and the permission matrix ----------

  async listRoles() {
    const [roles, catalog] = await Promise.all([
      Role.find({})
        .sort({ isSystem: -1, name: 1 })
        .select('name slug description isSystem permissions')
        .populate<{ permissions: { key: string }[] }>('permissions', 'key')
        .lean<{ _id: Types.ObjectId; name: string; slug: string; description: string | null; isSystem: boolean; permissions: { key: string }[] }[]>(),
      Permission.find({}).select('key resource action').sort({ resource: 1, action: 1 }).lean<{ key: string; resource: string; action: string }[]>(),
    ]);
    return {
      roles: roles.map((r) => ({
        slug: r.slug,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        /** The Super Admin role always holds every permission, so the matrix does not edit it. */
        locked: r.slug === SUPER_ADMIN,
        permissions: r.permissions.map((p) => p.key).sort(),
      })),
      catalog: catalog.map((p) => ({ key: p.key, resource: p.resource, action: p.action })),
    };
  },

  /**
   * Sets a role's permissions. Escalation is blocked: a manager can only grant permissions they hold, and cannot remove
   * their own ability to manage roles. The Super Admin role is never edited.
   */
  async setRolePermissions(slug: string, keys: string[], actor: StaffActor, context?: RequestContextLite) {
    const role = await Role.findOne({ slug }).select('slug permissions').populate<{ permissions: { key: string }[] }>('permissions', 'key');
    if (!role) throw ApiError.notFound('Role');
    if (role.slug === SUPER_ADMIN) throw ApiError.conflict('The Super Admin role always has every permission and cannot be edited.');

    const catalog = await Permission.find({ key: { $in: keys } }).select('_id key').lean<{ _id: Types.ObjectId; key: string }[]>();
    const known = new Set(catalog.map((p) => p.key));
    const unknown = keys.filter((k) => !known.has(k));
    if (unknown.length) throw ApiError.badRequest(`Unknown permission: ${unknown[0]}`);

    if (keys.includes('*:manage')) throw ApiError.forbidden('Universal access belongs to the Super Admin role.');
    checkStaffAuthority(role, actor);
    const notHeld = keys.filter((k) => !hasPermission(actor.perms, k));
    if (notHeld.length) throw ApiError.forbidden(`You cannot grant permissions you do not hold: ${notHeld.join(', ')}`);

    if (actor.roleSlug === role.slug && hasPermission(actor.perms, 'role:manage') && !keys.includes('role:manage')) {
      throw ApiError.conflict('You cannot remove role:manage from your own role.');
    }

    const before = role.permissions.map((p) => p.key).sort();
    role.set('permissions', catalog.map((p) => p._id));
    await role.save();
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'role.update_permissions',
      resource: { type: 'Role', id: role._id },
      changes: { before: { permissions: before }, after: { permissions: [...keys].sort() } },
      context,
    });
    return { slug: role.slug, permissions: [...keys].sort() };
  },

  // ---------- audit log ----------

  async listAudit(query: AdminAuditQuery) {
    const filter: Record<string, unknown> = {};
    if (query.action) filter.action = query.action;
    if (query.resourceType) filter['resource.type'] = query.resourceType;
    if (query.resourceId) filter['resource.id'] = query.resourceId;
    if (query.actorId) filter['actor.id'] = query.actorId;
    if (query.result) filter.result = query.result;
    if (query.from || query.to) filter.createdAt = { ...(query.from && { $gte: query.from }), ...(query.to && { $lte: query.to }) };
    const [rows, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<
          {
            _id: Types.ObjectId;
            actor: { kind: string; id?: Types.ObjectId | null; email?: string | null; role?: string | null };
            action: string;
            result?: 'success' | 'failure';
            reason?: string | null;
            resource: { type: string; id?: Types.ObjectId | null };
            changes?: { before?: unknown; after?: unknown } | null;
            metadata?: Record<string, unknown> | null;
            ip?: string | null;
            requestId?: string | null;
            createdAt: Date;
          }[]
        >(),
      AuditLog.countDocuments(filter),
    ]);
    return {
      items: rows.map((r) => ({
        id: String(r._id),
        actor: { kind: r.actor.kind, id: r.actor.id ? String(r.actor.id) : null, email: r.actor.email ?? null, role: r.actor.role ?? null },
        action: r.action,
        result: r.result ?? 'success',
        reason: r.reason ?? null,
        resource: { type: r.resource.type, id: r.resource.id ? String(r.resource.id) : null },
        changes: r.changes ?? null,
        metadata: r.metadata ?? null,
        ip: r.ip ?? null,
        requestId: r.requestId ?? null,
        createdAt: new Date(r.createdAt).toISOString(),
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },

  async exportAudit(query: AdminAuditQuery) {
    const rows: string[][] = [];
    for (let page = 1; page <= 50; page++) {
      const result = await this.listAudit({ ...query, page, limit: 100 });
      rows.push(...result.items.map((entry) => [
        entry.createdAt, entry.requestId ?? '', entry.actor.id ?? '', entry.actor.role ?? '',
        entry.action, entry.resource.type, entry.resource.id ?? '', entry.result,
        entry.reason ?? '',
      ]));
      if (!result.pagination.hasNextPage) break;
    }
    return toCsv(['Timestamp', 'Request ID', 'Actor ID', 'Actor role', 'Action', 'Entity type', 'Entity ID', 'Result', 'Reason'], rows);
  },
};
