import { json, Router } from 'express';
import { hasPermission, objectIdSchema } from '@jobsetu/shared';
import { z } from 'zod';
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
import { Job } from '../models';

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

const seoDraft = z.object({
  title: z.string().trim().min(3).max(150), company: z.string().trim().min(2).max(120),
  description: z.string().trim().min(20).max(20_000), jobId: objectIdSchema.optional(),
}).strict();
const seoExcerpt = z.object({ excerpt: z.string().trim().max(170).nullable() }).strict();
const geminiSeoAvailable = () => {
  const status = aiService.status();
  return status.enabled && status.configured && status.provider === 'gemini' && status.features.seoGeneration;
};
adminAiRouter.get('/jobs/seo/options', requirePermission('ai:generate_seo'), (_req, res) => {
  sendSuccess(res, { available: geminiSeoAvailable() });
});
adminAiRouter.post('/jobs/seo', requirePermission('ai:generate_seo'), extractionJson, limitRequestStructure,
  validate({ body: seoDraft }), async (req, res) => {
    const staff = res.locals.staff;
    const input = req.body as z.infer<typeof seoDraft>;
    if (!staff || !hasPermission(req.auth?.perms, input.jobId ? 'job:update' : 'job:create')) throw ApiError.forbidden();
    if (!geminiSeoAvailable()) throw ApiError.conflict('Gemini SEO suggestions are unavailable.');
    const company = input.company.replace(/\s+/g, ' ');
    const description = input.description.replace(/\s+/g, ' ').slice(0, aiService.status().limits.maxInputChars);
    const result = await withRequestLeases('ai.job.seo', [[staff.id, input]], () =>
      aiService.generate({ staffId: staff.id, permissions: req.auth?.perms }, {
        operation: 'seo_generation', sourceText: description, schema: seoExcerpt,
        jsonSchema: { type: 'object', properties: { excerpt: { type: ['string', 'null'] } }, required: ['excerpt'] },
        instructions: 'Choose a single verbatim excerpt of up to 170 characters that summarizes the role. Copy it from the provided description. Return null if no excerpt is suitable.',
      }), duplicateMessage, 2000);
    const excerpt = result.data.excerpt;
    const metaTitle = (input.title.replace(/\s+/g, ' ') + ' at ' + company).slice(0, 70).trimEnd();
    const metaDescription = excerpt && description.includes(excerpt) ? excerpt : null;
    const other = input.jobId ? { _id: { $ne: input.jobId } } : {};
    const [titleClash, descriptionClash] = await Promise.all([
      Job.exists({ ...other, 'seo.metaTitle': metaTitle }),
      metaDescription ? Job.exists({ ...other, 'seo.metaDescription': metaDescription }) : null,
    ]);
    sendSuccess(res, { metaTitle: titleClash ? null : metaTitle, metaDescription: descriptionClash ? null : metaDescription });
  });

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
