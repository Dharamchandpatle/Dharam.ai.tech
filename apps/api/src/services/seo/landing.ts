import type { SeoLandingQuery } from '@jobsetu/shared';
import { Category, Job, Location } from '../../models';
import { ApiError } from '../../utils/api-error';
import { liveJobFilter } from './shared';
import { seoSettings } from './settings';

const KIND_PHRASE: Record<SeoLandingQuery['kind'], string> = {
  fresher: 'Fresher',
  internship: 'Internship',
  remote: 'Remote',
  category: '',
};

/** Public address of a landing combination. Matches the web routes that render it. */
export function landingPath(kind: SeoLandingQuery['kind'], city: string | null, category: string | null): string {
  if (kind === 'category') return `/jobs/category/${category}/in/${city}`;
  if (category && city) return `/jobs/${kind}/category/${category}/in/${city}`;
  if (category) return `/jobs/${kind}/category/${category}`;
  return `/jobs/${kind}/in/${city}`;
}

/**
 * Data for one landing page. It is indexable only when it holds at least the configured number of live jobs; below that
 * it is still served (people may follow a link) but says noindex. Expired and closed jobs never count.
 */
export async function landingPage(query: SeoLandingQuery, now = new Date()) {
  const city = query.city
    ? await Location.findOne({ slug: query.city, type: 'city' }).select('_id name slug state').lean<{ _id: unknown; name: string; slug: string; state: string | null } | null>()
    : null;
  if (query.city && !city) throw ApiError.notFound('City');
  const category = query.category ? await Category.findOne({ slug: query.category, isActive: true }).select('name slug').lean<{ _id: unknown; name: string; slug: string } | null>() : null;
  if (query.category && !category) throw ApiError.notFound('Category');

  const filter: Record<string, unknown> = { ...liveJobFilter(now) };
  if (query.kind === 'fresher') filter.experienceLevel = 'fresher';
  if (query.kind === 'internship') filter.jobType = 'internship';
  if (query.kind === 'remote') filter.workMode = 'remote';
  if (category) filter.category = category._id;
  if (city) filter.locations = city._id;

  const [total, rows, settings] = await Promise.all([
    Job.countDocuments(filter),
    Job.find(filter)
      .sort({ postedAt: -1, _id: -1 })
      .limit(20)
      .select('slug title companyName locations jobType workMode experienceLevel postedAt lastDateToApply')
      .populate('locations', 'name')
      .lean<
        {
          slug: string;
          title: string;
          companyName: string;
          locations: { name: string }[];
          jobType: string;
          workMode: string;
          experienceLevel: string;
          postedAt: Date | null;
          lastDateToApply: Date | null;
        }[]
      >(),
    seoSettings(),
  ]);

  const subject = [KIND_PHRASE[query.kind], category?.name].filter(Boolean).join(' ');
  const title = `${subject} jobs${city ? ` in ${city.name}` : ''}`;
  const citySlug = city?.slug ?? null;
  const categorySlug = category?.slug ?? null;

  return {
    kind: query.kind,
    title,
    city: city ? { slug: city.slug, name: city.name, state: city.state } : null,
    category: category ? { slug: category.slug, name: category.name } : null,
    liveJobs: total,
    minJobsToIndex: settings.landingMinJobs,
    indexable: settings.indexingEnabled && total >= settings.landingMinJobs,
    canonicalPath: landingPath(query.kind, citySlug, categorySlug),
    jobs: rows.map((j) => ({
      slug: j.slug,
      title: j.title,
      companyName: j.companyName,
      locations: j.locations.map((l) => l.name),
      jobType: j.jobType,
      workMode: j.workMode,
      experienceLevel: j.experienceLevel,
      postedAt: j.postedAt ? new Date(j.postedAt).toISOString() : null,
      lastDateToApply: j.lastDateToApply ? new Date(j.lastDateToApply).toISOString() : null,
    })),
  };
}
