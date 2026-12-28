import { useMutation, useQueryClient } from '@tanstack/react-query';
import { COMPANY_SIZES, COMPANY_TYPES, mediaLinkSchema, type AiImportCompanyDraft } from '@jobsetu/shared';
import { SparklesIcon } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent, type ComponentProps, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { CompanyCover } from '@/components/companies/company-cover';
import { mediaUrl } from '@/lib/media';
import type { AiCompanyResult } from '@/services/admin-ai.service';
import { workspaceService as api } from '@/services/admin-workspace.service';
import { ApiRequestError } from '@/services/api-client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { humanize, MutationFeedback } from './admin-data';
import { PageHeader } from './admin-shell';
import { useAdminToast } from './admin-toast';
import { AiCompanyImportPanel } from './ai-company-import-panel';
import {
  companyDraft, companyFieldLabels, companyWriteInput, mergeCompanyProposal,
  type CompanyConflict, type CompanyDraft, type CompanyField, type CompanyFieldState, type CompanyNotes, type ManagedCompany,
} from './company-form-fields';
import { MediaPicker } from './media-picker';
import { editableCompanyDraft, type imageCompanyProposal } from './image-import-fields';

const noteLabels: Record<CompanyFieldState, string> = {
  extracted: 'Source-supported', review: 'Requires review', missing: 'Missing required information',
  inferred: 'SEO suggestion', manual: 'Manually edited',
};

