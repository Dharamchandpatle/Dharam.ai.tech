import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { NotFoundState, ErrorState } from '@/components/common/states';
import { DetailSkeleton } from '@/components/common/skeletons';
import { Breadcrumbs } from '@/components/layout/breadcrumbs';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useSeo } from '@/hooks/use-seo';
import { breadcrumbJsonLd } from '@/lib/structured-data';
import { formatDate } from '@/lib/format';
import { paths, ROUTES } from '@/lib/routes';
import { apiRequest, ApiRequestError } from '@/services/api-client';

interface LandingJob {
  slug: string;
  title: string;
  companyName: string;
  locations: string[];
  jobType: string;
  workMode: string;
  experienceLevel: string;
  postedAt: string | null;
  lastDateToApply: string | null;
}

interface LandingPage {
  kind: 'fresher' | 'internship' | 'remote' | 'category';
  title: string;
  city: { slug: string; name: string; state: string | null } | null;
  category: { slug: string; name: string } | null;
  liveJobs: number;
  minJobsToIndex: number;
  indexable: boolean;
  canonicalPath: string;
  jobs: LandingJob[];
}

const KIND_LABEL: Record<LandingPage['kind'], string> = { fresher: 'Fresher jobs', internship: 'Internships', remote: 'Remote jobs', category: 'Jobs' };
const KINDS = new Set(['fresher', 'internship', 'remote']);

/**
 * One component for four landing address patterns. The router gives it the kind, city and category from the address;
 * the API counts live jobs, and the page is indexable only when it holds enough of them.
 */
export function JobLandingPage() {
  const params = useParams();
  const kind = (params.kind ?? 'category') as LandingPage['kind'];
  const city = params.city ?? null;
  const category = params.category ?? null;
  const validKind = kind === 'category' || KINDS.has(kind);

  const query = useQuery({
    queryKey: ['seo', 'landing', kind, city, category],
    enabled: validKind && Boolean(city || category),
    queryFn: async ({ signal }) => {
      const q: Record<string, string> = { kind };
      if (city) q.city = city;
      if (category) q.category = category;
      const { data } = await apiRequest<LandingPage>('/api/v1/seo/landing', { query: q, signal });
      return data;
    },
  });

  const page = query.data;
  useDocumentTitle(page?.title, page ? `${page.liveJobs} live ${page.liveJobs === 1 ? 'opening' : 'openings'}. Every apply link goes to the employer’s own application page.` : undefined);
  const origin = window.location.origin;
  useSeo({
    canonicalPath: page?.canonicalPath,
    robots: page?.indexable ? 'index' : 'noindex',
    title: page?.title,
    description: page ? `${page.liveJobs} live ${page.liveJobs === 1 ? 'opening' : 'openings'} listed on DharamAiTech.` : undefined,
    jsonLd: page
      ? [
          breadcrumbJsonLd([
            { name: 'Home', url: `${origin}/` },
            { name: 'All jobs', url: `${origin}${ROUTES.jobs}` },
            { name: page.title, url: `${origin}${page.canonicalPath}` },
          ]),
        ]
      : undefined,
  });

  if (!validKind) return <NotFoundState title="We can’t find that page" description="Try the job search instead." links={[{ label: 'All jobs', to: ROUTES.jobs }]} />;
  if (query.isPending) return <PageContainer className="py-10"><DetailSkeleton /></PageContainer>;
  if (query.isError) {
    if (query.error instanceof ApiRequestError && query.error.isNotFound) {
      return <NotFoundState title="We can’t find that place or category" description="It may have been renamed. Try the full job search." links={[{ label: 'All jobs', to: ROUTES.jobs }]} />;
    }
    return <PageContainer className="py-10"><ErrorState error={query.error} onRetry={() => query.refetch()} /></PageContainer>;
  }

  if (!page) return <PageContainer className="py-10"><DetailSkeleton /></PageContainer>;

  const crumbs = [
    { label: 'Jobs', to: ROUTES.jobs },
    ...(kind !== 'category' ? [{ label: KIND_LABEL[kind], to: `/jobs/${kind === 'fresher' ? 'freshers' : kind === 'internship' ? 'internships' : 'remote'}` }] : []),
    ...(page.city ? [{ label: page.city.name }] : []),
  ];

  return (
    <PageContainer className="py-10">
      <Breadcrumbs items={crumbs} />
      <PageHeader title={page.title} description={`${page.liveJobs} live ${page.liveJobs === 1 ? 'opening' : 'openings'}. Deadlines are shown as the employer stated them.`} />
      {page.jobs.length === 0 ? (
        <Card className="mt-8">
          <CardContent className="py-10 text-center text-muted-foreground">No live openings match this search right now. Try the <Link className="underline" to={ROUTES.jobs}>full job search</Link>.</CardContent>
        </Card>
      ) : (
        <ul className="mt-8 divide-y rounded-xl border">
          {page.jobs.map((j) => (
            <li key={j.slug} className="flex flex-col gap-1 p-4">
              <Link to={paths.job(j.slug)} className="font-medium underline-offset-2 hover:underline">
                {j.title}
              </Link>
              <span className="text-sm text-muted-foreground">
                {j.companyName}
                {j.locations.length ? ` · ${j.locations.join(', ')}` : ''}
              </span>
              <span className="text-xs text-muted-foreground">
                {j.lastDateToApply ? `Apply by ${formatDate(j.lastDateToApply)}` : 'No deadline stated by the employer'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!page.indexable ? <p className="mt-6 text-xs text-muted-foreground">This page is kept out of search results until it lists at least {page.minJobsToIndex} live openings.</p> : null}
    </PageContainer>
  );
}
