import { describe, expect, it } from 'vitest';
import { applicationUrlKey, cityKey, companyKey, displayCompanyName, displayTitle, normalizeExperience, normalizeJobType, normalizeWorkMode, parseDeadline, parseSalaryUnit, parseSkills, salaryToAnnual, titleKey } from '../src/services/import/normalize';
import { parseCsvText } from '../src/services/import/csv';
import { buildCandidate, isPublishable } from '../src/services/import/validate';
import { parseFeed, assertSafeFeedUrl, mapRow } from '../src/services/import/connectors';

describe('company and title normalisation', () => {
  it('treats legal suffixes and punctuation as noise when matching companies', () => {
    expect(companyKey('Acme Technologies Pvt. Ltd.')).toBe(companyKey('acme technologies'));
    expect(companyKey('Tata & Sons Limited')).toBe('tata and sons');
    expect(companyKey('  Lotus   Health  ')).toBe('lotus health');
  });

  it('title-cases an all-capitals company or title, and keeps mixed case as given', () => {
    expect(displayCompanyName('ACME TECHNOLOGIES')).toBe('Acme Technologies');
    expect(displayTitle('SENIOR DATA ANALYST')).toBe('Senior Data Analyst');
    expect(displayTitle('Data Analyst, Pune')).toBe('Data Analyst, Pune');
  });

  it('matches titles regardless of case, spacing and stray punctuation', () => {
    expect(titleKey('  Backend   Developer! ')).toBe(titleKey('backend developer'));
    expect(titleKey('C++ Engineer')).not.toBe(titleKey('C Engineer'));
  });
});

describe('cities', () => {
  it('maps known alternative spellings to one city, and ignores "city" and "district" words', () => {
    expect(cityKey('Bangalore')).toBe(cityKey('Bengaluru'));
    expect(cityKey('Gurgaon')).toBe(cityKey('Gurugram City'));
    expect(cityKey('New Delhi')).toBe('delhi');
  });
});

describe('application links', () => {
  it('keeps host and path, drops www, query and trailing slash, so one apply page matches once', () => {
    expect(applicationUrlKey('https://www.Careers.example.com/Apply/?utm=x')).toBe('careers.example.com/apply');
    expect(applicationUrlKey('https://careers.example.com/apply#top')).toBe('careers.example.com/apply');
  });

  it('refuses things that are not web links', () => {
    expect(applicationUrlKey('javascript:alert(1)')).toBeNull();
    expect(applicationUrlKey('not a url')).toBeNull();
    expect(applicationUrlKey('')).toBeNull();
  });
});

describe('salary units: annualised only when the unit is known', () => {
  it('converts month, week, day, hour and lakh-per-annum figures to a yearly amount', () => {
    expect(salaryToAnnual('25000', parseSalaryUnit('per month'))).toBe(300_000);
    expect(salaryToAnnual('4', parseSalaryUnit('LPA'))).toBe(400_000);
    expect(salaryToAnnual('1,20,000', parseSalaryUnit('annum'))).toBe(120_000);
    expect(salaryToAnnual('500', parseSalaryUnit('per hour'))).toBe(1_040_000);
  });

  it('returns null rather than guessing when the unit or the number is unreadable', () => {
    expect(parseSalaryUnit('negotiable')).toBeNull();
    expect(salaryToAnnual('15000', null)).toBeNull();
    expect(salaryToAnnual('lots', parseSalaryUnit('year'))).toBeNull();
    expect(salaryToAnnual('-5', parseSalaryUnit('year'))).toBeNull();
  });
});

