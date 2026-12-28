import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { AdminPagination, AdminSearchField, humanize, MutationFeedback, useAdminFilters } from '@/components/admin/admin-data';
import { EmptyState, ErrorState } from '@/components/common/states';
import { JobCatalogPicker } from '@/components/admin/job-catalog-picker';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { formatDate } from '@/lib/format';
import { adminService, type Report, type Submission, type SubmissionDetail } from '@/services/admin.service';
import { ApiRequestError } from '@/services/api-client';

type Tab = 'submissions' | 'reports' | 'company-reports';

export default function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAdminPerms();
  const requestedTab = params.get('tab');
  const companyReports = requestedTab === 'company-reports' || (requestedTab === 'reports' && params.get('targetType') === 'Company');
  const tab: Tab = can('report:read') && companyReports ? 'company-reports'
    : can('report:read') && (requestedTab === 'reports' || !can('submission:read')) ? 'reports' : 'submissions';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'submissions', label: 'Job submissions', show: can('submission:read') },
    { id: 'reports', label: 'Content reports', show: can('report:read') },
    { id: 'company-reports', label: 'Company reports', show: can('report:read') },
  ];

  return (
    <>
      <PageHeader title="Review queue" description="Review submitted jobs and investigate reports from readers." />
      <div className="mb-4 flex flex-wrap gap-2">
        {can('job:read') && <Button asChild variant="outline" size="sm"><Link to="/admin/jobs?source=ai">AI-imported jobs</Link></Button>}
        {can('company:read') && <Button asChild variant="outline" size="sm"><Link to="/admin/company-verifications">Company verification</Link></Button>}
        {can('article:read') && <Button asChild variant="outline" size="sm"><Link to="/admin/content">CMS content</Link></Button>}
      </div>
      <div role="tablist" aria-label="Review queues" className="mb-5 flex flex-wrap gap-1 border-b border-border">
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
      {tab !== 'submissions' && can('report:read') ? <Reports key={tab} companyOnly={tab === 'company-reports'} /> : null}
      {!can('submission:read') && !can('report:read') && <EmptyState title="Nothing to review with your role" description="Ask a Super Admin if you need access to these queues." />}
    </>
  );
}

const SUB_STATUS: Record<Submission['status'], string> = {
  draft: 'Draft', submitted: 'Pending review', under_review: 'Under review', approved: 'Approved',
  rejected: 'Rejected', changes_requested: 'Changes requested', published: 'Published', expired: 'Expired',
};

const whyReview: Record<Submission['status'], string> = {
  draft: 'The submitter is preparing this draft.',
  submitted: 'Awaiting staff review of the job and its application details.',
  under_review: 'A reviewer has started checking this submission.',
  approved: 'Awaiting a separate publication decision.',
  changes_requested: 'The submitter can edit and send this item for review again.',
  rejected: 'The review decision is recorded in the submission history.',
  published: 'The submission has a linked job.',
  expired: 'The submission was marked expired.',
};

const reviewTime = (value: string) => new Date(value).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
});

