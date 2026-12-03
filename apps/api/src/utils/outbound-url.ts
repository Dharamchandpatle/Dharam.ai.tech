import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ApiError } from './api-error';

/**
 * Guards for every URL the server fetches on someone else's behalf (feeds, application-link checks). A URL is refused
 * when it is not https, carries credentials, names a local or internal host, or resolves to a private, loopback,
 * link-local, multicast or otherwise non-public address. Checking the name is not enough: a public-looking name can
 * point at an internal address, so the DNS answer is checked too.
 */

/** IPv4 ranges that are not public Internet addresses. */
const PRIVATE_V4: [number, number][] = [
  [0x00000000, 8], // 0.0.0.0/8 "this network"
  [0x0a000000, 8], // 10.0.0.0/8
  [0x64400000, 10], // 100.64.0.0/10 carrier-grade NAT
  [0x7f000000, 8], // 127.0.0.0/8 loopback
  [0xa9fe0000, 16], // 169.254.0.0/16 link-local (cloud metadata lives here)
  [0xac100000, 12], // 172.16.0.0/12
  [0xc0000000, 24], // 192.0.0.0/24 IETF protocol assignments
  [0xc0000200, 24], // 192.0.2.0/24 documentation
  [0xc0a80000, 16], // 192.168.0.0/16
  [0xc6120000, 15], // 198.18.0.0/15 benchmarking
  [0xc6336400, 24], // 198.51.100.0/24 documentation
  [0xcb007100, 24], // 203.0.113.0/24 documentation
  [0xe0000000, 4], // 224.0.0.0/4 multicast
  [0xf0000000, 4], // 240.0.0.0/4 reserved, including broadcast
];

function v4ToInt(address: string): number {
  return address.split('.').reduce((acc, part) => ((acc << 8) | Number(part)) >>> 0, 0);
}

function inV4Range(address: string, [base, bits]: [number, number]): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((v4ToInt(address) & mask) >>> 0) === ((base & mask) >>> 0);
}

/** True only for an address that can be reached on the public Internet. */
export function isPublicIp(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '').toLowerCase();
  const version = isIP(bare);
  if (version === 4) return !PRIVATE_V4.some((range) => inV4Range(bare, range));
  if (version === 6) {
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible forms are judged by their IPv4 part.
    const mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]!);
    if (bare === '::' || bare === '::1') return false;
    if (/^f[cd]/.test(bare)) return false; // fc00::/7 unique local
    if (/^fe[89ab]/.test(bare)) return false; // fe80::/10 link-local
    if (/^ff/.test(bare)) return false; // ff00::/8 multicast
    if (/^2001:db8:/.test(bare)) return false; // documentation
    // Accept globally routable unicast only. Exclude transition mechanisms with embedded addresses.
    return /^[23][0-9a-f]{3}:/.test(bare) && !/^(2002:|2001:0*:|2001::)/.test(bare);
  }
  return false;
}

/** Checks the URL text alone: scheme, credentials and host names that are local by definition. */
export function assertOutboundUrlSyntax(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw ApiError.badRequest('The address is not a valid URL.');
  }
  if (u.protocol !== 'https:') throw ApiError.badRequest('Only https addresses are allowed.');
  if (u.username || u.password) throw ApiError.badRequest('Addresses must not contain a username or password.');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localdomain')) {
    throw ApiError.badRequest('That host is not allowed.');
  }
  if (isIP(host) && !isPublicIp(host)) throw ApiError.badRequest('Addresses must be public, not private or IP-local.');
  return u;
}

export type Resolver = (hostname: string) => Promise<{ address: string }[]>;
const systemResolver: Resolver = (hostname) => lookup(hostname, { all: true, verbatim: true });

/** Resolves the host and refuses it when any answer is not a public address. */
export async function assertResolvesPublic(u: URL, resolve: Resolver = systemResolver): Promise<void> {
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return; // literal already checked by the syntax step
  let answers: { address: string }[];
  try {
    answers = await resolve(host);
  } catch {
    throw ApiError.badRequest('The host name could not be resolved.');
  }
  if (answers.length === 0 || answers.some((a) => !isPublicIp(a.address))) {
    throw ApiError.badRequest('The host resolves to a private or internal address.');
  }
}

/** Full check for a URL the server is about to request. */
export async function assertSafeOutboundUrl(raw: string, resolve?: Resolver): Promise<URL> {
  const u = assertOutboundUrlSyntax(raw);
  await assertResolvesPublic(u, resolve);
  return u;
}
