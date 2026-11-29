import { AlertTriangleIcon, SearchXIcon, WifiOffIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiRequestError } from '@/services/api-client';

/** Recoverable request failure. Shows the request reference so support can trace it. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  const message = offline
    ? 'You are offline. Reconnect to load this section.'
    : error instanceof ApiRequestError
      ? error.message
      : 'Something went wrong while loading this section.';
  const requestId = error instanceof ApiRequestError ? error.requestId : undefined;
  const Icon = offline ? WifiOffIcon : AlertTriangleIcon;
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center">
      <Icon className="size-8 text-destructive" aria-hidden />
      <p className="font-medium">{message}</p>
      {requestId && <p className="font-mono text-xs text-muted-foreground">Reference: {requestId}</p>}
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Nothing matched. Use for filtered lists with zero results. */
export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center">
      <SearchXIcon className="size-8 text-muted-foreground" aria-hidden />
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}

/** The URL is well formed but the thing it names does not exist (unknown city, skill, company, article). */
export function NotFoundState({
  title,
  description,
  links = [],
}: {
  title: string;
  description?: string;
  links?: { label: string; to: string }[];
}) {
  return (
    <div role="status" className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-16 text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-primary">Not found</p>
      <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-3xl">
        {title}
      </h1>
      {description && <p className="text-muted-foreground">{description}</p>}
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {links.map((l) => (
          <Button key={l.to} asChild variant="outline" size="sm">
            <Link to={l.to}>{l.label}</Link>
          </Button>
        ))}
      </div>
    </div>
  );
}
