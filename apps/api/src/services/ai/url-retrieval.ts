import { isIP } from 'node:net';
import robotsParser from 'robots-parser';
import { ERROR_CODES, type AiImportUrlSource } from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';
import { assertOutboundUrlSyntax } from '../../utils/outbound-url';
import { fetchPublicResponse } from '../../utils/public-fetch';
import { inspectUrlHtml, noAiDirective, plainUrlContent, type UrlMarkup } from './url-content';

const agent = 'JobSetuImporter';
const webBytes = 1_000_000;
const robotsBytes = 128_000;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const secretQuery = /^(?:password|passwd|authorization|auth|token|access[_-]?token|id[_-]?token|jwt|session(?:id)?|signature|x-amz-.+|x-goog-.+|credential|api[_-]?key|key[_-]?pair[_-]?id|policy|sig|sastoken)$/i;

export function canonicalImportUrl(value: string, blockedDomains: readonly string[] = []) {
  const raw = value.trim();
  // eslint-disable-next-line no-control-regex -- Reject raw control characters before the URL parser can normalize them.
  if (raw.length > 2048 || !/^https?:\/\//i.test(raw) || /[\\\u0000-\u0020\u007f]/u.test(raw)) {
    throw ApiError.badRequest('Enter a complete public HTTP or HTTPS URL of up to 2048 characters.');
  }
  const url = assertOutboundUrlSyntax(raw, true);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') && !isIP(host.replace(/^\[|\]$/g, ''))) throw ApiError.badRequest('Use a publicly accessible hostname.');
  if (url.port || [...url.searchParams.keys()].some((key) => secretQuery.test(key))) {
    throw ApiError.badRequest('Use a public URL with the standard port and without access credentials.');
  }
  if (blockedDomains.some((domain) => host === domain || host.endsWith('.' + domain))) {
    throw ApiError.badRequest('This domain is blocked for URL imports.');
  }
  url.hostname = host;
  url.hash = '';
  return url.href;
}

type Metadata = AiImportUrlSource & { status: 'retrieved' };
interface Snapshot {
  metadata: Metadata;
  markup?: UrlMarkup;
  pdfBytes?: Buffer;
  contextAllowed: boolean;
}
interface RetrievalOptions {
  limit: number;
  maxPdfBytes: number;
  blockedDomains?: readonly string[];
  owner?: string;
  signal: AbortSignal;
  fetcher?: typeof fetchPublicResponse;
}

const snapshots = new Map<string, { result: Snapshot; expires: number }>();

function cacheAge(headers: Headers) {
  const control = headers.get('cache-control') ?? '';
  if (/\b(?:private|no-cache|no-store)\b/i.test(control) || headers.has('set-cookie') || headers.has('www-authenticate')
    || (headers.get('vary') ?? '').split(',').some((key) => ['authorization', 'cookie', '*'].includes(key.trim().toLowerCase()))) return 0;
  const age = Number(/\bmax-age\s*=\s*"?(\d+)/i.exec(control)?.[1] ?? 180);
  return Math.max(0, Math.min(age - Number(headers.get('age') ?? 0), 180)) * 1000;
}

function mime(headers: Headers) {
  return headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
}

function pdfMime(type: string) {
  return type === 'application/pdf' || type === 'application/octet-stream';
}

function utf8(bytes: Buffer) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    // A document with an unsupported encoding can be supplied in another import format.
  }
  throw ApiError.badRequest('This page does not contain readable UTF-8 text.');
}

function redirectTo(response: Response, address: string, blockedDomains: readonly string[]) {
  const location = response.headers.get('location');
  if (!location || !URL.canParse(location, address)) throw ApiError.badRequest('The website returned an invalid redirect.');
  const destination = canonicalImportUrl(new URL(location, address).href, blockedDomains);
  if (address.startsWith('https:') && destination.startsWith('http:')) throw ApiError.badRequest('The website redirected to an insecure connection.');
  return destination;
}

