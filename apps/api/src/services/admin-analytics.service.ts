import { JOB_STATUSES, type AdminAnalyticsQuery, type WebsiteAnalytics, type WebsiteArea } from '@jobsetu/shared';
import { Article, Category, Company, DiscoveryEvent, Employer, Job, JobEvent, JobSubmission, Location, Report, SavedJob, Skill, User, WebsiteDay } from '../models';
import { publicJobFilter, startOfTodayIST } from '../repositories/job.repository';
import { toCsv } from '../utils/csv';
import { newsletterSubscriberFilter } from './notifications/newsletter.service';

/**
 * Analytics are calendar days in India Standard Time (the platform's audience and listing deadlines are India-based).
 * Every figure comes from stored records. Nothing here is estimated, and popular searches are not shown because the
 * platform does not record search queries yet.
 */
const TZ = 'Asia/Kolkata';
const OFFSET = '+05:30';
const istDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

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
  async recordPageOpen(area: WebsiteArea) {
    const day = startOfTodayIST();
    const filter = { _id: `${istDay.format(day)}:${area}` };
    const increment = { $inc: { pageOpens: 1 } };
    try {
      await WebsiteDay.updateOne(filter, { ...increment, $setOnInsert: { area, day } }, { upsert: true });
    } catch (error) {
      // Concurrent first visits to the same area can race to insert the daily counter.
      if ((error as { code?: number }).code !== 11000) throw error;
      await WebsiteDay.updateOne(filter, increment);
    }
  },

  async website({ from, to }: AdminAnalyticsQuery): Promise<WebsiteAnalytics> {
    const rows = await WebsiteDay.find({ day: { $gte: dayStart(from), $lt: dayStart(addDays(to, 1)) } }).lean();
    const days = new Map(dayList(from, to).map((date) => [date, 0]));
    const areas = new Map<WebsiteArea, number>();
    let total = 0;
    for (const row of rows) {
      const date = istDay.format(row.day);
      const area = row.area as WebsiteArea;
      days.set(date, (days.get(date) ?? 0) + row.pageOpens);
      areas.set(area, (areas.get(area) ?? 0) + row.pageOpens);
      total += row.pageOpens;
    }
    return { total, days: [...days].map(([date, pageOpens]) => ({ date, pageOpens })),
      areas: [...areas].map(([area, pageOpens]) => ({ area, pageOpens })).sort((a, b) => b.pageOpens - a.pageOpens || a.area.localeCompare(b.area)) };
  },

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
    const start = startOfTodayIST();
    const nextWeek = new Date(start.getTime() + 7 * 86_400_000);
    const activeFilter = publicJobFilter(start);
    const deadlines = { status: 'published' as const, lastDateToApply: { $gte: start, $lt: nextWeek } };
    const [statusRows, activeJobs, companies, verifiedCompanies, users, employers, pendingSubmissions, openReports,
      activeUsers, pendingEmployers, articles, savedJobs, reports, pendingVerifications, closingSoon, upcomingDeadlines, newsletterSubscribers] = await Promise.all([
      Job.aggregate<{ _id: string; n: number; clicks: number; featured: number; scheduled: number }>([
        { $group: {
          _id: '$status', n: { $sum: 1 }, clicks: { $sum: '$stats.applyClicks' },
          featured: { $sum: { $cond: [{ $eq: ['$isFeatured', true] }, 1, 0] } },
          scheduled: { $sum: { $cond: [{ $eq: [{ $type: '$publishAt' }, 'date'] }, 1, 0] } },
        } },
      ]),
      Job.countDocuments(activeFilter),
      Company.countDocuments({}),
      Company.countDocuments({ isVerified: true }),
      User.countDocuments({}),
      Employer.countDocuments({}),
      JobSubmission.countDocuments({ status: { $in: ['submitted', 'under_review', 'pending'] } }),
      Report.countDocuments({ status: { $in: ['open', 'investigating'] } }),
      User.countDocuments({ status: 'active' }),
      Employer.countDocuments({ status: 'pending' }),
      Article.countDocuments({}),
      SavedJob.countDocuments({}),
      Report.countDocuments({}),
      Company.countDocuments({ 'verification.status': 'requested' }),
      Job.countDocuments(deadlines),
      Job.find(deadlines).sort({ lastDateToApply: 1, _id: 1 }).limit(6).select('title companyName lastDateToApply').lean(),
      User.countDocuments(newsletterSubscriberFilter),
    ]);
    const byStatus = new Map(statusRows.map((r) => [r._id, r]));
    const countStatus = (status: string) => byStatus.get(status)?.n ?? 0;
    const jobsTotal = JOB_STATUSES.reduce((sum, s) => sum + countStatus(s), 0);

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

    const rankFields = (field: '$jobType' | '$workMode') => Job.aggregate<{ _id: string; n: number }>([
      { $match: { ...activeFilter, [field.slice(1)]: { $type: 'string' } } },
      { $group: { _id: field, n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } },
    ]);
    const rankEngagement = (metric: 'views' | 'applyClicks') => JobEvent.aggregate<{ _id: unknown; views: number; applyClicks: number }>([
      { $match: { at: { $gte: windowStart, $lt: windowEnd }, type: { $in: ['view', 'apply_click'] } } },
      { $group: {
        _id: '$job', views: { $sum: { $cond: [{ $eq: ['$type', 'view'] }, 1, 0] } },
        applyClicks: { $sum: { $cond: [{ $eq: ['$type', 'apply_click'] }, 1, 0] } },
      } },
      { $match: { [metric]: { $gt: 0 } } }, { $sort: { [metric]: -1, _id: 1 } }, { $limit: 10 },
    ]);
    const rankDiscovery = (kind: 'skill_search' | 'article_open') => DiscoveryEvent.aggregate<{ _id: unknown; count: number }>([
      { $match: { kind, at: { $gte: windowStart, $lt: windowEnd } } }, { $group: { _id: '$target', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } }, { $limit: 10 },
    ]);
    const [categoryRows, cityRows, companyRows, jobEngagement, mostClicked, jobTypes, workModes, skillSearches, articleOpens] = await Promise.all([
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
      rankEngagement('views'), rankEngagement('applyClicks'), rankFields('$jobType'), rankFields('$workMode'),
      rankDiscovery('skill_search'), rankDiscovery('article_open'),
    ]);

    const [categories, cities, topCompanies, jobs, skills, content] = await Promise.all([
      Category.find({ _id: { $in: categoryRows.map((r) => r._id).filter(Boolean) } }).select('name').lean<{ _id: unknown; name: string }[]>(),
      Location.find({ _id: { $in: cityRows.map((r) => r._id).filter(Boolean) } }).select('name').lean<{ _id: unknown; name: string }[]>(),
      Company.find({ _id: { $in: companyRows.map((r) => r._id).filter(Boolean) } }).select('name').lean<{ _id: unknown; name: string }[]>(),
      Job.find({ _id: { $in: [...jobEngagement, ...mostClicked].map((r) => r._id).filter(Boolean) } }).select('title slug companyName status').lean(),
      Skill.find({ _id: { $in: skillSearches.map((row) => row._id) } }).select('name').lean(),
      Article.find({ _id: { $in: articleOpens.map((row) => row._id) } }).select('title status slug publishedAt').lean(),
    ]);
    const nameOf = <T extends { _id: unknown }>(list: T[], pick: (d: T) => string) => {
      const map = new Map(list.map((d) => [String(d._id), pick(d)]));
      return (id: unknown) => map.get(String(id)) ?? null;
    };
    const categoryName = nameOf(categories, (d) => d.name);
    const cityName = nameOf(cities, (d) => d.name);
    const companyName = nameOf(topCompanies, (d) => d.name);
    const jobInfo = new Map(jobs.map((j) => [String(j._id), j]));
    const skillName = nameOf(skills, (skill) => skill.name);
    const contentById = new Map(content.map((article) => [String(article._id), article]));
    const describeEngagement = (r: (typeof jobEngagement)[number]) => {
      const job = jobInfo.get(String(r._id));
      return {
        id: String(r._id), title: job?.title ?? 'Removed listing',
        slug: job && ['published', 'expired', 'closed'].includes(job.status) ? job.slug : null,
        companyName: job?.companyName ?? null, views: r.views, applyClicks: r.applyClicks,
      };
    };

    return {
      window: { from, to, days },
      comparison: compare ? { from: prevFrom, to: prevTo, days } : null,
      totals: {
        jobs: jobsTotal,
        active: activeJobs,
        published: countStatus('published'),
        pendingReview: countStatus('pending_review'),
        draft: countStatus('draft'),
        expired: countStatus('expired'),
        closed: countStatus('closed'),
        archived: countStatus('archived'),
        scheduled: (byStatus.get('draft')?.scheduled ?? 0) + (byStatus.get('approved')?.scheduled ?? 0),
        featured: statusRows.reduce((sum, r) => sum + r.featured, 0),
        applyClicks: statusRows.reduce((sum, r) => sum + r.clicks, 0),
        companies,
        verifiedCompanies,
        users,
        employers,
        pendingSubmissions,
        openReports,
        activeUsers, pendingEmployers, articles, savedJobs, reports, pendingVerifications, closingSoon, newsletterSubscribers,
      },
      upcomingDeadlines: upcomingDeadlines.map((job) => ({ id: String(job._id), title: job.title, companyName: job.companyName, deadline: job.lastDateToApply })),
      current,
      previous,
      growth: { daily: growthWindow(1), weekly: growthWindow(7), monthly: growthWindow(30) },
      series,
      distributions: {
        categories: categoryRows.map((r) => ({ id: r._id ? String(r._id) : null, name: (r._id && categoryName(r._id)) || 'Uncategorised', count: r.n })),
        cities: cityRows.map((r) => ({ id: String(r._id), name: cityName(r._id) ?? 'Unknown city', count: r.n })),
        topCompanies: companyRows.map((r) => ({ id: String(r._id), name: companyName(r._id) ?? 'Unknown company', openJobs: r.n })),
        jobTypes: jobTypes.map((r) => ({ id: r._id, name: r._id.replaceAll('_', ' '), count: r.n })),
        workModes: workModes.map((r) => ({ id: r._id, name: r._id.replaceAll('_', ' '), count: r.n })),
      },
      engagement: {
        topJobs: jobEngagement.map(describeEngagement),
        mostClicked: mostClicked.map(describeEngagement),
      },
      popularSearches: skillSearches.length ? skillSearches.map((row) => ({ id: String(row._id), label: skillName(row._id) ?? 'Removed skill', count: row.count })) : null,
      articlePerformance: articleOpens.map((row) => {
        const article = contentById.get(String(row._id));
        return { id: String(row._id), label: article?.title ?? 'Removed article', count: row.count,
          slug: article?.status === 'published' && article.publishedAt && article.publishedAt <= new Date() ? article.slug : null };
      }),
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