function Submissions() {
  const { params, page, setFilter } = useAdminFilters();
  const requested = params.get('status') as Submission['status'] | null;
  const status = requested && Object.hasOwn(SUB_STATUS, requested) ? requested : 'submitted';
  const source = params.get('source') ?? '';
  const q = params.get('q') ?? '';
  const selected = params.get('submission');
  const selectedId = selected && /^[a-f0-9]{24}$/i.test(selected) ? selected : null;
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'submissions', status, page, source, q],
    queryFn: () => adminService.submissions({ status, page, source, q, limit: 20 }) });
  const detail = useQuery({ queryKey: ['admin', 'submission', selectedId],
    queryFn: () => adminService.submission(selectedId!), enabled: Boolean(selectedId) });

  function refresh(result: SubmissionDetail) {
    qc.setQueryData(['admin', 'submission', result.id], result);
    for (const queryKey of [['admin', 'submissions'], ['admin', 'overview'], ['admin', 'jobs'], ['jobs'], ['catalog']]) {
      void qc.invalidateQueries({ queryKey });
    }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-3">
      <AdminSearchField label="Search job submissions" query={q} onChange={(value) => setFilter('q', value)} />
      <Select aria-label="Submission status" className="w-auto" value={status} onChange={(event) => setFilter('status', event.target.value)}>
        {Object.entries(SUB_STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>
      <Select aria-label="Submission source" className="w-auto" value={source} onChange={(event) => setFilter('source', event.target.value)}>
        <option value="">All submitters</option><option value="Employer">Employer</option><option value="User">Job seeker</option><option value="Guest">Guest</option>
      </Select>
    </div>
    <p className="text-sm text-muted-foreground">{whyReview[status]}</p>
    {list.isPending && <p role="status">Loading submissions…</p>}
    {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
    {list.data?.items.length === 0 && <EmptyState title="No submissions match these filters" description="Choose another status or submitter to view their records." />}
    <ul className="space-y-3">
      {list.data?.items.map((row) => <li key={row.id}>
        <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0 space-y-1">
            <h3 className="break-words font-semibold">{row.payload.title || 'Untitled draft'}</h3>
            <p className="text-sm text-muted-foreground">{row.payload.companyName || 'Company unspecified'} · {row.source} · {reviewTime(row.submittedAt)} IST</p>
            {row.reviewNotes && <p className="break-words text-sm">{row.reviewNotes}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={row.status === 'submitted' ? 'accent' : 'outline'}>{SUB_STATUS[row.status]}</Badge>
            <Button size="sm" variant="outline" aria-label={'View submission ' + (row.payload.title || 'Untitled draft')}
              onClick={() => setFilter('submission', row.id)}>View submission</Button>
          </div>
        </CardContent></Card>
      </li>)}
    </ul>
    {list.data && <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />}
    <Sheet open={Boolean(selectedId)} onOpenChange={(open) => { if (!open) setFilter('submission', ''); }}>
      <SheetContent side="right" title="Submission review" className="admin-workspace max-w-2xl text-foreground">
        {detail.isPending && <p className="p-4" role="status">Loading submission…</p>}
        {detail.isError && <ErrorState error={detail.error} onRetry={() => detail.refetch()} />}
        {detail.data && <SubmissionReview key={detail.data.id} submission={detail.data} onDone={refresh} onPrevious={(id) => setFilter('submission', id)} />}
      </SheetContent>
    </Sheet>
  </div>;
}

function fieldName(field: string) {
  return humanize(field.replace(/([a-z])([A-Z])/g, '$1_$2'));
}

function fieldValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Unspecified';
  if (Array.isArray(value)) return value.length ? value.map(fieldValue).join(', ') : 'Unspecified';
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => fieldName(key) + ' ' + fieldValue(item)).join(' · ');
  return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);
}

function SubmissionReview({ submission, onDone, onPrevious }: {
  submission: SubmissionDetail; onDone: (result: SubmissionDetail) => void; onPrevious: (id: string) => void;
}) {
  const { can } = useAdminPerms();
  const [companyId, setCompanyId] = useState(submission.companyId ?? '');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const pending = submission.status === 'submitted' || submission.status === 'under_review';
  const approved = submission.status === 'approved' && !submission.jobId;
  const employerCorrection = submission.source === 'Employer' && Boolean(submission.companyId);
  const decide = useMutation({
    mutationFn: async (body: Parameters<typeof adminService.decideSubmission>[1] | { decision: 'publish' }) => {
      if (body.decision === 'publish') return adminService.publishSubmission(submission.id, submission.updatedAt);
      return adminService.decideSubmission(submission.id, { ...body, expectedUpdatedAt: submission.updatedAt });
    },
    onSuccess: (result) => { setNote(''); setNotice('Submission is ' + SUB_STATUS[result.status].toLowerCase() + '.'); onDone(result); },
  });

  return <div className="space-y-4 p-4">
    <div className="space-y-1">
      <Badge variant="outline">{SUB_STATUS[submission.status]}</Badge>
      <h3 className="break-words text-xl font-semibold">{submission.payload.title || 'Untitled draft'}</h3>
      <p className="text-sm text-muted-foreground">{whyReview[submission.status]}</p>
      <p className="text-sm">{submission.source} submission from {submission.contact.name}{submission.contact.email && ' · ' + submission.contact.email}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {submission.payload.applyUrl && <Button variant="outline" size="sm" asChild>
        <a href={submission.payload.applyUrl} target="_blank" rel="noreferrer">View application source</a></Button>}
      {submission.previousSubmissionId && <Button variant="outline" size="sm" onClick={() => onPrevious(submission.previousSubmissionId!)}>Previous submission</Button>}
      {submission.jobId && can('job:read') && <Button variant="outline" size="sm" asChild><Link to={'/admin/jobs?q=' + encodeURIComponent(submission.payload.title)}>Find linked job</Link></Button>}
    </div>
    {submission.reviewer && submission.reviewedAt && <div className="rounded-md bg-muted p-3 text-sm">
      <p className="font-medium">{submission.reviewer} · {reviewTime(submission.reviewedAt)} IST</p>
      {submission.reviewNotes && <p className="whitespace-pre-wrap break-words">{submission.reviewNotes}</p>}
    </div>}
    <details open className="rounded-md border p-3"><summary className="font-medium">Submitted fields</summary>
      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        {Object.entries(submission.fields).map(([key, value]) => <div className={key === 'description' ? 'sm:col-span-2' : undefined} key={key}>
          <dt className="font-medium">{fieldName(key)}</dt><dd className="whitespace-pre-wrap break-words text-muted-foreground">{fieldValue(value)}</dd>
        </div>)}
      </dl>
    </details>
    <details className="rounded-md border p-3"><summary className="font-medium">Submitted changes ({submission.submittedChanges.length})</summary>
      {submission.submittedChanges.length ? <dl className="mt-3 space-y-3 text-sm">
        {submission.submittedChanges.map((change) => <div key={change.field}>
          <dt className="font-medium">{fieldName(change.field)}</dt>
          <dd className="whitespace-pre-wrap break-words"><span className="font-medium">Previous</span> {fieldValue(change.before)}</dd>
          <dd className="whitespace-pre-wrap break-words"><span className="font-medium">Current</span> {fieldValue(change.after)}</dd>
        </div>)}
      </dl> : <p className="mt-2 text-sm text-muted-foreground">No earlier version is available or the submitted fields match it.</p>}
    </details>
    <details className="rounded-md border p-3"><summary className="font-medium">Review history</summary>
      {submission.history.length ? <ol className="mt-3 space-y-2 text-sm">{submission.history.map((entry, index) => <li key={entry.at + index}>
        <p>{reviewTime(entry.at)} IST · {entry.actor} · {humanize(entry.action.replace('submission.', ''))}</p>
        {entry.reason && <p className="break-words text-muted-foreground">{entry.reason}</p>}
      </li>)}</ol> : <p className="mt-2 text-sm text-muted-foreground">No decisions recorded yet.</p>}
    </details>
    {(pending || approved) && can('submission:approve') && <div className="space-y-3">
      {pending && !submission.companyId && <JobCatalogPicker entity="companies" label="Company" initial={companyId}
        lookup={can('company:read')} onSelect={([id]) => setCompanyId(id ?? '')} />}
      {pending && <div className="flex flex-wrap gap-2">
        {submission.status === 'submitted' && <Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'start_review' })}>Start review</Button>}
        <Button disabled={decide.isPending || !/^[a-f0-9]{24}$/i.test(companyId)}
          onClick={() => decide.mutate({ decision: 'approve', companyId })}>Approve submission</Button>
      </div>}
      {(pending || employerCorrection) && <label className="grid gap-1 text-sm">{employerCorrection ? 'Reason shown to the employer' : 'Reason recorded in review history'}
        <Textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      </label>}
      <div className="flex flex-wrap gap-2">
        {employerCorrection && <Button variant="outline" disabled={decide.isPending || note.trim().length < 5}
          onClick={() => decide.mutate({ decision: 'request_changes', note })}>Request changes</Button>}
        {pending && <Button variant="outline" disabled={decide.isPending || note.trim().length < 5 || note.trim().length > 500}
          onClick={() => decide.mutate({ decision: 'reject', reason: note })}>Reject submission</Button>}
      </div>
    </div>}
    {approved && can('job:publish') && <Button disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'publish' })}>Publish approved job</Button>}
    <MutationFeedback error={decide.error} message={notice} />
  </div>;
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

