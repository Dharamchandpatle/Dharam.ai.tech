import { performance } from 'node:perf_hooks';
import { readFileSync, writeFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adminJobCreateSchema, type AiImportItem, type AiImportOptions, type AiImportSession } from '@jobsetu/shared';
import { env } from '../src/config/env';
import { syncRbac } from '../src/db/rbac';
import { Admin, AiImportSessionModel, AiProviderCooldown, AiUsage, Company, Role } from '../src/models';
import { createJobManually } from '../src/services/admin-job-create.service';
import { adminJobsService } from '../src/services/admin-jobs.service';
import { createAiService } from '../src/services/ai/ai.service';
import { latencyPercentiles } from '../src/services/ai/import-performance';
import { routeImportModel } from '../src/services/ai/import-routing';
import type { AiSource } from '../src/services/ai/provider';
import { factualExtraction } from '../src/services/ai/universal-extraction';
import { createUniversalImportService } from '../src/services/ai/universal-import.service';
import { prepareImportSource, type ImportSource } from '../src/services/ai/universal-source';
import { hashPassword } from '../src/utils/password';

import corpus from './fixtures/universal-import-evaluation.json';
const config = { ...env, GEMINI_API_KEY: 'evaluation-fixture', AI_ENABLED: true, AI_UNIVERSAL_IMPORT_ENABLED: true,
  AI_IMPORT_FAST_MODEL: 'gemini-3.5-flash-lite', AI_IMPORT_SMART_MODEL: 'gemini-3.6-flash',
  AI_RATE_LIMIT_PER_MINUTE: 200, AI_DAILY_REQUEST_LIMIT: 500, AI_MAX_RETRIES: 0, AI_TIMEOUT_MS: 15000 };
const permissions = ['*:manage'];
const options = { target: 'job', mode: 'automatic', multiple: true, seo: false } as const;
const evidence = (field: string, verbatim: string, quote = verbatim, page: number | null = null, imageIndex?: number) => ({ field, verbatim, quote, page, imageIndex });
const candidate = (...facts: ReturnType<typeof evidence>[]) => ({ facts, ambiguousFields: [] });
let owner: string;
let otherOwner: string;
let companyId: string;
let sequence = 0;
const measurements: Record<string, unknown> = {};

function report(suite: string, result: unknown) {
  measurements[suite] = result;
  console.info('IMPORT_EVAL', suite, JSON.stringify(result));
  if (process.env.AI_IMPORT_EVAL_REPORT) writeFileSync(process.env.AI_IMPORT_EVAL_REPORT, JSON.stringify(measurements, null, 2));
}

function workbook(headers: string[], row: string[]) {
  const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const worksheet = [headers, row].map((cells, index) => '<row r="' + (index + 1) + '">' + cells.map((cell, col) =>
    '<c r="' + String.fromCharCode(65 + col) + (index + 1) + '" t="inlineStr"><is><t>' + cell + '</t></is></c>').join('') + '</row>').join('');
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'),
    'xl/workbook.xml': strToU8('<workbook xmlns="' + spreadsheet + '" xmlns:r="' + rel + '"><sheets><sheet name="Roles" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet xmlns="' + spreadsheet + '"><sheetData>' + worksheet + '</sheetData></worksheet>'),
  }));
}

async function prepare(input: Parameters<typeof prepareImportSource>[0], limit: number, signal: AbortSignal) {
  return prepareImportSource(input, limit, signal, async (address) => String(address).endsWith('/robots.txt')
    ? new Response(null, { status: 404 })
    : String(address) === corpus.url.value
      ? new Response('<main><script type="application/ld+json">' + JSON.stringify(corpus.url.posting) + '</script></main>', { headers: { 'Content-Type': 'text/html' } })
      : new Response(null, { status: 404 }));
}

