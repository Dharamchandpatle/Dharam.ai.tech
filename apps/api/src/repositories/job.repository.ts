import type { QueryFilter, SortOrder, Types } from 'mongoose';
import { Job, type IJob } from '../models';

export type JobFilter = QueryFilter<IJob>;
export type JobSortSpec = Record<string, SortOrder | { $meta: 'textScore' }>;

/** Listings a candidate can open by link: published, plus expired and closed ones, which stay visible with a status. */
export function detailJobFilter(slug: string): JobFilter {
  return { slug, status: { $in: ['published', 'expired', 'closed'] } };
}

/** Start of the current calendar day in IST. */
export function startOfTodayIST(now = new Date()): Date {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

export function deadlinePassedClauses(now: Date): JobFilter[] {
  return [
    { lastDateToApply: { $lt: startOfTodayIST(now) } },
    { deadlineHasTime: true, lastDateToApply: { $gte: startOfTodayIST(now), $lte: now } },
  ];
}

export function jobDeadlinePassed(deadline: Date | null | undefined, exact: boolean | undefined, now = new Date()) {
  return Boolean(deadline && (exact ? deadline <= now : deadline < startOfTodayIST(now)));
}

/** Open jobs, including those with no stated deadline. */
export function publicJobFilter(now = new Date()): JobFilter {
  return { status: 'published', $nor: deadlinePassedClauses(now) };
}

export function closingSoonJobFilter(now = new Date()): JobFilter {
  const start = startOfTodayIST(now);
  return { ...publicJobFilter(now), lastDateToApply: { $gte: start, $lt: new Date(start.getTime() + 7 * 86_400_000) } };
}

const LIST_POPULATE = [
  { path: 'company', select: 'name slug logo type isVerified' },
  { path: 'category', select: 'name slug' },
  { path: 'locations', select: 'name slug country type' },
  { path: 'skills', select: 'name slug' },
];

const DETAIL_POPULATE = [
  {
    path: 'company',
    select: 'name slug logo type isVerified website description industry size headquarters foundedYear',
  },
  ...LIST_POPULATE.slice(1),
  { path: 'preferredSkills', select: 'name slug' },
];

const LIST_PROJECTION =
  'slug title company category locations skills jobType workMode experienceLevel experience sector salary batches educationLevels isFeatured isUrgent isRecruitmentDrive postedAt lastDateToApply';

export interface GroupRow {
  /** The grouped value: an enum string, a number (batch year) or an ObjectId. */
  key: string | number | Types.ObjectId;
  /** Distinct matching job ids in this group. Distinct, so a job with two cities counts once per city. */
  ids: Types.ObjectId[];
}

export const jobRepository = {
  async findMany(filter: JobFilter, sort: JobSortSpec, skip: number, limit: number, withScore: boolean) {
    const projection = withScore ? `${LIST_PROJECTION} score` : LIST_PROJECTION;
    const query = Job.find(filter, withScore ? { score: { $meta: 'textScore' } } : undefined)
      .select(projection)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate(LIST_POPULATE)
      .lean();
    return query.exec();
  },

  count(filter: JobFilter) {
    return Job.countDocuments(filter).exec();
  },

  /**
   * Groups matching jobs by a field and returns the distinct ids in each group. Array fields are unwound, so a job
   * appears once per value it carries. `$addToSet` keeps each id once per group, which keeps counts exact.
   */
  async groupIds(filter: JobFilter, field: string, unwind: boolean): Promise<GroupRow[]> {
    const path = `$${field}`;
    const rows = await Job.aggregate<{ _id: GroupRow['key']; ids: Types.ObjectId[] }>([
      { $match: filter },
      ...(unwind ? [{ $unwind: path }] : []),
      { $group: { _id: path, ids: { $addToSet: '$_id' } } },
    ]).exec();
    return rows.filter((r) => r._id !== null && r._id !== undefined).map((r) => ({ key: r._id, ids: r.ids }));
  },

  findOneDetailed(filter: JobFilter) {
    return Job.findOne(filter).populate(DETAIL_POPULATE).lean().exec();
  },

  findOneForApply(filter: JobFilter) {
    return Job.findOne(filter).select('_id applyMethod applyUrl applyEmail').lean().exec();
  },

  /** Fire-and-forget counters; `$inc` is atomic so concurrent requests never lose updates. */
  incrementStat(id: Types.ObjectId, stat: 'views' | 'applyClicks' | 'saves', by = 1) {
    return Job.updateOne({ _id: id }, { $inc: { [`stats.${stat}`]: by } }).exec();
  },

  /** Open-job counts grouped by a field (array fields are unwound). */
  async countOpenBy(field: 'category' | 'locations' | 'company', now = new Date(), filter: JobFilter = {}) {
    const rows = await Job.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { ...filter, ...publicJobFilter(now) } },
      ...(field === 'locations' ? [{ $unwind: '$locations' }] : []),
      { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    ]);
    return new Map(rows.filter((r) => r._id).map((r) => [String(r._id), r.count]));
  },

  /**
   * Disclosed pay across matching listings. Undisclosed listings are excluded from min and max, and only counted in
   * `total`, so an unpublished salary is never averaged in or displayed as a figure.
   */
  async salaryRange(filter: JobFilter) {
    const [row] = await Job.aggregate<{ total: number; disclosed: number; min: number | null; max: number | null }>([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          disclosed: { $sum: { $cond: [{ $eq: ['$salary.isDisclosed', true] }, 1, 0] } },
          min: { $min: { $cond: [{ $eq: ['$salary.isDisclosed', true] }, '$salary.annualMin', null] } },
          max: { $max: { $cond: [{ $eq: ['$salary.isDisclosed', true] }, '$salary.annualMax', null] } },
        },
      },
    ]).exec();
    return row ? { total: row.total, disclosed: row.disclosed, min: row.min ?? null, max: row.max ?? null } : { total: 0, disclosed: 0, min: null, max: null };
  },

  /** Titles and companies that contain the text, for search suggestions. Only public listings. */
  async titleSuggestions(pattern: RegExp, limit: number) {
    return Job.find({ ...publicJobFilter(), title: pattern })
      .select('slug title companyName')
      .sort({ postedAt: -1 })
      .limit(limit)
      .lean<{ slug: string; title: string; companyName: string }[]>()
      .exec();
  },

  /** Marks jobs whose last date has passed as `expired`. Returns the number updated. */
  async expireOverdue(now = new Date()) {
    const res = await Job.updateMany(
      { status: 'published', $or: deadlinePassedClauses(now) },
      { $set: { status: 'expired' } },
    ).exec();
    return res.modifiedCount;
  },
};
