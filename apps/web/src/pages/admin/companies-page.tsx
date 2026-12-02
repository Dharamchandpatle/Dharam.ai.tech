import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COMPANY_SIZES, COMPANY_TYPES, companyCreateSchema, companyUpdateSchema, type CompanyDTO } from '@jobsetu/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AdminPagination, AdminSearchField, AdminTable, humanize, MutationFeedback, QueryContent, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { MediaPicker } from '@/components/admin/media-picker';
import { useAdminToast } from '@/components/admin/admin-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { formatDate } from '@/lib/format';
import { ApiRequestError } from '@/services/api-client';
import { workspaceService as api } from '@/services/admin-workspace.service';

type ManagedCompany = CompanyDTO & { archived?: boolean; historicalJobs?: number; socialLinks?: { linkedin?: string | null; twitter?: string | null; officialProfile?: string | null } };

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
    <PageHeader title="Companies" description="Manage company profiles and verification." actions={can('company:manage') && <Button asChild><Link to="/admin/companies/new">Add company</Link></Button>} />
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

export function CompanyEditorPage({ create = false }: { create?: boolean }) {
  const { id } = useParams();
  const row = useQuery({ queryKey: ['admin', 'company-detail', id], queryFn: () => api.read<ManagedCompany>(`/companies/${id}`), enabled: !create && Boolean(id) });
  if (create) return <CompanyForm />;
  return <QueryContent query={row}>{row.data && <CompanyForm company={row.data} key={row.data.id} />}</QueryContent>;
}

