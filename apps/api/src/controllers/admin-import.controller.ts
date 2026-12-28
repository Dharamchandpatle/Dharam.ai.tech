import { IMPORT_FIELDS, adminJobCreateSchema, csvUploadSchema, importSourceCreateSchema, importSourceUpdateSchema, objectIdSchema, stagedApproveSchema, stagedBulkSchema, stagedListQuerySchema, stagedRejectSchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { slugify } from '../utils/strings';
import { toCsvDownload } from '../services/import/csv';
import { parseCsvText } from '../services/import/csv';
import { assertSafeFeedUrl } from '../services/import/connectors';
import { evaluateRows, previewSource, runSource, stageUpload, summarisePreview, type RunError } from '../services/import/pipeline.service';
import { stagingService } from '../services/import/staging.service';
import { runWhenDue } from '../jobs/task-lease';
import { checkApplicationLinks, closingSoonCount, runAutomationPass } from '../services/import/automation.service';
import { createJobManually } from '../services/admin-job-create.service';
import { ImportRun, JobSource, Job, SchedulerRun, StagedJob } from '../models';
import { recordAudit } from '../services/audit.service';
import { hasPermission } from '../utils/permissions';


const idParams = z.object({ id: objectIdSchema });
/** Byte-order mark so spreadsheet apps read the file as UTF-8. */
const BOM = String.fromCharCode(0xfeff);

const ctxOf = (req: Request, res: Response) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null });

function staffOf(res: Response) {
  const s = res.locals.staff;
  if (!s) throw ApiError.unauthorized();
  return { id: s.id, email: s.email, roleSlug: s.roleSlug, perms: s.perms };
}

/** Field names an administrator sees, in the order of the template. */
const TEMPLATE_HEADERS = ['sourceIdentifier', 'title', 'companyName', 'description', 'city', 'state', 'jobType', 'workMode', 'experienceLevel', 'salaryMin', 'salaryMax', 'salaryUnit', 'skills', 'applyUrl', 'applyEmail', 'deadline', 'qualifications', 'batch', 'openings'];
const TEMPLATE_SAMPLE = ['JOB-2026-001', 'Junior Data Analyst', 'Example Analytics Pvt Ltd', 'Analyse weekly operational data and prepare reports for the operations team.', 'Bengaluru', 'Karnataka', 'Full time', 'Onsite', '0-2 years', '30000', '', 'per month', 'Excel; SQL', 'https://careers.example.com/jobs/001', '', '2099-12-31', 'Graduate in any discipline', '2026', '2'];

function safeHealth(value: Record<string, unknown> | undefined) {
  if (!value) return null;
  return { state: value.state, lastRunAt: value.lastRunAt, lastSuccessAt: value.lastSuccessAt, consecutiveFailures: value.consecutiveFailures,
    reliability: value.reliability, lastError: value.state === 'failing' ? 'The last source sync failed. Check source access and mapping, then retry.' : null };
}

function sourceDto(s: Record<string, unknown> & { _id: unknown; health?: Record<string, unknown>; window?: Record<string, unknown> }) {
  return {
    id: String(s._id),
    name: s.name,
    slug: s.slug,
    connectorType: s.connectorType,
    url: s.url,
    termsUrl: s.termsUrl,
    authorizationBasis: s.authorizationBasis,
    contactEmail: s.contactEmail,
    enabled: s.enabled,
    frequencyMinutes: s.frequencyMinutes,
    window: s.window,
    rateLimitPerMinute: s.rateLimitPerMinute,
    publishPolicy: s.publishPolicy,
    fieldMap: s.fieldMap,
    defaults: s.defaults,
    nextRunAt: s.nextRunAt,
    health: safeHealth(s.health),
  };
}

