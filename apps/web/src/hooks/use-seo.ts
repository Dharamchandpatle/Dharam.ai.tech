import { hasSearchHead } from '../lib/search-head';
import { useEffect } from 'react';
import { BRAND, brandingCmsSchema } from '@jobsetu/shared';
import { useSiteSettings } from './use-site-settings';
import { mediaUrl } from '../lib/media';

export type Robots = 'index' | 'noindex';

export interface SeoOptions {
  /** Path only, without query string or hash, so tracking parameters never become the canonical URL. */
  canonicalPath?: string;
  /** Absolute canonical address, for an article whose preferred copy lives elsewhere. Wins over canonicalPath. */
  canonicalUrl?: string;
  /** Structured data objects. Pass undefined while loading. */
  jsonLd?: Record<string, unknown>[] | undefined;
  /** Whether search engines may list this page. Defaults to index; set noindex for thin, expired or private-facing pages. */
  robots?: Robots;
  /** Meta description. Undefined leaves the page's existing description alone. */
  description?: string | null;
  /** Social title. Undefined leaves Open Graph title unset. */
  title?: string;
  ogType?: 'website' | 'article';
  ogImage?: string | null;
}

/** Plain-text summary for descriptions: collapses whitespace and cuts at a word boundary. */
export function snippet(text: string | null | undefined, max = 160): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 0)) || cut}…`;
}

/**
 * Sets a meta tag and returns a function that undoes it. An existing tag is changed back to its previous value;
 * a tag this page created is removed. Nothing else in the head is touched.
 */
function upsertMeta(kind: 'name' | 'property', key: string, value: string): () => void {
  const selector = `meta[${kind}="${key}"]`;
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  const created = !el;
  const previous = el?.getAttribute('content') ?? null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(kind, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', value);
  const target = el;
  return () => {
    if (created || previous === null) target.remove();
    else target.setAttribute('content', previous);
  };
}

/**
 * Per-page head data: canonical link, robots, description, Open Graph and social tags, and JSON-LD.
 * Each block is replaced on navigation and removed on unmount, so one page's data never stays for the next.
 */
export function useSeo({ canonicalPath, canonicalUrl, jsonLd, robots = 'index', description, title, ogType = 'website', ogImage }: SeoOptions) {
  const brand = brandingCmsSchema.safeParse(useSiteSettings().data?.['cms.branding']).data;
  const siteName = brand?.name || BRAND.name;
  const socialImage = ogImage || (brand?.socialImage ? mediaUrl(brand.socialImage) : null);
  useEffect(() => {
    if (hasSearchHead()) return;
    const href = canonicalUrl ?? (canonicalPath ? `${window.location.origin}${canonicalPath}` : null);
    if (!href) return;
    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const created = !link;
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = href;
    const target = link;
    return () => {
      if (created) target.remove();
    };
  }, [canonicalPath, canonicalUrl]);

  useEffect(() => {
    if (hasSearchHead()) return;
    const undo = [upsertMeta('name', 'robots', 'noindex, follow')];
    if (description !== undefined) {
      const text = snippet(description);
      if (text) undo.push(upsertMeta('name', 'description', text));
    }
    if (title) {
      undo.push(upsertMeta('property', 'og:title', title));
      undo.push(upsertMeta('name', 'twitter:title', title));
    }
    if (description) {
      const text = snippet(description);
      if (text) undo.push(upsertMeta('property', 'og:description', text));
    }
    undo.push(upsertMeta('property', 'og:type', ogType));
    undo.push(upsertMeta('property', 'og:site_name', siteName));
    const href = canonicalUrl ?? (canonicalPath ? `${window.location.origin}${canonicalPath}` : window.location.href);
    undo.push(upsertMeta('property', 'og:url', href));
    if (socialImage) {
      undo.push(upsertMeta('property', 'og:image', socialImage));
      undo.push(upsertMeta('name', 'twitter:image', socialImage));
    }
    undo.push(upsertMeta('name', 'twitter:card', socialImage ? 'summary_large_image' : 'summary'));
    return () => undo.forEach((fn) => fn());
  }, [canonicalPath, canonicalUrl, robots, description, title, ogType, siteName, socialImage]);

  useEffect(() => {
    if (hasSearchHead()) return;
    const created: HTMLScriptElement[] = [];
    (jsonLd ?? []).forEach((data, i) => {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.seo = `jsonld-${i}`;
      script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
      document.head.appendChild(script);
      created.push(script);
    });
    return () => created.forEach((s) => s.remove());
    // The payload is serialised, so a new object with the same content does not need to re-render the script.
  }, [JSON.stringify(jsonLd ?? [])]); // eslint-disable-line react-hooks/exhaustive-deps
}
