import { requireAuth } from '../middleware/authenticate';
import { notificationService } from '../services/notification.service';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { paginationQuerySchema } from '@jobsetu/shared';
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
publicNotificationRouter.get('/inbox', requireAuth(), async (req, res) => {
  const result = await notificationService.list(req.auth!.kind, req.auth!.sub, paginationQuerySchema.parse(req.query));
  res.set('Cache-Control','no-store');
  sendPaginated(res,result.items,result.pagination);
});
publicNotificationRouter.post('/inbox/:id/read', requireAuth(), async (req,res) => {
  sendSuccess(res, await notificationService.markRead(req.auth!.kind, req.auth!.sub, objectIdSchema.parse(req.params.id)));
});
publicNotificationRouter.get('/click', notificationController.click);

/** Administration of announcements, delivery analytics and failures. Each route needs its own notification permission. */
export const adminNotificationRouter = Router();
adminNotificationRouter.get('/notifications/templates', requirePermission('notification:read'), notificationController.templates);
adminNotificationRouter.post('/notifications/templates', requirePermission('notification:update'), notificationController.saveTemplate);
adminNotificationRouter.patch('/notifications/templates/:id', requirePermission('notification:update'), notificationController.saveTemplate);
adminNotificationRouter.delete('/notifications/templates/:id', requirePermission('notification:update'), notificationController.removeTemplate);
adminNotificationRouter.post('/notifications/test-email', requirePermission('notification:create'), sensitiveRateLimiter, notificationController.testEmail);
adminNotificationRouter.delete('/newsletter/:id', requirePermission('notification:update'), notificationController.unsubscribeSubscriber);
adminNotificationRouter.get('/newsletter', requirePermission('notification:read'), notificationController.newsletterSubscribers);
adminNotificationRouter.get('/announcements', requirePermission('notification:read'), notificationController.listAnnouncements);
adminNotificationRouter.post('/announcements', requirePermission('notification:create'), notificationController.createAnnouncement);
adminNotificationRouter.post('/announcements/:id/cancel', requirePermission('notification:update'), validate({ params: idParams }), notificationController.cancelAnnouncement);
adminNotificationRouter.post('/announcements/:id/schedule', requirePermission('notification:update'), validate({ params: idParams }), notificationController.scheduleAnnouncement);
adminNotificationRouter.get('/notifications/analytics', requirePermission('notification:read'), notificationController.analytics);
adminNotificationRouter.get('/notifications/failures', requirePermission('notification:read'), notificationController.failures);
adminNotificationRouter.post('/notifications/deliveries/:id/retry', requirePermission('notification:update'), validate({ params: idParams }), notificationController.retryDelivery);
