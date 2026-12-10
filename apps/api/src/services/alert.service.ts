import {
  ALERT_FREQUENCIES,
  type AlertFrequency,
  type JobAlertDTO,
  type jobAlertInputSchema,
  type JobListItemDTO,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import { logger } from '../config/logger';
import { Job, JobAlert, User } from '../models';
import { jobRepository, publicJobFilter, type JobFilter } from '../repositories/job.repository';
import { taxonomyRepository } from '../repositories/taxonomy.repository';
import { ApiError } from '../utils/api-error';
import { deliverAlertDigest, type DigestJob } from './notifications/alert-digest';
import { generateOpaqueToken, hashToken } from '../utils/tokens';
import { env } from '../config/env';
import { toJobListItem, type PopulatedJob } from './mappers';

export const ALERTS_PER_USER = 20;

/** Minimum gap between digests per frequency (slightly under the nominal period to absorb scheduler jitter). */
export const ALERT_INTERVAL_MS: Record<AlertFrequency, number> = {
  instant: 10 * 60_000,
  daily: 23 * 3_600_000,
  weekly: (7 * 24 - 1) * 3_600_000,
};

type Ref = { _id: Types.ObjectId; slug: string; name: string };
interface Criteria {
  keywords?: string | null;
  skills?: (Types.ObjectId | Ref)[];
  categories?: (Types.ObjectId | Ref)[];
  locations?: (Types.ObjectId | Ref)[];
  jobTypes?: JobAlertDTO['jobTypes'];
  workModes?: JobAlertDTO['workModes'];
  experienceLevels?: JobAlertDTO['experienceLevels'];
  sectors?: JobAlertDTO['sectors'];
  salaryMin?: number | null;
  salaryMax?: number | null;
}
const idOf = (v: Types.ObjectId | Ref) => ('_id' in v && (v as Ref).slug ? (v as Ref)._id : (v as Types.ObjectId));
const refsOf = (list?: (Types.ObjectId | Ref)[]) =>
  (list ?? []).filter((r): r is Ref => typeof (r as Ref).slug === 'string').map((r) => ({ slug: r.slug, name: r.name }));

const POPULATE = [
  { path: 'criteria.skills', select: 'slug name' },
  { path: 'criteria.categories', select: 'slug name' },
  { path: 'criteria.locations', select: 'slug name' },
];

/** Translates alert criteria into the same Job query the public search uses. */
export function buildAlertFilter(c: Criteria, since?: Date | null, now = new Date()): JobFilter {
  const f: JobFilter = publicJobFilter(now);
  if (c.keywords) f.$text = { $search: c.keywords };
  if (c.skills?.length) f.skills = { $in: c.skills.map(idOf) };
  if (c.categories?.length) f.category = { $in: c.categories.map(idOf) };
  if (c.locations?.length) f.locations = { $in: c.locations.map(idOf) };
  if (c.jobTypes?.length) f.jobType = { $in: c.jobTypes };
  if (c.workModes?.length) f.workMode = { $in: c.workModes };
  if (c.experienceLevels?.length) f.experienceLevel = { $in: c.experienceLevels };
  if (c.sectors?.length) f.sector = { $in: c.sectors };
  if (c.salaryMin != null) f['salary.annualMax'] = { $gte: c.salaryMin };
  if (c.salaryMax != null) f['salary.annualMin'] = { $lte: c.salaryMax };
  if (since) f.postedAt = { $gt: since };
  return f;
}

/** Public search URL equivalent to an alert, used for "see all" links. */
export function alertSearchParams(c: Criteria): URLSearchParams {
  const p = new URLSearchParams();
  if (c.keywords) p.set('q', c.keywords);
  const slugs = (list?: (Types.ObjectId | Ref)[]) => refsOf(list).map((r) => r.slug).join(',');
  if (slugs(c.skills)) p.set('skill', slugs(c.skills));
  if (slugs(c.categories)) p.set('category', slugs(c.categories));
  if (slugs(c.locations)) p.set('location', slugs(c.locations));
  if (c.jobTypes?.length) p.set('jobType', c.jobTypes.join(','));
  if (c.workModes?.length) p.set('workMode', c.workModes.join(','));
  if (c.experienceLevels?.length) p.set('experienceLevel', c.experienceLevels.join(','));
  if (c.sectors?.length) p.set('sector', c.sectors.join(','));
  if (c.salaryMin != null) p.set('salaryMin', String(c.salaryMin));
  return p;
}

type AlertDoc = {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  name: string;
  criteria: Criteria;
  frequency: AlertFrequency;
  isActive: boolean;
  lastSentAt?: Date | null;
  createdAt: Date;
};

async function toAlertDTO(a: AlertDoc): Promise<JobAlertDTO> {
  const c = a.criteria ?? {};
  return {
    id: a._id.toString(),
    name: a.name,
    keywords: c.keywords ?? null,
    skills: refsOf(c.skills),
    locations: refsOf(c.locations),
    categories: refsOf(c.categories),
    jobTypes: (c.jobTypes ?? []) as JobAlertDTO['jobTypes'],
    workModes: (c.workModes ?? []) as JobAlertDTO['workModes'],
    experienceLevels: (c.experienceLevels ?? []) as JobAlertDTO['experienceLevels'],
    sectors: (c.sectors ?? []) as JobAlertDTO['sectors'],
    salaryMin: c.salaryMin ?? null,
    salaryMax: c.salaryMax ?? null,
    frequency: a.frequency,
    isActive: a.isActive,
    lastSentAt: a.lastSentAt ? new Date(a.lastSentAt).toISOString() : null,
    matchCount: await jobRepository.count(buildAlertFilter(c)),
    createdAt: new Date(a.createdAt).toISOString(),
  };
}

async function toCriteria(input: z.output<typeof jobAlertInputSchema>) {
  const [skills, categories, locations] = await Promise.all([
    taxonomyRepository.skillIds(input.skills),
    taxonomyRepository.categoryIds(input.categories),
    taxonomyRepository.locationIds(input.locations),
  ]);
  return {
    keywords: input.keywords ?? null,
    skills,
    categories,
    locations,
    jobTypes: input.jobTypes,
    workModes: input.workModes,
    experienceLevels: input.experienceLevels,
    sectors: input.sectors,
    salaryMin: input.salaryMin ?? null,
    salaryMax: input.salaryMax ?? null,
  };
}

async function ownAlert(userId: string, id: string) {
  const alert = await JobAlert.findOne({ _id: id, user: userId });
  if (!alert) throw ApiError.notFound('Job alert');
  return alert;
}

const reload = async (id: Types.ObjectId) =>
  toAlertDTO((await JobAlert.findById(id).populate(POPULATE).lean()) as unknown as AlertDoc);

export const alertService = {
  async list(userId: string) {
    const rows = await JobAlert.find({ user: userId }).sort({ createdAt: -1 }).populate(POPULATE).lean();
    return Promise.all((rows as unknown as AlertDoc[]).map(toAlertDTO));
  },

  async create(userId: string, input: z.output<typeof jobAlertInputSchema>) {
    if ((await JobAlert.countDocuments({ user: userId })) >= ALERTS_PER_USER) {
      throw ApiError.badRequest(`You can have up to ${ALERTS_PER_USER} job alerts. Delete one to add another.`);
    }
    const alert = await JobAlert.create({
      user: userId,
      name: input.name,
      criteria: await toCriteria(input),
      frequency: input.frequency,
      isActive: input.isActive,
    });
    return reload(alert._id);
  },

  async update(userId: string, id: string, input: z.output<typeof jobAlertInputSchema>) {
    const alert = await ownAlert(userId, id);
    alert.set({ name: input.name, criteria: await toCriteria(input), frequency: input.frequency, isActive: input.isActive });
    await alert.save();
    return reload(alert._id);
  },

  async setActive(userId: string, id: string, isActive: boolean) {
    const alert = await ownAlert(userId, id);
    alert.isActive = isActive;
    await alert.save();
    return reload(alert._id);
  },

  async remove(userId: string, id: string) {
    const alert = await ownAlert(userId, id);
    await alert.softDelete(userId);
  },

  /** Open jobs matching the alert right now (preview). */
  async matches(userId: string, id: string, limit = 20): Promise<JobListItemDTO[]> {
    const alert = await ownAlert(userId, id);
    const docs = await jobRepository.findMany(buildAlertFilter(alert.criteria as Criteria), { postedAt: -1, _id: -1 }, 0, limit, false);
    return (docs as unknown as PopulatedJob[]).map(toJobListItem);
  },

  /** One-click unsubscribe from alert emails (token from the email link; no login needed). */
  async unsubscribe(token: string) {
    const alert = await JobAlert.findOne({ unsubscribeTokenHash: hashToken(token) }).select('+unsubscribeTokenHash');
    if (!alert) throw ApiError.badRequest('This unsubscribe link is invalid or has expired');
    alert.isActive = false;
    await alert.save();
    return { name: alert.name };
  },

  /**
   * Scheduler task: claims due alerts one at a time (atomic `findOneAndUpdate`, so multiple
   * instances never double-send), finds jobs published since the last digest and delivers
   * in-app and/or email notifications according to the user's preferences.
   */
  async dispatchDue(now = new Date(), maxPerRun = 1000): Promise<{ processed: number; notified: number }> {
    let processed = 0;
    let notified = 0;
    for (const frequency of ALERT_FREQUENCIES) {
      const cutoff = new Date(now.getTime() - ALERT_INTERVAL_MS[frequency]);
      while (processed < maxPerRun) {
        const claimed = (await JobAlert.findOneAndUpdate(
          {
            isActive: true,
            frequency,
            $or: [{ lastSentAt: { $lte: cutoff } }, { lastSentAt: null, createdAt: { $lte: cutoff } }],
          },
          { $set: { lastSentAt: now } },
          { new: false, sort: { lastSentAt: 1 } },
        )
          .populate(POPULATE)
          .lean()) as unknown as AlertDoc | null;
        if (!claimed) break;
        processed++;
        try {
          if (await deliver(claimed, now)) notified++;
        } catch (err) {
          logger.error({ err, alertId: claimed._id.toString() }, 'Job alert delivery failed');
        }
      }
    }
    return { processed, notified };
  },
};

async function deliver(alert: AlertDoc, now: Date): Promise<boolean> {
  const user = await User.findById(alert.user).select('name email emailVerifiedAt status notificationPreferences').lean();
  if (!user || user.status === 'suspended') return false;

  const filter = buildAlertFilter(alert.criteria as Criteria, alert.lastSentAt ?? alert.createdAt, now);
  const [jobs, total] = await Promise.all([
    Job.find(filter).sort({ postedAt: -1, _id: -1 }).limit(50).select('slug title companyName locations applyUrl lastDateToApply').populate('locations', 'name').lean(),
    jobRepository.count(filter),
  ]);
  await JobAlert.updateOne({ _id: alert._id }, { $set: { lastMatchCount: total } });
  if (!total) return false;

  // Announcements are de-duplicated per job and per alert, and email goes through the delivery queue (see alert-digest.ts).
  const viewAll = `/jobs?${alertSearchParams(alert.criteria).toString()}`;
  const token = generateOpaqueToken();
  await JobAlert.updateOne({ _id: alert._id }, { $set: { unsubscribeTokenHash: hashToken(token) } });
  return deliverAlertDigest({
    alertUnsubscribeUrl: `${env.WEB_APP_URL}/alerts/unsubscribe?token=${encodeURIComponent(token)}`,
    alert: { _id: alert._id, user: alert.user, name: alert.name },
    user: { _id: user._id, name: user.name, notificationPreferences: user.notificationPreferences },
    jobs: jobs as unknown as DigestJob[],
    total,
    viewAllPath: viewAll,
    now,
  });
}
