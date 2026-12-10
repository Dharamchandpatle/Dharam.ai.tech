import {
  AI_IMPORT_IMAGE_BATCH_BYTES, AI_IMPORT_IMAGE_COUNT, AI_IMPORT_IMAGE_MIME_TYPES, AI_IMPORT_SPREADSHEET_SHEETS,
  AI_IMPORT_MODES, AI_IMPORT_SOURCE_KINDS, ERROR_CODES, aiImportCompanyDraftSchema, aiImportEditsSchema, aiImportOptionsSchema, objectIdSchema,
} from '@jobsetu/shared';
import { Router, json, raw, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env';
import { requirePermission } from '../middleware/authenticate';
import { createLimiter } from '../middleware/rate-limit';
import { limitRequestStructure } from '../middleware/request-structure';
import { AiUsage } from '../models';
import { aiService } from '../services/ai/ai.service';
import { importPerformance } from '../services/ai/import-performance';
import { geminiCapabilities } from '../services/ai/gemini.provider';
import { withRequestLeases } from '../services/request-lease.service';
import { readImportSpreadsheet, spreadsheetPreview, validateSpreadsheetFile } from '../services/ai/import-spreadsheet';
import { requireImportAccess, universalImports, wakeUniversalImports } from '../services/ai/universal-import.service';
import type { ImportSource } from '../services/ai/universal-source';
import { deleteImport, refreshImportSaves, saveImportRecord } from '../services/ai/universal-records';
import { ApiError } from '../utils/api-error';
import { sendSuccess } from '../utils/api-response';

const payload = z.object({ value: z.string().max(100_000) }).strict();
const textQuery = aiImportOptionsSchema.extend({ source: z.enum(['text', 'url']) });
const filename = z.string().min(1).max(255).optional();
const fileQuery = aiImportOptionsSchema.extend({
  source: z.enum(['image', 'pdf', 'xlsx', 'csv']), filename,
  worksheet: z.string().regex(/^[1-9]\d?$/).transform(Number).pipe(z.number().max(AI_IMPORT_SPREADSHEET_SHEETS)).optional(),
});
const spreadsheetQuery = aiImportOptionsSchema.pick({ target: true }).extend({ source: z.enum(['xlsx', 'csv']), filename });
const imageQuery = aiImportOptionsSchema.extend({ source: z.literal('image').default('image') });
const pageNumber = z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).optional();
const pdfQuery = aiImportOptionsSchema.extend({ source: z.literal('pdf').default('pdf'), startPage: pageNumber, endPage: pageNumber });
const idempotency = z.string().regex(/^[A-Za-z0-9._-]{8,128}$/, 'Provide a valid Idempotency-Key header.');
const intakeLimit = createLimiter({
  limit: env.AI_IMPORT_REQUESTS_PER_MINUTE, windowMs: 60_000, redisScope: 'ai-import-intake',
  message: 'Too many import requests. Try again next minute.',
});
const previewLimit = createLimiter({
  limit: env.AI_IMPORT_REQUESTS_PER_MINUTE, windowMs: 60_000, redisScope: 'ai-import-spreadsheet-preview',
  message: 'Too many spreadsheet previews. Try again next minute.',
});
let uploading = 0;
const uploadCapacity: RequestHandler = (_req, res, next) => {
  if (uploading >= 4) {
    return next(new ApiError(429, ERROR_CODES.RATE_LIMITED, 'Too many uploads in progress. Try again shortly.'));
  }
  uploading++;
  res.once('close', () => { uploading--; });
  next();
};

function requireContentType(req: Request, contentType: string) {
  const encoding = req.get('Content-Encoding')?.toLowerCase();
  if (!req.is(contentType) || (encoding && encoding !== 'identity')) {
    throw new ApiError(415, ERROR_CODES.BAD_REQUEST, 'Send an uncompressed request with Content-Type: ' + contentType + '.');
  }
}

