import { hasPermission, objectIdSchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { adminReviewService } from '../services/admin-review.service';
import { ApiError } from '../utils/api-error';

const listQuery = z.object({
  status: z.enum(['requested', 'approved', 'rejected', 'none']).default('requested'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const decisionBody = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(1000).nullable().optional(),
  requestedAt: z.string().datetime().nullable().optional(),
});

export const adminVerificationController = {
  async list(req: Request, res: Response) {
    const q = listQuery.parse(req.query);
    const { items, pagination } = await adminReviewService.listCompanyVerifications(q.status, q.page, q.limit,
      hasPermission(res.locals.staff?.perms, 'company:manage'));
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },
  async decide(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    const body = decisionBody.parse(req.body ?? {});
    if (body.decision === 'reject' && !body.note) throw ApiError.badRequest('Give the reason for rejecting this verification.');
    const staff = res.locals.staff;
    if (!staff) throw ApiError.unauthorized();
    const ctx = { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null };
    sendSuccess(res, await adminReviewService.decideCompanyVerification(id, body.decision, body.note ?? null,
      { id: staff.id, email: staff.email, roleSlug: staff.roleSlug, perms: staff.perms }, ctx, body.requestedAt));
  },
};
