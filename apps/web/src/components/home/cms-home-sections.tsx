import { useQuery } from '@tanstack/react-query';
import { footerCmsSchema, HOME_JOB_COMPONENTS, type CompanyDTO, type HomeCmsSection, type JobListItemDTO, type JobListQueryInput } from '@jobsetu/shared';
import { Link } from 'react-router';
import { CmsLink } from '@/components/common/cms-content';
import { EmptyState, ErrorState } from '@/components/common/states';
import { CompanyCard } from '@/components/companies/company-card';
import { JobCard, JobCardSkeleton } from '@/components/jobs/job-card';
import { JobRow } from '@/components/jobs/job-row';
import { Newsletter } from '@/components/layout/site-footer';
import { Button } from '@/components/ui/button';
import { useArticles } from '@/hooks/use-content';
import { useCategories, useCompanies, useJobs, useLocations, useSkills } from '@/hooks/use-jobs';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { apiRequest } from '@/services/api-client';
import { CmsBannerSlot } from '@/components/layout/cms-banner';

const jobs: Partial<Record<HomeCmsSection['type'], JobListQueryInput>> = {
  latest: { sort: 'recent' }, featured: { featured: true }, closing_soon: { deadlineWithin: '7d', sort: 'deadline' },
  most_viewed: { sort: 'views' }, highest_paying: { sort: 'salary_desc' }, hiring_drives: { drive: true },
  freshers: { experienceLevel: ['fresher'] }, internships: { jobType: ['internship'] }, experienced: { experienceLevel: ['entry', 'mid', 'senior', 'lead'] },
  remote: { workMode: ['remote'] }, government: { sector: ['government', 'psu'] },
};
export const HOME_HEADINGS: Record<HomeCmsSection['type'], string> = {
  latest: 'Latest job openings', featured: 'Featured opportunities', closing_soon: 'Closing soon', most_viewed: 'Most viewed jobs',
  highest_paying: 'Highest paying jobs', hiring_drives: 'Hiring drives and walk-ins', freshers: 'Fresher jobs', internships: 'Internship jobs',
  experienced: 'Experienced jobs', remote: 'Remote jobs', government: 'Government jobs', categories: 'Popular categories',
  cities: 'Popular locations', companies: 'Top companies', employer: 'Hiring with JobSetu', skills: 'Popular skills',
  hiring_updates: 'Hiring updates', articles: 'Articles', newsletter: 'Newsletter', whatsapp: 'WhatsApp community', telegram: 'Telegram community',
  promotion: 'Promotions',
};
type Preview = 'desktop' | 'tablet' | 'mobile';

function JobResults({ items, section }: { items: JobListItemDTO[]; section: HomeCmsSection }) {
  if (!items.length) return <EmptyState title="No open jobs in this section" />;
  return section.layout === 'list' ? <div className="space-y-2">{items.map((job) => <JobRow key={job.id} job={job} />)}</div> :
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-3">{items.map((job) => <JobCard key={job.id} job={job} />)}</div>;
}

function AutomaticJobs({ section }: { section: HomeCmsSection }) {
  const data = useJobs({ ...jobs[section.type], limit: section.limit });
  if (data.isError) return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  return data.isPending ? <JobCardSkeleton /> : <JobResults section={section} items={data.data.items} />;
}

