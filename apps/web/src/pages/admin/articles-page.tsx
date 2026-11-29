import { ARTICLE_CATEGORIES, type AdminArticleDTO, type ArticleCategory, type ArticleCreateInput, type ArticleUpdateInput } from '@jobsetu/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox, Input, Label, Select, Textarea } from '@/components/ui/form-controls';
import { adminContentService, type AdminArticleQuery } from '@/services/admin-content.service';
import { ApiRequestError } from '@/services/api-client';

const CATEGORY_LABEL: Record<ArticleCategory, string> = {
  hiring_news: 'Hiring news',
  recruitment_drive: 'Recruitment drive',
  government_notification: 'Government notification',
  exam_result: 'Exam result',
  admit_card: 'Admit card',
  company_update: 'Company update',
};
const STATUS_LABEL: Record<AdminArticleDTO['status'], string> = { draft: 'Draft', published: 'Published', archived: 'Archived' };
const STATUS_VARIANT: Record<AdminArticleDTO['status'], 'default' | 'secondary' | 'outline'> = { draft: 'outline', published: 'default', archived: 'secondary' };

const dateText = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  return 'Something went wrong. Try again.';
}

/** Article list with status, category and text filters. Every row opens the editor. */
export function AdminArticlesPage() {
  const [status, setStatus] = useState<AdminArticleQuery['status'] | ''>('');
  const [category, setCategory] = useState<ArticleCategory | ''>('');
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
        actions={
          <Link to="/admin/articles/new" className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90">
            New article
          </Link>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
        <div>
          <Label htmlFor="article-search">Search title or slug</Label>
          <Input id="article-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="e.g. railway recruitment" />
        </div>
        <div>
          <Label htmlFor="article-status">Status</Label>
          <Select id="article-status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }}>
            <option value="">All statuses</option>
            {(Object.keys(STATUS_LABEL) as AdminArticleDTO['status'][]).map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="article-category">Category</Label>
          <Select id="article-category" value={category} onChange={(e) => { setCategory(e.target.value as typeof category); setPage(1); }}>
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
                    <td className="px-4 py-3"><Badge variant={STATUS_VARIANT[a.status]}>{STATUS_LABEL[a.status]}</Badge></td>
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
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Form {
  title: string;
  excerpt: string;
  category: ArticleCategory;
  tags: string;
  content: string;
  coverImageUrl: string;
  status: AdminArticleDTO['status'];
  publishAt: string;
  metaTitle: string;
  metaDescription: string;
  noindex: boolean;
  canonicalUrl: string;
}

const EMPTY_FORM: Form = {
  title: '',
  excerpt: '',
  category: ARTICLE_CATEGORIES[0],
  tags: '',
  content: '',
  coverImageUrl: '',
  status: 'draft',
  publishAt: '',
  metaTitle: '',
  metaDescription: '',
  noindex: false,
  canonicalUrl: '',
};

function formFrom(a: AdminArticleDTO): Form {
  return {
    title: a.title,
    excerpt: a.excerpt ?? '',
    category: a.category as ArticleCategory,
    tags: a.tags.join(', '),
    content: a.paragraphs.join('\n\n'),
    coverImageUrl: a.coverImageUrl ?? '',
    status: a.status,
    publishAt: toLocalInput(a.publishedAt),
    metaTitle: a.seo?.metaTitle ?? '',
    metaDescription: a.seo?.metaDescription ?? '',
    noindex: a.seo?.noindex ?? false,
    canonicalUrl: a.seo?.canonicalUrl ?? '',
  };
}

/**
 * The request body for a save. On an update only changed scheduling and cover fields are sent, so saving unrelated
 * edits never rewrites a publish time (to the minute) or drops an uploaded cover's id.
 */
function bodyFrom(f: Form, original: AdminArticleDTO | null): ArticleCreateInput & ArticleUpdateInput {
  const body: ArticleCreateInput = {
    title: f.title.trim(),
    excerpt: f.excerpt.trim() || null,
    content: f.content.replace(/\r\n/g, '\n'),
    category: f.category,
    tags: f.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10),
    status: f.status,
    seo: {
      metaTitle: f.metaTitle.trim() || null,
      metaDescription: f.metaDescription.trim() || null,
      noindex: f.noindex,
      canonicalUrl: f.canonicalUrl.trim() || null,
    },
  };
  const coverChanged = !original || (f.coverImageUrl.trim() || null) !== (original.coverImageUrl ?? null);
  if (coverChanged) body.coverImageUrl = f.coverImageUrl.trim() || null;
  const publishChanged = !original || f.publishAt !== toLocalInput(original.publishedAt);
  if (publishChanged) body.publishAt = f.publishAt ? new Date(f.publishAt) : null;
  return body;
}

/** Create or edit one article. Shows the article as readers will see its text, and the search fields beside it. */
export function AdminArticleEditorPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const existing = useQuery({
    queryKey: ['admin', 'articles', 'detail', id],
    queryFn: ({ signal }) => adminContentService.getArticle(id, signal),
    enabled: !isNew,
  });
  const [draft, setDraft] = useState<{ base: string; form: Form } | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const original = existing.data ?? null;
  const baseKey = original ? `${original.id}:${original.updatedAt}` : isNew ? 'new' : '';
  // Re-seed the form whenever the stored article changes (first load, or after a save from this page).
  const form: Form = draft && draft.base === baseKey ? draft.form : original ? formFrom(original) : EMPTY_FORM;
  const setForm = (next: Form) => setDraft({ base: baseKey, form: next });
  const update = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  const save = useMutation({
    mutationFn: (body: ArticleCreateInput & ArticleUpdateInput) =>
      isNew ? adminContentService.createArticle(body) : adminContentService.updateArticle(id, body),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'articles'] });
      setSavedAt(new Date().toLocaleTimeString('en-IN', { timeStyle: 'short' }));
      if (isNew) navigate(`/admin/articles/${saved.id}`, { replace: true });
      else queryClient.setQueryData(['admin', 'articles', 'detail', id], saved);
      setDraft(null);
    },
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
    save.mutate(bodyFrom(form, original));
  };
  const quick = (status: AdminArticleDTO['status']) => save.mutate({ ...bodyFrom({ ...form, status }, original), status });
  const paragraphs = form.content.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const titleLength = form.metaTitle.trim().length;
  const descriptionLength = form.metaDescription.trim().length;

  return (
    <>
      <PageHeader
        title={isNew ? 'New article' : form.title || 'Edit article'}
        description={original ? `Last saved ${dateText(original.updatedAt)} · /articles/${original.slug}` : 'Saved as a draft until you publish it.'}
        actions={
          <Link to="/admin/articles" className="text-sm text-muted-foreground hover:text-foreground">Back to articles</Link>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <form onSubmit={onSubmit} className="space-y-6" aria-label="Article editor">
          <Card>
            <CardContent className="space-y-4 p-5">
              <div>
                <Label htmlFor="a-title">Title</Label>
                <Input id="a-title" value={form.title} maxLength={180} required onChange={(e) => update({ title: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="a-excerpt">Summary (shown in listings and used as the fallback description)</Label>
                <Textarea id="a-excerpt" rows={2} maxLength={300} value={form.excerpt} onChange={(e) => update({ excerpt: e.target.value })} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="a-category">Category</Label>
                  <Select id="a-category" value={form.category} onChange={(e) => update({ category: e.target.value as ArticleCategory })}>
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
                <Label htmlFor="a-content">Body (separate paragraphs with a blank line). Text only: HTML is shown as plain text.</Label>
                <Textarea id="a-content" rows={16} value={form.content} onChange={(e) => update({ content: e.target.value })} required />
              </div>
              <div>
                <Label htmlFor="a-cover">Featured image address (https)</Label>
                <Input id="a-cover" type="url" value={form.coverImageUrl} onChange={(e) => update({ coverImageUrl: e.target.value })} placeholder="https://…" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5">
              <h2 className="text-base font-semibold">Publishing</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="a-status">Status</Label>
                  <Select id="a-status" value={form.status} onChange={(e) => update({ status: e.target.value as Form['status'] })}>
                    {(Object.keys(STATUS_LABEL) as Form['status'][]).map((s) => (
                      <option key={s} value={s}>{STATUS_LABEL[s]}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="a-publish-at">Publish at (leave empty to publish immediately)</Label>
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
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Save and status actions">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : isNew ? 'Create article' : 'Save changes'}</Button>
            {!isNew && original?.status !== 'published' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('published')}>Publish now</Button>
            )}
            {!isNew && original?.status === 'published' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('draft')}>Unpublish</Button>
            )}
            {!isNew && original?.status !== 'archived' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('archived')}>Archive</Button>
            )}
            {!isNew && original?.status === 'archived' && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => quick('draft')}>Restore to draft</Button>
            )}
            {!isNew && (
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
          </div>
          {save.isError && <p className="text-sm text-destructive" role="alert">{errorText(save.error)}</p>}
          {remove.isError && <p className="text-sm text-destructive" role="alert">{errorText(remove.error)}</p>}
          {savedAt && !save.isPending && !save.isError && <p className="text-sm text-muted-foreground" role="status">Saved at {savedAt}.</p>}
        </form>

        <aside aria-label="Preview" className="space-y-3 xl:sticky xl:top-20 xl:self-start">
          <Card>
            <CardContent className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Preview</p>
                <Badge variant={STATUS_VARIANT[form.status]}>{STATUS_LABEL[form.status]}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{CATEGORY_LABEL[form.category]}</p>
              <h2 className="text-xl font-semibold leading-snug">{form.title || 'Untitled article'}</h2>
              {form.excerpt && <p className="text-sm text-muted-foreground">{form.excerpt}</p>}
              {form.coverImageUrl && <p className="break-all text-xs text-muted-foreground">Image: {form.coverImageUrl}</p>}
              <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm leading-relaxed">
                {paragraphs.length ? paragraphs.map((p, i) => <p key={i}>{p}</p>) : <p className="text-muted-foreground">The body preview appears here.</p>}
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
