import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { publicPath, publicResponse } from '../server/public-document.js';

export default async function document(req: IncomingMessage, res: ServerResponse) {
  if (!['GET','HEAD'].includes(req.method ?? '')) { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
  try {
    const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const path = '/' + (query.get('route') ?? '').replace(/^\/+|\/+$/g, '');
    const origin = process.env.SEO_API_ORIGIN || process.env.VITE_API_URL;
    if (!origin) throw new Error('Missing API origin');
    let result: Response;
    if (path === '/robots.txt' || path === '/sitemap.xml' || /^\/api\/v1\/seo\/(sitemap\.xml|sitemaps\/[a-z-]+)$/.test(path)) {
      const target = new URL(path.startsWith('/api/') ? path : '/api/v1/seo' + path, origin);
      if (query.has('page')) target.searchParams.set('page', query.get('page')!);
      result = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    } else {
      if (!publicPath(path)) { res.writeHead(404).end(); return; }
      result = await publicResponse(path, origin, await readFile(resolve('dist/index.html'), 'utf8'));
    }
    for (const key of ['content-type','cache-control','location','x-robots-tag','retry-after']) {
      const value = result.headers.get(key); if (value) res.setHeader(key,value);
    }
    res.statusCode = result.status;
    res.end(req.method === 'HEAD' ? undefined : await result.text());
  } catch {
    res.writeHead(503, { 'Cache-Control': 'no-store', 'Retry-After': '60', 'X-Robots-Tag': 'noindex' }).end('Public page temporarily unavailable.');
  }
}
