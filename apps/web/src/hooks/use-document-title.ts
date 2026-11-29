import { useEffect } from 'react';
import { BRAND } from '@jobsetu/shared';

const DEFAULT_DESCRIPTION = BRAND.description;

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
  useEffect(() => {
    document.title = title ? `${title} | ${BRAND.name}` : `${BRAND.name} — ${BRAND.tagline}`;
  }, [title]);

  useEffect(() => {
    setMetaDescription(description ?? DEFAULT_DESCRIPTION);
  }, [description]);
}
