import {
  employerCompanyCreateSchema,
  employerCompanyUpdateSchema,
  employerDashboardQuerySchema,
  employerInviteAcceptSchema,
  employerListingActionSchema,
  employerMemberInviteSchema,
  employerMemberRoleSchema,
  employerSubmissionListQuerySchema,
  employerSubmissionPatchSchema,
  employerSubmissionDraftSchema,
  employerVerificationSchema,
  objectIdSchema,
} from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { companyOf, employerOf } from '../middleware/company-access';
import { employerCompanyService } from '../services/employer-company.service';
import { employerSubmissionService } from '../services/employer-submission.service';
import { sendPaginated, sendSuccess } from '../utils/api-response';

const ctxOf = (req: Request, res: Response) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null });

function actorOf(res: Response) {
  const e = employerOf(res);
  return { kind: 'Employer' as const, id: e.id, email: e.email };
}

const idParam = z.object({ id: objectIdSchema });
const memberParam = z.object({ memberId: objectIdSchema });
const inviteParam = z.object({ inviteId: objectIdSchema });

export const employerController = {
  // ----- companies and onboarding -----

  async createCompany(req: Request, res: Response) {
    const input = employerCompanyCreateSchema.parse(req.body ?? {});
    sendSuccess(res, await employerCompanyService.create(input, actorOf(res), ctxOf(req, res)), 201);
  },

  async myCompanies(_req: Request, res: Response) {
    sendSuccess(res, await employerCompanyService.myCompanies(employerOf(res).id));
  },

  async acceptInvite(req: Request, res: Response) {
    const { token } = employerInviteAcceptSchema.parse(req.body ?? {});
    sendSuccess(res, await employerCompanyService.acceptInvite(token, actorOf(res), ctxOf(req, res)));
  },

  async company(_req: Request, res: Response) {
    sendSuccess(res, await employerCompanyService.profile(companyOf(res).companyId));
  },

  async updateCompany(req: Request, res: Response) {
    const input = employerCompanyUpdateSchema.parse(req.body ?? {});
    sendSuccess(res, await employerCompanyService.updateProfile(companyOf(res), input, actorOf(res), ctxOf(req, res)));
  },

  async requestVerification(req: Request, res: Response) {
    const input = employerVerificationSchema.parse(req.body ?? {});
    sendSuccess(res, await employerCompanyService.requestVerification(companyOf(res), input, actorOf(res), ctxOf(req, res)));
  },

  // ----- team -----

  async members(_req: Request, res: Response) {
    sendSuccess(res, await employerCompanyService.members(companyOf(res).companyId));
  },

  async invites(_req: Request, res: Response) {
    sendSuccess(res, await employerCompanyService.pendingInvites(companyOf(res).companyId));
  },

  async invite(req: Request, res: Response) {
    const input = employerMemberInviteSchema.parse(req.body ?? {});
    sendSuccess(res, await employerCompanyService.invite(companyOf(res), input, actorOf(res), ctxOf(req, res)), 201);
  },

  async revokeInvite(req: Request, res: Response) {
    const { inviteId } = inviteParam.parse(req.params);
    await employerCompanyService.revokeInvite(companyOf(res), inviteId, actorOf(res), ctxOf(req, res));
    res.status(204).end();
  },

  async changeRole(req: Request, res: Response) {
    const { memberId } = memberParam.parse(req.params);
    const { role } = employerMemberRoleSchema.parse(req.body ?? {});
    sendSuccess(res, await employerCompanyService.changeRole(companyOf(res), memberId, role, actorOf(res), ctxOf(req, res)));
  },

  async removeMember(req: Request, res: Response) {
    const { memberId } = memberParam.parse(req.params);
    await employerCompanyService.removeMember(companyOf(res), memberId, actorOf(res), ctxOf(req, res));
    res.status(204).end();
  },

  async activity(req: Request, res: Response) {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20) || 20));
    const { items, pagination } = await employerCompanyService.activity(companyOf(res).companyId, { page, limit });
    sendPaginated(res, items, pagination);
  },

  // ----- submissions and listings -----

  async dashboard(req: Request, res: Response) {
    const { days } = employerDashboardQuerySchema.parse(req.query);
    sendSuccess(res, await employerSubmissionService.dashboard(companyOf(res), days));
  },

  async listSubmissions(req: Request, res: Response) {
    const q = employerSubmissionListQuerySchema.parse(req.query);
    const { items, pagination } = await employerSubmissionService.list(companyOf(res), q);
    sendPaginated(res, items, pagination);
  },

  async getSubmission(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await employerSubmissionService.get(companyOf(res), id));
  },

  async createSubmission(req: Request, res: Response) {
    const input = employerSubmissionDraftSchema.parse(req.body ?? {});
    sendSuccess(res, await employerSubmissionService.create(companyOf(res), input, actorOf(res), ctxOf(req, res)), 201);
  },

  async updateSubmission(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    const input = employerSubmissionPatchSchema.parse(req.body ?? {});
    sendSuccess(res, await employerSubmissionService.update(companyOf(res), id, input, actorOf(res), ctxOf(req, res)));
  },

  async submitSubmission(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await employerSubmissionService.submit(companyOf(res), id, actorOf(res), ctxOf(req, res)));
  },

  async duplicateSubmission(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await employerSubmissionService.duplicate(companyOf(res), id, actorOf(res), ctxOf(req, res)), 201);
  },

  async listingAction(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    const { action } = employerListingActionSchema.parse(req.body ?? {});
    sendSuccess(res, await employerSubmissionService.listingAction(companyOf(res), id, action, actorOf(res), ctxOf(req, res)));
  },

  async submissionActivity(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await employerSubmissionService.activity(companyOf(res), id));
  },
};
