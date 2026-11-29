import type { AccountKind, ActivityDTO, ActivityType } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { logger } from '../config/logger';
import { AccountActivity } from '../models';
import { buildPagination, skipFor } from '../utils/pagination';
import { hashToken } from '../utils/tokens';

export interface ActivityContext {
  ip?: string | null;
  userAgent?: string | null;
}

const LOGIN_TYPES: ActivityType[] = ['register', 'login', 'login_google'];

/** "203.0.113.42" → "203.0.113.x"; IPv6 keeps the first three groups. */
export function maskIp(ip?: string | null): string | null {
  if (!ip) return null;
  const v = ip.replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) return v.replace(/\.\d+$/, '.x');
  const groups = v.split(':').filter(Boolean);
  return groups.length ? `${groups.slice(0, 3).join(':')}::x` : null;
}

/** Human label like "Chrome on Windows" (best effort, no UA library needed). */
export function describeDevice(ua?: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? ua.slice(0, 60);
}

const deviceHashOf = (ua?: string | null) => (ua ? hashToken(`ua:${ua}`) : null);

export const activityService = {
  /**
   * Records an activity entry. For sign-in types, returns whether this is a sign-in from a device
   * not seen before on an account that already had sign-ins (→ security notification).
   */
  async record(
    kind: AccountKind,
    accountId: Types.ObjectId | string,
    type: ActivityType,
    ctx: ActivityContext = {},
    metadata: Record<string, unknown> | null = null,
  ): Promise<{ newDevice: boolean }> {
    try {
      const deviceHash = deviceHashOf(ctx.userAgent);
      let newDevice = false;
      if (LOGIN_TYPES.includes(type) && type !== 'register') {
        const base = { account: accountId, accountModel: kind, type: { $in: LOGIN_TYPES } };
        const [hadSignIns, seenDevice] = await Promise.all([
          AccountActivity.exists(base),
          deviceHash ? AccountActivity.exists({ ...base, deviceHash }) : Promise.resolve(null),
        ]);
        newDevice = Boolean(hadSignIns) && Boolean(deviceHash) && !seenDevice;
      }
      await AccountActivity.create({
        account: accountId,
        accountModel: kind,
        type,
        ipMasked: maskIp(ctx.ip),
        userAgent: ctx.userAgent?.slice(0, 300) ?? null,
        deviceHash,
        metadata,
      });
      return { newDevice };
    } catch (err) {
      logger.error({ err, type }, 'Failed to record account activity');
      return { newDevice: false };
    }
  },

  async list(kind: AccountKind, accountId: string, page: number, limit: number) {
    const filter = { account: accountId, accountModel: kind };
    const [rows, total] = await Promise.all([
      AccountActivity.find(filter).sort({ createdAt: -1 }).skip(skipFor(page, limit)).limit(limit).lean(),
      AccountActivity.countDocuments(filter),
    ]);
    const items: ActivityDTO[] = rows.map((r) => ({
      id: r._id.toString(),
      type: r.type,
      ip: r.ipMasked ?? null,
      device: describeDevice(r.userAgent),
      createdAt: new Date(r.createdAt as Date).toISOString(),
    }));
    return { items, pagination: buildPagination(page, limit, total) };
  },
};
