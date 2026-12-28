import { useMutation, useQueryClient } from '@tanstack/react-query';
import { adminJobCreateSchema, EXPERIENCE_LEVELS, EXPERIENCE_LEVEL_LABELS, JOB_SECTORS, JOB_TRANSITIONS, JOB_TYPES, WORK_MODES, type AdminJobCreateOutput, type AdminJobStatusInput, type JobStatus } from '@jobsetu/shared';
import { ExternalLinkIcon, SparklesIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { humanize, MutationFeedback } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { AiJobImportPanel } from '@/components/admin/ai-job-import-panel';
import type { imageJobProposal } from '@/components/admin/image-import-fields';
import { ImportRecordSheet, recordKinds, type ImportRecord } from '@/components/admin/import-record-sheet';
import { JobCatalogPicker, catalogFields, catalogGrants, selectedCatalogLabels, type JobCatalog, type JobCatalogChoice } from '@/components/admin/job-catalog-picker';
import { JobDeadlineFields, jobDeadlineUtc } from '@/components/admin/job-deadline-fields';
import { GraduationBatchPicker } from '@/components/admin/graduation-batch-picker';
import { JobSeoFields } from '@/components/admin/job-seo-fields';
import { JobDetailFields, jobDetailFields } from '@/components/admin/job-detail-fields';
import { fieldsToFormData, importerFields, initialJobFields, jobFieldLabels, jobFieldNames, readJobFields, type FieldState, type JobField, type JobFields } from '@/components/admin/job-form-draft';
import { useAdminToast } from '@/components/admin/admin-toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { useWebsitePreferences } from '@/hooks/use-site-settings';
import type { AiJobResult } from '@/services/admin-ai.service';
import { workspaceService as api } from '@/services/admin-workspace.service';

type Timing = 'draft' | 'now' | 'schedule';
export interface SavedJob { id: string; slug: string; title?: string; status: JobStatus; publishAt?: string | null }
interface ImageJobReview {
  proposal: ReturnType<typeof imageJobProposal>;
  recruitment?: boolean;
  saved?: SavedJob;
  onSaved: (job: SavedJob) => void;
  onEdit?: (field: JobField, value: JobFields[JobField]) => void;
  saveDraft?: (payload: AdminJobCreateOutput) => Promise<SavedJob>;
  publication?: boolean;
  missingRecords?: ImportRecord[];
}
interface Conflict { field: JobField; current: JobFields[JobField]; proposed: JobFields[JobField]; note: FieldState }
const noteLabels: Record<FieldState, string> = {
  extracted: 'Source-supported', inferred: 'Suggested · requires review', review: 'Requires review', missing: 'Missing required information', manual: 'Manually edited',
};
const sameValue = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const populated = (value: JobFields[JobField]) => Array.isArray(value) ? value.length > 0 : typeof value === 'boolean' ? value : Boolean(value.trim());

function jobPayload(data: FormData, timing: Timing, schedule: string) {
  const value = (name: string) => String(data.get(name) ?? '').trim();
  const publishNow = timing === 'now';
  const publishAt = timing === 'schedule' && schedule ? schedule + ':00+05:30' : null;
  const applyUrl = value('applyUrl') || null;
  const applyEmail = value('applyEmail') || null;
  const deadline = jobDeadlineUtc(value('deadline'), value('deadlineTime'));
  if ((publishNow || timing === 'schedule') && !applyUrl && !applyEmail) throw new Error('Add an application URL or email before publishing.');
  if (timing === 'schedule' && (!publishAt || !Number.isFinite(Date.parse(publishAt)) || Date.parse(publishAt) <= Date.now())) {
    throw new Error('Choose a future publishing time.');
  }
  if (deadline && (publishNow || publishAt) && Date.parse(deadline) <= (publishAt ? Date.parse(publishAt) : Date.now())) {
    throw new Error('The deadline must be after publication. Set a later deadline, clear it, or save as a draft.');
  }
  return {
    title: value('title'), companyId: value('companyId'), description: value('description'),
    jobType: value('jobType'), sector: value('sector') || undefined, experienceLevel: value('experienceLevel'), workMode: value('workMode'),
    categoryId: value('categoryId') || null, locationIds: data.getAll('locationIds').map(String), skillIds: data.getAll('skillIds').map(String),
    applyUrl, applyEmail, lastDateToApply: deadline,
    publishAt, publishNow, ...jobDetailFields(data),
  };
}

function buildPayload(data: FormData, timing: Timing, schedule: string) {
  const payload = adminJobCreateSchema.safeParse(jobPayload(data, timing, schedule));
  if (!payload.success) {
    const issue = payload.error.issues[0];
    const label = jobFieldLabels[issue?.path[0] as JobField];
    throw new Error([label, issue?.message].filter(Boolean).join(' · '));
  }
  return payload.data;
}

export const jobImportDraft = (fields: JobFields) => jobPayload(fieldsToFormData(fields), 'draft', '');

export default function CreateJobPage({ smartImport = false, imageReview }: { smartImport?: boolean; imageReview?: ImageJobReview }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can, jobReviewRequired } = useAdminPerms();
  const toast = useAdminToast();
  const [searchParams] = useSearchParams();
  const companyId = searchParams.get('companyId') ?? '';
  const selectedCompanyId = /^[a-f\d]{24}$/i.test(companyId) ? companyId : '';
  const canPublish = can('job:publish');
  const initial = useRef(imageReview?.proposal.values ?? { ...initialJobFields(smartImport), companyId: selectedCompanyId });
  const form = useRef<HTMLFormElement>(null);
  const manual = useRef(new Set<JobField>());
  const hintId = useId();
  const [showImporter, setShowImporter] = useState(smartImport);
  const [editor, setEditor] = useState({ revision: 0, values: initial.current });
  const [result, setResult] = useState<AiJobResult | null>(null);
  const [notes, setNotes] = useState<Partial<Record<JobField, FieldState>>>(imageReview?.proposal.notes ?? {});
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [record, setRecord] = useState<ImportRecord | null>(null);
  const [known, setKnown] = useState<Partial<Record<JobCatalog, JobCatalogChoice[]>>>({});
  const [preview, setPreview] = useState<{ fields: JobFields; companyName: string; locations: string[]; skills: string[] } | null>(null);
  const [schedule, setSchedule] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [saved, setSaved] = useState<SavedJob | null>(imageReview?.saved ?? null);
  const expiryDays = useWebsitePreferences()?.defaultExpiryDays;
  const suggestedDate = expiryDays && !smartImport && !imageReview
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + expiryDays * 86_400_000)) : '';
  const reviewMode = smartImport || showImporter || Boolean(result || imageReview);

  const invalidateJobs = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'jobs'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
    void qc.invalidateQueries({ queryKey: ['jobs'] });
  };
  const save = useMutation({
    mutationFn: async ({ data, timing }: { data: FormData; timing: Timing }) => {
      const payload = buildPayload(data, timing, schedule);
      const job = imageReview?.saveDraft ? await imageReview.saveDraft(payload) : await api.write<SavedJob>('/jobs', 'POST', payload);
      return { ...job, title: payload.title, publishAt: payload.publishAt };
    },
    onSuccess: (job) => {
      invalidateJobs();
      toast(job.status === 'published' ? 'Job published.' : job.publishAt ? 'Job scheduled.' : 'Draft saved.');
      if (reviewMode) setSaved(job);
      else navigate(job.publishAt ? '/admin/jobs?queue=scheduled' : '/admin/jobs?status=' + job.status);
      imageReview?.onSaved(job);
    },
  });
  const transition = useMutation({
    mutationFn: (input: AdminJobStatusInput) => api.write<SavedJob>('/jobs/' + saved?.id + '/status', 'POST', input),
    onSuccess: (job) => { setSaved(job); imageReview?.onSaved(job); invalidateJobs(); },
  });

  function markManual(field: JobField, value = snapshot()[field]) {
    manual.current.add(field);
    if (result || smartImport || imageReview) setNotes((current) => ({ ...current, [field]: 'manual' }));
    imageReview?.onEdit?.(field, value);
  }

  useEffect(() => {
    for (const control of Array.from(form.current?.elements ?? [])) {
      if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)) continue;
      const field = control.name as JobField;
      const note = notes[field];
      if (note) control.dataset.aiState = note;
      else delete control.dataset.aiState;
      const description = hintId + field;
      const references = (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id && id !== description);
      if (note) references.push(description);
      if (references.length) control.setAttribute('aria-describedby', references.join(' '));
      else control.removeAttribute('aria-describedby');
    }
  }, [editor.revision, hintId, notes]);

  function snapshot() {
    return form.current ? readJobFields(form.current) : editor.values;
  }

  function replaceFields(values: JobFields) {
    setEditor((current) => ({ revision: current.revision + 1, values }));
  }

  function applyExtraction(extraction: AiJobResult) {
    if (!form.current) return;
    const suggestions = importerFields(extraction);
    const values = snapshot();
    const statuses = { ...notes };
    const pending: Conflict[] = [];
    let changed = false;
    for (const field of jobFieldNames) {
      const proposed = suggestions.values[field];
      const note = suggestions.notes[field];
      if (proposed === undefined) {
        if (!manual.current.has(field) && note) statuses[field] = note;
        continue;
      }
      const current = values[field];
      if (sameValue(current, proposed)) {
        if (!manual.current.has(field)) statuses[field] = note ?? 'extracted';
        continue;
      }
      const untouchedDefault = sameValue(current, initial.current[field]) && !statuses[field];
      if (manual.current.has(field) || (populated(current) && !untouchedDefault)) {
        if (manual.current.has(field)) statuses[field] = 'manual';
        pending.push({ field, current, proposed, note: note ?? 'extracted' });
        continue;
      }
      Object.assign(values, { [field]: proposed });
      statuses[field] = note ?? 'extracted';
      changed = true;
    }
    setResult(extraction);
    setNotes(statuses);
    setConflicts(pending);
    if (changed) replaceFields(values);
  }

  function replaceConflicts() {
    const values = snapshot();
    const statuses = { ...notes };
    for (const conflict of conflicts) {
      if (!sameValue(values[conflict.field], conflict.current)) continue;
      Object.assign(values, { [conflict.field]: conflict.proposed });
      statuses[conflict.field] = conflict.note;
      manual.current.delete(conflict.field);
    }
    replaceFields(values);
    setNotes(statuses);
    setConflicts([]);
  }

  function chooseRecord(entity: JobCatalog, row: JobCatalogChoice) {
    const field = catalogFields[entity];
    const values = snapshot();
    const current = values[field];
    if (Array.isArray(current)) Object.assign(values, { [field]: [...new Set([...current, row.id])] });
    else Object.assign(values, { [field]: row.id });
    rememberRecords(entity, [row]);
    markManual(field, values[field]);
    replaceFields(values);
  }

  function rememberRecords(entity: JobCatalog, records: JobCatalogChoice[]) {
    setKnown((prior) => ({ ...prior, [entity]: [...new Map([...(prior[entity] ?? []), ...records].map((row) => [row.id, row])).values()] }));
  }

  function catalogSelection(entity: JobCatalog, ids: string[], records: JobCatalogChoice[]) {
    rememberRecords(entity, records);
    markManual(catalogFields[entity], entity === 'locations' || entity === 'skills' ? ids : ids[0] ?? '');
  }

  function choices(entity: JobCatalog): JobCatalogChoice[] {
    const matches = result?.matches;
    const suggestions = entity === 'companies' ? matches?.company.candidates : entity === 'categories' ? matches?.category.candidates
      : entity === 'skills' ? matches?.skills.flatMap((entry) => entry.candidates) : matches?.locations.flatMap((entry) => entry.candidates);
    return [...(suggestions ?? []), ...(imageReview?.proposal.suggestions[entity] ?? []), ...(known[entity] ?? [])];
  }

  function showPreview() {
    const fields = snapshot();
    const labels = (name: string) => selectedCatalogLabels(form.current, name);
    const companyName = labels('companyId')[0];
    setPreview({ fields, companyName: companyName?.trim() || choices('companies').find((row) => row.id === fields.companyId)?.name || '',
      locations: labels('locationIds'), skills: labels('skillIds') });
  }

  function submitTransition(action: AdminJobStatusInput['action']) {
    if (action === 'schedule') {
      if (!schedule || Date.parse(schedule + ':00+05:30') <= Date.now()) {
        setScheduling(true);
        return;
      }
      transition.mutate({ action, publishAt: schedule + ':00+05:30' });
    } else transition.mutate({ action });
  }

  const canOfferPublication = canPublish && !jobReviewRequired && !imageReview;
  const requiresReview = jobReviewRequired || Boolean(imageReview);
  const savedAction = (action: AdminJobStatusInput['action']) => saved
    && imageReview?.publication !== false
    && JOB_TRANSITIONS[action].from.includes(saved.status) && can(JOB_TRANSITIONS[action].permission)
    && (!requiresReview || !['publish', 'schedule'].includes(action) || saved.status === 'approved');
  const dateValue = editor.values.deadline || (editor.revision === 0 ? suggestedDate : '');
  const scheduleField = <label className="grid max-w-sm gap-1.5 text-sm font-medium">Publishing date and time (IST)
    <Input aria-label="Publishing date and time (IST)" type="datetime-local" value={schedule} onChange={(event) => setSchedule(event.target.value)} />
  </label>;
  return <>
    {!imageReview && <PageHeader title={smartImport ? 'AI Smart Import' : 'Create job'}
      description={smartImport ? 'Turn a hiring post into a job draft for staff review.' : undefined}
      actions={<>
        {!smartImport && can('ai:extract_job') && !saved && <Button variant="outline" onClick={() => setShowImporter((visible) => !visible)} aria-expanded={showImporter}>
          <SparklesIcon /> {showImporter ? 'Hide AI Auto-Fill' : 'AI Auto-Fill'}
        </Button>}
        {can('job:read') && <Button variant="outline" asChild><Link to="/admin/jobs">All jobs</Link></Button>}
      </>} />}
    <div className="max-w-5xl min-w-0 space-y-5">
      {showImporter && !saved && <AiJobImportPanel result={result} onExtract={applyExtraction} onPick={chooseRecord} onCreate={setRecord}
        initialCompanyId={selectedCompanyId}
        disabled={save.isPending} onReset={() => { setResult(null); setNotes({}); setConflicts([]); }} />}
      {!saved && <form ref={form} key={editor.revision} className="space-y-5" onChange={(event) => {
        const target: EventTarget = event.target;
        if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)
          && jobFieldNames.includes(target.name as JobField)
          && !['deadline', 'deadlineTime', 'companyId', 'metaTitle', 'metaDescription', 'socialImage'].includes(target.name)) markManual(target.name as JobField);
      }} onSubmit={(event) => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const action = submitter instanceof HTMLButtonElement ? submitter.dataset.timing : null;
        const timing = !imageReview && (action === 'now' || action === 'schedule') ? action : 'draft';
        if (!save.isPending && imageReview?.publication !== false) save.mutate({ data: new FormData(event.currentTarget), timing });
      }}>
        <Card className="space-y-4 p-4 sm:p-6">
          {reviewMode && <>
            <h2 className="font-semibold">{imageReview ? 'Review and edit the job' : 'Step 3 · Review and edit the job'}</h2>
            {Object.keys(notes).length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Field highlight legend">
              {Object.entries(noteLabels).map(([state, label]) => <span key={state} className="ai-review-legend" data-ai-state={state}>{label}</span>)}
            </div>}
          </>}
          {Object.entries(notes).map(([name, note]) => <span className="sr-only" key={name} id={hintId + name}>{noteLabels[note]}</span>)}
          <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
            <div className="grid items-end gap-4 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">Job title<Input name="title" required minLength={3} maxLength={150} defaultValue={editor.values.title} /></label>
              <JobCatalogPicker entity="companies" label="Company" name="companyId" required initial={editor.values.companyId}
                lookup={can(catalogGrants.companies)} suggestions={choices('companies')}
                onSelect={(ids, records) => catalogSelection('companies', ids, records)}
                onCreate={can(recordKinds.companies.permission) ? setRecord : undefined} />
            </div>
            <div className="grid gap-1.5 text-sm font-medium">
              <label htmlFor={hintId + 'job-description'}>Description</label>
              <Textarea id={hintId + 'job-description'} name="description" required minLength={30} maxLength={20000} rows={7}
                defaultValue={editor.values.description} />
            </div>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <JobOption label="Job type" name="jobType" initial={editor.values.jobType} options={JOB_TYPES} />
              <JobOption label="Work mode" name="workMode" initial={editor.values.workMode} options={WORK_MODES} />
              <JobOption label="Experience level" name="experienceLevel" initial={editor.values.experienceLevel} options={EXPERIENCE_LEVELS} labels={EXPERIENCE_LEVEL_LABELS} />
              <JobOption label="Sector" name="sector" initial={editor.values.sector} options={JOB_SECTORS} />
            </div>
            <div className="grid min-w-0 gap-4 sm:grid-cols-3">
              {([['categories', 'Category'], ['locations', 'Locations'], ['skills', 'Skills']] as const).map(([entity, label]) =>
                (can(catalogGrants[entity]) || can(recordKinds[entity].permission) || choices(entity).length > 0 || populated(editor.values[catalogFields[entity]])) &&
                  <JobCatalogPicker key={entity} entity={entity} label={label}
                  name={catalogFields[entity]} multiple={entity !== 'categories'} initial={editor.values[catalogFields[entity]]}
                  lookup={can(catalogGrants[entity])} suggestions={choices(entity)}
                  onSelect={(ids, records) => catalogSelection(entity, ids, records)}
                  onCreate={can(recordKinds[entity].permission) ? setRecord : undefined} />)}
            </div>
            <GraduationBatchPicker initial={editor.values.batches.map(Number)} onEdit={(values) => markManual('batches', values)} />
            {!!imageReview?.missingRecords?.length && <div className="flex flex-wrap gap-2">
              {imageReview.missingRecords.map((entry) => <Button key={entry.entity + entry.name} type="button" size="sm" variant="outline"
                onClick={() => setRecord(entry)}>Add {entry.name}</Button>)}
            </div>}
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium">Application URL<Input name="applyUrl" type="url" placeholder="https://…" defaultValue={editor.values.applyUrl} /></label>
              <label className="grid gap-1.5 text-sm font-medium">Application email<Input name="applyEmail" type="email" defaultValue={editor.values.applyEmail} /></label>
            </div>
            <JobDeadlineFields initialDate={dateValue} initialTime={editor.values.deadlineTime} onEdit={(field, value) => {
              manual.current.add('deadline');
              manual.current.add('deadlineTime');
              markManual(field, value);
            }} />
            <JobDetailFields detail={jobDetailFields(fieldsToFormData(editor.values))} recruitment={imageReview?.recruitment} />
            <JobSeoFields detail={jobDetailFields(fieldsToFormData(editor.values))} onEdit={markManual} />
          </fieldset>
        </Card>
        <Card className="space-y-4 p-4 sm:p-6">
          <h2 className="font-semibold">{imageReview?.publication === false ? 'Preview' : imageReview ? 'Preview and save a draft' : reviewMode ? 'Step 4 · Preview and publish' : 'Save and publish'}</h2>
          {requiresReview && <p className="text-sm text-muted-foreground">Save a draft and submit it for review before publishing or scheduling.</p>}
          <MutationFeedback error={save.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={showPreview} disabled={save.isPending}>Preview job</Button>
            {imageReview?.publication !== false && <Button type="submit" loading={save.isPending && save.variables?.timing === 'draft'}
              variant={canOfferPublication ? 'outline' : 'default'} disabled={save.isPending}>Save as draft</Button>}
            {canOfferPublication && <>
              <Button type="submit" loading={save.isPending && save.variables?.timing === 'now'} disabled={save.isPending} data-timing="now">Publish now</Button>
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setScheduling((value) => !value)} aria-expanded={scheduling}>Schedule publication</Button>
            </>}
          </div>
          {scheduling && canOfferPublication && <div className="flex flex-wrap items-end gap-3">
            {scheduleField}
            <Button type="submit" loading={save.isPending && save.variables?.timing === 'schedule'} disabled={save.isPending || !schedule} data-timing="schedule">Confirm schedule</Button>
          </div>}
        </Card>
      </form>}
      {saved && <Card className="space-y-4 p-4 sm:p-6" aria-live="polite">
        <h2 className="text-lg font-semibold">{saved.status === 'published' ? 'Job published' : saved.publishAt ? 'Job scheduled' : saved.status === 'pending_review' ? 'Job submitted for review' : saved.status === 'approved' ? 'Job approved' : 'Draft saved'}</h2>
        {saved.status === 'published' && <div className="space-y-2">
          <p className="break-all text-sm">{window.location.origin + '/jobs/' + saved.slug}</p>
          <Button asChild><Link to={'/jobs/' + saved.slug}>View published job <ExternalLinkIcon /></Link></Button>
        </div>}
        {saved.publishAt && <p className="text-sm text-muted-foreground">Scheduled for {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(saved.publishAt))} IST.</p>}
        <MutationFeedback error={transition.error} />
        {!saved.publishAt && <div className="flex flex-wrap gap-2">
          {savedAction('submit_for_review') && <Button type="button" disabled={transition.isPending} onClick={() => submitTransition('submit_for_review')}>Submit for review</Button>}
          {savedAction('approve') && <Button type="button" disabled={transition.isPending} onClick={() => submitTransition('approve')}>Approve job</Button>}
          {savedAction('publish') && <Button type="button" disabled={transition.isPending} onClick={() => submitTransition('publish')}>Publish now</Button>}
          {savedAction('schedule') && <Button type="button" variant="outline" onClick={() => setScheduling((value) => !value)}>Schedule publication</Button>}
        </div>}
        {scheduling && !saved.publishAt && savedAction('schedule') && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          submitTransition('schedule');
        }}>{scheduleField}<Button disabled={transition.isPending || !schedule || Date.parse(schedule + ':00+05:30') <= Date.now()}>Confirm schedule</Button></form>}
        {can('job:read') && <Button asChild variant="outline"><Link to={'/admin/jobs?q=' + encodeURIComponent(saved.title ?? saved.slug)}>Find this job in Admin</Link></Button>}
      </Card>}
    </div>
    {record && <ImportRecordSheet record={record} onClose={() => setRecord(null)} onCreated={(choice) => {
      chooseRecord(record.entity, choice); setRecord(null);
    }} />}
    <Sheet open={conflicts.length > 0} onOpenChange={(open) => { if (!open) setConflicts([]); }}>
      <SheetContent title="Review before overwriting" side="right" className="admin-workspace max-w-md text-foreground">
        <div className="space-y-4 p-4">
          <p className="text-sm text-muted-foreground">The new extraction differs from values already in the form. Your current values are selected by default.</p>
          <ul className="list-disc space-y-1 pl-5 text-sm">{conflicts.map(({ field }) => <li key={field}>{jobFieldLabels[field]}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setConflicts([])}>Keep current values</Button>
            <Button type="button" variant="outline" onClick={replaceConflicts}>Replace listed fields</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
    <Sheet open={Boolean(preview)} onOpenChange={(open) => { if (!open) setPreview(null); }}>
      <SheetContent title="Job preview" side="right" className="admin-workspace max-w-xl text-foreground">
        {preview && <article className="min-w-0 space-y-5 p-4 sm:p-6">
          <header className="space-y-2">
            <p className="text-sm text-muted-foreground">Unsaved job preview</p>
            <h3 className="break-words text-2xl font-semibold">{preview.fields.title || 'Untitled job'}</h3>
            {preview.companyName && <p className="break-words">{preview.companyName}</p>}
            <p className="text-sm text-muted-foreground">{[preview.fields.jobType, preview.fields.workMode, preview.fields.experienceLevel].filter(Boolean).map(humanize).join(' · ')}</p>
          </header>
          {preview.locations.length > 0 && <p className="break-words text-sm">Locations · {preview.locations.join(', ')}</p>}
          {preview.skills.length > 0 && <p className="break-words text-sm">Skills · {preview.skills.join(', ')}</p>}
          {(['description', 'responsibilities', 'requirements', 'qualifications', 'benefits'] as const).map((field) => preview.fields[field] &&
            <section key={field}><h4 className="mb-1 font-semibold">{jobFieldLabels[field]}</h4>
              <p className="whitespace-pre-wrap break-words text-sm">{preview.fields[field]}</p>
            </section>)}
          {preview.fields.discloseSalary && (preview.fields.salaryMin || preview.fields.salaryMax) && <p className="text-sm">
            Pay · {preview.fields.currency} {[preview.fields.salaryMin, preview.fields.salaryMax].filter(Boolean).join(' – ')} / {humanize(preview.fields.period)}
          </p>}
          {(preview.fields.applyUrl || preview.fields.applyEmail) && <p className="break-all text-sm">Application · {preview.fields.applyUrl || preview.fields.applyEmail}</p>}
          {preview.fields.deadline && <p className="text-sm">Application deadline · {preview.fields.deadline}
            {preview.fields.deadlineTime ? ' ' + preview.fields.deadlineTime + ' IST' : ''}
          </p>}
          <Button type="button" variant="outline" onClick={() => setPreview(null)}>Back to editing</Button>
        </article>}
      </SheetContent>
    </Sheet>
  </>;
}

function JobOption({ label, name, initial, options, labels }: { label: string; name: string; initial: string; options: readonly string[]; labels?: Record<string, string> }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}
    <Select name={name} defaultValue={initial} aria-label={label} required={name !== 'sector'}>
      <option value="">{name === 'sector' ? 'Use platform default' : 'Choose an option'}</option>
      {options.map((option) => <option key={option} value={option}>{labels?.[option] ?? humanize(option)}</option>)}
    </Select>
  </label>;
}
