import type { AnnouncementCreateInput, NotificationCategory } from '@jobsetu/shared';
import { BRAND } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { Announcement, Application, JobAlert, NotificationDelivery, SavedJob, User } from '../../models';
import { ApiError } from '../../utils/api-error';
import { recordAudit } from '../audit.service';
import { notificationService } from '../notification.service';
import { enqueue } from './delivery.service';
import { renderNotificationEmail, unsubscribeUrlFor } from './render';
import { unsubscribeToken, verifyLinkToken } from './tokens';

/**
 * Campaigns: administrator announcements, application follow-up reminders, and unsubscribes.
 * Expansion is idempotent. Each person has one delivery key per announcement, so a second pass over the same audience
 * creates nothing new. Consent and preferences are enforced by the delivery queue, not here, so no path can skip them.
 */

const MAX_AUDIENCE = 20_000;

type Audience = { _id: Types.ObjectId; name: string; email: string; emailVerifiedAt: Date | null }[];

async function audienceFor(audience: string): Promise<Audience> {
  const base = { status: 'active' };
  if (audience === 'all_seekers') {
    return User.find(base).select('name email emailVerifiedAt').limit(MAX_AUDIENCE).lean<Audience>();
  }
  if (audience === 'alert_subscribers') {
    const ids = await JobAlert.distinct('user', { isActive: true });
    return User.find({ ...base, _id: { $in: ids } }).select('name email emailVerifiedAt').limit(MAX_AUDIENCE).lean<Audience>();
  }
  if (audience === 'saved_job_seekers') {
    const ids = await SavedJob.distinct('user', {});
    return User.find({ ...base, _id: { $in: ids } }).select('name email emailVerifiedAt').limit(MAX_AUDIENCE).lean<Audience>();
  }
  throw ApiError.badRequest('Unknown audience.');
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
    const due = await Announcement.find({ status: 'scheduled', scheduledAt: { $lte: now } }).sort({ scheduledAt: 1 }).limit(5).lean<{ _id: Types.ObjectId; title: string; body: string; category: NotificationCategory; audience: string; channels: { email: boolean; inApp: boolean }; link: string | null }[]>();
    let expanded = 0;
    for (const a of due) {
      // Claim first, so two workers cannot expand the same announcement.
      const claimed = await Announcement.updateOne({ _id: a._id, status: 'scheduled' }, { $set: { status: 'sending', startedAt: now } });
      if (claimed.modifiedCount === 0) continue;
      try {
        const audience = await audienceFor(a.audience);
        let queued = 0;
        for (const person of audience) {
          const uid = String(person._id);
          if (a.channels.inApp) {
            const markerKey = `announcement-inapp:${a._id}:${uid}`;
            const marked = await NotificationDelivery.exists({ key: markerKey });
            if (!marked) {
              await notificationService.create('User', uid, { type: 'system', title: a.title, message: a.body.slice(0, 300), link: a.link });
              await NotificationDelivery.create({ key: markerKey, recipient: person._id, recipientModel: 'User', category: a.category, channel: 'in_app', status: 'sent', transactional: false, announcement: a._id, sentAt: now }).catch(() => undefined);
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
        await Announcement.updateOne({ _id: a._id }, { $set: { status: 'sent', completedAt: now, 'stats.targeted': audience.length, 'stats.queued': queued } });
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

