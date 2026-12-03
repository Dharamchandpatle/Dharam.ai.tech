import { PRIVATE_PATH_PREFIXES } from '@jobsetu/shared';
import { originOf } from './shared';

/**
 * robots.txt. Staff, personal and sign-in areas are closed. Query-string variations (filters, sort orders, search
 * text, tracking parameters) are closed too: each listing page declares its own canonical address instead.
 */
export function robotsTxt(webAppUrl: string, indexingEnabled: boolean, exclusions: string[] = []): string {
  if (!indexingEnabled) return 'User-agent: *\nDisallow: /\n';
  const lines = ['User-agent: *', ...PRIVATE_PATH_PREFIXES.map((p) => `Disallow: ${p}`), ...exclusions.map((path) => `Disallow: ${path}`), 'Disallow: /*?', '', `Sitemap: ${originOf(webAppUrl)}/api/v1/seo/sitemap.xml`];
  return `${lines.join('\n')}\n`;
}
