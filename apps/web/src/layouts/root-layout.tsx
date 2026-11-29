import { Suspense, useEffect } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { OfflineBanner } from '@/components/layout/offline-banner';
import { ScrollToTop } from '@/components/layout/scroll-to-top';
import { SearchProvider } from '@/components/search/global-search';
import { PageSkeleton } from '@/components/common/skeletons';
import { initAnalytics, trackPageView } from '@/lib/analytics';

/**
 * Shared shell for every public page: skip link, sticky header, offline feedback, the routed page,
 * footer and scroll-to-top. The routed page is keyed by path, so each navigation plays the same short transition.
 */
export function RootLayout() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    initAnalytics();
  }, []);

  useEffect(() => {
    trackPageView(`${pathname}${search}`);
  }, [pathname, search]);

  // Move focus to the page heading (or <main>) on route change, so screen readers announce the new page.
  useEffect(() => {
    const heading = document.getElementById('page-title') ?? document.getElementById('main');
    heading?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <SearchProvider>
      <div className="flex min-h-svh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <SiteHeader />
        <OfflineBanner />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">
          <div key={pathname} className="animate-fade-up">
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
        <SiteFooter />
        <ScrollToTop />
        <ScrollRestoration />
      </div>
    </SearchProvider>
  );
}
