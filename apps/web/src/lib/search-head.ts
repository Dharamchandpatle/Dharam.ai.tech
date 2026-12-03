import { publicPath, documentHead, type DocumentData } from '../../server/public-document';
import { API_BASE } from '../services/api-client';

const pathOf = () => location.pathname.replace(/\/$/, '') || '/';
let current = '';
let pending: AbortController | undefined;
export const hasSearchHead = () => publicPath(pathOf());

export async function syncSearchHead(refresh = false) {
  const path = pathOf();
  if (current === path && !refresh) return;
  pending?.abort();
  const previous = current;
  current = path;
  // The first request may already carry the full server document.
  if (!previous && publicPath(path) && document.querySelector('link[data-document][rel="canonical"]')) {
    document.head.dataset.searchPath = path;
    return;
  }
  delete document.head.dataset.searchPath;
  document.head.querySelectorAll('[data-document]').forEach(tag => tag.remove());
  const robots = document.createElement('meta');
  robots.name = 'robots'; robots.content = 'noindex, follow'; robots.dataset.document = '';
  document.head.append(robots);
  if (!publicPath(path)) return;
  const controller = new AbortController();
  pending = controller;
  try {
    const response = await fetch(API_BASE + '/api/v1/seo/document?path=' + encodeURIComponent(path), { signal: controller.signal, credentials: 'omit' });
    if (!response.ok) return;
    const { data } = await response.json() as { data: DocumentData | { redirect: string } };
    if (!data || 'redirect' in data || current !== path || controller.signal.aborted) return;
    const elements = document.createElement('template');
    elements.innerHTML = documentHead(data);
    document.head.querySelectorAll('[data-document],title,meta[name="description"]').forEach(tag => tag.remove());
    document.head.append(elements.content);
    document.head.dataset.searchPath = path;
  } catch { /* A subsequent navigation can retry. */ }
}
