import { BookOpenIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { trackEvent } from '@/lib/analytics';
import { DetailSkeleton } from '@/components/common/skeletons';
import { EmptyState, ErrorState, NotFoundState } from '@/components/common/states';
import { ExploreLinks } from '@/components/layout/explore-links';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ShareLinks } from '@/components/common/share-links';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useSeo } from '@/hooks/use-seo';
import { useSlugResolution } from '@/hooks/use-slug-resolution';
import { articleJsonLd, breadcrumbJsonLd } from '@/lib/structured-data';
import { useArticle, useArticles } from '@/hooks/use-content';
import { ApiRequestError } from '@/services/api-client';
import { paths, ROUTES } from '@/lib/routes';

const PAGE_SIZE = 12;

export function ArticlesPage() {
  useDocumentTitle('Articles', 'Guides on government recruitment notices, batch eligibility, walk-in drives and salary terms.');
  const [page, setPage] = useState(1);
  const list = useArticles({ page, limit: PAGE_SIZE });
  const items = list.data?.items ?? [];
  const pagination = list.data?.pagination;

  return (
    <>
      <PageHeader
        eyebrow="Articles"
        title="Guides to reading job listings"
        description="Short guides on government notices, batch eligibility, walk-in drives and salary terms."
        breadcrumbs={[{ label: 'Articles' }]}
      />
      <PageContainer className="space-y-8 py-10">
        {list.isPending && <p className="text-sm text-muted-foreground" role="status">Loading articles…</p>}
        {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.data && items.length === 0 && (
          <EmptyState title="No articles yet" description="Guides are published here as they are written. Check back soon." />
        )}
        {items.length > 0 && (
          <ul className="grid gap-4 md:grid-cols-2">
            {items.map((a) => (
              <li key={a.id}>
                <Card className="group flex h-full flex-col gap-3 p-6 transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-card">
                  <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <BookOpenIcon className="size-3.5" aria-hidden /> {a.readMinutes} min read
                  </p>
                  <h2 className="text-lg font-semibold leading-snug">
                    <Link to={paths.article(a.slug)} className="rounded-sm outline-none after:absolute after:inset-0 group-hover:text-primary focus-visible:text-primary">
                      {a.title}
                    </Link>
                  </h2>
                  {a.excerpt && <p className="text-sm text-muted-foreground">{a.excerpt}</p>}
                </Card>
              </li>
            ))}
          </ul>
        )}
        {pagination && pagination.totalPages > 1 && (
          <nav aria-label="Articles pages" className="flex items-center justify-between text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span className="text-muted-foreground">Page {page} of {pagination.totalPages}</span>
            <Button variant="outline" size="sm" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </nav>
        )}
        <ExploreLinks />
      </PageContainer>
    </>
  );
}

export function ArticlePage() {
  const { slug = '' } = useParams();
  const article = useArticle(slug);
  const a = article.data;
  useDocumentTitle(a?.title, a?.excerpt ?? undefined);
  const origin = window.location.origin;
  const articleSlug = a?.slug ?? null;
  useEffect(() => {
    if (articleSlug) trackEvent('article_view', { article_slug: articleSlug });
  }, [articleSlug]);
  const preferred = a?.seo?.canonicalUrl ?? null;
  useSeo({
    canonicalPath: a && !preferred ? paths.article(a.slug) : undefined,
    canonicalUrl: preferred ?? undefined,
    robots: a?.seo?.noindex ? 'noindex' : 'index',
    title: a?.title,
    description: a?.excerpt ?? undefined,
    ogType: 'article',
    ogImage: a?.coverImageUrl ?? null,
    jsonLd: a
      ? [
          articleJsonLd(a, `${origin}${paths.article(a.slug)}`),
          breadcrumbJsonLd([
            { name: 'Home', url: `${origin}/` },
            { name: 'Articles', url: `${origin}${ROUTES.articles}` },
            { name: a.title, url: `${origin}${paths.article(a.slug)}` },
          ]),
        ]
      : undefined,
  });
  const notFound = article.isError && article.error instanceof ApiRequestError && article.error.isNotFound;
  const resolution = useSlugResolution('article', slug, Boolean(notFound));

  if (article.isPending) return <PageContainer className="py-10"><DetailSkeleton /></PageContainer>;
  if (article.isError) {
    if (article.error instanceof ApiRequestError && article.error.isNotFound) {
      if (resolution.data?.status === 'redirect') return <Navigate to={resolution.data.path} replace />;
      return <NotFoundState title="We couldn’t find that article" description="It may have moved, or it is not published." links={[{ label: 'All articles', to: ROUTES.articles }, { label: 'Browse jobs', to: ROUTES.jobs }]} />;
    }
    return (
      <PageContainer className="py-10">
        <ErrorState error={article.error} onRetry={() => article.refetch()} />
      </PageContainer>
    );
  }
  if (!a) return null;

  return (
    <>
      <PageHeader
        eyebrow={`${a.readMinutes} min read`}
        title={a.title}
        description={a.excerpt ?? undefined}
        breadcrumbs={[{ label: 'Articles', to: ROUTES.articles }, { label: a.title }]}
      />
      <PageContainer width="prose" className="space-y-8 py-10">
        {/* Paragraphs are rendered as text. The API never returns HTML, and nothing here injects markup. */}
        <article className="space-y-5 text-[16px] leading-relaxed text-foreground">
          {a.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </article>
        <ShareLinks url={`${origin}${paths.article(a.slug)}`} title={a.title} />
        <section aria-labelledby="related-heading" className="border-t border-border pt-8">
          <h2 id="related-heading" className="mb-3 text-lg font-semibold">
            Find openings
          </h2>
          <Button asChild variant="outline" size="sm">
            <Link to={ROUTES.jobs}>Browse all jobs</Link>
          </Button>
        </section>
      </PageContainer>
    </>
  );
}
