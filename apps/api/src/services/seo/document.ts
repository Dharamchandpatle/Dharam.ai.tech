import { BRAND, JOB_TYPES, JOB_TYPE_LABELS, STATIC_CMS_PAGES, articleJsonLd, brandingCmsSchema, breadcrumbJsonLd, homeCmsSchema,
  jobPostingJsonLd, organizationJsonLd, siteFaqSchema, siteStaticCopySchema, staticPageCmsSchema, type StaticCmsKey } from '@jobsetu/shared';
import { env } from '../../config/env';
import { Article, Category, CmsEntry, Company, Job, Location, Skill, SystemSetting } from '../../models';
import { SeoPage } from '../../models/seo-page.model';
import { taxonomyRepository } from '../../repositories/taxonomy.repository';
import { ApiError } from '../../utils/api-error';
import { articleService } from '../article.service';
import { companyService } from '../company.service';
import { jobService } from '../job.service';
import { landingPage } from './landing';
import { resolveSlug } from './redirects';
import { seoSettings } from './settings';
import { liveJobFilter, originOf } from './shared';

type Link = { name: string; path: string };
type Page = { title: string; description?: string | null; body?: string[]; links?: Link[]; index?: boolean;
  canonical?: string | null; image?: string | null; schema?: Record<string, unknown>; heading?: string };
const mediaUrl = (value: string) => new URL(value, env.PUBLIC_API_ORIGIN || env.WEB_APP_URL).href;
const staticJobs: Record<string, { title: string; filter?: Record<string, unknown> }> = {
  '/': { title: BRAND.name }, '/jobs': { title: 'Jobs in India' }, '/jobs/latest': { title: 'Latest job openings' },
  '/jobs/freshers': { title: 'Fresher jobs in India', filter: { experienceLevel: 'fresher' } },
  '/jobs/experienced': { title: 'Experienced jobs', filter: { experienceLevel: { $in: ['mid', 'senior', 'lead'] } } },
  '/jobs/internships': { title: 'Internships in India', filter: { jobType: 'internship' } },
  '/jobs/remote': { title: 'Remote jobs', filter: { workMode: 'remote' } }, '/jobs/government': { title: 'Government jobs', filter: { sector: { $in: ['government', 'psu'] } } },
  '/jobs/closing-soon': { title: 'Jobs closing soon' }, '/jobs/highest-paying': { title: 'Highest-paying jobs' },
  '/hiring-updates': { title: 'Hiring drives and walk-ins', filter: { isRecruitmentDrive: true } },
};
async function jobList(title: string, extra: Record<string, unknown>, min: number, path: string): Promise<Page> {
  const filter = { ...liveJobFilter(new Date()), ...extra,
    ...(path.endsWith('/closing-soon') ? { lastDateToApply: { $ne: null } } : {}),
    ...(path.endsWith('/highest-paying') ? { 'salary.isDisclosed': true, 'salary.annualMax': { $gt: 0 } } : {}),
  };
  const sort: Record<string, 1 | -1> = path.endsWith('/highest-paying') ? { 'salary.annualMax': -1 as const } : path.endsWith('/closing-soon') ? { lastDateToApply: 1 as const } : {};
  const [count, rows] = await Promise.all([Job.countDocuments(filter), Job.find(filter).sort({ ...sort, postedAt: -1, _id: 1 }).limit(20).select('slug title companyName').lean()]);
  return { title, description: count + ' open listings', index: count >= min,
    links: rows.map(r => ({ name: r.title + ' at ' + r.companyName, path: '/jobs/' + r.slug })) };
}

async function collection(kind: string, slug: string, min: number, path: string) {
  if (kind === 'type') {
    const type = JOB_TYPES.find(t => t.replaceAll('_', '-') === slug);
    if (type) return jobList(JOB_TYPE_LABELS[type] + ' jobs', { jobType: type }, min, path);
  } else if (kind === 'batch' && /^(?:20\d\d|2100)$/.test(slug)) {
    return jobList('Jobs for the ' + slug + ' graduation batch', { batches: Number(slug) }, min, path);
  } else if (kind === 'state') {
    const ids = await taxonomyRepository.locationIdsByState([slug]);
    if (ids.length) return jobList('Jobs in ' + (await Location.findById(ids[0]).select('state').lean())!.state, { locations: { $in: ids } }, min, path);
  } else {
    const item = kind === 'category' ? await Category.findOne({ slug, isActive: true }) : kind === 'skill' ? await Skill.findOne({ slug, isActive: true })
      : kind === 'location' ? await Location.findOne({ slug }) : kind === 'company' ? await Company.findOne({ slug }) : null;
    if (item) return jobList(item.name + ' jobs', { [kind === 'skill' ? 'skills' : kind === 'location' ? 'locations' : kind]: item._id }, min, path);
  }
  throw ApiError.notFound('Job collection');
}

