import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { ClientSession, Model, Types } from 'mongoose';
import type { z } from 'zod';
import {
  ERROR_CODES,
  type AccountKind,
  type AccountType,
  type ActivityType,
  type AuthAccountDTO,
  type employerRegisterSchema,
  type RegisterInput,
  type UpdateProfileInput,
} from '@jobsetu/shared';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { Admin, Employer, Permission, Role, Session, User } from '../models';
import { ApiError } from '../utils/api-error';
import { durationToMs } from '../utils/duration';
import { hashPassword, verifyPassword } from '../utils/password';
import {
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/tokens';
import { activityService, describeDevice, maskIp } from './activity.service';
import { recordAudit } from './audit.service';
import { notificationService } from './notification.service';
import { sendMail } from './mail/mail.service';
import { mailTemplates } from './mail/templates';

// ---------- Policy ----------
export const AUTH_POLICY = {
  maxFailedLogins: 5,
  lockMs: 15 * 60 * 1000,
  verifyEmailHours: 24,
  resetPasswordMinutes: 60,
  /** A just-rotated token presented again within this window is a benign multi-tab race, not theft. */
  rotationGraceMs: 30 * 1000,
} as const;

const KIND_BY_TYPE: Record<AccountType, AccountKind> = { user: 'User', employer: 'Employer', admin: 'Admin' };
export const kindFromType = (t: AccountType): AccountKind => KIND_BY_TYPE[t];

export interface RequestContext {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessMaxAgeMs: number;
  refreshMaxAgeMs: number;
}

/** Fields common to User / Employer / Admin documents that auth needs. */
interface AccountShape {
  _id: Types.ObjectId;
  name: string;
  email: string;
  phone?: string | null;
  status: 'pending' | 'active' | 'suspended';
  emailVerifiedAt?: Date | null;
  passwordHash?: string | null;
  failedLoginAttempts?: number;
  lockedUntil?: Date | null;
  emailVerification?: { tokenHash?: string | null; expiresAt?: Date | null } | null;
  passwordReset?: { tokenHash?: string | null; expiresAt?: Date | null } | null;
  companyName?: string | null;
  role?: Types.ObjectId;
  credentialVersion?: number;
  createdAt: Date;
}

const MODELS: Record<AccountKind, Model<AccountShape>> = {
  User: User as unknown as Model<AccountShape>,
  Employer: Employer as unknown as Model<AccountShape>,
  Admin: Admin as unknown as Model<AccountShape>,
};

const SECRET_FIELDS = '+passwordHash +failedLoginAttempts +lockedUntil';

// bcrypt work for unknown emails, so response time doesn't reveal which accounts exist.
let dummyHash: string | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync('timing-equaliser-not-a-password', env.BCRYPT_SALT_ROUNDS));

const ipHash = (ip?: string | null) => (ip ? hashToken(`ip:${ip}`) : null);

// ---------- Mapping ----------
async function toAccountDTO(kind: AccountKind, a: AccountShape): Promise<AuthAccountDTO> {
  const dto: AuthAccountDTO = {
    id: a._id.toString(),
    kind,
    name: a.name,
    email: a.email,
    phone: a.phone ?? null,
    emailVerified: Boolean(a.emailVerifiedAt),
    status: a.status,
    createdAt: new Date(a.createdAt).toISOString(),
  };
  if (kind === 'Employer') dto.companyName = a.companyName ?? null;
  if (kind === 'Admin') {
    const { role, permissions } = await loadRole(a.role);
    dto.role = role;
    dto.permissions = permissions;
  }
  return dto;
}

async function loadRole(roleId: Types.ObjectId | undefined) {
  const role = roleId ? await Role.findById(roleId).select('slug name permissions').lean() : null;
  if (!role) throw ApiError.forbidden('This staff account has no assigned role.');
  const perms = await Permission.find({ _id: { $in: role.permissions } }).select('key').lean();
  return { role: { slug: role.slug, name: role.name }, permissions: perms.map((p) => p.key) };
}

