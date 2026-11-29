import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Breadcrumbs, type Crumb } from './breadcrumbs';

/** Content width used by every public page. Wide pages use the full 1280px; prose uses a narrow column. */
export function PageContainer({ children, width = 'wide', className }: { children: ReactNode; width?: 'wide' | 'prose'; className?: string }) {
  return <div className={cn('mx-auto w-full px-4 sm:px-6', width === 'wide' ? 'max-w-[1280px]' : 'max-w-3xl', className)}>{children}</div>;
}

/** Breadcrumbs, eyebrow, title and description for a page, on a faintly tinted band. */
export function PageHeader({
  title,
  description,
  eyebrow,
  breadcrumbs,
  actions,
  id = 'page-title',
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  breadcrumbs?: Crumb[];
  actions?: ReactNode;
  id?: string;
}) {
  return (
    <header className="border-b border-border bg-surface">
      <PageContainer className="py-8 sm:py-10">
        {breadcrumbs && <Breadcrumbs items={breadcrumbs} className="mb-5" />}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 max-w-3xl">
            {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>}
            <h1 id={id} tabIndex={-1} className="text-balance text-3xl font-semibold tracking-tight outline-none sm:text-4xl">
              {title}
            </h1>
            {description && <p className="mt-3 text-pretty text-base text-muted-foreground sm:text-lg">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
        </div>
      </PageContainer>
    </header>
  );
}
