import type { ReactNode } from 'react';
import type { PaginationMeta } from '@jobsetu/shared';
import { useSearchParams } from 'react-router';
import { AdminSkeleton } from './admin-shell';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { ApiRequestError } from '@/services/api-client';

export function StaffPermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can, loading, error } = useAdminPerms();
  if (loading) return <AdminSkeleton />;
  if (error) return <EmptyState title="Could not verify your permissions" description="Reload the page to try again." />;
  if (!can(permission)) return <EmptyState title="Access restricted" description="Your staff role does not have permission to open this page." />;
  return children;
}

interface Column<T> {
  name: string;
  render: (row: T) => ReactNode;
}

export function AdminTable<T extends { id: string }>({ title, rows, columns, empty = 'No records found' }: {
  title: string; rows: T[]; columns: Column<T>[]; empty?: string;
}) {
  if (!rows.length) return <EmptyState title={empty} />;
  return (
    <div className="relative overflow-x-auto rounded-xl border border-border bg-card" tabIndex={0} aria-label={title}>
      <table className="w-full min-w-[38rem] text-left text-sm">
        <caption className="sr-only">{title}</caption>
        <thead className="border-b border-border bg-secondary/60 text-xs font-medium text-muted-foreground">
          <tr>{columns.map(({ name }) => <th key={name} className="px-4 py-3" scope="col">{name}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">{rows.map((row) => <tr key={row.id}>
          {columns.map(({ name, render }) => <td key={name} className="max-w-xs px-4 py-3 align-top break-words">{render(row)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  );
}

export function QueryContent({ query, children }: {
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: ReactNode;
}) {
  if (query.isPending) return <AdminSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => { void query.refetch(); }} />;
  return children;
}

export function useAdminFilters() {
  const [params, setParams] = useSearchParams();
  const pageValue = Number(params.get('page'));
  const page = Number.isSafeInteger(pageValue) && pageValue >= 1 ? pageValue : 1;
  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (name !== 'page') next.delete('page');
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next);
  }
  return { params, page, setFilter };
}

export function AdminSearchField({ query, onChange, label }: { query: string; onChange: (value: string) => void; label: string }) {
  return <form className="flex min-w-0 items-center gap-2" onSubmit={(event) => {
    event.preventDefault();
    onChange(String(new FormData(event.currentTarget).get('q') ?? '').trim());
  }}>
    <Input name="q" key={query} type="search" maxLength={80} aria-label={label} placeholder={label} defaultValue={query} />
    <Button type="submit" variant="outline">Search</Button>
  </form>;
}

export function AdminPagination({ data, onChange }: { data: PaginationMeta; onChange: (page: number) => void }) {
  if (data.page === 1 && !data.hasNextPage) return null;
  return <nav aria-label="Results pages" className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
    <Button type="button" variant="outline" size="sm" disabled={data.page <= 1} onClick={() => onChange(data.page - 1)}>Previous</Button>
    <span>Page {data.page} of {Math.max(data.totalPages, 1)}</span>
    <Button type="button" variant="outline" size="sm" disabled={!data.hasNextPage} onClick={() => onChange(data.page + 1)}>Next</Button>
  </nav>;
}

export function MutationFeedback({ error, message }: { error?: unknown; message?: string | null }) {
  if (!error && !message) return null;
  const details = error instanceof ApiRequestError ? error.details?.filter((issue) => issue.message).slice(0, 5) : undefined;
  return <div role={error ? 'alert' : 'status'} className={`rounded-lg border bg-card p-3 text-sm ${error ? 'border-destructive/40 text-destructive' : 'border-border text-foreground'}`}>
    {error ? (error instanceof Error ? error.message : 'The request could not be completed.') : message}
    {details && details.length > 0 && <ul className="mt-1 list-disc space-y-1 pl-4">{details.map((issue, index) => <li key={`${issue.path}-${index}`}>{issue.message}</li>)}</ul>}
  </div>;
}

export const humanize = (value: string) => value.replaceAll('_', ' ');