// ---------- Sessions ----------
async function issueSession(
  kind: AccountKind,
  account: AccountShape,
  ctx: RequestContext,
  family: string = crypto.randomUUID(),
  transaction?: ClientSession,
): Promise<IssuedTokens> {
  const perms = kind === 'Admin' ? (await loadRole(account.role)).permissions : undefined;
  const staffCredentialVersion = kind === 'Admin' ? (account.credentialVersion ?? 0) : undefined;
  const userCredentialVersion = kind === 'User' ? (account.credentialVersion ?? 0) : undefined;
  const jti = generateOpaqueToken(24);
  const accessMaxAgeMs = durationToMs(env.JWT_ACCESS_TTL);
  const refreshMaxAgeMs = durationToMs(env.JWT_REFRESH_TTL);
  const sub = account._id.toString();
  const accessToken = signAccessToken({ sub, kind, perms, staffCredentialVersion, userCredentialVersion });
  const refreshToken = signRefreshToken(sub, kind, jti, staffCredentialVersion, userCredentialVersion);
  await new Session({
    account: account._id,
    accountModel: kind,
    tokenHash: hashToken(jti),
    family,
    expiresAt: new Date(Date.now() + refreshMaxAgeMs),
    userAgent: ctx.userAgent?.slice(0, 300) ?? null,
    ipHash: ipHash(ctx.ip),
  }).save({ session: transaction });
  return { accessToken, refreshToken, accessMaxAgeMs, refreshMaxAgeMs };
}

async function revokeAllSessions(kind: AccountKind, accountId: Types.ObjectId | string, reason: 'logout_all' | 'password_changed') {
  await Session.updateMany(
    { account: accountId, accountModel: kind, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

// ---------- Helpers ----------
async function findAccount(kind: AccountKind, id: string, withSecrets = false) {
  const query = MODELS[kind].findById(id);
  if (withSecrets) query.select(SECRET_FIELDS);
  const account = await query.exec();
  if (!account) throw ApiError.unauthorized('Account no longer exists');
  return account;
}

function assertCanSignIn(kind: AccountKind, account: AccountShape) {
  if (account.status === 'suspended') throw ApiError.forbidden('This account has been suspended. Contact support.');
  if (kind === 'Admin' && account.status !== 'active') throw ApiError.forbidden('This staff account is not active');
}

async function startEmailVerification(account: AccountShape & { save(): Promise<unknown> }) {
  const token = generateOpaqueToken();
  account.emailVerification = {
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + AUTH_POLICY.verifyEmailHours * 3_600_000),
  };
  await account.save();
  const link = `${env.WEB_APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
  await sendMail(mailTemplates.verifyEmail(account.email, account.name, link, AUTH_POLICY.verifyEmailHours));
}

async function assertEmailFree(kind: AccountKind, email: string) {
  if (await MODELS[kind].exists({ email })) {
    throw ApiError.conflict('An account with this email already exists. Try signing in instead.');
  }
}

const settingsPath = (kind: AccountKind) => (kind === 'User' ? '/dashboard/settings' : '/account');

async function wantsSecurityEmail(kind: AccountKind, id: Types.ObjectId) {
  if (kind !== 'User') return true;
  const u = await User.findById(id).select('notificationPreferences').lean();
  return u?.notificationPreferences?.email?.securityAlerts ?? true;
}

/** Records the sign-in and raises a security notification when it comes from a new device. */
async function afterSignIn(kind: AccountKind, account: AccountShape, type: ActivityType, ctx: RequestContext) {
  const { newDevice } = await activityService.record(kind, account._id, type, ctx);
  if (!newDevice) return;
  const device = describeDevice(ctx.userAgent) ?? 'an unknown device';
  const ip = maskIp(ctx.ip);
  await notificationService.create(kind, account._id, {
    type: 'security',
    title: 'New sign-in to your account',
    message: `Signed in from ${device}${ip ? ` (IP ${ip})` : ''}. If this wasn't you, change your password.`,
    link: settingsPath(kind),
  });
  if (await wantsSecurityEmail(kind, account._id)) {
    await sendMail(mailTemplates.newSignIn(account.email, account.name, device, ip, `${env.WEB_APP_URL}${settingsPath(kind)}`));
  }
}

