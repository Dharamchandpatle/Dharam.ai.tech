import type { AnnouncementCreateInput, NotificationCategory } from '@jobsetu/shared';
import { BRAND } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { Announcement, Application, JobAlert, Notification, NotificationDelivery, SavedJob, User } from '../../models';
import { ApiError } from '../../utils/api-error';
import { recordAudit } from '../audit.service';
import { notificationService } from '../notification.service';
import { categoryAllowed, enqueue, type Prefs } from './delivery.service';
import { renderNotificationEmail, unsubscribeUrlFor } from './render';
import { unsubscribeToken, verifyLinkToken } from './tokens';

/**
 * Campaigns: administrator announcements, application follow-up reminders, and unsubscribes.
 * Expansion is idempotent. Each person has one delivery key per announcement, so a second pass over the same audience
 * creates nothing new. Consent and preferences are enforced by the delivery queue, not here, so no path can skip them.
 */

const PAGE_SIZE = 250;

type Audience = (Prefs & { _id: Types.ObjectId; name: string; email: string; emailVerifiedAt: Date | null })[];

async function* audienceFor(audience: string) {
  if (!['all_seekers','alert_subscribers','saved_job_seekers'].includes(audience)) throw ApiError.badRequest('Unknown audience.');
  let after: Types.ObjectId | undefined;
  for (;;) {
    const people: Audience = await User.find({ status: 'active', ...(after && { _id: { $gt: after } }) }).sort({ _id: 1 }).limit(PAGE_SIZE)
      .select('name email emailVerifiedAt consent notificationSettings notificationPreferences').lean<Audience>();
    if (!people.length) return;
    const ids = people.map(p => p._id);
    const matches = audience === 'alert_subscribers' ? await JobAlert.distinct('user', { user: { $in: ids }, isActive: true })
      : audience === 'saved_job_seekers' ? await SavedJob.distinct('user', { user: { $in: ids } }) : ids;
    const eligible = new Set(matches.map(String));
    for (const person of people) if (eligible.has(String(person._id))) yield person;
    after = people[people.length - 1]!._id;
  }
}

