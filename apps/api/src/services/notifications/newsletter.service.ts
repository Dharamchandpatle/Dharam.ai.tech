import { BRAND } from '@jobsetu/shared';
import { env } from '../../config/env';
import { Job, User } from '../../models';
import { publicJobFilter, startOfTodayIST } from '../../repositories/job.repository';
import { ApiError } from '../../utils/api-error';
import { buildPagination, skipFor } from '../../utils/pagination';
import { enqueue } from './delivery.service';
import { renderNotificationEmail } from './render';
import { unsubscribeToken } from './tokens';

const day = 86_400_000;
export const newsletterSubscriberFilter = { status: 'active', emailVerifiedAt: { $type: 'date' }, 'notificationSettings.categories.newsletter': true } as const;

export const newsletterService = {
  async preference(id: string) {
    const user = await User.findById(id).select('notificationSettings.categories.newsletter emailVerifiedAt').lean();
    if (!user) throw ApiError.notFound('Account');
    return { subscribed: user.notificationSettings?.categories?.newsletter === true, verified: Boolean(user.emailVerifiedAt) };
  },

  async update(id: string, subscribed: boolean) {
    const allowed = subscribed ? { emailVerifiedAt: { $type: 'date' as const } } : {};
    const result = await User.updateOne({ _id: id, ...allowed }, { $set: { 'notificationSettings.categories.newsletter': subscribed } });
    if (!result.matchedCount) throw ApiError.conflict('Verify your account email before subscribing.');
    return this.preference(id);
  },

  async list(page: number, limit: number) {
    const [rows, total] = await Promise.all([
      User.find(newsletterSubscriberFilter).sort({ _id: -1 }).skip(skipFor(page, limit)).limit(limit).select('email lastLoginAt').lean(),
      User.countDocuments(newsletterSubscriberFilter),
    ]);
    return { items: rows.map((user) => {
      const [local = '', domain = ''] = user.email.split('@');
      return { id: String(user._id), email: `${local.slice(0, 1)}***@${domain}`, lastLoginAt: user.lastLoginAt };
    }), pagination: buildPagination(page, limit, total) };
  },

  async queueWeekly(now = new Date(), batch = 50) {
    const start = startOfTodayIST(now);
    const calendarDay = new Date(start.getTime() + 19_800_000);
    const weekStart = new Date(calendarDay.getTime() - ((calendarDay.getUTCDay() + 6) % 7) * day).toISOString().slice(0, 10);
    const recipients = await User.find({ ...newsletterSubscriberFilter, 'notificationSettings.lastNewsletterWeek': { $ne: weekStart } })
      .sort({ _id: 1 }).limit(batch).select('_id').lean();
    if (!recipients.length) return 0;
    const jobs = await Job.find({ ...publicJobFilter(now), postedAt: { $gte: new Date(start.getTime() - 7 * day) } })
      .sort({ postedAt: -1, _id: -1 }).limit(6).select('title slug companyName lastDateToApply').lean();
    if (!jobs.length) return 0;
    const items = jobs.map((job) => ({
      title: job.title, company: job.companyName, listingUrl: `${env.WEB_APP_URL}/jobs/${job.slug}`,
      deadline: job.lastDateToApply?.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
    }));
    let queued = 0;
    for (const { _id } of recipients) {
      const token = unsubscribeToken(String(_id), 'newsletter');
      const message = renderNotificationEmail({
        heading: `${BRAND.name} weekly jobs digest`, intro: 'Recent openings with applications still open.', items,
        cta: { label: 'Browse all jobs', url: `${env.WEB_APP_URL}/jobs` },
        unsubscribeUrl: `${env.WEB_APP_URL}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`,
        reason: 'You subscribed to the weekly jobs digest in your DharamAiTech account.',
      });
      const result = await enqueue({ key: `newsletter:${weekStart}:${_id}`, recipient: _id, recipientModel: 'User', category: 'newsletter', message, now });
      if (result.status === 'queued') queued++;
      await User.updateOne({ _id }, { $set: { 'notificationSettings.lastNewsletterWeek': weekStart } });
    }
    return queued;
  },
};