type Redirect = { redirect: string };
async function pageData(path: string, min: number, origin: string): Promise<Page | Redirect> {
  const [, section = '', slug, value, ...rest] = path.split('/');
  if (Object.hasOwn(staticJobs, path)) {
    const scope = staticJobs[path]!;
    const page = await jobList(scope.title, scope.filter ?? {}, 0, path);
    if (path === '/') {
      const home = homeCmsSchema.safeParse((await CmsEntry.findOne({ key: 'home' }).select('live').lean())?.live).data;
      page.heading = home?.hero.title || BRAND.tagline;
      page.description = home?.hero.description || BRAND.description;
      page.links?.unshift({ name: 'All jobs', path: '/jobs' }, { name: 'Companies', path: '/companies' }, { name: 'Articles', path: '/articles' });
    }
    return page;
  }
  if (section === 'jobs' && slug && value) {
    const match = /^\/jobs\/(fresher|remote|internship|category)(?:\/category\/([\w-]+))?(?:\/in\/([\w-]+))?$/.exec(path);
    const combined = /^\/jobs\/category\/([\w-]+)\/in\/([\w-]+)$/.exec(path);
    if ((match && (match[2] || match[3])) || combined) {
      const page = await landingPage({ kind: combined ? 'category' : match![1] as 'fresher' | 'internship' | 'remote',
        category: combined?.[1] ?? match?.[2], city: combined?.[2] ?? match?.[3] });
      return { title: page.title, description: page.liveJobs + ' open listings', index: page.indexable,
        links: page.jobs.map(j => ({ name: j.title + ' at ' + j.companyName, path: '/jobs/' + j.slug })) };
    }
    if (!rest.length) return collection(slug, value, min, path);
  }
  if (!slug && section === 'companies') {
    const rows = await Company.find({}).select('slug name').sort({ name: 1 }).limit(50).lean();
    return { title: 'Company directory', links: rows.map(r => ({ name: r.name, path: '/companies/' + r.slug })) };
  }
  if (!slug && section === 'articles') {
    const rows = await Article.find({ status: 'published', publishedAt: { $lte: new Date() } }).select('slug title').sort({ publishedAt: -1 }).limit(30).lean();
    return { title: 'Articles', links: rows.map(r => ({ name: r.title, path: '/articles/' + r.slug })) };
  }
  if (slug && !value && ['jobs', 'articles', 'companies', 'hiring-updates'].includes(section)) {
    const type = section === 'companies' ? 'company' : section === 'articles' ? 'article' : 'job';
    const resolution = await resolveSlug(type, slug);
    if (resolution.status === 'redirect') return { redirect: resolution.path };
    if (resolution.status === 'gone') throw new ApiError(410, ApiError.notFound().code, 'Page removed');
    if (resolution.status !== 'ok') throw ApiError.notFound('Page');
    if (type === 'article') {
      const a = await articleService.getPublic(slug, false);
      return { title: a.seo?.metaTitle || a.title, heading: a.title, description: a.seo?.metaDescription || a.excerpt, body: a.markdown ? a.markdown.split(/\n\s*\n/) : a.paragraphs,
        image: a.seo?.socialImage || a.coverImageUrl, index: !a.seo?.noindex, canonical: a.seo?.canonicalUrl, schema: articleJsonLd(a, a.seo?.canonicalUrl || origin + path, mediaUrl) };
    }
    if (type === 'company') {
      const c = await companyService.detail(slug);
      return { title: c.seo?.metaTitle || c.name, heading: c.name, description: c.seo?.metaDescription || c.description,
        body: [c.description || '', c.stats.openJobs + ' open jobs'], image: c.coverUrl || c.logoUrl, index: !!c.description || c.openJobs > 0,
        schema: organizationJsonLd(c, origin + path, mediaUrl), links: [{ name: 'Jobs at ' + c.name, path: '/jobs/company/' + c.slug }] };
    }
    const j = await jobService.getBySlug(slug, undefined, 'direct', false);
    if (section === 'hiring-updates' && !j.isRecruitmentDrive) throw ApiError.notFound('Hiring drive');
    const canonical = origin + '/jobs/' + j.slug;
    return { title: j.seo?.metaTitle || j.title + ' at ' + j.company.name, heading: j.title,
      description: j.seo?.metaDescription || j.description, image: j.seo?.socialImage, index: j.lifecycle.canApply,
      body: [j.company.name, j.locations.map(l => l.name).join(', '),
        ...(j.salary.isDisclosed && (j.salary.min != null || j.salary.max != null) ? [j.salary.currency + ' ' + [j.salary.min, j.salary.max].filter(v => v != null).join(' – ') + ' per ' + j.salary.period] : []), j.lifecycle.canApply ? '' : 'Applications closed', j.description, ...j.requirements, ...j.responsibilities],
      canonical, schema: j.lifecycle.canApply && section === 'jobs' ? jobPostingJsonLd(j, canonical, mediaUrl) : undefined,
      links: [{ name: j.company.name, path: '/companies/' + j.company.slug }, ...(j.lifecycle.canApply && j.applyUrl ? [{ name: 'Apply on the official site', path: j.applyUrl }] : j.lifecycle.canApply && j.applyEmail ? [{ name: 'Apply by email', path: 'mailto:' + j.applyEmail }] : [])] };
  }
  if (section === 'pages' && slug && !value) {
    const row = await CmsEntry.findOne({ 'live.slug': slug }).select('key').lean();
    if (row && Object.hasOwn(STATIC_CMS_PAGES, row.key)) return { redirect: '/' + row.key };
  }
  if (!slug && Object.hasOwn(STATIC_CMS_PAGES, section)) {
    const [cms, settingRows] = await Promise.all([CmsEntry.findOne({ key: section as StaticCmsKey }).select('live').lean(),
      SystemSetting.find({ key: { $in: ['site.static_copy', 'site.faq'] } }).select('key value').lean()]);
    const page = staticPageCmsSchema.safeParse(cms?.live).data;
    const settings = new Map(settingRows.map(r => [r.key, r.value]));
    const copy = siteStaticCopySchema.safeParse(settings.get('site.static_copy')).data;
    const faq = siteFaqSchema.safeParse(settings.get('site.faq')).data;
    const body = page ? [page.content] : section === 'about'
      ? [copy?.about || 'DharamAiTech helps people find jobs they can apply for. Listings are organised by experience level, graduation batch, location and application deadline.']
      : section === 'contact' ? [copy?.contact || 'Contact DharamAiTech for help with a listing or account.']
      : section === 'faq' ? (faq ?? []).map(item => item.question + ' ' + item.answer) : [];
    return { title: page?.metaTitle || page?.title || STATIC_CMS_PAGES[section as StaticCmsKey], heading: page?.title,
      description: page?.metaDescription || page?.description, body, index: !!page || ['about','contact','advertise','faq'].includes(section) };
  }
  throw ApiError.notFound('Page');
}

