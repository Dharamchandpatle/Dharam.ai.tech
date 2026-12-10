import { FileState, type GoogleGenAI } from '@google/genai';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { syncRbac } from '../src/db/rbac';
import { Admin, AiImportSessionModel, AiPdfRemoteFile, AiQuota, AiUsage, Company, Job, Role } from '../src/models';
import { aiService, createAiService } from '../src/services/ai/ai.service';
import { withGeminiPdfFile } from '../src/services/ai/gemini-pdf-files';
import { inspectImportPdf } from '../src/services/ai/import-pdf';
import type { AiProvider } from '../src/services/ai/provider';
import { createUniversalImportService } from '../src/services/ai/universal-import.service';
import { hashPassword } from '../src/utils/password';
import { cookieHeader, cookies, PASSWORD } from './helpers';

const recruitment = readFileSync(new URL('./fixtures/pdf/recruitment-notice.pdf', import.meta.url));
const scan = readFileSync(new URL('./fixtures/pdf/scanned-vacancy-table.pdf', import.meta.url));
const locked = readFileSync(new URL('./fixtures/pdf/locked-notice.pdf', import.meta.url));
const settings = { ...env, AI_ENABLED: true, AI_UNIVERSAL_IMPORT_ENABLED: true, AI_MAX_RETRIES: 0,
  AI_TIMEOUT_MS: 5000, GEMINI_API_KEY: 'unit-gemini-key', AI_IMPORT_PDF_INLINE_BYTES: 1024 };
const opts = { target: 'job', mode: 'automatic', multiple: true, seo: false } as const;
const access = ['*:manage'];
const base = '/api/v1/admin/ai/imports/sessions';
const app = createApp();
let owner: string;
let cookie: string;

function engine() {
  const generate = vi.fn<AiProvider['generate']>();
  const ai = createAiService(settings, undefined, (_key, model) => ({ name: 'gemini', model, generate }));
  return { imports: createUniversalImportService(settings, ai), generate };
}

function result(items: unknown[], extra: Record<string, unknown> = {}) {
  return { text: JSON.stringify({ items, ...extra }), tokens: { total: 10 } };
}

const fact = (field: string, verbatim: string, page: number, quote = verbatim) => ({ field, verbatim, quote, page });
function position(title: string, code: string, page: number, ...extra: ReturnType<typeof fact>[]) {
  return { facts: [fact('title', title, page), fact('referenceNumber', code, page), fact('companyName', 'Atlas Engineering Board', page),
    fact('governmentAdvertisementNumber', 'AEB/2031/04', page), ...extra], ambiguousFields: [] };
}

async function largePdf() {
  const input = await PDFDocument.load(recruitment);
  const doc = await PDFDocument.create();
  for (let index = 0; index < 4; index++) for (const page of await doc.copyPages(input, [0, 1, 2])) doc.addPage(page);
  return Buffer.from(await doc.save());
}

beforeAll(async () => {
  await syncRbac();
  const role = await Role.findOne({ slug: 'super_admin' }).orFail();
  const email = 'pdf-recruitment-test@example.org';
  const staff = await Admin.create({ name: 'PDF test operator', email, role: role._id, passwordHash: await hashPassword(PASSWORD) });
  owner = staff.id;
  const login = await request(app).post('/api/v1/auth/login').set('Origin', env.WEB_APP_URL)
    .send({ email, password: PASSWORD, accountType: 'admin' }).expect(200);
  cookie = cookieHeader(cookies(login));
});

beforeEach(async () => {
  await Promise.all([AiImportSessionModel.deleteMany({}), AiPdfRemoteFile.deleteMany({}), AiQuota.deleteMany({}), AiUsage.deleteMany({})]);
});
afterEach(() => vi.restoreAllMocks());

it('checks real digital, scan-only and locked PDFs, strips active objects and records inert link annotations', async () => {
  expect((await inspectImportPdf(scan, 4)).info).toEqual({ pages: 1, range: { start: 1, end: 1 } });
  await expect(inspectImportPdf(recruitment, 2)).rejects.toMatchObject({ statusCode: 413 });
  await expect(inspectImportPdf(locked, 4)).rejects.toThrow(/password-protected/);
  await expect(inspectImportPdf(Buffer.from('%PDF-1.7\nmalformed\n%%EOF'), 4)).rejects.toThrow(/corrupt/);
  const active = await PDFDocument.load(recruitment);
  active.addJavaScript('Fixture', 'void 0');
  await active.attach(Buffer.from('fixture only'), 'notice.txt');
  const normalized = await inspectImportPdf(Buffer.from(await active.save()), 6, { start: 2, end: 3 }, true);
  const chunk = normalized.chunks![0]!;
  expect(normalized.info).toEqual({ pages: 3, range: { start: 2, end: 3 } });
  expect(chunk.links).toEqual([{ localPage: 2, url: 'https://atlas.example.org/notice' }]);
  const sanitized = await PDFDocument.load(chunk.bytes!);
  expect(sanitized.getPageCount()).toBe(2);
  expect(sanitized.catalog.get(PDFName.of('Names'))).toBeUndefined();
  expect(sanitized.getPage(1).node.get(PDFName.of('Annots'))).toBeUndefined();
});

