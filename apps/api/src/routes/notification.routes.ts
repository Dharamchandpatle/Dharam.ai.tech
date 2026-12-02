import { Router } from 'express';
import { z } from 'zod';
import { objectIdSchema } from '@jobsetu/shared';
import { notificationController } from '../controllers/notification.controller';
import { requirePermission } from '../middleware/authenticate';
import { sensitiveRateLimiter } from '../middleware/rate-limit';
import { validate } from '../middleware/validate';

const idParams = z.object({ id: objectIdSchema });

/** Public links from emails: one-click unsubscribe and click tracking. They need no session, and they carry signed tokens. */
export const publicNotificationRouter = Router();
publicNotificationRouter.get('/unsubscribe', sensitiveRateLimiter, notificationController.unsubscribeGet);
publicNotificationRouter.post('/unsubscribe', sensitiveRateLimiter, notificationController.unsubscribePost);
publicNotificationRouter.get('/click', notificationController.click);

/** Administration of announcements, delivery analytics and failures. Each route needs its own notification permission. */
export const adminNotificationRouter = Router();
adminNotificationRouter.get('/newsletter', requirePermission('notification:read'), notificationController.newsletterSubscribers);
adminNotificationRouter.get('/announcements', requirePermission('notification:read'), notificationController.listAnnouncements);
adminNotificationRouter.post('/announcements', requirePermission('notification:create'), notificationController.createAnnouncement);
adminNotificationRouter.post('/announcements/:id/cancel', requirePermission('notification:update'), validate({ params: idParams }), notificationController.cancelAnnouncement);
adminNotificationRouter.post('/announcements/:id/schedule', requirePermission('notification:update'), validate({ params: idParams }), notificationController.scheduleAnnouncement);
adminNotificationRouter.get('/notifications/analytics', requirePermission('notification:read'), notificationController.analytics);
adminNotificationRouter.get('/notifications/failures', requirePermission('notification:read'), notificationController.failures);
adminNotificationRouter.post('/notifications/deliveries/:id/retry', requirePermission('notification:update'), validate({ params: idParams }), notificationController.retryDelivery);
