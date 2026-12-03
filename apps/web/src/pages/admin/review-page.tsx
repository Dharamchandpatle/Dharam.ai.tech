import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { AdminPagination, useAdminFilters } from '@/components/admin/admin-data';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { formatDate } from '@/lib/format';
import { adminService, type Report, type Submission } from '@/services/admin.service';
import { ApiRequestError } from '@/services/api-client';

type Tab = 'submissions' | 'reports';

export default function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAdminPerms();
  const tab: Tab = params.get('tab') === 'reports' || (!can('submission:read') && can('report:read')) ? 'reports' : 'submissions';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'submissions', label: 'Job submissions', show: can('submission:read') },
    { id: 'reports', label: 'Reported listings', show: can('report:read') },
  ];

  return (
    <>
      <PageHeader title="Review queue" description="Decide what goes live, and act on reports from readers." />
      <div role="tablist" aria-label="Review queues" className="mb-5 flex gap-1 border-b border-border">
        {tabs.filter((t) => t.show).map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'submissions' && can('submission:read') ? <Submissions /> : null}
      {tab === 'reports' && can('report:read') ? <Reports targetType={params.get('targetType') ?? ''} /> : null}
      {!can('submission:read') && !can('report:read') && <EmptyState title="Nothing to review with your role" description="Ask a Super Admin if you need access to these queues." />}
    </>
  );
}

const SUB_STATUS: Record<Submission['status'], string> = {
  draft: 'Draft', submitted: 'Waiting', under_review: 'Under review', approved: 'Approved',
  rejected: 'Rejected', changes_requested: 'Changes requested', published: 'Published', expired: 'Expired',
};

