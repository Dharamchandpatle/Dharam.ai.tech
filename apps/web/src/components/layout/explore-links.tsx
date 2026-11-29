import { useMemo } from 'react';
import { Link } from 'react-router';
import { useCategories, useLocations } from '@/hooks/use-jobs';
import { formatCount } from '@/lib/format';
import { paths, ROUTES, batchYears } from '@/lib/routes';

/** Descriptive internal links shown at the foot of discovery and detail pages. Cities and categories come from the API. */
export function ExploreLinks({ className }: { className?: string }) {
  const locations = useLocations();
  const categories = useCategories();

  const cities = useMemo(
    () => [...(locations.data ?? [])].filter((l) => l.openJobs > 0).sort((a, b) => b.openJobs - a.openJobs).slice(0, 8),
    [locations.data],
  );
  const cats = useMemo(
    () => [...(categories.data ?? [])].filter((c) => c.openJobs > 0).sort((a, b) => b.openJobs - a.openJobs).slice(0, 8),
    [categories.data],
  );

  const quick = [
    { label: 'Fresher jobs', to: ROUTES.freshers },
    { label: 'Internships', to: ROUTES.internships },
    { label: 'Experienced jobs', to: ROUTES.experienced },
    { label: 'Remote jobs', to: ROUTES.remote },
    { label: 'Government jobs', to: ROUTES.government },
    { label: 'Closing soon', to: ROUTES.closingSoon },
    { label: 'Highest paying', to: ROUTES.highestPaying },
    { label: 'Latest jobs', to: ROUTES.latest },
  ];

  return (
    <section aria-labelledby="explore-heading" className={className ?? 'mt-12 border-t border-border pt-10'}>
      <h2 id="explore-heading" className="text-lg font-semibold tracking-tight">
        Explore more jobs
      </h2>
      <div className="mt-5 grid gap-8 md:grid-cols-3">
        <div>
          <h3 className="mb-3 text-sm font-semibold text-muted-foreground">Jobs by city</h3>
          <ul className="flex flex-wrap gap-2">
            {cities.map((c) => (
              <li key={c.slug}>
                <Link to={paths.jobsByLocation(c.slug)} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:border-primary/40 hover:text-primary">
                  {c.name} <span className="text-xs tabular-nums text-muted-foreground">{formatCount(c.openJobs)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-semibold text-muted-foreground">Jobs by category</h3>
          <ul className="flex flex-wrap gap-2">
            {cats.map((c) => (
              <li key={c.slug}>
                <Link to={paths.jobsByCategory(c.slug)} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:border-primary/40 hover:text-primary">
                  {c.name} <span className="text-xs tabular-nums text-muted-foreground">{formatCount(c.openJobs)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-semibold text-muted-foreground">Quick searches</h3>
          <ul className="flex flex-wrap gap-2">
            {quick.map((q) => (
              <li key={q.to}>
                <Link to={q.to} className="inline-flex rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:border-primary/40 hover:text-primary">
                  {q.label}
                </Link>
              </li>
            ))}
            {batchYears().map((y) => (
              <li key={y}>
                <Link to={paths.jobsByBatch(y)} className="inline-flex rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:border-primary/40 hover:text-primary">
                  Batch {y}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
