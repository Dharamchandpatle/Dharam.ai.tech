import { ACTIVITY_TYPES, EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES, objectIdSchema, paginationQuerySchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { isUpstashRateLimitConfigured } from '../middleware/rate-limit';
import { AccountActivity, Company, Job } from '../models';
import { AUTH_POLICY } from '../services/auth.service';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { buildPagination, skipFor } from '../utils/pagination';

const activityQuery = paginationQuerySchema.extend({
  kind: z.enum(['User', 'Employer', 'Admin']).default('Admin'),
  type: z.enum(ACTIVITY_TYPES).optional(),
  accountId: objectIdSchema.optional(),
});
const editableFacets = z.enum(['jobType', 'experienceLevel', 'workMode', 'qualifications', 'batches']);

export const adminOperationsController = {
  async activity(req: Request, res: Response) {
    const query = activityQuery.parse(req.query);
    const filter = { accountModel: query.kind, ...(query.type && { type: query.type }), ...(query.accountId && { account: query.accountId }) };
    const [rows, total] = await Promise.all([
      AccountActivity.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(query.page, query.limit)).limit(query.limit)
        .select('account type ipMasked createdAt').lean(),
      AccountActivity.countDocuments(filter),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, rows.map((row) => ({ id: String(row._id), accountId: String(row.account), type: row.type, ipMasked: row.ipMasked, createdAt: row.createdAt })), buildPagination(query.page, query.limit, total));
  },

  async jobVocabulary(req: Request, res: Response) {
    const field = editableFacets.parse(req.params.field);
    const multiValue = field === 'qualifications' || field === 'batches';
    const projection = `$${field}`;
    const rows = await Job.aggregate<{ _id: string | number; count: number }>([
      ...(multiValue ? [{ $project: { value: { $setUnion: [{ $ifNull: [projection, []] }, []] } } }, { $unwind: '$value' }] : [{ $project: { value: projection } }]),
      { $match: { value: { $nin: [null, ''] } } }, { $group: { _id: '$value', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } }, { $limit: 150 },
    ]);
    const options = { jobType: JOB_TYPES, workMode: WORK_MODES, experienceLevel: EXPERIENCE_LEVELS };
    const counts = new Map(rows.map((row) => [String(row._id), row.count]));
    const values = multiValue ? rows.map((row) => String(row._id)) : options[field];
    sendSuccess(res, values.map((value) => ({ id: value, label: value, count: counts.get(value) ?? 0 })));
  },

  async industries(_req: Request, res: Response) {
    const rows = await Company.aggregate<{ _id: string; count: number }>([
      { $match: { industry: { $type: 'string', $ne: '' } } }, { $group: { _id: '$industry', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } }, { $limit: 150 },
    ]);
    sendSuccess(res, rows.map((row) => ({ id: row._id, label: row._id, count: row.count })));
  },

  integrations(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, {
      googleSignIn: env.googleEnabled,
      emailTransport: env.mailTransport,
      secureCookies: env.COOKIE_SECURE,
      accessLifetime: env.JWT_ACCESS_TTL,
      refreshLifetime: env.JWT_REFRESH_TTL,
      lockoutAttempts: AUTH_POLICY.maxFailedLogins,
      lockoutMinutes: AUTH_POLICY.lockMs / 60_000,
      jobSeekerRegistration: env.ALLOW_USER_REGISTRATION,
      employerRegistration: env.ALLOW_EMPLOYER_REGISTRATION,
      verifiedWorkspace: env.REQUIRE_VERIFIED_JOBSEEKER_WORKSPACE,
      staffJobReview: env.REQUIRE_STAFF_JOB_REVIEW,
      approvedEmployerSubmissions: env.REQUIRE_APPROVED_EMPLOYER_SUBMISSIONS,
      providers: {
        mongodb: { configured: Boolean(env.MONGODB_URI) && !env.MONGODB_IN_MEMORY },
        cloudinary: { configured: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET), active: false },
        resend: { configured: Boolean(env.RESEND_API_KEY), active: env.mailTransport === 'resend' },
        redis: { configured: isUpstashRateLimitConfigured || Boolean(env.REDIS_URL), active: isUpstashRateLimitConfigured },
        googleOAuth: { configured: env.googleEnabled, active: env.googleEnabled },
      },
    });
  },
};
