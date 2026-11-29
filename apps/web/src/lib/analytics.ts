/**
 * Google Analytics 4 and Search Console verification, configured from environment variables. Nothing loads unless a
 * value is set. No consent banner exists yet: enable analytics only after your privacy policy and consent flow are live.
 */

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

let initialised = false;

/** Adds the Search Console verification tag and loads GA4 once. Safe to call repeatedly. */
export function initAnalytics(): void {
  if (initialised || typeof window === 'undefined') return;
  initialised = true;

  const verification = import.meta.env.VITE_GOOGLE_SITE_VERIFICATION?.trim();
  if (verification && /^[A-Za-z0-9_-]+$/.test(verification) && !document.head.querySelector('meta[name="google-site-verification"]')) {
    const meta = document.createElement('meta');
    meta.name = 'google-site-verification';
    meta.content = verification;
    document.head.appendChild(meta);
  }

  const id = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim();
  if (!id || !/^G-[A-Z0-9]+$/i.test(id)) return;

  window.dataLayer = window.dataLayer ?? [];
  // gtag.js reads the arguments object itself, so this must be a plain function.
  window.gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
  window.gtag('js', new Date());
  // Page views are sent by trackPageView so single-page navigations are counted too.
  window.gtag('config', id, { send_page_view: false });
}

/** Records a virtual page view after a client-side navigation. No-op when analytics is not configured. */
export function trackPageView(pathWithSearch: string): void {
  if (!window.gtag) return;
  window.gtag('event', 'page_view', { page_path: pathWithSearch, page_location: `${window.location.origin}${pathWithSearch}` });
}

/**
 * Records a named engagement event (job_view, apply_click, article_view, company_view). Parameters must be ids, slugs
 * or flags; never personal data. No-op when analytics is not configured.
 */
export function trackEvent(name: 'job_view' | 'apply_click' | 'article_view' | 'company_view', params: Record<string, string | number | boolean> = {}): void {
  if (!window.gtag) return;
  window.gtag('event', name, params);
}
