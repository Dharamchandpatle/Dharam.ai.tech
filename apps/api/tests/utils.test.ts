import { describe, expect, it } from 'vitest';
import { jobListQuerySchema } from '@jobsetu/shared';
import { startOfTodayIST } from '../src/repositories/job.repository';
import { buildPagination } from '../src/utils/pagination';
import { escapeRegex, slugify } from '../src/utils/strings';
import { generateOpaqueToken, hashToken, signAccessToken, verifyAccessToken } from '../src/utils/tokens';

describe('strings', () => {
  it('slugifies titles', () => {
    expect(slugify('Graduate Engineer Trainee – Software')).toBe('graduate-engineer-trainee-software');
    expect(slugify('R&D Lead (Pune)')).toBe('r-and-d-lead-pune');
    expect(slugify('  Café  Ops  ')).toBe('cafe-ops');
  });

  it('escapes regex metacharacters', () => {
    expect(new RegExp(escapeRegex('a.b*(c)')).test('a.b*(c)')).toBe(true);
    expect(new RegExp(escapeRegex('a.b')).test('axb')).toBe(false);
  });
});

describe('pagination', () => {
  it('computes page flags', () => {
    expect(buildPagination(2, 10, 25)).toEqual({
      page: 2, limit: 10, total: 25, totalPages: 3, hasNextPage: true, hasPrevPage: true,
    });
    expect(buildPagination(1, 10, 0).totalPages).toBe(1);
  });
});

describe('tokens', () => {
  it('signs and verifies access tokens', () => {
    const token = signAccessToken({ sub: 'abc', kind: 'User' });
    expect(verifyAccessToken(token)).toMatchObject({ sub: 'abc', kind: 'User', iss: 'jobsetu' });
    expect(() => verifyAccessToken(`${token}x`)).toThrow();
  });

  it('hashes opaque tokens deterministically', () => {
    const t = generateOpaqueToken();
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toBe(t);
  });
});

describe('dates', () => {
  it('computes IST midnight', () => {
    // 2026-01-10 20:00 UTC = 2026-01-11 01:30 IST → IST day starts 2026-01-10 18:30 UTC
    expect(startOfTodayIST(new Date('2026-01-10T20:00:00Z')).toISOString()).toBe('2026-01-10T18:30:00.000Z');
    // 2026-01-10 10:00 UTC = 15:30 IST same day → 2026-01-09 18:30 UTC
    expect(startOfTodayIST(new Date('2026-01-10T10:00:00Z')).toISOString()).toBe('2026-01-09T18:30:00.000Z');
  });
});

describe('shared job query schema', () => {
  it('parses CSV and repeated params, applies defaults', () => {
    const q = jobListQuerySchema.parse({ jobType: 'internship,full_time', workMode: ['remote', 'remote'] });
    expect(q).toMatchObject({ page: 1, limit: 20, jobType: ['internship', 'full_time'], workMode: ['remote'] });
  });
});
