import { JOB_STATUSES, type AdminAnalyticsQuery } from '@jobsetu/shared';
import { Category, Company, Employer, Job, JobEvent, JobSubmission, Location, Report, User } from '../models';
import { publicJobFilter } from '../repositories/job.repository';
import { toCsv } from '../utils/csv';

/**
 * Analytics are calendar days in India Standard Time (the platform's audience and listing deadlines are India-based).
 * Every figure comes from stored records. Nothing here is estimated, and popular searches are not shown because the
 * platform does not record search queries yet.
 */
const TZ = 'Asia/Kolkata';
const OFFSET = '+05:30';

const dayStart = (day: string) => new Date(`${day}T00:00:00${OFFSET}`);

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const pctChange = (current: number, previous: number): number | null => {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
};

interface DayPoint {
  date: string;
  jobsPublished: number;
  registrations: number;
  views: number;
  applyClicks: number;
}

/** One point per calendar day in the window, with zeros where nothing happened. */
async function dailySeries(from: string, to: string): Promise<DayPoint[]> {
  const start = dayStart(from);
  const end = dayStart(addDays(to, 1));
  const byDay = (field: string) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: TZ } });
  const [jobs, users, events] = await Promise.all([
    Job.aggregate<{ _id: string; n: number }>([
      { $match: { isDeleted: false, postedAt: { $gte: start, $lt: end } } },
      { $group: { _id: byDay('$postedAt'), n: { $sum: 1 } } },
    ]),
    User.aggregate<{ _id: string; n: number }>([
      { $match: { isDeleted: false, createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: byDay('$createdAt'), n: { $sum: 1 } } },
    ]),
    JobEvent.aggregate<{ _id: { d: string; t: string }; n: number }>([
      { $match: { at: { $gte: start, $lt: end }, type: { $in: ['view', 'apply_click'] } } },
      { $group: { _id: { d: byDay('$at'), t: '$type' }, n: { $sum: 1 } } },
    ]),
  ]);
  const count = (rows: { _id: string; n: number }[]) => new Map(rows.map((r) => [r._id, r.n]));
  const jobMap = count(jobs);
  const userMap = count(users);
  const views = new Map<string, number>();
  const clicks = new Map<string, number>();
  for (const e of events) (e._id.t === 'view' ? views : clicks).set(e._id.d, e.n);
  return dayList(from, to).map((date) => ({
    date,
    jobsPublished: jobMap.get(date) ?? 0,
    registrations: userMap.get(date) ?? 0,
    views: views.get(date) ?? 0,
    applyClicks: clicks.get(date) ?? 0,
  }));
}

/** Totals for a window. Used for the current period and the period before it. */
async function periodTotals(start: Date, end: Date) {
  const [jobsPublished, registrations, views, applyClicks, reportsOpened] = await Promise.all([
    Job.countDocuments({ postedAt: { $gte: start, $lt: end } }),
    User.countDocuments({ createdAt: { $gte: start, $lt: end } }),
    JobEvent.countDocuments({ type: 'view', at: { $gte: start, $lt: end } }),
    JobEvent.countDocuments({ type: 'apply_click', at: { $gte: start, $lt: end } }),
    Report.countDocuments({ createdAt: { $gte: start, $lt: end } }),
  ]);
  return { jobsPublished, registrations, views, applyClicks, reportsOpened };
}