function mockService(cacheHours = 24, settings = config) {
  const generate = vi.fn(async ({ source }: { source?: AiSource }) => {
    const kind = source?.kind;
    if (kind === 'image_set') return {
      text: JSON.stringify({ items: [candidate(
        evidence('title', 'Evaluation Field Coordinator', 'Evaluation Field Coordinator', null, 1),
        evidence('jobType', 'Full-time', 'Full-time - Onsite', null, 1), evidence('workMode', 'Onsite', 'Full-time - Onsite', null, 1),
      )] }), tokens: corpus.image.providerTokens,
    };
    if (kind === 'pdf') {
      const role = (title: string, code: string) => candidate(evidence('title', title, title, 1), evidence('referenceNumber', code, code, 1),
        evidence('companyName', 'Atlas Engineering Board', 'Atlas Engineering Board', 1), evidence('governmentAdvertisementNumber', 'AEB/2031/04', 'AEB/2031/04', 1));
      return { text: JSON.stringify({ items: [role('Survey Technician', 'AE-01'), role('Records Analyst', 'AE-02')] }), tokens: corpus.pdf.providerTokens };
    }
    if (source?.kind !== 'text') throw new Error('Expected deterministic extraction.');
    if (source.text.includes('Invalid response case')) return { text: '{"items":[{"facts":[],"unexpected":true}]}' };
    if (source.text.includes('Conflicting eligibility case')) {
      return { text: JSON.stringify({ items: [candidate(evidence('title', 'Conflicting eligibility case'),
        evidence('lastDateToApply', '2031-12-30'), evidence('lastDateToApply', '2031-12-31'),
        evidence('salaryMax', '900000', 'Pay: 900000'))] }) };
    }
    return {
      text: JSON.stringify({ items: [candidate(evidence('title', 'Evaluation Analyst'), evidence('companyName', 'Evaluation Labs'),
        evidence('description', 'Review quantitative reports and maintain hiring records.'),
        evidence('lastDateToApply', '31 December 2031'), evidence('applyUrl', 'https://jobs.example.org/evaluation-analyst'))] }),
      tokens: corpus.text.providerTokens,
    };
  });
  const settingsWithCache = { ...settings, AI_IMPORT_CACHE_HOURS: cacheHours };
  const ai = createAiService(settingsWithCache, undefined, (_key, model) => ({ name: 'gemini', model, generate }));
  return { imports: createUniversalImportService(settingsWithCache, ai, prepare), generate };
}

async function run(imports: ReturnType<typeof createUniversalImportService>, input: ImportSource, user = owner, selection: AiImportOptions = options) {
  const start = performance.now();
  const { session } = await imports.receive(user, permissions, 'evaluation-' + ++sequence, selection, input);
  expect(await imports.processNext()).toBe(true);
  const completed = await imports.get(user, session.id);
  return { completed, elapsed: Math.round(performance.now() - start) };
}

const textSource = { kind: 'text', value: corpus.text.value } as const;

function evaluationScreenshot(lines = corpus.image.lines) {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300"><rect width="800" height="300" fill="white"/>' +
    lines.map((line, index) => '<text x="30" y="' + (60 + index * 55) + '" font-size="22">' + line + '</text>').join('') + '</svg>');
  return sharp(svg).png().toBuffer();
}

function measure(results: { completed: AiImportSession; elapsed: number }[], usage: { status: string; totalTokens?: number | null }[]) {
  return {
    ...latencyPercentiles(results.map(({ elapsed }) => elapsed)),
    providerAttempts: usage.filter(({ status }) => status !== 'cache_hit').length,
    cacheHits: usage.filter(({ status }) => status === 'cache_hit').length,
    reportedTokens: usage.reduce((sum, row) => sum + (row.totalTokens ?? 0), 0),
  };
}

function fieldScore(items: AiImportItem[], expected: Record<string, string | number>[]) {
  let correct = 0;
  let total = 0;
  for (const [index, fields] of expected.entries()) {
    const item = fields.referenceNumber === undefined ? items[index] : items.find(({ fields: actual }) =>
      actual.referenceNumber === fields.referenceNumber);
    for (const [field, value] of Object.entries(fields)) {
      total++;
      if (item?.fields[field] === value) correct++;
    }
  }
  return { correct, total };
}

beforeAll(async () => {
  await syncRbac();
  const role = await Role.findOne({ slug: 'super_admin' }).orFail();
  const passwordHash = await hashPassword('Evaluation fixture only 2031');
  const [staff, other, company] = await Promise.all([
    Admin.create({ name: 'Evaluation owner', email: 'evaluation-owner@example.org', passwordHash, role: role._id }),
    Admin.create({ name: 'Evaluation peer', email: 'evaluation-peer@example.org', passwordHash, role: role._id }),
    Company.create({ name: 'Evaluation Labs', slug: 'evaluation-labs' }),
  ]);
  owner = staff.id;
  otherOwner = other.id;
  companyId = company.id;
});