function Reports({ companyOnly }: { companyOnly: boolean }) {
  const qc = useQueryClient();
  const { can } = useAdminPerms();
  const { params, page, setFilter } = useAdminFilters();
  const targetType = companyOnly ? 'Company' : params.get('targetType') === 'Job' ? 'Job' : params.get('targetType') === 'Article' ? 'Article' : undefined;
  const scope = companyOnly ? undefined : 'content';
  const summary = useQuery({ queryKey: ['admin', 'reports', 'summary', targetType, scope],
    queryFn: () => adminService.reportSummary({ targetType, scope }) });
  const moderators = useQuery({ queryKey: ['admin','moderators'], queryFn: adminService.reportModerators, enabled: can('report:update') });
  const [status, setStatus] = useState<Report['status'] | ''>('open');
  const list = useQuery({
    queryKey: ['admin', 'reports', status, targetType, scope, page],
    queryFn: () => adminService.reports({ status: status || undefined, targetType, scope, page, limit: 20 }),
  });
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{companyOnly
        ? 'Investigate issues readers report about public company profiles. The verification queue handles identity checks.'
        : 'Review reports about public jobs and articles.'}</p>
      <div className="flex flex-wrap items-center gap-3">
        {!companyOnly && <Select aria-label="Reported content type" className="w-auto" value={targetType ?? ''} onChange={(event) => setFilter('targetType', event.target.value)}>
          <option value="">Jobs and articles</option><option value="Job">Jobs</option><option value="Article">Articles</option>
        </Select>}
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
                <p className="text-sm">{r.assigneeName ? 'Assigned to ' + r.assigneeName : 'Unassigned'}</p>
                {!!r.history?.length && <details className="text-sm"><summary>Report history</summary><ol>{r.history.map((event, i) => <li className="py-1" key={i}>
                  {reviewTime(event.at)} IST · {event.reviewer ?? 'Staff'} · {humanize(event.action)} · {event.status}{event.note && ' · ' + event.note}
                </li>)}</ol></details>}
                <p className="whitespace-pre-wrap break-words text-sm"><strong>Reported evidence</strong><br />{r.details ?? 'The reporter did not include additional details.'}</p>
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
    mutationFn: (body: Parameters<typeof adminService.triageReport>[1]) => adminService.triageReport(report.id, { ...body, expectedUpdatedAt: report.updatedAt }),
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
