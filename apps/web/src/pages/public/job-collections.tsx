import { JOB_TYPES, JOB_TYPE_LABELS } from '@jobsetu/shared';
import { useParams } from 'react-router';
import type { ReactNode } from 'react';
import { ErrorState, NotFoundState } from '@/components/common/states';
import { ListingSkeleton } from '@/components/common/skeletons';
import { ExploreLinks } from '@/components/layout/explore-links';
import { PageContainer } from '@/components/layout/page-header';
import { ApiRequestError } from '@/services/api-client';
import { useCategories, useCompany, useLocations, useSkills } from '@/hooks/use-jobs';
import { paths, ROUTES } from '@/lib/routes';
import { slugify } from '@/lib/slug';
import JobsPage from '@/pages/jobs-page';

/** Shared guard: loading, failed request, unknown slug. Only a known item reaches the listing. */
function Catalog<T, U>({
  query,
  pick,
  notFound,
  children,
}: {
  query: { data: T[] | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  pick: (items: T[]) => U | undefined;
  notFound: { title: string; description: string };
  children: (item: U) => ReactNode;
}) {
  if (query.isPending) {
    return (
      <PageContainer className="py-10">
        <ListingSkeleton rows={4} />
      </PageContainer>
    );
  }
  if (query.isError) {
    return (
      <PageContainer className="py-10">
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </PageContainer>
    );
  }
  const item = pick(query.data ?? []);
  if (!item) {
    return (
      <NotFoundState
        title={notFound.title}
        description={notFound.description}
        links={[
          { label: 'All jobs', to: ROUTES.jobs },
          { label: 'Browse companies', to: ROUTES.companies },
        ]}
      />
    );
  }
  return <>{children(item)}</>;
}

function withExplore(page: ReactNode) {
  return (
    <>
      {page}
      <PageContainer className="pb-16">
        <ExploreLinks />
      </PageContainer>
    </>
  );
}

// ---------- Fixed route scopes ----------

export function FresherJobsPage() {
  return withExplore(
    <JobsPage
      preset={{ experienceLevel: ['fresher'] }}
      title="Fresher jobs in India"
      description="Entry-level openings for candidates with no work experience, from employers across India."
      breadcrumbs={[{ label: 'Fresher jobs' }]}
    />,
  );
}

export function InternshipsPage() {
  return withExplore(
    <JobsPage
      preset={{ jobType: ['internship'] }}
      title="Internships in India"
      description="Internship openings. Stipend and duration appear on each listing when the employer discloses them."
      breadcrumbs={[{ label: 'Internships' }]}
    />,
  );
}

export function ExperiencedJobsPage() {
  return withExplore(
    <JobsPage
      preset={{ experienceLevel: ['mid', 'senior', 'lead'] }}
      title="Experienced jobs in India"
      description="Mid-level, senior and lead roles. Each listing states the experience it asks for."
      breadcrumbs={[{ label: 'Experienced jobs' }]}
    />,
  );
}

export function RemoteJobsPage() {
  return withExplore(
    <JobsPage
      preset={{ workMode: ['remote'] }}
      title="Remote jobs in India"
      description="Roles marked remote. Check the listing for time-zone and location requirements."
      breadcrumbs={[{ label: 'Remote jobs' }]}
    />,
  );
}

export function GovernmentJobsPage() {
  return withExplore(
    <JobsPage
      preset={{ sector: ['government', 'psu'] }}
      title="Government and PSU jobs"
      description="Central, state and public sector recruitment. Where available, each listing links to the official notification."
      breadcrumbs={[{ label: 'Government jobs' }]}
    />,
  );
}

export function LatestJobsPage() {
  return withExplore(
    <JobsPage
      defaultSort="recent"
      title="Latest job openings"
      description="Newest listings first."
      breadcrumbs={[{ label: 'Latest jobs' }]}
    />,
  );
}

export function ClosingSoonJobsPage() {
  return withExplore(
    <JobsPage
      defaultSort="deadline"
      title="Jobs closing soon"
      description="Listings with the nearest last date to apply come first. Check each deadline before you apply."
      breadcrumbs={[{ label: 'Closing soon' }]}
    />,
  );
}

export function HighestPayingJobsPage() {
  return withExplore(
    <JobsPage
      defaultSort="salary_desc"
      title="Highest-paying jobs"
      description="Sorted by the highest disclosed annual pay. Listings that don’t disclose pay are shown last."
      breadcrumbs={[{ label: 'Highest paying' }]}
    />,
  );
}

// ---------- Catalog-backed scopes ----------

export function LocationJobsPage() {
  const { slug = '' } = useParams();
  const locations = useLocations();
  return withExplore(
    <Catalog
      query={locations}
      pick={(list) => list.find((l) => l.slug === slug)}
      notFound={{ title: 'We don’t list jobs in that city', description: 'Pick a city from the list or search for a place name.' }}
    >
      {(loc) => (
        <JobsPage
          preset={{ location: [loc.slug] }}
          title={`Jobs in ${loc.name}`}
          description={`Open roles in ${loc.name}${loc.state ? `, ${loc.state}` : ''}, with the latest listings first.`}
          breadcrumbs={[{ label: 'All jobs', to: ROUTES.jobs }, { label: loc.name }]}
        />
      )}
    </Catalog>,
  );
}

export function StateJobsPage() {
  const { slug = '' } = useParams();
  const locations = useLocations();
  return withExplore(
    <Catalog
      query={locations}
      pick={(list) => {
        const cities = list.filter((l) => l.state && slugify(l.state) === slug);
        const state = cities[0]?.state;
        return state ? { name: state, slugs: cities.map((c) => c.slug) } : undefined;
      }}
      notFound={{ title: 'We don’t list jobs in that state', description: 'Choose a state from the Government Jobs menu, or browse all jobs.' }}
    >
      {(s) => (
        <JobsPage
          preset={{ location: s.slugs }}
          title={`Jobs in ${s.name}`}
          description={`Openings across the cities of ${s.name} where DharamAiTech has listings.`}
          breadcrumbs={[{ label: 'All jobs', to: ROUTES.jobs }, { label: s.name }]}
        />
      )}
    </Catalog>,
  );
}

export function CategoryJobsPage() {
  const { slug = '' } = useParams();
  const categories = useCategories();
  return withExplore(
    <Catalog
      query={categories}
      pick={(list) => list.find((c) => c.slug === slug)}
      notFound={{ title: 'We don’t have that category', description: 'Browse all jobs and filter by category from the sidebar.' }}
    >
      {(cat) => (
        <JobsPage
          preset={{ category: [cat.slug] }}
          title={`${cat.name} jobs`}
          description={cat.description ?? `Open roles in ${cat.name}, across cities and experience levels.`}
          breadcrumbs={[{ label: 'All jobs', to: ROUTES.jobs }, { label: cat.name }]}
        />
      )}
    </Catalog>,
  );
}

export function SkillJobsPage() {
  const { slug = '' } = useParams();
  const skills = useSkills();
  return withExplore(
    <Catalog
      query={skills}
      pick={(list) => list.find((s) => s.slug === slug)}
      notFound={{ title: 'We don’t track that skill yet', description: 'Try a broader keyword in search.' }}
    >
      {(skill) => (
        <JobsPage
          preset={{ skill: [skill.slug] }}
          title={`${skill.name} jobs`}
          description={`Openings that list ${skill.name} among their required or preferred skills.`}
          breadcrumbs={[{ label: 'All jobs', to: ROUTES.jobs }, { label: skill.name }]}
        />
      )}
    </Catalog>,
  );
}

export function CompanyJobsPage() {
  const { slug = '' } = useParams();
  const company = useCompany(slug);
  if (company.isPending) {
    return (
      <PageContainer className="py-10">
        <ListingSkeleton rows={4} />
      </PageContainer>
    );
  }
  if (company.isError) {
    if (company.error instanceof ApiRequestError && company.error.isNotFound) {
      return <NotFoundState title="We don’t know that company" links={[{ label: 'Browse companies', to: ROUTES.companies }]} />;
    }
    return (
      <PageContainer className="py-10">
        <ErrorState error={company.error} onRetry={() => company.refetch()} />
      </PageContainer>
    );
  }
  const c = company.data;
  return withExplore(
    <JobsPage
      preset={{ company: [slug] }}
      title={`${c.name} jobs`}
      description={`Open positions at ${c.name}${c.industry ? `, a ${c.industry.toLowerCase()} company` : ''}.`}
      breadcrumbs={[
        { label: 'Companies', to: ROUTES.companies },
        { label: c.name, to: paths.company(slug) },
        { label: 'Jobs' },
      ]}
    />,
  );
}

export function JobTypePage() {
  const { slug } = useParams();
  const type = JOB_TYPES.find(type => type.replaceAll('_', '-') === slug);
  return type ? withExplore(<JobsPage title={JOB_TYPE_LABELS[type] + ' jobs'} preset={{ jobType: [type] }} breadcrumbs={[{ label: JOB_TYPE_LABELS[type] }]} />)
    : <NotFoundState title="Unknown job type" description="Browse the jobs directory." />;
}

export function BatchJobsPage() {
  const { year = '' } = useParams();
  const parsed = Number(year);
  const valid = Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100;
  if (!valid) {
    return <NotFoundState title="Choose a valid batch year" description="Batch years run from 2000 to 2100, for example 2026." links={[{ label: 'All jobs', to: ROUTES.jobs }]} />;
  }
  return withExplore(
    <JobsPage
      preset={{ batch: [parsed] }}
      title={`Jobs for batch ${parsed}`}
      description={`Openings open to graduates of ${parsed}, and listings that name that batch.`}
      breadcrumbs={[{ label: 'All jobs', to: ROUTES.jobs }, { label: `Batch ${parsed}` }]}
    />,
  );
}
