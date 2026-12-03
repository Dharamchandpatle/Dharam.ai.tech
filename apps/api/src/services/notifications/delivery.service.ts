import type { NotificationCategory } from '@jobsetu/shared';
import { TRANSACTIONAL_CATEGORIES } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { Employer, NotificationDelivery, PushSubscription, User } from '../../models';
import { deliverMessage, type DeliveryOutcome, type MailMessage } from '../mail/mail.service';
import { nextWindowOpen } from '../import/pipeline.service';
import { clickToken, verifyLinkToken } from './tokens';

/**
 * The notification delivery queue. Everything that reaches a person by email or push passes through here.
 *
 *  1. enqueue: records the intent once (unique key). Checks the person's preferences, consent, suspension, verification,
 *     quiet hours and daily cap. The result is either queued (possibly deferred) or suppressed, with the reason saved.
 *  2. processQueue: sends queued rows in the background. A failure is retried after 5, 15, 60 and 240 minutes. After five
 *     attempts the row is marked failed and kept, so an administrator can see it and retry it by hand.
 *
 * Recipient email addresses are looked up when a message is sent, never stored on the delivery row.
 */

export const MAX_ATTEMPTS = 5;
export const RETRY_MINUTES = [5, 15, 60, 240];
const LEASE_MINUTES = 10;
const DAY_MS = 86_400_000;
const DAILY_CAP_WINDOW_MS = DAY_MS;

/** Push is only sent when a provider is configured on the server. None is configured in this codebase yet. */
export const PUSH_CONFIGURED = false;

export interface EnqueueInput {
  key: string;
  recipient: Types.ObjectId | string;
  recipientModel: 'User' | 'Employer';
  category: NotificationCategory;
  channel?: 'email' | 'push';
  /** Rendered message. Required for email. The address inside a template is used to decide nothing here, so it is dropped. */
  message: { subject: string; html: string; text: string } | null;
  link?: string | null;
  job?: Types.ObjectId | string | null;
  alert?: Types.ObjectId | string | null;
  announcement?: Types.ObjectId | string | null;
  now?: Date;
}

export interface EnqueueResult {
  created: boolean;
  status: 'queued' | 'suppressed' | 'duplicate';
  reason?: string;
  deferredUntil?: Date;
}

export type Prefs = {
  status?: string;
  emailVerifiedAt?: Date | null;
  consent?: { marketingEmails?: boolean };
  notificationSettings?: {
    quietHours?: { enabled?: boolean; startHour?: number; endHour?: number };
    dailyEmailCap?: number;
    categories?: Partial<Record<NotificationCategory, boolean>>;
  };
  notificationPreferences?: { email?: { jobAlerts?: boolean; deadlineReminders?: boolean } };
};

/** Whether a category may reach this person at all. Transactional categories always may. */
export function categoryAllowed(user: Prefs, category: NotificationCategory): { allowed: boolean; reason?: 'unsubscribed' | 'no_consent' | 'category_disabled' } {
  if ((TRANSACTIONAL_CATEGORIES as readonly string[]).includes(category)) return { allowed: true };
  if (category === 'marketing' && !user.consent?.marketingEmails) return { allowed: false, reason: 'no_consent' };
  const setting = user.notificationSettings?.categories?.[category];
  const fallback = category !== 'marketing' && category !== 'newsletter';
  if ((setting ?? fallback) === false) return { allowed: false, reason: 'unsubscribed' };
  const legacy = user.notificationPreferences?.email;
  if (category === 'job_alerts' && legacy?.jobAlerts === false) return { allowed: false, reason: 'category_disabled' };
  if (category === 'deadline_reminders' && legacy?.deadlineReminders === false) return { allowed: false, reason: 'category_disabled' };
  return { allowed: true };
}

/** True when a moment falls inside quiet hours, using India time. Quiet hours that wrap past midnight are supported. */
export function inQuietHours(date: Date, qh: { enabled?: boolean; startHour?: number; endHour?: number } | undefined): boolean {
  if (!qh?.enabled || qh.startHour === undefined || qh.endHour === undefined) return false;
  const minutes = (date.getUTCHours() * 60 + date.getUTCMinutes() + 330) % 1440;
  const hour = Math.floor(minutes / 60);
  const { startHour: start, endHour: end } = qh;
  return start <= end ? hour >= start && hour < end : hour >= start || hour < end;
}