export const adminAnalyticsService = {
  async overview(query: AdminAnalyticsQuery) {
    const { from, to } = query;
    const days = dayList(from, to).length;
    const windowStart = dayStart(from);
    const windowEnd = dayStart(addDays(to, 1));
    const prevFrom = addDays(from, -days);
    const prevTo = addDays(from, -1);
    const compare = query.compare !== false;

    const [current, previous, series, growthSeries] = await Promise.all([
      periodTotals(windowStart, windowEnd),
      compare ? periodTotals(dayStart(prevFrom), dayStart(addDays(prevTo, 1))) : Promise.resolve(null),
      dailySeries(from, to),
      dailySeries(addDays(to, -59), to),
    ]);

    // Snapshot figures are current state, not tied to the chosen window.
    const [statusRows, activeJobs, companies, verifiedCompanies, users, employers, pendingSubmissions, openReports] = await Promise.all([
      Job.aggregate<{ _id: string; n: number }>([{ $match: { isDeleted: false } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      Job.countDocuments(publicJobFilter()),
      Company.countDocuments({}),
      Company.countDocuments({ isVerified: true }),
      User.countDocuments({}),
      Employer.countDocuments({}),
      JobSubmission.countDocuments({ status: 'pending' }),
      Report.countDocuments({ status: { $in: ['open', 'investigating'] } }),
    ]);
    const byStatus = new Map(statusRows.map((r) => [r._id, r.n]));
    const jobsTotal = JOB_STATUSES.reduce((sum, s) => sum + (byStatus.get(s) ?? 0), 0);

    // Growth over the last day, week and month, each compared with the span just before it.
    const growthWindow = (span: number) => {
      const recent = growthSeries.slice(-span);
      const before = growthSeries.slice(-span * 2, -span);
      const sum = (rows: DayPoint[], key: 'registrations' | 'jobsPublished') => rows.reduce((s, r) => s + r[key], 0);
      return {
        registrations: { current: sum(recent, 'registrations'), previous: sum(before, 'registrations'), changePct: pctChange(sum(recent, 'registrations'), sum(before, 'registrations')) },
        jobsPublished: { current: sum(recent, 'jobsPublished'), previous: sum(before, 'jobsPublished'), changePct: pctChange(sum(recent, 'jobsPublished'), sum(before, 'jobsPublished')) },
      };
    };

    const [categoryRows, cityRows, companyRows, jobEngagement] = await Promise.all([
      Job.aggregate<{ _id: unknown; n: number }>([
        { $match: { ...publicJobFilter(), isDeleted: false } },
        { $group: { _id: '$category', n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $limit: 10 },
      ]),
      Job.aggregate<{ _id: unknown; n: number }>([
        { $match: { ...publicJobFilter(), isDeleted: false } },
        { $unwind: '$locations' },
        { $group: { _id: '$locations', n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $limit: 10 },
      ]),
      Job.aggregate<{ _id: unknown; n: number }>([
        { $match: { ...publicJobFilter(), isDeleted: false } },
        { $group: { _id: '$company', n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $limit: 10 },
      ]),
      JobEvent.aggregate<{ _id: unknown; views: number; applyClicks: number }>([
        { $match: { at: { $gte: windowStart, $lt: windowEnd }, type: { $in: ['view', 'apply_click'] } } },
        {
          $group: {
            _id: '$job',
            views: { $sum: { $cond: [{ $eq: ['$type', 'view'] }, 1, 0] } },
            applyClicks: { $sum: { $cond: [{ $eq: ['$type', 'apply_click'] }, 1, 0] } },
          },
        },
        { $sort: { views: -1, applyClicks: -1 } },
        { $limit: 10 },
      ]),
    ]);

    const [categories, cities, topCompanies, jobs] = await Promise.all([
      Category.find({ _id: { $in: categoryRows.map((r) => r._id).filter(Boolean) } }).select('name').lean<{ _id: unknown; name: string }[]>(),
      Location.find({ _id: { $in: cityRows.map((r) => r._id).filter(Boolean) } }).select('name').lean<{ _id: unknown; name: string }[]>(),
      Company.find({ _id: { $in: companyRows.map((r) => r._id).filter(Boolean) } }).select('name').lean<{ _id: unknown; name: string }[]>(),
      Job.find({ _id: { $in: jobEngagement.map((r) => r._id).filter(Boolean) } }).select('title slug companyName').lean<{ _id: unknown; title: string; slug: string; companyName: string }[]>(),
    ]);
    const nameOf = <T extends { _id: unknown }>(list: T[], pick: (d: T) => string) => {
      const map = new Map(list.map((d) => [String(d._id), pick(d)]));
      return (id: unknown) => map.get(String(id)) ?? null;
    };
    const categoryName = nameOf(categories, (d) => d.name);
    const cityName = nameOf(cities, (d) => d.name);
    const companyName = nameOf(topCompanies, (d) => d.name);
    const jobInfo = new Map(jobs.map((j) => [String(j._id), j]));

    return {
      window: { from, to, days },
      comparison: compare ? { from: prevFrom, to: prevTo, days } : null,
      totals: {
        jobs: jobsTotal,
        active: activeJobs,
        pendingReview: byStatus.get('pending_review') ?? 0,
        draft: byStatus.get('draft') ?? 0,
        expired: byStatus.get('expired') ?? 0,
        closed: byStatus.get('closed') ?? 0,
        archived: byStatus.get('archived') ?? 0,
        companies,
        verifiedCompanies,
        users,
        employers,
        pendingSubmissions,
        openReports,
      },
      current,
      previous,
      growth: { daily: growthWindow(1), weekly: growthWindow(7), monthly: growthWindow(30) },
      series,
      distributions: {
        categories: categoryRows.map((r) => ({ id: r._id ? String(r._id) : null, name: (r._id && categoryName(r._id)) || 'Uncategorised', count: r.n })),
        cities: cityRows.map((r) => ({ id: String(r._id), name: cityName(r._id) ?? 'Unknown city', count: r.n })),
        topCompanies: companyRows.map((r) => ({ id: String(r._id), name: companyName(r._id) ?? 'Unknown company', openJobs: r.n })),
      },
      engagement: {
        topJobs: jobEngagement.map((r) => {
          const j = jobInfo.get(String(r._id));
          return {
            id: String(r._id),
            title: j?.title ?? 'Removed listing',
            slug: j?.slug ?? null,
            companyName: j?.companyName ?? null,
            views: r.views,
            applyClicks: r.applyClicks,
          };
        }),
      },
      /** Null until search queries are recorded. The dashboard says so instead of inventing a list. */
      popularSearches: null,
    };
  },

  async exportSeriesCsv(query: AdminAnalyticsQuery): Promise<string> {
    const series = await dailySeries(query.from, query.to);
    return toCsv(
      ['date', 'jobs_published', 'registrations', 'views', 'apply_clicks'],
      series.map((r) => [r.date, r.jobsPublished, r.registrations, r.views, r.applyClicks]),
    );
  },
};
