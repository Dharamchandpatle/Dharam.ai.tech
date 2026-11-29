import { createHash } from 'node:crypto';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { NotificationDelivery } from '../../models';
import { notificationService } from '../notification.service';
import { enqueue } from './delivery.service';
import { renderNotificationEmail } from './render';

/**
 * Job alert digests. A job is announced to one alert at most once: a marker row is written per job the first time it is
 * announced, and later passes skip any job that already has one. The digest email goes through the delivery queue, so a
 * slow or failing mail provider never delays the alert run itself.
 */

export interface DigestJob {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  companyName: string;
  applyUrl?: string | null;
  locations?: { name: string }[] | null;
  lastDateToApply?: Date | null;
}

export interface DigestInput {
  alert: { _id: Types.ObjectId; user: Types.ObjectId; name: string };
  user: { _id: Types.ObjectId; name: string; notificationPreferences?: { inApp?: { jobAlerts?: boolean }; email?: { jobAlerts?: boolean } } | null };
  jobs: DigestJob[];
  total: number;
  /** Per-alert one-click unsubscribe link (turns off only this alert). Built by the alert service, which stores its hash. */
  alertUnsubscribeUrl: string;
  viewAllPath: string;
  now: Date;
}

const markerKey = (alertId: string, jobId: string) => `alert-job:${alertId}:${jobId}`;

const dateText = (d: Date | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/** Returns true when at least one job was newly announced to this alert. */
export async function deliverAlertDigest(input: DigestInput): Promise<boolean> {
  const { alert, user, jobs, total, viewAllPath, now } = input;
  const alertId = String(alert._id);
  const seen = await NotificationDelivery.find({ key: { $in: jobs.map((j) => markerKey(alertId, String(j._id))) } })
    .select('key')
    .lean<{ key: string }[]>();
  const seenKeys = new Set(seen.map((s) => s.key));
  const fresh = jobs.filter((j) => !seenKeys.has(markerKey(alertId, String(j._id))));
  if (fresh.length === 0) return false;

  // Mark first, so a crash between marking and sending errs towards "not announced twice" rather than towards repeats.
  for (const j of fresh) {
    await NotificationDelivery.create({
      key: markerKey(alertId, String(j._id)),
      recipient: user._id,
      recipientModel: 'User',
      category: 'job_alerts',
      channel: 'in_app',
      status: 'sent',
      transactional: false,
      job: j._id,
      alert: alert._id,
      sentAt: now,
    }).catch((err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    });
  }

  const prefs = user.notificationPreferences;
  if (prefs?.inApp?.jobAlerts ?? true) {
    await notificationService.create('User', user._id, {
      type: 'job_alert',
      title: `${total} new job${total === 1 ? '' : 's'} for “${alert.name}”`,
      message: fresh.slice(0, 3).map((j) => `${j.title} — ${j.companyName}`).join(' · '),
      link: viewAllPath,
    });
  }

  const items = fresh.map((j) => ({
    title: j.title,
    company: j.companyName,
    location: (j.locations ?? []).map((l) => l.name).join(', ') || 'India',
    deadline: dateText(j.lastDateToApply),
    applyUrl: j.applyUrl ?? null,
    listingUrl: `${env.WEB_APP_URL}/jobs/${j.slug}`,
  }));
  const message = renderNotificationEmail({
    heading: `${total} new job${total === 1 ? '' : 's'} for “${alert.name}”`,
    intro: `Here are the newest openings that match your alert. Every apply link goes to the employer’s own application page.`,
    items,
    cta: { label: 'See all matching jobs', url: `${env.WEB_APP_URL}${viewAllPath}` },
    unsubscribeUrl: input.alertUnsubscribeUrl,
    reason: `You set up the alert “${alert.name}” on ${env.WEB_APP_URL.replace(/^https?:\/\//, '')}.`,
  });
  // The key names the exact set of jobs in this digest. A later pass with different new jobs gets its own key, so it is not dropped.
  const jobSet = createHash('sha256').update(fresh.map((j) => String(j._id)).sort().join(',')).digest('hex').slice(0, 24);
  await enqueue({
    key: `alert-digest:${alertId}:${jobSet}`,
    recipient: user._id,
    recipientModel: 'User',
    category: 'job_alerts',
    message,
    link: viewAllPath,
    alert: alert._id,
    now,
  });
  return true;
}
