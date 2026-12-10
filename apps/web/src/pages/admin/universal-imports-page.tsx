import {
  AI_IMPORT_ACTIVE_STATUSES, AI_IMPORT_MODES, AI_IMPORT_SOURCE_KINDS, AI_IMPORT_SPREADSHEET_JOBS, AI_IMPORT_TARGETS,
  type AiImportImageIssue, type AiImportItem, type AiImportOptions, type AiImportSession, type AiImportSourceKind,
  type AiImportSpreadsheetKind, type AiImportSpreadsheetPreview,
} from '@jobsetu/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightIcon, CheckIcon, SparklesIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { humanize, MutationFeedback } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { ImportImagePicker } from '@/components/admin/import-image-picker';
import { asPdfFile, ImportPdfPreview, pdfAccept } from '@/components/admin/import-pdf-preview';
import { JobCatalogPicker } from '@/components/admin/job-catalog-picker';
import { importApi as endpoint, importEditsKey, importPath, importQuery as queryKey, readImportEdits, retryUrl, sources, targetLabels, wizardUrl, type IntakeOptions } from '@/components/admin/universal-import-config';
import { ImportHistory, ImportSettings, ImportUsage } from '@/components/admin/universal-import-operations';
import { UniversalImportReview } from '@/components/admin/universal-import-review';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAuth } from '@/contexts/auth-context';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { apiRequest, toSearchParams, uploadMultipart } from '@/services/api-client';

const retrievalLabels = {
  json_ld: 'JobPosting metadata', server_html: 'Public page text', gemini_url_context: 'Gemini URL Context',
  gemini_two_stage: 'Gemini URL Context and structured extraction', public_pdf: 'Public recruitment PDF',
};
const acceptedTypes = { xlsx: '.xlsx', csv: '.csv' };
const label = (value: string) => value.charAt(0).toUpperCase() + humanize(value.slice(1));
const isActive = (status: AiImportSession['status']) => AI_IMPORT_ACTIVE_STATUSES.some((active) => active === status);
const fieldLabel = (field: string) => label(field.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase());
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not finish.';

function urlDomain(value: string) {
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value)) return '';
  const url = new URL(value);
  return url.username || url.password ? '' : url.hostname;
}