/** Only public service methods and live CMS values participate. A document request never increments analytics. */
export async function searchDocument(path: string) {
  const origin = originOf(env.WEB_APP_URL);
  const [settings, branding, override] = await Promise.all([seoSettings(), CmsEntry.findOne({ key: 'branding' }).select('live').lean(), SeoPage.findById(path).lean()]);
  const brand = brandingCmsSchema.safeParse(branding?.live).data;
  const page = await pageData(path, settings.landingMinJobs, origin);
  if ('redirect' in page) return page;
  const canonical = override?.canonical || page.canonical || origin + path;
  const image = override?.image || page.image || brand?.socialImage;
  const home = brand?.homeBreadcrumb || 'Home';
  const siteName = brand?.name || BRAND.name;
  const title = override?.title || (path === '/' ? brand?.metaTitle || siteName : page.title);
  const crumbs = [{ name: home, url: origin + '/' }, ...(path === '/' ? [] : [{ name: page.heading || title, url: origin + path }])];
  return { title, siteName, favicon: brand?.favicon ? mediaUrl(brand.favicon) : undefined,
    heading: page.heading || page.title, socialTitle: override?.socialTitle, socialDescription: override?.socialDescription,
    description: (override?.description || (path === '/' ? brand?.metaDescription || brand?.description || page.description || BRAND.description : page.description || brand?.metaDescription || '')).replace(/\s+/g, ' ').slice(0, 170),
    body: page.body || [], links: page.links || [], index: settings.indexingEnabled && page.index !== false && !override?.noindex, canonical, crumbs,
    image: image ? mediaUrl(image) : null,
    google: brand?.googleVerification, bing: brand?.bingVerification,
    schemas: [...(page.schema ? [page.schema] : []), ...(crumbs.length > 1 ? [breadcrumbJsonLd(crumbs)] : [])] };
}
