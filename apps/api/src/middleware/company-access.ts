import type { CompanyPermission, CompanyRole } from '@jobsetu/shared';
import { COMPANY_ROLE_PERMISSIONS } from '@jobsetu/shared';
import type { RequestHandler } from 'express';
import { CompanyMember, Employer } from '../models';
import { ApiError } from '../utils/api-error';
import { objectIdValid } from '../utils/object-id';
import { env } from '../config/env';

export interface CompanyContext {
  companyId: string;
  employerId: string;
  role: CompanyRole;
  permissions: readonly CompanyPermission[];
}

/**
 * Tenant boundary for the employer portal. Resolves the caller's membership in the company named by `:companyId`.
 * A company the caller does not belong to is answered with 404, the same as a company that does not exist, so the
 * portal never reveals whether another employer's company is real.
 */
export function requireCompanyMember(permission?: CompanyPermission): RequestHandler {
  return async (req, res, next) => {
    try {
      const companyId = String(req.params.companyId ?? '');
      if (!objectIdValid(companyId)) return next(ApiError.notFound('Company'));
      if (req.auth?.kind !== 'Employer') return next(ApiError.forbidden('Only employer accounts can use the employer portal.'));
      const membership = await CompanyMember.findOne({ company: companyId, employer: req.auth.sub, removedAt: null })
        .select('role')
        .lean<{ role: CompanyRole } | null>();
      if (!membership) return next(ApiError.notFound('Company'));
      const permissions = COMPANY_ROLE_PERMISSIONS[membership.role];
      if (permission && !permissions.includes(permission)) {
        return next(ApiError.forbidden('Your role in this company does not allow this action.'));
      }
      const ctx: CompanyContext = { companyId, employerId: req.auth.sub, role: membership.role, permissions };
      res.locals.company = ctx;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const companyOf = (res: { locals: Record<string, unknown> }): CompanyContext => {
  const ctx = res.locals.company as CompanyContext | undefined;
  if (!ctx) throw ApiError.notFound('Company');
  return ctx;
};

export interface EmployerContext {
  id: string;
  email: string;
  emailVerified: boolean;
  approved: boolean;
}

/** Loads the employer account for every portal request. Suspended accounts are refused even with a valid token. */
export const loadEmployer: RequestHandler = async (req, res, next) => {
  try {
    if (req.auth?.kind !== 'Employer') return next(ApiError.forbidden('Only employer accounts can use the employer portal.'));
    const account = await Employer.findById(req.auth.sub)
      .select('email status emailVerifiedAt')
      .lean<{ email: string; status: string; emailVerifiedAt: Date | null } | null>();
    if (!account) return next(ApiError.unauthorized('Session expired or invalid'));
    if (account.status === 'suspended') return next(ApiError.forbidden('This employer account is suspended. Contact support.'));
    const ctx: EmployerContext = { id: req.auth.sub, email: account.email, emailVerified: Boolean(account.emailVerifiedAt), approved: account.status === 'active' };
    res.locals.employer = ctx;
    next();
  } catch (err) {
    next(err);
  }
};

/** Actions that create, invite or publish anything need a verified email address first. */
export const requireVerifiedEmail: RequestHandler = (_req, res, next) => {
  const ctx = res.locals.employer as EmployerContext | undefined;
  if (!ctx?.emailVerified) return next(ApiError.forbidden('Verify your email address before creating or inviting.'));
  next();
};

export const requireApprovedSubmission: RequestHandler = (_req, res, next) => {
  if (env.REQUIRE_APPROVED_EMPLOYER_SUBMISSIONS && !res.locals.employer?.approved) {
    return next(ApiError.forbidden('An administrator must approve your employer account before you submit a listing.'));
  }
  next();
};

export const employerOf = (res: { locals: Record<string, unknown> }): EmployerContext => {
  const ctx = res.locals.employer as EmployerContext | undefined;
  if (!ctx) throw ApiError.unauthorized();
  return ctx;
};
