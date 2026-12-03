import { brandingCmsSchema } from '@jobsetu/shared';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

export interface Crumb {
  label: string;
  /** Omit on the current page; it renders as text with aria-current. */
  to?: string;
}

/** Trail from Home to the current page. Always starts at Home, so every page has a way back. */
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  const brand = brandingCmsSchema.safeParse(useSiteSettings().data?.['cms.branding']).data;
  const trail: Crumb[] = [{ label: brand?.homeBreadcrumb || 'Home', to: '/' }, ...items];
  return (
    <nav aria-label="Breadcrumb" className={cn('min-w-0', className)}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
        {trail.map((c, i) => {
          const last = i === trail.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <ChevronRightIcon className="size-3.5 shrink-0 text-border" aria-hidden />}
              {last || !c.to ? (
                <span aria-current={last ? 'page' : undefined} className={cn('truncate', last && 'font-medium text-foreground')}>
                  {c.label}
                </span>
              ) : (
                <Link
                  to={c.to}
                  className="truncate rounded-sm hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                >
                  {c.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