export async function retrieveImportUrl(value: string, options: RetrievalOptions): Promise<Snapshot> {
  const { limit, maxPdfBytes, blockedDomains = [], owner, signal, fetcher = fetchPublicResponse } = options;
  let address = canonicalImportUrl(value, blockedDomains);
  const originalUrl = address;
  signal.throwIfAborted();
  const cacheKey = owner && JSON.stringify([owner, address, limit]);
  if (cacheKey) {
    const cached = snapshots.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      canonicalImportUrl(cached.result.metadata.finalUrl!, blockedDomains);
      return { ...cached.result, metadata: { ...cached.result.metadata, cached: true } };
    }
    snapshots.delete(cacheKey);
  }

  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  async function get(url: string, accept: string, size: (headers: Headers, status: number) => number) {
    try {
      return await fetcher(url, { signal: deadline, redirect: 'manual',
        headers: { Accept: accept, 'Accept-Encoding': 'identity', 'User-Agent': agent } }, size, true);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof Error && /byte limit/i.test(error.message)) {
        throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The website response exceeds the configured byte limit.');
      }
      throw ApiError.badRequest('The public website could not be reached within the fetch limits.');
    }
  }
  function identity(headers: Headers) {
    const encoding = headers.get('content-encoding')?.trim().toLowerCase();
    if (encoding && encoding !== 'identity') throw ApiError.badRequest('The website returned an unsupported response encoding.');
  }
  const policies = new Map<string, Awaited<ReturnType<typeof readPolicy>>>();
  async function readPolicy(origin: string) {
    const robotsUrl = origin + '/robots.txt';
    let url = robotsUrl;
    for (let hop = 0; hop <= 2; hop++) {
      const response = await get(url, 'text/plain', (headers, status) => {
        if (status !== 200) return 0;
        identity(headers);
        return robotsBytes;
      });
      if (redirectStatuses.has(response.status)) {
        url = redirectTo(response, url, blockedDomains);
        if (new URL(url).origin !== origin) break;
        continue;
      }
      if (response.status === 404 || response.status === 410) return robotsParser(robotsUrl, '');
      if (response.status !== 200) break;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > robotsBytes || /<(?:html|!doctype)\b/i.test(bytes.subarray(0, 300).toString())) break;
      return robotsParser(robotsUrl, utf8(bytes));
    }
    throw ApiError.badRequest('The source access policy could not be checked.');
  }
  let mayUseContext = true;
  let cacheMs = 180_000;
  for (let hop = 0; hop <= 3; hop++) {
    const origin = new URL(address).origin;
    let policy = policies.get(origin);
    if (!policy) {
      policy = await readPolicy(origin);
      policies.set(origin, policy);
    }
    if (policy.isAllowed(address, agent) === false) throw ApiError.badRequest('The website disallows this page in its access policy.');
    mayUseContext &&= policy.isAllowed(address, 'Google-Extended') !== false && policy.isAllowed(address, 'Googlebot') !== false;
    const response = await get(address, 'text/html, text/plain;q=0.9, application/pdf;q=0.9', (headers, status) => {
      if (status !== 200) return 0;
      identity(headers);
      const type = mime(headers);
      return pdfMime(type) ? maxPdfBytes : type === 'text/html' || type === 'text/plain' ? webBytes : 0;
    });
    cacheMs = Math.min(cacheMs, cacheAge(response.headers));
    if (redirectStatuses.has(response.status)) {
      address = redirectTo(response, address, blockedDomains);
      continue;
    }
    if (response.status !== 200 || noAiDirective(response.headers.get('x-robots-tag') ?? '')) {
      throw ApiError.badRequest('The source is unavailable or disallows automated retrieval.');
    }
    const contentType = mime(response.headers);
    if (!['text/html', 'text/plain'].includes(contentType) && !pdfMime(contentType)) {
      throw ApiError.badRequest('The URL must return a public HTML page, plain text or PDF.');
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > (pdfMime(contentType) ? maxPdfBytes : webBytes)) {
      throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The website response exceeds the configured byte limit.');
    }
    const metadata: Metadata = { originalUrl, finalUrl: address, domain: new URL(address).hostname,
      status: 'retrieved', retrievedAt: new Date().toISOString(), contentType };
    if (pdfMime(contentType)) {
      if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw ApiError.badRequest('The public link did not return a valid PDF.');
      return { metadata: { ...metadata, method: 'public_pdf', contentType: 'application/pdf' }, pdfBytes: bytes, contextAllowed: false };
    }
    const body = utf8(bytes);
    const markup = contentType === 'text/html' ? inspectUrlHtml(body, address, limit) : plainUrlContent(body, address, limit);
    if (markup.restricted) throw ApiError.badRequest('This page requires access that a public import cannot use.');
    if (!markup.postings.length && (markup.needsRendering || !markup.text)) {
      throw ApiError.badRequest('This page returned no readable public content. It may require JavaScript.');
    }
    const result: Snapshot = { metadata: { ...metadata, method: 'server_html' }, markup, contextAllowed: mayUseContext && hop === 0 };
    if (cacheKey && cacheMs > 0 && hop === 0) {
      if (snapshots.size >= 24) snapshots.delete(snapshots.keys().next().value!);
      snapshots.set(cacheKey, { result, expires: Date.now() + cacheMs });
    }
    return result;
  }
  throw ApiError.badRequest('The website redirected too many times.');
}
