import { SearchXIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useCategories, useLocations } from '@/hooks/use-jobs';
import { formatCount } from '@/lib/format';
import { paths } from '@/lib/routes';

/**
 * Shown when no job matches. It explains what to loosen and offers places that do have openings, using live counts.
 * Removing filters happens in the chip row above, so this block only suggests alternatives.
 */
export function DiscoveryEmptyState({ hasFilters, onClear }: { hasFilters: boolean; onClear: () => void }) {
  const categories = useCategories();
  const cities = useLocations();

  const topCategories = [...(categories.data ?? [])].filter((c) => c.openJobs > 0).sort((a, b) => b.openJobs - a.openJobs).slice(0, 5);
  const topCities = [...(cities.data ?? [])].filter((l) => l.openJobs > 0).sort((a, b) => b.openJobs - a.openJobs).slice(0, 5);

  return (
    <div role="status" className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center">
      <SearchXIcon className="mx-auto size-9 text-muted-foreground" aria-hidden />
      <h3 className="mt-3 text-lg font-semibold">No jobs match this search</h3>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        {hasFilters
          ? 'Remove a filter from the list above, or widen a range such as salary or experience.'
          : 'Try a broader keyword, or browse by category or city.'}
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {hasFilters && (
          <Button variant="outline" onClick={onClear}>
            Clear all filters
          </Button>
        )}
      </div>

      <div className="mt-8 grid gap-6 text-left sm:grid-cols-2">
        {topCategories.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold">Categories with openings</p>
            <ul className="flex flex-wrap gap-2">
              {topCategories.map((c) => (
                <li key={c.slug}>
                  <Link to={paths.jobsByCategory(c.slug)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm hover:border-primary/40 hover:text-primary">
                    {c.name} <span className="text-xs tabular-nums text-muted-foreground">{formatCount(c.openJobs)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {topCities.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold">Cities with openings</p>
            <ul className="flex flex-wrap gap-2">
              {topCities.map((l) => (
                <li key={l.slug}>
                  <Link to={paths.jobsByLocation(l.slug)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm hover:border-primary/40 hover:text-primary">
                    {l.name} <span className="text-xs tabular-nums text-muted-foreground">{formatCount(l.openJobs)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
