import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_BASE } from './api-client';
import { downloadCsv } from './admin.service';

const path = '/api/v1/admin/audit/export.csv';
const filter = { action: 'job.publish', resourceType: undefined };
const filename = 'jobsetu-audit.csv';
const exportUrl = `${API_BASE}${path}?action=job.publish`;
const refreshUrl = `${API_BASE}/api/v1/auth/refresh`;

describe('admin CSV downloads', () => {
  const anchor = { href: '', download: '', click: vi.fn() };
  const fetch = vi.fn<typeof globalThis.fetch>();

  beforeEach(() => {
    anchor.click.mockClear();
    fetch.mockReset();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor) });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('uses the existing session refresh and retries the same filtered export once', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('Timestamp,Action\n', { headers: { 'Content-Type': 'text/csv' } }));

    await downloadCsv(path, filter, filename);

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([exportUrl, refreshUrl, exportUrl]);
    expect(fetch.mock.calls.every(([, options]) => options?.credentials === 'include')).toBe(true);
    expect(fetch.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(anchor.download).toBe(filename);
    expect(anchor.click).toHaveBeenCalledOnce();
  });

  it('does not retry or download a forbidden export', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));

    await expect(downloadCsv(path, filter, filename)).rejects.toThrow('The export could not be downloaded.');

    expect(fetch).toHaveBeenCalledOnce();
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it('does not download or retry the export when refresh fails', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));

    await expect(downloadCsv(path, filter, filename)).rejects.toThrow('The export could not be downloaded.');

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([exportUrl, refreshUrl]);
    expect(anchor.click).not.toHaveBeenCalled();
  });
});
