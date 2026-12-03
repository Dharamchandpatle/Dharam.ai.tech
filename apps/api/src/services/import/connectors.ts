import { publicFetch } from '../../utils/public-fetch';
import { isIP } from 'node:net';
import { ApiError } from '../../utils/api-error';
import { assertResolvesPublic, type Resolver } from '../../utils/outbound-url';
import { parseCsvText, type ParsedCsv } from './csv';

/**
 * Connectors fetch declared feeds only: a CSV or JSON file, or an API that returns records. They never load arbitrary
 * web pages, never send credentials they were not given, and never try to get past a login or bot check. A feed that
 * refuses us is reported as a failure, and nothing tries a second route around it.
 */

export const IMPORTER_USER_AGENT = 'JobSetuImporter/1.0 (permitted feed reader; https://jobsetu.example/importer)';
const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 15_000;
const ALLOWED_TYPES = ['text/csv', 'text/plain', 'application/json', 'application/octet-stream', 'text/json'];

/** Refuses anything that could be used to reach internal networks, or that carries credentials. */
export function assertSafeFeedUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw ApiError.badRequest('The feed address is not a valid URL.');
  }
  if (u.protocol !== 'https:') throw ApiError.badRequest('Feeds must use https.');
  if (u.username || u.password) throw ApiError.badRequest('Feed addresses must not contain a username or password. Ask the provider for a token-free feed.');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw ApiError.badRequest('That host is not allowed as a feed.');
  const ip = isIP(host.replace(/^\[|\]$/g, ''));
  if (ip) {
    const v4 = host.split('.').map(Number);
    const privateV4 = ip === 4 && (v4[0] === 10 || v4[0] === 127 || v4[0] === 0 || (v4[0] === 169 && v4[1] === 254) || (v4[0] === 172 && v4[1]! >= 16 && v4[1]! <= 31) || (v4[0] === 192 && v4[1] === 168));
    if (privateV4 || ip === 6) throw ApiError.badRequest('Feeds must use a public host name, not a private or IP address.');
  }
  return u;
}

export interface FetchDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Replaces the DNS lookup in tests. */
  resolve?: Resolver;
}

/** Downloads a feed as text. Follows at most two redirects, and each hop is checked by name and by its resolved address. */
export async function fetchFeedText(rawUrl: string, deps: FetchDeps = {}): Promise<string> {
  const fetchImpl = deps.fetchImpl ?? publicFetch;
  let url = assertSafeFeedUrl(rawUrl).toString();
  await assertResolvesPublic(new URL(url), deps.resolve);
  for (let hop = 0; hop <= 2; hop++) {
    const res = await fetchImpl(url, {
      redirect: 'manual',
      headers: { 'User-Agent': IMPORTER_USER_AGENT, Accept: 'text/csv, application/json;q=0.9, */*;q=0.1' },
      signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`The feed redirected without a location (HTTP ${res.status}).`);
      url = assertSafeFeedUrl(new URL(location, url).toString()).toString();
      await assertResolvesPublic(new URL(url), deps.resolve);
      continue;
    }
    if (!res.ok) throw new Error(`The feed responded with HTTP ${res.status}.`);
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (type && !ALLOWED_TYPES.includes(type)) throw new Error(`The feed returned an unexpected content type (${type}).`);
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_BYTES) throw new Error('The feed is larger than the 5 MB limit.');
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('The feed is larger than the 5 MB limit.');
    return text;
  }
  throw new Error('The feed redirected too many times.');
}

export type FeedRows = { rows: Record<string, string>[]; malformed: ParsedCsv['malformed']; headers: string[] };

/** Reads a CSV or JSON feed body into rows of text cells. JSON may be an array, or an object holding one of those arrays. */
export function parseFeed(kind: 'csv' | 'json', body: string): FeedRows {
  if (kind === 'csv') {
    const parsed = parseCsvText(body);
    return { rows: parsed.rows, malformed: parsed.malformed, headers: parsed.headers };
  }
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('The feed is not valid JSON.');
  }
  const list = Array.isArray(data) ? data : Array.isArray((data as Record<string, unknown>)?.jobs) ? (data as { jobs: unknown[] }).jobs : null;
  if (!list) throw new Error('The JSON feed must be an array of job objects, or an object with a "jobs" array.');
  const headers = new Set<string>();
  const rows = list.map((item) => {
    const obj: Record<string, string> = {};
    if (item && typeof item === 'object') {
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        headers.add(k);
        obj[k] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      }
    }
    return obj;
  });
  return { rows, malformed: [], headers: [...headers] };
}

/** Maps a source row (keyed by its own column names) onto canonical import fields, using the source's field map. */
export function mapRow(row: Record<string, string>, fieldMap: Record<string, string>): Partial<Record<string, string>> {
  const out: Partial<Record<string, string>> = {};
  for (const [canonical, column] of Object.entries(fieldMap)) {
    if (column in row) out[canonical] = row[column];
  }
  return out;
}