function checkIntake(schema: typeof textQuery | typeof fileQuery | typeof imageQuery | typeof pdfQuery, contentType: string): RequestHandler {
  return (req, res, next) => {
    requireContentType(req, contentType);
    const parsed = schema.parse(req.query);
    const { source, target, mode, multiple, seo, sourceUrl, companyId, retryOf } = parsed;
    const options = { target, mode, multiple, seo, sourceUrl, companyId, retryOf };
    const startPage = 'startPage' in parsed ? parsed.startPage : undefined;
    const endPage = 'endPage' in parsed ? parsed.endPage : undefined;
    requireImportAccess(options, req.auth?.perms);
    res.locals.importIntake = { source, options, key: idempotency.parse(req.get('Idempotency-Key')),
      worksheet: 'worksheet' in parsed ? parsed.worksheet : undefined, filename: 'filename' in parsed ? parsed.filename : undefined,
      pdfRange: startPage || endPage ? { start: startPage, end: endPage } : undefined };
    next();
  };
}

function staffId(res: Response) {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  return staff.id;
}

function actor(res: Response) {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  return { id: staff.id, email: staff.email, perms: staff.perms };
}
const context = (req: Request, res: Response) => ({ ip: req.ip, userAgent: req.get('user-agent'), requestId: res.locals.requestId });
const itemIndex = z.string().regex(/^(?:0|[1-9]\d{0,2})$/).transform(Number).pipe(z.number().lt(250));

async function receive(req: Request, res: Response, input: ImportSource) {
  const { key, options } = res.locals.importIntake;
  const controller = new AbortController();
  const disconnect = () => controller.abort();
  res.once('close', disconnect);
  try {
    const { session, created } = await universalImports.receive(staffId(res), req.auth?.perms, key, options, input, controller.signal);
    if (created || session.status === 'received') wakeUniversalImports();
    if (!res.destroyed) {
      res.location('/api/v1/admin/ai/imports/sessions/' + session.id);
      sendSuccess(res, session, created ? 202 : 200);
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    res.off('close', disconnect);
  }
}

const uploadImages = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.AI_IMPORT_MAX_FILE_BYTES + 1, files: AI_IMPORT_IMAGE_COUNT, fields: 0, parts: AI_IMPORT_IMAGE_COUNT + 1, headerPairs: 16 },
  fileFilter: (_req, file, callback) => {
    if (!AI_IMPORT_IMAGE_MIME_TYPES.some((type) => type === file.mimetype)) {
      callback(new ApiError(415, ERROR_CODES.BAD_REQUEST, 'Each image must declare PNG, JPEG or WebP MIME type.'));
      return;
    }
    callback(null, true);
  },
}).array('images', AI_IMPORT_IMAGE_COUNT);

const parseImages: RequestHandler = (req, res, next) => {
  if (Number(req.get('Content-Length') ?? 0) > AI_IMPORT_IMAGE_BATCH_BYTES + 16_384) {
    return next(new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The image batch exceeds the upload size limit.'));
  }
  uploadImages(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'An image exceeds the upload size limit.'));
      return next(ApiError.badRequest('Send up to ' + AI_IMPORT_IMAGE_COUNT + ' files in the multipart images field.'));
    }
    if (error instanceof ApiError) return next(error);
    if (error) return next(ApiError.badRequest('Invalid multipart image upload.'));
    next();
  });
};

const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.AI_IMPORT_MAX_PDF_BYTES + 1, files: 1, fields: 0, parts: 2, headerPairs: 16 },
  fileFilter: (_req, file, done) => {
    if (file.mimetype !== 'application/pdf') return done(new ApiError(415, ERROR_CODES.BAD_REQUEST, 'The file must declare application/pdf.'));
    done(null, true);
  },
}).single('pdf');

const parsePdf: RequestHandler = (req, res, next) => {
  uploadPdf(req, res, (error: unknown) => {
    if (error instanceof ApiError) return next(error);
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return next(new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The PDF exceeds the upload size limit.'));
    }
    if (error || !req.file) return next(ApiError.badRequest('Send one PDF file in the multipart pdf field.'));
    next();
  });
};

const parseRawFile = raw({ type: 'application/octet-stream', limit: env.AI_IMPORT_MAX_FILE_BYTES, inflate: false });

