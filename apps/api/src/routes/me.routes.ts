import { Router } from 'express';
import { z } from 'zod';
import {
  applicationCreateSchema,
  applicationsQuerySchema,
  applicationUpdateSchema,
  consentSchema,
  deleteAccountSchema,
  jobAlertInputSchema,
  jobAlertToggleSchema,
  notificationPreferencesSchema,
  notificationsQuerySchema,
  objectIdSchema,
  paginationQuerySchema,
  profileUpdateSchema,
  savedJobsQuerySchema,
  savedJobUpdateSchema,
  slugSchema,
} from '@jobsetu/shared';
import { meController as c } from '../controllers/me.controller';
import { notificationController } from '../controllers/notification.controller';
import { messagingConsentSchema, notificationSettingsSchema, pushSubscribeSchema } from '@jobsetu/shared';
import { requireAuth } from '../middleware/authenticate';
import { sensitiveRateLimiter } from '../middleware/rate-limit';
import { validate } from '../middleware/validate';
import { env } from '../config/env';
import { User } from '../models';
import { ApiError } from '../utils/api-error';

const idParams = z.object({ id: objectIdSchema });
const slugParams = z.object({ slug: slugSchema });

/**
 * Private job-seeker workspace, mounted at `/api/v1/me`.
 * Every route requires a job-seeker session, and every service call is scoped to `req.auth.sub`,
 * so there is no way to address another user's records (unknown/foreign ids → 404).
 */
export const meRouter = Router();
meRouter.use(requireAuth('User'));
meRouter.use(['/dashboard', '/saved-jobs', '/alerts', '/applications'], async (req, _res, next) => {
  if (env.REQUIRE_VERIFIED_JOBSEEKER_WORKSPACE && !(await User.exists({ _id: req.auth?.sub, emailVerifiedAt: { $type: 'date' } }))) {
    return next(ApiError.forbidden('Verify your email to use the job seeker workspace.'));
  }
  next();
});

meRouter.get('/dashboard', c.dashboard);
meRouter.get('/newsletter', notificationController.newsletterPreference);
meRouter.patch('/newsletter', notificationController.updateNewsletterPreference);
meRouter.get('/profile', c.getProfile);
meRouter.patch('/profile', validate({ body: profileUpdateSchema }), c.updateProfile);
meRouter.put('/notification-preferences', validate({ body: notificationPreferencesSchema }), c.updateNotificationPreferences);
meRouter.put('/consent', validate({ body: consentSchema }), c.updateConsent);

meRouter.get('/saved-jobs', validate({ query: savedJobsQuerySchema }), c.listSaved);
meRouter.get('/saved-jobs/slugs', c.savedSlugs);
meRouter.put('/saved-jobs/:slug', validate({ params: slugParams }), c.save);
meRouter.patch('/saved-jobs/:slug', validate({ params: slugParams, body: savedJobUpdateSchema }), c.updateSaved);
meRouter.delete('/saved-jobs/:slug', validate({ params: slugParams }), c.unsave);

meRouter.get('/recently-viewed', c.recentlyViewed);
meRouter.delete('/recently-viewed', c.clearRecentlyViewed);

meRouter.get('/alerts', c.listAlerts);
meRouter.post('/alerts', validate({ body: jobAlertInputSchema }), c.createAlert);
meRouter.put('/alerts/:id', validate({ params: idParams, body: jobAlertInputSchema }), c.updateAlert);
meRouter.patch('/alerts/:id', validate({ params: idParams, body: jobAlertToggleSchema }), c.toggleAlert);
meRouter.delete('/alerts/:id', validate({ params: idParams }), c.deleteAlert);
meRouter.get('/alerts/:id/matches', validate({ params: idParams }), c.alertMatches);

meRouter.get('/applications', validate({ query: applicationsQuerySchema }), c.listApplications);
meRouter.get('/applications/stats', c.applicationStats);
meRouter.post('/applications', validate({ body: applicationCreateSchema }), c.createApplication);
meRouter.get('/applications/:id', validate({ params: idParams }), c.getApplication);
meRouter.patch('/applications/:id', validate({ params: idParams, body: applicationUpdateSchema }), c.updateApplication);
meRouter.delete('/applications/:id', validate({ params: idParams }), c.deleteApplication);

meRouter.get('/notifications', validate({ query: notificationsQuerySchema }), c.listNotifications);
meRouter.get('/notifications/unread-count', c.unreadCount);

// Notification settings, messaging consent and browser push subscriptions. Each change applies to messages not yet sent.
meRouter.get('/notification-settings', notificationController.getSettings);
meRouter.put('/notification-settings', validate({ body: notificationSettingsSchema }), notificationController.updateSettings);
meRouter.put('/messaging-consent', validate({ body: messagingConsentSchema }), notificationController.messagingConsent);
meRouter.post('/push-subscriptions', validate({ body: pushSubscribeSchema }), notificationController.pushSubscribe);
meRouter.delete('/push-subscriptions', notificationController.pushUnsubscribe);
meRouter.post('/notifications/read-all', c.readAllNotifications);
meRouter.patch('/notifications/:id/read', validate({ params: idParams }), c.readNotification);
meRouter.delete('/notifications/:id', validate({ params: idParams }), c.deleteNotification);

meRouter.get('/activity', validate({ query: paginationQuerySchema }), c.activity);
meRouter.get('/export', sensitiveRateLimiter, c.exportData);
meRouter.delete('/', sensitiveRateLimiter, validate({ body: deleteAccountSchema }), c.deleteAccount);