function Submissions() {
  const { params, page, setFilter } = useAdminFilters();
  const requested = params.get('status') as Submission['status'] | null;
  const status = requested && Object.hasOwn(SUB_STATUS, requested) ? requested : 'submitted';
  const source = params.get('source') === 'Employer' ? 'Employer' : undefined;
  const qc = useQueryClient();
  const { can } = useAdminPerms();
  const list = useQuery({ queryKey: ['admin', 'submissions', status, page, source], queryFn: () => adminService.submissions({ status, page, source, limit: 20 }) });
  const companies = useQuery({ queryKey: ['admin', 'companies'], queryFn: () => adminService.companies(), enabled: can('submission:approve') && can('company:read') });
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'submissions'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="sub-status" className="text-sm text-muted-foreground">Show</label>
        <Select id="sub-status" className="w-auto" value={status} onChange={(e) => setFilter('status', e.target.value)}>
          {(Object.keys(SUB_STATUS) as Submission['status'][]).map((s) => (
            <option key={s} value={s}>{SUB_STATUS[s]}</option>
          ))}
        </Select>
      </div>
      {notice && <p role="status" className="rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>}
      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data?.items.length === 0 && <EmptyState title="No submissions here" description="New submissions appear in the waiting list." />}
      <ul className="space-y-3">
        {list.data?.items.map((s) => (
          <li key={s.id}>
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold">{s.payload.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      {s.payload.companyName} · {s.payload.jobType.replace('_', ' ')} · {s.payload.workMode} · {s.payload.experienceLevel}
                    </p>
                  </div>
                  <Badge variant={s.status === 'submitted' ? 'accent' : 'outline'}>{SUB_STATUS[s.status]}</Badge>
                </div>
                <p className="whitespace-pre-line text-sm">{s.payload.description}</p>
                <dl className="grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
                  <div><dt className="inline font-medium">Contact: </dt><dd className="inline">{s.contact.name} &lt;{s.contact.email}&gt;</dd></div>
                  <div><dt className="inline font-medium">Submitted: </dt><dd className="inline">{formatDate(s.submittedAt)}</dd></div>
                  <div><dt className="inline font-medium">Location: </dt><dd className="inline">{s.payload.locationText ?? 'Not stated'}</dd></div>
                  <div><dt className="inline font-medium">Last date: </dt><dd className="inline">{s.payload.lastDateToApply ? formatDate(s.payload.lastDateToApply) : 'Not stated'}</dd></div>
                  <div><dt className="inline font-medium">Apply: </dt><dd className="inline break-all">{s.payload.applyUrl ?? s.payload.applyEmail ?? 'Not stated'}</dd></div>
                  <div><dt className="inline font-medium">Salary: </dt><dd className="inline">{s.payload.salaryText ?? 'Not stated'}</dd></div>
                </dl>
                {s.reviewNotes && <p className="rounded-md bg-secondary/60 px-3 py-2 text-sm">Note to submitter: {s.reviewNotes}</p>}
                {(s.status === 'submitted' || s.status === 'under_review') && can('submission:approve') && (
                  <SubmissionDecision
                    submission={s}
                    companies={companies.data ?? []}
                    onDone={(msg) => { setNotice(msg); refresh(); }}
                  />
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      {list.data && <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />}
    </div>
  );
}

function SubmissionDecision({ submission, companies, onDone }: { submission: Submission; companies: { id: string; name: string }[]; onDone: (msg: string) => void }) {
  const [companyId, setCompanyId] = useState(submission.companyId ?? '');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (body: Parameters<typeof adminService.decideSubmission>[1]) => adminService.decideSubmission(submission.id, body),
    onSuccess: (_s, body) =>
      onDone(body.decision === 'approve' ? 'Approved. The job is now live.' : body.decision === 'reject' ? 'Rejected. The submitter has the reason.' : 'Changes requested.'),
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The decision could not be saved.'),
  });

  return (
    <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
      <div className="space-y-2">
        <label htmlFor={`co-${submission.id}`} className="block text-xs font-medium text-muted-foreground">Company this job belongs to</label>
        <Select id={`co-${submission.id}`} value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={Boolean(submission.companyId)}>
          <option value="">Choose a company</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <Button size="sm" disabled={act.isPending || !companyId} onClick={() => act.mutate({ decision: 'approve', companyId: companyId || undefined })}>
          Approve and publish
        </Button>
      </div>
      <div className="space-y-2">
        <label htmlFor={`rs-${submission.id}`} className="block text-xs font-medium text-muted-foreground">Reason for rejecting (shown to the submitter)</label>
        <Input id={`rs-${submission.id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 5 characters" />
        <Button size="sm" variant="outline" disabled={act.isPending || reason.trim().length < 5} onClick={() => act.mutate({ decision: 'reject', reason: reason.trim() })}>
          Reject
        </Button>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <label htmlFor={`nt-${submission.id}`} className="block text-xs font-medium text-muted-foreground">What needs changing (asks the submitter to revise)</label>
        <Textarea id={`nt-${submission.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button size="sm" variant="outline" disabled={act.isPending || note.trim().length < 5} onClick={() => act.mutate({ decision: 'request_changes', note: note.trim() })}>
          Request changes
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
    </div>
  );
}

const REPORT_REASON: Record<string, string> = {
  fake_or_scam: 'Fake or misleading company',
  asks_for_payment: 'Asks for a fee',
  expired: 'Position closed or expired',
  incorrect_details: 'Wrong details',
  duplicate: 'Duplicate listing',
  broken_link: 'Broken apply link',
  other: 'Something else',
};

function Reports({ targetType }: { targetType: string }) {
  const qc = useQueryClient();
  const { can } = useAdminPerms();
  const { page, setFilter } = useAdminFilters();
  const summary = useQuery({ queryKey: ['admin','reports','summary'], queryFn: adminService.reportSummary });
  const moderators = useQuery({ queryKey: ['admin','moderators'], queryFn: adminService.reportModerators, enabled: can('report:update') });
  const [status, setStatus] = useState<Report['status'] | ''>('open');
  const list = useQuery({
    queryKey: ['admin', 'reports', status, targetType, page],
    queryFn: () => adminService.reports({ status: status || undefined, targetType: targetType || undefined, page, limit: 20 }),
  });
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {summary.data && <dl className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4">{['open','investigating','resolved','dismissed'].map(key => <div className="rounded-lg border p-3" key={key}><dt className="capitalize">{key}</dt><dd className="font-semibold">{summary.data[key] ?? 0}</dd></div>)}</dl>}
        <label htmlFor="rep-status" className="text-sm text-muted-foreground">Show</label>
        <Select id="rep-status" className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value as Report['status'] | ''); setFilter('page', ''); }}>
          <option value="open">Open</option>
          <option value="investigating">Being investigated</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
          <option value="">All</option>
        </Select>
      </div>
      {notice && <p role="status" className="rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>}
      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data?.items.length === 0 && <EmptyState title="No reports here" description="Reports from readers appear in the open list." />}
      <ul className="space-y-3">
        {list.data?.items.map((r) => (
          <li key={r.id}>
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{r.target?.title ?? 'Listing no longer available'}</p>
                    <p className="text-sm text-muted-foreground">
                      {REPORT_REASON[r.reason] ?? r.reason} · {formatDate(r.createdAt)} · reporter {r.reporter.kind === 'User' ? 'signed-in job seeker' : r.reporter.emailMasked ?? 'guest'}
                    </p>
                  </div>
                  <Badge variant="outline">{r.status}</Badge>
                </div>
                {r.target?.slug && <Link className="text-sm text-primary underline" to={'/' + ({ Job: 'jobs', Company: 'companies', Article: 'articles' }[r.targetType]) + '/' + r.target.slug}>View reported page</Link>}
                {r.assigneeName && <p className="text-sm">Assigned to {r.assigneeName}</p>}
                {!!r.history?.length && <details className="text-sm"><summary>Report history</summary><ol>{r.history.map((event,i) => <li className="py-1" key={i}>{formatDate(event.at)} · {event.action.replaceAll('_',' ')} · {event.status}{event.note && ' · ' + event.note}</li>)}</ol></details>}
                {r.details && <p className="whitespace-pre-line text-sm">{r.details}</p>}
                {r.resolutionNote && <p className="rounded-md bg-secondary/60 px-3 py-2 text-sm">Resolution: {r.resolutionNote}</p>}
                {can('report:update') && (r.status === 'open' || r.status === 'investigating') && (
                  <ReportTriage
                    report={r} moderators={moderators.data ?? []}
                    onDone={(msg) => {
                      setNotice(msg);
                      void qc.invalidateQueries({ queryKey: ['admin', 'reports'] });
                      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
                      void qc.invalidateQueries({ queryKey: ['admin', 'jobs'] });
                    }}
                  />
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      {list.data && <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />}
    </div>
  );
}

function ReportTriage({ report, moderators, onDone }: { report: Report; moderators: { id: string; name: string }[]; onDone: (msg: string) => void }) {
  const { can } = useAdminPerms();
  const [note, setNote] = useState('');
  const [close, setClose] = useState(false);
  const [archive, setArchive] = useState(false);
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (body: Parameters<typeof adminService.triageReport>[1]) => adminService.triageReport(report.id, body),
    onSuccess: (_r, body) => onDone(body.status === 'investigating' ? 'Marked as being investigated.' : body.status === 'resolved' ? 'Report resolved.' : 'Report dismissed.'),
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The report could not be updated.'),
  });
  const isJob = can('job:update') && report.targetType === 'Job' && report.target?.status === 'published';
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Moderator" className="w-auto" value={assignee} onChange={e => setAssignee(e.target.value)}><option value="">Choose moderator</option>{moderators.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
        <Button size="sm" variant="outline" disabled={!assignee || act.isPending} onClick={() => act.mutate({ status: 'investigating', assignee })}>Assign</Button>
        {report.status === 'open' && (
          <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ status: 'investigating' })}>
            Mark as investigating
          </Button>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label htmlFor={`rn-${report.id}`} className="sr-only">Resolution note</label>
        <Input id={`rn-${report.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Resolution note (required to resolve or dismiss)" />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={act.isPending || !note.trim()} onClick={() => act.mutate({ status: 'investigating', internalNote: note.trim() })}>Add internal note</Button>
          <Button size="sm" variant="outline" disabled={act.isPending || note.trim().length < 5} onClick={() => { if (window.confirm('Send this correction request to the company owner or staff author?')) act.mutate({ status: 'investigating', correction: note.trim() }); }}>Request correction</Button>
          <Button size="sm" disabled={act.isPending || note.trim().length === 0} onClick={() => act.mutate({ status: 'resolved', resolutionNote: note.trim(), closeListing: close, archiveArticle: archive })}>
            Resolve
          </Button>
          <Button size="sm" variant="ghost" disabled={act.isPending || note.trim().length === 0} onClick={() => act.mutate({ status: 'dismissed', resolutionNote: note.trim() })}>
            Dismiss
          </Button>
        </div>
      </div>
      {report.targetType === 'Article' && can('article:publish') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={archive} onChange={e => setArchive(e.target.checked)} />Archive the article on resolution</label>}
      {isJob && (
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} className="size-4 accent-primary" />
          Also close this listing (needs permission to update jobs)
        </label>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