async function recipientFor(model: 'User' | 'Employer', id: string): Promise<(Prefs & { name: string; email: string }) | null> {
  if (model === 'User') return User.findById(id).select('name email status emailVerifiedAt consent notificationSettings notificationPreferences').lean<Prefs & { name: string; email: string } | null>();
  return Employer.findById(id).select('name email status emailVerifiedAt').lean<Prefs & { name: string; email: string } | null>();
}

/** Queues one message. Idempotent: the same key never produces a second row, whatever the outcome of the first. */
export async function enqueue(input: EnqueueInput): Promise<EnqueueResult> {
  const now = input.now ?? new Date();
  const existing = await NotificationDelivery.findOne({ key: input.key }).select('status').lean<{ status: string } | null>();
  if (existing) return { created: false, status: 'duplicate' };

  const channel = input.channel ?? 'email';
  const transactional = (TRANSACTIONAL_CATEGORIES as readonly string[]).includes(input.category);
  const user = await recipientFor(input.recipientModel, String(input.recipient));
  const base = {
    key: input.key,
    recipient: input.recipient,
    recipientModel: input.recipientModel,
    category: input.category,
    channel,
    message: input.message ? { subject: input.message.subject, html: input.message.html, text: input.message.text } : null,
    link: input.link ?? null,
    job: input.job ?? null,
    alert: input.alert ?? null,
    announcement: input.announcement ?? null,
    transactional,
    nextAttemptAt: now,
  };

  const suppress = async (reason: string): Promise<EnqueueResult> => {
    await insert({ ...base, status: 'suppressed', suppressedReason: reason, message: null });
    return { created: true, status: 'suppressed', reason };
  };

  if (!user) return suppress('recipient_missing');
  if (user.status === 'suspended') return suppress('account_suspended');
  if (channel === 'push') {
    const hasSubscription = input.recipientModel === 'User' && (await PushSubscription.exists({ user: input.recipient, revokedAt: null }));
    if (!PUSH_CONFIGURED || !hasSubscription) return suppress('push_not_configured');
  }
  if (channel === 'email') {
    if (!input.message) return suppress('recipient_missing');
    // Account messages must reach people who have not verified yet (that is what verification is for). Everything else
    // waits for a verified address.
    if (!transactional && !user.emailVerifiedAt) return suppress('email_not_verified');
    const allowed = categoryAllowed(user as Prefs, input.category);
    if (!allowed.allowed) return suppress(allowed.reason!);

    if (!transactional) {
      const sentToday = await NotificationDelivery.countDocuments({
        recipient: input.recipient,
        channel: 'email',
        transactional: false,
        status: { $in: ['queued', 'sending', 'sent'] },
        createdAt: { $gte: new Date(now.getTime() - DAILY_CAP_WINDOW_MS) },
      });
      const cap = user.notificationSettings?.dailyEmailCap ?? 3;
      if (sentToday >= cap) return suppress('frequency_cap');
    }
  }

  // Quiet hours defer rather than drop: the message waits until the window closes.
  let deferredUntil: Date | undefined;
  const qh = (user as Prefs).notificationSettings?.quietHours; // employers have no settings, so this is undefined for them
  if (!transactional && inQuietHours(now, qh)) {
    deferredUntil = nextWindowOpen(now, qh!.endHour!);
    base.nextAttemptAt = deferredUntil;
  }
  await insert(base);
  return { created: true, status: 'queued', deferredUntil };
}

async function insert(doc: Record<string, unknown>) {
  try {
    await NotificationDelivery.create(doc);
  } catch (err) {
    // A concurrent writer created the same key first. That is the outcome we wanted.
    if ((err as { code?: number }).code !== 11000) throw err;
  }
}

/** The link a click should go to. Only platform paths and this site's own URLs are accepted. */
export function safeLink(link: string | null | undefined): string {
  if (!link) return env.WEB_APP_URL;
  if (link.startsWith('/') && !link.startsWith('//')) return `${env.WEB_APP_URL}${link}`;
  if (link.startsWith(env.WEB_APP_URL)) return link;
  return env.WEB_APP_URL;
}

export interface ProcessResult {
  sent: number;
  failed: number;
  retrying: number;
  suppressed: number;
}

