import { siteMaintenanceSchema } from '@jobsetu/shared';
import type { RequestHandler } from 'express';
import { SystemSetting } from '../models';
import { ApiError } from '../utils/api-error';

let cached: { enabled: boolean; expiresAt: number } | undefined;

export function invalidateMaintenanceMode() { cached = undefined; }

export const publicMaintenanceGate: RequestHandler = async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (!cached || cached.expiresAt <= Date.now()) {
    const row = await SystemSetting.findOne({ key: 'site.maintenance' }).select('value').lean();
    const setting = siteMaintenanceSchema.safeParse(row?.value).data;
    cached = { enabled: setting?.enabled === true, expiresAt: Date.now() + 10_000 };
  }
  if (cached.enabled) {
    res.setHeader('Retry-After', '60');
    res.setHeader('Cache-Control', 'no-store');
    return next(ApiError.unavailable());
  }
  next();
};
