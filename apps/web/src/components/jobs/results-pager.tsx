import type { PaginationMeta } from '@jobsetu/shared';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { formatCount } from '@/lib/format';

/** Compact page list: 1 … 4 5 6 … 12. Always shows the first and last page. */
function pageWindow(page: number, total: number): (number | 'gap')[] {
  const pages = new Set([1, total, page - 1, page, page + 1].filter((p) => p >= 1 && p <= total));
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1]! > 1) out.push('gap');
    out.push(p);
  });
  return out;
}

const PAGE_SIZES = [10, 20, 50] as const;

/**
 * Results summary, numbered pages, previous and next, and a page-size control. The summary uses the same total as
 * the listing, so "Showing 21–40 of 312" always agrees with the jobs shown.
 */
export function ResultsPager({
  meta,
  onPage,
  onPageSize,
}: {
  meta: PaginationMeta;
  onPage: (page: number) => void;
  /** Omit to hide the page-size control when the list has a fixed size. */
  onPageSize?: (size: number) => void;
}) {
  const from = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.total, meta.page * meta.limit);

  return (
    <div className="mt-8 flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {meta.total === 0 ? 'No results' : `Showing ${formatCount(from)}–${formatCount(to)} of ${formatCount(meta.total)}`}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
        {meta.totalPages > 1 && (
          <nav aria-label="Pagination" className="flex items-center gap-1">
            <Button variant="outline" size="sm" disabled={!meta.hasPrevPage} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
              <ChevronLeftIcon /> <span className="hidden sm:inline">Previous</span>
            </Button>
            {pageWindow(meta.page, meta.totalPages).map((p, i) =>
              p === 'gap' ? (
                <span key={`gap-${i}`} className="px-1.5 text-muted-foreground" aria-hidden>
                  …
                </span>
              ) : (
                <Button
                  key={p}
                  size="sm"
                  variant={p === meta.page ? 'default' : 'ghost'}
                  aria-label={`Page ${p}`}
                  aria-current={p === meta.page ? 'page' : undefined}
                  onClick={() => onPage(p)}
                  className="min-w-9 tabular-nums"
                >
                  {p}
                </Button>
              ),
            )}
            <Button variant="outline" size="sm" disabled={!meta.hasNextPage} onClick={() => onPage(meta.page + 1)} aria-label="Next page">
              <span className="hidden sm:inline">Next</span> <ChevronRightIcon />
            </Button>
          </nav>
        )}

        {onPageSize && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="whitespace-nowrap">Per page</span>
            <Select aria-label="Results per page" value={meta.limit} onChange={(e) => onPageSize(Number(e.target.value))} className="h-9 w-auto py-1 text-sm">
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
    </div>
  );
}