it('authenticates multipart uploads and rejects bad MIME, encryption, invalid page ranges, and oversized bodies', async () => {
  vi.spyOn(aiService, 'assertImportEnabled').mockReturnValue();
  const upload = (bytes: Buffer, query = '', mime = 'application/pdf') => request(app).post(base + '/pdf?target=job' + query)
    .set('Cookie', cookie).set('Origin', env.WEB_APP_URL).set('Idempotency-Key', 'pdf-same-intake')
    .attach('pdf', bytes, { filename: 'notification.pdf', contentType: mime });
  await request(app).post(base + '/pdf?target=job').attach('pdf', recruitment, 'file.pdf').expect(401);
  await upload(recruitment, '', 'application/octet-stream').expect(415);
  await upload(Buffer.alloc(200)).expect(400);
  const encrypted = await upload(locked).expect(400);
  expect(encrypted.body.error.message).toContain('password-protected');
  await upload(recruitment, '&startPage=2&endPage=1').expect(400);
  await upload(Buffer.alloc(env.AI_IMPORT_MAX_PDF_BYTES + 1)).expect(413);
  const accepted = await upload(recruitment, '&startPage=2&endPage=3').expect(202);
  expect(accepted.body.data.pdf).toEqual({ pages: 3, range: { start: 2, end: 3 } });
  expect(accepted.body.data).not.toHaveProperty('sourceBytes');
  await upload(recruitment, '&startPage=2&endPage=3').expect(200);
  await upload(recruitment, '&startPage=1&endPage=3').expect(409);
  const { imports, generate } = engine();
  generate.mockResolvedValueOnce(result([position('Survey Technician', 'AE-01', 1)],
    { pdfNotes: [{ page: 2, label: 'Deadline', value: 'February 10, 2031', quote: 'Deadline February 10, 2031' }] }));
  await imports.processNext();
  expect(await imports.get(owner, accepted.body.data.id)).toMatchObject({
    pdf: { pages: 3, range: { start: 2, end: 3 } },
    pdfNotes: [expect.objectContaining({ page: 3 })],
    items: [{ evidence: expect.arrayContaining([expect.objectContaining({ field: 'title', page: 2 })]) }],
  });
});

it('keeps separate positions and remaps tables, verbatim details and conflicting dates across chunks', async () => {
  const { imports, generate } = engine();
  generate.mockResolvedValueOnce(result([
    { ...position('Survey Technician', 'AE-01', 10, fact('lastDateToApply', 'February 10, 2031', 10),
      fact('applicationOpeningDate', 'January 10, 2031', 1), fact('notificationDate', 'January 4, 2031', 1),
      fact('examDate', 'March 4, 2031', 10), fact('openings', '7', 2), fact('governmentApplicationFee', 'INR 100', 2)),
      pdfTables: [{ kind: 'vacancies', title: 'Published vacancies', columns: ['Open', 'Reserved', 'Total'],
        rows: [{ cells: ['5', '2', '7'], page: 2, quote: 'Open 5 Reserved 2 Total 7' }] }],
    },
    position('Records Analyst', 'AE-02', 2, fact('openings', '4', 2)),
  ], { pdfNotes: [{ label: 'Eligibility note', value: 'Check the advertised rules', page: 2, quote: 'Check the advertised rules before applying' }] }))
    .mockResolvedValueOnce(result([
      position('Survey Technician', 'AE-01', 1, fact('lastDateToApply', 'February 12, 2031', 2)),
    ], { pdfTables: [{ kind: 'qualification', title: 'Unassigned qualifications', columns: ['Post', 'Qualification'],
      rows: [{ cells: ['Unspecified', 'Diploma'], page: 3, quote: 'Unspecified Diploma' }] }] }));
  const bytes = await largePdf();
  const { session } = await imports.receive(owner, access, 'atlas-multipage', opts, { kind: 'pdf', bytes });
  await imports.processNext();
  const completed = await imports.get(owner, session.id);
  expect(completed).toMatchObject({
    status: 'review_required', pdfProgress: { processedRanges: 2, totalRanges: 2, failedRanges: [] },
    pdfNotes: [{ page: 2, value: 'Check the advertised rules' }],
    pdfTables: [{ rows: [{ page: 12, cells: ['Unspecified', 'Diploma'] }] }],
    items: [
      { fields: { title: 'Survey Technician', openings: 7, applicationOpeningDate: '2031-01-10', notificationDate: '2031-01-04', examDate: '2031-03-04' },
        ambiguousFields: ['lastDateToApply'], pdfTables: [{ rows: [{ page: 2, cells: ['5', '2', '7'] }] }] },
      { fields: { title: 'Records Analyst', openings: 4 } },
    ],
  });
  expect(completed.items?.[0]?.fields).not.toHaveProperty('lastDateToApply');
  expect(completed.items?.[1]?.fields).not.toHaveProperty('governmentApplicationFee');
  expect(completed.items?.[0]?.evidence).toEqual(expect.arrayContaining([
    expect.objectContaining({ field: 'lastDateToApply', page: 10, verbatim: 'February 10, 2031' }),
    expect.objectContaining({ field: 'lastDateToApply', page: 11, verbatim: 'February 12, 2031' }),
  ]));
  expect(generate.mock.calls.map(([call]) => call.source?.kind === 'pdf' && call.source.useFilesApi)).toEqual([true, true]);
  expect(await AiImportSessionModel.findById(session.id).select('+sourceBytes').lean()).not.toHaveProperty('sourceBytes');
  expect(await Job.countDocuments()).toBe(0);
});

