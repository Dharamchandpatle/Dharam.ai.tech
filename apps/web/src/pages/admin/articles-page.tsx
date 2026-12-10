import { ARTICLE_CATEGORIES, type AdminArticleDTO, type AiImportItem, type ArticleCategory, type ArticleCreateInput, type ArticleUpdateInput } from '@jobsetu/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox, Input, Label, Select, Textarea } from '@/components/ui/form-controls';
import { adminContentService, type AdminArticleQuery } from '@/services/admin-content.service';
import { MediaPicker } from '@/components/admin/media-picker';
import { ApiRequestError } from '@/services/api-client';
import { StaffPermission } from '@/components/admin/admin-data';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { useAuth } from '@/contexts/auth-context';
import { CmsRichText } from '@/components/common/cms-content';
import { ImageField } from '@/components/admin/cms-fields';
import { mediaUrl } from '@/lib/media';

const CATEGORY_LABEL: Record<ArticleCategory, string> = {
  hiring_news: 'Hiring news',
  recruitment_drive: 'Recruitment drive',
  government_notification: 'Government notification',
  exam_result: 'Exam result',
  admit_card: 'Admit card',
  company_update: 'Company update',
  article: 'Article',
  recruitment_announcement: 'Recruitment announcement',
  internship_update: 'Internship update',
  placement_update: 'Placement update',
  platform_announcement: 'Platform announcement',
};
const STATUS_LABEL: Record<NonNullable<AdminArticleQuery['status']>, string> = { draft: 'Draft', review: 'In review', approved: 'Approved', published: 'Published', scheduled: 'Scheduled', archived: 'Archived' };
const STATUS_VARIANT: Record<NonNullable<AdminArticleQuery['status']>, 'default' | 'secondary' | 'outline'> = { draft: 'outline', review: 'outline', approved: 'secondary', published: 'default', scheduled: 'secondary', archived: 'secondary' };
const statusFor = (article: AdminArticleDTO) => article.status === 'published' && article.publishAt && Date.parse(article.publishAt) > Date.now() ? 'scheduled' : article.status;

const dateText = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  return 'Something went wrong. Try again.';
}

