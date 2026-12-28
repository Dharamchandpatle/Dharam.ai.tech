import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COMPANY_ROLE_PERMISSIONS, type CompanyPermission, type CompanyRole } from '@jobsetu/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { formatDate } from '@/lib/format';
import { catalogService } from '@/services/jobs.service';
import { ApiRequestError } from '@/services/api-client';
import { employerService, type CompanyProfile, type EmployerSubmission, type SubmissionInput, type SubmissionStatus } from '@/services/employer.service';

/** The permissions the signed-in person has in one company. Used to show or hide controls. The API checks each action. */
function useCompanyPerms(companyId: string) {
  const companies = useQuery({ queryKey: ['employer', 'companies'], queryFn: () => employerService.companies() });
  const mine = companies.data?.find((c) => c.companyId === companyId);
  const role = (mine?.role ?? 'hiring_manager') as CompanyRole;
  const perms = new Set<CompanyPermission>(mine ? COMPANY_ROLE_PERMISSIONS[role] : []);
  return { mine, can: (p: CompanyPermission) => perms.has(p), role };
}

const STATUS_LABEL: Record<SubmissionStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Under review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Rejected',
  expired: 'Expired',
};

const STATUS_VARIANT: Record<SubmissionStatus, 'outline' | 'accent' | 'destructive' | 'success' | 'secondary'> = {
  draft: 'outline',
  submitted: 'accent',
  under_review: 'accent',
  changes_requested: 'destructive',
  approved: 'success',
  published: 'success',
  rejected: 'destructive',
  expired: 'secondary',
};