/**
 * Sends a batch of queued messages. Each row is claimed with a lease, so two workers never send the same row, and a crashed
 * worker's rows become available again once the lease runs out.
 */
export async function processQueue(now = new Date(), limit = 200, deliver: (m: MailMessage) => Promise<DeliveryOutcome> = deliverMessage): Promise<ProcessResult> {
  const result: ProcessResult = { sent: 0, failed: 0, retrying: 0, suppressed: 0 };
  const staleBefore = new Date(now.getTime() - LEASE_MINUTES * 60_000);
  for (let i = 0; i < limit; i++) {
    const row = await NotificationDelivery.findOneAndUpdate(
      {
        channel: 'email',
        $or: [
          { status: 'queued', nextAttemptAt: { $lte: now } },
          { status: 'sending', nextAttemptAt: { $lte: staleBefore } },
        ],
      },
      { $set: { status: 'sending', nextAttemptAt: new Date(now.getTime() + LEASE_MINUTES * 60_000) } },
      { sort: { nextAttemptAt: 1 }, new: true },
    ).lean<{ _id: Types.ObjectId; recipient: Types.ObjectId; recipientModel: 'User' | 'Employer'; message: { subject: string; html: string; text: string } | null; category: NotificationCategory; transactional: boolean; attempts: number } | null>();
    if (!row) break;

    const person = await recipientFor(row.recipientModel, String(row.recipient));
    if (!person || person.status === 'suspended' || !row.message) {
      await NotificationDelivery.updateOne({ _id: row._id }, { $set: { status: 'suppressed', suppressedReason: person ? 'account_suspended' : 'recipient_missing', message: null } });
      result.suppressed++;
      continue;
    }
    const allowed = categoryAllowed(person, row.category);
    if (!row.transactional && (!person.emailVerifiedAt || !allowed.allowed)) {
      await NotificationDelivery.updateOne({ _id: row._id }, { $set: {
        status: 'suppressed', suppressedReason: person.emailVerifiedAt ? allowed.reason : 'email_not_verified', message: null,
      } });
      result.suppressed++;
      continue;
    }
    // The address is read here, at send time, and handed straight to the provider.
    const outcome = await deliver({ to: person.email, subject: row.message.subject, html: row.message.html, text: row.message.text, tag: row.category });
    const attempts = row.attempts + 1;
    if (outcome.ok) {
      await NotificationDelivery.updateOne({ _id: row._id }, { $set: { status: 'sent', attempts, sentAt: now, providerName: outcome.provider, lastError: null, message: null } });
      result.sent++;
      continue;
    }
    if (attempts >= MAX_ATTEMPTS) {
      await NotificationDelivery.updateOne({ _id: row._id }, { $set: { status: 'failed', attempts, lastError: outcome.error, providerName: outcome.provider } });
      result.failed++;
      logger.warn({ delivery: String(row._id), attempts }, 'Notification failed after the final retry');
      continue;
    }
    const wait = RETRY_MINUTES[attempts - 1] ?? RETRY_MINUTES[RETRY_MINUTES.length - 1]!;
    await NotificationDelivery.updateOne(
      { _id: row._id },
      { $set: { status: 'queued', attempts, lastError: outcome.error, providerName: outcome.provider, nextAttemptAt: new Date(now.getTime() + wait * 60_000) } },
    );
    result.retrying++;
  }
  return result;
}

/** Records a click and returns where to send the reader. Null when the token is not valid. */
export async function recordClick(token: string, now = new Date()): Promise<string | null> {
  const payload = verifyLinkToken<{ k: string; d: string }>(token);
  if (!payload || payload.k !== 'click') return null;
  const row = await NotificationDelivery.findById(payload.d).select('link clicks firstClickAt').lean<{ link: string | null; firstClickAt: Date | null } | null>();
  if (!row) return null;
  await NotificationDelivery.updateOne({ _id: payload.d }, { $inc: { clicks: 1 }, ...(row.firstClickAt ? {} : { $set: { firstClickAt: now } }) });
  return safeLink(row.link);
}

/** A tracked link for a delivery. The link itself is the platform page, so the click leads there after being counted. */
export const trackedUrl = (deliveryId: string) => `${(env.PUBLIC_API_ORIGIN || env.WEB_APP_URL).replace(/\/$/, '')}/api/v1/notifications/click?t=${encodeURIComponent(clickToken(deliveryId))}`;
