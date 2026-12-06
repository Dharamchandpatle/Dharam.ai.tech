import { useMutation, useQuery } from '@tanstack/react-query';
import { ClipboardIcon, SparklesIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { adminAiService, aiImportError, type AiCatalogMatch, type AiJobResult } from '@/services/admin-ai.service';
import { humanize, MutationFeedback } from './admin-data';
import { recordKinds, type ImportRecord } from './import-record-sheet';
import { JobCatalogPicker, type JobCatalog, type JobCatalogChoice } from './job-catalog-picker';
import { jobFieldLabels, type JobField } from './job-form-draft';

function fieldLabel(key: string) {
  return jobFieldLabels[key as JobField] ?? humanize(key.replace(/([A-Z])/g, ' $1').toLowerCase());
}

function showValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(showValue).join(' · ');
  if (value && typeof value === 'object') return Object.entries(value)
    .filter(([, entry]) => entry != null)
    .map(([key, entry]) => fieldLabel(key) + ' ' + showValue(entry)).join(' · ');
  return value == null ? '' : String(value);
}

function CandidateMatch({ title, match, entity, onPick, onCreate }: {
  title: string;
  match: AiCatalogMatch;
  entity?: JobCatalog;
  onPick: (entity: JobCatalog, row: JobCatalogChoice) => void;
  onCreate: (record: ImportRecord) => void;
}) {
  const { can } = useAdminPerms();
  const fields = typeof match.input === 'string' ? { name: match.input } : match.input;
  const input = fields.name || ('state' in fields && (fields.state || fields.country)) || '';
  const canCreate = entity && can(recordKinds[entity].permission) && match.status !== 'matched';
  return <li className="min-w-0 space-y-2 rounded-lg border p-3">
    <div className="flex flex-wrap items-center gap-x-2 text-sm">
      <strong className="break-words">{title}{input && ' · ' + input}</strong>
      <span className="text-muted-foreground">{humanize(match.status)}</span>
    </div>
    {match.candidates.map((row) => <div key={row.id} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-0 break-words">{[row.name, row.state, row.country].filter(Boolean).join(' · ')}</span>
      {entity && match.selected?.id !== row.id && <Button type="button" variant="outline" size="sm" onClick={() => onPick(entity, row)}>Use {row.name}</Button>}
    </div>)}
    {canCreate && <Button type="button" variant="outline" size="sm" onClick={() => onCreate({ ...fields, entity, name: input })}>
      Create {recordKinds[entity].label}
    </Button>}
  </li>;
}

