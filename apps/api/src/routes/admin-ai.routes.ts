import { json, Router } from 'express';
import { requirePermission } from '../middleware/authenticate';
import { aiService } from '../services/ai/ai.service';
import { companyExtractionRequestSchema, type CompanyExtractionInput } from '../services/ai/company-extraction.schema';
import { extractAiCompany } from '../services/ai/company-extraction.service';
import { extractAiJob } from '../services/ai/job-extraction.service';
import { jobExtractionRequestSchema, type JobExtractionInput } from '../services/ai/job-extraction.schema';
import { withRequestLeases } from '../services/request-lease.service';
import { ApiError } from '../utils/api-error';
import { sendSuccess } from '../utils/api-response';
import { validate } from '../middleware/validate';
import { limitRequestStructure } from '../middleware/request-structure';
import { adminUniversalImportRouter } from './admin-universal-import.routes';

export const adminAiRouter = Router();
adminAiRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
adminAiRouter.use('/imports', adminUniversalImportRouter);

adminAiRouter.get('/status', requirePermission('ai:read'), (_req, res) => {
  sendSuccess(res, aiService.status());
});

adminAiRouter.get('/jobs/options', requirePermission('ai:extract_job'), (_req, res) => {
  const settings = aiService.status();
  sendSuccess(res, {
    enabled: settings.enabled && settings.features.jobImport,
    configured: settings.configured,
    maxInputChars: settings.limits.maxInputChars,
    seoEnabled: settings.features.seoGeneration,
  });
});

const duplicateMessage = 'An identical AI request is already running or just completed. Wait before trying again.';
// JSON escape sequences can take six bytes per UTF-16 code unit.
const extractionJson = json({ limit: '640kb' });

adminAiRouter.post('/jobs/extract', requirePermission('ai:extract_job'), extractionJson, limitRequestStructure, validate({ body: jobExtractionRequestSchema }), async (req, res) => {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  const input = req.body as JobExtractionInput;
  sendSuccess(res, await withRequestLeases('ai.job.extract', [[staff.id, input]], () =>
    extractAiJob({ permissions: req.auth?.perms, staffId: staff.id }, input, { requestId: res.locals.requestId }), duplicateMessage, 2000));
});

adminAiRouter.get('/companies/options', requirePermission('ai:extract_company'), (_req, res) => {
  const settings = aiService.status();
  sendSuccess(res, {
    enabled: settings.enabled && settings.features.companyImport,
    configured: settings.configured,
    maxInputChars: settings.limits.maxInputChars,
    seoEnabled: settings.features.seoGeneration,
  });
});

adminAiRouter.post('/companies/extract', requirePermission('ai:extract_company'), extractionJson, limitRequestStructure, validate({ body: companyExtractionRequestSchema }), async (req, res) => {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  const input = req.body as CompanyExtractionInput;
  sendSuccess(res, await withRequestLeases('ai.company.extract', [[staff.id, input]], () =>
    extractAiCompany({ permissions: req.auth?.perms, staffId: staff.id }, input, { requestId: res.locals.requestId }), duplicateMessage, 2000));
});

adminAiRouter.post('/connection-test', requirePermission('ai:test'), async (req, res) => {
  if (req.body !== undefined && (req.body === null || typeof req.body !== 'object'
    || Array.isArray(req.body) || Object.keys(req.body).length)) {
    throw ApiError.badRequest('The AI connection test takes no request body.');
  }
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  sendSuccess(res, await withRequestLeases('ai.probe', [staff.id], () =>
    aiService.testConnection({ permissions: req.auth?.perms, staffId: staff.id }), duplicateMessage, 2000));
});
