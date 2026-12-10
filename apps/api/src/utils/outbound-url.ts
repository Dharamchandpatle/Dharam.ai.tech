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
  [0xc01fc400, 24], // 192.31.196.0/24 special-purpose
  [0xc034c100, 24], // 192.52.193.0/24 special-purpose
  [0xc0586300, 24], // 192.88.99.0/24 deprecated 6to4 relay
  [0xc0a80000, 16], // 192.168.0.0/16
  [0xc0af3000, 24], // 192.175.48.0/24 special-purpose
  [0xc6120000, 15], // 198.18.0.0/15 benchmarking
  [0xc6336400, 24], // 198.51.100.0/24 documentation
  [0xcb007100, 24], // 203.0.113.0/24 documentation
  [0xe0000000, 4], // 224.0.0.0/4 multicast
  [0xf0000000, 4], // 240.0.0.0/4 reserved, including broadcast
  [0xa83f8110, 32], // 168.63.129.16 Azure platform virtual IP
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
  const version = bare.includes('%') ? 0 : isIP(bare);
  if (version === 4) return !PRIVATE_V4.some((range) => inV4Range(bare, range));
  if (version === 6) {
    // Canonicalizing first handles expanded, mapped and compressed spellings consistently.
    const normalized = new URL('http://[' + bare + ']').hostname.slice(1, -1);
    const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(normalized);
    if (mapped) {
      const [high, low] = mapped.slice(1).map((part) => Number.parseInt(part, 16)) as [number, number];
      return isPublicIp([high >> 8, high & 255, low >> 8, low & 255].join('.'));
    }
    if (!/^[23][0-9a-f]{3}:/.test(normalized)) return false;
    const [first, second] = normalized.split(':');
    const next = Number.parseInt(second || '0', 16);
    return !(first === '2002' || (first === '2001' && (next < 0x200 || next === 0xdb8))
      || (first === '3fff' && next < 0x1000) || normalized.startsWith('2620:4f:8000:'));
  }
  return false;
}

/** Checks the URL text alone: scheme, credentials and host names that are local by definition. */
export function assertOutboundUrlSyntax(raw: string, allowHttp = false): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw ApiError.badRequest('The address is not a valid URL.');
  }
  if (u.protocol !== 'https:' && !(allowHttp && u.protocol === 'http:')) {
    throw ApiError.badRequest(allowHttp ? 'Use an HTTP or HTTPS address.' : 'Only https addresses are allowed.');
  }
  if (u.username || u.password) throw ApiError.badRequest('Addresses must not contain a username or password.');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || /\.(?:localhost|local|internal|localdomain|home\.arpa|onion)$/.test(host)) {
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
