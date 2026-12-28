import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { AdminPagination, AdminSearchField, AdminTable, humanize, MutationFeedback, QueryContent, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { CompanyForm } from '@/components/admin/company-form';
import type { ManagedCompany } from '@/components/admin/company-form-fields';
import { JobCatalogPicker } from '@/components/admin/job-catalog-picker';
import { EmptyState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { formatDate } from '@/lib/format';
import type { AiCompanyResult } from '@/services/admin-ai.service';
import { workspaceService as api } from '@/services/admin-workspace.service';

export function CompaniesPage() {
  const { params, page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const verified = params.get('verified') ?? '';
  const featured = params.get('featured') ?? '';
  const archived = params.get('archived') === 'true';
  const q = params.get('q') ?? '';
  const qc = useQueryClient();
  const [restoring, setRestoring] = useState<ManagedCompany | null>(null);
  const restore = useMutation({
    mutationFn: (id: string) => api.write(`/companies/${id}/restore`, 'POST'),
    onSuccess: async () => { setRestoring(null); await qc.invalidateQueries({ queryKey: ['admin', 'company-directory'] }); },
  });
  const list = useQuery({ queryKey: ['admin', 'company-directory', page, q, verified, featured, archived], queryFn: () => api.list<ManagedCompany>('/companies', { q, page, verified: verified || undefined, featured: featured || undefined, archived }) });
  return <>
    <PageHeader title="Companies" description="Manage company profiles and verification." actions={<>
      {can('ai:extract_company') && can('company:update') && <Button variant="outline" asChild><Link to="/admin/companies/ai-import">AI Company Import</Link></Button>}
      {can('company:manage') && <Button asChild><Link to="/admin/companies/new">Add company</Link></Button>}
    </>} />
    <div className="mb-4 flex flex-wrap gap-3">
      <AdminSearchField label="Search companies" query={q} onChange={(value) => setFilter('q', value)} />
      <Select className="w-auto" aria-label="Company inventory" value={archived ? 'true' : ''} onChange={(event) => setFilter('archived', event.target.value)}>
        <option value="">Active profiles</option><option value="true">Archived profiles</option>
      </Select>
      <Select className="w-auto" aria-label="Verification" value={verified} onChange={(event) => setFilter('verified', event.target.value)}>
        <option value="">All companies</option><option value="true">Verified</option><option value="false">Unverified</option>
      </Select>
      <Select className="w-auto" aria-label="Featured placement" value={featured} onChange={(event) => setFilter('featured', event.target.value)}>
        <option value="">All placements</option><option value="true">Featured</option><option value="false">Standard</option>
      </Select>
    </div>
    {restoring && <Card className="mb-4 flex flex-wrap items-center gap-2 p-4" role="group" aria-label="Confirm company restore">
      <p className="text-sm">Restore {restoring.name} to the public company directory?</p>
      <Button size="sm" disabled={restore.isPending} onClick={() => restore.mutate(restoring.id)}>Confirm restore</Button>
      <Button size="sm" variant="ghost" disabled={restore.isPending} onClick={() => setRestoring(null)}>Cancel</Button>
    </Card>}
    <MutationFeedback error={restore.error} />
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Companies" rows={list.data.items} columns={[
        { name: 'Company', render: (row) => <><span className="font-medium">{row.name}</span>{row.isFeatured && <Badge className="ml-2" variant="secondary">Featured</Badge>}</> },
        { name: 'Type', render: (row) => humanize(row.type) },
        { name: 'Industry', render: (row) => row.industry ?? '—' },
        { name: 'Verification', render: (row) => <Badge variant={row.isVerified ? 'accent' : 'outline'}>{row.isVerified ? 'Verified' : 'Unverified'}</Badge> },
        { name: 'Open jobs', render: (row) => row.openJobs },
        { name: 'Published historically', render: (row) => row.historicalJobs ?? 0 },
        { name: 'Actions', render: (row) => row.archived ? can('company:manage') && <Button size="sm" variant="outline" onClick={() => { restore.reset(); setRestoring(row); }}>Restore</Button> : <div className="flex flex-wrap gap-2">
          {can('company:update') && <Button size="sm" variant="outline" asChild><Link to={`/admin/companies/${row.id}`}>Edit</Link></Button>}
          <Button size="sm" variant="ghost" asChild><Link to={`/companies/${row.slug}`}>Public profile</Link></Button>
        </div> },
      ]} />
      <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

export function CompanyEditorPage({ create = false, smartImport = false }: { create?: boolean; smartImport?: boolean }) {
  const { id } = useParams();
  const { can } = useAdminPerms();
  const [target, setTarget] = useState<{ id?: string; result: AiCompanyResult | null } | null>(null);
  const [selected, setSelected] = useState('');
  const companyId = target ? target.id : create ? undefined : id;
  const canEdit = can('company:read') && can('company:update');
  const row = useQuery({
    queryKey: ['admin', 'company-detail', companyId],
    queryFn: () => api.read<ManagedCompany>('/companies/' + companyId),
    enabled: Boolean(companyId),
  });
  const reviewExisting = smartImport && canEdit ? (nextId: string, result: AiCompanyResult | null) => {
    setTarget({ id: nextId, result });
    setSelected(nextId);
  } : undefined;
  const picker = (result: AiCompanyResult | null) => smartImport && canEdit && <Card className="max-w-4xl space-y-3 p-4 sm:p-6">
    <JobCatalogPicker entity="companies" label="Existing company (optional)" initial={selected} key={companyId ?? 'new'}
      onSelect={([id]) => setSelected(id ?? '')} />
    <Button type="button" variant="outline" disabled={!selected || selected === companyId}
      onClick={() => reviewExisting?.(selected, result)}>Open selected company</Button>
  </Card>;
  if (companyId) return <QueryContent query={row}>{row.data && <CompanyForm key={row.data.id} company={row.data} smartImport={smartImport}
    carriedResult={target?.result} onReviewCompany={reviewExisting} targetPicker={picker}
    onNewCompany={smartImport && can('company:manage') ? (result) => { setSelected(''); setTarget({ result }); } : undefined} />}</QueryContent>;
  if (!can('company:manage')) return <>
    <PageHeader title="AI Company Import" description="Choose an existing company to review." />
    {picker(null)}
  </>;
  return <CompanyForm key="new" smartImport={smartImport} carriedResult={target?.result}
    onReviewCompany={reviewExisting} targetPicker={picker} />;
}

interface Verification {
  id: string; name: string; slug: string; status: string; officialEmail: string | null; officialPhone: string | null;
  website: string | null; requestedAt: string | null; requestNote: string | null; note: string | null; reviewedAt: string | null; reviewer: string | null;
}

export function CompanyVerificationsPage() {
  const { params, page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const status = params.get('status') ?? 'requested';
  const list = useQuery({ queryKey: ['admin', 'company-verifications', status, page], queryFn: () => api.list<Verification>('/company-verifications', { status, page }) });
  return <>
    <PageHeader title="Company verification" description="Review employer-provided identity evidence before awarding a public company verification badge."
      actions={can('report:read') ? <Button variant="outline" asChild><Link to="/admin/review?tab=company-reports">Company reports</Link></Button> : undefined} />
    <Select aria-label="Review status" className="mb-4 w-auto" value={status} onChange={(event) => setFilter('status', event.target.value)}>
      <option value="requested">Pending requests</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
    </Select>
    <QueryContent query={list}>{list.data && (list.data.items.length ? <>
      <AdminTable title="Verification requests" rows={list.data.items} columns={[
        { name: 'Company', render: (row) => <><Link className="underline" to={'/companies/' + row.slug}>{row.name}</Link><p className="break-all text-muted-foreground">{row.website}</p></> },
        { name: 'Evidence', render: (row) => <><p className="break-all">{row.officialEmail ?? 'Email unavailable'}</p>
          {row.officialPhone && <p>{row.officialPhone}</p>}{row.requestNote && <p className="whitespace-pre-wrap break-words">{row.requestNote}</p>}</> },
        { name: 'Requested', render: (row) => row.requestedAt ? formatDate(row.requestedAt) : '—' },
        { name: 'Decision', render: (row) => row.status === 'requested' && can('company:manage') ? <VerificationDecision row={row} /> : <>
          <p>{row.status === 'requested' ? 'Awaiting review' : humanize(row.status)}</p>
          {row.reviewer && <p>{row.reviewer}{row.reviewedAt && ' · ' + formatDate(row.reviewedAt)}</p>}
          {row.note && <p className="whitespace-pre-wrap break-words">{row.note}</p>}
        </> },
      ]} />
      <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </> : <EmptyState title="No verification requests in this status" description="Identity checks submitted by company owners appear here." />)}</QueryContent>
  </>;
}

function VerificationDecision({ row }: { row: Verification }) {
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const qc = useQueryClient();
  const act = useMutation({ mutationFn: (note: string) => api.write(`/company-verifications/${row.id}/decision`, 'POST', { decision, note: note || null, requestedAt: row.requestedAt }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'company-verifications'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'company-directory'] }), qc.invalidateQueries({ queryKey: ['catalog'] }),
        qc.invalidateQueries({ queryKey: ['jobs'] })]);
    } });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    act.mutate(String(new FormData(event.currentTarget).get('note')).trim());
  }
  return <form onSubmit={submit} className="space-y-2">
    <Select aria-label={`Decision for ${row.name}`} value={decision} onChange={(event) => setDecision(event.target.value === 'reject' ? 'reject' : 'approve')}>
      <option value="approve">Approve</option><option value="reject">Reject</option>
    </Select>
    <Input name="note" aria-label="Decision note" placeholder="Decision note" required={decision === 'reject'} maxLength={1000} />
    <Button size="sm" disabled={act.isPending}>Confirm decision</Button>
    <MutationFeedback error={act.error} />
  </form>;
}