export function CompanyForm({ company, smartImport, carriedResult = null, onReviewCompany, onNewCompany, targetPicker, imageReview }: {
  company?: ManagedCompany;
  smartImport?: boolean;
  carriedResult?: AiCompanyResult | null;
  onReviewCompany?: (id: string, result: AiCompanyResult) => void;
  onNewCompany?: (result: AiCompanyResult | null) => void;
  targetPicker?: (result: AiCompanyResult | null) => ReactNode;
  imageReview?: {
    proposal: ReturnType<typeof imageCompanyProposal>;
    saveDraft: (draft: AiImportCompanyDraft) => Promise<void>;
    saved?: Pick<ManagedCompany, 'id' | 'slug'>;
    onSaved: (data: Pick<ManagedCompany, 'id' | 'slug'>) => void;
    onEdit?: (field: CompanyField, value: string) => void;
    publish?: (body: ReturnType<typeof companyWriteInput>) => Promise<Pick<ManagedCompany, 'id' | 'slug'>>;
    publication?: boolean;
  };
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAdminPerms();
  const toast = useAdminToast();
  const hintId = useId();
  const form = useRef<HTMLFormElement>(null);
  const canManage = can('company:manage');
  const canExtract = can('ai:extract_company') && (company ? can('company:update') && can('company:read') : canManage);
  const [initial] = useState(() => {
    if (imageReview) return { ...imageReview.proposal, conflicts: [] };
    const values = companyDraft(company);
    return carriedResult ? mergeCompanyProposal(values, carriedResult) : { values, notes: {}, conflicts: [] };
  });
  const [baseline, setBaseline] = useState(company);
  const [values, setValues] = useState<CompanyDraft>(initial.values);
  const [notes, setNotes] = useState<CompanyNotes>(initial.notes);
  const [conflicts, setConflicts] = useState<CompanyConflict[]>(initial.conflicts);
  const [manual, setManual] = useState(() => new Set<CompanyField>());
  const [result, setResult] = useState(carriedResult);
  const [showAi, setShowAi] = useState(Boolean(smartImport || carriedResult));
  const [preview, setPreview] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const uploadingMedia = uploadingLogo || uploadingCover;
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState<Pick<ManagedCompany, 'id' | 'slug'> | null>(imageReview?.saved ?? null);
  const [confirmPublication, setConfirmPublication] = useState(false);
  const created = Boolean(saved && !company);
  const save = useMutation({
    mutationFn: async () => {
      const body = companyWriteInput(values, baseline, canManage && !imageReview, confirm);
      if (imageReview?.publish) return { data: await imageReview.publish(body) };
      const data = await api.write<ManagedCompany>(company ? `/companies/${company.id}` : '/companies', company ? 'PATCH' : 'POST', body);
      return { data, profile: data };
    },
    onSuccess: async ({ data, profile }) => {
      if (company && profile) setBaseline({ ...profile, socialLinks: { linkedin: values.linkedin, twitter: values.twitter, officialProfile: values.officialProfile } });
      if (showAi || smartImport || result || imageReview) setSaved(data);
      imageReview?.onSaved(data);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin', 'company-directory'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'company-detail', data.id] }),
        qc.invalidateQueries({ queryKey: ['admin', 'job-picker', 'companies'] }),
        qc.invalidateQueries({ queryKey: ['catalog', 'companies'] }),
        qc.invalidateQueries({ queryKey: ['catalog', 'company'] }),
        qc.invalidateQueries({ queryKey: ['jobs'] }),
      ]);
      toast(company ? 'Company changes saved.' : 'Company added.');
      if (!company && !showAi && !smartImport && !result && !imageReview) navigate('/admin/companies');
    },
  });
  const saveReviewDraft = useMutation({
    mutationFn: async () => imageReview?.saveDraft(editableCompanyDraft(values)),
    onSuccess: () => toast('Company review draft saved.'),
  });
  const remove = useMutation({
    mutationFn: () => api.write(`/companies/${company?.id}`, 'DELETE'),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'company-directory'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'job-picker', 'companies'] })]);
      navigate('/admin/companies');
    },
  });

  function edit(field: CompanyField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setManual((current) => new Set(current).add(field));
    if (result || imageReview) setNotes((current) => ({ ...current, [field]: 'manual' }));
    imageReview?.onEdit?.(field, value);
    setConfirmPublication(false);
    setConflicts((current) => current.filter((conflict) => conflict.field !== field));
    setSaved(null);
    if (['name', 'website', 'slug'].includes(field)) setConfirm(false);
  }

  function applyExtraction(extraction: AiCompanyResult) {
    const merged = mergeCompanyProposal(values, extraction, manual);
    setValues(merged.values);
    setNotes(merged.notes);
    setConflicts(merged.conflicts);
    setResult(extraction);
    setConfirm(false);
    setSaved(null);
  }

  function changeConflict(conflict: CompanyConflict, replace: boolean) {
    if (replace && values[conflict.field] === conflict.current) {
      setValues((current) => ({ ...current, [conflict.field]: conflict.proposed }));
      setNotes((current) => ({ ...current, [conflict.field]: conflict.note }));
      setManual((current) => new Set([...current].filter((field) => field !== conflict.field)));
      setConfirm(false);
      setSaved(null);
    }
    setConflicts((current) => current.filter((item) => item.field !== conflict.field));
  }

  function fieldProps(field: CompanyField) {
    return {
      id: hintId + field, name: field, value: values[field],
      'data-ai-state': notes[field],
      'aria-describedby': notes[field] ? hintId + field + '-state' : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => edit(field, event.target.value),
    };
  }
  function label(field: CompanyField) {
    return <label htmlFor={hintId + field} className="text-sm font-medium">{companyFieldLabels[field]}</label>;
  }
  function input(field: CompanyField, props?: ComponentProps<typeof Input>) {
    return <div className="grid min-w-0 gap-1.5">{label(field)}<Input {...fieldProps(field)} {...props} /></div>;
  }
  const logoPreview = values.logoUrl && mediaLinkSchema.safeParse(values.logoUrl).success ? mediaUrl(values.logoUrl) : null;
  const coverPreview = values.coverUrl && mediaLinkSchema.safeParse(values.coverUrl).success ? values.coverUrl : null;
  const duplicateConflict = save.error instanceof ApiRequestError && save.error.status === 409 && Boolean(save.error.details?.length);

  return <>
    {!imageReview && <PageHeader title={smartImport ? 'AI Company Import' : company ? 'Edit company' : 'Add company'}
      description={smartImport && company ? 'Reviewing ' + company.name : undefined}
      actions={<>
        {!created && canExtract && !smartImport && <Button type="button" variant="outline" aria-expanded={showAi} onClick={() => setShowAi(!showAi)}>
          <SparklesIcon /> {showAi ? 'Hide AI Auto-Fill' : 'AI Auto-Fill'}
        </Button>}
        {onNewCompany && company && <Button type="button" variant="outline" onClick={() => onNewCompany(result)}>Review as a new company</Button>}
        <Button asChild variant="outline"><Link to="/admin/companies">All companies</Link></Button>
      </>} />}
    <div className="max-w-4xl min-w-0 space-y-5">
      {targetPicker?.(result)}
      {showAi && canExtract && !created && <AiCompanyImportPanel existingCompanyId={company?.id} result={result}
        onResult={applyExtraction} onReviewCompany={onReviewCompany} disabled={save.isPending || remove.isPending} />}
      {conflicts.length > 0 && !created && <Card className="min-w-0 space-y-3 p-4 sm:p-6">
        <h2 className="font-semibold">Review existing values</h2>
        <p className="text-sm text-muted-foreground">Current values are kept unless you choose a suggestion.</p>
        <ul className="space-y-3">{conflicts.map((conflict) => <li key={conflict.field} className="space-y-2 rounded-lg border p-3">
          <h3 className="text-sm font-semibold">{companyFieldLabels[conflict.field]}</h3>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="min-w-0"><dt className="text-muted-foreground">Current</dt><dd className="whitespace-pre-wrap break-words">{conflict.current || 'Empty'}</dd></div>
            <div className="min-w-0"><dt className="text-muted-foreground">Suggested</dt><dd className="whitespace-pre-wrap break-words">{conflict.proposed}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={() => changeConflict(conflict, false)}>Keep {companyFieldLabels[conflict.field]}</Button>
            <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={() => changeConflict(conflict, true)}>Use suggested {companyFieldLabels[conflict.field]}</Button>
          </div>
        </li>)}</ul>
      </Card>}
      {saved && <Card className="space-y-3 p-4 sm:p-6" aria-live="polite">
        <h2 className="font-semibold">Company saved</h2>
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link to={'/companies/' + saved.slug}>View public company</Link></Button>
          {can('job:create') && <Button variant="outline" asChild>
            <Link to={(can('ai:extract_job') ? '/admin/jobs/ai-import' : '/admin/jobs/new') + '?companyId=' + saved.id}>
              {can('ai:extract_job') ? 'Use in Job Importer' : 'Create a job for this company'}
            </Link>
          </Button>}
          {created && can('company:update') && <Button variant="outline" asChild><Link to={'/admin/companies/' + saved.id}>Edit company</Link></Button>}
        </div>
      </Card>}
      {!created && <Card className="min-w-0 p-4 sm:p-6">
        <form ref={form} onSubmit={(event) => { event.preventDefault(); if (!imageReview && !save.isPending && !remove.isPending && !uploadingMedia) save.mutate(); }} className="space-y-4">
          {(showAi || result || imageReview) && <h2 className="font-semibold">Review the company profile</h2>}
          {Object.keys(notes).length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Field highlights">
            {Object.entries(noteLabels).map(([state, text]) => <span className="ai-review-legend" data-ai-state={state} key={state}>{text}</span>)}
          </div>}
          {Object.entries(notes).map(([field, note]) => <span className="sr-only" key={field} id={hintId + field + '-state'}>{noteLabels[note]}</span>)}
          <fieldset disabled={save.isPending || remove.isPending} className="min-w-0 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {input('name', { required: true, minLength: 2, maxLength: 120 })}
              {input('slug', { pattern: '[a-z0-9]+(-[a-z0-9]+)*', maxLength: 160, placeholder: 'Generated from company name' })}
              <div className="grid gap-1.5">{label('type')}<Select {...fieldProps('type')}>
                <option value="">Default · private</option>
                {COMPANY_TYPES.map((type) => <option key={type} value={type}>{humanize(type)}</option>)}
              </Select></div>
              {input('website', { type: 'url' })}{input('careersUrl', { type: 'url' })}
              {input('industry', { maxLength: 80 })}{input('headquarters', { maxLength: 120 })}
              <div className="grid gap-1.5">{label('size')}<Select {...fieldProps('size')}>
                <option value="">Unspecified</option>{COMPANY_SIZES.map((size) => <option value={size} key={size}>{size} employees</option>)}
              </Select></div>
              {input('foundedYear', { type: 'number', min: 1800, max: 2100 })}
              <div>{input('logoUrl')}<MediaPicker allowUpload={canManage || can('company:update')} uploadLabel="logo" fileLabel="Company logo image" onSelect={(url) => edit('logoUrl', url)}
                onUploadPending={setUploadingLogo} /></div>
              <div className="space-y-2">{input('coverUrl')}
                {coverPreview && <CompanyCover url={coverPreview} />}
                <MediaPicker allowUpload={canManage || can('company:update')} uploadLabel="cover image"
                  onSelect={(url) => edit('coverUrl', url)} onUploadPending={setUploadingCover} />
                {values.coverUrl && <Button type="button" size="sm" variant="outline" disabled={uploadingCover} onClick={() => edit('coverUrl', '')}>Remove cover image</Button>}
              </div>
              {input('linkedin', { type: 'url' })}{input('twitter', { type: 'url' })}
              {input('officialProfile', { type: 'url' })}{input('metaTitle', { maxLength: 70 })}
            </div>
            <div className="grid gap-1.5">{label('metaDescription')}<Textarea {...fieldProps('metaDescription')} maxLength={170} rows={2} /></div>
            <div className="grid gap-1.5">{label('officeLocations')}<Textarea {...fieldProps('officeLocations')} placeholder="One location per line" rows={3} /></div>
            <div className="grid gap-1.5">{label('description')}<Textarea {...fieldProps('description')} maxLength={5000} rows={5} /></div>
            {canManage && !imageReview && <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={values.isVerified}
                onChange={(event) => setValues({ ...values, isVerified: event.target.checked })} /> Verified identity</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={values.isFeatured}
                onChange={(event) => setValues({ ...values, isFeatured: event.target.checked })} /> Feature on the homepage while hiring</label>
            </div>}
            {duplicateConflict && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirm}
              onChange={(event) => setConfirm(event.target.checked)} /> I checked that this is a different company.</label>}
          </fieldset>
          <MutationFeedback error={save.error ?? remove.error ?? saveReviewDraft.error} />
          {(smartImport || showAi || result) && <p className="text-sm text-muted-foreground">Saving makes the company profile public.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setPreview(true)}>Preview company</Button>
            {imageReview ? imageReview.publication !== false && <>
              <Button type="button" variant="outline" loading={saveReviewDraft.isPending} disabled={save.isPending || saveReviewDraft.isPending || uploadingMedia}
                onClick={() => saveReviewDraft.mutate()}>Save company draft</Button>
              {canManage && <Button type="button" loading={save.isPending} disabled={save.isPending || saveReviewDraft.isPending || uploadingMedia}
                onClick={() => { if (form.current?.reportValidity()) setConfirmPublication(true); }}>Publish company</Button>}
            </> : <Button type="submit" loading={save.isPending} disabled={save.isPending || remove.isPending || uploadingMedia}>
              {save.isPending ? 'Saving…' : smartImport && !company ? 'Save and publish company' : 'Save company'}
            </Button>}
            {company && canManage && <Button type="button" variant="outline" onClick={() => setRemoved(!removed)}>Archive company</Button>}
          </div>
          {imageReview && imageReview.publication !== false && confirmPublication && canManage && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm company publication">
            <p className="text-sm">Publish this company profile to the directory?</p>
            <Button type="button" disabled={save.isPending || saveReviewDraft.isPending || uploadingMedia} onClick={() => save.mutate()}>Confirm publication</Button>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setConfirmPublication(false)}>Keep editing</Button>
          </div>}
          {removed && <div className="space-y-2 rounded-lg border border-destructive/30 p-3" role="group" aria-label="Confirm company removal">
            <p className="text-sm">Archive this company profile? Close or unschedule its listings first.</p>
            <Button type="button" variant="destructive" disabled={remove.isPending || save.isPending} onClick={() => remove.mutate()}>Confirm archive</Button>
          </div>}
        </form>
      </Card>}
    </div>
    <Sheet open={preview} onOpenChange={setPreview}>
      <SheetContent title="Company preview" side="right" className="admin-workspace max-w-xl text-foreground">
        <article className="min-w-0 space-y-4 p-4 sm:p-6">
          <CompanyCover url={coverPreview} />
          {logoPreview && <img src={logoPreview} alt="" referrerPolicy="no-referrer" className="size-16 rounded-lg border object-contain" />}
          <h3 className="break-words text-2xl font-semibold">{values.name || 'Untitled company'}</h3>
          <p className="whitespace-pre-wrap break-words text-sm">{values.description}</p>
          <dl className="grid gap-3 sm:grid-cols-2">
            {(['type', 'industry', 'headquarters', 'size', 'foundedYear', 'officeLocations', 'website', 'careersUrl', 'linkedin', 'twitter', 'officialProfile'] as const)
              .filter((field) => values[field]).map((field) => <div key={field} className="min-w-0">
                <dt className="text-sm font-semibold">{companyFieldLabels[field]}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm">{field === 'type' ? humanize(values[field]) : values[field]}</dd>
              </div>)}
          </dl>
          <Button type="button" variant="outline" onClick={() => setPreview(false)}>Back to editing</Button>
        </article>
      </SheetContent>
    </Sheet>
  </>;
}
