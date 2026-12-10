import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { assertOutboundUrlSyntax, isPublicIp } from './outbound-url';

type LookupAll = (host: string, callback: (error: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => void) => void;
export function publicSocketLookup(resolve: LookupAll = (host, callback) => lookup(host, { all: true }, callback)): LookupFunction {
  return (host, options, done) => resolve(host, (err, addresses) => {
    if (err || !addresses?.length || addresses.some(({ address }) => !isPublicIp(address))) {
      return done(err ?? new Error('The destination requires a public address.'), '', 0);
    }
    const matching = options.family ? addresses.filter(({ family }) => family === options.family) : addresses;
    if (!matching.length) return done(new Error('No public address for the requested family.'), '', 0);
    if (options.all) return done(null, matching);
    done(null, matching[0]!.address, matching[0]!.family);
  });
}

/** Fetch one hop. The socket uses only the DNS answer validated here, while TLS still verifies the original hostname. */
export function fetchPublicResponse(input: Parameters<typeof fetch>[0], init: RequestInit = {},
  maxBytes: number | ((headers: Headers, status: number) => number) = 5_000_000, allowHttp = false): Promise<Response> {
  const url = assertOutboundUrlSyntax(String(input), allowHttp);
  return new Promise<Response>((resolve, reject) => {
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = request(url, {
      agent: false, method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers)),
      signal: init.signal ?? undefined,
      lookup: publicSocketLookup(),
    }, (res) => {
      const status = res.statusCode ?? 502;
      let headers: Headers;
      let limit: number;
      try {
        headers = new Headers();
        for (const [key, val] of Object.entries(res.headers)) if (val !== undefined) headers.set(key, String(val));
        limit = typeof maxBytes === 'function' ? maxBytes(headers, status) : maxBytes;
        if (limit > 0 && Number(headers.get('Content-Length') ?? 0) > limit) throw new Error('Response exceeds the configured byte limit.');
        if (limit === 0) {
          resolve(new Response(null, { status, headers }));
          res.destroy();
          return;
        }
      } catch (error) {
        reject(error);
        res.destroy();
        return;
      }
      const buffers: Buffer[] = [];
      let bytes = 0;
      res.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limit) req.destroy(new Error('Response exceeds the configured byte limit.'));
        else buffers.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const body = buffers.length && ![204, 205, 304].includes(status) ? Buffer.concat(buffers) : null;
          resolve(new Response(body, { status, headers }));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

export const publicFetch: typeof fetch = async (input, init) => fetchPublicResponse(input, init);
