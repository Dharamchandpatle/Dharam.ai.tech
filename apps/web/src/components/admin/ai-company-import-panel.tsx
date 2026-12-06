import { useMutation, useQuery } from '@tanstack/react-query';
import { ClipboardIcon, SparklesIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { adminAiService, aiImportError, type AiCompanyResult } from '@/services/admin-ai.service';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/form-controls';
import { humanize, MutationFeedback } from './admin-data';
import { companyFieldLabels, type CompanyField } from './company-form-fields';

function label(key: string) {
  return companyFieldLabels[key as CompanyField] ?? humanize(key.replace(/([A-Z])/g, ' $1').toLowerCase());
}

export function AiCompanyImportPanel({ existingCompanyId, result, onResult, onReviewCompany, disabled }: {
  existingCompanyId?: string;
  result: AiCompanyResult | null;
  onResult: (result: AiCompanyResult) => void;
  onReviewCompany?: (id: string, result: AiCompanyResult) => void;
  disabled?: boolean;
}) {
  const { can } = useAdminPerms();
  const id = useId();
  const [text, setText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [includeSeo, setIncludeSeo] = useState(false);
  const [pasteMessage, setPasteMessage] = useState('');
  const options = useQuery({ queryKey: ['admin', 'ai-company-options'], queryFn: adminAiService.companyOptions, staleTime: 60_000 });
  const extract = useMutation({ mutationFn: adminAiService.extractCompany, onSuccess: onResult });
  const max = options.data?.maxInputChars ?? 30_000;
  const enabled = options.data?.enabled && options.data.configured;
  const busy = disabled || extract.isPending;

  async function paste() {
    try {
      setText(await navigator.clipboard.readText());
      setPasteMessage('');
    } catch {
      setPasteMessage('Clipboard access is unavailable. Paste directly into the company information box.');
    }
  }

  return <>
    <Card className="min-w-0 space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Paste company information</h2>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void paste()}><ClipboardIcon /> Paste from clipboard</Button>
      </div>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (busy || !enabled || !text.trim() || text.length > max) return;
        extract.mutate({ text, sourceUrl: sourceUrl.trim() || undefined, existingCompanyId,
          includeSeo: Boolean(includeSeo && options.data?.seoEnabled && can('ai:generate_seo')) });
      }}>
        <div className="space-y-1.5">
          <label htmlFor={id} className="text-sm font-medium">Company information</label>
          <Textarea id={id} value={text} onChange={(event) => setText(event.target.value)} rows={8}
            aria-describedby={id + '-count'} aria-invalid={text.length > max} disabled={busy}
            placeholder="Paste an official company About page, authorized LinkedIn content, or a hiring document excerpt." required />
          <p id={id + '-count'} className={text.length > max ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
            {text.length.toLocaleString()} / {max.toLocaleString()} characters
          </p>
          {pasteMessage && <p className="text-sm" role="status">{pasteMessage}</p>}
        </div>
        <label className="grid gap-1.5 text-sm font-medium">Source URL (optional)
          <Input type="url" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} maxLength={500} placeholder="https://…" disabled={busy} />
        </label>
        {options.data?.seoEnabled && can('ai:generate_seo') && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={includeSeo} onChange={(event) => setIncludeSeo(event.target.checked)} disabled={busy} />
          Include SEO suggestions
        </label>}
        {options.isError && <div className="space-y-2"><MutationFeedback error={options.error} />
          <Button type="button" variant="outline" size="sm" onClick={() => void options.refetch()}>Retry loading AI settings</Button>
        </div>}
        {options.data && !enabled && <MutationFeedback message={options.data.enabled
          ? 'The selected AI provider needs configuration. You can still use the company form.'
          : 'AI company extraction is disabled. You can still use the company form.'} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={extract.isPending} disabled={busy || !enabled || !text.trim() || text.length > max}>
            {!extract.isPending && <SparklesIcon />}
            {extract.isPending ? 'Extracting…' : result ? 'Re-extract company' : 'Extract company with AI'}
          </Button>
          <Button type="button" variant="outline" disabled={busy || !text} onClick={() => { setText(''); setPasteMessage(''); }}>Clear text</Button>
        </div>
      </form>
    </Card>
    {(result || extract.isPending || extract.isError) && <Card className="min-w-0 space-y-4 p-4 sm:p-6" aria-busy={extract.isPending}>
      <h2 className="font-semibold">Company extraction results</h2>
      {extract.isPending && <p role="status" className="text-sm text-muted-foreground">Reading source evidence and checking the company directory…</p>}
      <MutationFeedback error={aiImportError(extract.error, 'company')} />
      {result && <>
        <div className="grid gap-3 sm:grid-cols-3">
          {[[result.extractedCount, 'Extracted fields'], [result.missingRequired.length, 'Missing required fields'], [result.duplicateCount, 'Possible duplicates']]
            .map(([count, name]) => <div key={name} className="rounded-lg border bg-background p-3">
              <strong className="text-lg">{count}</strong><p className="text-sm text-muted-foreground">{name}</p>
            </div>)}
        </div>
        {result.warnings.length > 0 && <div className="space-y-1 rounded-lg border border-primary/35 bg-primary-soft p-3">
          <h3 className="text-sm font-semibold">Extraction warnings</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{result.warnings.map((warning) =>
            <li key={warning.field + warning.code}><strong>{label(warning.field)}</strong> · {warning.message}</li>)}</ul>
        </div>}
        {result.duplicates.length > 0 && <div className="space-y-2">
          <h3 className="text-sm font-semibold">Matching companies</h3>
          <ul className="space-y-2">{result.duplicates.map((duplicate) => <li key={duplicate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <div className="min-w-0"><strong className="break-words">{duplicate.name}</strong>
              <p className="break-all text-muted-foreground">{duplicate.reason === 'same-name' ? 'Matching name' : 'Matching website'}{duplicate.website && ' · ' + duplicate.website}</p>
            </div>
            {onReviewCompany && duplicate.id !== existingCompanyId && <Button type="button" size="sm" variant="outline" disabled={busy}
              onClick={() => onReviewCompany(duplicate.id, result)}>Review existing {duplicate.name}</Button>}
            {!onReviewCompany && can('company:update') && can('company:read') && <Button asChild size="sm" variant="outline">
              <Link to={'/admin/companies/' + duplicate.id}>Open {duplicate.name}</Link>
            </Button>}
          </li>)}</ul>
        </div>}
        <details className="space-y-3 rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Source evidence and review-only facts</summary>
          <ul className="grid gap-2 md:grid-cols-2">
            {Object.entries(result.fields).filter(([, field]) => field.status !== 'missing' || field.evidence.length > 0).map(([key, field]) =>
              <li className="min-w-0 break-words rounded-md border p-3 text-sm" key={key}>
                <strong>{label(key)}</strong> · {humanize(field.status)}
                {['shortDescription', 'productsAndServices', 'specializations'].includes(key) && ' · Review only'}
                {field.value != null && <p>{Array.isArray(field.value) ? field.value.join(' · ') : field.value}</p>}
                {field.evidence.map((quote) => <blockquote key={quote} className="mt-1 border-l-2 pl-2 text-muted-foreground">{quote}</blockquote>)}
              </li>)}
          </ul>
        </details>
      </>}
    </Card>}
  </>;
}
