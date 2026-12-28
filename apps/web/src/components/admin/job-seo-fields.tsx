import { useMutation, useQuery } from '@tanstack/react-query';
import type { AdminJobDetailsInput } from '@jobsetu/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { adminAiService, aiImportError } from '@/services/admin-ai.service';
import { MutationFeedback } from './admin-data';
import { selectedCatalogLabels } from './job-catalog-picker';
import { MediaPicker } from './media-picker';

function compact(text: string, max: number) {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (normalized.length <= max) return normalized;
  const boundary = normalized.lastIndexOf(' ', max - 1);
  return normalized.slice(0, boundary > max / 2 ? boundary : max - 1) + '…';
}

export function JobSeoFields({ detail, jobId, companyName, onEdit }: {
  detail?: AdminJobDetailsInput; jobId?: string; companyName?: string;
  onEdit?: (field: 'metaTitle' | 'metaDescription' | 'socialImage', value: string) => void;
}) {
  const { can } = useAdminPerms();
  const section = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState(detail?.slug ?? '');
  const [title, setTitle] = useState(detail?.seo?.metaTitle ?? '');
  const [description, setDescription] = useState(detail?.seo?.metaDescription ?? '');
  const [image, setImage] = useState(detail?.seo?.socialImage ?? '');
  const [source, setSource] = useState({ title: '', company: '', description: '' });

  const readSource = useCallback(() => {
    const form = section.current?.closest('form');
    const data = form ? new FormData(form) : new FormData();
    const company = selectedCatalogLabels(form ?? null, 'companyId')[0];
    return { title: String(data.get('title') ?? '').trim(), company: company && !company.startsWith('Selected record · ') ? company : companyName ?? '',
      description: String(data.get('description') ?? '').trim() };
  }, [companyName]);
  useEffect(() => {
    const form = section.current?.closest('form');
    if (!form || !open) return;
    const refresh = () => setSource(readSource());
    refresh();
    form.addEventListener('input', refresh);
    form.addEventListener('job-catalog-change', refresh);
    return () => { form.removeEventListener('input', refresh); form.removeEventListener('job-catalog-change', refresh); };
  }, [open, readSource]);

  const canGenerate = can('ai:generate_seo');
  const ai = useQuery({ queryKey: ['admin', 'ai-job-seo'], queryFn: adminAiService.jobSeoOptions, enabled: canGenerate && open, staleTime: 60_000 });
  const suggest = useMutation({ mutationFn: (verified: ReturnType<typeof readSource>) => adminAiService.suggestJobSeo({ ...verified, jobId }) });
  const currentSuggestion = suggest.variables?.title === source.title && suggest.variables.company === source.company
    && suggest.variables.description === source.description ? suggest.data : undefined;
  const suggestedTitle = compact(source.title && source.company ? source.title + ' at ' + source.company : source.title, 70);
  const suggestedDescription = compact(source.description, 170);
  const canPickMedia = ['article:read', 'article:create', 'article:update', 'company:update', 'company:manage'].some(can);
  function fill(metaTitle: string | null, metaDescription: string | null) {
    if (!title && metaTitle) { setTitle(metaTitle); onEdit?.('metaTitle', metaTitle); }
    if (!description && metaDescription) { setDescription(metaDescription); onEdit?.('metaDescription', metaDescription); }
  }

  return <details ref={section} onToggle={(event) => setOpen(event.currentTarget.open)}
    onInvalidCapture={(event) => { event.currentTarget.open = true; }} className="space-y-4 rounded-lg border border-border p-4">
    <summary className="cursor-pointer font-medium">Advanced SEO</summary>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">URL slug
        <Input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={160} value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="Generated if blank" />
        <span className="text-xs text-muted-foreground">The unique part after /jobs/ in the public link.</span>
      </label>
      <label className="grid gap-1 text-sm">SEO title
        <Input name="metaTitle" maxLength={70} value={title} onChange={(event) => { setTitle(event.target.value); onEdit?.('metaTitle', event.target.value); }} />
        <span className="text-xs text-muted-foreground">Used for search results and the Open Graph sharing title.</span>
      </label>
      <label className="grid gap-1 text-sm">Meta description
        <Textarea name="metaDescription" maxLength={170} rows={2} value={description}
          onChange={(event) => { setDescription(event.target.value); onEdit?.('metaDescription', event.target.value); }} />
        <span className="text-xs text-muted-foreground">An accurate summary for search results and Open Graph previews.</span>
      </label>
      <div><label className="grid gap-1 text-sm">Social sharing image URL
        <Input name="socialImage" value={image} onChange={(event) => { setImage(event.target.value); onEdit?.('socialImage', event.target.value); }} />
        <span className="text-xs text-muted-foreground">The image used in link previews on social platforms.</span>
      </label>
        {canPickMedia && <MediaPicker onSelect={(url) => { setImage(url); onEdit?.('socialImage', url); }} />}
      </div>
    </div>
    <p className="text-xs text-muted-foreground">The canonical URL uses the public job link. Indexing follows publication status and site SEO settings.
      {can('setting:read') && <> Manage overrides in <Link className="underline" to="/admin/seo?section=metadata">Page Metadata</Link>.</>}
    </p>
    <div className="rounded-md bg-muted p-3">
      <h3 className="text-sm font-medium">Search result preview</h3>
      <p className="break-all text-xs text-muted-foreground">{window.location.origin}/jobs/{slug || '[generated slug]'}</p>
      <p className="break-words text-sm font-semibold text-primary">{title || suggestedTitle || 'Job title'}</p>
      {(description || suggestedDescription) && <p className="break-words text-sm">{description || suggestedDescription}</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={!suggestedTitle && !suggestedDescription || Boolean(title && description)}
        onClick={() => fill(suggestedTitle, suggestedDescription)}>Fill empty SEO fields</Button>
      {ai.data?.available && <Button type="button" variant="outline" size="sm" disabled={!source.title || !source.company || !source.description || suggest.isPending}
        onClick={() => suggest.mutate(readSource())}>{suggest.isPending ? 'Requesting suggestion…' : 'Suggest with Gemini'}</Button>}
    </div>
    {ai.data?.available && <p className="text-xs text-muted-foreground">Use Gemini after checking the job description against its source.</p>}
    <MutationFeedback error={aiImportError(suggest.error, 'job')} />
    {currentSuggestion && <div className="space-y-1 rounded-md border p-3 text-sm">
      <p>{currentSuggestion.metaTitle}</p><p>{currentSuggestion.metaDescription}</p>
      {currentSuggestion.metaTitle || currentSuggestion.metaDescription
        ? <Button type="button" variant="outline" size="sm" disabled={Boolean(title && description)}
          onClick={() => fill(currentSuggestion.metaTitle, currentSuggestion.metaDescription)}>Use suggestion in empty fields</Button>
        : <p>No unique, source-supported suggestion was found.</p>}
    </div>}
  </details>;
}
