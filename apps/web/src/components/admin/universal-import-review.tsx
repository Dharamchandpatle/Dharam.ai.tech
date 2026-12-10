import { type AiImportCompanyDraft, type AiImportEdits, type AiImportItem, type AiImportReview, type AiImportSaveResult, type AiImportSession } from '@jobsetu/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { humanize, MutationFeedback } from '@/components/admin/admin-data';
import { CompanyForm } from '@/components/admin/company-form';
import { editableCompanyDraft, imageCompanyProposal, imageJobProposal } from '@/components/admin/image-import-fields';
import { imageAccept, importImageFile, ImportImageViewer } from '@/components/admin/import-image-picker';
import { asPdfFile, ImportPdfPreview, pdfAccept } from '@/components/admin/import-pdf-preview';
import { recordKinds, type ImportRecord } from '@/components/admin/import-record-sheet';
import { PdfReviewDetails } from '@/components/admin/pdf-import-review';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { useAuth } from '@/contexts/auth-context';
import { ArticleImportEditor, articleImportDraft, articleImportFields } from '@/pages/admin/articles-page';
import CreateJobPage, { jobImportDraft, type SavedJob } from '@/pages/admin/create-job-page';
import { adminContentService } from '@/services/admin-content.service';
import { apiRequest } from '@/services/api-client';
import { importApi, importEditsKey, readImportEdits, retryUrl } from './universal-import-config';

function applyEdits<T extends object>(values: T, edits: AiImportEdits) {
  const applicable = Object.entries(edits).filter(([field, value]) => {
    const original = values[field as keyof T];
    return Object.hasOwn(values, field) && typeof original === typeof value && Array.isArray(original) === Array.isArray(value);
  });
  return { values: { ...values, ...Object.fromEntries(applicable) }, notes: Object.fromEntries(applicable.map(([name]) => [name, 'manual' as const])) };
}

const taxonomy = { companyName: 'companies', category: 'categories', skills: 'skills', locations: 'locations' } as const;
const titleFor = (item: AiImportItem, index: number) => String(item.fields.title ?? item.fields.name ?? 'Record ' + (index + 1));
const message = (error: unknown) => error instanceof Error ? error.message : 'The record could not be saved.';

function sourceReference<T extends { officialSourceUrl: string }>(values: T, session: AiImportSession) {
  return { ...values, officialSourceUrl: values.officialSourceUrl || session.options.sourceUrl || session.url?.finalUrl || '' };
}