export const adminImportController = {
  // ----- sources -----

  async listSources(req: Request, res: Response) {
    const q = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(req.query);
    const filter = {};
    const [rows, total] = await Promise.all([
      JobSource.find(filter).sort({ name: 1 }).skip(skipFor(q.page, q.limit)).limit(q.limit).lean(),
      JobSource.countDocuments(filter),
    ]);
    sendPaginated(res, rows.map((r) => sourceDto(r as never)), buildPagination(q.page, q.limit, total));
  },

  async getSource(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const s = await JobSource.findById(id).lean();
    if (!s) throw ApiError.notFound('Source');
    sendSuccess(res, sourceDto(s as never));
  },

  async createSource(req: Request, res: Response) {
    const input = importSourceCreateSchema.parse(req.body ?? {});
    assertSafeFeedUrl(input.url);
    assertSafeFeedUrl(input.termsUrl);
    const staff = staffOf(res);
    const slug = slugify(input.name);
    if (await JobSource.exists({ slug })) throw ApiError.conflict('A source with this name already exists.');
    const s = await JobSource.create({
      ...input,
      slug,
      window: { startHour: input.windowStartHour, endHour: input.windowEndHour },
      nextRunAt: input.enabled ? new Date() : null,
      createdBy: staff.id,
      updatedBy: staff.id,
    });
    await recordAudit({ actor: { kind: 'Admin', id: staff.id, email: staff.email }, action: 'import.source_create', resource: { type: 'JobSource', id: s._id }, changes: { after: { name: s.name, connectorType: s.connectorType, enabled: s.enabled } }, context: ctxOf(req, res) });
    sendSuccess(res, sourceDto(s.toObject() as never), 201);
  },

  async updateSource(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const input = importSourceUpdateSchema.parse(req.body ?? {});
    const s = await JobSource.findById(id);
    if (!s) throw ApiError.notFound('Source');
    if (input.url) assertSafeFeedUrl(input.url);
    if (input.termsUrl) assertSafeFeedUrl(input.termsUrl);
    const staff = staffOf(res);
    const before = { enabled: s.enabled, url: s.url, frequencyMinutes: s.frequencyMinutes };
    const { windowStartHour, windowEndHour, ...rest } = input;
    for (const [k, v] of Object.entries(rest)) s.set(k, v);
    if (windowStartHour !== undefined) s.set('window.startHour', windowStartHour);
    if (windowEndHour !== undefined) s.set('window.endHour', windowEndHour);
    if (input.enabled === true && !s.nextRunAt) s.set('nextRunAt', new Date());
    if (input.enabled === false) s.set('nextRunAt', null);
    s.set('updatedBy', staff.id);
    await s.save();
    await recordAudit({ actor: { kind: 'Admin', id: staff.id, email: staff.email }, action: 'import.source_update', resource: { type: 'JobSource', id: s._id }, changes: { before, after: { enabled: s.enabled, url: s.url, frequencyMinutes: s.frequencyMinutes } }, context: ctxOf(req, res) });
    sendSuccess(res, sourceDto(s.toObject() as never));
  },

  async testSource(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    sendSuccess(res, await previewSource(id));
  },

  async runSource(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const staff = staffOf(res);
    const outcome = await runSource(id, { trigger: 'manual', triggeredBy: staff.id });
    sendSuccess(res, outcome.kind === 'ran' && outcome.status === 'failed'
      ? { ...outcome, errors: [{ row: 0, message: 'The feed could not be processed. Check source access and field mapping, then retry. Detailed connection errors are hidden.' }] }
      : outcome);
  },

  async retryRun(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const run = await ImportRun.findById(id).select('source status trigger sourceName').lean();
    if (!run) throw ApiError.notFound('Import run');
    if (run.status !== 'failed' || !run.source || run.trigger === 'upload') throw ApiError.conflict('Only failed scheduled source runs can be retried. Manual uploads must be uploaded again.');
    const staff = staffOf(res);
    const outcome = await runSource(String(run.source), { trigger: 'manual', triggeredBy: staff.id });
    await recordAudit({ actor: { kind: 'Admin', id: staff.id, email: staff.email }, action: 'import.retry_run', resource: { type: 'ImportRun', id: run._id }, changes: { after: { outcome: outcome.kind, sourceName: run.sourceName } }, context: ctxOf(req, res) });
    sendSuccess(res, outcome.kind === 'ran' && outcome.status === 'failed'
      ? { ...outcome, errors: [{ row: 0, message: 'The feed could not be processed. Check source access and field mapping, then retry. Detailed connection errors are hidden.' }] }
      : outcome);
  },

  // ----- run history and reports -----

  async listRuns(req: Request, res: Response) {
    const q = z.object({ sourceId: objectIdSchema.optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.sourceId) filter.source = q.sourceId;
    const [rows, total] = await Promise.all([
      ImportRun.find(filter).sort({ createdAt: -1 }).skip(skipFor(q.page, q.limit)).limit(q.limit).lean(),
      ImportRun.countDocuments(filter),
    ]);
    sendPaginated(
      res,
      rows.map((r) => ({ id: String(r._id), sourceId: r.source ? String(r.source) : null, sourceName: r.sourceName, trigger: r.trigger, status: r.status, attempt: r.attempt, counts: r.counts, error: r.status === 'failed' ? r.trigger === 'upload' ? 'The uploaded file could not be processed. Upload it again after correcting the file. Detailed diagnostics are hidden.' : 'The feed could not be processed. Check the source URL, access and field mapping, then retry. Detailed connection errors are hidden.' : r.error, startedAt: r.startedAt, finishedAt: r.finishedAt, nextAttemptAt: r.nextAttemptAt, errorCount: r.errors?.length ?? 0, errors: (r.errors ?? []).slice(0, 10) })),
      buildPagination(q.page, q.limit, total),
    );
  },

  async runErrors(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const run = await ImportRun.findById(id).lean<{ errors: RunError[] } | null>();
    if (!run) throw ApiError.notFound('Import run');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-errors-${id}.csv"`);
    res.send(`${BOM}${toCsvDownload(['row', 'message'], (run.errors ?? []).map((e) => [e.row, e.message]))}`);
  },

  /** A blank CSV with the canonical headers and one example row, for a source to be filled in against. */
  template(_req: Request, res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="jobsetu-import-template.csv"');
    res.send(`${BOM}${toCsvDownload(TEMPLATE_HEADERS, [TEMPLATE_SAMPLE])}`);
  },

  // ----- review queue -----

  async listStaged(req: Request, res: Response) {
    const q = stagedListQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.sourceId) filter.source = q.sourceId;
    const [rows, total] = await Promise.all([
      StagedJob.find(filter).sort({ createdAt: 1, _id: 1 }).skip(skipFor(q.page, q.limit)).limit(q.limit).lean(),
      StagedJob.countDocuments(filter),
    ]);
    sendPaginated(
      res,
      rows.map((r) => ({
        id: String(r._id),
        status: r.status,
        sourceName: r.sourceName,
        sourceIdentifier: r.sourceIdentifier,
        fields: r.fields, retryFields: r.status === 'invalid' ? r.retryFields : undefined,
        issues: r.issues,
        duplicateOf: (r.duplicateOf ?? []).map((d) => ({ job: String(d.job), reason: d.reason })),
        sourceUrl: r.sourceUrl,
        createdAt: r.createdAt,
        lastSeenAt: r.lastSeenAt,
      })),
      buildPagination(q.page, q.limit, total),
    );
  },

  async retryRow(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const { fields } = z.object({ fields: z.partialRecord(z.enum(IMPORT_FIELDS), z.string().max(20000)) }).strict().parse(req.body);
    const row = await StagedJob.findById(id).lean();
    if (!row) throw ApiError.notFound('Staged listing');
    if (row.status !== 'invalid') throw ApiError.conflict('Only invalid records can be retried.');
    const raw = { ...fields, sourceIdentifier: row.sourceIdentifier };
    const headers = Object.keys(raw);
    const [result] = await evaluateRows({ rows: [raw], headers, malformed: [] }, Object.fromEntries(headers.map(key => [key,key])),
      row.retryDefaults ?? {}, row.source ?? null, new Date());
    if (!result?.candidate) throw ApiError.badRequest('Missing import fields.');
    const changed = await StagedJob.updateOne({ _id: id, status: 'invalid', lastSeenAt: row.lastSeenAt, run: row.run }, { $set: {
      fields: result.candidate, issues: result.issues, status: result.status, lastSeenAt: new Date(), retryFields: result.status === 'invalid' ? raw : null,
      duplicateOf: result.duplicates.map(d => ({ job: d.job, reason: d.reason })),
    } });
    if (!changed.matchedCount) throw ApiError.conflict('This staged listing changed. Refresh and retry.');
    const staff = staffOf(res);
    await recordAudit({ actor: { kind: 'Admin', id: staff.id }, action: 'import.retry_row', resource: { type: 'StagedJob', id } });
    sendSuccess(res, { status: result.status, issues: result.issues });
  },
  async approve(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const body = stagedApproveSchema.parse(req.body ?? {});
    const staff = staffOf(res);
    if (!hasPermission(staff.perms, 'job:publish')) throw ApiError.forbidden('Publishing an import requires job:publish.');
    sendSuccess(res, await stagingService.approve(id, body, { id: staff.id, email: staff.email }, ctxOf(req, res)));
  },

  async reject(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const { reason } = stagedRejectSchema.parse(req.body ?? {});
    const staff = staffOf(res);
    sendSuccess(res, await stagingService.reject(id, reason, { id: staff.id, email: staff.email }, ctxOf(req, res)));
  },

  async bulk(req: Request, res: Response) {
    const body = stagedBulkSchema.parse(req.body ?? {});
    const staff = staffOf(res);
    if (body.action === 'approve' && !hasPermission(staff.perms, 'job:publish')) throw ApiError.forbidden('Publishing imports requires job:publish.');
    sendSuccess(res, await stagingService.bulk(body.ids, body.action, body.reason, { id: staff.id, email: staff.email }, ctxOf(req, res)));
  },

  // ----- CSV upload -----

  async uploadPreview(req: Request, res: Response) {
    const body = csvUploadSchema.parse(req.body ?? {});
    const parsed = parseCsvText(body.csv);
    if (parsed.rows.length === 0 && parsed.malformed.length === 0) throw ApiError.badRequest('The file has no data rows under its header.');
    const missing = Object.values(body.fieldMap).filter((col) => !parsed.headers.includes(col));
    if (missing.length) throw ApiError.badRequest(`These mapped columns are not in the file: ${missing.join(', ')}.`);
    const rows = await evaluateRows({ rows: parsed.rows, malformed: parsed.malformed, headers: parsed.headers }, body.fieldMap, body.defaults, null, new Date(), 20);
    sendSuccess(res, summarisePreview(rows, { rows: parsed.rows, malformed: parsed.malformed, headers: parsed.headers }));
  },

  async uploadCommit(req: Request, res: Response) {
    const body = csvUploadSchema.parse(req.body ?? {});
    const parsed = parseCsvText(body.csv);
    const missing = Object.values(body.fieldMap).filter((col) => !parsed.headers.includes(col));
    if (missing.length) throw ApiError.badRequest(`These mapped columns are not in the file: ${missing.join(', ')}.`);
    const staff = staffOf(res);
    sendSuccess(res, await stageUpload({ rows: parsed.rows, malformed: parsed.malformed, headers: parsed.headers }, body.fieldMap, body.defaults, { sourceName: body.sourceName, triggeredBy: staff.id }), 201);
  },

  // ----- manual job creation -----

  async createJob(req: Request, res: Response) {
    const input = adminJobCreateSchema.parse(req.body ?? {});
    const staff = staffOf(res);
    if ((input.publishNow || input.publishAt) && !hasPermission(staff.perms, 'job:publish')) {
      throw ApiError.forbidden('Publishing or scheduling a job requires the job:publish permission.');
    }
    sendSuccess(res, await createJobManually(input, { id: staff.id, email: staff.email, perms: staff.perms }, ctxOf(req, res)), 201);
  },

  // ----- monitoring and automation -----

  async health(_req: Request, res: Response) {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 60 * 60_000);
    const [sources, stagedCounts, failedRuns, brokenLinks, brokenTop, closingSoon, scheduledDrafts, unverifiedImported, staleImported, tasks] = await Promise.all([
      JobSource.find({}).sort({ name: 1 }).select('name enabled nextRunAt health frequencyMinutes').lean(),
      StagedJob.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      ImportRun.countDocuments({ status: 'failed', createdAt: { $gte: since } }),
      Job.countDocuments({ status: 'published', 'attribution.applicationUrlStatus': 'broken' }),
      Job.find({ status: 'published', 'attribution.applicationUrlStatus': 'broken' }).sort({ 'attribution.applicationUrlCheckedAt': -1 }).limit(20).select('title slug applyUrl attribution.applicationUrlCheckedAt').lean(),
      closingSoonCount(now),
      Job.countDocuments({ status: { $in: ['draft', 'approved'] }, publishAt: { $ne: null } }),
      Job.countDocuments({ source: 'import', 'attribution.verification': 'unverified', status: 'published' }),
      Job.countDocuments({ source: 'import', status: 'published', 'attribution.lastSeenInSourceAt': { $lt: new Date(now.getTime() - 30 * 86400000) } }),
      SchedulerRun.find().sort({ task: 1 }).select('task status startedAt completedAt nextScheduledAt summary lastError durationMs lastSucceededAt lastFailedAt').lean(),
    ]);
    sendSuccess(res, {
      generatedAt: now.toISOString(),
      sources: sources.map((s) => ({ id: String(s._id), name: s.name, enabled: s.enabled, nextRunAt: s.nextRunAt, frequencyMinutes: s.frequencyMinutes, health: safeHealth(s.health as unknown as Record<string, unknown>) })),
      staged: Object.fromEntries(stagedCounts.map((r) => [r._id, r.n])),
      failedRunsLast24h: failedRuns,
      applicationLinks: { broken: brokenLinks, sample: brokenTop.map((j) => ({ title: j.title, slug: j.slug, applyUrl: j.applyUrl })) },
      closingSoon,
      scheduledDrafts,
      staleImported,
      importedUnverifiedLive: unverifiedImported,
      tasks: tasks.map(({ task, status, startedAt, completedAt, nextScheduledAt, summary, lastError, lastSucceededAt, lastFailedAt, durationMs, _id }) => ({ id: String(_id), task, source: 'background worker', trigger: 'scheduled', status, startedAt, completedAt, lastSucceededAt, lastFailedAt, nextScheduledAt, summary, error: lastError, recovery: lastError ? 'Check the database and provider health, then ensure the API scheduler worker is running.' : null, durationMs })),
    });
  },

  /** Runs the same automatic steps the background scheduler runs, now. Safe to repeat. */
  async automation(req: Request, res: Response) {
    const staff = staffOf(res);
    const claim = await runWhenDue('Publishing and maintenance', 600_000, () => runAutomationPass(new Date()), true);
    if (!claim.acquired) throw ApiError.conflict('A maintenance pass is already running.');
    const report = claim.result;
    await recordAudit({ actor: { kind: 'Admin', id: staff.id, email: staff.email }, action: 'import.automation_run', resource: { type: 'JobSource', id: staff.id }, changes: { after: { published: report.published, archived: report.archived } }, context: ctxOf(req, res) });
    sendSuccess(res, report);
  },

  /**
   * Staff decision that a listing was checked against its official source. This is the only way a job becomes
   * staff_verified. Importing or approving never sets it. Reversing it clears the verifier.
   */
  async setVerification(req: Request, res: Response) {
    const { id } = idParams.parse(req.params);
    const { verified } = z.object({ verified: z.boolean() }).parse(req.body ?? {});
    const staff = staffOf(res);
    const job = await Job.findById(id);
    if (!job) throw ApiError.notFound('Job');
    const before = job.attribution?.verification ?? 'unverified';
    if (verified && !job.applyUrl && !job.applyEmail) {
      throw ApiError.conflict('This listing has no application link or email to check, so it cannot be verified.');
    }
    job.set('attribution.verification', verified ? 'staff_verified' : 'unverified');
    job.set('attribution.verifiedBy', verified ? staff.id : null);
    job.set('attribution.verifiedAt', verified ? new Date() : null);
    job.set('attribution.editedBy', staff.id);
    await job.save();
    await recordAudit({ actor: { kind: 'Admin', id: staff.id, email: staff.email }, action: verified ? 'job.verify' : 'job.unverify', resource: { type: 'Job', id: job._id }, changes: { before: { verification: before }, after: { verification: verified ? 'staff_verified' : 'unverified' } }, context: ctxOf(req, res) });
    sendSuccess(res, { id, verification: verified ? 'staff_verified' : 'unverified', verifiedAt: job.attribution?.verifiedAt ?? null });
  },

  async checkLinks(req: Request, res: Response) {
    const claim = await runWhenDue('Publishing and maintenance', 0, () => checkApplicationLinks(new Date(), 25), true);
    if (!claim.acquired) throw ApiError.conflict('A maintenance pass is already running.');
    sendSuccess(res, claim.result);
  },
};
