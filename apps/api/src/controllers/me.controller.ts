import type { Request, Response } from 'express';
import type {
  applicationCreateSchema,
  applicationsQuerySchema,
  applicationUpdateSchema,
  consentSchema,
  deleteAccountSchema,
  jobAlertInputSchema,
  jobAlertToggleSchema,
  notificationPreferencesSchema,
  notificationsQuerySchema,
  profileUpdateSchema,
  SavedJobsQuery,
  savedJobUpdateSchema,
} from '@jobsetu/shared';
import type { z } from 'zod';
import { baseCookieOptions, COOKIE_NAMES, refreshCookieOptions } from '../config/security';
import { accountService } from '../services/account.service';
import { activityService } from '../services/activity.service';
import { alertService } from '../services/alert.service';
import { applicationService } from '../services/application.service';
import { dashboardService } from '../services/dashboard.service';
import { notificationService } from '../services/notification.service';
import { profileService } from '../services/profile.service';
import { historyService, savedJobService } from '../services/saved-job.service';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';

type Out<S extends z.ZodTypeAny> = z.output<S>;

/** The authenticated job seeker's id. Routes are mounted behind `requireAuth('User')`. */
function uid(req: Request): string {
  if (!req.auth || req.auth.kind !== 'User') throw ApiError.unauthorized();
  return req.auth.sub;
}
const ctx = (req: Request, res: Response) => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
  requestId: (res.locals.requestId as string) ?? null,
});
const q = <T>(res: Response) => res.locals.query as T;
const p = (res: Response) => res.locals.params as { id?: string; slug?: string };

export const meController = {
  // ----- Dashboard & profile -----
  async dashboard(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await dashboardService.summary(uid(req)));
  },
  async getProfile(req: Request, res: Response) {
    sendSuccess(res, await profileService.get(uid(req)));
  },
  async updateProfile(req: Request, res: Response) {
    sendSuccess(res, await profileService.update(uid(req), req.body as Out<typeof profileUpdateSchema>, ctx(req, res)));
  },
  async updateNotificationPreferences(req: Request, res: Response) {
    sendSuccess(res, await profileService.updateNotificationPreferences(uid(req), req.body as Out<typeof notificationPreferencesSchema>, ctx(req, res)));
  },
  async updateConsent(req: Request, res: Response) {
    sendSuccess(res, await profileService.updateConsent(uid(req), req.body as Out<typeof consentSchema>, ctx(req, res)));
  },

  // ----- Saved jobs -----
  async listSaved(req: Request, res: Response) {
    const { items, pagination } = await savedJobService.list(uid(req), q<SavedJobsQuery>(res));
    sendPaginated(res, items, pagination);
  },
  async savedSlugs(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await savedJobService.slugs(uid(req)));
  },
  async save(req: Request, res: Response) {
    const { created, item } = await savedJobService.save(uid(req), p(res).slug!);
    sendSuccess(res, item, created ? 201 : 200);
  },
  async updateSaved(req: Request, res: Response) {
    sendSuccess(res, await savedJobService.update(uid(req), p(res).slug!, req.body as Out<typeof savedJobUpdateSchema>));
  },
  async unsave(req: Request, res: Response) {
    await savedJobService.remove(uid(req), p(res).slug!);
    res.status(204).end();
  },

  // ----- Recently viewed -----
  async recentlyViewed(req: Request, res: Response) {
    sendSuccess(res, await historyService.list(uid(req), 30));
  },
  async clearRecentlyViewed(req: Request, res: Response) {
    sendSuccess(res, { cleared: await historyService.clear(uid(req)) });
  },

  // ----- Alerts -----
  async listAlerts(req: Request, res: Response) {
    sendSuccess(res, await alertService.list(uid(req)));
  },
  async createAlert(req: Request, res: Response) {
    sendSuccess(res, await alertService.create(uid(req), req.body as Out<typeof jobAlertInputSchema>), 201);
  },
  async updateAlert(req: Request, res: Response) {
    sendSuccess(res, await alertService.update(uid(req), p(res).id!, req.body as Out<typeof jobAlertInputSchema>));
  },
  async toggleAlert(req: Request, res: Response) {
    sendSuccess(res, await alertService.setActive(uid(req), p(res).id!, (req.body as Out<typeof jobAlertToggleSchema>).isActive));
  },
  async deleteAlert(req: Request, res: Response) {
    await alertService.remove(uid(req), p(res).id!);
    res.status(204).end();
  },
  async alertMatches(req: Request, res: Response) {
    sendSuccess(res, await alertService.matches(uid(req), p(res).id!));
  },

  // ----- Applications -----
  async listApplications(req: Request, res: Response) {
    const { items, pagination } = await applicationService.list(uid(req), q<Out<typeof applicationsQuerySchema>>(res));
    sendPaginated(res, items, pagination);
  },
  async applicationStats(req: Request, res: Response) {
    sendSuccess(res, await applicationService.countsByStatus(uid(req)));
  },
  async createApplication(req: Request, res: Response) {
    sendSuccess(res, await applicationService.create(uid(req), req.body as Out<typeof applicationCreateSchema>), 201);
  },
  async getApplication(req: Request, res: Response) {
    sendSuccess(res, await applicationService.get(uid(req), p(res).id!));
  },
  async updateApplication(req: Request, res: Response) {
    sendSuccess(res, await applicationService.update(uid(req), p(res).id!, req.body as Out<typeof applicationUpdateSchema>));
  },
  async deleteApplication(req: Request, res: Response) {
    await applicationService.remove(uid(req), p(res).id!);
    res.status(204).end();
  },

  // ----- Notifications -----
  async listNotifications(req: Request, res: Response) {
    const query = q<Out<typeof notificationsQuerySchema>>(res);
    const { items, pagination, unreadCount } = await notificationService.list('User', uid(req), query);
    res.status(200).json({ success: true, data: items, meta: { pagination, unreadCount }, requestId: res.locals.requestId });
  },
  async unreadCount(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, { count: await notificationService.unreadCount('User', uid(req)) });
  },
  async readNotification(req: Request, res: Response) {
    sendSuccess(res, await notificationService.markRead('User', uid(req), p(res).id!));
  },
  async readAllNotifications(req: Request, res: Response) {
    sendSuccess(res, { updated: await notificationService.markAllRead('User', uid(req)) });
  },
  async deleteNotification(req: Request, res: Response) {
    await notificationService.remove('User', uid(req), p(res).id!);
    res.status(204).end();
  },

  // ----- Account -----
  async activity(req: Request, res: Response) {
    const { page, limit } = q<{ page: number; limit: number }>(res);
    const { items, pagination } = await activityService.list('User', uid(req), page, limit);
    sendPaginated(res, items, pagination);
  },
  async exportData(req: Request, res: Response) {
    const data = await accountService.exportData(uid(req), ctx(req, res));
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="jobsetu-data-${date}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, data);
  },
  async deleteAccount(req: Request, res: Response) {
    await accountService.deleteAccount(uid(req), req.body as Out<typeof deleteAccountSchema>, ctx(req, res));
    res.clearCookie(COOKIE_NAMES.access, baseCookieOptions());
    const { maxAge: _m, ...refreshOpts } = refreshCookieOptions(0);
    res.clearCookie(COOKIE_NAMES.refresh, refreshOpts);
    sendSuccess(res, { deleted: true });
  },
};
