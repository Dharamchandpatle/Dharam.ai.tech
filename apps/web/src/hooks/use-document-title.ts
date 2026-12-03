import { hasSearchHead } from '../lib/search-head';
import { useEffect } from 'react';
import { BRAND, brandingCmsSchema } from '@jobsetu/shared';
import { useSiteSettings } from './use-site-settings';

function setMetaDescription(content: string) {
  let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (!tag) {
    tag = document.createElement('meta');
    tag.name = 'description';
    document.head.appendChild(tag);
  }
  tag.content = content;
}

/**
 * Sets the page title and meta description for the current screen, so browser tabs,
 * history entries and shared previews describe the page the user is actually on.
 */
export function useDocumentTitle(title?: string, description?: string) {
  const brand = brandingCmsSchema.safeParse(useSiteSettings().data?.['cms.branding']).data;
  const name = brand?.name || BRAND.name;
  const tagline = brand?.tagline || BRAND.tagline;
  const defaultTitle = brand?.metaTitle || `${name} — ${tagline}`;
  const defaultDescription = brand?.metaDescription || brand?.description || BRAND.description;
  useEffect(() => {
    if (hasSearchHead()) return;
    document.title = title ? `${title} | ${name}` : defaultTitle;
  }, [title, name, defaultTitle]);

  useEffect(() => {
    if (hasSearchHead()) return;
    setMetaDescription(description ?? defaultDescription);
  }, [description, defaultDescription]);
}
