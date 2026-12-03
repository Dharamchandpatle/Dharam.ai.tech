type Link = { name: string; path: string };
export interface DocumentData {
  siteName?: string; favicon?: string;
  socialTitle?: string; socialDescription?: string; title: string; heading: string; description: string; canonical: string; image?: string; index: boolean; google?: string; bing?: string;
  body: string[]; links: Link[]; crumbs: { name: string; url: string }[]; schemas: Record<string, unknown>[];
}

const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const safeLink = (path: string) => /^\/(?![/\\])|^https?:\/\/|^mailto:[^\s?@]+@[^\s?@]+$/i.test(path);
export const publicPath = (path: string) => /^\/(?:$|(?:jobs|articles|companies|hiring-updates|pages)(?:\/[a-z0-9-]+)*$|(?:about|contact|advertise|faq|privacy-policy|terms-of-service|disclaimer|editorial-policy|cookie-policy|employer-information)$)/.test(path);

export function documentHead(page: DocumentData) {
  const meta = (attribute: string, key: string, value?: string) => value ? '<meta data-document ' + attribute + '="' + key + '" content="' + escape(value) + '">' : '';
  const tags = [
    '<title data-document>' + escape(page.title) + '</title>', meta('name','description',page.description),
    '<link data-document rel="canonical" href="' + escape(page.canonical) + '">',
    meta('name','robots',page.index ? 'index, follow' : 'noindex, follow'),
    meta('property','og:type',page.schemas.some(s => s['@type'] === 'Article') ? 'article' : 'website'),
    meta('property','og:site_name',page.siteName),
    meta('property','og:title',page.socialTitle || page.title), meta('property','og:description',page.socialDescription || page.description), meta('property','og:url',page.canonical), meta('property','og:image',page.image),
    meta('name','twitter:card',page.image ? 'summary_large_image' : 'summary'), meta('name','twitter:title',page.socialTitle || page.title), meta('name','twitter:description',page.socialDescription || page.description), meta('name','twitter:image',page.image),
    meta('name','google-site-verification',page.google), meta('name','msvalidate.01',page.bing),
    ...page.schemas.map(data => '<script data-document type="application/ld+json">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>'),
  ];
  return tags.join('\n');
}

export function renderDocument(template: string, page: DocumentData) {
  const link = (name: string, path: string) => safeLink(path) ? '<a href="' + escape(path) + '">' + escape(name) + '</a>' : escape(name);
  const body = '<main><nav aria-label="Breadcrumb">' + page.crumbs.map(c => link(c.name,c.url)).join(' / ') + '</nav><h1>' + escape(page.heading) +
    '</h1><p>' + escape(page.description) + '</p>' + page.body.filter(Boolean).map(s => '<p>' + escape(s) + '</p>').join('') +
    '<ul>' + page.links.map(l => '<li>' + link(l.name,l.path) + '</li>').join('') + '</ul></main>';
  const icon = page.favicon && safeLink(page.favicon) ? page.favicon : '/favicon.svg';
  return template.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta\s+name="description"[^>]*>/i, '')
    .replace(/(<link rel="icon" href=")[^"]*"/i, (_tag, prefix: string) => prefix + escape(icon) + '"')
    .replace('</head>', () => documentHead(page) + '</head>').replace('<div id="root"></div>', () => '<div id="root">' + body + '</div>');
}

export async function publicResponse(path: string, origin: string, template: string): Promise<Response> {
  const res = await fetch(new URL('/api/v1/seo/document?path=' + encodeURIComponent(path), origin), { redirect: 'error', signal: AbortSignal.timeout(10000) });
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  if (!res.ok) {
    const status = [404,410].includes(res.status) ? res.status : 503;
    return new Response(template.replace('<div id="root"></div>', '<div id="root"><main><h1>' + (status === 503 ? 'Temporarily unavailable' : 'Page unavailable') + '</h1></main></div>'),
      { status, headers: { ...headers, 'X-Robots-Tag': 'noindex', ...(status === 503 ? { 'Retry-After': '60' } : {}) } });
  }
  const { data } = await res.json() as { data: DocumentData | { redirect: string } };
  if ('redirect' in data) {
    if (!/^\/[a-z0-9/-]+$/.test(data.redirect) || data.redirect.startsWith('//')) throw new Error('Invalid redirect');
    return new Response(null, { status: 301, headers: { Location: data.redirect } });
  }
  return new Response(renderDocument(template, data), { headers: { ...headers, ...(data.index ? {} : { 'X-Robots-Tag': 'noindex, follow' }) } });
}
