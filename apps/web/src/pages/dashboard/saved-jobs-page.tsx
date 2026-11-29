import { APPLICATION_STATUS_LABELS, APPLICATION_STATUSES, type ApplicationStatus, type SavedJobDTO } from '@jobsetu/shared';
import { BellOffIcon, BellRingIcon, SearchIcon, StickyNoteIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, ErrorState } from '@/components/common/states';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { PersonalJobRow } from '@/components/dashboard/personal-job-row';
import { StatusSelect } from '@/components/dashboard/status-badge';
import { FormAlert } from '@/components/auth/auth-card';
import { Pagination } from '@/components/jobs/pagination';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useSavedJobs, useToggleSave, useUpdateSaved } from '@/hooks/use-me';
import { formatDate } from '@/lib/format';
import type { SavedQuery } from '@/services/me.service';

function SavedItem({ item, onMessage }: { item: SavedJobDTO; onMessage: (m: string) => void }) {
  const update = useUpdateSaved();
  const toggle = useToggleSave();
  const [editingNote, setEditingNote] = useState(false);
  const [note, setNote] = useState(item.note ?? '');
  const slug = item.snapshot.slug;

  const setStatus = (status: ApplicationStatus) =>
    update.mutate({ slug, status }, { onSuccess: () => onMessage(`Marked “${item.snapshot.title}” as ${APPLICATION_STATUS_LABELS[status]}. It’s now in your application tracker.`) });

  return (
    <PersonalJobRow
      snapshot={item.snapshot}
      job={item.job}
      meta={
        <>
          <p className="text-xs text-muted-foreground">Saved {formatDate(item.savedAt)}</p>
          {editingNote ? (
            <form
              className="mt-2 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                update.mutate({ slug, note: note.trim() || null }, { onSuccess: () => { setEditingNote(false); onMessage('Note saved.'); } });
              }}
            >
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} aria-label="Personal note" className="min-h-16" />
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={update.isPending}>Save note</Button>
                <Button size="sm" type="button" variant="ghost" onClick={() => setEditingNote(false)}>Cancel</Button>
              </div>
            </form>
          ) : (
            item.note && <p className="mt-1 rounded-md bg-muted px-2 py-1 text-sm">{item.note}</p>
          )}
          {update.isError && <p className="text-sm text-destructive">{update.error.message}</p>}
        </>
      }
      actions={
        <>
          <StatusSelect label={`Tracking status for ${item.snapshot.title}`} includeUntracked value={item.status} onChange={setStatus} disabled={update.isPending} />
          <Button variant="ghost" size="icon" title="Add note" aria-label="Edit note" onClick={() => setEditingNote((v) => !v)}>
            <StickyNoteIcon />
          </Button>
          {item.job?.lastDateToApply && (
            <Button
              variant="ghost"
              size="icon"
              aria-pressed={item.remindBeforeDeadline}
              aria-label={item.remindBeforeDeadline ? 'Turn off deadline reminder' : 'Remind me before the deadline'}
              title={item.remindBeforeDeadline ? 'Deadline reminder on' : 'Deadline reminder off'}
              onClick={() => update.mutate({ slug, remindBeforeDeadline: !item.remindBeforeDeadline })}
            >
              {item.remindBeforeDeadline ? <BellRingIcon className="text-primary" /> : <BellOffIcon />}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${item.snapshot.title} from saved jobs`}
            title="Remove"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate({ slug, saved: true }, { onSuccess: () => onMessage(`Removed “${item.snapshot.title}”.`) })}
          >
            <Trash2Icon />
          </Button>
        </>
      }
    />
  );
}

export default function SavedJobsPage() {
  useDocumentTitle('Saved jobs');
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState<string>();
  const query: SavedQuery = {
    q: params.get('q') || undefined,
    status: (params.get('status') as SavedQuery['status']) || undefined,
    availability: (params.get('availability') as SavedQuery['availability']) || undefined,
    sort: (params.get('sort') as SavedQuery['sort']) || undefined,
    page: Number(params.get('page')) || 1,
    limit: 20,
  };
  const [draft, setDraft] = useState(query.q ?? '');
  const { data, isLoading, isError, error, refetch } = useSavedJobs(query);

  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (draft === (query.q ?? '')) return;
    const t = setTimeout(() => set({ q: draft.trim() || undefined }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const filtered = Boolean(query.q || query.status || query.availability);

  return (
    <>
      <DashboardHeader title="Saved jobs" description="Bookmark jobs, add notes, get deadline reminders and move them into your tracker." />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search by title or company" aria-label="Search saved jobs" className="pl-9" />
        </div>
        <Select aria-label="Filter by tracking status" className="sm:w-44" value={query.status ?? ''} onChange={(e) => set({ status: e.target.value || undefined })}>
          <option value="">Any status</option>
          <option value="untracked">Not tracked</option>
          {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_STATUS_LABELS[s]}</option>)}
        </Select>
        <Select aria-label="Filter by availability" className="sm:w-40" value={query.availability ?? ''} onChange={(e) => set({ availability: e.target.value || undefined })}>
          <option value="">Open & closed</option>
          <option value="open">Still open</option>
          <option value="closed">Closed</option>
        </Select>
        <Select aria-label="Sort" className="sm:w-40" value={query.sort ?? 'recent'} onChange={(e) => set({ sort: e.target.value === 'recent' ? undefined : e.target.value })}>
          <option value="recent">Recently saved</option>
          <option value="deadline">Closing soonest</option>
        </Select>
      </div>

      {message && <div className="mb-4"><FormAlert tone="success" message={message} /></div>}

      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      ) : !data?.items.length ? (
        filtered ? (
          <EmptyState title="No saved jobs match" description="Try clearing the search or filters." action={<Button variant="outline" onClick={() => { setDraft(''); setParams({}); }}>Clear filters</Button>} />
        ) : (
          <EmptyState
            title="No saved jobs yet"
            description="Tap the bookmark icon on any job to save it here. You’ll get a reminder before the last date to apply."
            action={<Button asChild><Link to="/jobs">Browse jobs</Link></Button>}
          />
        )
      ) : (
        <div className="space-y-3">
          {data.items.map((item) => <SavedItem key={item.id} item={item} onMessage={setMessage} />)}
          <Pagination meta={data.meta.pagination} onPage={(p) => set({ page: String(p) })} />
        </div>
      )}
    </>
  );
}
