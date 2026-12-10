import type { Types } from 'mongoose';
import { Announcement, JobAlert, NotificationDelivery } from '../../models';
import { ApiError } from '../../utils/api-error';
import { recordAudit } from '../audit.service';

/**
 * Engagement and delivery figures for administrators. Everything is counted from the delivery records, so the numbers
 * explain exactly what was sent, what was held back and why, and what failed.
 */

const DAY_MS = 86_400_000;

export const notificationAnalytics = {
  async overview(days: number, now = new Date()) {
    const since = new Date(now.getTime() - days * DAY_MS);
    const email = { channel: 'email' as const, createdAt: { $gte: since } };
    const [byStatus, byCategory, bySuppression, clicks, activeAlerts, alertsByFrequency, announcements, failures] = await Promise.all([
      NotificationDelivery.aggregate<{ _id: string; n: number }>([{ $match: email }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      NotificationDelivery.aggregate<{ _id: { category: string; status: string }; n: number }>([{ $match: email }, { $group: { _id: { category: '$category', status: '$status' }, n: { $sum: 1 } } }]),
      NotificationDelivery.aggregate<{ _id: string; n: number }>([{ $match: { ...email, status: 'suppressed' } }, { $group: { _id: '$suppressedReason', n: { $sum: 1 } } }]),
      NotificationDelivery.aggregate<{ total: number }>([{ $match: { ...email, clicks: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$clicks' } } }]),
      JobAlert.countDocuments({ isActive: true }),
      JobAlert.aggregate<{ _id: string; n: number }>([{ $match: { isActive: true } }, { $group: { _id: '$frequency', n: { $sum: 1 } } }]),
      Announcement.countDocuments({ createdAt: { $gte: since } }),
      NotificationDelivery.find({ ...email, status: 'failed' }).sort({ createdAt: -1 }).limit(20).select('category lastError attempts createdAt').lean<{ category: string; lastError: string | null; attempts: number; createdAt: Date }[]>(),
    ]);
    const counts = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
    const sent = counts.sent ?? 0;
    const clickTotal = clicks[0]?.total ?? 0;
    return {
      days,
      email: { sent, failed: counts.failed ?? 0, suppressed: counts.suppressed ?? 0, queued: (counts.queued ?? 0) + (counts.sending ?? 0) },
      clicks: { total: clickTotal, perSentEmail: sent ? Math.round((clickTotal / sent) * 1000) / 1000 : 0 },
      byCategory: byCategory.map((r) => ({ category: r._id.category, status: r._id.status, count: r.n })),
      suppressedReasons: bySuppression.map((r) => ({ reason: r._id, count: r.n })),
      alerts: { active: activeAlerts, byFrequency: Object.fromEntries(alertsByFrequency.map((r) => [r._id, r.n])) },
      announcementsCreated: announcements,
      recentFailures: failures.map((f) => ({ category: f.category, error: f.lastError, attempts: f.attempts, at: f.createdAt })),
    };
  },

  /** Lists failed deliveries, newest first. The recipient is not included: only the category, error and attempts. */
  async failures(limit = 50) {
    return NotificationDelivery.find({ status: 'failed' })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('_id category channel lastError attempts createdAt message.subject')
      .lean<{ _id: Types.ObjectId; category: string; channel: string; lastError: string | null; attempts: number; createdAt: Date; message?: { subject?: string } | null }[]>()
      .then((rows) => rows.map((r) => ({ id: String(r._id), category: r.category, channel: r.channel, error: r.lastError, attempts: r.attempts, createdAt: r.createdAt, retryable: Boolean(r.message?.subject) })));
  },

  /** Puts a permanently failed delivery back at the front of the queue. Only failed rows can be retried. */
  async retry(id: string, actor: { id: string; email: string }, now = new Date()) {
    const row = await NotificationDelivery.findById(id).select('status message.subject').lean();
    if (!row) throw ApiError.notFound('Delivery');
    if (row.status !== 'failed') throw ApiError.conflict('Only a failed delivery can be retried.');
    if (!row.message?.subject) throw ApiError.conflict('This failed delivery no longer has a message to retry.');
    const updated = await NotificationDelivery.updateOne({ _id: id, status: 'failed' }, { $set: { status: 'queued', attempts: 0, lastError: null, nextAttemptAt: now } });
    if (!updated.matchedCount) throw ApiError.conflict('This delivery is already queued.');
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'notification.retry', resource: { type: 'NotificationDelivery', id }, changes: { after: { status: 'queued' } } });
    return { id, status: 'queued' };
  },
};
