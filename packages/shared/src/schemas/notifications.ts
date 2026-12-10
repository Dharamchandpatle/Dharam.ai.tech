import { z } from 'zod';
import { ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_STATUSES, NOTIFICATION_CATEGORIES, OPTIONAL_CATEGORIES } from '../constants/notifications';
import { paginationQuerySchema } from './common';

const hour = z.number().int().min(0).max(23);

/** Quiet hours are in India time. A window that wraps past midnight (start after end) is supported. */
export const notificationSettingsSchema = z.object({
  quietHours: z.object({ enabled: z.boolean(), startHour: hour, endHour: hour }),
  /** Most non-transactional emails in any 24 hours. Zero means no marketing-style email at all. */
  dailyEmailCap: z.number().int().min(0).max(10),
  categories: z.object(Object.fromEntries(OPTIONAL_CATEGORIES.map((c) => [c, z.boolean()])) as Record<string, z.ZodBoolean>).partial(),
});
export type NotificationSettingsInput = z.input<typeof notificationSettingsSchema>;

/** Opting in to automated WhatsApp or Telegram messages. Off by default and recorded with the time it was given. */
export const messagingConsentSchema = z.object({
  whatsapp: z.boolean().optional(),
  telegram: z.boolean().optional(),
});

/** Signed one-click unsubscribe. The token names the person and the category, and is checked on the server. */
export const unsubscribeSchema = z.object({ token: z.string().trim().min(20).max(600) });

export const clickQuerySchema = z.object({ t: z.string().trim().min(20).max(600) });

export const pushSubscribeSchema = z.object({
  endpoint: z.string().trim().url().max(1000).refine((v) => /^https:\/\//.test(v), 'Push endpoints must use https'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(5).max(100) }),
});

export const announcementCreateSchema = z
  .object({
    title: z.string().trim().min(5).max(140),
    body: z.string().trim().min(20).max(4000),
    category: z.enum(['announcements', 'marketing']),
    audience: z.enum(ANNOUNCEMENT_AUDIENCES),
    channels: z.object({ email: z.boolean().default(true), inApp: z.boolean().default(true) }).prefault({}),
    /** Link to a platform page. Relative paths only, so an announcement cannot send people to an unknown site. */
    link: z.string().trim().max(300).regex(/^\/(?![/\\])[^\s\\]*$/, 'Use a path on this site, starting with /').nullable().optional(),
    scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
    /** Set true to send as soon as the announcement is created (still respecting consent and preferences). */
    sendNow: z.boolean().default(false),
  })
  .refine((v) => v.channels.email || v.channels.inApp, { message: 'Choose at least one channel', path: ['channels'] });
export type AnnouncementCreateInput = z.input<typeof announcementCreateSchema>;

export const announcementListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(ANNOUNCEMENT_STATUSES).optional(),
  category: z.enum(['announcements', 'marketing']).optional(),
});

export const notificationAnalyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});

export { NOTIFICATION_CATEGORIES };