export const adminUniversalImportRouter = Router();
adminUniversalImportRouter.use(requirePermission('ai:universal_import'));
adminUniversalImportRouter.get('/options', (req, res) => sendSuccess(res, universalImports.options(req.auth?.perms)));
adminUniversalImportRouter.get('/settings', requirePermission('ai:read'), (req, res) => {
  const options = universalImports.options(req.auth?.perms);
  sendSuccess(res, {
    ...options, provider: 'gemini', configured: aiService.importConfigured(),
    models: { fast: env.AI_IMPORT_FAST_MODEL, smart: env.AI_IMPORT_SMART_MODEL },
    smartConfigured: Boolean(geminiCapabilities(env.AI_IMPORT_SMART_MODEL)?.structuredOutput),
    cacheHours: Math.min(env.AI_IMPORT_CACHE_HOURS, env.AI_IMPORT_SESSION_RETENTION_DAYS * 24),
    modes: AI_IMPORT_MODES, sources: options.enabled ? AI_IMPORT_SOURCE_KINDS : [],
    retentionDays: env.AI_IMPORT_SESSION_RETENTION_DAYS, usageRetentionDays: 30,
    requestsPerMinute: env.AI_RATE_LIMIT_PER_MINUTE, requestsPerDay: env.AI_DAILY_REQUEST_LIMIT,
    submissionsPerMinute: env.AI_IMPORT_REQUESTS_PER_MINUTE, maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
  });
});
adminUniversalImportRouter.post('/connection-test', requirePermission('ai:test'), async (req, res) => {
  const mode = z.object({ mode: z.enum(['fast', 'smart']) }).strict().parse(req.body).mode;
  const model = mode === 'fast' ? env.AI_IMPORT_FAST_MODEL : env.AI_IMPORT_SMART_MODEL;
  sendSuccess(res, await withRequestLeases('ai.import.probe', [staffId(res)], () =>
    aiService.testConnection({ staffId: staffId(res), permissions: req.auth?.perms }, model), 'A connection test just ran. Try again shortly.', 2000));
});
adminUniversalImportRouter.get('/usage', requirePermission('ai:read'), async (req, res) => {
  const days = z.enum(['7', '30']).default('7').parse(req.query.days);
  const since = new Date(Date.now() - Number(days) * 86_400_000);
  const counters = {
    attempts: { $sum: { $cond: [{ $gt: ['$attempt', 0] }, 1, 0] } },
    cacheHits: { $sum: { $cond: [{ $eq: ['$status', 'cache_hit'] }, 1, 0] } },
    succeeded: { $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] } },
    invalidResponses: { $sum: { $cond: [{ $eq: ['$status', ERROR_CODES.AI_INVALID_OUTPUT] }, 1, 0] } },
    tokenReports: { $sum: { $cond: [{ $isNumber: '$totalTokens' }, 1, 0] } },
    inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' },
    totalTokens: { $sum: '$totalTokens' }, averageLatencyMs: { $avg: { $cond: [{ $gt: ['$attempt', 0] }, '$latencyMs', null] } },
  };
  const [[usage], performance] = await Promise.all([AiUsage.aggregate([
    { $match: { at: { $gte: since }, operation: /^universal_/ } },
    { $facet: {
      totals: [{ $group: { _id: null, ...counters } }],
      daily: [{ $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$at', timezone: 'UTC' } }, ...counters } }, { $sort: { _id: 1 } }],
      models: [{ $group: { _id: '$model', ...counters } }, { $sort: { attempts: -1 } }],
    } },
  ]), importPerformance(since)]);
  sendSuccess(res, { since: since.toISOString(), ...usage, performance });
});
adminUniversalImportRouter.get('/sessions', async (req, res) => {
  const source = z.enum(['text', 'url', 'image', 'pdf', 'xlsx', 'csv']).optional().parse(req.query.source);
  const page = z.coerce.number().int().min(1).max(10_000).default(1).parse(req.query.page);
  sendSuccess(res, await universalImports.list(staffId(res), source, page));
});
adminUniversalImportRouter.post('/sessions', intakeLimit, checkIntake(textQuery, 'application/json'),
  json({ limit: '640kb', inflate: false }), limitRequestStructure, async (req, res) => {
    await receive(req, res, { kind: res.locals.importIntake.source, value: payload.parse(req.body).value });
  });
adminUniversalImportRouter.post('/sessions/upload', intakeLimit, checkIntake(fileQuery, 'application/octet-stream'), uploadCapacity,
  parseRawFile, async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw ApiError.badRequest('Send the file as application/octet-stream.');
    const { source, filename, worksheet } = res.locals.importIntake;
    if (source === 'xlsx' || source === 'csv') validateSpreadsheetFile(source, req.body, filename);
    else if (worksheet !== undefined || filename !== undefined) throw ApiError.badRequest('Worksheet and filename options require a spreadsheet.');
    await receive(req, res, { kind: source, bytes: req.body, worksheet, filename });
  });