describe('experience, employment type, work mode and skills', () => {
  it('maps experience text to the platform levels by its years', () => {
    expect(normalizeExperience('Fresher')).toEqual({ level: 'fresher', min: 0, max: 0 });
    expect(normalizeExperience('1-3 years')).toEqual({ level: 'entry', min: 1, max: 3 });
    expect(normalizeExperience('3+ yrs')).toEqual({ level: 'mid', min: 3, max: null });
    expect(normalizeExperience('12 years')).toEqual({ level: 'lead', min: 12, max: 12 });
    expect(normalizeExperience('as per company norms')).toBeNull();
  });

  it('reads employment types and work modes from common wording', () => {
    expect(normalizeJobType('Full-time permanent')).toBe('full_time');
    expect(normalizeJobType('Internship (6 months)')).toBe('internship');
    expect(normalizeJobType('Contractual')).toBe('contract');
    expect(normalizeJobType('Consultant')).toBeNull();
    expect(normalizeWorkMode('Work from home')).toBe('remote');
    expect(normalizeWorkMode('In-office')).toBe('onsite');
    expect(normalizeWorkMode('Hybrid, 2 days')).toBe('hybrid');
  });

  it('splits and de-duplicates skills', () => {
    expect(parseSkills('Java; Spring Boot | java, SQL / Git')).toEqual(['Java', 'Spring Boot', 'SQL', 'Git']);
  });
});

describe('deadlines: an empty deadline is unknown, never expired', () => {
  it('reads common date formats, and treats a date as open until the end of that day in India time', () => {
    const r = parseDeadline('31/12/2030');
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.date.toISOString()).toBe('2030-12-31T18:29:59.999Z');
    expect(parseDeadline('2030-06-15')).toMatchObject({ status: 'ok' });
    expect(parseDeadline('15 Jun 2030')).toMatchObject({ status: 'ok' });
  });

  it('distinguishes empty from unreadable, and rejects impossible dates', () => {
    expect(parseDeadline('')).toEqual({ status: 'empty' });
    expect(parseDeadline('soon')).toEqual({ status: 'invalid' });
    expect(parseDeadline('31/02/2030')).toEqual({ status: 'invalid' });
  });
});

describe('CSV parsing', () => {
  it('handles quotes, embedded commas, doubled quotes, CRLF and a byte-order mark', () => {
    const csv = '﻿title,company,notes\r\n"Analyst, Senior","Acme ""Labs""","line one\nline two"\r\n';
    const parsed = parseCsvText(csv);
    expect(parsed.headers).toEqual(['title', 'company', 'notes']);
    expect(parsed.rows[0]).toEqual({ title: 'Analyst, Senior', company: 'Acme "Labs"', notes: 'line one\nline two' });
    expect(parsed.malformed).toEqual([]);
  });

  it('reports rows with the wrong number of columns instead of importing them', () => {
    const parsed = parseCsvText('a,b,c\n1,2\n4,5,6\n');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.malformed[0]).toMatchObject({ line: 2 });
  });

  it('reports a quote that is never closed', () => {
    expect(parseCsvText('a,b\n"open,1').malformed[0]!.message).toMatch(/never closed/);
  });
});

