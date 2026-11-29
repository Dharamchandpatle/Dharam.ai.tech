import type { AccountKind, SessionDTO } from '@jobsetu/shared';
import { Session } from '../models';
import { ApiError } from '../utils/api-error';
import { hashToken, verifyRefreshToken } from '../utils/tokens';
import { activityService, describeDevice, type ActivityContext } from './activity.service';

/** Hash of the session row behind the caller's refresh cookie, or null when there is no valid one. Never throws. */
function currentSessionHash(refreshToken: string | undefined): string | null {
  if (!refreshToken) return null;
  try {
    return hashToken(verifyRefreshToken(refreshToken).jti);
  } catch {
    return null;
  }
}

interface SessionRow {
  _id: unknown;
  family: string;
  tokenHash: string;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
}

/**
 * Devices signed in to an account. Each active refresh-token row is one device session. Rotation keeps a
 * device on the same family, so a device shows once. Every query is scoped to the account, so a session id
 * that belongs to someone else looks the same as one that does not exist.
 */
export const sessionService = {
  async list(kind: AccountKind, accountId: string, refreshToken?: string): Promise<SessionDTO[]> {
    const current = currentSessionHash(refreshToken);
    const rows = await Session.find({
      account: accountId,
      accountModel: kind,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .sort({ lastUsedAt: -1 })
      .lean<SessionRow[]>();
    return rows.map((r) => ({
      id: String(r._id),
      device: describeDevice(r.userAgent),
      createdAt: new Date(r.createdAt).toISOString(),
      lastUsedAt: new Date(r.lastUsedAt).toISOString(),
      isCurrent: current !== null && r.tokenHash === current,
    }));
  },

  /**
   * Signs one other device out. The current device is refused here because its own sign-out clears the
   * cookies in the same response. Revoking a family also stops any rotation that is still in progress.
   */
  async revoke(kind: AccountKind, accountId: string, sessionId: string, refreshToken: string | undefined, ctx: ActivityContext) {
    const row = await Session.findOne({
      _id: sessionId,
      account: accountId,
      accountModel: kind,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).lean<Pick<SessionRow, 'family' | 'tokenHash'>>();
    if (!row) throw ApiError.notFound('Session');
    if (row.tokenHash === currentSessionHash(refreshToken)) {
      throw ApiError.conflict('This is the device you are using now. Use sign out to end it.');
    }
    await Session.updateMany(
      { family: row.family, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
    );
    await activityService.record(kind, accountId, 'session_revoked', ctx);
  },
};