describe('universal importer evaluation', () => {
  it('measures grounded fields, missing values, duplicate warnings, invalid output and local parsing', async () => {
    const { imports, generate } = mockService(0);
    const editor = { id: owner, email: 'evaluation-owner@example.org', perms: permissions };
    const job = await createJobManually(adminJobCreateSchema.parse({
      title: 'Evaluation Analyst', companyId, description: corpus.text.expected.description, jobType: 'full_time', workMode: 'remote',
      experienceLevel: 'entry', sector: 'private', locationIds: [], skillIds: [], publishNow: false,
      applyUrl: corpus.text.expected.applyUrl,
    }), editor);
    const entries = [
      { input: textSource, expected: [corpus.text.expected], missing: corpus.text.missing },
      { input: { kind: 'image', bytes: await evaluationScreenshot() } as const, expected: [corpus.image.expected], missing: corpus.image.missing },
      { input: { kind: 'pdf', bytes: readFileSync(new URL('./fixtures/pdf/' + corpus.pdf.file, import.meta.url)) } as const, expected: corpus.pdf.expected, missing: corpus.pdf.missing },
      { input: { kind: 'url', value: corpus.url.value } as const, expected: [corpus.url.expected], missing: corpus.url.missing },
      { input: { kind: 'csv', bytes: Buffer.from([corpus.csv.headers.join(','), corpus.csv.row.join(',')].join('\n')) } as const, expected: [corpus.csv.expected], missing: corpus.csv.missing },
      { input: { kind: 'xlsx', bytes: workbook(corpus.xlsx.headers, corpus.xlsx.row) } as const, expected: [corpus.xlsx.expected], missing: corpus.xlsx.missing },
    ];
    let correct = 0;
    let fields = 0;
    let missing = 0;
    let absent = 0;
    let duplicates = 0;
    const results: Awaited<ReturnType<typeof run>>[] = [];
    for (const entry of entries) {
      const result = await run(imports, entry.input);
      results.push(result);
      const { completed } = result;
      expect(completed.status).toBe('review_required');
      const items = completed.items ?? [];
      expect(items).toHaveLength(entry.expected.length);
      const score = fieldScore(items, entry.expected);
      expect(score.correct, entry.input.kind + ' field match').toBe(score.total);
      correct += score.correct;
      fields += score.total;
      for (const item of items) for (const field of entry.missing) {
        missing++;
        if (item.unresolved?.[field] === null && !Object.hasOwn(item.fields, field)) absent++;
      }
      if (entry.input.kind === 'text') {
        expect(items[0]?.duplicateWarnings).toEqual(expect.arrayContaining([expect.objectContaining({ id: job.id })]));
        duplicates++;
      } else expect(items.every((item) => item.duplicateWarnings.length === 0)).toBe(true);
    }
    expect(generate).toHaveBeenCalledTimes(3);
    expect(correct).toBe(fields);
    expect(absent).toBe(missing);
    const conflict = await run(imports, { kind: 'text', value: 'Job title: Conflicting eligibility case\nDeadline: 2031-12-30\nCorrection unclear: 2031-12-31' });
    expect(conflict.completed.items?.[0]).toMatchObject({ unresolved: { lastDateToApply: null, salaryMax: null },
      ambiguousFields: expect.arrayContaining(['salaryMax', 'lastDateToApply']) });
    expect(conflict.completed.validationFailures).toBe(1);
    const invalid = await run(imports, { kind: 'text', value: 'Invalid response case' });
    expect(invalid.completed.failure?.code).toBe('AI_INVALID_OUTPUT');
    report('corpus', { correct, fields, absent, missing, duplicates, duplicateNegatives: entries.length - 1,
      errorCasesDetected: 1, injectedErrorCases: 1, failedValidSources: 0, rejectedFacts: conflict.completed.validationFailures,
      ...measure(results, await AiUsage.find({ sessionId: { $in: results.map(({ completed }) => completed.id) } }).lean()) });
  }, 120_000);

  it('measures uncached and warm requests, with owner isolation, normalization and stale-worker recovery', async () => {
    const disabled = mockService(0);
    const enabled = mockService();
    const baseline: Awaited<ReturnType<typeof run>>[] = [];
    const warm: Awaited<ReturnType<typeof run>>[] = [];
    for (let i = 0; i < 20; i++) baseline.push(await run(disabled.imports, textSource));
    const seed = await run(enabled.imports, textSource);
    for (let i = 0; i < 20; i++) warm.push(await run(enabled.imports, { ...textSource, value: textSource.value.replaceAll('\n', '\r\n') }));
    const rollup = async (results: typeof warm) => measure(results, await AiUsage.find({ sessionId: { $in: results.map(({ completed }) => completed.id) } }).lean());
    const baselineResult = await rollup(baseline);
    const warmResult = await rollup(warm);
    expect(baselineResult).toMatchObject({ providerAttempts: 20, cacheHits: 0, reportedTokens: 20 * corpus.text.providerTokens.total });
    expect(warmResult).toMatchObject({ providerAttempts: 0, cacheHits: 20, reportedTokens: 0 });
    expect(warm.every(({ completed }) => completed.duplicateSourceId && completed.items?.[0]?.fields.title === 'Evaluation Analyst')).toBe(true);
    const outside = await run(enabled.imports, textSource, otherOwner);
    expect((await rollup([outside])).providerAttempts).toBe(1);
    const { session } = await enabled.imports.receive(owner, permissions, 'abandoned-evaluation', options, textSource);
    await AiImportSessionModel.updateOne({ _id: session.id }, { $set: { status: 'extracting', lease: 'old-lease', leaseUntil: new Date(Date.now() - 1000) } });
    await enabled.imports.expireInterrupted();
    expect(await enabled.imports.processNext()).toBe(true);
    const resumed = await enabled.imports.get(owner, session.id);
    expect(resumed).toMatchObject({ status: 'review_required', recoveries: 1, items: seed.completed.items?.map((item) => ({ fields: item.fields })) });
    report('cache', { baseline: baselineResult, warm: warmResult,
      fastInstructionCharacters: factualExtraction('job', 10, 0, undefined, false, false).instructions.length,
      previousInstructionCharacters: factualExtraction('job', 10).instructions.length });
  }, 120_000);

  it('falls back only from an unavailable Smart model and shares provider cooldown', async () => {
    expect(routeImportModel({ ...config, AI_IMPORT_SMART_MODEL: '' }, 'automatic', 'pdf', []).routing).toMatchObject({ mode: 'fast', reason: expect.stringMatching(/unavailable/) });
    const { imports, generate } = mockService(0);
    generate.mockRejectedValueOnce({ status: 404 });
    const complex = { ...textSource, value: textSource.value + '\nPosition: Secondary optional role' };
    const fallback = await run(imports, complex);
    expect(fallback.completed.routing).toMatchObject({ mode: 'fast', reason: expect.stringMatching(/could not serve/) });
    expect(generate).toHaveBeenCalledTimes(2);
    generate.mockRejectedValueOnce({ status: 429, retryAfterMs: 5000 });
    expect((await run(imports, textSource)).completed.failure?.code).toBe('AI_PROVIDER_QUOTA_EXCEEDED');
    const cooldown = await AiProviderCooldown.findById('gemini').orFail();
    expect(cooldown.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect((await run(imports, textSource)).completed.failure?.code).toBe('AI_PROVIDER_QUOTA_EXCEEDED');
    expect(generate).toHaveBeenCalledTimes(3);
    await AiProviderCooldown.deleteMany({});
  });

  it('blocks immediate publication of a new AI draft through the normal job API', async () => {
    const editor = { id: owner, email: 'evaluation-owner@example.org', perms: permissions };
    const { Types } = await import('mongoose');
    const job = await createJobManually(adminJobCreateSchema.parse({
      title: 'Approval fixture', companyId, description: 'Explicitly check publication review permissions for imported jobs.',
      jobType: 'full_time', workMode: 'remote', experienceLevel: 'entry', sector: 'private', locationIds: [], skillIds: [],
      publishNow: false, applyUrl: 'https://jobs.example.org/confirm',
    }), editor, undefined, { id: new Types.ObjectId(), sessionId: 'evaluation-approval' });
    await expect(adminJobsService.applyAction(job.id, { action: 'publish' }, editor)).rejects.toMatchObject({ code: 'CONFLICT' });
    await adminJobsService.applyAction(job.id, { action: 'submit_for_review' }, editor);
    await adminJobsService.applyAction(job.id, { action: 'approve' }, editor);
    await expect(adminJobsService.applyAction(job.id, { action: 'publish' }, editor)).resolves.toMatchObject({ status: 'published' });
  });

  it('repairs only rejected critical fields and independently checks the replacement quote', async () => {
    const { imports, generate } = mockService(0);
    generate.mockResolvedValueOnce({ text: JSON.stringify({ items: [candidate(
      evidence('title', 'Evaluation Analyst'), evidence('lastDateToApply', '30 December 2031'),
    )] }) }).mockResolvedValueOnce({ text: JSON.stringify(candidate(evidence('lastDateToApply', '31 December 2031'))) });
    const { completed } = await run(imports, textSource, owner, { ...options, mode: 'smart' });
    expect(completed.items?.[0]).toMatchObject({ fields: { title: 'Evaluation Analyst', lastDateToApply: '2031-12-31' } });
    expect(completed.validationFailures).toBe(1);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(await AiUsage.exists({ sessionId: completed.id, operation: 'universal_field_repair', status: 'success' })).toBeTruthy();
  });

  it('coalesces concurrent cache misses from two sessions with the same owner and source', async () => {
    const { imports, generate } = mockService();
    const original = generate.getMockImplementation()!;
    generate.mockImplementation(async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return original(request);
    });
    const input = { ...textSource, value: textSource.value + '\nUnique concurrency fixture.' };
    const sessions = await Promise.all(['concurrent-evaluation-a', 'concurrent-evaluation-b'].map((key) =>
      imports.receive(owner, permissions, key, options, input)));
    expect(await Promise.all([imports.processNext(), imports.processNext()])).toEqual([true, true]);
    expect(generate).toHaveBeenCalledTimes(1);
    const results = await Promise.all(sessions.map(({ session }) => imports.get(owner, session.id)));
    expect(results.every(({ status }) => status === 'review_required')).toBe(true);
  });

  it.skipIf(process.env.RUN_AI_IMPORT_EVAL_LIVE !== '1')('reports a bounded live Gemini evaluation using synthetic inputs', async () => {
    const live = { ...config, GEMINI_API_KEY: env.GEMINI_API_KEY, AI_IMPORT_CACHE_HOURS: 0,
      AI_IMPORT_FAST_MODEL: env.AI_IMPORT_FAST_MODEL, AI_IMPORT_SMART_MODEL: env.AI_IMPORT_SMART_MODEL,
      AI_TIMEOUT_MS: env.AI_TIMEOUT_MS, AI_MAX_RETRIES: env.AI_MAX_RETRIES };
    if (!live.GEMINI_API_KEY) throw new Error('Configure GEMINI_API_KEY before running the controlled live evaluation.');
    const imports = createUniversalImportService(live, createAiService(live), prepare);
    const screenshot = await evaluationScreenshot();
    const applyUrl = 'https://jobs.example.org/evaluation-coordinator';
    const continuation = await evaluationScreenshot([corpus.image.expected.title, 'Apply: ' + applyUrl]);
    const cases: { name: string; input: ImportSource; expected: Record<string, string | number>[] }[] = [
      { name: 'text', input: textSource, expected: [corpus.text.expected] },
      { name: 'image', input: { kind: 'image', bytes: screenshot }, expected: [corpus.image.expected] },
      { name: 'image_set', input: { kind: 'image', images: [{ bytes: screenshot, mimeType: 'image/png' }, { bytes: continuation, mimeType: 'image/png' }] },
        expected: [{ ...corpus.image.expected, applyUrl }] },
      { name: 'digital_pdf', input: { kind: 'pdf', bytes: readFileSync(new URL('./fixtures/pdf/' + corpus.pdf.file, import.meta.url)),
        pdfRange: { start: 1, end: 1 } }, expected: corpus.pdf.expected },
      { name: 'scanned_pdf', input: { kind: 'pdf', bytes: readFileSync(new URL('./fixtures/pdf/scanned-vacancy-table.pdf', import.meta.url)) },
        expected: [{ referenceNumber: 'AE-01', companyName: 'Atlas Engineering Board' }, { referenceNumber: 'AE-02' }] },
      { name: 'xlsx_column_mapping', input: { kind: 'xlsx', bytes: workbook(['Position label', 'Work mode'], ['Evaluation Mapping Analyst', 'Remote']) },
        expected: [{ title: 'Evaluation Mapping Analyst', workMode: 'remote' }] },
    ];
    const statuses = [];
    for (const { name, input, expected } of cases) {
      const result = await run(imports, input);
      const { status, failure, model, items = [] } = result.completed;
      statuses.push({ name, status });
      report('live_' + name, { source: input.kind, status, model, failureCode: failure?.code,
        ...fieldScore(items, expected),
        ...measure([result], await AiUsage.find({ sessionId: result.completed.id }).lean()) });
    }
    expect(statuses).toEqual(cases.map(({ name }) => ({ name, status: 'review_required' })));
  }, 780_000);
});
