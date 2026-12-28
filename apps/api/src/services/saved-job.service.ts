import type {
  ApplicationStatus,
  JobListItemDTO,
  RecentlyViewedDTO,
  SavedJobDTO,
  SavedJobsQuery,
  savedJobUpdateSchema,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { Application, Job, JobView, SavedJob, User } from '../models';
import { jobDeadlinePassed, jobRepository, publicJobFilter, startOfTodayIST } from '../repositories/job.repository';
import { ApiError } from '../utils/api-error';
import { buildPagination } from '../utils/pagination';
import { escapeRegex } from '../utils/strings';
import { enqueue } from './notifications/delivery.service';
import type { MailMessage } from './mail/mail.service';
import { mailTemplates } from './mail/templates';
import { toJobListItem, type PopulatedJob } from './mappers';
import { notificationService } from './notification.service';

export const SAVED_JOBS_LIMIT = 500;
const DAY_MS = 86_400_000;

/** Populates the live job (null if deleted) with everything the job card needs. */
const JOB_POPULATE = {
  path: 'job',
  populate: [
    { path: 'company', select: 'name slug logo type isVerified' },
    { path: 'category', select: 'name slug' },
    { path: 'locations', select: 'name slug' },
    { path: 'skills', select: 'name slug' },
  ],
};

type Snapshot = { slug: string; title: string; companyName: string };
type LiveJob = (PopulatedJob & { status: string; lastDateToApply?: Date | null }) | null;

/** A personal record shows the full card only while the job is publicly open. */
export function liveJobOrNull(job: LiveJob): JobListItemDTO | null {
  if (!job || job.status !== 'published') return null;
  if (jobDeadlinePassed(job.lastDateToApply, job.deadlineHasTime)) return null;
  return toJobListItem(job);
}

async function findOpenJob(slug: string) {
  const job = await Job.findOne({ ...publicJobFilter(), slug }).select('_id slug title companyName').lean();
  if (!job) throw ApiError.notFound('Job');
  return job;
}

async function applicationsByJob(userId: string, jobIds: Types.ObjectId[]) {
  const apps = await Application.find({ user: userId, job: { $in: jobIds } }).select('_id job status').lean();
  return new Map(apps.map((a) => [String(a.job), { id: a._id.toString(), status: a.status as ApplicationStatus }]));
}

type SavedRow = {
  _id: Types.ObjectId;
  job: LiveJob | Types.ObjectId;
  snapshot: Snapshot;
  note?: string | null;
  remindBeforeDeadline?: boolean;
  createdAt: Date;
};

function jobIdOf(row: SavedRow): string {
  const j = row.job as { _id?: Types.ObjectId } | Types.ObjectId | null;
  return j && '_id' in j && j._id ? String(j._id) : String(j);
}

function toSavedDTO(row: SavedRow, apps: Map<string, { id: string; status: ApplicationStatus }>, live: JobListItemDTO | null): SavedJobDTO {
  const app = apps.get(jobIdOf(row));
  return {
    id: row._id.toString(),
    savedAt: new Date(row.createdAt).toISOString(),
    note: row.note ?? null,
    remindBeforeDeadline: row.remindBeforeDeadline ?? true,
    status: app?.status ?? null,
    applicationId: app?.id ?? null,
    snapshot: { slug: row.snapshot.slug, title: row.snapshot.title, companyName: row.snapshot.companyName },
    job: live,
  };
}

/** Builds DTOs for raw (unpopulated) saved rows: used by list, dashboard and single-row responses. */
export async function hydrateSaved(userId: string, rows: SavedRow[]): Promise<SavedJobDTO[]> {
  const populated = (await SavedJob.populate(rows, JOB_POPULATE)) as unknown as SavedRow[];
  const jobIds = populated.map((r) => (r.job && '_id' in (r.job as object) ? (r.job as { _id: Types.ObjectId })._id : null)).filter(Boolean) as Types.ObjectId[];
  const apps = await applicationsByJob(userId, jobIds);
  return populated.map((r) => toSavedDTO(r, apps, liveJobOrNull(r.job as LiveJob)));
}

export const savedJobService = {
  async list(userId: string, query: SavedJobsQuery) {
    const filter: Record<string, unknown> = { user: userId };
    if (query.q) {
      const rx = { $regex: escapeRegex(query.q), $options: 'i' };
      filter.$or = [{ 'snapshot.title': rx }, { 'snapshot.companyName': rx }];
    }
    if (query.status) {
      const tracked = await Application.find({ user: userId, job: { $ne: null }, ...(query.status !== 'untracked' && { status: query.status }) })
        .distinct('job');
      filter.job = query.status === 'untracked' ? { $nin: tracked } : { $in: tracked };
    }

    // Saved lists are capped (SAVED_JOBS_LIMIT), so availability filtering and deadline sorting
    // run in memory on the full set — simple and exact.
    const rows = await SavedJob.find(filter).sort({ createdAt: -1 }).limit(SAVED_JOBS_LIMIT).lean<SavedRow[]>();
    let items = await hydrateSaved(userId, rows);
    if (query.availability === 'open') items = items.filter((i) => i.job);
    if (query.availability === 'closed') items = items.filter((i) => !i.job);
    if (query.sort === 'deadline') {
      const key = (i: SavedJobDTO) => (i.job?.lastDateToApply ? Date.parse(i.job.lastDateToApply) : Number.POSITIVE_INFINITY);
      items.sort((a, b) => key(a) - key(b));
    }
    const start = (query.page - 1) * query.limit;
    return { items: items.slice(start, start + query.limit), pagination: buildPagination(query.page, query.limit, items.length) };
  },

  /** Slugs of everything the user has saved — powers the bookmark state on job cards. */
  async slugs(userId: string) {
    const rows = await SavedJob.find({ user: userId }).select('snapshot.slug').lean();
    return rows.map((r) => r.snapshot.slug);
  },

  /** Idempotent: saving twice returns the existing bookmark. */
  async save(userId: string, slug: string) {
    const job = await findOpenJob(slug);
    const existing = await SavedJob.findOne({ user: userId, job: job._id }).lean<SavedRow>();
    if (existing) return { created: false, item: (await hydrateSaved(userId, [existing]))[0]! };

    if ((await SavedJob.countDocuments({ user: userId })) >= SAVED_JOBS_LIMIT) {
      throw ApiError.badRequest(`You can save up to ${SAVED_JOBS_LIMIT} jobs. Remove some to save more.`);
    }
    try {
      const doc = await SavedJob.create({
        user: userId,
        job: job._id,
        snapshot: { slug: job.slug, title: job.title, companyName: job.companyName },
      });
      await jobRepository.incrementStat(job._id, 'saves');
      return { created: true, item: (await hydrateSaved(userId, [doc.toObject() as unknown as SavedRow]))[0]! };
    } catch (err) {
      // Concurrent double-click: the unique index wins, return the row that exists.
      if ((err as { code?: number }).code === 11000) {
        const row = await SavedJob.findOne({ user: userId, job: job._id }).lean<SavedRow>();
        return { created: false, item: (await hydrateSaved(userId, [row!]))[0]! };
      }
      throw err;
    }
  },

  async remove(userId: string, slug: string) {
    const row = await SavedJob.findOneAndDelete({ user: userId, 'snapshot.slug': slug }).lean();
    if (!row) throw ApiError.notFound('Saved job');
    await jobRepository.incrementStat(row.job, 'saves', -1).catch(() => undefined);
  },

  async update(userId: string, slug: string, input: z.output<typeof savedJobUpdateSchema>) {
    const row = await SavedJob.findOne({ user: userId, 'snapshot.slug': slug });
    if (!row) throw ApiError.notFound('Saved job');
    if (input.note !== undefined) row.note = input.note;
    if (input.remindBeforeDeadline !== undefined) row.remindBeforeDeadline = input.remindBeforeDeadline;
    await row.save();

    if (input.status) {
      // Single source of truth: the status lives on the tracker entry linked to this job.
      const app = await Application.findOne({ user: userId, job: row.job });
      if (app) {
        app.status = input.status;
        await app.save();
      } else {
        const job = await Job.findById(row.job).select('applyUrl').lean();
        await Application.create({
          user: userId,
          job: row.job,
          jobSlug: row.snapshot.slug,
          jobTitle: row.snapshot.title,
          companyName: row.snapshot.companyName,
          applicationUrl: job?.applyUrl ?? null,
          status: input.status,
        });
      }
    }
    return (await hydrateSaved(userId, [row.toObject() as unknown as SavedRow]))[0]!;
  },

  /**
   * Scheduler task: one reminder per saved job closing within 2 days (in-app and/or email,
   * per the user's preferences). Idempotent via `reminderSentAt`.
   */
  async sendDeadlineReminders(now = new Date()): Promise<number> {
    const from = startOfTodayIST(now);
    const to = new Date(from.getTime() + 3 * DAY_MS);
    const closing = await Job.find({ ...publicJobFilter(now), lastDateToApply: { $gte: from, $lt: to } })
      .select('_id slug title companyName lastDateToApply')
      .lean();
    if (!closing.length) return 0;
    const jobById = new Map(closing.map((j) => [String(j._id), j]));

    const due = await SavedJob.find({ job: { $in: closing.map((j) => j._id) }, remindBeforeDeadline: true, reminderSentAt: null })
      .select('_id user job')
      .lean();
    const byUser = new Map<string, typeof due>();
    for (const d of due) byUser.set(String(d.user), [...(byUser.get(String(d.user)) ?? []), d]);

    let sent = 0;
    for (const [userId, rows] of byUser) {
      const user = await User.findById(userId).select('name email emailVerifiedAt status notificationPreferences').lean();
      if (!user || user.status === 'suspended') continue;
      const jobs = rows.map((r) => jobById.get(String(r.job))!);
      const prefs = user.notificationPreferences;
      try {
        if (prefs?.inApp?.deadlineReminders ?? true) {
          for (const j of jobs) {
            await notificationService.create('User', userId, {
              type: 'saved_job_deadline',
              title: `Closing soon: ${j.title}`,
              message: `${j.companyName} · last date ${new Date(j.lastDateToApply!).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
              link: `/jobs/${j.slug}`,
            });
          }
        }
        if ((prefs?.email?.deadlineReminders ?? true) && user.emailVerifiedAt) {
          await enqueueReminderEmail(userId, rows.map((r) => String(r._id)), 
            mailTemplates.deadlineReminder(
              user.email,
              user.name,
              jobs.map((j) => ({
                title: j.title,
                companyName: j.companyName,
                deadline: new Date(j.lastDateToApply!).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
                url: `${env.WEB_APP_URL}/jobs/${j.slug}`,
              })),
            ),
          );
        }
        await SavedJob.updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { reminderSentAt: now } });
        sent += rows.length;
      } catch (err) {
        logger.error({ err, userId }, 'Deadline reminder failed');
      }
    }
    return sent;
  },
};

// ---------- Recently viewed ----------
export const historyService = {
  /** Records a view for signed-in job seekers who allow personalisation. Fire-and-forget. */
  async record(userId: string, job: { _id: Types.ObjectId; slug: string; title: string; companyName: string }) {
    const user = await User.findById(userId).select('consent').lean();
    if (!user || user.consent?.personalization === false) return;
    await JobView.updateOne(
      { user: userId, job: job._id },
      { $set: { viewedAt: new Date(), snapshot: { slug: job.slug, title: job.title, companyName: job.companyName } } },
      { upsert: true },
    );
  },

  async list(userId: string, limit = 20): Promise<RecentlyViewedDTO[]> {
    const rows = await JobView.find({ user: userId }).sort({ viewedAt: -1 }).limit(limit).populate(JOB_POPULATE).lean();
    return rows.map((r) => ({
      viewedAt: new Date(r.viewedAt).toISOString(),
      snapshot: { slug: r.snapshot.slug, title: r.snapshot.title, companyName: r.snapshot.companyName },
      job: liveJobOrNull(r.job as unknown as LiveJob),
    }));
  },

  async clear(userId: string) {
    const res = await JobView.deleteMany({ user: userId });
    return res.deletedCount;
  },
};

/** Deadline reminders go through the delivery queue: one message per group, recorded, retried, and subject to preferences. */
async function enqueueReminderEmail(userId: string, savedIds: string[], msg: MailMessage) {
  await enqueue({
    key: `deadline-group:${userId}:${[...savedIds].sort().join('.')}`,
    recipient: userId,
    recipientModel: 'User',
    category: 'deadline_reminders',
    message: { subject: msg.subject, html: msg.html, text: msg.text },
    link: '/dashboard/saved',
  });
}
