import {
  EXPERIENCE_LEVEL_LABELS,
  JOB_SECTOR_LABELS,
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  type JobAlertDTO,
  type JobAlertInput,
} from '@jobsetu/shared';
import { useMutation } from '@tanstack/react-query';
import { PauseIcon, PencilIcon, PlayIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { FormAlert } from '@/components/auth/auth-card';
import { EmptyState, ErrorState } from '@/components/common/states';
import { AlertForm, FREQUENCY_LABELS } from '@/components/dashboard/alert-form';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useAlerts, useInvalidateMe, useProfile } from '@/hooks/use-me';
import { timeAgo } from '@/lib/format';
import { meService } from '@/services/me.service';

/** The public search URL equivalent to an alert — "View matching jobs" is a real filtered search. */
function searchUrl(a: JobAlertDTO): string {
  const p = new URLSearchParams();
  if (a.keywords) p.set('q', a.keywords);
  const join = (v: { slug: string }[]) => v.map((x) => x.slug).join(',');
  if (a.skills.length) p.set('skill', join(a.skills));
  if (a.locations.length) p.set('location', join(a.locations));
  if (a.categories.length) p.set('category', join(a.categories));
  if (a.jobTypes.length) p.set('jobType', a.jobTypes.join(','));
  if (a.workModes.length) p.set('workMode', a.workModes.join(','));
  if (a.experienceLevels.length) p.set('experienceLevel', a.experienceLevels.join(','));
  if (a.sectors.length) p.set('sector', a.sectors.join(','));
  if (a.salaryMin != null) p.set('salaryMin', String(a.salaryMin));
  return `/jobs?${p.toString()}`;
}

function summary(a: JobAlertDTO): string[] {
  const lakh = (v: number) => `₹${(v / 100_000).toFixed(v % 100_000 ? 1 : 0)}L`;
  return [
    a.keywords && `“${a.keywords}”`,
    ...a.skills.map((s) => s.name),
    ...a.locations.map((l) => l.name),
    ...a.categories.map((c) => c.name),
    ...a.jobTypes.map((t) => JOB_TYPE_LABELS[t]),
    ...a.workModes.map((m) => WORK_MODE_LABELS[m]),
    ...a.experienceLevels.map((e) => EXPERIENCE_LEVEL_LABELS[e]),
    ...a.sectors.map((s) => JOB_SECTOR_LABELS[s]),
    a.salaryMin != null || a.salaryMax != null
      ? `${a.salaryMin != null ? lakh(a.salaryMin) : 'Any'} – ${a.salaryMax != null ? lakh(a.salaryMax) : 'Any'} /yr`
      : null,
  ].filter(Boolean) as string[];
}

function AlertCard({ alert, onEdit, onMessage }: { alert: JobAlertDTO; onEdit: () => void; onMessage: (m: string) => void }) {
  const invalidate = useInvalidateMe();
  const toggle = useMutation({
    mutationFn: () => meService.toggleAlert(alert.id, !alert.isActive),
    onSuccess: (a) => { invalidate(); onMessage(a.isActive ? `“${a.name}” resumed.` : `“${a.name}” paused.`); },
  });
  const remove = useMutation({
    mutationFn: () => meService.deleteAlert(alert.id),
    onSuccess: () => { invalidate(); onMessage(`Deleted “${alert.name}”.`); },
  });
  const [confirming, setConfirming] = useState(false);

  return (
    <Card className="p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{alert.name}</p>
            <Badge variant={alert.isActive ? 'success' : 'secondary'}>{alert.isActive ? 'Active' : 'Paused'}</Badge>
            <Badge variant="outline">{FREQUENCY_LABELS[alert.frequency]}</Badge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {summary(alert).map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}
          </div>
          <p className="text-xs text-muted-foreground">
            {alert.matchCount} open {alert.matchCount === 1 ? 'job matches' : 'jobs match'} right now
            {alert.lastSentAt && ` · last checked ${timeAgo(alert.lastSentAt)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button asChild variant="outline" size="sm"><Link to={searchUrl(alert)}><SearchIcon /> View matches</Link></Button>
          <Button variant="ghost" size="icon" onClick={() => toggle.mutate()} disabled={toggle.isPending} aria-label={alert.isActive ? `Pause ${alert.name}` : `Resume ${alert.name}`} title={alert.isActive ? 'Pause' : 'Resume'}>
            {alert.isActive ? <PauseIcon /> : <PlayIcon />}
          </Button>
          <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${alert.name}`} title="Edit"><PencilIcon /></Button>
          {confirming ? (
            <span className="flex gap-1">
              <Button size="sm" variant="outline" className="border-destructive/40 text-destructive" onClick={() => remove.mutate()} disabled={remove.isPending}>Delete</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
            </span>
          ) : (
            <Button variant="ghost" size="icon" onClick={() => setConfirming(true)} aria-label={`Delete ${alert.name}`} title="Delete"><Trash2Icon /></Button>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function AlertsPage() {
  useDocumentTitle('Job alerts');
  const { data, isLoading, isError, error, refetch } = useAlerts();
  const { data: profile } = useProfile();
  const invalidate = useInvalidateMe();
  const [editing, setEditing] = useState<JobAlertDTO | 'new' | null>(null);
  const [message, setMessage] = useState<string>();

  const save = async (input: JobAlertInput) => {
    const saved = editing && editing !== 'new' ? await meService.updateAlert(editing.id, input) : await meService.createAlert(input);
    setMessage(editing === 'new' ? `Alert “${saved.name}” created — ${saved.matchCount} jobs match right now.` : 'Alert updated.');
    setEditing(null);
    invalidate();
  };

  const emailOff = profile && !profile.notificationPreferences.email.jobAlerts;
  const unverified = profile && !profile.emailVerified;

  return (
    <>
      <DashboardHeader
        title="Job alerts"
        description="Get notified when new jobs match your keywords, skills, salary, location, type or category."
        actions={<Button onClick={() => setEditing('new')} disabled={(data?.length ?? 0) >= 20}><PlusIcon /> New alert</Button>}
      />
      {(emailOff || unverified) && (data?.length ?? 0) > 0 && (
        <div className="mb-4 rounded-lg border border-accent/50 bg-accent/10 px-4 py-3 text-sm">
          {unverified
            ? 'Verify your email to receive alert emails — you’ll still get in-app notifications.'
            : 'Alert emails are turned off. You’ll get in-app notifications only.'}{' '}
          <Link to="/dashboard/settings" className="font-medium text-primary hover:underline">Notification settings</Link>
        </div>
      )}
      {message && <div className="mb-4"><FormAlert tone="success" message={message} /></div>}

      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <div className="space-y-3">{Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : !data?.length ? (
        <EmptyState
          title="No job alerts yet"
          description="Create an alert and we’ll notify you about new matching jobs — instantly, daily or weekly."
          action={<Button onClick={() => setEditing('new')}><PlusIcon /> Create your first alert</Button>}
        />
      ) : (
        <div className="space-y-3">
          {data.map((a) => <AlertCard key={a.id} alert={a} onEdit={() => setEditing(a)} onMessage={setMessage} />)}
        </div>
      )}

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && (
          <SheetContent side="right" title={editing === 'new' ? 'New job alert' : 'Edit job alert'} className="max-w-md">
            <AlertForm initial={editing === 'new' ? undefined : editing} onSubmit={save} onCancel={() => setEditing(null)} />
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
