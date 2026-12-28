import { describe, expect, it, vi } from 'vitest';
import { assertOutboundUrlSyntax, assertResolvesPublic, assertSafeOutboundUrl, isPublicIp } from '../src/utils/outbound-url';
import { defaultCheckLink } from '../src/services/import/automation.service';

const publicResolver = async () => [{ address: '93.184.216.34' }];

describe('isPublicIp', () => {
  it.each([
    ['8.8.8.8', true],
    ['93.184.216.34', true],
    ['172.32.0.1', true],
    ['2606:4700:4700::1111', true],
    ['::ffff:8.8.8.8', true],
    ['10.1.2.3', false],
    ['127.0.0.1', false],
    ['169.254.169.254', false],
    ['172.16.0.1', false],
    ['192.168.1.1', false],
    ['100.64.0.1', false],
    ['198.18.0.5', false],
    ['224.0.0.1', false],
    ['0.0.0.0', false],
    ['::1', false],
    ['::', false],
    ['fe80::1', false],
    ['fc00::1', false],
    ['fd12:3456::1', false],
    ['::ffff:10.0.0.1', false],
    ['::ffff:169.254.169.254', false],
    ['not-an-ip', false],
  ])('%s is public: %s', (address, expected) => {
    expect(isPublicIp(address)).toBe(expected);
  });
});

describe('assertOutboundUrlSyntax', () => {
  it('accepts a plain https address', () => {
    expect(assertOutboundUrlSyntax('https://careers.example.com/apply').hostname).toBe('careers.example.com');
  });

  it.each([
    ['http://careers.example.com/'],
    ['ftp://careers.example.com/file'],
    ['https://user:pass@careers.example.com/'],
    ['https://localhost/apply'],
    ['https://intranet.local/apply'],
    ['https://service.internal/apply'],
    ['https://127.0.0.1/apply'],
    ['https://169.254.169.254/latest/meta-data/'],
    ['https://[::1]/apply'],
    ['not a url'],
  ])('refuses %s', (raw) => {
    expect(() => assertOutboundUrlSyntax(raw)).toThrow();
  });
});

describe('assertResolvesPublic', () => {
  it('passes when every answer is public', async () => {
    await expect(assertResolvesPublic(new URL('https://careers.example.com/'), publicResolver)).resolves.toBeUndefined();
  });

  it('refuses a public-looking name that resolves to an internal address (DNS rebinding)', async () => {
    const resolver = async () => [{ address: '10.0.0.7' }];
    await expect(assertResolvesPublic(new URL('https://rebind.example.com/'), resolver)).rejects.toThrow(/private or internal/);
  });

  it('refuses when any one of several answers is private', async () => {
    const resolver = async () => [{ address: '93.184.216.34' }, { address: '192.168.0.10' }];
    await expect(assertResolvesPublic(new URL('https://mixed.example.com/'), resolver)).rejects.toThrow(/private or internal/);
  });

  it('refuses a name that does not resolve or has no answers', async () => {
    await expect(assertResolvesPublic(new URL('https://gone.example.com/'), async () => { throw new Error('ENOTFOUND'); })).rejects.toThrow(/could not be resolved/);
    await expect(assertResolvesPublic(new URL('https://empty.example.com/'), async (): Promise<{ address: string }[]> => [])).rejects.toThrow(/private or internal/);
  });

  it('does not look up literal addresses (already checked by the syntax step)', async () => {
    const resolver = vi.fn(async (): Promise<{ address: string }[]> => [{ address: '8.8.8.8' }]);
    await assertResolvesPublic(new URL('https://8.8.8.8/'), resolver);
    expect(resolver).not.toHaveBeenCalled();
  });

  it('assertSafeOutboundUrl combines both checks', async () => {
    await expect(assertSafeOutboundUrl('https://169.254.169.254/', publicResolver)).rejects.toThrow();
    await expect(assertSafeOutboundUrl('https://careers.example.com/', publicResolver)).resolves.toBeInstanceOf(URL);
  });
});

describe('defaultCheckLink (application link checks)', () => {
  const res = (status: number, location?: string) =>
    new Response(null, { status, headers: location ? { location } : undefined });

  it('reports a normal public link as ok without following anything else', async () => {
    const fetchImpl = vi.fn(async () => res(200));
    const out = await defaultCheckLink('https://careers.example.com/job/1', fetchImpl as unknown as typeof fetch, publicResolver);
    expect(out).toEqual({ ok: true, status: 200 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('never requests a redirect target that is an internal address', async () => {
    const requested: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      requested.push(url);
      return res(302, 'https://169.254.169.254/latest/meta-data/');
    });
    const out = await defaultCheckLink('https://careers.example.com/job/1', fetchImpl as unknown as typeof fetch, publicResolver);
    expect(out.ok).toBe(false);
    expect(requested).toEqual(['https://careers.example.com/job/1']);
  });

  it('follows a redirect to another public https address, checking it first', async () => {
    const fetchImpl = vi.fn(async (url: string) => (url.startsWith('https://careers.example.com/') ? res(301, 'https://jobs.example.org/job/1') : res(200)));
    const out = await defaultCheckLink('https://careers.example.com/job/1', fetchImpl as unknown as typeof fetch, publicResolver);
    expect(out).toEqual({ ok: true, status: 200 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('stops after a few redirects, so a redirect loop cannot run forever', async () => {
    const fetchImpl = vi.fn(async () => res(302, 'https://careers.example.com/job/1'));
    const out = await defaultCheckLink('https://careers.example.com/job/1', fetchImpl as unknown as typeof fetch, publicResolver);
    expect(out.ok).toBe(false);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('records a network failure as inconclusive instead of calling it broken', async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError('fetch failed'); });
    const out = await defaultCheckLink('https://careers.example.com/job/1', fetchImpl as unknown as typeof fetch, publicResolver);
    expect(out).toEqual({ ok: false, status: null, inconclusive: true });
  });

  it.each([401, 403, 408, 429, 500, 503])('treats HTTP %s as an inconclusive automated request', async (status) => {
    const out = await defaultCheckLink('https://careers.example.com/job/1', vi.fn(async () => res(status)) as unknown as typeof fetch, publicResolver);
    expect(out).toEqual({ ok: false, status, inconclusive: true });
  });
});