export function UniversalImportReview({ session, originals, preview, renderEvidence, onFiles, onSession, onRefresh, publication, onPublication }: {
  session: AiImportSession;
  originals: File[];
  preview?: ReactNode;
  renderEvidence: (item: AiImportItem, index: number, selectImage?: (index: number) => void, selectPage?: (page: number) => void) => ReactNode;
  onFiles: (files: File[]) => void;
  onSession: (session: AiImportSession) => void;
  onRefresh: () => void;
  publication: boolean;
  onPublication: (value: boolean) => void;
}) {
  const { can } = useAdminPerms();
  const { account } = useAuth();
  const navigate = useNavigate();
  const localKey = importEditsKey(account?.id, session.id);
  const items = session.items ?? [];
  const [selected, setSelected] = useState(0);
  const [image, setImage] = useState(1);
  const [zoom, setZoom] = useState('100');
  const [page, setPage] = useState(session.pdf?.range.start ?? 1);
  const [pageCount, setPageCount] = useState(0);
  const [fileError, setFileError] = useState('');
  const [failures, setFailures] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState<Record<number, AiImportSaveResult>>({});
  const [local, setLocal] = useState(() => readImportEdits(localKey));
  const item = items[selected];
  const sessionPath = importApi + '/sessions/' + session.id;
  const isImage = session.sourceKind === 'image';
  const isPdf = Boolean(session.pdf);
  const target = session.options.target;
  const pdf = isPdf ? originals[0] : undefined;
  const result = (index: number) => saved[index] ?? session.saves?.[index];
  const editsFor = (index: number) => ({ ...items[index]?.review?.edits, ...local[index] });
  const reviewed = (index: number) => {
    const review = items[index]?.review;
    return Boolean(review?.reviewed && Object.entries(local[index] ?? {}).every(([field, value]) =>
      JSON.stringify(review.edits[field]) === JSON.stringify(value)));
  };

  function rememberEdit(field: string, value: AiImportEdits[string]) {
    const next = { ...local, [selected]: { ...local[selected], [field]: value } };
    setLocal(next);
    try { sessionStorage.setItem(localKey, JSON.stringify(next)); } catch { /* Checkpoint remains available. */ }
  }

  async function checkpoint(index: number, confirmed: boolean) {
    const review: AiImportReview = { edits: editsFor(index), reviewed: confirmed };
    const { data } = await apiRequest<AiImportSession>(sessionPath + '/items/' + index + '/review', { method: 'PATCH', body: review });
    onSession(data);
  }

  const saveReview = useMutation({ mutationFn: (index: number) => checkpoint(index, true) });
  const reprocess = useMutation({ mutationFn: async () => {
    for (const index of Object.keys(local).map(Number)) await checkpoint(index, reviewed(index));
  } });

  function jobProposal(index: number) {
    const row = items[index]!;
    const proposal = imageJobProposal(row, isPdf);
    const defaults = sourceReference(proposal.values, session);
    const edited = applyEdits(defaults, editsFor(index));
    return { ...proposal, values: edited.values, notes: {
      ...proposal.notes,
      ...(session.options.companyId && proposal.values.companyId && { companyId: 'manual' as const }),
      ...(defaults.officialSourceUrl !== proposal.values.officialSourceUrl && { officialSourceUrl: 'manual' as const }),
      ...edited.notes,
    } };
  }
  function companyProposal(index: number) {
    const proposal = imageCompanyProposal(items[index]!);
    const edited = applyEdits(proposal.values, editsFor(index));
    return { values: edited.values, notes: { ...proposal.notes, ...edited.notes } };
  }
  function articleFields(index: number) {
    return applyEdits(sourceReference(articleImportFields(items[index]!), session), editsFor(index)).values;
  }
  async function saveCompany(index: number, draft: AiImportCompanyDraft) {
    const { data } = await apiRequest<AiImportSession>(sessionPath + '/items/' + index + '/company-draft', { method: 'PATCH', body: draft });
    onSession(data);
    return data;
  }
  async function saveRecord(index: number, body: unknown, inBulk = false) {
    try {
      if (!reviewed(index)) await checkpoint(index, true);
      const { data } = await apiRequest<AiImportSaveResult>(sessionPath + '/items/' + index + '/save', { method: 'POST', body });
      if (!data.id || !data.slug || !data.status) throw new Error('The API did not return a saved record.');
      setSaved((previous) => ({ ...previous, [index]: data }));
      setFailures((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => Number(key) !== index)));
      return { ...data, id: data.id, slug: data.slug, status: data.status };
    } catch (error) {
      setFailures((previous) => ({ ...previous, [index]: message(error) }));
      throw error;
    } finally { if (!inBulk) onRefresh(); }
  }
  const bulk = useMutation({ mutationFn: async (indices: number[]) => {
    for (const index of indices) {
      try {
        if (target === 'job') await saveRecord(index, jobImportDraft(jobProposal(index).values), true);
        if (target === 'hiring_update') await saveRecord(index, articleImportDraft(articleFields(index)), true);
        if (target === 'company') await saveCompany(index, editableCompanyDraft(companyProposal(index).values));
        setFailures((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => Number(key) !== index)));
      } catch (error) {
        setFailures((previous) => ({ ...previous, [index]: message(error) }));
      }
    }
    onRefresh();
  } });
  const eligible = items.flatMap((row, index) => reviewed(index) && !result(index)?.id
    && (target !== 'company' || (can('company:manage') && !row.companyDraft)) ? [index] : []);
  const currentSave = result(selected);
  const job = target === 'job' && item ? jobProposal(selected) : undefined;
  const company = target === 'company' && item ? companyProposal(selected) : undefined;
  const article = target === 'hiring_update' && item ? articleFields(selected) : undefined;
  const required = job ? {
    'Job title': job.values.title.trim().length >= 3, Company: Boolean(job.values.companyId),
    Description: job.values.description.trim().length >= 30, 'Job type': Boolean(job.values.jobType), 'Work mode': Boolean(job.values.workMode),
    Experience: Boolean(job.values.experienceLevel),
  } : company ? { 'Company name': company.values.name.trim().length >= 2 }
    : article ? { Title: article.title.trim().length >= 5, Category: Boolean(article.category), Content: article.content.trim().length >= 20 } : {};
  const requiredEntries = Object.entries(required);
  const missing = requiredEntries.filter(([, complete]) => !complete).map(([field]) => field);
  const completeness = requiredEntries.length ? Math.round(100 * (requiredEntries.length - missing.length) / requiredEntries.length) : 0;

  const missingRecords: ImportRecord[] = (item?.taxonomyMatches ?? []).flatMap((match) => {
    const entity = taxonomy[match.field as keyof typeof taxonomy];
    return entity && !match.selected && can(recordKinds[entity].permission) ? [{ entity, name: match.input }] : [];
  });
  const busy = bulk.isPending || saveReview.isPending || reprocess.isPending;

  function selectRecord(index: number) {
    setSelected(index);
    setImage(items[index]?.evidence.find((entry) => entry.imageIndex)?.imageIndex ?? 1);
    setPage(items[index]?.evidence.find((entry) => entry.page)?.page ?? session.pdf?.range.start ?? 1);
    setZoom('100');
  }

  return <section className="space-y-4" aria-label="Review and publish">
    <Card className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0">
        <h2 className="font-semibold">{publication ? 'Save and publish' : 'Review extracted records'}</h2>
        <p className="text-sm text-muted-foreground">{items.length} extracted · {items.filter((_, index) => reviewed(index)).length} confirmed reviewed</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => onPublication(!publication)}>{publication ? 'Back to review' : 'Continue to save and publish'}</Button>
        {publication && <Button loading={bulk.isPending} disabled={busy || !eligible.length} onClick={() => bulk.mutate(eligible)}>Bulk save reviewed drafts ({eligible.length})</Button>}
        {Object.keys(local).length ? <Button variant="ghost" loading={reprocess.isPending} disabled={busy} onClick={() => reprocess.mutate(undefined, {
          onSuccess: () => { void navigate(retryUrl(session)); },
        })}>Save edits and reprocess</Button> : <Button variant="ghost" asChild><Link to={retryUrl(session)}>Reprocess source</Link></Button>}
      </div>
      <MutationFeedback error={reprocess.error} />
    </Card>
    {(publication || Object.keys(failures).length > 0) && <Card className="space-y-2 p-4" aria-live="polite">
      <h3 className="font-semibold">Record outcomes</h3>
      {bulk.isPending && <p role="status">Saving reviewed drafts…</p>}
      <ul className="space-y-2 text-sm">{items.map((row, index) => {
        const output = result(index);
        const error = failures[index] ?? output?.error;
        const published = output?.status === 'published' && (!output.publishAt || Date.parse(output.publishAt) <= Date.now());
        const path = target === 'job' ? '/jobs/' : target === 'company' ? '/companies/' : '/articles/';
        if (!output?.id && !row.companyDraft && !error) return null;
        return <li key={index} className="flex flex-wrap gap-x-3 break-words">
          <button type="button" className="text-left font-medium underline" onClick={() => selectRecord(index)}>{titleFor(row, index)}</button>
          {error ? <span className="text-destructive">{error}</span> : <span>{published ? 'Published' : output?.publishAt && output.status !== 'removed' ? 'Scheduled' : output?.status ? humanize(output.status) : 'Private draft saved'}</span>}
          {published && output?.slug && <Link className="text-primary underline" to={path + output.slug}>Open public listing</Link>}
        </li>;
      })}</ul>
      {!bulk.isPending && !items.some((row, index) => result(index)?.id || result(index)?.error || row.companyDraft || failures[index]) && <p className="text-sm text-muted-foreground">Saved records and individual errors appear here.</p>}
    </Card>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className="min-w-0 space-y-3 p-4 xl:sticky xl:top-4">
        <h3 className="font-semibold">{isPdf ? 'Source PDF' : isImage ? 'Source screenshots' : 'Source preview'}</h3>
        {preview}
        {isImage && (originals.length ? <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose source image">
            {originals.map((file, index) => <Button key={index} type="button" size="sm" title={file.name}
              variant={image === index + 1 ? 'default' : 'outline'} aria-pressed={image === index + 1}
              onClick={() => { setImage(index + 1); setZoom('100'); }}>Image {index + 1}</Button>)}
          </div>
          {originals[image - 1] && <ImportImageViewer file={originals[image - 1]!} index={image - 1} zoom={zoom} onZoom={setZoom} />}
        </> : <label className="grid gap-1 text-sm">Restore source screenshot previews
          <Input type="file" accept={imageAccept} multiple onChange={(event) => {
            const files = Array.from(event.target.files ?? []).map(importImageFile);
            if (files.length === session.imageCount && files.every((file) => file !== null)) {
              onFiles(files as File[]); setFileError('');
            } else setFileError('Select the original images in upload order.');
          }} /></label>)}
        {isPdf && (pdf ? <ImportPdfPreview file={pdf} page={page} onPage={setPage} onPageCount={setPageCount} /> :
          <label className="grid gap-1 text-sm">Restore PDF preview<Input type="file" accept={pdfAccept} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              const document = asPdfFile(file);
              if (document) { onFiles([document]); setFileError(''); }
              else setFileError('Choose the original PDF.');
            }
          }} /></label>)}
        {(fileError || (pageCount > 0 && session.pdf && pageCount !== session.pdf.pages)) && <p role="alert" className="text-sm text-destructive">{fileError || 'The selected PDF has a different page count.'}</p>}
        <PdfReviewDetails notes={session.pdfNotes} tables={session.pdfTables} onPage={setPage} />
      </Card>
      <div className="min-w-0 space-y-4">
        {item && <Card className="min-w-0 space-y-4 p-4 sm:p-5">
          <label className="grid min-w-0 gap-1 text-sm font-medium">Record to review
            <Select disabled={busy} value={selected} onChange={(event) => selectRecord(Number(event.target.value))}>
              {items.map((row, index) => <option key={index} value={index}>{titleFor(row, index)}{result(index)?.id ? ' · Saved' : reviewed(index) ? ' · Reviewed' : ''}</option>)}
            </Select>
          </label>
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-full bg-muted px-3 py-1">{Object.keys(item.fields).length} extracted fields</span>
            <span className="rounded-full bg-muted px-3 py-1">{completeness}% required-field completeness</span>
            <span className="rounded-full bg-muted px-3 py-1">{item.duplicateWarnings.length} duplicate warnings</span>
          </div>
          {!!missing.length && <p className="ai-review-legend text-sm" data-ai-state="missing">Missing required information · {missing.join(', ')}</p>}
          {Object.keys(editsFor(selected)).length > 0 && <p className="ai-review-legend text-sm" data-ai-state="manual">
            Manually edited · {Object.keys(editsFor(selected)).map((field) => humanize(field.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase())).join(', ')}
          </p>}
          {renderEvidence(item, selected, isImage ? (index) => { setImage(index); setZoom('100'); } : undefined, isPdf ? setPage : undefined)}
          <PdfReviewDetails notes={item.pdfNotes} tables={item.pdfTables} onPage={setPage} />
          <MutationFeedback error={saveReview.error} />
          {!currentSave?.id && <Button variant="outline" loading={saveReview.isPending} disabled={busy || reviewed(selected)}
            onClick={() => saveReview.mutate(selected)}>{reviewed(selected) ? 'Review confirmed' : 'Confirm record reviewed'}</Button>}
        </Card>}
        {currentSave?.status === 'removed' && <p className="text-sm text-muted-foreground">The saved CMS record was removed. Reprocess the source to create a new record.</p>}
        {item && currentSave?.status !== 'removed' && <fieldset disabled={bulk.isPending} className="min-w-0">
          {job && can('job:create') && <CreateJobPage key={selected + ':' + (currentSave?.id ?? '')} imageReview={{
            proposal: job, saved: currentSave?.id && currentSave.status !== 'removed' ? currentSave as SavedJob : undefined,
            recruitment: isPdf, publication, onEdit: rememberEdit, missingRecords,
            saveDraft: async (body) => await saveRecord(selected, body) as SavedJob,
            onSaved: (value) => { setSaved((previous) => ({ ...previous, [selected]: value })); onRefresh(); },
          }} />}
          {company && can('company:manage') && <CompanyForm key={selected + ':' + (currentSave?.id ?? '')} imageReview={{
            proposal: company, saved: currentSave?.id && currentSave.slug && currentSave.status !== 'removed' ? { id: currentSave.id, slug: currentSave.slug } : undefined,
            publication, onEdit: rememberEdit,
            saveDraft: async (draft) => { await checkpoint(selected, true); await saveCompany(selected, draft); },
            publish: (body) => saveRecord(selected, { ...body, confirmPublication: true }),
            onSaved: () => onRefresh(),
          }} />}
          {company && !can('company:manage') && <p className="text-sm text-muted-foreground">A company manager can save or publish this profile.</p>}
          {article && can('article:create') && (!currentSave?.id || can('article:read')) && <ArticleImportEditor key={selected + ':' + (currentSave?.id ?? '')} item={item}
            importKey={session.id + '-' + selected} id={currentSave?.status === 'removed' ? undefined : currentSave?.id} initial={article} review={{
              publication,
              onEdit: rememberEdit,
              saveDraft: async (body) => {
                const saved = await saveRecord(selected, body);
                return can('article:read') ? adminContentService.getArticle(saved.id) : saved;
              },
              onSaved: (value) => {
                setSaved((previous) => ({ ...previous, [selected]: { id: value.id, slug: value.slug, status: value.status, publishAt: value.publishAt } }));
                onRefresh();
              },
            }} />}
        </fieldset>}
      </div>
    </div>
  </section>;
}
