import type { NotificationSettingsInput } from '@jobsetu/shared';
import { OPTIONAL_CATEGORIES } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { PushSubscription, User } from '../../models';
import { ApiError } from '../../utils/api-error';

/**
 * A person's own notification settings: quiet hours, daily cap, category choices, messaging consent and push subscriptions.
 * Every change here is read by the delivery queue at the moment it queues a message.
 */

export const settingsService = {
  async get(userId: string) {
    const u = await User.findById(userId).select('notificationSettings consent').lean<{ notificationSettings?: Record<string, unknown>; consent?: { marketingEmails?: boolean } } | null>();
    if (!u) throw ApiError.notFound('Account');
    const s = (u.notificationSettings ?? {}) as { quietHours?: Record<string, unknown>; dailyEmailCap?: number; categories?: Record<string, boolean>; messaging?: Record<string, { optIn?: boolean; at?: Date | null }> };
    return {
      quietHours: { enabled: Boolean(s.quietHours?.enabled), startHour: (s.quietHours?.startHour as number) ?? 22, endHour: (s.quietHours?.endHour as number) ?? 7 },
      dailyEmailCap: s.dailyEmailCap ?? 3,
      categories: Object.fromEntries(OPTIONAL_CATEGORIES.map((c) => [c, c === 'marketing' ? Boolean(u.consent?.marketingEmails) && (s.categories?.marketing ?? false) : s.categories?.[c] ?? (c !== 'newsletter')])),
      messaging: {
        whatsapp: { optIn: Boolean(s.messaging?.whatsapp?.optIn), at: s.messaging?.whatsapp?.at ?? null },
        telegram: { optIn: Boolean(s.messaging?.telegram?.optIn), at: s.messaging?.telegram?.at ?? null },
      },
    };
  },

  async update(userId: string, input: NotificationSettingsInput) {
    const set: Record<string, unknown> = {
      'notificationSettings.quietHours.enabled': input.quietHours.enabled,
      'notificationSettings.quietHours.startHour': input.quietHours.startHour,
      'notificationSettings.quietHours.endHour': input.quietHours.endHour,
      'notificationSettings.dailyEmailCap': input.dailyEmailCap,
    };
    for (const [category, on] of Object.entries(input.categories ?? {})) {
      if (on !== undefined) set[`notificationSettings.categories.${category}`] = on;
    }
    await User.updateOne({ _id: userId }, { $set: set });
    return this.get(userId);
  },

  /**
   * Opting in to automated WhatsApp or Telegram messages. Recorded with the time it was given, and withdrawn the same way.
   * No automated message is sent through either channel until an official provider integration is configured.
   */
  async setMessagingConsent(userId: string, input: { whatsapp?: boolean; telegram?: boolean }) {
    const now = new Date();
    const set: Record<string, unknown> = {};
    if (input.whatsapp !== undefined) Object.assign(set, { 'notificationSettings.messaging.whatsapp': { optIn: input.whatsapp, at: input.whatsapp ? now : null } });
    if (input.telegram !== undefined) Object.assign(set, { 'notificationSettings.messaging.telegram': { optIn: input.telegram, at: input.telegram ? now : null } });
    if (Object.keys(set).length) await User.updateOne({ _id: userId }, { $set: set });
    return this.get(userId);
  },
};

export const pushService = {
  async subscribe(userId: string, input: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent: string | null) {
    // An endpoint belongs to the browser that created it. Another account cannot take it over.
    const existing = await PushSubscription.findOne({ endpoint: input.endpoint }).select('user').lean<{ user: Types.ObjectId } | null>();
    if (existing && String(existing.user) !== userId) throw ApiError.conflict('This browser subscription belongs to another account.');
    await PushSubscription.updateOne(
      { endpoint: input.endpoint },
      { $set: { user: userId as unknown as Types.ObjectId, keys: input.keys, userAgent, revokedAt: null } },
      { upsert: true },
    );
    return { subscribed: true };
  },

  async unsubscribe(userId: string, endpoint: string) {
    await PushSubscription.updateOne({ endpoint, user: userId }, { $set: { revokedAt: new Date() } });
    return { subscribed: false };
  },
};
