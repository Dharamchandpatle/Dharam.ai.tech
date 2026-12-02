import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminJobCreateSchema, EXPERIENCE_LEVELS, JOB_SECTORS, JOB_TYPES, WORK_MODES, type CompanyDTO } from '@jobsetu/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AdminSearchField, humanize, MutationFeedback } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { JobDetailFields, jobDetailFields } from '@/components/admin/job-detail-fields';
import { useAdminToast } from '@/components/admin/admin-toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { adminCatalogService, type CatalogEntity } from '@/services/admin-catalog.service';
import { workspaceService as api } from '@/services/admin-workspace.service';
import { useWebsitePreferences } from '@/hooks/use-site-settings';

export default function CreateJobPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAdminPerms();
  const toast = useAdminToast();
  const [companySearch, setCompanySearch] = useState('');
  const [timing, setTiming] = useState('draft');
  const [deadline, setDeadline] = useState<string>();
  const expiryDays = useWebsitePreferences()?.defaultExpiryDays;
  const suggestedDate = expiryDays ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + expiryDays * 86_400_000)) : '';
  const companies = useQuery({ queryKey: ['admin', 'job-company-options', companySearch], queryFn: () => api.list<CompanyDTO>('/companies', { q: companySearch, limit: 50 }), enabled: can('company:read') });
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      const value = (name: string) => String(data.get(name) ?? '').trim();
      const publishNow = timing === 'now';
      const publishAt = timing === 'schedule' && value('publishAt') ? `${value('publishAt')}:00+05:30` : null;
      const applyUrl = value('applyUrl') || null;
      const applyEmail = value('applyEmail') || null;
      if ((publishNow || publishAt) && !applyUrl && !applyEmail) throw new Error('Add an application URL or email before publishing.');
      if (publishAt && Date.parse(publishAt) <= Date.now()) throw new Error('Choose a future publishing time.');
      if (timing === 'schedule' && !publishAt) throw new Error('Choose a publishing time.');
      const payload = adminJobCreateSchema.safeParse({
        title: value('title'), companyId: value('companyId'), description: value('description'),
        jobType: value('jobType'), sector: value('sector'), experienceLevel: value('experienceLevel'), workMode: value('workMode'),
        categoryId: value('categoryId') || null, locationIds: data.getAll('locationIds').map(String), skillIds: data.getAll('skillIds').map(String),
        applyUrl, applyEmail, lastDateToApply: value('deadline') ? `${value('deadline')}T00:00:00+05:30` : null,
        publishAt, publishNow,
        ...jobDetailFields(data),
      });
      if (!payload.success) throw new Error(payload.error.issues[0]?.message);
      return api.write('/jobs', 'POST', payload.data);
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'jobs'] }), qc.invalidateQueries({ queryKey: ['admin', 'overview'] })]);
      toast(timing === 'schedule' ? 'Job scheduled.' : timing === 'now' ? 'Job published.' : 'Draft saved.');
      navigate(timing === 'schedule' ? '/admin/jobs?queue=scheduled' : timing === 'now' ? '/admin/jobs?status=published' : '/admin/jobs?status=draft');
    },
  });

  return <>
    <PageHeader title="Create job" actions={<Button variant="outline" asChild><Link to="/admin/jobs">All jobs</Link></Button>} />
    <Card className="max-w-5xl space-y-4 p-4 sm:p-6">
      {can('company:read') && <AdminSearchField label="Find a company" query={companySearch} onChange={setCompanySearch} />}
      <form onSubmit={(event) => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium">Job title<Input name="title" required minLength={3} maxLength={150} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Company
            {can('company:read') ? <Select name="companyId" aria-label="Company" required key={companySearch} disabled={companies.isPending}>
              <option value="">{companies.isPending ? 'Loading companies…' : 'Choose a company'}</option>
              {companies.data?.items.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </Select> : <Input name="companyId" required pattern="[a-fA-F0-9]{24}" placeholder="Company ID" />}
          </label>
        </div>
        {companies.isError && can('company:read') && <MutationFeedback error={companies.error} />}
        <label className="grid gap-1.5 text-sm font-medium">Description<Textarea name="description" required minLength={30} maxLength={20000} rows={7} /></label>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <JobOption label="Job type" name="jobType" options={JOB_TYPES} />
          <JobOption label="Work mode" name="workMode" options={WORK_MODES} />
          <JobOption label="Experience" name="experienceLevel" options={EXPERIENCE_LEVELS} />
          <JobOption label="Sector" name="sector" options={JOB_SECTORS} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {can('category:read') && <CatalogOption label="Category" name="categoryId" entity="categories" />}
          {can('location:read') && <CatalogOption label="Locations" name="locationIds" entity="locations" multiple />}
          {can('skill:read') && <CatalogOption label="Skills" name="skillIds" entity="skills" multiple />}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium">Application URL<Input name="applyUrl" type="url" placeholder="https://…" /></label>
          <label className="grid gap-1.5 text-sm font-medium">Application email<Input name="applyEmail" type="email" /></label>
          <label className="grid gap-1.5 text-sm font-medium">Application deadline (IST)<Input name="deadline" type="date" value={deadline ?? suggestedDate} onChange={(event) => setDeadline(event.target.value)} /></label>
          {can('job:publish') && <label className="grid gap-1.5 text-sm font-medium">Publish when<Select value={timing} onChange={(event) => setTiming(event.target.value)}>
            <option value="draft">Keep as draft</option><option value="now">Publish now</option><option value="schedule">Schedule</option>
          </Select></label>}
          {timing === 'schedule' && <label className="grid gap-1.5 text-sm font-medium">Publishing date and time (IST)<Input name="publishAt" type="datetime-local" required /></label>}
        </div>
        <JobDetailFields />
        <MutationFeedback error={save.error} />
        <Button disabled={save.isPending || (can('company:read') && !companies.data?.items.length)}>
          {save.isPending ? 'Saving…' : timing === 'now' ? 'Publish job' : timing === 'schedule' ? 'Schedule job' : 'Save draft'}
        </Button>
      </form>
    </Card>
  </>;
}

function JobOption({ label, name, options }: { label: string; name: string; options: readonly string[] }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}<Select name={name}>
    {options.map((option) => <option key={option} value={option}>{humanize(option)}</option>)}
  </Select></label>;
}

function CatalogOption({ label, name, entity, multiple }: { label: string; name: string; entity: CatalogEntity; multiple?: boolean }) {
  const [q, setQ] = useState('');
  const lookup = useQuery({ queryKey: ['admin', 'job-taxonomy-options', entity, q], queryFn: () => adminCatalogService.list(entity, { q, page: 1, limit: 50 }) });
  return <div className="space-y-1.5">
    <Input aria-label={`Filter ${label.toLowerCase()}`} placeholder={`Filter ${label.toLowerCase()}`} type="search" value={q} maxLength={80} onChange={(event) => setQ(event.target.value)} />
    <label className="grid gap-1.5 text-sm font-medium">{label}<Select name={name} multiple={multiple} className={multiple ? 'h-28' : undefined}>
      {!multiple && <option value="">None</option>}
      {lookup.data?.items.filter((row) => row.isActive !== false).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
    </Select></label>
    {lookup.isError && <MutationFeedback error={lookup.error} />}
  </div>;
}