async function securityEvent(kind: AccountKind, account: AccountShape, type: ActivityType, title: string, ctx: RequestContext) {
  await activityService.record(kind, account._id, type, ctx);
  await notificationService.create(kind, account._id, {
    type: 'security',
    title,
    message: "Other sessions were signed out. If this wasn't you, reset your password immediately.",
    link: settingsPath(kind),
  });
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

// ---------- Public API ----------
export const authService = {
  async register(input: RegisterInput, ctx: RequestContext) {
    if (!env.ALLOW_USER_REGISTRATION) throw ApiError.forbidden('Job seeker registration is paused.');
    await assertEmailFree('User', input.email);
    const user = await MODELS.User.create({
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      status: 'active',
    });
    await startEmailVerification(user);
    await activityService.record('User', user._id, 'register', ctx);
    const tokens = await issueSession('User', user, ctx);
    return { account: await toAccountDTO('User', user), tokens };
  },

  async registerEmployer(input: z.output<typeof employerRegisterSchema>, ctx: RequestContext) {
    if (!env.ALLOW_EMPLOYER_REGISTRATION) throw ApiError.forbidden('Employer registration is paused.');
    await assertEmailFree('Employer', input.email);
    const employer = await MODELS.Employer.create({
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      phone: input.phone ?? null,
      designation: input.designation ?? null,
      companyName: input.companyName,
      status: 'pending',
    });
    await startEmailVerification(employer);
    await sendMail(mailTemplates.employerReceived(employer.email, employer.name, input.companyName));
    await activityService.record('Employer', employer._id, 'register', ctx);
    const tokens = await issueSession('Employer', employer, ctx);
    return { account: await toAccountDTO('Employer', employer), tokens };
  },

  async login(kind: AccountKind, email: string, password: string, ctx: RequestContext) {
    const account = await MODELS[kind].findOne({ email }).select(SECRET_FIELDS).exec();

    if (!account) {
      await verifyPassword(password, getDummyHash());
      if (kind === 'Admin') await recordAudit({ actor: { kind: 'Admin' }, action: 'auth.login_failed', resource: { type: 'Admin' }, result: 'failure', reason: 'unknown_account', context: ctx });
      throw ApiError.unauthorized('Incorrect email or password');
    }
    if (account.lockedUntil && account.lockedUntil.getTime() > Date.now()) {
      if (kind === 'Admin') await recordAudit({ actor: { kind: 'Admin', id: account._id }, action: 'auth.login_failed', resource: { type: 'Admin', id: account._id }, result: 'failure', reason: 'locked', context: ctx });
      const minutes = Math.ceil((account.lockedUntil.getTime() - Date.now()) / 60_000);
      throw new ApiError(429, ERROR_CODES.RATE_LIMITED, `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    }

    // Google-only accounts have no password: still spend bcrypt time, then fail generically.
    const passwordOk = account.passwordHash
      ? await verifyPassword(password, account.passwordHash)
      : (await verifyPassword(password, getDummyHash()), false);
    if (!passwordOk) {
      await activityService.record(kind, account._id, 'login_failed', ctx);
      const attempts = (account.failedLoginAttempts ?? 0) + 1;
      const lock = attempts >= AUTH_POLICY.maxFailedLogins;
      await MODELS[kind].updateOne(
        { _id: account._id },
        lock
          ? { $set: { failedLoginAttempts: 0, lockedUntil: new Date(Date.now() + AUTH_POLICY.lockMs) } }
          : { $set: { failedLoginAttempts: attempts } },
      );
      if (lock) logger.warn({ kind, accountId: account._id.toString() }, 'Account temporarily locked after failed logins');
      if (kind === 'Admin') await recordAudit({ actor: { kind: 'Admin', id: account._id }, action: 'auth.login_failed', resource: { type: 'Admin', id: account._id }, result: 'failure', reason: 'incorrect_password', context: ctx });
      throw ApiError.unauthorized('Incorrect email or password');
    }

    try {
      assertCanSignIn(kind, account);
    } catch (err) {
      if (kind === 'Admin') await recordAudit({ actor: { kind: 'Admin', id: account._id }, action: 'auth.login_failed', resource: { type: 'Admin', id: account._id }, result: 'failure', reason: 'account_ineligible', context: ctx });
      throw err;
    }
    const authAccount = await toAccountDTO(kind, account);
    await MODELS[kind].updateOne(
      { _id: account._id },
      { $set: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() } },
    );
    await afterSignIn(kind, account, 'login', ctx);
    const tokens = await issueSession(kind, account, ctx);
    if (kind === 'Admin') {
      await recordAudit({
        actor: { kind, id: account._id, email: account.email },
        action: 'auth.login',
        resource: { type: 'Admin', id: account._id },
        context: ctx,
      });
    }
    return { account: authAccount, tokens };
  },

  /**
   * Signs in (or signs up) a job seeker with a verified Google identity.
   * Matching order: Google `sub` -> verified email (links the accounts) -> new account.
   */
  async googleSignIn(profile: GoogleProfile, ctx: RequestContext) {
    if (!profile.emailVerified) throw ApiError.forbidden('Your Google email address is not verified');
    const email = profile.email.trim().toLowerCase();
    let user = await MODELS.User.findOne({ googleId: profile.sub }).select('+googleId').exec();
    let event: ActivityType | null = null;

    if (!user) {
      user = await MODELS.User.findOne({ email }).select('+googleId').exec();
      if (user) {
        const existing = user.get('googleId') as string | null | undefined;
        if (existing && existing !== profile.sub) throw ApiError.conflict('This email is linked to a different Google account');
        user.set('googleId', profile.sub);
        user.emailVerifiedAt ??= new Date();
        await user.save();
        event = 'google_linked';
      } else {
        if (!env.ALLOW_USER_REGISTRATION) throw ApiError.forbidden('Job seeker registration is paused.');
        const name = profile.name && profile.name.trim().length >= 2 ? profile.name.trim().slice(0, 80) : 'DharamAiTech member';
        user = await MODELS.User.create({ name, email, googleId: profile.sub, emailVerifiedAt: new Date(), status: 'active' });
        event = 'register';
      }
    }

    assertCanSignIn('User', user);
    await MODELS.User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    if (event) await activityService.record('User', user._id, event, ctx, { provider: 'google' });
    await afterSignIn('User', user, 'login_google', ctx);
    const tokens = await issueSession('User', user, ctx);
    return { account: await toAccountDTO('User', user), tokens, created: event === 'register' };
  },

  /** Rotates a refresh token. Replaying a rotated token revokes the whole session family. */
  async refresh(refreshToken: string | undefined, ctx: RequestContext) {
    if (!refreshToken) throw ApiError.unauthorized('No session');
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw ApiError.unauthorized('Session expired. Please sign in again.');
    }

    const session = await Session.findOne({ tokenHash: hashToken(payload.jti) });
    if (!session || session.accountModel !== payload.kind || session.account.toString() !== payload.sub) {
      throw ApiError.unauthorized('Session not found');
    }

    if (session.revokedAt) {
      const withinGrace =
        session.revokedReason === 'rotated' && Date.now() - session.revokedAt.getTime() < AUTH_POLICY.rotationGraceMs;
      if (withinGrace) throw ApiError.conflict('The session was refreshed by another request. Retry with the latest cookies.');
      if (session.revokedReason === 'rotated') {
        await Session.updateMany(
          { family: session.family, revokedAt: null },
          { $set: { revokedAt: new Date(), revokedReason: 'reuse_detected' } },
        );
        logger.warn({ kind: payload.kind, accountId: payload.sub, family: session.family }, 'Refresh token reuse detected — family revoked');
      }
      throw ApiError.unauthorized('Session expired. Please sign in again.');
    }

    const kind = payload.kind;
    const account = await MODELS[kind].findById(payload.sub).exec();
    if (!account) throw ApiError.unauthorized('Account no longer exists');
    if (kind === 'Admin' && (account.credentialVersion ?? 0) !== (payload.staffCredentialVersion ?? 0)) {
      throw ApiError.unauthorized('Session expired. Please sign in again.');
    }
    if (kind === 'User' && (account.credentialVersion ?? 0) !== (payload.userCredentialVersion ?? 0)) {
      throw ApiError.unauthorized('Session expired. Please sign in again.');
    }
    assertCanSignIn(kind, account);

    const details = await toAccountDTO(kind, account);
    const tokens = await Session.db.transaction(async (transaction) => {
      const claimed = await Session.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'rotated', lastUsedAt: new Date() } },
        { session: transaction },
      );
      if (!claimed.matchedCount) throw ApiError.conflict('The session changed during refresh. Retry with the latest cookies.');
      return issueSession(kind, account, ctx, session.family, transaction);
    });
    return { account: details, tokens };
  },

  /** Revokes the presented refresh token. Idempotent; never throws for bad tokens. */
  async logout(refreshToken: string | undefined) {
    if (!refreshToken) return;
    try {
      const { jti, sub, kind } = verifyRefreshToken(refreshToken);
      await activityService.record(kind, sub, 'logout');
      await Session.updateOne(
        { tokenHash: hashToken(jti), revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
      );
    } catch {
      // Expired/forged token: nothing to revoke.
    }
  },

  async logoutAll(kind: AccountKind, id: string, ctx: RequestContext = {}) {
    await revokeAllSessions(kind, id, 'logout_all');
    await activityService.record(kind, id, 'logout_all', ctx);
  },

  async me(kind: AccountKind, id: string, staffCredentialVersion = 0, userCredentialVersion = 0) {
    const account = await findAccount(kind, id);
    if (kind === 'Admin') {
      if ((account.credentialVersion ?? 0) !== staffCredentialVersion) throw ApiError.unauthorized('Session expired. Please sign in again.');
      assertCanSignIn(kind, account);
    }
    if (kind === 'User') {
      if ((account.credentialVersion ?? 0) !== userCredentialVersion) throw ApiError.unauthorized('Session expired. Please sign in again.');
      assertCanSignIn(kind, account);
    }
    if (kind === 'Employer') assertCanSignIn(kind, account);
    return toAccountDTO(kind, account);
  },

  async updateProfile(kind: AccountKind, id: string, input: UpdateProfileInput) {
    if (kind === 'Admin') throw ApiError.forbidden('Staff profiles are managed by administrators');
    const account = await findAccount(kind, id);
    if (input.name !== undefined) account.name = input.name;
    if (input.phone !== undefined) account.phone = input.phone || null;
    await account.save();
    return toAccountDTO(kind, account);
  },

  /** Consumes a verification token. Searches job-seeker then employer accounts. */
  async verifyEmail(token: string) {
    const tokenHash = hashToken(token);
    for (const kind of ['User', 'Employer'] as const) {
      const account = await MODELS[kind]
        .findOne({ 'emailVerification.tokenHash': tokenHash })
        .select('+emailVerification')
        .exec();
      if (!account) continue;
      if (!account.emailVerification?.expiresAt || account.emailVerification.expiresAt.getTime() < Date.now()) {
        throw ApiError.badRequest('This verification link has expired. Request a new one from your account page.');
      }
      account.emailVerifiedAt = new Date();
      account.emailVerification = null;
      await account.save();
      await activityService.record(kind, account._id, 'email_verified');
      return toAccountDTO(kind, account);
    }
    throw ApiError.badRequest('This verification link is invalid or has already been used.');
  },

  async resendVerification(kind: AccountKind, id: string) {
    if (kind === 'Admin') throw ApiError.badRequest('Staff emails are verified on creation');
    const account = await findAccount(kind, id);
    if (account.emailVerifiedAt) throw ApiError.badRequest('Your email is already verified');
    await startEmailVerification(account);
  },

  /** Always resolves the same way, whether or not the email exists (no account enumeration). */
  async forgotPassword(kind: AccountKind, email: string) {
    const account = await MODELS[kind].findOne({ email }).exec();
    if (!account || account.status === 'suspended') return;
    const token = generateOpaqueToken();
    account.passwordReset = {
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + AUTH_POLICY.resetPasswordMinutes * 60_000),
    };
    await account.save();
    const type = Object.entries(KIND_BY_TYPE).find(([, k]) => k === kind)![0];
    const link = `${env.WEB_APP_URL}/reset-password?token=${encodeURIComponent(token)}&type=${type}`;
    // Sent in the background: the mail provider's latency must not reveal whether the address has an account. The
    // caller's response is the same either way (see the auth controller).
    void sendMail(mailTemplates.resetPassword(account.email, account.name, link, AUTH_POLICY.resetPasswordMinutes)).catch((err: unknown) =>
      logger.error({ err, kind }, 'Password reset email failed to send'),
    );
  },

  async resetPassword(kind: AccountKind, token: string, password: string, ctx: RequestContext) {
    const account = await MODELS[kind]
      .findOne({ 'passwordReset.tokenHash': hashToken(token), 'passwordReset.expiresAt': { $gt: new Date() } })
      .select('+passwordReset')
      .exec();
    if (!account) throw ApiError.badRequest('This reset link is invalid or has expired. Request a new one.');

    const passwordHash = await hashPassword(password);
    const changed = await MODELS[kind].updateOne(
      { _id: account._id, status: account.status, 'passwordReset.tokenHash': hashToken(token), 'passwordReset.expiresAt': { $gt: new Date() } },
      { $set: { passwordHash, passwordReset: null, failedLoginAttempts: 0, lockedUntil: null,
        emailVerifiedAt: account.emailVerifiedAt ?? new Date(), ...(kind === 'Admin' && account.status === 'pending' ? { status: 'active' } : {}) },
        ...(kind === 'Employer' ? {} : { $inc: { credentialVersion: 1 } }) },
    );
    if (!changed.modifiedCount) throw ApiError.badRequest('This reset link is invalid or has expired. Request a new one.');
    await revokeAllSessions(kind, account._id, 'password_changed');
    await securityEvent(kind, account, 'password_reset', 'Your password was reset', ctx);
    await recordAudit({
      actor: { kind, id: account._id, email: account.email },
      action: 'auth.password_reset',
      resource: { type: kind, id: account._id },
      context: ctx,
    });
    await sendMail(mailTemplates.passwordChanged(account.email, account.name));
  },

  async changePassword(kind: AccountKind, id: string, current: string, next: string, ctx: RequestContext) {
    const account = await findAccount(kind, id, true);
    if (!account.passwordHash) {
      throw ApiError.badRequest('Your account uses Google sign-in. Use "Forgot password" to set a password first.');
    }
    if (!(await verifyPassword(current, account.passwordHash))) {
      throw ApiError.validation([{ path: 'currentPassword', message: 'Current password is incorrect' }]);
    }
    account.passwordHash = await hashPassword(next);
    await account.save();
    await revokeAllSessions(kind, account._id, 'password_changed');
    await securityEvent(kind, account, 'password_change', 'Your password was changed', ctx);
    await recordAudit({
      actor: { kind, id: account._id, email: account.email },
      action: 'auth.password_change',
      resource: { type: kind, id: account._id },
      context: ctx,
    });
    await sendMail(mailTemplates.passwordChanged(account.email, account.name));
    // Keep the current device signed in with a fresh session.
    return issueSession(kind, account, ctx);
  },
};