/** Article list with status, category and text filters. Every row opens the editor. */
export function AdminArticlesPage() {
  const { can } = useAdminPerms();
  const [params, setParams] = useSearchParams();
  const rawStatus = params.get('status');
  const status = rawStatus && Object.hasOwn(STATUS_LABEL, rawStatus) ? rawStatus as NonNullable<AdminArticleQuery['status']> : '';
  const rawCategory = params.get('category');
  const category = rawCategory && Object.hasOwn(CATEGORY_LABEL, rawCategory) ? rawCategory as ArticleCategory : '';
  const setFilter = (key: 'category' | 'status', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  };
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const filters: AdminArticleQuery = { page, limit: 20, status: status || undefined, category: category || undefined, q: q.trim() || undefined };

  const list = useQuery({
    queryKey: ['admin', 'articles', filters],
    queryFn: ({ signal }) => adminContentService.listArticles(filters, signal),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Articles"
        description="Hiring news, recruitment drives, government notices and career guidance. Drafts stay private until published."
        actions={can('article:create') && (
          <Link to="/admin/articles/new" className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90">
            New article
          </Link>
        )}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
        <div>
          <Label htmlFor="article-search">Search title or slug</Label>
          <Input id="article-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="e.g. railway recruitment" />
        </div>
        <div>
          <Label htmlFor="article-status">Status</Label>
          <Select id="article-status" value={status} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">All statuses</option>
            {(Object.keys(STATUS_LABEL) as NonNullable<AdminArticleQuery['status']>[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="article-category">Category</Label>
          <Select id="article-category" value={category} onChange={(e) => setFilter('category', e.target.value)}>
            <option value="">All categories</option>
            {ARTICLE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
            ))}
          </Select>
        </div>
      </div>

      {list.isPending && <p className="text-sm text-muted-foreground" role="status">Loading articles…</p>}
      {list.isError && <p className="text-sm text-destructive" role="alert">{errorText(list.error)}</p>}
      {list.data && list.data.items.length === 0 && <p className="text-sm text-muted-foreground">No articles match these filters.</p>}

      {list.data && list.data.items.length > 0 && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Title</th>
                  <th scope="col" className="px-4 py-3 font-medium">Category</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 font-medium">Publish date</th>
                  <th scope="col" className="px-4 py-3 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((a) => (
                  <tr key={a.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">
                      <Link to={`/admin/articles/${a.id}`} className="font-medium text-primary hover:underline">{a.title}</Link>
                      <p className="text-xs text-muted-foreground">/articles/{a.slug}</p>
                    </td>
                    <td className="px-4 py-3">{CATEGORY_LABEL[a.category as ArticleCategory] ?? a.category}</td>
                    <td className="px-4 py-3"><Badge variant={STATUS_VARIANT[statusFor(a)]}>{STATUS_LABEL[statusFor(a)]}</Badge></td>
                    <td className="px-4 py-3 tabular-nums">{dateText(a.publishedAt)}</td>
                    <td className="px-4 py-3 tabular-nums">{dateText(a.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {list.data && list.data.pagination.totalPages > 1 && (
        <nav aria-label="Article pages" className="mt-4 flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={!list.data.pagination.hasPrevPage} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
          <span className="text-muted-foreground">Page {list.data.pagination.page} of {list.data.pagination.totalPages}</span>
          <Button variant="outline" size="sm" disabled={!list.data.pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </nav>
      )}
    </>
  );
}

/** Local date and time as the value a datetime-local input expects. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms + 19_800_000).toISOString().slice(0, 16);
}

interface Form {
  title: string;
  slug: string;
  excerpt: string;
  category: ArticleCategory | '';
  tags: string;
  content: string;
  bodyFormat: 'plain' | 'markdown';
  coverImageUrl: string;
  coverAlt: string;
  authorName: string;
  officialSourceUrl: string;
  relatedJobSlugs: string;
  relatedCompanySlugs: string;
  status: AdminArticleDTO['status'];
  publishAt: string;
  metaTitle: string;
  metaDescription: string;
  noindex: boolean;
  canonicalUrl: string;
  socialImage: string;
}

const EMPTY_FORM: Form = {
  title: '',
  slug: '',
  excerpt: '',
  category: ARTICLE_CATEGORIES[0],
  tags: '',
  content: '',
  bodyFormat: 'markdown',
  coverImageUrl: '',
  coverAlt: '',
  authorName: '',
  officialSourceUrl: '',
  relatedJobSlugs: '',
  relatedCompanySlugs: '',
  status: 'draft',
  publishAt: '',
  metaTitle: '',
  metaDescription: '',
  noindex: false,
  canonicalUrl: '',
  socialImage: '',
};

function formFrom(a: AdminArticleDTO): Form {
  return {
    title: a.title,
    slug: a.slug,
    excerpt: a.excerpt ?? '',
    category: a.category as ArticleCategory,
    tags: a.tags.join(', '),
    content: a.markdown ?? a.paragraphs.join('\n\n'),
    bodyFormat: a.markdown !== undefined ? 'markdown' : 'plain',
    coverImageUrl: a.coverImageUrl ?? '',
    coverAlt: a.coverAlt ?? '',
    authorName: a.authorName ?? '',
    officialSourceUrl: a.officialSourceUrl ?? '',
    relatedJobSlugs: a.relatedJobs?.map((row) => row.slug).join(', ') ?? '',
    relatedCompanySlugs: a.relatedCompanies?.map((row) => row.slug).join(', ') ?? '',
    status: a.status,
    publishAt: toLocalInput(a.publishAt),
    metaTitle: a.seo?.metaTitle ?? '',
    metaDescription: a.seo?.metaDescription ?? '',
    noindex: a.seo?.noindex ?? false,
    canonicalUrl: a.seo?.canonicalUrl ?? '',
    socialImage: a.seo?.socialImage ?? '',
  };
}

/**
 * The request body for a save. On an update only changed scheduling and cover fields are sent, so saving unrelated
 * edits never rewrites a publish time (to the minute) or drops an uploaded cover's id.
 */
function bodyFrom(f: Form, original: AdminArticleDTO | null): ArticleCreateInput & ArticleUpdateInput {
  const body: ArticleCreateInput = {
    title: f.title.trim(),
    slug: f.slug.trim() || undefined,
    excerpt: f.excerpt.trim() || null,
    content: f.content.replace(/\r\n/g, '\n'),
    bodyFormat: f.bodyFormat,
    category: f.category as ArticleCategory,
    tags: f.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10),
    status: f.status,
    coverAlt: f.coverAlt.trim(),
    authorName: f.authorName.trim() || null,
    officialSourceUrl: f.officialSourceUrl.trim() || null,
    seo: {
      metaTitle: f.metaTitle.trim() || null,
      metaDescription: f.metaDescription.trim() || null,
      noindex: f.noindex,
      canonicalUrl: f.canonicalUrl.trim() || null,
      socialImage: f.socialImage.trim() || null,
    },
  };
  const coverChanged = !original || (f.coverImageUrl.trim() || null) !== (original.coverImageUrl ?? null);
  if (coverChanged) body.coverImageUrl = f.coverImageUrl.trim() || null;
  const publishChanged = !original || f.publishAt !== toLocalInput(original.publishAt);
  if (publishChanged) body.publishAt = f.publishAt ? new Date(`${f.publishAt}:00+05:30`) : null;
  const slugs = (value: string) => value.split(/[,\n]/).map((entry) => entry.trim()).filter(Boolean);
  if (!original || f.relatedJobSlugs !== formFrom(original).relatedJobSlugs) body.relatedJobSlugs = slugs(f.relatedJobSlugs);
  if (!original || f.relatedCompanySlugs !== formFrom(original).relatedCompanySlugs) body.relatedCompanySlugs = slugs(f.relatedCompanySlugs);
  return { ...body, ...(original && { expectedUpdatedAt: original.updatedAt }) };
}

/** Create or edit one article. Shows the article as readers will see its text, and the search fields beside it. */
export function AdminArticleEditorPage() {
  const { id = 'new' } = useParams();
  return <StaffPermission permission={id === 'new' ? 'article:create' : 'article:read'}><ArticleEditor id={id} key={id} /></StaffPermission>;
}

export function articleImportFields(item: AiImportItem): Form {
  const string = (field: string) => typeof item.fields[field] === 'string' ? String(item.fields[field]) : '';
  const list = (field: string) => {
    const values = item.fields[field];
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : [];
  };
  const category = ARTICLE_CATEGORIES.find((value) => value === item.fields.category) ?? '';
  return {
    ...EMPTY_FORM, title: string('title'), excerpt: string('excerpt'), category, tags: list('tags').join(', '),
    content: list('content').join('\n\n'), bodyFormat: 'plain', officialSourceUrl: string('officialSourceUrl'), authorName: string('authorName'),
    relatedCompanySlugs: [...new Set(item.taxonomyMatches.flatMap(({ field, status, selected }) =>
      field === 'relatedCompanies' && status === 'matched' && selected?.slug ? [selected.slug] : []))].join(', '),
  };
}

type ImportedArticleSave = { id: string; slug: string; status: string; publishAt?: string | null };
type ArticleImportReview = {
  publication: boolean;
  onEdit: (field: string, value: string | boolean) => void;
  saveDraft: (body: ArticleCreateInput) => Promise<AdminArticleDTO | ImportedArticleSave>;
  onSaved: (article: ImportedArticleSave) => void;
};

export const articleImportDraft = (form: Form) => bodyFrom({ ...form, status: 'draft', publishAt: '' }, null);

export function ArticleImportEditor({ item, importKey, id = 'new', initial = articleImportFields(item), review }: {
  item: AiImportItem; importKey: string; id?: string; initial?: Form; review?: ArticleImportReview;
}) {
  return <ArticleEditor id={id} importKey={importKey} initial={initial} importReview={review} />;
}

function ArticleEditor({ id, importKey, initial = EMPTY_FORM, importReview }: { id: string; importKey?: string; initial?: Form; importReview?: ArticleImportReview }) {
  const isNew = id === 'new';
  const { can } = useAdminPerms();
  const publish = can('article:publish');
  const { account } = useAuth();
  const localKey = `jobsetu-article-scratch:${account?.id ?? 'staff'}:${importKey ?? id}`;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const existing = useQuery({
    queryKey: ['admin', 'articles', 'detail', id],
    queryFn: ({ signal }) => adminContentService.getArticle(id, signal),
    enabled: !isNew,
  });
  const [draft, setDraft] = useState<{ base: string; form: Form } | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(localKey) ?? 'null') as { base: string; form: Form } | null; } catch { return null; }
  });
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [restoreId, setRestoreId] = useState<string | null>(null);
  const contentField = useRef<HTMLTextAreaElement>(null);

  const original = existing.data ?? null;
  const editable = isNew || (can('article:update') && (publish || original?.status !== 'published'));
  const editingContent = editable && original?.status !== 'review' && original?.status !== 'approved';
  const baseKey = original ? `${original.id}:${original.updatedAt}` : isNew ? 'new' : '';
  // Re-seed the form whenever the stored article changes (first load, or after a save from this page).
  const form: Form = draft && draft.base === baseKey ? draft.form : original ? formFrom(original) : initial;
  const setForm = (next: Form) => setDraft({ base: baseKey, form: next });
  const update = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    if (isNew) for (const [field, value] of Object.entries(patch)) importReview?.onEdit(field, value);
  };
  const storedForm = original ? formFrom(original) : initial;
  const hasContentChanges = JSON.stringify({ ...form, publishAt: '' }) !== JSON.stringify({ ...storedForm, publishAt: '' });
  useEffect(() => {
    try {
      if (draft && draft.base === baseKey && editingContent && (!original || original.status === 'draft')) {
        sessionStorage.setItem(localKey, JSON.stringify(draft));
      } else if (!draft || (baseKey && draft.base !== baseKey)) sessionStorage.removeItem(localKey);
    } catch { /* The server save remains available if local storage is blocked. */ }
  }, [draft, baseKey, editingContent, localKey, original]);

  const afterSave = (saved: AdminArticleDTO | ImportedArticleSave) => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'articles'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'cms', 'overview'] });
    setSavedAt(new Date().toLocaleTimeString('en-IN', { timeStyle: 'short' }));
    try { sessionStorage.removeItem(localKey); } catch { /* The saved draft is on the server. */ }
    if (isNew && !importReview) navigate(`/admin/articles/${saved.id}`, { replace: true });
    else if ('title' in saved) queryClient.setQueryData(['admin', 'articles', 'detail', saved.id], saved);
    importReview?.onSaved(saved);
    setDraft(null);
  };
  const save = useMutation({
    mutationFn: (body: ArticleUpdateInput) => isNew
      ? importReview ? importReview.saveDraft(articleImportDraft(form)) : adminContentService.createArticle(body as ArticleCreateInput)
      : adminContentService.updateArticle(id, body),
    onSuccess: afterSave,
  });
  const restore = useMutation({
    mutationFn: (revision: string) => adminContentService.restoreArticle(id, revision),
    onSuccess: (saved) => { setRestoreId(null); afterSave(saved); },
  });

  const remove = useMutation({
    mutationFn: () => adminContentService.deleteArticle(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'articles'] });
      navigate('/admin/articles', { replace: true });
    },
  });

  if (!isNew && existing.isPending) return <p className="text-sm text-muted-foreground" role="status">Loading article…</p>;
  if (!isNew && existing.isError) return <p className="text-sm text-destructive" role="alert">{errorText(existing.error)}</p>;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (editingContent && importReview?.publication !== false) save.mutate(bodyFrom(form, original));
  };
  const quick = (status: AdminArticleDTO['status']) => {
    if (!original) return;
    const nextTime = form.publishAt ? new Date(`${form.publishAt}:00+05:30`) : null;
    save.mutate({ status, expectedUpdatedAt: original.updatedAt,
      ...(status === 'published' && { publishAt: nextTime }) });
  };
  const formatBody = (prefix: string, suffix = '', fallback = '') => {
    const field = contentField.current;
    if (!field) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const content = form.content.slice(0, start) + prefix + (form.content.slice(start, end) || fallback) + suffix + form.content.slice(end);
    update({ content: content.slice(0, 100000), bodyFormat: 'markdown' });
    requestAnimationFrame(() => field.focus());
  };
  const paragraphs = form.content.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const titleLength = form.metaTitle.trim().length;
  const descriptionLength = form.metaDescription.trim().length;

  return (
    <>
      {!importKey && <PageHeader
        title={isNew ? 'New article' : form.title || 'Edit article'}
        description={original ? `Last saved ${dateText(original.updatedAt)} · /articles/${original.slug}` : 'Saved as a draft until you publish it.'}
        actions={
          <Link to="/admin/articles" className="text-sm text-muted-foreground hover:text-foreground">Back to articles</Link>
        }
      />}

      <div className={importReview ? 'grid min-w-0 gap-6' : 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]'}>
        <form onSubmit={onSubmit} className="space-y-6" aria-label="Article editor">
          <fieldset className="min-w-0 space-y-4" disabled={!editingContent || save.isPending}>
          <Card>
            <CardContent className="space-y-4 p-5">
              <div>
                <Label htmlFor="a-title">Title</Label>
                <Input id="a-title" value={form.title} maxLength={180} required onChange={(e) => update({ title: e.target.value })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">URL slug<Input value={form.slug} maxLength={160} placeholder="Generated if blank" onChange={(e) => update({ slug: e.target.value })} /></label>
                <label className="grid gap-1 text-sm">Author byline<Input value={form.authorName} maxLength={80} onChange={(e) => update({ authorName: e.target.value })} /></label>
              </div>
              <div>
                <Label htmlFor="a-excerpt">Summary (shown in listings and used as the fallback description)</Label>
                <Textarea id="a-excerpt" rows={2} maxLength={300} value={form.excerpt} onChange={(e) => update({ excerpt: e.target.value })} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="a-category">Category</Label>
                  <Select id="a-category" required value={form.category} onChange={(e) => update({ category: e.target.value as ArticleCategory })}>
                    {importKey && <option value="">Select a category</option>}
                    {ARTICLE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="a-tags">Tags (comma separated, up to 10)</Label>
                  <Input id="a-tags" value={form.tags} onChange={(e) => update({ tags: e.target.value })} placeholder="railway, graduate" />
                </div>
              </div>
              <div>
                <Label htmlFor="a-content">Article body</Label>
                <div className="my-2 flex flex-wrap gap-1.5" role="group" aria-label="Text formatting">
                  {([
                    ['Heading', '\n## ', '\n', 'Heading'], ['Bold', '**', '**', 'text'], ['Italic', '*', '*', 'text'],
                    ['List', '\n- ', '\n', 'Item'], ['Link', '[', '](https://example.com)', 'link text'],
                    ['Image', '![', '](https://example.com/image.png)', 'Image description'],
                    ['Table', '\n', '\n', '| Column A | Column B |\n| --- | --- |\n| Value | Value |'],
                    ['Code block', '\n```\n', '\n```\n', 'code'],
                  ] as const).map(([name, prefix, suffix, fallback]) => <Button key={name} size="sm" variant="outline" type="button"
                    onClick={() => formatBody(prefix, suffix, fallback)}>{name}</Button>)}
                </div>
                <Textarea ref={contentField} id="a-content" rows={16} value={form.content} onChange={(e) => update({ content: e.target.value })} required />
                <label className="mt-2 flex gap-2 text-sm"><Checkbox checked={form.bodyFormat === 'markdown'} onChange={(e) => update({ bodyFormat: e.target.checked ? 'markdown' : 'plain' })} /> Render Markdown formatting</label>
              </div>
              <div>
                <Label htmlFor="a-cover">Featured image URL</Label>
                <Input id="a-cover" value={form.coverImageUrl} onChange={(e) => update({ coverImageUrl: e.target.value })} placeholder="https://…" />
                {editable && <MediaPicker onSelect={(coverImageUrl) => update({ coverImageUrl })} />}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">Featured image alt text<Input maxLength={200} value={form.coverAlt} onChange={(e) => update({ coverAlt: e.target.value })} /></label>
                <label className="grid gap-1 text-sm">Official source URL<Input type="url" maxLength={500} value={form.officialSourceUrl} onChange={(e) => update({ officialSourceUrl: e.target.value })} /></label>
                <label className="grid gap-1 text-sm">Related job slugs (comma separated)<Input value={form.relatedJobSlugs} onChange={(e) => update({ relatedJobSlugs: e.target.value })} /></label>
                <label className="grid gap-1 text-sm">Related company slugs (comma separated)<Input value={form.relatedCompanySlugs} onChange={(e) => update({ relatedCompanySlugs: e.target.value })} /></label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5">
              <h2 className="text-base font-semibold">Publication</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-medium">Status</p>
                  <Badge variant={STATUS_VARIANT[form.status]}>{STATUS_LABEL[original ? statusFor(original) : form.status]}</Badge>
                </div>
                <div>
                  <Label htmlFor="a-publish-at">Publication date and time (IST)</Label>
                  <Input id="a-publish-at" type="datetime-local" value={form.publishAt} onChange={(e) => update({ publishAt: e.target.value })} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                A published article with a future time stays hidden until then. Unpublish sets the article back to draft; archive removes it from the site and keeps it here.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5">
              <h2 className="text-base font-semibold">Search settings</h2>
              <div>
                <Label htmlFor="a-meta-title">SEO title ({titleLength}/70; empty uses the article title)</Label>
                <Input id="a-meta-title" maxLength={70} value={form.metaTitle} onChange={(e) => update({ metaTitle: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="a-meta-desc">Meta description ({descriptionLength}/170)</Label>
                <Textarea id="a-meta-desc" rows={2} maxLength={170} value={form.metaDescription} onChange={(e) => update({ metaDescription: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="a-canonical">Preferred address (https, only when this article is published elsewhere first)</Label>
                <Input id="a-canonical" type="url" value={form.canonicalUrl} onChange={(e) => update({ canonicalUrl: e.target.value })} placeholder="https://…" />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.noindex} onChange={(e) => update({ noindex: e.target.checked })} />
                Keep this article out of search results (duplicates and thin copies)
              </label>
              <ImageField title="Social sharing image URL" value={form.socialImage} onChange={(value) => update({ socialImage: value ?? '' })} />
            </CardContent>
          </Card>
          </fieldset>

          {importReview?.publication !== false && <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Save and status actions">
            {editingContent && <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : importKey && isNew ? 'Save hiring update as draft' : isNew ? 'Create article' : 'Save changes'}</Button>}
            {editable && original?.status === 'draft' && <Button type="button" variant="outline" disabled={save.isPending || hasContentChanges} onClick={() => quick('review')}>Submit for review</Button>}
            {editable && publish && original?.status === 'review' && <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('approved')}>Approve article</Button>}
            {editable && publish && original?.status === 'approved' && <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs">Schedule for (IST)<Input aria-label="Schedule for (IST)" type="datetime-local" value={form.publishAt}
                onChange={(event) => update({ publishAt: event.target.value })} /></label>
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('published')}>
                {form.publishAt && Date.parse(`${form.publishAt}:00+05:30`) > Date.now() ? 'Schedule article' : 'Publish article'}
              </Button>
            </div>}
            {editable && (original?.status === 'review' || original?.status === 'approved') && <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => quick('draft')}>Return to draft</Button>}
            {!isNew && editable && original?.status === 'published' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('draft')}>Unpublish</Button>
            )}
            {!isNew && editable && original?.status !== 'archived' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('archived')}>Archive</Button>
            )}
            {!isNew && editable && original?.status === 'archived' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('draft')}>Restore to draft</Button>
            )}
            {!isNew && can('article:delete') && (
              confirmDelete ? (
                <span className="flex items-center gap-2 text-sm">
                  <span>Delete this article? It disappears from the site; the record is kept.</span>
                  <Button type="button" variant="outline" size="sm" className="border-destructive/50 text-destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>Confirm delete</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
                </span>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>Delete</Button>
              )
            )}
          </div>}
          {save.isError && <p className="text-sm text-destructive" role="alert">{errorText(save.error)}</p>}
          {remove.isError && <p className="text-sm text-destructive" role="alert">{errorText(remove.error)}</p>}
          {restore.isError && <p className="text-sm text-destructive" role="alert">{errorText(restore.error)}</p>}
          {savedAt && !save.isPending && !save.isError && <p className="text-sm text-muted-foreground" role="status">Saved at {savedAt}.</p>}
          {hasContentChanges && editingContent && (!original || original.status === 'draft') && <p className="text-sm text-muted-foreground">Unsaved draft edits are kept in this browser tab.</p>}
          {!!original?.revisions?.length && <Card className="space-y-2 p-4">
            <h2 className="font-semibold">Revisions</h2>
            {original.revisions.map((revision) => <div className="flex flex-wrap items-center justify-between gap-2 text-sm" key={revision.id}>
              <span>{dateText(revision.at)}</span>
              {editable && editingContent && (restoreId === revision.id ? <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" disabled={restore.isPending} onClick={() => restore.mutate(revision.id)}>Confirm restore to draft</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setRestoreId(null)}>Cancel</Button>
              </div> : <Button type="button" size="sm" variant="outline" disabled={hasContentChanges} onClick={() => setRestoreId(revision.id)}>Restore as draft</Button>)}
            </div>)}
          </Card>}
        </form>

        <aside aria-label="Preview" className={importReview ? 'min-w-0 break-words' : 'space-y-3 xl:sticky xl:top-20 xl:self-start'}>
          <Card>
            <CardContent className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Preview</p>
                <Badge variant={STATUS_VARIANT[form.status]}>{STATUS_LABEL[form.status]}</Badge>
              </div>
              {form.category && <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[form.category]}</p>}
              <h2 className="text-xl font-semibold leading-snug">{form.title || 'Untitled article'}</h2>
              {form.excerpt && <p className="text-sm text-muted-foreground">{form.excerpt}</p>}
              {form.coverImageUrl && <img className="max-h-48 w-full rounded-lg object-contain" src={mediaUrl(form.coverImageUrl)} alt={form.coverAlt} />}
              <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm leading-relaxed">
                {paragraphs.length ? form.bodyFormat === 'markdown' ? <CmsRichText source={form.content} /> : paragraphs.map((p, i) => <p key={i}>{p}</p>) : <p className="text-muted-foreground">The body preview appears here.</p>}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-2 p-5 text-sm">
              <p className="font-medium">Search result preview</p>
              <p className="truncate text-primary">{form.metaTitle.trim() || form.title || 'Article title'}</p>
              <p className="line-clamp-2 text-xs text-muted-foreground">{form.metaDescription.trim() || form.excerpt || 'The description is taken from the body if none is set.'}</p>
              {form.noindex && <p className="text-xs font-medium text-destructive">Marked noindex: hidden from search engines.</p>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
