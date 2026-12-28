import type { CompanyRole, EmployerCompanyCreateInput, EmployerCompanyUpdateInput, EmployerMemberInviteInput } from '@jobsetu/shared';
import { COMPANY_ROLE_LABELS } from '@jobsetu/shared';
import { randomBytes, createHash } from 'node:crypto';
import type { Types } from 'mongoose';
import { env } from '../config/env';
import { AuditLog, Company, CompanyInvite, CompanyMember, Employer } from '../models';
import { ApiError } from '../utils/api-error';
import { recordAudit, type AuditEntry } from './audit.service';
import { companyService } from './company.service';
import { sendMail } from './mail/mail.service';
import { mailTemplates } from './mail/templates';
import type { CompanyContext } from '../middleware/company-access';
import { buildPagination, skipFor } from '../utils/pagination';

type Actor = { kind: 'Employer'; id: string; email: string };
type Context = AuditEntry['context'];

const FREE_MAIL = new Set(['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'rediffmail.com', 'protonmail.com', 'aol.com']);
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '').toLowerCase();
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

async function employerEmail(id: string): Promise<{ email: string; name: string } | null> {
  return Employer.findById(id).select('email name').lean<{ email: string; name: string }>();
}

export const employerCompanyService = {
  /**
   * Onboarding: an employer creates or claims a company. The creator becomes its owner. The company is not verified
   * until staff check it. Near-duplicates are refused unless the employer confirms they are a different company.
   */
  async create(input: EmployerCompanyCreateInput, actor: Actor, context: Context) {
    const created = await companyService.create(
      { ...input, type: input.type ?? 'private' } as never,
      { kind: 'Employer', id: actor.id, email: actor.email },
      context,
    );
    await CompanyMember.create({ company: created.id, employer: actor.id, role: 'owner', addedBy: actor.id });
    return created;
  },

  /** Companies this employer belongs to, with their role. Never lists companies they are not part of. */
  async myCompanies(employerId: string) {
    const rows = await CompanyMember.find({ employer: employerId, removedAt: null })
      .sort({ createdAt: 1 })
      .populate<{ company: { _id: Types.ObjectId; name: string; slug: string; isVerified: boolean; isDeleted: boolean; verification?: { status: string } } | null }>('company', 'name slug isVerified verification isDeleted')
      .lean<{ role: CompanyRole; company: { _id: Types.ObjectId; name: string; slug: string; isVerified: boolean; verification?: { status: string } } | null }[]>();
    return rows
      .filter((r) => r.company)
      .map((r) => ({
        companyId: String(r.company!._id),
        name: r.company!.name,
        slug: r.company!.slug,
        role: r.role,
        roleLabel: COMPANY_ROLE_LABELS[r.role],
        isVerified: Boolean(r.company!.isVerified),
        verificationStatus: r.company!.verification?.status ?? 'none',
      }));
  },

  async profile(companyId: string) {
    const c = await Company.findById(companyId).lean<Record<string, unknown> & { _id: Types.ObjectId }>();
    if (!c) throw ApiError.notFound('Company');
    return {
      id: String(c._id),
      name: c.name,
      slug: c.slug,
      type: c.type,
      industry: (c.industry as string | null) ?? null,
      website: (c.website as string | null) ?? null,
      headquarters: (c.headquarters as string | null) ?? null,
      description: (c.description as string | null) ?? null,
      size: (c.size as string | null) ?? null,
      foundedYear: (c.foundedYear as number | null) ?? null,
      logoUrl: (c.logo as { url?: string } | null)?.url ?? null,
      socialLinks: (c.socialLinks as Record<string, string | null> | null) ?? {},
      isVerified: Boolean(c.isVerified),
      verification: {
        status: (c.verification as { status?: string } | undefined)?.status ?? 'none',
        officialEmail: (c.verification as { officialEmail?: string | null } | undefined)?.officialEmail ?? null,
        requestedWebsite: (c.verification as { requestedWebsite?: string | null } | undefined)?.requestedWebsite ?? null,
        decisionNote: c.verification && typeof c.verification === 'object' && 'status' in c.verification && c.verification.status === 'rejected'
          ? (c.verification as { decisionNote?: string | null; note?: string | null }).decisionNote
            ?? (c.verification as { note?: string | null }).note ?? null : null,
      },
    };
  },

  /** Profile edits. Verification itself is never changed here: it is a staff decision. */
  async updateProfile(ctx: CompanyContext, input: EmployerCompanyUpdateInput, actor: Actor, context: Context) {
    const doc = await Company.findById(ctx.companyId);
    if (!doc) throw ApiError.notFound('Company');
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const { logoUrl, ...rest } = input;
    const changes: Record<string, unknown> = { ...rest };
    if (logoUrl !== undefined) changes.logo = logoUrl ? { url: logoUrl, publicId: `external:${doc.slug}` } : null;
    for (const [key, value] of Object.entries(changes)) {
      const current = (doc as unknown as Record<string, unknown>)[key];
      if (JSON.stringify(current ?? null) === JSON.stringify(value ?? null)) continue;
      before[key] = current ?? null;
      after[key] = value ?? null;
      doc.set(key, value);
    }
    if (Object.keys(after).length) {
      await doc.save();
      await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.profile_update', resource: { type: 'Company', id: doc._id }, changes: { before, after }, metadata: { companyId: String(doc._id) }, context });
    }
    return this.profile(ctx.companyId);
  },

  /**
   * Asks staff to verify the company. The official email must sit on the company's own website domain: a company
   * cannot be verified through a personal mailbox. Free-mail providers are refused outright.
   */
  async requestVerification(ctx: CompanyContext, input: { officialEmail: string; officialPhone?: string | null; website: string; note?: string | null }, actor: Actor, context: Context) {
    const domain = input.officialEmail.split('@')[1] ?? '';
    if (FREE_MAIL.has(domain)) throw ApiError.badRequest('Use the company’s own email address, not a free email provider.');
    const webHost = hostOf(input.website);
    if (domain !== webHost && !domain.endsWith(`.${webHost}`)) {
      throw ApiError.badRequest(`The official email must be on the company website domain (${webHost}).`);
    }
    const doc = await Company.findById(ctx.companyId);
    if (!doc) throw ApiError.notFound('Company');
    if (doc.isVerified) throw ApiError.conflict('This company is already verified.');
    const result = await Company.updateOne({ _id: doc._id, isVerified: { $ne: true }, 'verification.status': { $ne: 'requested' } }, { $set: { verification: {
      status: 'requested',
      requestedWebsite: input.website,
      officialEmail: input.officialEmail,
      officialPhone: input.officialPhone ?? null,
      requestedBy: actor.id,
      requestedAt: new Date(),
      reviewedBy: null,
      reviewedAt: null,
      note: input.note ?? null,
      decisionNote: null,
    } } }, { runValidators: true });
    if (!result.matchedCount) throw ApiError.conflict('This company already has a pending verification request or has been verified.');
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.verification_request', resource: { type: 'Company', id: doc._id }, changes: { after: { status: 'requested', domain: webHost } }, metadata: { companyId: String(doc._id) }, context });
    return this.profile(ctx.companyId);
  },

  // ---------- team ----------

  async members(companyId: string) {
    const rows = await CompanyMember.find({ company: companyId, removedAt: null })
      .sort({ createdAt: 1 })
      .populate<{ employer: { _id: Types.ObjectId; name: string; email: string } | null }>('employer', 'name email')
      .lean<{ _id: Types.ObjectId; role: CompanyRole; createdAt: Date; employer: { _id: Types.ObjectId; name: string; email: string } | null }[]>();
    return rows
      .filter((r) => r.employer)
      .map((r) => ({ id: String(r._id), employerId: String(r.employer!._id), name: r.employer!.name, email: r.employer!.email, role: r.role, roleLabel: COMPANY_ROLE_LABELS[r.role], joinedAt: new Date(r.createdAt).toISOString() }));
  },

  async pendingInvites(companyId: string) {
    const rows = await CompanyInvite.find({ company: companyId, acceptedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .lean<{ _id: Types.ObjectId; email: string; role: CompanyRole; expiresAt: Date }[]>();
    return rows.map((r) => ({ id: String(r._id), email: r.email, role: r.role, roleLabel: COMPANY_ROLE_LABELS[r.role], expiresAt: new Date(r.expiresAt).toISOString() }));
  },

  /** Owners invite recruiters and hiring managers. Ownership moves only through a deliberate role change. */
  async invite(ctx: CompanyContext, input: EmployerMemberInviteInput, actor: Actor, context: Context) {
    if (input.role === 'owner') throw ApiError.badRequest('Invite recruiters or hiring managers. Owner access is granted by changing an existing member’s role.');
    const company = await Company.findById(ctx.companyId).select('name').lean<{ name: string }>();
    if (!company) throw ApiError.notFound('Company');
    const email = input.email.toLowerCase();
    const existingMember = await Employer.findOne({ email }).select('_id').lean<{ _id: Types.ObjectId }>();
    if (existingMember && (await CompanyMember.exists({ company: ctx.companyId, employer: existingMember._id, removedAt: null }))) {
      throw ApiError.conflict('This person is already on the team.');
    }
    const pending = await CompanyInvite.exists({ company: ctx.companyId, email, acceptedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } });
    if (pending) throw ApiError.conflict('An invitation is already waiting for this email address. Revoke it first to send a new one.');

    const token = randomBytes(32).toString('base64url');
    const invite = await CompanyInvite.create({ company: ctx.companyId, email, role: input.role, tokenHash: sha(token), invitedBy: actor.id });
    const link = `${env.WEB_APP_URL}/employer/invite?token=${encodeURIComponent(token)}`;
    await sendMail(mailTemplates.companyInvite(email, actor.email, company.name, COMPANY_ROLE_LABELS[input.role], link));
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.invite', resource: { type: 'Company', id: ctx.companyId }, changes: { after: { invitedEmail: email, role: input.role } }, metadata: { companyId: ctx.companyId, inviteId: String(invite._id) }, context });
    return { id: String(invite._id), email, role: input.role, expiresAt: new Date(invite.expiresAt).toISOString() };
  },

  /** The invitee accepts while signed in with the invited address. The token is single use. */
  async acceptInvite(token: string, actor: Actor, context: Context) {
    const invite = await CompanyInvite.findOne({ tokenHash: sha(token) }).lean<{ _id: Types.ObjectId; company: Types.ObjectId; email: string; role: CompanyRole; expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null }>();
    if (!invite || invite.revokedAt || invite.acceptedAt || new Date(invite.expiresAt) < new Date()) {
      throw ApiError.notFound('Invitation');
    }
    if (invite.email !== actor.email.toLowerCase()) {
      throw ApiError.forbidden('This invitation was sent to a different email address. Sign in with that address to accept it.');
    }
    const alreadyMember = await CompanyMember.exists({ company: invite.company, employer: actor.id, removedAt: null });
    if (alreadyMember) throw ApiError.conflict('You are already on this team.');
    await CompanyMember.create({ company: invite.company, employer: actor.id, role: invite.role, addedBy: null });
    await CompanyInvite.updateOne({ _id: invite._id }, { $set: { acceptedAt: new Date(), acceptedBy: actor.id } });
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.invite_accept', resource: { type: 'Company', id: invite.company }, changes: { after: { role: invite.role } }, metadata: { companyId: String(invite.company) }, context });
    return { companyId: String(invite.company), role: invite.role };
  },

  async revokeInvite(ctx: CompanyContext, inviteId: string, actor: Actor, context: Context) {
    const res = await CompanyInvite.updateOne({ _id: inviteId, company: ctx.companyId, acceptedAt: null, revokedAt: null }, { $set: { revokedAt: new Date() } });
    if (res.matchedCount === 0) throw ApiError.notFound('Invitation');
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.invite_revoke', resource: { type: 'Company', id: ctx.companyId }, metadata: { companyId: ctx.companyId, inviteId }, context });
  },

  /** Changes a member's role. Nobody changes their own role, and the last owner cannot be demoted or removed. */
  async changeRole(ctx: CompanyContext, memberId: string, role: CompanyRole, actor: Actor, context: Context) {
    const member = await CompanyMember.findOne({ _id: memberId, company: ctx.companyId, removedAt: null }).lean<{ _id: Types.ObjectId; employer: Types.ObjectId; role: CompanyRole }>();
    if (!member) throw ApiError.notFound('Member');
    if (String(member.employer) === actor.id) throw ApiError.conflict('You cannot change your own role.');
    if (member.role === 'owner' && role !== 'owner' && (await this.ownerCount(ctx.companyId)) <= 1) {
      throw ApiError.conflict('A company must keep at least one owner.');
    }
    await CompanyMember.updateOne({ _id: member._id }, { $set: { role } });
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.member_role', resource: { type: 'Company', id: ctx.companyId }, changes: { before: { role: member.role }, after: { role } }, metadata: { companyId: ctx.companyId, memberId }, context });
    return { id: memberId, role };
  },

  async removeMember(ctx: CompanyContext, memberId: string, actor: Actor, context: Context) {
    const member = await CompanyMember.findOne({ _id: memberId, company: ctx.companyId, removedAt: null }).lean<{ _id: Types.ObjectId; employer: Types.ObjectId; role: CompanyRole }>();
    if (!member) throw ApiError.notFound('Member');
    if (String(member.employer) === actor.id) throw ApiError.conflict('You cannot remove yourself. Ask another owner.');
    if (member.role === 'owner' && (await this.ownerCount(ctx.companyId)) <= 1) throw ApiError.conflict('A company must keep at least one owner.');
    await CompanyMember.updateOne({ _id: member._id }, { $set: { removedAt: new Date() } });
    const who = await employerEmail(String(member.employer));
    await recordAudit({ actor: { kind: 'Employer', id: actor.id, email: actor.email }, action: 'company.member_remove', resource: { type: 'Company', id: ctx.companyId }, changes: { before: { role: member.role } }, metadata: { companyId: ctx.companyId, removedEmail: who?.email ? `${who.email.charAt(0)}***` : null }, context });
  },

  async ownerCount(companyId: string): Promise<number> {
    return CompanyMember.countDocuments({ company: companyId, role: 'owner', removedAt: null });
  },

  /** Company-level activity: profile, team, verification and every submission decision for this company. */
  async activity(companyId: string, query: { page: number; limit: number }) {
    const filter = { $or: [{ 'resource.id': companyId }, { 'metadata.companyId': companyId }] };
    const [rows, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(query.page, query.limit)).limit(query.limit).lean<{ _id: Types.ObjectId; actor: { kind: string; email: string | null }; action: string; resource: { type: string }; createdAt: Date }[]>(),
      AuditLog.countDocuments(filter),
    ]);
    return {
      items: rows.map((r) => ({ id: String(r._id), actor: r.actor.email ?? r.actor.kind, action: r.action, resourceType: r.resource.type, createdAt: new Date(r.createdAt).toISOString() })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },
};