function SpreadsheetPreview({ sheet, kind }: { sheet: AiImportSpreadsheetPreview['worksheets'][number]; kind: AiImportSpreadsheetKind }) {
  return <div className="min-w-0 space-y-2 text-sm">
    <p className="text-muted-foreground" role="status">{sheet.headerRow === null ? 'No header detected' : 'Header detected on ' + (kind === 'csv' ? 'line ' : 'row ') + sheet.headerRow}
      {' · '}{sheet.rowCount} {sheet.rowCount === 1 ? 'data row' : 'data rows'}</p>
    {sheet.skippedRows > 0 && <p className="text-muted-foreground">{sheet.skippedRows} records have a different column count and will be skipped.</p>}
    {!!sheet.sample.length && <div className="max-w-full overflow-x-auto rounded border border-border" tabIndex={0} aria-label="Sample rows">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">First {sheet.sample.length} data rows in {sheet.name}</caption>
        <thead className="bg-muted"><tr><th scope="col" className="p-2">{kind === 'csv' ? 'Line' : 'Row'}</th>
          {sheet.headers.map((header, index) => <th key={index} scope="col" className="min-w-28 break-words p-2">{header || 'Column ' + (index + 1)}</th>)}</tr></thead>
        <tbody>{sheet.sample.map(({ number, cells }) => <tr key={number} className="border-t border-border">
          <th scope="row" className="p-2 align-top">{number}</th>
          {sheet.headers.map((_, index) => <td key={index} className="max-w-52 whitespace-pre-wrap break-words p-2 align-top">{cells[index]}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}

function UrlSourceDetails({ session }: { session: AiImportSession }) {
  const url = session.url;
  if (!url) return null;
  const status = session.status === 'cancelled' && url.status === 'pending' ? 'Retrieval cancelled'
    : url.status === 'retrieved' ? 'Source retrieved' : url.status === 'failed' || session.status === 'failed' ? 'Source retrieval failed' : 'Retrieving public source';
  return <dl className="space-y-2 break-all text-sm">
    <div><dt className="text-muted-foreground">Retrieval</dt><dd role="status">{status}{url.cached && ' · Cached'}</dd></div>
    <div><dt className="text-muted-foreground">Source domain</dt><dd>{url.domain}</dd></div>
    <div><dt className="text-muted-foreground">Submitted URL</dt><dd>{url.originalUrl}</dd></div>
    {url.finalUrl && <div><dt className="text-muted-foreground">Final URL</dt><dd>{url.finalUrl}</dd></div>}
    {url.retrievedAt && <div><dt className="text-muted-foreground">Retrieved at</dt><dd><time dateTime={url.retrievedAt}>{new Date(url.retrievedAt).toLocaleString()}</time></dd></div>}
    {url.method && <div><dt className="text-muted-foreground">Extraction method</dt><dd>{retrievalLabels[url.method]}</dd></div>}
  </dl>;
}

function ImageIssues({ issues, selectImage }: { issues: AiImportImageIssue[]; selectImage?: (index: number) => void }) {
  return <ul className="space-y-1 text-sm">{issues.map((issue, index) => <li key={index} className="break-words">
    {selectImage ? <button className="font-medium text-primary underline" type="button" onClick={() => selectImage(issue.imageIndex)}>Image {issue.imageIndex}</button>
      : <span className="font-medium">Image {issue.imageIndex}</span>}
    {' · '}{label(issue.issue)}{issue.field && ' · ' + fieldLabel(issue.field)}
    {issue.visibleText && <p className="text-muted-foreground">{issue.visibleText}</p>}
  </li>)}</ul>;
}

function ItemReview({ item, index, selectImage, selectPage }: {
  item: AiImportItem; index: number; selectImage?: (index: number) => void; selectPage?: (page: number) => void;
}) {
  const [copyStatus, setCopyStatus] = useState('');
  const title = item.fields.title ?? item.fields.name ?? 'Item ' + (index + 1);
  async function copyFields() {
    try {
      await navigator.clipboard.writeText(Object.entries(item.fields).map(([field, value]) =>
        fieldLabel(field) + '\n' + (Array.isArray(value) ? value.join('\n') : value)).join('\n\n'));
      setCopyStatus('Extracted fields copied.');
    } catch {
      setCopyStatus('Clipboard unavailable. Select the field text to copy it.');
    }
  }
  return <details className="rounded-lg border border-border p-4" open>
    <summary className="cursor-pointer break-words font-medium">{String(title)}</summary>
    <div className="mt-4 grid gap-4 text-sm">
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => void copyFields()}>Copy extracted fields</Button>
        <span role="status" className="text-muted-foreground">{copyStatus}</span>
      </div>
      {item.jobAvailability && <p className={item.jobAvailability.status === 'closed' || item.jobAvailability.status === 'expired' ? 'text-destructive' : 'text-muted-foreground'}>
        <strong>Posting availability</strong> {label(item.jobAvailability.status)}{item.jobAvailability.evidence && ' · ' + item.jobAvailability.evidence}
      </p>}
      <dl className="divide-y divide-border">
        {Object.entries(item.fields).map(([field, value]) => <div key={field} className="grid min-w-0 gap-1 py-2 sm:grid-cols-[minmax(7rem,1fr)_minmax(0,2fr)]">
          <dt className="break-words font-medium">{fieldLabel(field)}
            <span className="ai-review-legend mt-1 block text-xs text-muted-foreground" data-ai-state={item.ambiguousFields.includes(field) || !item.evidence.some((entry) => entry.field === field && entry.verification === 'source_text') ? 'review' : 'extracted'}>
              {item.ambiguousFields.includes(field) || !item.evidence.some((entry) => entry.field === field && entry.verification === 'source_text') ? 'Requires review' : 'Source-supported'}
            </span>
          </dt>
          <dd className="whitespace-pre-wrap break-words">{Array.isArray(value) ? value.join('\n') : value}</dd>
        </div>)}
      </dl>
      {!!item.missingRequiredFields?.length && <p className="text-destructive"><strong>Missing required fields</strong> {item.missingRequiredFields.map(fieldLabel).join(', ')}</p>}
      {!!item.ambiguousFields.length && <p><strong>Ambiguous fields</strong> {item.ambiguousFields.map(fieldLabel).join(', ')}</p>}
      {!!item.imageIssues?.length && <ImageIssues issues={item.imageIssues} selectImage={selectImage} />}
      {!!item.missingFields.length && <details>
        <summary className="cursor-pointer font-medium">Missing fields ({item.missingFields.length})</summary>
        <p className="mt-2 text-muted-foreground">{item.missingFields.map(fieldLabel).join(', ')}</p>
      </details>}
      {!!item.duplicateWarnings.length && <div>
        <h3 className="font-medium">Possible duplicates</h3>
        <ul className="mt-1 list-inside list-disc">{item.duplicateWarnings.map((warning, index) =>
          <li key={index}>{warning.name && <>{warning.name} · </>}{humanize(warning.reason.replaceAll('-', '_'))}
            {warning.reason === 'same_position_in_earlier_pdf' && warning.id && <> · <Link className="text-primary underline" to={{ search: '?session=' + warning.id }}>Open earlier import</Link></>}
          </li>)}</ul>
      </div>}
      {!!item.taxonomyMatches.length && <details>
        <summary className="cursor-pointer font-medium">Taxonomy matches ({item.taxonomyMatches.length})</summary>
        <ul className="mt-2 space-y-1">{item.taxonomyMatches.map((match, index) => <li key={index}>
          {fieldLabel(match.field)} · {match.input} · {humanize(match.status)}
          {!!match.candidates.length && <span className="text-muted-foreground"> ({match.candidates.map(({ name }) => name).join(', ')})</span>}
        </li>)}</ul>
      </details>}
      <details>
        <summary className="cursor-pointer font-medium">Source evidence ({item.evidence.length})</summary>
        <div className="mt-2 space-y-3">{item.evidence.map((evidence, index) => <blockquote key={index} className="break-words border-l-2 border-border pl-3">
          <p className="text-xs text-muted-foreground">{fieldLabel(evidence.field)} · {selectImage && evidence.imageIndex
            ? <button type="button" className="font-medium text-primary underline" onClick={() => selectImage(evidence.imageIndex!)}>{evidence.locator}</button>
            : selectPage && evidence.page
              ? <button type="button" className="font-medium text-primary underline" onClick={() => selectPage(evidence.page!)}>{evidence.locator}</button>
              : evidence.locator} · {evidence.verification === 'source_text' ? 'Text match' : 'AI transcription'}</p>
          <p className="whitespace-pre-wrap">{evidence.quote}</p>
        </blockquote>)}</div>
      </details>
      {item.seoSuggestions && <div className="break-words rounded-md bg-muted p-3">
        <h3 className="mb-1 font-medium">AI-generated SEO suggestions</h3>
        <p>{item.seoSuggestions.metaTitle}</p>
        <p className="text-muted-foreground">{item.seoSuggestions.metaDescription}</p>
      </div>}
    </div>
  </details>;
}

const processingStages = [
  ['validating', 'Validating input'], ['processing', 'Reading source'], ['extracting', 'Extracting information'],
  ['matching', 'Matching database records'], ['checking_duplicates', 'Checking duplicates'], ['preparing_results', 'Preparing editable results'],
] as const;
const steps = ['Select source', 'Configure import', 'Process', 'Review', 'Save and publish'];

function WizardSteps({ step }: { step: number }) {
  return <ol aria-label="Import steps" className="grid gap-2 sm:grid-cols-5">
    {steps.map((title, index) => <li key={title} aria-current={step === index ? 'step' : undefined}
      className={'flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm ' + (step === index ? 'border-primary bg-primary/10 font-semibold' : 'bg-card text-muted-foreground')}>
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs" aria-hidden="true">
        {index < step ? <CheckIcon className="size-3.5" /> : index + 1}
      </span>{title}
    </li>)}
  </ol>;
}

function SourceCards({ choose, target }: { choose: (source: AiImportSourceKind) => void; target?: AiImportOptions['target'] }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {AI_IMPORT_SOURCE_KINDS.map((kind) => {
      const source = sources[kind];
      return <button key={kind} type="button" onClick={() => choose(kind)}
        className="group flex min-w-0 flex-col items-start gap-3 rounded-xl border border-border bg-card p-5 text-left shadow-sm transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
        <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary"><source.icon className="size-5" aria-hidden="true" /></span>
        <span className="flex w-full min-w-0 items-center justify-between gap-2 text-base font-semibold">{target && target !== 'job' ? source.format : source.title}
          <ArrowRightIcon className="size-4 shrink-0 text-primary" aria-hidden="true" /></span>
        {(!target || target === 'job') && <span className="text-xs font-medium text-muted-foreground">{source.format}</span>}
        <span className="text-sm text-muted-foreground">{source.description}</span>
      </button>;
    })}
  </div>;
}

type SourcePreview = { files: File[]; text?: string; sheet?: AiImportSpreadsheetPreview['worksheets'][number] };

function Wizard({ preset, initialTarget, retry }: { preset?: AiImportSourceKind; initialTarget?: AiImportOptions['target']; retry?: AiImportSession }) {
  const [params, setParams] = useSearchParams();
  const sessionId = params.get('session') ?? '';
  const [source, setSource] = useState<AiImportSourceKind>(preset ?? 'text');
  const [configured, setConfigured] = useState(Boolean(preset));
  const [configRevision, setConfigRevision] = useState(0);
  const [publication, setPublication] = useState(false);
  const [urlValue, setUrlValue] = useState(retry?.url?.originalUrl ?? '');
  const [textValue, setTextValue] = useState('');
  const [target, setTarget] = useState<AiImportOptions['target']>(retry?.options.target ?? initialTarget ?? 'job');
  const [clientError, setClientError] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [pdfFile, setPdfFile] = useState<File>();
  const [pdfPages, setPdfPages] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [worksheet, setWorksheet] = useState(1);
  const [sourcePreviews, setSourcePreviews] = useState(new Map<string, SourcePreview>());
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadCancelled, setUploadCancelled] = useState(false);
  const uploadController = useRef<AbortController | null>(null);
  const idempotencyKey = useRef<string | null>(null);
  const section = useRef<HTMLElement>(null);
  useEffect(() => () => uploadController.current?.abort(), []);
  const cache = useQueryClient();
  const { account } = useAuth();
  const { can } = useAdminPerms();
  const config = useQuery({
    queryKey: [...queryKey, 'options'], queryFn: ({ signal }) => apiRequest<IntakeOptions>(endpoint + '/options', { signal }).then(({ data }) => data),
  });
  const detail = useQuery({
    queryKey: [...queryKey, 'session', sessionId],
    queryFn: ({ signal }) => apiRequest<AiImportSession>(endpoint + '/sessions/' + sessionId, { signal }).then(({ data }) => data),
    enabled: /^[a-f\d]{24}$/i.test(sessionId),
    refetchInterval: (query) => query.state.data && isActive(query.state.data.status) ? 1200 : false,
  });
  const session = detail.data;
  const step = sessionId ? session?.items?.length && !isActive(session.status) ? publication ? 4 : 3 : 2 : configured ? 1 : 0;
  useEffect(() => { section.current?.focus({ preventScroll: true }); }, [step]);
  const spreadsheetKind = source === 'xlsx' || source === 'csv' ? source : undefined;
  const chosenTarget = config.data?.targets.includes(target) ? target : config.data?.targets[0];
  const saveSession = (next: AiImportSession) => {
    cache.setQueryData([...queryKey, 'session', next.id], next);
    void cache.invalidateQueries({ queryKey: [...queryKey, 'history'] });
  };
  function rememberPreview(id: string, preview: SourcePreview) {
    setSourcePreviews((current) => new Map([...current, [id, preview] as const].slice(-3)));
  }
  const inspectSpreadsheet = useMutation({
    mutationFn: async ({ kind, target, file }: { kind: AiImportSpreadsheetKind; target: string; file: File }) => {
      const controller = new AbortController();
      uploadController.current = controller;
      try {
        const { data } = await apiRequest<AiImportSpreadsheetPreview>(endpoint + '/spreadsheets/preview', {
          method: 'POST', query: { source: kind, target, filename: file.name }, contentType: 'application/octet-stream', file, signal: controller.signal,
        });
        return data;
      } finally { uploadController.current = null; }
    },
    onSuccess: ({ worksheets }) => setWorksheet((worksheets.find((sheet) => sheet.index === retry?.worksheet)
      ?? worksheets.find((sheet) => sheet.rowCount > 0) ?? worksheets[0])?.index ?? 1),
  });
  const selectedSheet = inspectSpreadsheet.data?.worksheets.find((sheet) => sheet.index === worksheet);
  const start = useMutation({
    mutationFn: async ({ values, preview }: { values: FormData; preview: SourcePreview }) => {
      if (retry) {
        for (const [index, edits] of Object.entries(readImportEdits(importEditsKey(account?.id, retry.id)))) {
          const prior = retry.items?.[Number(index)];
          if (!prior || Object.entries(edits).every(([name, value]) => JSON.stringify(prior.review?.edits[name]) === JSON.stringify(value))) continue;
          await apiRequest(endpoint + '/sessions/' + retry.id + '/items/' + index + '/review', {
            method: 'PATCH', body: { edits: { ...prior.review?.edits, ...edits }, reviewed: false },
          });
        }
      }
      const key = idempotencyKey.current ??= crypto.randomUUID();
      const query = {
        source, target: String(values.get('target')), mode: String(values.get('mode')),
        multiple: String(values.has('multiple')), seo: String(values.has('seo')),
        sourceUrl: String(values.get('sourceUrl') ?? '').trim(), companyId: String(values.get('companyId') ?? ''), retryOf: retry?.id,
      };
      if (source === 'text' || source === 'url') {
        return (await apiRequest<AiImportSession>(endpoint + '/sessions', { method: 'POST', query, idempotencyKey: key, body: { value: String(values.get('value') ?? '') } })).data;
      }
      if (source === 'image' || source === 'pdf') {
        const input = new FormData();
        preview.files.forEach((file) => input.append(source === 'image' ? 'images' : 'pdf', file));
        const selection = source === 'pdf' ? { startPage: String(values.get('startPage') ?? ''), endPage: String(values.get('endPage') ?? '') } : {};
        const controller = new AbortController();
        uploadController.current = controller;
        setUploadProgress(0);
        try {
          return await uploadMultipart<AiImportSession>(endpoint + '/sessions/' + (source === 'image' ? 'images' : 'pdf') + '?' + toSearchParams({ ...query, ...selection }), input,
            { idempotencyKey: key, signal: controller.signal, onProgress: setUploadProgress });
        } finally { uploadController.current = null; }
      }
      const file = values.get('file') as File;
      return (await apiRequest<AiImportSession>(endpoint + '/sessions/upload', {
        method: 'POST', query: { ...query, worksheet, filename: file.name }, idempotencyKey: key, contentType: 'application/octet-stream', file,
      })).data;
    },
    onSuccess: (data, { preview }) => {
      rememberPreview(data.id, preview);
      saveSession(data);
      setPublication(false);
      setParams((current) => { const next = new URLSearchParams(current); next.set('session', data.id); return next; });
      idempotencyKey.current = null;
    },
    onError: (error) => {
      if (error instanceof DOMException && error.name === 'AbortError') setUploadCancelled(true);
    },
  });
  const update = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'cancel' | 'complete' }) =>
      apiRequest<AiImportSession>(endpoint + '/sessions/' + id + '/' + action, { method: 'POST' }),
    onSuccess: ({ data }) => { saveSession(data); void detail.refetch(); },
  });

  function clearIntake() {
    setConfigRevision((value) => value + 1);
    idempotencyKey.current = null;
    setClientError('');
    setFiles([]);
    setPdfFile(undefined);
    setPdfPages(0);
    setPreviewPage(1);
    setTextValue('');
    setUrlValue(retry?.url?.originalUrl ?? '');
    setUploadCancelled(false);
    setTarget(retry?.options.target ?? initialTarget ?? 'job');
    start.reset();
    inspectSpreadsheet.reset();
  }
  function pickSource(kind: AiImportSourceKind) {
    clearIntake();
    setSource(kind);
    setConfigured(true);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (retry) values.set('target', retry.options.target);
    const file = values.get('file');
    setClientError('');
    if (source === 'url' && !urlDomain(urlValue.trim())) {
      setClientError('Enter a public HTTP or HTTPS URL without credentials.');
      return;
    }
    if (file instanceof File && file.size > (config.data?.maxFileBytes ?? 0)) {
      setClientError('The file exceeds the upload limit.');
      return;
    }
    if (spreadsheetKind) {
      if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.' + spreadsheetKind) || file.size === 0) {
        setClientError('Choose a nonempty .' + spreadsheetKind + ' file.');
        return;
      }
      if (!selectedSheet) {
        inspectSpreadsheet.mutate({ kind: spreadsheetKind, target: String(values.get('target')), file });
        return;
      }
      if (values.get('target') === 'job' && values.has('multiple') && selectedSheet.rowCount > AI_IMPORT_SPREADSHEET_JOBS) {
        setClientError('Use up to ' + AI_IMPORT_SPREADSHEET_JOBS + ' data rows per job import.');
        return;
      }
    }
    if (source === 'image' && !files.length) {
      setClientError('Choose or paste at least one image.');
      return;
    }
    if (source === 'pdf') {
      if (!pdfFile || !pdfPages) {
        setClientError('Choose a readable PDF first.');
        return;
      }
      const startPage = Number(values.get('startPage') || 1);
      const endPage = Number(values.get('endPage') || pdfPages);
      if (pdfPages > (config.data?.maxPdfPages ?? 0) || startPage > endPage || endPage > pdfPages) {
        setClientError('Use a PDF within the page limit and a valid page range.');
        return;
      }
    }
    setUploadCancelled(false);
    start.mutate({ values, preview: {
      files: source === 'image' ? files : source === 'pdf' && pdfFile ? [pdfFile] : [],
      text: source === 'text' ? textValue : undefined, sheet: selectedSheet,
    } });
  }

  const chooseFiles = (images: File[]) => {
    setFiles(images);
    setClientError('');
    setUploadCancelled(false);
    idempotencyKey.current = null;
    start.reset();
  };
  const configEnabled = config.data?.enabled && !!config.data.targets.length;
  const ready = session && !isActive(session.status) && !!session.items?.length;
  const snapshot = session && sourcePreviews.get(session.id);
  const sheetKind = session?.sourceKind === 'xlsx' || session?.sourceKind === 'csv' ? session.sourceKind : undefined;
  return <div className="min-w-0 space-y-4">
    <WizardSteps step={step} />
    <section ref={section} tabIndex={-1} aria-label={steps[step]} className="min-w-0 space-y-4 focus:outline-none">
      {!sessionId && <>
        {config.isPending && <p role="status">Loading import options…</p>}
        <MutationFeedback error={config.error} />
        {config.data && !configEnabled && <Card className="p-4 text-sm text-muted-foreground">
          {config.data.enabled ? 'Your role has no extraction targets.' : 'The Universal AI Importer is disabled.'}
        </Card>}
        {configEnabled && !configured && <SourceCards choose={pickSource} target={initialTarget} />}
        {config.data && configEnabled && configured && <Card className="min-w-0 space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="font-semibold">Configure import</h2><p className="text-sm text-muted-foreground">{sources[source].format}</p></div>
            {!retry && <Button type="button" variant="outline" disabled={start.isPending || inspectSpreadsheet.isPending} onClick={() => setConfigured(false)}>Choose another source</Button>}
          </div>
          {retry && <p className="break-words text-sm text-muted-foreground">Reprocessing {retry.filename ?? sources[retry.sourceKind].format}. {source !== 'url' && 'Provide the original input again.'} <Link className="text-primary underline" to={wizardUrl(retry)}>View earlier import</Link></p>}
          <form key={configRevision} onSubmit={submit} onChange={() => { idempotencyKey.current = null; setClientError(''); setUploadCancelled(false); start.reset(); }}>
            <fieldset className="grid min-w-0 gap-4" disabled={start.isPending || inspectSpreadsheet.isPending}>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid min-w-0 gap-1 text-sm font-medium">Extract
                  <Select name="target" value={chosenTarget ?? ''} disabled={Boolean(retry)} onChange={(event) => setTarget(event.target.value as AiImportOptions['target'])}>
                    {AI_IMPORT_TARGETS.filter((target) => config.data.targets.includes(target))
                      .map((target) => <option key={target} value={target}>{targetLabels[target]}</option>)}
                  </Select>
                </label>
                <label className="grid min-w-0 gap-1 text-sm font-medium">Processing mode
                  <Select name="mode" defaultValue={retry?.options.mode ?? 'automatic'}>{AI_IMPORT_MODES.map((mode) => <option key={mode} value={mode}>{label(mode)}</option>)}</Select>
                </label>
              </div>
              <p className="text-xs text-muted-foreground">Automatic uses Fast for simple sources and can select Smart for complex sources. Smart can use additional requests for PDF ranges or a targeted field recheck. Structured sources can use local parsing.</p>
              {source !== 'url' && <label className="grid min-w-0 gap-1 text-sm font-medium">Source URL (optional)
                <Input name="sourceUrl" type="url" maxLength={2048} placeholder="https://" defaultValue={retry?.options.sourceUrl} />
              </label>}
              {chosenTarget !== 'company' && <JobCatalogPicker entity="companies" label="Existing company (optional)" name="companyId"
                initial={retry?.options.companyId} lookup={can('company:read')} />}
              {source === 'image' ? <ImportImagePicker files={files} onFiles={chooseFiles} onError={setClientError} disabled={start.isPending}
                maxCount={config.data.maxImageCount} maxBytes={config.data.maxFileBytes} maxBatchBytes={config.data.maxImageBatchBytes} />
              : source === 'pdf' ? <div className="min-w-0 space-y-3">
                <label className="grid gap-1 text-sm font-medium">Recruitment PDF
                  <Input type="file" accept={pdfAccept} onChange={(event) => {
                    event.stopPropagation();
                    const selected = event.target.files?.[0];
                    const document = selected ? asPdfFile(selected) : null;
                    const error = selected && !document ? 'Choose a PDF file.' : document && document.size > config.data.maxPdfBytes ? 'The PDF exceeds the upload size limit.' : '';
                    setPdfFile(error ? undefined : document ?? undefined);
                    setPdfPages(0);
                    setPreviewPage(1);
                    setClientError(error);
                    setUploadCancelled(false);
                    idempotencyKey.current = null;
                    start.reset();
                  }} />
                </label>
                <p className="text-xs text-muted-foreground">{config.data.maxPdfBytes / 1_000_000} MB · {config.data.maxPdfPages} pages maximum</p>
                {pdfFile && <ImportPdfPreview file={pdfFile} page={previewPage} onPage={setPreviewPage} onPageCount={setPdfPages} />}
                {pdfPages > config.data.maxPdfPages && <p role="alert" className="text-sm text-destructive">This PDF exceeds the page limit.</p>}
                {pdfPages > 0 && <div key={pdfFile?.name + '-' + pdfPages} className="grid gap-2 rounded border border-border p-3 sm:grid-cols-2">
                  <p className="text-xs text-muted-foreground sm:col-span-2">Optional page range. Leave both blank to include the full PDF.</p>
                  <label className="text-sm">Start page<Input name="startPage" type="number" min={1} max={pdfPages} step={1} placeholder="1" defaultValue={retry?.pdf?.range.start} /></label>
                  <label className="text-sm">End page<Input name="endPage" type="number" min={1} max={pdfPages} step={1} placeholder={String(pdfPages)} defaultValue={retry?.pdf?.range.end} /></label>
                </div>}
              </div>
              : spreadsheetKind ? <div key={spreadsheetKind} className="min-w-0 space-y-3">
                <label className="grid min-w-0 gap-1 text-sm font-medium">Spreadsheet file
                  <Input name="file" type="file" accept={acceptedTypes[spreadsheetKind]} required onChange={() => inspectSpreadsheet.reset()} />
                </label>
                {spreadsheetKind === 'xlsx' && inspectSpreadsheet.data && <label className="grid min-w-0 gap-1 text-sm font-medium">Worksheet
                  <Select value={worksheet} onChange={(event) => setWorksheet(Number(event.target.value))}>
                    {inspectSpreadsheet.data.worksheets.map((sheet) => <option key={sheet.index} value={sheet.index}>{sheet.name}</option>)}
                  </Select>
                </label>}
                {selectedSheet && <SpreadsheetPreview sheet={selectedSheet} kind={spreadsheetKind} />}
              </div>
              : <label key={source} className="grid min-w-0 gap-1 text-sm font-medium">{source === 'text' ? 'Source text' : 'Public URL'}
                {source === 'text' ? <><Textarea name="value" rows={6} required maxLength={config.data.maxInputChars} value={textValue} onChange={(event) => setTextValue(event.target.value)} />
                  <span className="text-xs text-muted-foreground">{textValue.length} / {config.data.maxInputChars} characters</span></>
                  : <>
                    <Input name="value" type="url" maxLength={2048} required placeholder="https://" value={urlValue} onChange={(event) => setUrlValue(event.target.value)} />
                    {urlDomain(urlValue.trim()) && <span className="break-all text-xs text-muted-foreground">Source domain · {urlDomain(urlValue.trim())}</span>}
                    <span className="text-xs text-muted-foreground">Use a public page or PDF you are authorized to import.</span>
                  </>}
              </label>}
              <label className="flex items-center gap-2 text-sm"><input name="multiple" type="checkbox" defaultChecked={retry?.options.multiple ?? true} /> Extract multiple records</label>
              {config.data.seoEnabled && <label className="flex items-center gap-2 text-sm"><input name="seo" type="checkbox" defaultChecked={retry?.options.seo} /> Include SEO suggestions</label>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={start.isPending || selectedSheet?.rowCount === 0 || (source === 'pdf' && (!pdfPages || pdfPages > config.data.maxPdfPages))}>
                  {start.isPending ? 'Submitting…' : inspectSpreadsheet.isPending ? 'Validating spreadsheet…' : spreadsheetKind && !selectedSheet ? 'Preview spreadsheet'
                    : source === 'url' ? 'Fetch and extract' : 'Start import'}
                </Button>
                <Button type="button" variant="ghost" onClick={clearIntake}>Clear and reset</Button>
              </div>
            </fieldset>
            {(source === 'image' || source === 'pdf') && start.isPending && <div className="mt-3 space-y-2">
              <p className="text-sm" role="status">{uploadProgress === 100 ? 'Validating upload' : 'Uploading · ' + uploadProgress + '%'}</p>
              <progress className="w-full" max={100} value={uploadProgress} aria-label="File upload progress" />
              <Button type="button" variant="outline" size="sm" onClick={() => uploadController.current?.abort()}>Cancel upload</Button>
            </div>}
            {uploadCancelled && <p className="mt-2 text-sm" role="status">Upload cancelled.</p>}
            {clientError && <p role="alert" className="mt-2 text-sm text-destructive">{clientError}</p>}
            <MutationFeedback error={inspectSpreadsheet.error ?? (!uploadCancelled && start.error ? start.error : null)} />
          </form>
        </Card>}
      </>}
      {sessionId && !session && (detail.isFetching ? <p role="status">Loading import…</p> : detail.isError
        ? <p role="alert" className="text-destructive">{errorText(detail.error)}</p> : <p role="alert">Invalid import ID.</p>)}
      {session && <Card className="min-w-0 space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-semibold">{ready ? targetLabels[session.options.target] + ' · ' + sources[session.sourceKind].format : 'Import progress'}</h2>
            <p className="break-words text-sm text-muted-foreground" role="status">{label(session.status)}{session.model && ' · ' + session.model}</p>
            {session.routing && <p className="break-words text-sm text-muted-foreground">{label(session.routing.mode)} · {session.routing.reason}</p>}</div>
          <div className="flex flex-wrap gap-2">
            {isActive(session.status) && <Button size="sm" variant="outline" loading={update.isPending}
              onClick={() => update.mutate({ id: session.id, action: 'cancel' })}>Cancel import</Button>}
            {!isActive(session.status) && !ready && <Button size="sm" asChild><Link to={retryUrl(session)}>Retry import</Link></Button>}
            {publication && (session.status === 'review_required' || session.status === 'partially_failed') &&
              <Button size="sm" variant="outline" loading={update.isPending} onClick={() => update.mutate({ id: session.id, action: 'complete' })}>Mark import complete</Button>}
            <Button size="sm" variant="ghost" asChild><Link to={importPath} onClick={() => { clearIntake(); setConfigured(false); }}>New import</Link></Button>
          </div>
        </div>
        <MutationFeedback error={update.error ?? (session ? detail.error : null)} />
        {isActive(session.status) && <ol aria-label="Backend processing stages" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {processingStages.map(([status, title], index) => {
            const current = processingStages.findIndex(([entry]) => entry === session.status);
            return <li key={status} aria-current={session.status === status ? 'step' : undefined} className="rounded-lg border bg-muted/30 p-3 text-sm">
              <span className="block font-medium">{title}</span>
              <span className="text-xs text-muted-foreground">{index < current ? 'Completed' : index === current ? 'In progress' : 'Waiting'}</span>
            </li>;
          })}
        </ol>}
        {session.pdfProgress && <p role="status" className="text-sm">{session.pdfProgress.processedRanges} of {session.pdfProgress.totalRanges} PDF ranges processed
          {session.pdfProgress.currentRange && ' · Pages ' + session.pdfProgress.currentRange.start + '–' + session.pdfProgress.currentRange.end}
          {session.pdfProgress.failedRanges.length > 0 && ' · ' + session.pdfProgress.failedRanges.length + ' ranges failed'}</p>}
        {session.failure && <p role="alert" className="break-words text-sm text-destructive">{session.failure.message}</p>}
        {!ready && <UrlSourceDetails session={session} />}
        {session.duplicateSourceId && <p className="text-sm">This source was imported before. <Link className="text-primary underline" to={importPath + '?session=' + session.duplicateSourceId}>View previous import</Link>.</p>}
        {!!session.warnings?.length && <ul className="list-inside list-disc space-y-1 break-words text-sm text-muted-foreground">{session.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
        {!!session.imageIssues?.length && !ready && <ImageIssues issues={session.imageIssues} />}
      </Card>}
      {ready && <UniversalImportReview key={session.id} session={session} originals={snapshot?.files ?? []}
        publication={publication} onPublication={setPublication}
        preview={<>
          <UrlSourceDetails session={session} />
          {session.options.sourceUrl && <p className="break-all text-sm text-muted-foreground">{session.options.sourceUrl}</p>}
          {session.filename && <p className="break-words text-sm text-muted-foreground">{session.filename}</p>}
          {snapshot?.text && <pre tabIndex={0} className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-sans text-sm">{snapshot.text}</pre>}
          {snapshot?.sheet && sheetKind && <SpreadsheetPreview sheet={snapshot.sheet} kind={sheetKind} />}
          {!snapshot && !session.url && !session.pdf && session.sourceKind !== 'image' && <p className="text-sm text-muted-foreground">Open a record’s source evidence to see retained excerpts.</p>}
        </>}
        renderEvidence={(item, index, selectImage, selectPage) => <ItemReview key={index} item={item} index={index} selectImage={selectImage} selectPage={selectPage} />}
        onFiles={(originals) => rememberPreview(session.id, { ...snapshot, files: originals })} onSession={saveSession}
        onRefresh={() => { void detail.refetch(); void cache.invalidateQueries({ queryKey: [...queryKey, 'history'] }); }} />}
    </section>
  </div>;
}

export default function UniversalImportsPage() {
  const { module } = useParams();
  const [params] = useSearchParams();
  const { can } = useAdminPerms();
  const retryId = params.get('retry');
  const validRetry = Boolean(retryId && /^[a-f\d]{24}$/i.test(retryId));
  const retry = useQuery({
    queryKey: [...queryKey, 'retry', retryId], enabled: validRetry,
    queryFn: ({ signal }) => apiRequest<AiImportSession>(endpoint + '/sessions/' + retryId, { signal }).then(({ data }) => data),
  });
  const preset = AI_IMPORT_SOURCE_KINDS.find((source) => sources[source].slug === module);
  const initialTarget = module === 'company' ? 'company' : module === 'hiring-update' ? 'hiring_update' : undefined;
  const readAI = can('ai:read');
  const modules = [
    { slug: 'company', title: 'Company Importer', enabled: can('company:update') },
    { slug: 'hiring-update', title: 'Hiring Update Importer', enabled: can('article:create') },
    { slug: 'history', title: 'Import History', enabled: true },
    { slug: 'usage', title: 'AI Usage', enabled: readAI },
    { slug: 'settings', title: 'AI Settings', enabled: readAI },
  ];
  const direct = [
    ...AI_IMPORT_SOURCE_KINDS.map((source) => ({ ...sources[source], enabled: can('job:create') })), ...modules,
  ];
  const known = !module || direct.some(({ slug }) => slug === module);
  return <div className="min-w-0 space-y-5">
    <PageHeader title="AI Universal Importer" description="Review source evidence and turn hiring information into editable CMS records."
      actions={<Button variant="outline" asChild><Link to={importPath}><SparklesIcon /> Import workspace</Link></Button>} />
    <nav aria-label="Importer modules" className="flex flex-wrap gap-2">
      {direct.filter(({ enabled }) => enabled).map(({ slug, title }) => <Button key={slug} size="sm" variant={module === slug ? 'default' : 'outline'} asChild>
        <Link to={importPath + '/' + slug} aria-current={module === slug ? 'page' : undefined}>{title}</Link>
      </Button>)}
    </nav>
    {!known ? <p role="alert">This importer module could not be found.</p>
      : module === 'history' ? <ImportHistory />
      : module === 'usage' || module === 'settings' ? readAI ? module === 'usage' ? <ImportUsage /> : <ImportSettings />
        : <p role="alert">Your role cannot read AI settings or usage.</p>
      : retryId && (!validRetry || retry.isError) ? <p role="alert" className="text-destructive">{validRetry ? errorText(retry.error) : 'Invalid import ID.'}</p>
      : validRetry && retry.isPending ? <p role="status">Loading earlier import…</p>
      : <Wizard key={(module ?? 'home') + ':' + (retryId ?? '')} preset={retry.data?.sourceKind ?? preset} initialTarget={initialTarget} retry={retry.data} />}
  </div>;
}