export function AiJobImportPanel({ result, onExtract, onReset, onPick, onCreate, disabled, initialCompanyId = '' }: {
  result: AiJobResult | null;
  onExtract: (result: AiJobResult) => void;
  onReset: () => void;
  onPick: (entity: JobCatalog, row: JobCatalogChoice) => void;
  onCreate: (record: ImportRecord) => void;
  disabled?: boolean;
  initialCompanyId?: string;
}) {
  const { can } = useAdminPerms();
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [includeSeo, setIncludeSeo] = useState(false);
  const [pasteIssue, setPasteIssue] = useState('');
  const [pickerVersion, setPickerVersion] = useState(0);
  const options = useQuery({ queryKey: ['admin', 'ai-job-options'], queryFn: adminAiService.options, staleTime: 60_000 });
  const maxChars = options.data?.maxInputChars ?? 30_000;
  const ready = options.data?.enabled && options.data.configured;
  const extract = useMutation({
    mutationFn: adminAiService.extract,
    onSuccess: onExtract,
  });
  const busy = disabled || extract.isPending;
  async function paste() {
    try {
      if (!navigator.clipboard?.readText) throw new Error();
      const clipboard = await navigator.clipboard.readText();
      setText(clipboard);
      setPasteIssue('');
    } catch {
      setPasteIssue('Clipboard access is unavailable. Paste directly into the hiring information box.');
    }
  }
  return <>
    <Card className="space-y-4 p-4 sm:p-6" aria-labelledby="import-paste-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="import-paste-title" className="text-base font-semibold">Step 1 · Paste hiring information</h2>
        <Button type="button" variant="outline" size="sm" onClick={() => void paste()} disabled={busy}>
          <ClipboardIcon /> Paste from clipboard
        </Button>
      </div>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (busy || !ready || !text.trim() || text.length > maxChars) return;
        extract.mutate({ text, sourceUrl: url.trim() || undefined, companyId: companyId || undefined,
          includeSeo: Boolean(includeSeo && options.data?.seoEnabled && can('ai:generate_seo')) });
      }}>
        <label className="grid gap-2 text-sm font-medium">Hiring information
          <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={9}
            placeholder="Paste a hiring post or the text of an official notice." required disabled={busy}
            aria-describedby="ai-character-count" aria-invalid={text.length > maxChars} />
        </label>
        <p id="ai-character-count" className={'text-xs ' + (text.length > maxChars ? 'text-destructive' : 'text-muted-foreground')}>
          {text.length.toLocaleString()} / {maxChars.toLocaleString()} characters
          {text.length > maxChars && ' · Shorten the text to extract it.'}
        </p>
        {pasteIssue && <p role="status" className="text-sm">{pasteIssue}</p>}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium">Source URL (optional)
            <Input type="url" maxLength={500} placeholder="https://…" value={url} onChange={(event) => setUrl(event.target.value)} disabled={busy} />
          </label>
          <fieldset disabled={busy} className="min-w-0">
            <JobCatalogPicker key={pickerVersion} entity="companies" label="Source company (optional)" lookup={can('company:read')}
              initial={companyId}
              onSelect={([id]) => setCompanyId(id ?? '')} />
          </fieldset>
        </div>
        {options.data?.seoEnabled && can('ai:generate_seo') && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={includeSeo} onChange={(event) => setIncludeSeo(event.target.checked)} disabled={busy} />
          Include SEO suggestions
        </label>}
        {options.data && !ready && <MutationFeedback message={options.data.enabled
          ? 'The selected AI provider needs configuration. You can still use the job form.'
          : 'AI job extraction is disabled. You can still use the job form.'} />}
        {options.isError && <div className="space-y-2"><MutationFeedback error={options.error} />
          <Button type="button" variant="outline" size="sm" onClick={() => void options.refetch()}>Retry loading AI settings</Button>
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={extract.isPending} disabled={busy || !ready || !text.trim() || text.length > maxChars}>
            {!extract.isPending && <SparklesIcon />}
            {extract.isPending ? 'Extracting…' : result ? 'Re-extract with AI' : 'Extract with AI'}
          </Button>
          <Button type="button" variant="outline" disabled={busy || !text} onClick={() => { setText(''); setPasteIssue(''); }}>Clear text</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => {
            setText(''); setUrl(''); setCompanyId(''); setIncludeSeo(false); setPasteIssue('');
            setPickerVersion((version) => version + 1); extract.reset(); onReset();
          }}>Reset import</Button>
        </div>
        <p className="text-xs text-muted-foreground">Reset clears the source and results. Your job form stays filled.</p>
      </form>
    </Card>
    {(result || extract.isPending || extract.isError) && <Card className="space-y-4 p-4 sm:p-6" aria-labelledby="import-results-title" aria-busy={extract.isPending}>
      <h2 id="import-results-title" className="text-base font-semibold">Step 2 · Extraction results</h2>
      {extract.isPending && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        Reading the source and checking company, taxonomy and duplicate matches…
      </p>}
      <MutationFeedback error={aiImportError(extract.error, 'job')} />
      {result && <>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <div className="rounded-lg border bg-background p-3"><dt className="text-sm text-muted-foreground">Extracted fields</dt>
            <dd className="text-2xl font-semibold">{Object.values(result.fields).filter((field) => field.status === 'extracted').length}</dd>
          </div>
          <div className="rounded-lg border bg-background p-3"><dt className="text-sm text-muted-foreground">Missing required fields</dt>
            <dd className="text-2xl font-semibold">{result.completeness.missingRequired.length}</dd>
          </div>
          <div className="col-span-2 rounded-lg border bg-background p-3 md:col-span-1"><dt className="text-sm text-muted-foreground">Extracted draft completeness</dt>
            <dd className="flex items-center gap-3 text-lg font-semibold">
              <progress className="h-2 min-w-0 flex-1 accent-primary" aria-label="Extracted draft completeness" max={100} value={result.completeness.percent} />
              {result.completeness.percent}%
            </dd>
          </div>
        </dl>
        {result.completeness.missingRequired.length > 0 && <p className="text-sm">
          Needs input · {result.completeness.missingRequired.map(fieldLabel).join(', ')}
        </p>}
        {result.warnings.length > 0 && <div className="rounded-lg border border-primary/35 bg-primary-soft p-3">
          <h3 className="mb-1 text-sm font-semibold">Extraction warnings</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{result.warnings.map((warning, i) =>
            <li className="break-words" key={warning.code + i}><strong>{fieldLabel(warning.field)}</strong> · {warning.message}</li>)}</ul>
        </div>}
        {result.duplicates.length > 0 && <div className="rounded-lg border border-primary/35 bg-card p-3">
          <h3 className="text-sm font-semibold">Possible duplicate jobs</h3>
          <ul className="mt-2 space-y-2 text-sm">{result.duplicates.map((job) => <li key={job.jobId} className="break-words">
            {can('job:read') ? <Link className="font-semibold underline" to={'/admin/jobs?q=' + encodeURIComponent(job.title)}>{job.title}</Link> : <strong>{job.title}</strong>}
            <span> · {job.companyName} · {humanize(job.status)}</span>
            <p className="text-muted-foreground">{job.reasons.map(humanize).join(' · ')}</p>
          </li>)}</ul>
        </div>}
        <details open className="space-y-3 rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Company and taxonomy matches</summary>
          <ul className="grid gap-2 md:grid-cols-2">
            <CandidateMatch title="Company" match={result.matches.company} entity="companies" onPick={onPick} onCreate={onCreate} />
            <CandidateMatch title="Category" match={result.matches.category} entity="categories" onPick={onPick} onCreate={onCreate} />
            {result.matches.locations.map((match, i) => <CandidateMatch key={i} title="Location" match={match} entity="locations" onPick={onPick} onCreate={onCreate} />)}
            {result.matches.skills.map((match, i) => <CandidateMatch key={i} title="Required skill" match={match} entity="skills" onPick={onPick} onCreate={onCreate} />)}
            {result.matches.preferredSkills.map((match, i) => <CandidateMatch key={i} title="Preferred skill · review only" match={match} onPick={onPick} onCreate={onCreate} />)}
          </ul>
        </details>
        <details className="space-y-3 rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Source evidence and review-only details</summary>
          <ul className="grid gap-2 md:grid-cols-2">
            {Object.entries(result.fields).filter(([, field]) => field.evidence.length || showValue(field.value) || field.needsReview)
              .map(([key, field]) => <li key={key} className="min-w-0 break-words rounded-lg border p-3 text-sm">
                <strong>{fieldLabel(key)}</strong> · {humanize(field.status)}{field.needsReview && ' · Review'}
                {showValue(field.value) && <p className="mt-1 whitespace-pre-wrap">{showValue(field.value)}</p>}
                {field.evidence.map((quote, i) => <blockquote className="mt-1 border-l-2 pl-2 text-muted-foreground" key={i}>{quote}</blockquote>)}
              </li>)}
          </ul>
        </details>
      </>}
    </Card>}
  </>;
}
