import { lookup } from 'node:dns';
import { request } from 'node:https';
import { assertOutboundUrlSyntax, isPublicIp } from './outbound-url';

/** Fetch one HTTPS hop. Validate the exact address handed to the socket and verify TLS against the original host. */
export const publicFetch: typeof fetch = async (input, init = {}) => {
  const url = assertOutboundUrlSyntax(String(input));
  return new Promise<Response>((resolve, reject) => {
    const req = request(url, {
      agent: false, method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers)),
      signal: init.signal ?? undefined,
      lookup(host, options, done) {
        lookup(host, { all: true, family: options.family as 4 | 6 | undefined }, (err, addresses) => {
          if (err || !addresses?.length || addresses.some(({ address }) => !isPublicIp(address))) {
            done(err ?? new Error('The destination requires a public address.'), '', 0);
          } else if (options.all) done(null, addresses);
          else done(null, addresses[0]!.address, addresses[0]!.family);
        });
      },
    }, (res) => {
      const headers = new Headers();
      for (const [key, val] of Object.entries(res.headers)) if (val !== undefined) headers.set(key, String(val));
      const status = res.statusCode ?? 502;
      const buffers: Buffer[] = [];
      let bytes = 0;
      res.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 5_000_000) req.destroy(new Error('Response exceeds the 5 MB limit.'));
        else buffers.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => resolve(new Response(buffers.length ? Buffer.concat(buffers) : null, { status, headers })));
    });
    req.on('error', reject);
    req.end();
  });
};