adminUniversalImportRouter.post('/spreadsheets/preview', previewLimit, (req, res, next) => {
  requireContentType(req, 'application/octet-stream');
  const query = spreadsheetQuery.parse(req.query);
  requireImportAccess({ target: query.target, mode: 'automatic', multiple: true, seo: false }, req.auth?.perms);
  if (!universalImports.options(req.auth?.perms).enabled) throw new ApiError(503, ERROR_CODES.AI_DISABLED, 'Universal AI Import is disabled on this server.');
  res.locals.spreadsheetPreview = query;
  next();
}, uploadCapacity, parseRawFile, async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw ApiError.badRequest('Send the file as application/octet-stream.');
  const { source, filename } = res.locals.spreadsheetPreview as z.output<typeof spreadsheetQuery>;
  validateSpreadsheetFile(source, req.body, filename);
  const controller = new AbortController();
  const disconnect = () => controller.abort();
  res.once('close', disconnect);
  try {
    const sheets = await readImportSpreadsheet(source, req.body, controller.signal);
    if (!res.destroyed) sendSuccess(res, spreadsheetPreview(sheets));
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    res.off('close', disconnect);
  }
});
adminUniversalImportRouter.post('/sessions/images', intakeLimit, checkIntake(imageQuery, 'multipart/form-data'), uploadCapacity, parseImages,
  async (req, res) => {
    const files = Array.isArray(req.files) ? req.files : [];
    await receive(req, res, { kind: 'image', filename: files.map(({ originalname }) => originalname).join(', ').slice(0, 255),
      images: files.map(({ buffer, mimetype }) => ({ bytes: buffer, mimeType: mimetype })) });
  });
adminUniversalImportRouter.post('/sessions/pdf', intakeLimit, checkIntake(pdfQuery, 'multipart/form-data'), uploadCapacity, parsePdf,
  async (req, res) => {
    await receive(req, res, { kind: 'pdf', filename: req.file!.originalname, bytes: req.file!.buffer, pdfRange: res.locals.importIntake.pdfRange });
  });
adminUniversalImportRouter.get('/sessions/:id', async (req, res) => {
  sendSuccess(res, await refreshImportSaves(await universalImports.get(staffId(res), objectIdSchema.parse(req.params.id))));
});
adminUniversalImportRouter.delete('/sessions/:id', requirePermission('ai:manage'), async (req, res) => {
  await deleteImport(objectIdSchema.parse(req.params.id), actor(res), context(req, res));
  res.status(204).end();
});
adminUniversalImportRouter.post('/sessions/:id/cancel', async (req, res) => {
  sendSuccess(res, await universalImports.change(staffId(res), objectIdSchema.parse(req.params.id), 'cancelled'));
});
adminUniversalImportRouter.post('/sessions/:id/complete', async (req, res) => {
  sendSuccess(res, await universalImports.change(staffId(res), objectIdSchema.parse(req.params.id), 'completed'));
});
adminUniversalImportRouter.patch('/sessions/:id/items/:index/company-draft', requirePermission('company:manage'), async (req, res) => {
  const index = z.string().regex(/^(?:[0-9]|[1-4][0-9])$/).transform(Number).parse(req.params.index);
  sendSuccess(res, await universalImports.saveCompanyDraft(staffId(res), objectIdSchema.parse(req.params.id), index,
    aiImportCompanyDraftSchema.parse(req.body)));
});
adminUniversalImportRouter.patch('/sessions/:id/items/:index/review', json({ limit: '780kb', inflate: false }), limitRequestStructure, async (req, res) => {
  const review = z.object({ edits: aiImportEditsSchema, reviewed: z.boolean() }).strict().parse(req.body);
  sendSuccess(res, await universalImports.saveReview(staffId(res), objectIdSchema.parse(req.params.id), itemIndex.parse(req.params.index),
    review, req.auth?.perms));
});
adminUniversalImportRouter.post('/sessions/:id/items/:index/save', json({ limit: '780kb', inflate: false }), limitRequestStructure, async (req, res) => {
  sendSuccess(res, await saveImportRecord(objectIdSchema.parse(req.params.id), itemIndex.parse(req.params.index), req.body, actor(res), context(req, res)));
});
