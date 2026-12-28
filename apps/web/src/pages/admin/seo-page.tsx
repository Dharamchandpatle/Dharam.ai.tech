import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SLUG_REDIRECT_TYPES, seoRedirectCreateSchema, type SlugRedirectType } from '@jobsetu/shared';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SeoPageSettings } from '@/components/admin/seo-page-settings';
import { PageHeader } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { adminContentService } from '@/services/admin-content.service';
import { ApiRequestError } from '@/services/api-client';
import { AdminPagination, AdminTable, MutationFeedback, QueryContent, useAdminFilters } from '@/components/admin/admin-data';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { workspaceService } from '@/services/admin-workspace.service';

const KIND_LABEL: Record<string, string> = {
  static: 'Static pages',
  jobs: 'Job listings',
  companies: 'Companies',
  categories: 'Job categories',
  locations: 'Locations',
  skills: 'Skills',
  articles: 'Articles',
  landings: 'Landing pages',
};

const dateText = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

interface RedirectRow { id: string; entityType: SlugRedirectType; fromSlug: string; toSlug: string; updatedAt: string }

export function RedirectsPage() {
  const { params, page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const [removing, setRemoving] = useState<RedirectRow | null>(null);
  const qc = useQueryClient();
  const entityType = params.get('entityType') ?? '';
  const path = '/seo/redirects';
  const key = ['admin', 'redirects'];
  const data = useQuery({ queryKey: [...key, page, entityType], queryFn: () => workspaceService.list<RedirectRow>(path, { page, entityType: entityType || undefined }) });
  async function refresh() { await Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ['admin', 'seo'] })]); }
  const save = useMutation({ mutationFn: (form: FormData) => {
    const payload = seoRedirectCreateSchema.safeParse(Object.fromEntries(form));
    if (!payload.success) throw new Error(payload.error.issues[0]?.message);
    return workspaceService.write(path, 'POST', payload.data);
  }, onSuccess: refresh });
  const remove = useMutation({ mutationFn: (row: RedirectRow) => workspaceService.write(`${path}/${row.id}`, 'DELETE'),
    onSuccess: async () => { setRemoving(null); await refresh(); } });
  return <>
    <PageHeader title="URL redirects" description="Point an old job, company or article slug to an existing public page." />
    {can('setting:configure') && <Card className="mb-4 p-4">
      <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }}>
        <label className="grid gap-1.5 text-sm font-medium">Page type<Select name="entityType">{SLUG_REDIRECT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</Select></label>
        <label className="grid gap-1.5 text-sm font-medium">Old slug<Input name="fromSlug" maxLength={200} required /></label>
        <label className="grid gap-1.5 text-sm font-medium">Destination slug<Input name="toSlug" maxLength={200} required /></label>
        <div><Button disabled={save.isPending}>Add redirect</Button></div>
      </form>
      <MutationFeedback error={save.error} message={save.isSuccess ? 'Redirect added.' : null} />
    </Card>}
    <Select className="mb-4 w-auto" aria-label="Filter redirects" value={entityType} onChange={(event) => setFilter('entityType', event.target.value)}>
      <option value="">All page types</option>{SLUG_REDIRECT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
    </Select>
    {removing && <Card className="mb-4 space-y-3 p-4">
      <p>Remove the mapping from {removing.fromSlug} to {removing.toSlug}?</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(removing)}>Confirm removal</Button>
        <Button variant="outline" onClick={() => setRemoving(null)}>Keep redirect</Button>
      </div><MutationFeedback error={remove.error} />
    </Card>}
    <QueryContent query={data}>{data.data && <>
      <AdminTable title="URL redirects" rows={data.data.items} columns={[
        { name: 'Page type', render: (row) => row.entityType }, { name: 'Old slug', render: (row) => row.fromSlug },
        { name: 'Destination', render: (row) => row.toSlug }, { name: 'Updated', render: (row) => dateText(row.updatedAt) },
        { name: 'Actions', render: (row) => can('setting:configure') && <Button size="sm" variant="outline" onClick={() => setRemoving(row)}>Remove</Button> },
      ]} />
      <AdminPagination data={data.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

/**
 * Search readiness, from live database counts. Nothing here claims Google has indexed a page: these figures describe
 * what DharamAiTech publishes (sitemaps, robots and meta tags), not what a search engine has done with it.
 */
export function AdminSeoPage() {
  const [params] = useSearchParams();
  const { can } = useAdminPerms();
  const section = params.get('section');
  const qc = useQueryClient();
  const refreshSitemaps = useMutation({ mutationFn: () => adminContentService.refreshSitemaps(), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'seo', 'overview'] }) });
  const overview = useQuery({ queryKey: ['admin', 'seo', 'overview'], queryFn: ({ signal }) => adminContentService.seoOverview(signal) });
  useEffect(() => {
    if (!overview.isSuccess || (section !== 'sitemaps' && section !== 'metadata' && section !== 'links')) return;
    document.getElementById(`seo-${section}`)?.scrollIntoView({ block: 'start' });
  }, [section, overview.isSuccess]);

  if (overview.isPending) return <p className="text-sm text-muted-foreground" role="status">Checking search readiness…</p>;
  if (overview.isError) {
    const message = overview.error instanceof ApiRequestError ? overview.error.message : 'Could not load the SEO overview.';
    return <p className="text-sm text-destructive" role="alert">{message}</p>;
  }
  const d = overview.data;
  const listingMetadata = d.listingMetadata ?? { missingDescription: 0, missingDescriptionSample: [], duplicateTitleGroups: [] };
  const warnings: string[] = [];
  if (!d.indexing.enabled) warnings.push('Indexing is switched off: every page tells search engines not to index it and the sitemaps are empty.');
  if (d.articleMetadata.duplicateTitleGroups.length) warnings.push(`${d.articleMetadata.duplicateTitleGroups.length} title(s) are shared by more than one published article.`);
  if (d.articleMetadata.missingDescription) warnings.push(`${d.articleMetadata.missingDescription} published article(s) have no meta description or summary.`);
  if (listingMetadata.missingDescription) warnings.push(`${listingMetadata.missingDescription} company profile(s) with live jobs have no description.`);
  if (listingMetadata.duplicateTitleGroups.length) warnings.push(`${listingMetadata.duplicateTitleGroups.length} job title(s) are shared by multiple live listings.`);
  if (d.brokenApplyLinks.count) warnings.push(`${d.brokenApplyLinks.count} live listing(s) have a broken application link.`);
  if (d.brokenInternalLinks?.count) warnings.push(`${d.brokenInternalLinks.count} internal CMS destination(s) are unavailable.`);

  return (
    <>
      <PageHeader
        title="SEO"
        description="Sitemaps, indexing controls, metadata problems and broken links. Figures are read from the database on each load."
        actions={<Link to="/admin/articles" className="text-sm text-primary hover:underline">Manage articles</Link>}
      />

      <nav aria-label="SEO management" className="mb-5 flex flex-wrap gap-4 text-sm text-primary">
        <Link to="/admin/content/edit/branding">Global metadata, verification and robots.txt</Link>
        <Link to="/admin/settings?group=seo">Indexing controls</Link>
        <Link to="/admin/seo/redirects">URL redirects</Link>
      </nav>
      {warnings.length > 0 && (
        <Card className="mb-6 border-destructive/40">
          <CardContent className="space-y-1 p-4 text-sm">
            <p className="font-medium">Needs attention</p>
            <ul className="list-disc pl-5">
              {warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat label="Indexing" value={d.indexing.enabled ? 'On' : 'Off'} hint={`Landing pages need ${d.indexing.landingMinJobs}+ live jobs`} />
        <Stat label="Expired listings kept out of the index" value={String(d.expiredListingsHidden)} hint="Shown as closed, marked noindex" />
        <Stat label="Noindex articles" value={String(d.noindexArticles)} hint="Hidden from search by an editor" />
        <Stat label="Slug redirects on record" value={String(d.slugRedirects)} hint="Old addresses that forward to current pages" />
      </div>

      <section aria-labelledby="sitemaps-heading" className="mt-8">
        <h2 id="sitemaps-heading" className="mb-3 text-lg font-semibold"><span id="seo-sitemaps" className="scroll-mt-20">Sitemaps</span></h2>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <p>Last generated {dateText(d.sitemapsGeneratedAt)} · {d.sitemapTotalUrls} total public URLs. Sitemap results are cached for ten minutes per server.</p>
          <div className="flex items-center gap-3">
            <a className="text-primary hover:underline" href="/api/v1/seo/sitemap.xml" target="_blank" rel="noreferrer">Open public sitemap</a>
            {can('setting:configure') && <Button size="sm" variant="outline" disabled={refreshSitemaps.isPending} onClick={() => refreshSitemaps.mutate()}>{refreshSitemaps.isPending ? 'Refreshing…' : 'Refresh sitemap'}</Button>}
          </div>
        </div>
        <MutationFeedback error={refreshSitemaps.error} message={refreshSitemaps.isSuccess ? `Sitemap refreshed at ${dateText(refreshSitemaps.data.generatedAt)}.` : null} />
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Kind</th>
                  <th scope="col" className="px-4 py-3 font-medium">URLs</th>
                  <th scope="col" className="px-4 py-3 font-medium">Files</th>
                </tr>
              </thead>
              <tbody>
                {d.sitemaps.map((s) => (
                  <tr key={s.kind} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">{s.urls > 0 ? <a className="text-primary hover:underline" href={`/api/v1/seo/sitemaps/${s.kind}`} target="_blank" rel="noreferrer">{KIND_LABEL[s.kind] ?? s.kind}</a> : KIND_LABEL[s.kind] ?? s.kind}</td>
                    <td className="px-4 py-3 tabular-nums">{s.urls}</td>
                    <td className="px-4 py-3 tabular-nums">{s.files}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-border p-4 text-sm text-muted-foreground">
            {d.sitemaps.filter(row => ['categories', 'locations', 'skills'].includes(row.kind)).every(row => row.urls === 0)
              ? `No category, location or skill landing pages currently meet the ${d.indexing.landingMinJobs}-live-job indexing threshold. These pages are only included when a real public route has enough live jobs; no empty taxonomy URLs are generated.`
              : `Category, location and skill pages appear only when their public route has at least ${d.indexing.landingMinJobs} live jobs.`}
          </div>
        </Card>
      </section>

      <SeoPageSettings />
      <section aria-labelledby="metadata-heading" className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle id="metadata-heading">Missing descriptions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{d.articleMetadata.missingDescription} published article(s) without a meta description or summary.</p>
            <ul className="space-y-1">
              {d.articleMetadata.missingDescriptionSample.map((a) => (
                <li key={a.slug}>
                  <Link to="/admin/articles" className="text-primary hover:underline">{a.title}</Link>
                  <span className="text-xs text-muted-foreground"> · /articles/{a.slug}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Duplicate titles</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {d.articleMetadata.duplicateTitleGroups.length === 0 && <p>No published article titles are duplicated.</p>}
            {d.articleMetadata.duplicateTitleGroups.map((g) => (
              <div key={g.title + g.slugs.join()}>
                <p className="font-medium">{g.title} <Badge variant="secondary">{g.count} articles</Badge></p>
                <p className="text-xs text-muted-foreground">{g.slugs.map((s) => `/articles/${s}`).join(' · ')}</p>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Company descriptions</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{listingMetadata.missingDescription} company profile(s) with live jobs have no description.</p>
            {listingMetadata.missingDescriptionSample.map(company => <p key={company.slug}><Link to={`/admin/companies?q=${encodeURIComponent(company.slug)}`} className="text-primary hover:underline">{company.name}</Link></p>)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Duplicate job titles</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {listingMetadata.duplicateTitleGroups.length === 0 && <p>No live job page titles are duplicated.</p>}
            {listingMetadata.duplicateTitleGroups.map(group => <div key={group.title}>
              <p>{group.title} <Badge variant="secondary">{group.count} jobs</Badge></p>
              <p className="text-xs text-muted-foreground">{group.slugs.map(slug => `/jobs/${slug}`).join(' · ')}</p>
            </div>)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><span id="seo-links" className="scroll-mt-20">Broken application links</span></CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{d.brokenApplyLinks.count} live listing(s) whose application link failed its last check.</p>
            <ul className="space-y-1">
              {d.brokenApplyLinks.sample.map((j) => (
                <li key={j.slug}>
                  <Link to={`/admin/jobs?q=${encodeURIComponent(j.slug)}`} className="text-primary hover:underline">{j.title}</Link>
                  <span className="text-xs text-muted-foreground"> · checked {dateText(j.checkedAt)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Unavailable CMS destinations</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{d.brokenInternalLinks?.count ?? 0} published navigation, footer or banner link(s) lead to an unpublished managed page.</p>
            {(d.brokenInternalLinks?.sample ?? []).map(path => <p key={path}>{path}</p>)}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}