function Companies({ data, section }: { data: CompanyDTO[]; section: HomeCmsSection }) {
  if (!data.length) return <EmptyState title="No companies in this section" />;
  return <div className={section.layout === 'list' ? 'space-y-3' : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-3'}>
    {data.map((company) => <CompanyCard key={company.id} company={company} />)}
  </div>;
}

function AutomaticCompanies({ section }: { section: HomeCmsSection }) {
  const data = useCompanies({ limit: section.limit, sort: 'featured', hasOpenJobs: true });
  if (data.isError) return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  return data.isPending ? <p role="status">Loading companies…</p> : <Companies section={section} data={data.data.items} />;
}

function Selection({ section }: { section: HomeCmsSection }) {
  const company = section.type === 'companies';
  const slugs = section.items.slice(0, section.limit);
  const selected = useQuery({
    queryKey: ['cms', 'selection', section.type, slugs],
    queryFn: async () => (await apiRequest<{ jobs: JobListItemDTO[]; companies: CompanyDTO[] }>('/api/v1/cms/selection', {
      query: company ? { companies: slugs.join(',') } : { jobs: slugs.join(',') },
    })).data,
  });
  if (selected.isError) return <ErrorState error={selected.error} onRetry={() => void selected.refetch()} />;
  return selected.isPending ? <p role="status">Loading selections…</p> : company ? <Companies data={selected.data.companies} section={section} /> :
    <JobResults items={selected.data.jobs} section={section} />;
}

function Catalog({ section }: { section: HomeCmsSection }) {
  const categories = useCategories();
  const locations = useLocations();
  const skills = useSkills();
  const data = section.type === 'categories' ? categories : section.type === 'cities' ? locations : skills;
  const facet = section.type === 'categories' ? 'category' : section.type === 'cities' ? 'location' : 'skill';
  if (data.isError) return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  if (data.isPending) return <p role="status">Loading…</p>;
  return <ul className={section.layout === 'list' ? 'space-y-2' : 'flex flex-wrap gap-2'}>
    {data.data.slice(0, section.limit).map((row) => <li key={row.slug}><Button asChild variant="outline" size="sm"><Link to={`/jobs?${facet}=${encodeURIComponent(row.slug)}`}>{row.name}</Link></Button></li>)}
  </ul>;
}

function Editorial({ section }: { section: HomeCmsSection }) {
  const data = useArticles({ page: 1, limit: section.limit, category: section.type === 'hiring_updates' ? 'hiring_news' : undefined });
  if (data.isError) return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  if (data.isPending) return <p role="status">Loading articles…</p>;
  return <ul className={section.layout === 'list' ? 'space-y-2' : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-3'}>
    {data.data.items.map((row) => <li className="rounded-lg border bg-card p-4" key={row.id}>
      <Link to={`/articles/${row.slug}`} className="font-semibold hover:underline">{row.title}</Link>{row.excerpt && <p className="mt-1 text-sm text-muted-foreground">{row.excerpt}</p>}
    </li>)}
  </ul>;
}

function Community({ type }: { type: 'whatsapp' | 'telegram' }) {
  const settings = useSiteSettings().data;
  const footer = footerCmsSchema.safeParse(settings?.['cms.footer']).data;
  const href = footer ? footer[type] : settings?.[`community.${type}_url`];
  return typeof href === 'string' && /^https:\/\//i.test(href) ? <Button asChild variant="outline"><CmsLink href={href}>Join on {type === 'whatsapp' ? 'WhatsApp' : 'Telegram'}</CmsLink></Button> : null;
}

function SectionBody({ section }: { section: HomeCmsSection }) {
  if (section.source === 'manual') return <Selection section={section} />;
  if (HOME_JOB_COMPONENTS.includes(section.type)) return <AutomaticJobs section={section} />;
  if (section.type === 'companies') return <AutomaticCompanies section={section} />;
  if (section.type === 'articles' || section.type === 'hiring_updates') return <Editorial section={section} />;
  if (section.type === 'newsletter') return <Newsletter id="home-newsletter" />;
  if (section.type === 'whatsapp' || section.type === 'telegram') return <Community type={section.type} />;
  if (section.type === 'employer') return <Button variant="outline" asChild><Link to="/employer/register">Register as an employer</Link></Button>;
  if (section.type === 'promotion') return <CmsBannerSlot placement="home_sections" />;
  return <Catalog section={section} />;
}

export function CmsHomeSections({ sections, preview }: { sections: HomeCmsSection[]; preview?: Preview }) {
  return <div className="mx-auto grid max-w-[1280px] gap-12 px-4 py-12 sm:px-6">
    {sections.filter((section) => section.enabled && (!preview || section.device === 'all' || (preview === 'desktop' ? section.device === 'desktop' : section.device === 'mobile'))).map((section) =>
      <section key={section.type} className={preview || section.device === 'all' ? 'min-w-0 space-y-4' : `min-w-0 space-y-4 ${section.device === 'mobile' ? 'lg:hidden' : 'hidden lg:block'}`}>
        <h2 className="break-words text-xl font-semibold sm:text-2xl">{section.heading || HOME_HEADINGS[section.type]}</h2>
        {section.description && <p className="break-words text-sm text-muted-foreground">{section.description}</p>}
        <SectionBody section={section} />
        {section.cta && <Button variant="outline" asChild><CmsLink href={section.cta.url}>{section.cta.label}</CmsLink></Button>}
      </section>)}
  </div>;
}