describe('import validation', () => {
  const good = {
    sourceIdentifier: 'SRC-1',
    title: 'Junior Data Analyst',
    companyName: 'Harbor Analytics Pvt Ltd',
    description: 'Analyse weekly operational data and prepare reports for the operations team.',
    city: 'Bangalore',
    jobType: 'Full time',
    workMode: 'Onsite',
    experienceLevel: '0-2 years',
    salaryMin: '30000',
    salaryUnit: 'per month',
    applyUrl: 'https://careers.harbor-analytics.example/jobs/101',
    deadline: '2099-01-31',
    skills: 'Excel, SQL',
  };

  it('a complete row is publishable and its values are normalised', () => {
    const { candidate, issues } = buildCandidate(good, {});
    expect(isPublishable(issues)).toBe(true);
    expect(candidate.salaryMin).toBe(360_000);
    expect(candidate.cityKey).toBe(cityKey('Bengaluru'));
    expect(candidate.deadlineStatus).toBe('set');
    expect(candidate.skills).toEqual(['Excel', 'SQL']);
  });

  it('a row without a deadline is kept with a warning, and is not marked as expired', () => {
    const { candidate, issues } = buildCandidate({ ...good, deadline: '' }, {});
    expect(isPublishable(issues)).toBe(true);
    expect(candidate.deadline).toBeNull();
    expect(candidate.deadlineStatus).toBe('unknown');
    expect(issues.find((i) => i.field === 'deadline')?.severity).toBe('warning');
  });

  it('a deadline already in the past makes the row unpublishable', () => {
    const { issues } = buildCandidate({ ...good, deadline: '2001-01-01' }, {});
    expect(issues.some((i) => i.field === 'deadline' && i.severity === 'error')).toBe(true);
    expect(isPublishable(issues)).toBe(false);
  });

  it('a salary with no readable unit is an error, not a guessed annual figure', () => {
    const { candidate, issues } = buildCandidate({ ...good, salaryUnit: '' }, {});
    expect(issues.some((i) => i.field === 'salaryUnit' && i.severity === 'error')).toBe(true);
    expect(candidate.salaryMin).toBeNull();
    expect(isPublishable(issues)).toBe(false);
  });

  it('an absent salary is undisclosed, not zero', () => {
    const { candidate } = buildCandidate({ ...good, salaryMin: '', salaryUnit: '' }, {});
    expect(candidate.salaryDisclosed).toBe(false);
    expect(candidate.salaryMin).toBeNull();
  });

  it('refuses plain-http application links and rows with no way to apply', () => {
    expect(isPublishable(buildCandidate({ ...good, applyUrl: 'http://careers.example/jobs' }, {}).issues)).toBe(false);
    const none = buildCandidate({ ...good, applyUrl: '', applyEmail: '' }, {});
    expect(none.issues.some((i) => i.field === 'applyUrl' && /Neither/.test(i.message))).toBe(true);
  });

  it('uses the source defaults only when the row leaves a value out', () => {
    const { candidate, issues } = buildCandidate({ ...good, jobType: '', workMode: '' }, { jobType: 'contract', workMode: 'remote' });
    expect(candidate.jobType).toBe('contract');
    expect(candidate.workMode).toBe('remote');
    expect(isPublishable(issues)).toBe(true);
  });

  it('a missing identifier, title or company blocks the row and names the field', () => {
    const { issues } = buildCandidate({ ...good, sourceIdentifier: '', title: 'X', companyName: '' }, {});
    const fields = issues.filter((i) => i.severity === 'error').map((i) => i.field);
    expect(fields).toEqual(expect.arrayContaining(['sourceIdentifier', 'title', 'companyName']));
  });

  it('an unreadable value is a warning when it is optional, and an error when the platform needs it', () => {
    const { issues } = buildCandidate({ ...good, city: '', batch: '1800' }, {});
    expect(issues.find((i) => i.field === 'city')?.severity).toBe('warning');
    expect(issues.find((i) => i.field === 'batch')?.severity).toBe('warning');
  });
});

describe('feed safety', () => {
  it('accepts a public https feed and refuses every other kind of address', () => {
    expect(assertSafeFeedUrl('https://feeds.example.com/jobs.csv').hostname).toBe('feeds.example.com');
    for (const bad of ['http://feeds.example.com/x.csv', 'https://localhost/x', 'https://10.0.0.5/x', 'https://192.168.1.2/x', 'https://user:pass@feeds.example.com/x', 'ftp://feeds.example.com/x', 'https://svc.internal/x']) {
      expect(() => assertSafeFeedUrl(bad)).toThrow();
    }
  });

  it('parses a JSON feed given as an array or as an object with a jobs list, and rejects anything else', () => {
    expect(parseFeed('json', '[{"title":"A"}]').rows).toEqual([{ title: 'A' }]);
    expect(parseFeed('json', '{"jobs":[{"title":"B","skills":["x","y"]}]}').rows[0]).toEqual({ title: 'B', skills: '["x","y"]' });
    expect(() => parseFeed('json', '{"nope":1}')).toThrow(/array/);
    expect(() => parseFeed('json', 'not json')).toThrow(/valid JSON/);
  });

  it('maps a source row onto canonical fields using the field map', () => {
    expect(mapRow({ Role: 'Analyst', Co: 'Acme' }, { title: 'Role', companyName: 'Co', city: 'Missing' })).toEqual({ title: 'Analyst', companyName: 'Acme' });
  });
});
