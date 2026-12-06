import { Suspense, useEffect, useRef } from 'react';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { bannerCmsSchema, preferencesCmsSchema, siteMaintenanceSchema, type WebsiteArea } from '@jobsetu/shared';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { OfflineBanner } from '@/components/layout/offline-banner';
import { ScrollToTop } from '@/components/layout/scroll-to-top';
import { SearchProvider } from '@/components/search/global-search';
import { PageSkeleton } from '@/components/common/skeletons';
import { initAnalytics, trackPageView } from '@/lib/analytics';
import { useBranding, useSiteSettings } from '@/hooks/use-site-settings';
import { API_BASE } from '@/services/api-client';
import { CmsBannerSlot, recordBannerEvent } from '@/components/layout/cms-banner';
import { FloatingSocialMedia, useSocialMedia, visibleSocialLinks } from '@/components/layout/floating-social-media';

function pageArea(pathname: string): WebsiteArea | undefined {
  if (pathname === '/') return 'home';
  const section = pathname.split('/')[1];
  if (section === 'jobs' || section === 'companies' || section === 'articles') return section;
  if (section === 'hiring-updates') return 'hiring_updates';
  if (['/about', '/advertise', '/faq', '/contact', '/privacy-policy', '/terms-of-service', '/disclaimer'].includes(pathname)) {
    return 'information';
  }
  return undefined;
}

/**
 * Shared shell for every public page: skip link, sticky header, offline feedback, the routed page,
 * footer and scroll-to-top. The routed page is keyed by path, so each navigation plays the same short transition.
 */
export function RootLayout() {
  const { pathname, search } = useLocation();
  const lastCampaign = useRef('');
  const pageRecorded = useRef<string | undefined>(undefined);
  const settings = useSiteSettings().data;
  const { name } = useBranding();
  const prefs = preferencesCmsSchema.safeParse(settings?.['cms.preferences']).data;
  const socials = useSocialMedia();
  const social = /^\/(?:admin|dashboard|account|employer|login|register|verify-email|forgot-password|reset-password)(?:\/|$)/.test(pathname)
    ? undefined : socials;
  const desktopSocial = visibleSocialLinks(social, 'floating', 'desktop').length > 0;
  const mobileSocial = visibleSocialLinks(social, 'floating', 'mobile').length > 0;
  const bannerValue = settings?.['site.announcement'];
  const banner = typeof bannerValue === 'string' ? bannerValue.trim() : '';
  const maintenance = siteMaintenanceSchema.safeParse(settings?.['site.maintenance']).data;
  const paused = maintenance?.enabled && (pathname === '/' || ['/jobs', '/companies', '/articles', '/hiring-updates'].some((path) => pathname === path || pathname.startsWith(`${path}/`)));
  const placement = pathname.startsWith('/jobs/') && pathname.split('/').length === 3 &&
    !['freshers', 'internships', 'experienced', 'remote', 'government', 'latest', 'closing-soon', 'highest-paying'].includes(pathname.split('/')[2] ?? '')
    ? 'job_detail' : pathname === '/jobs' || pathname.startsWith('/jobs/') ? 'jobs' : pathname === '/companies' || pathname.startsWith('/companies/')
      ? 'companies' : /^(?:\/articles|\/hiring-updates)(?:\/|$)/.test(pathname) ? 'articles' : null;

  useEffect(() => {
    if (new URLSearchParams(search).has('token')) return;
    initAnalytics();
    trackPageView(`${pathname}${search}`);
  }, [pathname, search]);

  useEffect(() => {
    if (!settings || pageRecorded.current === pathname) return;
    pageRecorded.current = pathname;
    const area = pageArea(pathname);
    const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (!area || paused || prefs?.features.websiteAnalytics === false || new URLSearchParams(search).has('token') || privacy.globalPrivacyControl || privacy.doNotTrack === '1') return;
    void fetch(`${API_BASE}/api/v1/analytics/page-open`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ area }),
      referrerPolicy: 'no-referrer',
      keepalive: true,
    }).catch(() => undefined);
  }, [pathname, search, paused, prefs?.features.websiteAnalytics, settings]);

  useEffect(() => {
    if (!settings || paused || prefs?.features.websiteAnalytics === false || prefs?.features.promotions === false) return;
    const query = new URLSearchParams(search);
    const referral = query.get('ref');
    const id = referral || query.get('utm_content');
    if (!id || query.has('token') || !pageArea(pathname)) { lastCampaign.current = ''; return; }
    const campaign = bannerCmsSchema.safeParse(settings['cms.banners']).data?.items.find(item => item.id === id && item.type === 'promotion');
    if (!campaign || (!referral && (!campaign.utmCampaign || query.get('utm_campaign') !== campaign.utmCampaign))) return;
    const destination = campaign.promotionKind === 'sponsored_job' ? `/jobs/${campaign.entitySlug}` :
      campaign.promotionKind === 'featured_company' ? `/companies/${campaign.entitySlug}` : campaign.cta?.url;
    if (!destination?.startsWith('/') || pathname !== new URL(destination, window.location.origin).pathname) return;
    const visit = pathname + search;
    if (lastCampaign.current !== visit) { lastCampaign.current = visit; recordBannerEvent(id, referral ? 'referral' : 'landing'); }
  }, [settings, paused, prefs?.features.promotions, prefs?.features.websiteAnalytics, pathname, search]);

  // Move focus to the page heading (or <main>) on route change, so screen readers announce the new page.
  useEffect(() => {
    const heading = document.getElementById('page-title') ?? document.getElementById('main');
    heading?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <SearchProvider>
      <div className="flex min-h-svh flex-col" data-social-room={desktopSocial ? social?.position : undefined}
        data-mobile-social={mobileSocial || undefined}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        {banner && prefs?.features.promotions !== false && <p className="border-b border-border bg-primary-soft px-4 py-2 text-center text-sm break-words text-foreground">{banner}</p>}
        <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6"><CmsBannerSlot placement="announcement_bar" /></div>
        <SiteHeader />
        <OfflineBanner />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">
          <div key={pathname} className="animate-fade-up">
            {placement && !paused && <div className="mx-auto max-w-[1280px] px-4 sm:px-6"><CmsBannerSlot placement={placement} /></div>}
            <Suspense fallback={<PageSkeleton label={'Loading ' + name} />}>
              {paused ? <section className="mx-auto max-w-xl space-y-3 px-4 py-16" aria-labelledby="maintenance-title">
                <h1 id="maintenance-title" className="text-2xl font-semibold">{name} is under maintenance</h1>
                <p className="text-muted-foreground">{maintenance.message || 'Job browsing will be available again shortly.'}</p>
                <Link to="/status" className="inline-block font-medium underline">View system status</Link>
              </section> : <Outlet />}
            </Suspense>
          </div>
        </main>
        <SiteFooter />
        <FloatingSocialMedia config={social} />
        <ScrollToTop />
        <ScrollRestoration />
      </div>
    </SearchProvider>
  );
}