function CompanyForm({ company }: { company?: ManagedCompany }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAdminPerms();
  const toast = useAdminToast();
  const [removed, setRemoved] = useState(false);
  const [logo, setLogo] = useState(company?.logoUrl ?? '');
  const [cover, setCover] = useState(company?.coverUrl ?? '');
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      const nullable = (field: string) => String(data.get(field) ?? '').trim() || null;
      const body = {
        name: nullable('name') ?? '', type: nullable('type'), website: nullable('website'), industry: nullable('industry'),
        headquarters: nullable('headquarters'), description: nullable('description'), logoUrl: nullable('logoUrl'),
        slug: nullable('slug') ?? undefined, size: nullable('size'), foundedYear: nullable('foundedYear') ? Number(nullable('foundedYear')) : null,
        careersUrl: nullable('careersUrl'), coverUrl: nullable('coverUrl'),
        officeLocations: String(data.get('officeLocations') ?? '').split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean),
        socialLinks: { linkedin: nullable('linkedin'), twitter: nullable('twitter'), officialProfile: nullable('officialProfile') },
        seo: { metaTitle: nullable('metaTitle'), metaDescription: nullable('metaDescription') },
        ...(can('company:manage') && { isVerified: data.has('verified'), isFeatured: data.has('featured') }),
        ...(data.has('confirmNotDuplicate') && { confirmNotDuplicate: true }),
      };
      const parsed = (company ? companyUpdateSchema : companyCreateSchema).safeParse(body);
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
      return api.write<ManagedCompany>(company ? `/companies/${company.id}` : '/companies', company ? 'PATCH' : 'POST', parsed.data);
    },
    onSuccess: async (data) => {
      qc.setQueryData(['admin', 'company-detail', data.id], data);
      await qc.invalidateQueries({ queryKey: ['admin', 'company-directory'] });
      toast(company ? 'Company changes saved.' : 'Company added.');
      if (!company) navigate('/admin/companies');
    },
  });
  const remove = useMutation({ mutationFn: () => api.write(`/companies/${company?.id}`, 'DELETE'), onSuccess: async () => {
    await qc.invalidateQueries({ queryKey: ['admin', 'company-directory'] }); navigate('/admin/companies');
  } });
  return <>
    <PageHeader title={company ? 'Edit company' : 'Add company'} actions={<Button asChild variant="outline"><Link to="/admin/companies">All companies</Link></Button>} />
    <Card className="max-w-4xl p-4 sm:p-6">
      <form onSubmit={(event) => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium">Company name<Input name="name" defaultValue={company?.name} required minLength={2} maxLength={120} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Profile URL slug<Input name="slug" defaultValue={company?.slug} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={160} placeholder="Generated from company name" /></label>
          <label className="grid gap-1.5 text-sm font-medium">Company type<Select name="type" defaultValue={company?.type ?? 'private'}>{COMPANY_TYPES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</Select></label>
          <label className="grid gap-1.5 text-sm font-medium">Website<Input name="website" type="url" defaultValue={company?.website ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Careers website<Input name="careersUrl" type="url" defaultValue={company?.careersUrl ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Industry<Input name="industry" maxLength={80} defaultValue={company?.industry ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Headquarters<Input name="headquarters" maxLength={120} defaultValue={company?.headquarters ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Company size<Select name="size" defaultValue={company?.size ?? ''}>
            <option value="">Unspecified</option>{COMPANY_SIZES.map((size) => <option value={size} key={size}>{size} employees</option>)}
          </Select></label>
          <label className="grid gap-1.5 text-sm font-medium">Founded year<Input type="number" name="foundedYear" min={1800} max={2100} defaultValue={company?.foundedYear ?? ''} /></label>
          <div>
            <label className="grid gap-1.5 text-sm font-medium">Logo URL<Input name="logoUrl" value={logo} onChange={(event) => setLogo(event.target.value)} /></label>
            <MediaPicker onSelect={setLogo} />
          </div>
          <div>
            <label className="grid gap-1.5 text-sm font-medium">Cover image URL<Input name="coverUrl" value={cover} onChange={(event) => setCover(event.target.value)} /></label>
            <MediaPicker onSelect={setCover} />
          </div>
          <label className="grid gap-1.5 text-sm font-medium">LinkedIn<Input type="url" name="linkedin" defaultValue={company?.socialLinks?.linkedin ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">X / Twitter<Input type="url" name="twitter" defaultValue={company?.socialLinks?.twitter ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Other official profile<Input type="url" name="officialProfile" defaultValue={company?.socialLinks?.officialProfile ?? ''} /></label>
          <label className="grid gap-1.5 text-sm font-medium">SEO title<Input name="metaTitle" maxLength={70} defaultValue={company?.seo?.metaTitle ?? ''} /></label>
        </div>
        <label className="grid gap-1.5 text-sm font-medium">SEO description<Textarea name="metaDescription" maxLength={170} rows={2} defaultValue={company?.seo?.metaDescription ?? ''} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Office locations (one per line)<Textarea name="officeLocations" rows={3} defaultValue={company?.officeLocations?.join('\n') ?? ''} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Description<Textarea name="description" rows={5} maxLength={5000} defaultValue={company?.description ?? ''} /></label>
        {can('company:manage') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="verified" defaultChecked={company?.isVerified} /> Verified identity</label>}
        {can('company:manage') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="featured" defaultChecked={company?.isFeatured} /> Feature on the homepage while hiring</label>}
        {save.error instanceof ApiRequestError && save.error.status === 409 && save.error.details?.length && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmNotDuplicate" /> I checked that this is a different company.</label>}
        <MutationFeedback error={save.error ?? remove.error} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={save.isPending || remove.isPending}>{save.isPending ? 'Saving…' : 'Save company'}</Button>
          {company && can('company:manage') && <Button type="button" variant="outline" onClick={() => setRemoved(!removed)}>Archive company</Button>}
        </div>
        {removed && <div className="space-y-2 rounded-lg border border-destructive/30 p-3" role="group" aria-label="Confirm company removal">
          <p className="text-sm">Archive this company profile? Close or unschedule its listings first.</p>
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>Confirm archive</Button>
        </div>}
      </form>
    </Card>
  </>;
}

interface Verification {
  id: string; name: string; status: string; officialEmail: string | null; website: string | null; requestedAt: string | null; note: string | null;
}

export function CompanyVerificationsPage() {
  const { params, page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const status = params.get('status') ?? 'requested';
  const list = useQuery({ queryKey: ['admin', 'company-verifications', status, page], queryFn: () => api.list<Verification>('/company-verifications', { status, page }) });
  return <>
    <PageHeader title="Company verification" description="Review requests submitted by employers." />
    <Select aria-label="Review status" className="mb-4 w-auto" value={status} onChange={(event) => setFilter('status', event.target.value)}>
      <option value="requested">Pending requests</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
    </Select>
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Verification requests" rows={list.data.items} columns={[
        { name: 'Company', render: (row) => <>{row.name}<p className="text-muted-foreground">{row.website}</p></> },
        { name: 'Official email', render: (row) => row.officialEmail ?? '—' },
        { name: 'Requested', render: (row) => row.requestedAt ? formatDate(row.requestedAt) : '—' },
        { name: 'Decision', render: (row) => row.status === 'requested' && can('company:manage') ? <VerificationDecision row={row} /> : row.note ?? row.status },
      ]} />
      <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

function VerificationDecision({ row }: { row: Verification }) {
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const qc = useQueryClient();
  const act = useMutation({ mutationFn: (note: string) => api.write(`/company-verifications/${row.id}/decision`, 'POST', { decision, note: note || null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'company-verifications'] }) });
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
