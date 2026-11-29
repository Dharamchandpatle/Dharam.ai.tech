import type { PaginationMeta } from '@jobsetu/shared';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Compact page list: 1 … 4 5 6 … 12 */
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

export function Pagination({ meta, onPage }: { meta: PaginationMeta; onPage: (page: number) => void }) {
  if (meta.totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-1 pt-4">
      <Button variant="outline" size="sm" disabled={!meta.hasPrevPage} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
        <ChevronLeftIcon /> Prev
      </Button>
      {pageWindow(meta.page, meta.totalPages).map((p, i) =>
        p === 'gap' ? (
          <span key={`gap-${i}`} className="px-2 text-muted-foreground">
            …
          </span>
        ) : (
          <Button
            key={p}
            size="sm"
            variant={p === meta.page ? 'default' : 'ghost'}
            aria-current={p === meta.page ? 'page' : undefined}
            onClick={() => onPage(p)}
          >
            {p}
          </Button>
        ),
      )}
      <Button variant="outline" size="sm" disabled={!meta.hasNextPage} onClick={() => onPage(meta.page + 1)} aria-label="Next page">
        Next <ChevronRightIcon />
      </Button>
    </nav>
  );
}
