import { useNavigate, Link } from 'react-router';
import { siteHeroSchema, type HomeCms } from '@jobsetu/shared';
import { HeroSearch } from '@/components/home/hero-search';
import { QuickChips } from '@/components/home/quick-chips';
import { Skeleton } from '@/components/ui/skeleton';
import { usePlatformStats } from '@/hooks/use-jobs';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { formatCount } from '@/lib/format';
import { POPULAR_SEARCHES } from '@/lib/site';
import { CmsLink } from '@/components/common/cms-content';
import { Button } from '@/components/ui/button';
import { mediaUrl } from '@/lib/media';

const DOT_GRID = {
  backgroundImage: 'radial-gradient(circle at 1px 1px, oklch(0.47 0.18 266 / 0.14) 1px, transparent 0)',
  backgroundSize: '24px 24px',
} as const;

function StatsBar() {
  const { data, isError } = usePlatformStats();
  const items = [
    { label: 'Open jobs', value: data?.openJobs },
    { label: 'Added this week', value: data?.newThisWeek },
    { label: 'Internships', value: data?.internships },
    { label: 'Government & PSU', value: data?.governmentJobs },
  ];
  if (isError) return null;
  return (
    <dl className="mx-auto mt-10 grid max-w-4xl grid-cols-2 divide-border overflow-hidden rounded-xl border border-border bg-card shadow-xs sm:grid-cols-4 sm:divide-x">
      {items.map((s) => (
        <div key={s.label} className="px-4 py-4 text-center">
          <dt className="text-xs font-medium text-muted-foreground">{s.label}</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground sm:text-2xl">
            {s.value === undefined ? <Skeleton className="mx-auto h-7 w-14" aria-label="Loading" /> : formatCount(s.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HomeHero({ config }: { config?: HomeCms['hero'] } = {}) {
  const navigate = useNavigate();
  const { data: stats } = usePlatformStats();
  const hero = siteHeroSchema.safeParse(useSiteSettings().data?.['site.hero']).data;

  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden border-b border-border">
      {/* Decoration: all aria-hidden, static or CSS-only, and disabled under reduced motion. */}
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[30rem] [mask-image:linear-gradient(to_bottom,black,transparent)]" style={DOT_GRID} />
      <div aria-hidden className="absolute -top-24 left-1/2 -z-10 h-72 w-[46rem] max-w-none -translate-x-1/2 rounded-full bg-primary-soft blur-3xl animate-float-slow" />

      <div className="mx-auto max-w-[1280px] px-4 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-20">
        <div className="mx-auto max-w-3xl text-center animate-fade-up">
          <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-xs">
            <span aria-hidden className="size-1.5 rounded-full bg-success animate-pulse-dot" />
            {config?.trust || (stats ? `${formatCount(stats.newThisWeek)} new listings this week` : 'Fresh listings every day')}
          </p>
          <h1 id="hero-title" className="mt-5 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
            {config?.title || hero?.title || <>Find the job that moves your career <span className="text-primary">forward</span></>}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-pretty text-base text-muted-foreground sm:text-lg">
            {config?.description || hero?.description || 'Fresher roles, internships, experienced openings, remote work and government vacancies from employers across India. Browse everything free, with no sign-up.'}
          </p>
          {config?.image && <img src={mediaUrl(config.image)} alt={config.imageAlt} className="mx-auto mt-6 max-h-72 w-full max-w-lg rounded-xl object-contain" />}
          {(config?.primary || config?.secondary) && <div className="mt-5 flex flex-wrap justify-center gap-2">
            {config.primary && <Button asChild><CmsLink href={config.primary.url}>{config.primary.label}</CmsLink></Button>}
            {config.secondary && <Button variant="outline" asChild><CmsLink href={config.secondary.url}>{config.secondary.label}</CmsLink></Button>}
          </div>}
        </div>

        <div className="mx-auto mt-9 max-w-4xl animate-fade-up [animation-delay:80ms]">
          <HeroSearch onSearch={(path) => navigate(path)} placeholder={config?.searchPlaceholder} />
          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Popular:</span>
            {POPULAR_SEARCHES.map((term, i) => (
              <span key={term} className="inline-flex items-center gap-2">
                {i > 0 && <span aria-hidden className="text-border">/</span>}
                <Link
                  to={`/jobs?q=${encodeURIComponent(term)}`}
                  className="rounded-sm underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                >
                  {term}
                </Link>
              </span>
            ))}
          </p>
        </div>

        <div className="mt-7 animate-fade-up [animation-delay:160ms]">
          <QuickChips />
        </div>

        <div className="animate-fade-up [animation-delay:240ms]">
          {config?.showStats !== false && <StatsBar />}
        </div>
      </div>
    </section>
  );
}