export const campaignService = {
  async create(input: AnnouncementCreateInput, actor: { id: string; email: string }, context?: Record<string, unknown>) {
    const now = new Date();
    const scheduledAt = input.sendNow ? now : input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (scheduledAt && scheduledAt < new Date(now.getTime() - 60_000) && !input.sendNow) {
      throw ApiError.badRequest('The scheduled time has already passed. Choose a later time, or send now.');
    }
    const doc = await Announcement.create({
      title: input.title,
      body: input.body,
      category: input.category,
      audience: input.audience,
      channels: { email: input.channels?.email ?? true, inApp: input.channels?.inApp ?? true },
      link: input.link ?? null,
      status: scheduledAt ? 'scheduled' : 'draft',
      scheduledAt,
      createdBy: actor.id,
    });
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'announcement.create', resource: { type: 'Announcement', id: doc._id }, changes: { after: { title: doc.title, audience: doc.audience, category: doc.category, status: doc.status } }, context: context as never });
    return { id: String(doc._id), status: doc.status, scheduledAt };
  },

  async cancel(id: string, actor: { id: string; email: string }) {
    const result = await Announcement.updateOne({ _id: id, status: { $in: ['draft', 'scheduled'] } }, { $set: { status: 'cancelled', cancelledAt: new Date() } });
    if (!result.matchedCount) {
      if (!(await Announcement.exists({ _id: id }))) throw ApiError.notFound('Announcement');
      throw ApiError.conflict('Only a draft or scheduled announcement can be cancelled. Sent messages cannot be recalled.');
    }
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'announcement.cancel', resource: { type: 'Announcement', id }, changes: { after: { status: 'cancelled' } } });
    return { id, status: 'cancelled' };
  },

  async schedule(id: string, scheduledAt: Date, actor: { id: string; email: string }) {
    if (scheduledAt.getTime() < Date.now() - 60_000) throw ApiError.badRequest('Choose a future time to schedule this announcement.');
    const result = await Announcement.updateOne({ _id: id, status: 'draft' }, { $set: { status: 'scheduled', scheduledAt } });
    if (!result.matchedCount) {
      if (!(await Announcement.exists({ _id: id }))) throw ApiError.notFound('Announcement');
      throw ApiError.conflict('Only draft announcements can be scheduled.');
    }
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'announcement.schedule', resource: { type: 'Announcement', id }, changes: { after: { status: 'scheduled', scheduledAt } } });
    return { id, status: 'scheduled', scheduledAt };
  },

  /**
   * Expands due announcements into one delivery per person. Runs in the background; API requests never wait for it.
   * Returns the number of announcements expanded during this pass.
   */
  async runDue(now = new Date()): Promise<number> {
    const dueFilter = { $or: [{ status: 'scheduled' as const, scheduledAt: { $lte: now } }, { status: 'sending' as const, startedAt: { $lt: new Date(now.getTime() - 15 * 60_000) } }] };
    const due = await Announcement.find(dueFilter).sort({ scheduledAt: 1 }).limit(5).lean<{ _id: Types.ObjectId; title: string; body: string; category: NotificationCategory; audience: string; channels: { email: boolean; inApp: boolean }; link: string | null }[]>();
    let expanded = 0;
    for (const a of due) {
      // Claim first, so two workers cannot expand the same announcement.
      const claimed = await Announcement.updateOne({ _id: a._id, ...dueFilter }, { $set: { status: 'sending', startedAt: now } });
      if (claimed.modifiedCount === 0) continue;
      try {
        let targeted = 0;
        let queued = 0;
        for await (const person of audienceFor(a.audience)) {
          targeted++;
          if (targeted % PAGE_SIZE === 0) await Announcement.updateOne({ _id: a._id, status: 'sending' }, { $set: { startedAt: new Date() } });
          const uid = String(person._id);
          if (a.channels.inApp && categoryAllowed(person, a.category).allowed) {
            const markerKey = `announcement-inapp:${a._id}:${uid}`;
            const marked = await NotificationDelivery.exists({ key: markerKey });
            if (!marked) {
              await Notification.updateOne({ deliveryKey: markerKey }, { $setOnInsert: { recipient: person._id, recipientModel: 'User', type: 'system', title: a.title, message: a.body.slice(0, 300), link: a.link } }, { upsert: true });
              await NotificationDelivery.updateOne({ key: markerKey }, { $setOnInsert: { recipient: person._id, recipientModel: 'User', category: a.category, channel: 'in_app', status: 'sent', transactional: false, announcement: a._id, sentAt: now } }, { upsert: true });
            }
          }
          if (a.channels.email) {
            const message = renderNotificationEmail({
              heading: a.title,
              intro: a.body.slice(0, 1200),
              cta: a.link ? { label: `Open on ${BRAND.name}`, url: `${env.WEB_APP_URL}${a.link}` } : null,
              unsubscribeUrl: unsubscribeUrlFor(unsubscribeToken(uid, a.category)),
              reason: a.category === 'marketing' ? `You opted in to offers and updates from ${BRAND.name}.` : `You are receiving this platform announcement because you have a ${BRAND.name} account.`,
            });
            const result = await enqueue({ key: `announcement:${a._id}:${uid}`, recipient: person._id, recipientModel: 'User', category: a.category, message, link: a.link, announcement: a._id, now });
            if (result.created) queued++;
          }
        }
        await Announcement.updateOne({ _id: a._id }, { $set: { status: 'sent', completedAt: now, 'stats.targeted': targeted, 'stats.queued': queued } });
        expanded++;
      } catch (err) {
        logger.error({ err, announcement: String(a._id) }, 'Announcement expansion failed; it will be retried');
        await Announcement.updateOne({ _id: a._id }, { $set: { status: 'scheduled' } });
      }
    }
    return expanded;
  },

  /** Application follow-up reminders. Each is sent once, at or after the date the person chose. */
  async applicationFollowUps(now = new Date()): Promise<number> {
    const due = await Application.find({
      followUpAt: { $lte: now, $ne: null },
      followUpReminderSentAt: null,
      status: { $in: ['applied', 'assessment', 'interview'] },
    })
      .limit(200)
      .select('_id user jobTitle companyName applicationUrl followUpAt')
      .lean<{ _id: Types.ObjectId; user: Types.ObjectId; jobTitle: string; companyName: string; applicationUrl: string | null; followUpAt: Date }[]>();
    let count = 0;
    for (const app of due) {
      const user = await User.findById(app.user).select('name email status emailVerifiedAt').lean<{ name: string; email: string; status: string; emailVerifiedAt: Date | null } | null>();
      if (!user) continue;
      const message = renderNotificationEmail({
        heading: `Follow up on your application to ${app.companyName}`,
        intro: `You asked to be reminded about your application for ${app.jobTitle}. Check the status on the company's page, or send a short follow-up.`,
        items: [{ title: app.jobTitle, company: app.companyName, listingUrl: `${env.WEB_APP_URL}/dashboard/applications`, applyUrl: app.applicationUrl }],
        cta: { label: 'Open my applications', url: `${env.WEB_APP_URL}/dashboard/applications` },
        unsubscribeUrl: unsubscribeUrlFor(unsubscribeToken(String(app.user), 'application_reminders')),
        reason: 'You set a follow-up reminder for this application.',
      });
      await enqueue({ key: `application-reminder:${app._id}`, recipient: app.user, recipientModel: 'User', category: 'application_reminders', message, link: '/dashboard/applications' , now });
      await notificationService.create('User', app.user, { type: 'system', title: `Follow up: ${app.jobTitle}`, message: app.companyName, link: '/dashboard/applications' });
      await Application.updateOne({ _id: app._id }, { $set: { followUpReminderSentAt: now } });
      count++;
    }
    return count;
  },
};

/** Applies a signed unsubscribe. Only the category in the token is changed, and marketing also withdraws its consent. */
export async function applyUnsubscribe(token: string): Promise<{ category: NotificationCategory } | null> {
  const payload = verifyLinkToken<{ k: string; u: string; c: NotificationCategory }>(token);
  if (!payload || payload.k !== 'unsub') return null;
  const set: Record<string, unknown> = { [`notificationSettings.categories.${payload.c}`]: false };
  if (payload.c === 'marketing') set['consent.marketingEmails'] = false;
  await User.updateOne({ _id: payload.u }, { $set: set });
  return { category: payload.c };
}

