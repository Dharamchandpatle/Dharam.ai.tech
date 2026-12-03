import { announcementCreateSchema, announcementListQuerySchema, notificationAnalyticsQuerySchema, paginationQuerySchema, pushSubscribeSchema, unsubscribeSchema, clickQuerySchema, messagingConsentSchema, notificationSettingsSchema, objectIdSchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { recordAudit } from '../services/audit.service';
import { renderNotificationEmail } from '../services/notifications/render';
import { deliverMessage } from '../services/mail/mail.service';
import { Announcement, MessageTemplate } from '../models';
import { applyUnsubscribe, campaignService } from '../services/notifications/campaigns.service';
import { recordClick } from '../services/notifications/delivery.service';
import { notificationAnalytics } from '../services/notifications/analytics.service';
import { newsletterService } from '../services/notifications/newsletter.service';
import { pushService, settingsService } from '../services/notifications/settings.service';
import { CATEGORY_LABEL } from '../services/notifications/labels';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { sendPaginated, sendSuccess } from '../utils/api-response';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const idParams = z.object({ id: objectIdSchema });
const staffOf = (res: Response) => {
  const s = res.locals.staff;
  if (!s) throw ApiError.unauthorized();
  return { id: s.id, email: s.email };
};
const userOf = (req: Request) => {
  if (req.auth?.kind !== 'User') throw ApiError.forbidden('Only job seekers have notification settings.');
  return req.auth.sub;
};

const templateContent = z.object({ title: z.string().trim().min(5).max(140), body: z.string().trim().min(20).max(4000) });
export const notificationController = {
  async templates(_req: Request, res: Response) {
    const rows = await MessageTemplate.find().sort({ name: 1 }).select('name title body').lean();
    sendSuccess(res, rows.map(row => ({ id: String(row._id), name: row.name, title: row.title, body: row.body })));
  },
  async saveTemplate(req: Request, res: Response) {
    const input = templateContent.extend({ name: z.string().trim().min(2).max(80) }).strict().parse(req.body);
    const id = req.params.id ? objectIdSchema.parse(req.params.id) : undefined;
    const row = id ? await MessageTemplate.findByIdAndUpdate(id, { $set: input }, { new: true, runValidators: true }) : await MessageTemplate.create(input);
    if (!row) throw ApiError.notFound('Message template');
    await recordAudit({ actor: { kind: 'Admin', ...staffOf(res) }, action: 'notification.template_save', resource: { type: 'MessageTemplate', id: row._id } });
    sendSuccess(res, { id: String(row._id) }, id ? 200 : 201);
  },
  async removeTemplate(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    if (!(await MessageTemplate.deleteOne({ _id: id })).deletedCount) throw ApiError.notFound('Message template');
    await recordAudit({ actor: { kind: 'Admin', ...staffOf(res) }, action: 'notification.template_remove', resource: { type: 'MessageTemplate', id } });
    res.status(204).end();
  },
  async testEmail(req: Request, res: Response) {
    const input = templateContent.strict().parse(req.body);
    const staff = staffOf(res);
    const message = renderNotificationEmail({ heading: input.title, intro: input.body, unsubscribeUrl: null, reason: 'You requested this test from the staff console.' });
    const outcome = await deliverMessage({ to: staff.email, ...message, tag: 'staff_test' });
    if (!outcome.ok) throw ApiError.unavailable('The email provider declined the test.');
    sendSuccess(res, { provider: outcome.provider });
  },
  /** One-click unsubscribe from an email. Confirms in plain HTML so it works in any mail client's link handling. */
  async unsubscribeGet(req: Request, res: Response) {
    const { token } = unsubscribeSchema.parse({ token: String(req.query.token ?? '') });
    const done = await applyUnsubscribe(token);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (!done) {
      res.status(400).send('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><p style="font-family:sans-serif">This unsubscribe link is not valid or has expired. Sign in to change your notification settings.</p>');
      return;
    }
    res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:sans-serif;max-width:520px;margin:40px auto;line-height:1.5"><h1 style="font-size:20px">You have unsubscribed</h1><p>You will no longer receive <strong>${esc(CATEGORY_LABEL[done.category] ?? done.category)}</strong> emails. Other messages, including account and security messages, are unaffected.</p><p><a href="${esc(env.WEB_APP_URL)}/dashboard/settings">Manage notification settings</a></p></div>`);
  },

  /** Mail clients that send a one-click POST get a JSON answer. */
  async unsubscribePost(req: Request, res: Response) {
    const { token } = unsubscribeSchema.parse(req.body ?? {});
    const done = await applyUnsubscribe(token);
    if (!done) throw ApiError.badRequest('This unsubscribe link is not valid or has expired.');
    sendSuccess(res, { unsubscribed: true, category: done.category });
  },

  /** Counts a click on an email link and sends the reader on to the platform page. */
  async click(req: Request, res: Response) {
    const { t } = clickQuerySchema.parse(req.query);
    const target = await recordClick(t);
    if (!target) throw ApiError.badRequest('This link is not valid.');
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, target);
  },

  // ----- the person's own settings -----

  async newsletterPreference(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await newsletterService.preference(userOf(req)));
  },

  async updateNewsletterPreference(req: Request, res: Response) {
    const input = z.object({ subscribed: z.boolean() }).parse(req.body);
    sendSuccess(res, await newsletterService.update(userOf(req), input.subscribed));
  },

  async getSettings(req: Request, res: Response) {
    sendSuccess(res, await settingsService.get(userOf(req)));
  },

  async updateSettings(req: Request, res: Response) {
    const input = notificationSettingsSchema.parse(req.body ?? {});
    sendSuccess(res, await settingsService.update(userOf(req), input));
  },

  async messagingConsent(req: Request, res: Response) {
    const input = messagingConsentSchema.parse(req.body ?? {});
    sendSuccess(res, await settingsService.setMessagingConsent(userOf(req), input));
  },

  async pushSubscribe(req: Request, res: Response) {
    const input = pushSubscribeSchema.parse(req.body ?? {});
    sendSuccess(res, await pushService.subscribe(userOf(req), input, req.get('user-agent') ?? null), 201);
  },

  async pushUnsubscribe(req: Request, res: Response) {
    const endpoint = z.string().url().parse(req.body?.endpoint);
    sendSuccess(res, await pushService.unsubscribe(userOf(req), endpoint));
  },

  // ----- administration -----

  async unsubscribeSubscriber(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    await newsletterService.update(id, false);
    await recordAudit({ actor: { kind: 'Admin', ...staffOf(res) }, action: 'newsletter.unsubscribe', resource: { type: 'User', id } });
    res.status(204).end();
  },
  async newsletterSubscribers(req: Request, res: Response) {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const result = await newsletterService.list(page, limit);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, result.items, result.pagination);
  },

  async listAnnouncements(req: Request, res: Response) {
    const q = announcementListQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.category) filter.category = q.category;
    const [rows, total] = await Promise.all([
      Announcement.find(filter).sort({ createdAt: -1 }).skip(skipFor(q.page, q.limit)).limit(q.limit).lean(),
      Announcement.countDocuments(filter),
    ]);
    sendPaginated(res, rows.map((a) => ({ id: String(a._id), title: a.title, category: a.category, audience: a.audience, channels: a.channels, status: a.status, scheduledAt: a.scheduledAt, stats: a.stats, createdAt: a.createdAt })), buildPagination(q.page, q.limit, total));
  },

  async createAnnouncement(req: Request, res: Response) {
    const input = announcementCreateSchema.parse(req.body ?? {});
    const staff = staffOf(res);
    sendSuccess(res, await campaignService.create(input, staff, { requestId: res.locals.requestId ?? null, ip: req.ip ?? null }), 201);
  },

  async cancelAnnouncement(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    sendSuccess(res, await campaignService.cancel(id, staffOf(res)));
  },

  async scheduleAnnouncement(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const { scheduledAt } = z.object({ scheduledAt: z.string().datetime({ offset: true }).optional() }).parse(req.body ?? {});
    sendSuccess(res, await campaignService.schedule(id, scheduledAt ? new Date(scheduledAt) : new Date(), staffOf(res)));
  },

  async analytics(req: Request, res: Response) {
    const { days } = notificationAnalyticsQuerySchema.parse(req.query);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await notificationAnalytics.overview(days));
  },

  async failures(_req: Request, res: Response) {
    sendSuccess(res, await notificationAnalytics.failures(50));
  },

  async retryDelivery(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    sendSuccess(res, await notificationAnalytics.retry(id, staffOf(res)));
  },
};
