import type { RequestHandler } from 'express';
import type { Types } from 'mongoose';
import { COOKIE_NAMES } from '../config/security';
import { Admin, Employer, Role, User } from '../models';
import { ApiError } from '../utils/api-error';
import { hasPermission } from '../utils/permissions';
import { verifyAccessToken, type AccessTokenPayload } from '../utils/tokens';

function readToken(req: Parameters<RequestHandler>[0]): string | undefined {
  const cookieToken = req.cookies?.[COOKIE_NAMES.access] as string | undefined;
  if (cookieToken) return cookieToken;
  const header = req.get('authorization');
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}

/** Attaches `req.auth` when a valid token is present; never rejects. For public routes. */
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  const token = readToken(req);
  if (token) {
    try {
      const payload = verifyAccessToken(token);
      if (payload.kind !== 'User' || await accountIsActive(payload)) req.auth = payload;
    } catch {
      // Invalid/expired token on a public route: treat as anonymous.
    }
  }
  next();
};

/**
 * Access tokens are stateless and live for minutes, so a suspension would otherwise last until expiry. Job seekers and
 * employers are therefore checked against the database on each protected request.
 */
async function accountIsActive(payload: AccessTokenPayload): Promise<boolean> {
  if (payload.kind === 'Admin') {
    const admin = await Admin.findById(payload.sub).select('status credentialVersion').lean();
    return admin?.status === 'active' && (admin.credentialVersion ?? 0) === (payload.staffCredentialVersion ?? 0);
  }
  if (payload.kind === 'User') {
    const user = await User.findById(payload.sub).select('status credentialVersion').lean();
    return Boolean(user && user.status !== 'suspended' && (user.credentialVersion ?? 0) === (payload.userCredentialVersion ?? 0));
  }
  const row = await Employer.findById(payload.sub).select('status').lean();
  return Boolean(row) && row!.status !== 'suspended';
}

/** Rejects unless a valid token for one of the given account kinds is present and the account is still allowed in. */
export function requireAuth(...kinds: AccessTokenPayload['kind'][]): RequestHandler {
  return async (req, _res, next) => {
    const token = readToken(req);
    if (!token) return next(ApiError.unauthorized());
    try {
      req.auth = verifyAccessToken(token);
    } catch {
      return next(ApiError.unauthorized('Session expired or invalid'));
    }
    if (kinds.length && !kinds.includes(req.auth.kind)) return next(ApiError.forbidden());
    try {
      // Explicit staff routes also run requireStaff, which validates the account and resolves permissions in one pass.
      const checkedByStaffGate = req.auth.kind === 'Admin' && kinds.includes('Admin');
      if (!checkedByStaffGate && !(await accountIsActive(req.auth))) {
        return next(ApiError.unauthorized('Session expired or invalid'));
      }
    } catch (err) {
      return next(err);
    }
    next();
  };
}

/**
 * Staff gate for every admin route. The access token only proves identity. Before any route runs, this loads the
 * staff account and its role from the database, so a suspension, deletion or role change takes effect on the next
 * request. The token's own `perms` claim is replaced and never trusted for authorisation.
 */
export const requireStaff: RequestHandler = async (req, res, next) => {
  try {
    const admin = await Admin.findById(req.auth!.sub)
      .select('status role email name credentialVersion')
      .lean<{ status: string; role: Types.ObjectId; email: string; name: string; credentialVersion?: number }>();
    if (!admin || (admin.credentialVersion ?? 0) !== (req.auth!.staffCredentialVersion ?? 0)) {
      return next(ApiError.unauthorized('Session expired or invalid'));
    }
    if (admin.status !== 'active') return next(ApiError.forbidden('This staff account is not active.'));
    const role = await Role.findById(admin.role)
      .select('slug')
      .populate<{ permissions: { key: string }[] }>('permissions', 'key')
      .lean<{ slug: string; permissions: { key: string }[] } | null>();
    if (!role) return next(ApiError.forbidden('This staff account has no assigned role.'));
    const perms = role.permissions.map((p) => p.key);
    req.auth!.perms = perms;
    /** Who is acting and what they may do, resolved from the database for this request only. */
    res.locals.staff = { id: req.auth!.sub, email: admin.email, roleSlug: role.slug, perms };
    next();
  } catch (err) {
    next(err);
  }
};

/** Staff RBAC check. Use after `requireAuth('Admin')`. Permission keys look like `job:publish`. */
export function requirePermission(...permissions: string[]): RequestHandler {
  return (req, _res, next) => {
    const ok = permissions.every((p) => hasPermission(req.auth?.perms, p));
    return ok ? next() : next(ApiError.forbidden());
  };
}