it('retains usable PDF jobs after a failed range and flags earlier notices and existing catalog duplicates', async () => {
  const { imports, generate } = engine();
  const company = await Company.create({ name: 'Atlas Engineering Board', slug: 'atlas-engineering-board' });
  await Job.create({
    title: 'Survey Technician', slug: 'atlas-survey-technician', company: company._id, companyName: company.name,
    description: 'Collect and validate municipal surveying data for the organization.',
    jobType: 'full_time', experienceLevel: 'entry', applyUrl: 'https://atlas.example.org/survey',
  });
  const extracted = result([position('Survey Technician', 'AE-01', 1)]);
  generate.mockResolvedValueOnce(extracted);
  const earlier = await imports.receive(owner, access, 'atlas-first-document', opts, { kind: 'pdf', bytes: recruitment });
  await imports.processNext();
  const later = await imports.receive(owner, access, 'atlas-later-document', opts, { kind: 'pdf', bytes: await largePdf() });
  generate.mockResolvedValueOnce(extracted).mockRejectedValueOnce({ status: 504 });
  await imports.processNext();
  const review = await imports.get(owner, later.session.id);
  expect(review).toMatchObject({
    status: 'partially_failed', pdfProgress: { processedRanges: 2, totalRanges: 2, failedRanges: [{ start: 10, end: 12 }] },
    items: [{ fields: { title: 'Survey Technician' }, duplicateWarnings: expect.arrayContaining([
      expect.objectContaining({ reason: 'same_position_in_earlier_pdf', id: earlier.session.id }),
      expect.objectContaining({ reason: 'same_company_title_location_unknown' }),
    ]) }],
  });
  const repeated = await imports.receive(owner, access, 'atlas-document-replay', opts, { kind: 'pdf', bytes: recruitment, pdfRange: { start: 2 } });
  expect(repeated.session.duplicateSourceId).toBe(earlier.session.id);
});

it('keeps an incomplete scanned notice reviewable without inventing deadline or qualifications', async () => {
  const { imports, generate } = engine();
  generate.mockResolvedValueOnce(result([position('Survey Technician', 'AE-01', 1, fact('lastDateToApply', 'February 10', 1))]));
  const { session } = await imports.receive(owner, access, 'atlas-scan-case', opts, { kind: 'pdf', bytes: scan });
  await imports.processNext();
  const review = await imports.get(owner, session.id);
  expect(review).toMatchObject({ status: 'review_required', items: [{
    ambiguousFields: ['lastDateToApply'], missingFields: expect.arrayContaining(['qualifications']),
    pdfNotes: [expect.objectContaining({ value: 'February 10', page: 1 })],
  }] });
  expect(review.items?.[0]?.fields).not.toHaveProperty('lastDateToApply');
});

it('polls staged PDF files until active and records failed cleanup for the scheduler', async () => {
  const upload = vi.fn<GoogleGenAI['files']['upload']>().mockImplementation(async ({ config }) =>
    ({ name: config!.name, state: FileState.PROCESSING }));
  const get = vi.fn<GoogleGenAI['files']['get']>().mockImplementation(async ({ name }) =>
    ({ name, state: FileState.ACTIVE, uri: 'https://generativelanguage.googleapis.com/v1beta/' + name }));
  const remove = vi.fn<GoogleGenAI['files']['delete']>().mockRejectedValueOnce({ status: 503 });
  const infer = vi.fn().mockResolvedValue('structured result');
  const files = { upload, get, delete: remove } as unknown as GoogleGenAI['files'];
  const answer = await withGeminiPdfFile(files, recruitment, new AbortController().signal, infer);
  expect(answer).toBe('structured result');
  expect(upload.mock.calls[0]?.[0].config?.name).toMatch(/^files\/jobsetu-pdf-/);
  expect(get).toHaveBeenCalledOnce();
  expect(remove).toHaveBeenCalledOnce();
  expect(await AiPdfRemoteFile.countDocuments()).toBe(1);
  remove.mockResolvedValueOnce({});
  const cancelled = new AbortController();
  const cancelInference = vi.fn(async () => { cancelled.abort(); throw cancelled.signal.reason; });
  await expect(withGeminiPdfFile(files, scan, cancelled.signal, cancelInference)).rejects.toMatchObject({ name: 'AbortError' });
  expect(remove).toHaveBeenCalledTimes(2);
  expect(await AiPdfRemoteFile.countDocuments()).toBe(1);
});
