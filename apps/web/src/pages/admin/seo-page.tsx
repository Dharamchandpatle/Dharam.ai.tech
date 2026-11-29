import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { adminContentService } from '@/services/admin-content.service';
import { ApiRequestError } from '@/services/api-client';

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

/**
 * Search readiness, from live database counts. Nothing here claims Google has indexed a page: these figures describe
 * what JobSetu publishes (sitemaps, robots and meta tags), not what a search engine has done with it.
 */
export function AdminSeoPage() {
  const overview = useQuery({ queryKey: ['admin', 'seo', 'overview'], queryFn: ({ signal }) => adminContentService.seoOverview(signal) });

  if (overview.isPending) return <p className="text-sm text-muted-foreground" role="status">Checking search readiness…</p>;
  if (overview.isError) {
    const message = overview.error instanceof ApiRequestError ? overview.error.message : 'Could not load the SEO overview.';
    return <p className="text-sm text-destructive" role="alert">{message}</p>;
  }
  const d = overview.data;
  const warnings: string[] = [];
  if (!d.indexing.enabled) warnings.push('Indexing is switched off: every page tells search engines not to index it and the sitemaps are empty.');
  if (d.articleMetadata.duplicateTitleGroups.length) warnings.push(`${d.articleMetadata.duplicateTitleGroups.length} title(s) are shared by more than one published article.`);
  if (d.articleMetadata.missingDescription) warnings.push(`${d.articleMetadata.missingDescription} published article(s) have no meta description or summary.`);
  if (d.brokenApplyLinks.count) warnings.push(`${d.brokenApplyLinks.count} live listing(s) have a broken application link.`);

  return (
    <>
      <PageHeader
        title="SEO"
        description="Sitemaps, indexing controls, metadata problems and broken links. Figures are read from the database on each load."
        actions={<Link to="/admin/articles" className="text-sm text-primary hover:underline">Manage articles</Link>}
      />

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
        <h2 id="sitemaps-heading" className="mb-3 text-lg font-semibold">Sitemaps</h2>
        <p className="mb-3 text-sm text-muted-foreground">Generated at {dateText(d.sitemapsGeneratedAt)}. Each kind is cached for ten minutes.</p>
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
                    <td className="px-4 py-3">{KIND_LABEL[s.kind] ?? s.kind}</td>
                    <td className="px-4 py-3 tabular-nums">{s.urls}</td>
                    <td className="px-4 py-3 tabular-nums">{s.files}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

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
          <CardHeader>
            <CardTitle>Broken application links</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{d.brokenApplyLinks.count} live listing(s) whose application link failed its last check.</p>
            <ul className="space-y-1">
              {d.brokenApplyLinks.sample.map((j) => (
                <li key={j.slug}>
                  <Link to={`/admin/jobs`} className="text-primary hover:underline">{j.title}</Link>
                  <span className="text-xs text-muted-foreground"> · checked {dateText(j.checkedAt)}</span>
                </li>
              ))}
            </ul>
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