function PageTitle({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

// ---------- entry: choose or create a company ----------

export function EmployerHomePage() {
  useDocumentTitle('Employer portal');
  const navigate = useNavigate();
  const { account } = useAuth();
  const qc = useQueryClient();
  const companies = useQuery({ queryKey: ['employer', 'companies'], queryFn: () => employerService.companies() });
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [dupe, setDupe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (confirmNotDuplicate: boolean) =>
      employerService.createCompany({ name: name.trim(), website: website.trim() || null, confirmNotDuplicate }),
    onSuccess: (company) => {
      void qc.invalidateQueries({ queryKey: ['employer'] });
      navigate(`/employer/${company.id}`);
    },
    onError: (err) => {
      setError(null);
      if (err instanceof ApiRequestError && err.status === 409 && err.details?.length) {
        setDupe(err.details.map((d) => d.message).join(' '));
        return;
      }
      setError(err instanceof ApiRequestError ? err.message : 'The company could not be created.');
    },
  });

  if (companies.isPending) return <p className="text-sm text-muted-foreground" role="status">Loading your companies…</p>;
  if (companies.isError) return <ErrorState error={companies.error} onRetry={() => companies.refetch()} />;
  const list = companies.data;
  if (list.length === 1) return <Navigate to={`/employer/${list[0]!.companyId}`} replace />;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section className="space-y-4">
        <PageTitle title="Your companies" description={account?.name ? `Signed in as ${account.name}.` : undefined} />
        {list.length === 0 ? (
          <EmptyState title="No company yet" description="Create your company on the right to start posting roles. Your listings are reviewed by DharamAiTech before they go live." />
        ) : (
          <ul className="space-y-3">
            {list.map((c) => (
              <li key={c.companyId}>
                <Link to={`/employer/${c.companyId}`} className="block rounded-xl border border-border bg-card p-4 hover:border-primary/40">
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {c.roleLabel} · {c.isVerified ? 'Verified company' : 'Not verified yet'}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Card className="h-fit">
        <CardContent className="space-y-4 p-5">
          <h2 className="font-semibold">Create a company</h2>
          <p className="text-sm text-muted-foreground">You become its owner. Verification by DharamAiTech is requested separately, from the company page.</p>
          <div className="space-y-2">
            <label htmlFor="co-name" className="text-sm font-medium">Company name</label>
            <Input id="co-name" value={name} onChange={(e) => { setName(e.target.value); setDupe(null); }} />
          </div>
          <div className="space-y-2">
            <label htmlFor="co-site" className="text-sm font-medium">Website (optional)</label>
            <Input id="co-site" type="url" placeholder="https://" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
          {dupe && (
            <div role="alert" className="space-y-2 rounded-md border border-accent/50 bg-accent-soft p-3 text-sm">
              <p>{dupe}</p>
              <p>If this is a different company, confirm below. Otherwise ask the existing company’s owner to add you.</p>
              <Button size="sm" variant="outline" onClick={() => create.mutate(true)} disabled={create.isPending}>
                This is a different company
              </Button>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" disabled={name.trim().length < 2 || create.isPending} onClick={() => create.mutate(false)}>
            {create.isPending ? 'Creating…' : 'Create company'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------- dashboard ----------

export function CompanyDashboardPage() {
  const { companyId = '' } = useParams();
  useDocumentTitle('Employer dashboard');
  const { can } = useCompanyPerms(companyId);
  const [days, setDays] = useState(30);
  const dash = useQuery({ queryKey: ['employer', companyId, 'dashboard', days], queryFn: () => employerService.dashboard(companyId, days), enabled: Boolean(companyId) && can('analytics:read') });
  if (!can('analytics:read') && companyId) return <EmptyState title="Dashboard not available for your role" description="Open Listings to see the roles you can work on." />;
  if (dash.isPending) return <p className="text-sm text-muted-foreground" role="status">Loading dashboard…</p>;
  if (dash.isError) return <ErrorState error={dash.error} onRetry={() => dash.refetch()} />;
  const d = dash.data;

  return (
    <>
      <PageTitle
        title="Dashboard"
        description="Counts come from your company’s own listings and applications."
        action={
          <Select aria-label="Period" className="w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </Select>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Pending approvals" value={d.pendingApprovals} hint="Waiting for DharamAiTech review" />
        <Stat label="Published openings" value={d.listings.published} />
        <Stat label="Rejected submissions" value={d.submissions.rejected} />
        <Stat label="Expired listings" value={d.listings.expired} />
        <Stat label="Changes requested" value={d.submissions.changesRequested} />
        <Stat label="Paused listings" value={d.listings.paused} />
        <Stat label="Job views" value={d.engagement.views} hint={`Last ${d.days} days`} />
        <Stat label="Official link clicks" value={d.engagement.applyClicks} hint="Left for your application page" />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{d.engagement.note}</p>
      <section className="mt-8 space-y-3" aria-labelledby="top-h">
        <h2 id="top-h" className="font-semibold">Most viewed listings</h2>
        {d.topListings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No listings yet.</p>
        ) : (
          <ul className="divide-y rounded-xl border border-border bg-card">
            {d.topListings.map((j) => (
              <li key={j.slug} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="font-medium">{j.title}</span>
                <span className="text-muted-foreground">{j.views} views · {j.applyClicks} link clicks · {j.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value.toLocaleString('en-IN')}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

// ---------- listings ----------

export function ListingsPage() {
  const { companyId = '' } = useParams();
  useDocumentTitle('Listings');
  const { can } = useCompanyPerms(companyId);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const page = Number(params.get('page') ?? 1) || 1;
  const [notice, setNotice] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['employer', companyId, 'submissions', status, page],
    queryFn: () => employerService.submissions(companyId, { page, limit: 20, status: status || undefined }),
    enabled: Boolean(companyId),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['employer', companyId] });

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'close' }) => employerService.listingAction(companyId, id, action),
    onSuccess: () => { setNotice('Listing updated.'); refresh(); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The listing could not be changed.'),
  });
  const dup = useMutation({
    mutationFn: (id: string) => employerService.duplicate(companyId, id),
    onSuccess: (copy) => { refresh(); navigate(`/employer/${companyId}/listings/${copy.id}`); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The listing could not be copied.'),
  });

  return (
    <>
      <PageTitle
        title="Listings"
        description="Drafts, reviews and live roles. Live listings are changed by copying them, editing the copy, and sending it for review."
        action={can('jobs:create') ? <Button asChild><Link to={`/employer/${companyId}/listings/new`}>New listing</Link></Button> : null}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label htmlFor="ls-status" className="text-sm text-muted-foreground">Show</label>
        <Select id="ls-status" className="w-auto" value={status} onChange={(e) => { const n = new URLSearchParams(); if (e.target.value) n.set('status', e.target.value); setParams(n, { replace: true }); }}>
          <option value="">All</option>
          {(Object.keys(STATUS_LABEL) as SubmissionStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </Select>
      </div>
      {notice && <p role="status" className="mb-4 rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>}
      {list.isPending && <p className="text-sm text-muted-foreground" role="status">Loading listings…</p>}
      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data && list.data.items.length === 0 && <EmptyState title="No listings here" description="Create a listing to send it to review." />}
      {list.data && list.data.items.length > 0 && (
        <ul className="space-y-3">
          {list.data.items.map((s) => (
            <li key={s.id}>
              <Card>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <Link to={`/employer/${companyId}/listings/${s.id}`} className="font-semibold text-primary hover:underline underline-offset-4">
                      {s.title || 'Untitled draft'}
                    </Link>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant={STATUS_VARIANT[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                      {s.listing?.status === 'draft' && <Badge variant="outline">Listing paused</Badge>}
                      {s.listing && ['closed', 'expired'].includes(s.listing.status) && <Badge variant="outline">Listing {s.listing.status}</Badge>}
                      Updated {formatDate(s.updatedAt)}
                      {s.deadline && <> · Closes {formatDate(s.deadline)}</>}
                    </p>
                    {s.reviewNotes && s.status === 'changes_requested' && (
                      <p className="text-sm">Reviewer asked: {s.reviewNotes}</p>
                    )}
                    {s.reviewNotes && s.status === 'rejected' && <p className="text-sm">Reason: {s.reviewNotes}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {s.listing?.status === 'published' && can('jobs:pause') && (
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: s.id, action: 'pause' })}>Pause</Button>
                    )}
                    {s.listing?.status === 'draft' && can('jobs:pause') && (
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: s.id, action: 'resume' })}>Resume</Button>
                    )}
                    {s.listing && ['published', 'draft', 'expired'].includes(s.listing.status) && can('jobs:close') && (
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: s.id, action: 'close' })}>Close</Button>
                    )}
                    {can('jobs:create') && (
                      <Button size="sm" variant="ghost" disabled={dup.isPending} onClick={() => dup.mutate(s.id)}>{s.status === 'rejected' ? 'Create corrected draft' : 'Duplicate'}</Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {list.data && list.data.pagination.totalPages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => { const n = new URLSearchParams(params); n.set('page', String(page - 1)); setParams(n, { replace: true }); }}>Previous</Button>
          <span className="text-muted-foreground">Page {page} of {list.data.pagination.totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= list.data.pagination.totalPages} onClick={() => { const n = new URLSearchParams(params); n.set('page', String(page + 1)); setParams(n, { replace: true }); }}>Next</Button>
        </nav>
      )}
    </>
  );
}

// ---------- listing editor ----------

const JOB_TYPES = ['full_time', 'part_time', 'internship', 'contract', 'apprenticeship', 'freelance'];
const WORK_MODES = ['onsite', 'remote', 'hybrid'];
const EXPERIENCE = ['fresher', 'entry', 'mid', 'senior', 'lead'];
const EDUCATION = ['10th', '12th', 'diploma', 'graduate', 'postgraduate', 'doctorate'];

function fromSubmission(s: EmployerSubmission | null): SubmissionInput {
  return {
    title: s?.title ?? '',
    description: s?.description ?? '',
    jobType: s?.jobType ?? 'full_time',
    workMode: s?.workMode ?? 'onsite',
    experienceLevel: s?.experienceLevel ?? 'fresher',
    categoryId: s?.categoryId ?? null,
    locationIds: s?.locationIds ?? [],
    skillIds: s?.skillIds ?? [],
    applyUrl: s?.applyUrl ?? null,
    applyEmail: s?.applyEmail ?? null,
    lastDateToApply: s?.deadline ?? null,
    experience: s?.experience ?? { min: 0, max: null },
    salary: s?.salary ?? { isDisclosed: false, min: null, max: null, period: 'year' },
    sector: s?.sector, educationLevels: s?.educationLevels, batches: s?.batches, preferredSkillIds: s?.preferredSkillIds,
    openings: s?.openings, eligibilityNotes: s?.eligibilityNotes, selectionProcess: s?.selectionProcess,
  };
}

export function ListingFormPage() {
  const { companyId = '', id } = useParams();
  const { can } = useCompanyPerms(companyId);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const editing = Boolean(id);
  useDocumentTitle(editing ? 'Edit listing' : 'New listing');
  const existing = useQuery({ queryKey: ['employer', companyId, 'submission', id], queryFn: () => employerService.submission(companyId, id!), enabled: editing && Boolean(companyId) });
  const categories = useQuery({ queryKey: ['catalog', 'categories'], queryFn: () => catalogService.categories(), staleTime: 300_000 });
  const locations = useQuery({ queryKey: ['catalog', 'locations'], queryFn: () => catalogService.locations(), staleTime: 300_000 });
  const skills = useQuery({ queryKey: ['catalog', 'skills'], queryFn: () => catalogService.skills(), staleTime: 300_000 });

  if (editing && existing.isPending) return <p className="text-sm text-muted-foreground" role="status">Loading listing…</p>;
  if (editing && existing.isError) return <ErrorState error={existing.error} onRetry={() => existing.refetch()} />;
  const sub = existing.data ?? null;
  const locked = sub ? !['draft', 'changes_requested'].includes(sub.status) : false;

  return (
    <ListingForm
      key={sub?.id ?? 'new'}
      companyId={companyId}
      sub={sub}
      locked={locked}
      canEdit={editing ? can('jobs:edit') : can('jobs:create')}
      canCopy={can('jobs:create')}
      categories={categories.data ?? []}
      locations={locations.data ?? []}
      skills={skills.data ?? []}
      onSaved={(saved) => {
        void qc.invalidateQueries({ queryKey: ['employer', companyId] });
        if (!editing) navigate(`/employer/${companyId}/listings/${saved.id}`, { replace: true });
      }}
    />
  );
}

function ListingForm({
  companyId,
  sub,
  locked,
  canEdit,
  canCopy,
  categories,
  locations,
  skills,
  onSaved,
}: {
  companyId: string;
  sub: EmployerSubmission | null;
  locked: boolean;
  canEdit: boolean;
  canCopy: boolean;
  categories: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  skills: { id: string; name: string }[];
  onSaved: (s: EmployerSubmission) => void;
}) {
  const [v, setV] = useState<SubmissionInput>(() => fromSubmission(sub));
  const [description, setDescription] = useState(sub?.description ?? '');
  const [draftId, setDraftId] = useState(sub?.id ?? '');
  const [skillFilter, setSkillFilter] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const initialDay = sub?.deadline ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(sub.deadline)) : '';
  const [deadlineDate, setDeadlineDate] = useState(initialDay);
  const disabled = locked || !canEdit;

  const navigate = useNavigate();
  const history = useQuery({ queryKey: ['employer', companyId, 'submission-history', sub?.id],
    queryFn: () => employerService.reviewHistory(companyId, sub!.id), enabled: Boolean(sub) });
  const copy = useMutation({ mutationFn: () => employerService.duplicate(companyId, sub!.id),
    onSuccess: (next) => navigate(`/employer/${companyId}/listings/${next.id}`),
    onError: (error) => setNotice(error instanceof ApiRequestError ? error.message : 'Could not copy this submission.') });
  async function writeDraft(payload: SubmissionInput) {
    const saved = draftId ? await employerService.updateSubmission(companyId, draftId, payload) : await employerService.createSubmission(companyId, payload);
    setDraftId(saved.id);
    return saved;
  }
  const save = useMutation({
    mutationFn: writeDraft,
    onSuccess: (saved) => { setProblems([]); setNotice('Draft saved.'); onSaved(saved); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The draft could not be saved.'),
  });
  const submit = useMutation({
    mutationFn: async () => {
      const saved = await writeDraft(body());
      return employerService.submitForReview(companyId, saved.id);
    },
    onSuccess: (s) => { setProblems([]); setNotice('Sent for review. DharamAiTech reviews every listing before it goes live.'); onSaved(s); },
    onError: (err) => {
      if (err instanceof ApiRequestError && err.details?.length) {
        setProblems(err.details.map((d) => d.message));
        setNotice(null);
      } else {
        setNotice(err instanceof ApiRequestError ? err.message : 'The listing could not be sent.');
      }
    },
  });

  function body(): SubmissionInput {
    const deadline = deadlineDate === initialDay ? sub?.deadline ?? null
      : deadlineDate ? new Date(`${deadlineDate}T23:59:59.999+05:30`).toISOString() : null;
    return { ...v, description, lastDateToApply: deadline };
  }

  const onSave = (e: FormEvent) => { e.preventDefault(); if (!disabled && !save.isPending && !submit.isPending) save.mutate(body()); };
  const toggle = (key: 'locationIds' | 'skillIds', id: string) =>
    setV((s) => ({ ...s, [key]: (s[key] ?? []).includes(id) ? (s[key] ?? []).filter((x) => x !== id) : [...(s[key] ?? []), id] }));
  const filteredSkills = skills.filter((s) => s.name.toLowerCase().includes(skillFilter.toLowerCase())).slice(0, 80);

  return (
    <div className="space-y-6">
      <PageTitle
        title={sub ? (v.title || 'Listing') : 'New listing'}
        description={sub?.status === 'approved' ? 'Approved and waiting for a staff member with publishing access.'
          : sub?.status === 'rejected' ? 'Review the decision and create a corrected draft if you want to submit again.'
          : locked ? 'View the job details as submitted.' : 'Save a draft and send it for review when the details are ready.'}
        action={sub && sub.status === 'published' ? <Badge variant="success">Published</Badge> : sub ? <Badge variant={STATUS_VARIANT[sub.status]}>{STATUS_LABEL[sub.status]}</Badge> : null}
      />
      {notice && <p role="status" className="rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>}
      {problems.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <p className="font-semibold text-destructive">Fix these before sending for review:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      )}
      {sub?.reviewNotes && (sub.status === 'changes_requested' || sub.status === 'rejected') && (
        <p className="rounded-md bg-secondary/60 px-4 py-3 text-sm"><strong>{sub.reviewer ?? 'Staff reviewer'}</strong>
          {sub.reviewedAt && ' · ' + formatDate(sub.reviewedAt)}<br />{sub.reviewNotes}</p>
      )}
      {sub?.previousSubmissionId && <Link className="text-sm underline" to={`/employer/${companyId}/listings/${sub.previousSubmissionId}`}>View previous submission</Link>}
      {sub?.status === 'rejected' && canCopy && <Button type="button" variant="outline" disabled={copy.isPending} onClick={() => copy.mutate()}>Create corrected draft</Button>}
      {sub && <details className="rounded-md border p-3 text-sm"><summary>Review history</summary>
        {history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} />
          : history.isPending ? <p role="status">Loading history…</p>
            : history.data?.length ? <ul className="mt-2 space-y-1">{history.data.map((entry, index) => <li key={entry.createdAt + index}>
              {formatDate(entry.createdAt)} · {entry.actor} · {entry.action.replace('submission.', '').replaceAll('_', ' ')}
              {entry.note && <p>{entry.note}</p>}
            </li>)}</ul> : <p className="mt-2">No review activity yet.</p>}
      </details>}

      <form onSubmit={onSave} className="grid gap-6 lg:grid-cols-[1fr_20rem]" aria-describedby="form-help">
        <div className="space-y-6">
          <Section title="Role">
            <Field label="Job title" htmlFor="f-title">
              <Input id="f-title" disabled={disabled} value={v.title ?? ''} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={150} />
            </Field>
            <Field label="Description" htmlFor="f-desc" hint="At least 50 characters. Describe the work, not the company’s marketing.">
              <Textarea id="f-desc" rows={8} disabled={disabled} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Employment type" htmlFor="f-type">
                <Select id="f-type" disabled={disabled} value={v.jobType ?? ''} onChange={(e) => setV({ ...v, jobType: e.target.value })}>
                  {JOB_TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
                </Select>
              </Field>
              <Field label="Work mode" htmlFor="f-mode">
                <Select id="f-mode" disabled={disabled} value={v.workMode ?? ''} onChange={(e) => setV({ ...v, workMode: e.target.value })}>
                  {WORK_MODES.map((t) => <option key={t} value={t}>{t}</option>)}
                </Select>
              </Field>
              <Field label="Experience level" htmlFor="f-level">
                <Select id="f-level" disabled={disabled} value={v.experienceLevel ?? ''} onChange={(e) => setV({ ...v, experienceLevel: e.target.value })}>
                  {EXPERIENCE.map((t) => <option key={t} value={t}>{t}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Category" htmlFor="f-cat">
              <Select id="f-cat" disabled={disabled} value={v.categoryId ?? ''} onChange={(e) => setV({ ...v, categoryId: e.target.value || null })}>
                <option value="">Choose a category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </Section>

          <Section title="Where and what">
            <fieldset disabled={disabled} className="space-y-2">
              <legend className="text-sm font-medium">Locations</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {locations.map((l) => (
                  <label key={l.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-primary" checked={(v.locationIds ?? []).includes(l.id)} onChange={() => toggle('locationIds', l.id)} />
                    {l.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset disabled={disabled} className="space-y-2">
              <legend className="text-sm font-medium">Required skills</legend>
              <Input aria-label="Search skills" placeholder="Search skills" value={skillFilter} onChange={(e) => setSkillFilter(e.target.value)} className="max-w-xs" />
              <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-3">
                {filteredSkills.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-primary" checked={(v.skillIds ?? []).includes(s.id)} onChange={() => toggle('skillIds', s.id)} />
                    {s.name}
                  </label>
                ))}
              </div>
            </fieldset>
          </Section>

          <Section title="Pay, eligibility and deadline">
            <fieldset disabled={disabled} className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={Boolean(v.salary?.isDisclosed)} onChange={(e) => setV({ ...v, salary: { isDisclosed: e.target.checked, min: v.salary?.min ?? null, max: v.salary?.max ?? null, period: v.salary?.period ?? 'year' } })} />
                Publish the salary
              </label>
              {v.salary?.isDisclosed && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Minimum (₹ a year)" htmlFor="f-min">
                    <Input id="f-min" type="number" min={0} value={v.salary.min ?? ''} onChange={(e) => setV({ ...v, salary: { ...v.salary!, min: e.target.value ? Number(e.target.value) : null } })} />
                  </Field>
                  <Field label="Maximum (₹ a year)" htmlFor="f-max">
                    <Input id="f-max" type="number" min={0} value={v.salary.max ?? ''} onChange={(e) => setV({ ...v, salary: { ...v.salary!, max: e.target.value ? Number(e.target.value) : null } })} />
                  </Field>
                </div>
              )}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Minimum experience (years)" htmlFor="f-exp">
                <Input id="f-exp" type="number" min={0} max={50} disabled={disabled} value={v.experience?.min ?? 0} onChange={(e) => setV({ ...v, experience: { min: Number(e.target.value), max: v.experience?.max ?? null } })} />
              </Field>
              <Field label="Application deadline" htmlFor="f-deadline">
                <Input id="f-deadline" type="date" disabled={disabled} value={deadlineDate} onChange={(e) => setDeadlineDate(e.target.value)} />
              </Field>
              <Field label="Openings" htmlFor="f-open">
                <Input id="f-open" type="number" min={1} disabled={disabled} value={v.openings ?? ''} onChange={(e) => setV({ ...v, openings: e.target.value ? Number(e.target.value) : null })} />
              </Field>
            </div>
            <fieldset disabled={disabled} className="space-y-2">
              <legend className="text-sm font-medium">Education accepted</legend>
              <div className="flex flex-wrap gap-3">
                {EDUCATION.map((e) => (
                  <label key={e} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={(v.educationLevels ?? []).includes(e)}
                      onChange={() => setV({ ...v, educationLevels: (v.educationLevels ?? []).includes(e) ? (v.educationLevels ?? []).filter((x) => x !== e) : [...(v.educationLevels ?? []), e] })}
                    />
                    {e}
                  </label>
                ))}
              </div>
            </fieldset>
          </Section>

          <Section title="How to apply">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Official application URL" htmlFor="f-url" hint="Use your own careers page. Candidates apply there.">
                <Input id="f-url" type="url" placeholder="https://" disabled={disabled} value={v.applyUrl ?? ''} onChange={(e) => setV({ ...v, applyUrl: e.target.value || null })} />
              </Field>
              <Field label="Or application email" htmlFor="f-email">
                <Input id="f-email" type="email" disabled={disabled} value={v.applyEmail ?? ''} onChange={(e) => setV({ ...v, applyEmail: e.target.value || null })} />
              </Field>
            </div>
          </Section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-40 lg:self-start">
          <Card>
            <CardContent className="space-y-3 p-4">
              <p id="form-help" className="text-sm text-muted-foreground">
                Saving keeps a draft. Sending for review locks the listing until DharamAiTech decides. Nothing goes live until it is approved.
              </p>
              {!disabled && (
                <>
                  <Button type="submit" variant="outline" className="w-full" disabled={save.isPending}>
                    {save.isPending ? 'Saving…' : 'Save draft'}
                  </Button>
                  <Button type="button" className="w-full" disabled={submit.isPending} onClick={() => submit.mutate()}>
                    {submit.isPending ? 'Sending…' : 'Send for review'}
                  </Button>
                </>
              )}
              {sub && (
                <Link to={`/employer/${companyId}/listings`} className="block text-center text-sm text-primary hover:underline underline-offset-4">Back to listings</Link>
              )}
            </CardContent>
          </Card>
        </aside>
      </form>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

// ---------- company and team ----------

export function CompanyPage() {
  const { companyId = '' } = useParams();
  useDocumentTitle('Company and team');
  const { can, mine } = useCompanyPerms(companyId);
  const profile = useQuery({ queryKey: ['employer', companyId, 'profile'], queryFn: () => employerService.company(companyId), enabled: Boolean(companyId) });
  if (profile.isPending) return <p className="text-sm text-muted-foreground" role="status">Loading company…</p>;
  if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;
  const c = profile.data;

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="space-y-8">
        <ProfileForm companyId={companyId} company={c} canEdit={can('profile:manage')} />
        {can('verification:request') && <VerificationForm companyId={companyId} company={c} />}
      </div>
      <div className="space-y-8">
        <TeamPanel companyId={companyId} canManage={can('members:manage')} isOwner={mine?.role === 'owner'} />
        {can('activity:read') && <ActivityPanel companyId={companyId} />}
      </div>
    </div>
  );
}

function ProfileForm({ companyId, company, canEdit }: { companyId: string; company: CompanyProfile; canEdit: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ industry: company.industry ?? '', website: company.website ?? '', headquarters: company.headquarters ?? '', description: company.description ?? '', logoUrl: company.logoUrl ?? '' });
  const [notice, setNotice] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      employerService.updateCompany(companyId, {
        industry: v.industry.trim() || null,
        website: v.website.trim() || null,
        headquarters: v.headquarters.trim() || null,
        description: v.description.trim() || null,
        logoUrl: v.logoUrl.trim() || null,
      }),
    onSuccess: () => { setNotice('Company profile saved.'); void qc.invalidateQueries({ queryKey: ['employer', companyId] }); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The profile could not be saved.'),
  });
  return (
    <Section title="Company profile">
      {notice && <p role="status" className="text-sm">{notice}</p>}
      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Industry" htmlFor="cp-ind"><Input id="cp-ind" value={v.industry} onChange={(e) => setV({ ...v, industry: e.target.value })} /></Field>
        <Field label="Website" htmlFor="cp-web"><Input id="cp-web" type="url" placeholder="https://" value={v.website} onChange={(e) => setV({ ...v, website: e.target.value })} /></Field>
        <Field label="Headquarters" htmlFor="cp-hq"><Input id="cp-hq" value={v.headquarters} onChange={(e) => setV({ ...v, headquarters: e.target.value })} /></Field>
        <Field label="Logo link (https)" htmlFor="cp-logo" hint="Paste a link to your logo image. Uploads arrive with the media service.">
          <Input id="cp-logo" placeholder="https://" value={v.logoUrl} onChange={(e) => setV({ ...v, logoUrl: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Description" htmlFor="cp-desc"><Textarea id="cp-desc" rows={5} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        </div>
      </fieldset>
      {canEdit && <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</Button>}
      <p className="text-sm text-muted-foreground">
        Verification: <strong>{company.isVerified ? 'verified by DharamAiTech' : company.verification.status === 'requested' ? 'requested, awaiting review' : company.verification.status === 'rejected' ? 'not approved' : 'not requested'}</strong>
      </p>
    </Section>
  );
}

function VerificationForm({ companyId, company }: { companyId: string; company: CompanyProfile }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState(company.verification.officialEmail ?? '');
  const [site, setSite] = useState(company.verification.requestedWebsite ?? company.website ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: () => employerService.requestVerification(companyId, { officialEmail: email.trim(), website: site.trim() }),
    onSuccess: () => { setNotice('Verification requested. DharamAiTech will review it.'); void qc.invalidateQueries({ queryKey: ['employer', companyId] }); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The request could not be sent.'),
  });
  if (company.isVerified) return null;
  if (company.verification.status === 'requested') return <Section title="Verify the company">
    <p className="text-sm text-muted-foreground">Your identity check is waiting for a staff decision.</p>
  </Section>;
  return (
    <Section title="Verify the company">
      {company.verification.decisionNote && <p className="rounded-md bg-muted p-3 text-sm">Why the last request was rejected: {company.verification.decisionNote}</p>}
      <p className="text-sm text-muted-foreground">Use an email address on your company’s own domain. Personal mail providers are not accepted.</p>
      <Field label="Official company email" htmlFor="vf-email"><Input id="vf-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Company website" htmlFor="vf-site"><Input id="vf-site" type="url" placeholder="https://" value={site} onChange={(e) => setSite(e.target.value)} /></Field>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      <Button onClick={() => request.mutate()} disabled={request.isPending || !email || !site}>Request verification</Button>
    </Section>
  );
}

function TeamPanel({ companyId, canManage, isOwner }: { companyId: string; canManage: boolean; isOwner: boolean }) {
  const qc = useQueryClient();
  const members = useQuery({ queryKey: ['employer', companyId, 'members'], queryFn: () => employerService.members(companyId) });
  const invites = useQuery({ queryKey: ['employer', companyId, 'invites'], queryFn: () => employerService.invites(companyId), enabled: canManage });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'recruiter' | 'hiring_manager'>('recruiter');
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['employer', companyId] });
  const invite = useMutation({
    mutationFn: () => employerService.invite(companyId, { email: email.trim(), role }),
    onSuccess: () => { setEmail(''); setNotice('Invitation sent. It expires in 7 days.'); refresh(); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The invitation could not be sent.'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => employerService.removeMember(companyId, id),
    onSuccess: () => { setNotice('Member removed.'); refresh(); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The member could not be removed.'),
  });
  const changeRole = useMutation({
    mutationFn: ({ id, to }: { id: string; to: 'owner' | 'recruiter' | 'hiring_manager' }) => employerService.changeMemberRole(companyId, id, to),
    onSuccess: () => { setNotice('Role updated.'); refresh(); },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The role could not be changed.'),
  });
  return (
    <Section title="Team">
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {members.isError && <ErrorState error={members.error} onRetry={() => members.refetch()} />}
      <ul className="divide-y rounded-lg border border-border">
        {members.data?.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
            <span><strong>{m.name}</strong> <span className="text-muted-foreground">{m.email}</span></span>
            <span className="flex items-center gap-2">
              {isOwner ? (
                <Select aria-label={`Role for ${m.name}`} className="h-8 w-auto text-sm" value={m.role} onChange={(e) => changeRole.mutate({ id: m.id, to: e.target.value as 'owner' | 'recruiter' | 'hiring_manager' })}>
                  <option value="owner">Company owner</option>
                  <option value="recruiter">Recruiter</option>
                  <option value="hiring_manager">Hiring manager</option>
                </Select>
              ) : (
                <Badge variant="outline">{m.roleLabel}</Badge>
              )}
              {canManage && <Button size="sm" variant="ghost" onClick={() => remove.mutate(m.id)}>Remove</Button>}
            </span>
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="space-y-3 rounded-lg border border-dashed border-border p-4">
          <h3 className="text-sm font-semibold">Invite a teammate</h3>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <Input aria-label="Invitee email" type="email" placeholder="name@company.example" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Select aria-label="Role" className="w-auto" value={role} onChange={(e) => setRole(e.target.value as 'recruiter' | 'hiring_manager')}>
              <option value="recruiter">Recruiter</option>
              <option value="hiring_manager">Hiring manager</option>
            </Select>
            <Button onClick={() => invite.mutate()} disabled={invite.isPending || !email.includes('@')}>Send invitation</Button>
          </div>
          {invites.data && invites.data.length > 0 && (
            <ul className="space-y-1 text-sm">
              {invites.data.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2">
                  <span>{i.email} · {i.roleLabel} · pending</span>
                  <Button size="sm" variant="ghost" onClick={() => employerService.revokeInvite(companyId, i.id).then(refresh)}>Revoke</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}

function ActivityPanel({ companyId }: { companyId: string }) {
  const log = useQuery({ queryKey: ['employer', companyId, 'activity'], queryFn: () => employerService.activity(companyId) });
  return (
    <Section title="Activity">
      {log.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {log.data?.items.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
      <ul className="space-y-2 text-sm">
        {log.data?.items.map((a) => (
          <li key={a.id} className="flex flex-wrap justify-between gap-2">
            <span>{a.action.replace(/[._]/g, ' ')}</span>
            <span className="text-muted-foreground">{a.actor} · {formatDate(a.createdAt)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ---------- invitation acceptance ----------

export function InviteAcceptPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { account, isLoading } = useAuth();
  const token = params.get('token') ?? '';
  useDocumentTitle('Accept invitation');
  const accept = useMutation({
    mutationFn: () => employerService.acceptInvite(token),
    onSuccess: (r) => navigate(`/employer/${r.companyId}`, { replace: true }),
  });
  if (isLoading) return <p className="text-sm text-muted-foreground" role="status">Loading…</p>;
  if (!account) return <Navigate to={`/login?type=employer&next=${encodeURIComponent(`/employer/invite?token=${encodeURIComponent(token)}`)}`} replace />;
  return (
    <div className="mx-auto max-w-md space-y-4 py-10">
      <h1 className="text-2xl font-semibold">Join the team</h1>
      <p className="text-sm text-muted-foreground">Accepting works only for the email address the invitation was sent to.</p>
      {!token && <p role="alert" className="text-sm text-destructive">This link is incomplete. Open the link from the invitation email.</p>}
      {accept.isError && <p role="alert" className="text-sm text-destructive">{accept.error instanceof ApiRequestError ? accept.error.message : 'The invitation could not be accepted.'}</p>}
      <Button onClick={() => accept.mutate()} disabled={!token || accept.isPending}>{accept.isPending ? 'Joining…' : 'Accept invitation'}</Button>
    </div>
  );
}

