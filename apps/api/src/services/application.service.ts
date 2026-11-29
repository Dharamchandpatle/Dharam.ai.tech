import {
  APPLICATION_STATUSES,
  type ApplicationDTO,
  type ApplicationStatus,
  type applicationCreateSchema,
  type applicationsQuerySchema,
  type applicationUpdateSchema,
} from '@jobsetu/shared';
import { Types } from 'mongoose';
import type { z } from 'zod';
import { Application, Job } from '../models';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex } from '../utils/strings';

export const APPLICATIONS_LIMIT = 1000;

type Lean = {
  _id: Types.ObjectId;
  jobSlug?: string | null;
  jobTitle: string;
  companyName: string;
  location?: string | null;
  applicationUrl?: string | null;
  appliedAt?: Date | null;
  status: ApplicationStatus;
  notes?: string | null;
  statusHistory?: { status: ApplicationStatus; changedAt: Date }[];
  createdAt: Date;
  updatedAt: Date;
};

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);

export const toApplicationDTO = (a: Lean): ApplicationDTO => ({
  id: a._id.toString(),
  jobTitle: a.jobTitle,
  companyName: a.companyName,
  location: a.location ?? null,
  applicationUrl: a.applicationUrl ?? null,
  appliedAt: iso(a.appliedAt),
  status: a.status,
  notes: a.notes ?? null,
  jobSlug: a.jobSlug ?? null,
  statusHistory: (a.statusHistory ?? []).map((h) => ({ status: h.status, changedAt: new Date(h.changedAt).toISOString() })),
  createdAt: new Date(a.createdAt).toISOString(),
  updatedAt: new Date(a.updatedAt).toISOString(),
});

/** Every query includes `user`, so a user can only ever see or change their own entries. */
async function ownApplication(userId: string, id: string) {
  const app = await Application.findOne({ _id: id, user: userId });
  if (!app) throw ApiError.notFound('Application');
  return app;
}

export const applicationService = {
  async list(userId: string, query: z.output<typeof applicationsQuerySchema>) {
    const filter: Record<string, unknown> = { user: userId };
    if (query.status) filter.status = query.status;
    if (query.q) {
      const rx = { $regex: escapeRegex(query.q), $options: 'i' };
      filter.$or = [{ jobTitle: rx }, { companyName: rx }, { location: rx }];
    }
    const sort: Record<string, 1 | -1> = query.sort === 'applied' ? { appliedAt: -1, updatedAt: -1 } : { updatedAt: -1 };
    const [rows, total] = await Promise.all([
      Application.find(filter).sort(sort).skip(skipFor(query.page, query.limit)).limit(query.limit).lean<Lean[]>(),
      Application.countDocuments(filter),
    ]);
    return { items: rows.map(toApplicationDTO), pagination: buildPagination(query.page, query.limit, total) };
  },

  async countsByStatus(userId: string): Promise<Record<ApplicationStatus, number>> {
    const rows = await Application.aggregate<{ _id: ApplicationStatus; n: number }>([
      { $match: { user: new Types.ObjectId(userId) } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]);
    const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0])) as Record<ApplicationStatus, number>;
    for (const r of rows) counts[r._id] = r.n;
    return counts;
  },

  async get(userId: string, id: string) {
    return toApplicationDTO((await ownApplication(userId, id)).toObject() as unknown as Lean);
  },

  async create(userId: string, input: z.output<typeof applicationCreateSchema>) {
    if ((await Application.countDocuments({ user: userId })) >= APPLICATIONS_LIMIT) {
      throw ApiError.badRequest(`You can track up to ${APPLICATIONS_LIMIT} applications.`);
    }
    let link: { job: Types.ObjectId; jobSlug: string; jobTitle: string; companyName: string; applyUrl: string | null } | null = null;
    if (input.jobSlug) {
      // Linking works for expired jobs too — people track applications after the deadline.
      const job = await Job.findOne({ slug: input.jobSlug }).select('_id slug title companyName applyUrl').lean();
      if (!job) throw ApiError.validation([{ path: 'jobSlug', message: 'Job not found' }]);
      if (await Application.exists({ user: userId, job: job._id })) {
        throw ApiError.conflict('You are already tracking this job. Update the existing entry instead.');
      }
      link = { job: job._id, jobSlug: job.slug, jobTitle: job.title, companyName: job.companyName, applyUrl: job.applyUrl ?? null };
    }
    const jobTitle = input.jobTitle ?? link?.jobTitle;
    const companyName = input.companyName ?? link?.companyName;
    if (!jobTitle || !companyName) {
      throw ApiError.validation([
        ...(!jobTitle ? [{ path: 'jobTitle', message: 'Enter the job title' }] : []),
        ...(!companyName ? [{ path: 'companyName', message: 'Enter the company' }] : []),
      ]);
    }
    const app = await Application.create({
      user: userId,
      job: link?.job ?? null,
      jobSlug: link?.jobSlug ?? null,
      jobTitle,
      companyName,
      location: input.location ?? null,
      applicationUrl: input.applicationUrl ?? link?.applyUrl ?? null,
      appliedAt: input.appliedAt ?? null,
      status: input.status,
      notes: input.notes ?? null,
    });
    return toApplicationDTO(app.toObject() as unknown as Lean);
  },

  async update(userId: string, id: string, input: z.output<typeof applicationUpdateSchema>) {
    const app = await ownApplication(userId, id);
    for (const key of ['jobTitle', 'companyName', 'location', 'applicationUrl', 'appliedAt', 'status', 'notes'] as const) {
      if (input[key] !== undefined) app.set(key, input[key]);
    }
    await app.save();
    return toApplicationDTO(app.toObject() as unknown as Lean);
  },

  async remove(userId: string, id: string) {
    const res = await Application.deleteOne({ _id: id, user: userId });
    if (!res.deletedCount) throw ApiError.notFound('Application');
  },
};
