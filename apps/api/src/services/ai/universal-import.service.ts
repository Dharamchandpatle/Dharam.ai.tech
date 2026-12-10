import { createHash, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import {
  AI_IMPORT_ACTIVE_STATUSES, AI_IMPORT_IMAGE_BATCH_BYTES, AI_IMPORT_IMAGE_COUNT, AI_IMPORT_SPREADSHEET_JOBS, ERROR_CODES, hasPermission,
  type AiImportCompanyDraft, type AiImportImageIssue, type AiImportItem, type AiImportOptions, type AiImportPdfNote,
  type AiImportPdfProgress, type AiImportPdfTable, type AiImportReview, type AiImportSession, type AiImportSourceKind, type AiImportStatus, type AiImportUrlSource,
} from '@jobsetu/shared';
import { env, type Env } from '../../config/env';
import { logger } from '../../config/logger';
import { Admin, AiImportSessionModel, Company, Role } from '../../models';
import type { AiImportSessionRow } from '../../models/ai-import-session.model';
import { ApiError } from '../../utils/api-error';
import { aiService } from './ai.service';
import { normalizeImportText } from './extraction-cache';
import { geminiCapabilities } from './gemini.provider';
import { routeImportModel } from './import-routing';
import { checkImageBatch, normalizeImportImages } from './import-images';
import { inspectImportPdf } from './import-pdf';
import { readImportSpreadsheet, selectImportWorksheets, spreadsheetLocator, type ImportWorksheet } from './import-spreadsheet';
import type { matchNamed } from './job-extraction-catalog';
import {
  acceptedImageIssues, addSpreadsheetColumnMapping, factualExtraction, fieldRepair, groundItem, groundPdfDetails, seoExtraction,
  spreadsheetColumnExtraction, spreadsheetJobColumns, spreadsheetJobItem,
} from './universal-extraction';
import { combineImageItems, imageRequiredFields } from './universal-image-review';
import { appendPdfNotes, appendPdfTables, combinePdfItems, matchEarlierPdfPositions } from './universal-pdf-review';
import { checkImportDuplicates, matchImportItem } from './universal-matching';
import { prepareImportSource, validateSourceFile, type ImportSource } from './universal-source';
import { annotateUrlJob, closedNotice, jobsFromUrlMarkup } from './url-job-posting';
import { canonicalImportUrl } from './url-retrieval';

const sourceLifetime = 15 * 60_000;
const processingBudget = 4 * 60_000;
const maximumItems = 50;
const resultLimit = 10;
const clearSource = { sourceBytes: 1, sourceImages: 1, sourceValue: 1, sourceDeadline: 1, lease: 1, leaseUntil: 1 };
const running = { $in: [...AI_IMPORT_ACTIVE_STATUSES] };
const targetPermissions = { job: 'job:create', company: 'company:update', hiring_update: 'article:create' } as const;

export function requireImportAccess(options: AiImportOptions, permissions?: readonly string[]) {
  if (!hasPermission(permissions, 'ai:universal_import') || !hasPermission(permissions, targetPermissions[options.target])
    || (options.seo && !hasPermission(permissions, 'ai:generate_seo'))) throw ApiError.forbidden();
}

function digest(source: ImportSource) {
  return createHash('sha256').update(source.kind + '\0').update(source.bytes ?? source.value!).digest('hex');
}

function imageHashes(images: NonNullable<ImportSource['images']>) {
  const frames = images.map(({ bytes }) => digest({ kind: 'image', bytes }));
  const hash = (order: string[]) => order.length === 1 ? order[0]! : createHash('sha256').update('images\0' + order.join('')).digest('hex');
  return { sourceHash: hash([...frames].sort()), requestHash: hash(frames) };
}

function sessionOptions(options: AiImportSessionRow['options']): AiImportOptions {
  return { target: options.target, mode: options.mode, multiple: options.multiple, seo: options.seo,
    sourceUrl: options.sourceUrl ?? undefined, companyId: options.companyId ?? undefined, retryOf: options.retryOf ?? undefined };
}

function sessionDto(row: Pick<AiImportSessionRow, '_id' | 'status' | 'sourceKind' | 'options' | 'selectedModel' | 'duplicateSourceId'
  | 'imageCount' | 'imageIssues' | 'pdf' | 'pdfProgress' | 'pdfNotes' | 'pdfTables' | 'url'
  | 'items' | 'warnings' | 'failure' | 'createdAt' | 'updatedAt' | 'expiresAt' | 'filename' | 'worksheet'
  | 'processingStartedAt' | 'processingEndedAt' | 'routing' | 'validationFailures' | 'recoveries' | 'extractedCount' | 'duplicateCount' | 'extractionFailures' | 'saves' | 'privateDrafts'>, createdBy?: string): AiImportSession {
  const saves: NonNullable<AiImportSession['saves']> = row.saves ?? {};
  return {
    id: String(row._id), status: row.status, sourceKind: row.sourceKind, options: sessionOptions(row.options),
    model: row.selectedModel ?? undefined, routing: row.routing, validationFailures: row.validationFailures ?? undefined,
    recoveries: row.recoveries ?? 0, duplicateSourceId: row.duplicateSourceId ? String(row.duplicateSourceId) : undefined,
    imageCount: row.sourceKind === 'image' ? row.imageCount ?? 1 : undefined,
    imageIssues: row.imageIssues ?? undefined,
    pdf: row.pdf ? { pages: row.pdf.pages, range: { start: row.pdf.range.start, end: row.pdf.range.end } } : undefined,
    pdfProgress: row.pdfProgress ?? undefined, pdfNotes: row.pdfNotes ?? undefined, pdfTables: row.pdfTables ?? undefined, url: row.url,
    items: (row.items as AiImportItem[] | undefined)?.map((item) => ({ ...item, unresolved: Object.fromEntries(
      [...item.missingFields, ...item.ambiguousFields, ...item.missingRequiredFields ?? []].map((field) => [field, null]),
    ) })), warnings: row.warnings ?? undefined, failure: row.failure?.code && row.failure.message
      ? { code: row.failure.code, message: row.failure.message } : undefined,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
    filename: row.filename ?? undefined, worksheet: row.worksheet ?? undefined, createdBy,
    processingMs: row.processingEndedAt ? row.processingEndedAt.getTime() - (row.processingStartedAt ?? row.createdAt).getTime() : undefined,
    extractedCount: row.extractedCount ?? row.items?.length ?? 0,
    duplicateCount: row.duplicateCount ?? row.items?.filter((item: AiImportItem) => item.duplicateWarnings.length > 0).length ?? 0,
    failedCount: (row.extractionFailures ?? Number(Boolean(row.failure))) + Object.values(saves).filter((save) => save.error).length,
    savedCount: new Set([...Object.keys(saves).filter((index) => saves[Number(index)]?.id).map(Number),
      ...(row.privateDrafts ?? row.items?.flatMap((item: AiImportItem, index: number) => item.companyDraft ? [index] : []) ?? [])]).size,
    saves,
  };
}

function failureFor(error: unknown) {
  return error instanceof ApiError
    ? { code: error.code, message: error.message }
    : { code: ERROR_CODES.INTERNAL_ERROR, message: 'The import could not finish processing.' };
}

function itemFingerprint(item: AiImportItem) {
  return JSON.stringify(Object.entries(item.fields).sort(([left], [right]) => left.localeCompare(right)));
}

export function createUniversalImportService(settings: Env, ai = aiService, prepare = prepareImportSource) {
  const retention = () => new Date(Date.now() + settings.AI_IMPORT_SESSION_RETENTION_DAYS * 86_400_000);

  function options(permissions?: readonly string[]) {
    return {
      enabled: ai.importEnabled(),
      targets: (Object.keys(targetPermissions) as AiImportOptions['target'][]).filter((target) => hasPermission(permissions, targetPermissions[target])),
      seoEnabled: settings.AI_SEO_GENERATION_ENABLED && hasPermission(permissions, 'ai:generate_seo'),
      maxFileBytes: settings.AI_IMPORT_MAX_FILE_BYTES, maxInputChars: settings.AI_MAX_INPUT_CHARS,
      maxImageCount: AI_IMPORT_IMAGE_COUNT, maxImageBatchBytes: AI_IMPORT_IMAGE_BATCH_BYTES,
      maxPdfBytes: settings.AI_IMPORT_MAX_PDF_BYTES, maxPdfPages: settings.AI_IMPORT_MAX_PDF_PAGES,
    };
  }

  async function receive(owner: string, permissions: readonly string[] | undefined, key: string, requested: AiImportOptions, input: ImportSource, signal?: AbortSignal) {
    requireImportAccess(requested, permissions);
    if (requested.sourceUrl) requested = { ...requested, sourceUrl: canonicalImportUrl(requested.sourceUrl, settings.AI_IMPORT_URL_BLOCKED_DOMAINS) };
    const source = { ...input };
    const spreadsheetKind = source.kind === 'xlsx' || source.kind === 'csv' ? source.kind : undefined;
    const spreadsheetJob = spreadsheetKind && requested.target === 'job';
    if (source.kind === 'text') {
      source.value = source.value?.trim();
      if (!source.value) throw ApiError.badRequest('Paste text to import.');
      if (source.value.length > settings.AI_MAX_INPUT_CHARS) {
        throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Source text exceeds the configured character limit.');
      }
    } else if (source.kind === 'url') {
      source.value = canonicalImportUrl(source.value ?? '', settings.AI_IMPORT_URL_BLOCKED_DOMAINS);
    } else if (source.kind === 'image') {
      source.images ??= source.bytes ? [{ bytes: source.bytes }] : [];
      checkImageBatch(source.images, settings.AI_IMPORT_MAX_FILE_BYTES);
      source.bytes = undefined;
    } else {
      if (!source.bytes?.length) throw ApiError.badRequest('Upload a source file.');
      const maxBytes = source.kind === 'pdf' ? settings.AI_IMPORT_MAX_PDF_BYTES : settings.AI_IMPORT_MAX_FILE_BYTES;
      if (source.bytes.length > maxBytes) {
        throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Source file exceeds the configured byte limit.');
      }
      validateSourceFile(source.kind, source.bytes);
    }
    const legacyHash = source.kind === 'text' ? digest(source) : undefined;
    if (source.kind === 'text') source.value = normalizeImportText(source.value!);
    const hashes = source.images ? imageHashes(source.images) : { sourceHash: digest(source), requestHash: undefined };
    const sourceHash = hashes.sourceHash;
    const requestHash = source.worksheet !== undefined
      ? createHash('sha256').update(sourceHash + ':worksheet:' + source.worksheet).digest('hex')
      : source.pdfRange
      ? createHash('sha256').update([sourceHash, source.pdfRange.start ?? '', source.pdfRange.end ?? ''].join(':')).digest('hex')
      : hashes.requestHash;
    const sourceHashes = { $in: [...new Set([sourceHash, ...(legacyHash ? [legacyHash] : [])])] };
    const keyFilter = { owner, idempotencyKey: key };
    async function previous() {
      const row = await AiImportSessionModel.findOne(keyFilter).select('+sourceHash +requestHash').lean();
      if (!row) return null;
      if (![requestHash ?? sourceHash, legacyHash].includes(row.requestHash ?? row.sourceHash) || row.options.target !== requested.target || row.options.mode !== requested.mode
        || row.options.multiple !== requested.multiple || row.options.seo !== requested.seo
        || row.options.sourceUrl !== requested.sourceUrl || row.options.companyId !== requested.companyId || row.options.retryOf !== requested.retryOf) {
        throw ApiError.conflict('This idempotency key already belongs to a different import.');
      }
      return { session: sessionDto(row), created: false };
    }
    const replay = await previous();
    if (replay) return replay;
    if (requested.companyId && !await Company.exists({ _id: requested.companyId })) throw ApiError.badRequest('Choose an existing company.');
    if (requested.retryOf && !await AiImportSessionModel.exists({
      _id: requested.retryOf, owner, sourceHash: sourceHashes, 'options.target': requested.target, status: { $nin: AI_IMPORT_ACTIVE_STATUSES },
    })) throw ApiError.badRequest('Reprocessing requires the original source and target.');
    if (!ai.importEnabled()) ai.assertImportEnabled();
    if (requested.seo && !settings.AI_SEO_GENERATION_ENABLED) {
      throw new ApiError(503, ERROR_CODES.AI_DISABLED, 'AI SEO suggestions are disabled on this server.');
    }
    if (!spreadsheetKind && source.kind !== 'url' && requested.mode !== 'automatic') routeImportModel(settings, requested.mode, source.kind, []);
    let spreadsheet: ImportWorksheet[] | undefined;
    if (spreadsheetKind) {
      spreadsheet = selectImportWorksheets(await readImportSpreadsheet(spreadsheetKind, source.bytes!, signal), source.worksheet);
      if (spreadsheetJob && requested.multiple && spreadsheet.reduce((count, sheet) => count + sheet.rows.length, 0) > AI_IMPORT_SPREADSHEET_JOBS) {
        throw ApiError.badRequest('Select or upload up to ' + AI_IMPORT_SPREADSHEET_JOBS + ' data rows per job import.');
      }
    }
    const sourceImages = source.images && await normalizeImportImages(source.images, signal);
    const pdf = source.kind === 'pdf' ? (await inspectImportPdf(source.bytes!, settings.AI_IMPORT_MAX_PDF_PAGES, source.pdfRange, false, signal)).info : undefined;
    const now = Date.now();
    try {
      // The unique index protects the owner/key invariant across API instances.
      const priorSource = await AiImportSessionModel.findOne({ owner, sourceHash: sourceHashes }).select('_id').sort({ createdAt: -1 }).lean();
      signal?.throwIfAborted();
      const row = await AiImportSessionModel.create({
        ...keyFilter, sourceHash, requestHash, options: requested, sourceKind: source.kind, filename: source.filename, worksheet: source.worksheet,
        sourceValue: spreadsheet ? JSON.stringify(spreadsheet) : source.value,
        sourceBytes: spreadsheet ? undefined : source.bytes, sourceImages, imageCount: sourceImages?.length, pdf,
        status: 'received', duplicateSourceId: priorSource?._id,
        ...(source.kind === 'url' && { url: { originalUrl: source.value!, domain: new URL(source.value!).hostname, status: 'pending' } }),
        sourceDeadline: new Date(now + sourceLifetime), expiresAt: new Date(now + 2 * sourceLifetime),
      });
      return { session: sessionDto(row), created: true };
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        const concurrent = await previous();
        if (concurrent) return concurrent;
      }
      throw error;
    }
  }

  async function list(owner: string, sourceKind?: AiImportSourceKind, page = 1) {
    const [rows, staff] = await Promise.all([
      AiImportSessionModel.aggregate<Parameters<typeof sessionDto>[0]>([
        { $match: { owner: new Types.ObjectId(owner), ...(sourceKind && { sourceKind }) } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: (page - 1) * 30 },
        { $limit: 30 },
        { $project: {
          status: 1, sourceKind: 1, options: 1, selectedModel: 1, filename: 1, duplicateSourceId: 1, url: 1,
          createdAt: 1, updatedAt: 1, expiresAt: 1, processingStartedAt: 1, processingEndedAt: 1, routing: 1, validationFailures: 1, recoveries: 1, extractionFailures: 1, failure: 1, saves: 1,
          extractedCount: { $ifNull: ['$extractedCount', { $size: { $ifNull: ['$items', []] } }] },
          duplicateCount: { $ifNull: ['$duplicateCount', { $size: { $filter: { input: { $ifNull: ['$items', []] }, as: 'item',
            cond: { $gt: [{ $size: { $ifNull: ['$$item.duplicateWarnings', []] } }, 0] },
          } } }] },
          privateDrafts: { $ifNull: ['$privateDrafts', { $filter: {
            input: { $range: [0, { $size: { $ifNull: ['$items', []] } }] }, as: 'index',
            cond: { $ifNull: [{ $arrayElemAt: [{ $map: { input: { $ifNull: ['$items', []] }, as: 'item', in: { $ifNull: ['$$item.companyDraft', false] } } }, '$$index'] }, false] },
          } }] },
        } },
      ]),
      Admin.findById(owner).select('name').lean(),
    ]);
    return rows.map((row) => sessionDto(row, staff?.name));
  }

  async function get(owner: string, id: string) {
    const row = await AiImportSessionModel.findOne({ _id: id, owner }).lean();
    if (!row) throw ApiError.notFound('Import session');
    return sessionDto(row);
  }

  async function change(owner: string, id: string, status: 'cancelled' | 'completed') {
    const from = status === 'cancelled' ? running : { $in: ['review_required', 'partially_failed'] as const };
    const row = await AiImportSessionModel.findOneAndUpdate(
      { _id: id, owner, status: from }, { $set: { status, expiresAt: retention(), ...(status === 'cancelled' && { processingEndedAt: new Date(), processingStatus: status }) }, $unset: clearSource }, { new: true },
    ).lean();
    if (row) return sessionDto(row);
    const current = await get(owner, id);
    if (current.status === status) return current;
    throw ApiError.conflict('The import session cannot make that status transition.');
  }

  async function saveCompanyDraft(owner: string, id: string, index: number, draft: AiImportCompanyDraft) {
    const path = 'items.' + index;
    const row = await AiImportSessionModel.findOneAndUpdate({
      _id: id, owner, 'options.target': 'company',
      status: { $in: ['review_required', 'partially_failed', 'completed'] }, [path]: { $exists: true },
    }, { $set: { [path + '.companyDraft']: draft }, $addToSet: { privateDrafts: index } }, { new: true }).lean();
    if (!row) throw ApiError.notFound('Company review item');
    return sessionDto(row);
  }

  async function saveReview(owner: string, id: string, index: number, review: AiImportReview, permissions?: readonly string[]) {
    const session = await get(owner, id);
    requireImportAccess({ ...session.options, seo: false }, permissions);
    const path = 'items.' + index;
    const row = await AiImportSessionModel.findOneAndUpdate({
      _id: id, owner, status: { $in: ['review_required', 'partially_failed', 'completed'] }, [path]: { $exists: true },
    }, { $set: { [path + '.review']: review } }, { new: true }).lean();
    if (!row) throw ApiError.notFound('Import review item');
    return sessionDto(row);
  }

  async function expireInterrupted() {
    const now = new Date();
    await AiImportSessionModel.updateMany({
      status: { $in: AI_IMPORT_ACTIVE_STATUSES.filter((status) => status !== 'received') },
      leaseUntil: { $lte: now }, sourceDeadline: { $gt: now },
      $or: [{ recoveries: { $lt: 1 } }, { recoveries: { $exists: false } }],
    }, {
      $set: { status: 'received' }, $inc: { recoveries: 1 },
      $unset: { lease: 1, leaseUntil: 1, selectedModel: 1, routing: 1, pdfProgress: 1 },
    });
    await AiImportSessionModel.updateMany({
      status: running,
      $or: [{ status: 'received', sourceDeadline: { $lte: now } }, { leaseUntil: { $lte: now } }],
    }, {
      $set: { status: 'failed', processingStatus: 'failed', processingEndedAt: now, expiresAt: retention(), failure: { code: ERROR_CODES.AI_TIMEOUT, message: 'The import expired or was interrupted. Retry the original source.' } },
      $unset: clearSource,
    });
  }

  async function processNext() {
    if (!ai.importEnabled()) return false;
    const lease = randomUUID();
    const now = new Date();
    const row = await AiImportSessionModel.findOneAndUpdate(
      { status: 'received', sourceDeadline: { $gt: now } },
      { $set: { status: 'validating', processingStartedAt: now, lease, leaseUntil: new Date(now.getTime() + processingBudget + 5000) } },
      { sort: { createdAt: 1 }, new: true },
    ).select('+owner +sourceValue +sourceBytes +sourceImages +sourceHash +requestHash');
    if (!row) return false;

    const id = row.id;
    const owner = String(row.owner);
    const cancellation = new AbortController();
    const deadline = AbortSignal.timeout(processingBudget);
    const signal = AbortSignal.any([cancellation.signal, deadline]);
    const owned = { _id: id, lease, status: running };
    let checking = false;
    const poll = setInterval(async () => {
      if (checking || signal.aborted) return;
      checking = true;
      try {
        if (!await AiImportSessionModel.exists(owned).maxTimeMS(2000)) cancellation.abort();
      } catch {
        // Guard all writes by the lease even when the cancellation check is unavailable.
      } finally {
        checking = false;
      }
    }, 1000);
    poll.unref();

    async function step(status: AiImportStatus, extra: Record<string, unknown> = {}) {
      signal.throwIfAborted();
      const update = await AiImportSessionModel.updateOne(owned, { $set: { status, ...extra } });
      if (!update.matchedCount) cancellation.abort();
      signal.throwIfAborted();
    }

    async function finish(status: AiImportStatus, extra: Record<string, unknown> = {}) {
      await AiImportSessionModel.updateOne(owned, {
        $set: {
          status, processingStatus: status, expiresAt: retention(), processingEndedAt: new Date(), extractedCount: items.length,
          validationFailures,
          duplicateCount: duplicateRows + items.filter((item) => item.duplicateWarnings.length > 0).length,
          extractionFailures: Math.max(failedRows + (pdfProgress?.failedRanges.length ?? 0), Number(Boolean(extra.failure))), ...extra,
        }, $unset: clearSource,
      });
    }

    const items: AiImportItem[] = [];
    const warnings: string[] = [];
    const imageIssues: AiImportImageIssue[] = [];
    let pdfNotes: AiImportPdfNote[] = [];
    let pdfTables: AiImportPdfTable[] = [];
    let pdfProgress: AiImportPdfProgress | undefined;
    let url: AiImportUrlSource | undefined = row.url;
    const documentResult = () => pdfProgress ? { pdfProgress, pdfNotes, pdfTables } : {};
    let partialFailure: ReturnType<typeof failureFor> | undefined;
    let failedRows = 0;
    let duplicateRows = 0;
    let validationFailures = 0;
    let repairAttempted = false;
    try {
      const staff = await Admin.findById(owner).select('role status').lean();
      const role = staff?.status === 'active' && await Role.findById(staff.role).select('permissions')
        .populate<{ permissions: { key: string }[] }>('permissions', 'key').lean();
      requireImportAccess(sessionOptions(row.options), role ? role.permissions.map(({ key }) => key) : []);

      // Also check at claim time for concurrent intake on a different instance.
      const prior = !row.duplicateSourceId && await AiImportSessionModel.findOne({
        owner, sourceHash: row.sourceHash,
        $or: [{ createdAt: { $lt: row.createdAt } }, { createdAt: row.createdAt, _id: { $lt: row._id } }],
      }).select('_id').sort({ createdAt: -1 }).lean();
      await step('processing', prior ? { duplicateSourceId: prior._id } : {});
      const spreadsheetKind = row.sourceKind === 'xlsx' || row.sourceKind === 'csv' ? row.sourceKind : undefined;
      const spreadsheetJobs = Boolean(spreadsheetKind && row.options.target === 'job');
      const { parts, warnings: sourceWarnings, pdf, failedPdfRanges, url: retrieved, markup, contextAllowed, spreadsheet } = await prepare({
        kind: row.sourceKind, value: spreadsheetKind ? undefined : row.sourceValue ?? undefined, bytes: row.sourceBytes ?? undefined,
        spreadsheet: spreadsheetKind && row.sourceValue ? JSON.parse(row.sourceValue) as ImportWorksheet[] : undefined, spreadsheetJobs,
        normalizedImages: row.sourceImages?.length ? row.sourceImages.map(({ bytes, mimeType }) => ({ bytes, mimeType })) : undefined,
        pdfRange: row.pdf?.range, maxPdfPages: settings.AI_IMPORT_MAX_PDF_PAGES, pdfInlineBytes: settings.AI_IMPORT_PDF_INLINE_BYTES,
        maxPdfBytes: settings.AI_IMPORT_MAX_PDF_BYTES, urlOwner: owner, blockedDomains: settings.AI_IMPORT_URL_BLOCKED_DOMAINS,
      }, settings.AI_MAX_INPUT_CHARS, signal);
      failedRows = spreadsheet?.reduce((count, sheet) => count + sheet.skippedRows.length, 0) ?? 0;
      warnings.push(...sourceWarnings);
      let selection: ReturnType<typeof routeImportModel> | undefined;
      const route = () => selection ??= routeImportModel(settings, row.options.mode, row.sourceKind, parts);
      const modelFor = () => route().model;

      if (pdf) pdfProgress = {
        totalRanges: parts.length + failedPdfRanges.length, processedRanges: failedPdfRanges.length, failedRanges: [...failedPdfRanges],
      };
      url = retrieved ?? url;
      const finalAddress = url?.finalUrl;
      const earlierUrl = finalAddress && !prior && !row.duplicateSourceId && await AiImportSessionModel.findOne({
        owner, sourceKind: 'url', 'url.finalUrl': finalAddress,
        $or: [{ createdAt: { $lt: row.createdAt } }, { createdAt: row.createdAt, _id: { $lt: row._id } }],
      }).select('_id').sort({ createdAt: -1 }).lean();
      const deterministic = markup && finalAddress && row.options.target === 'job'
        ? jobsFromUrlMarkup(markup, finalAddress, row.options.multiple ? maximumItems : 1) : undefined;
      if (deterministic?.items.length && url) {
        items.push(...deterministic.items);
        validationFailures += deterministic.items.reduce((count, item) => count + (item.validationFailedFields?.length ?? 0), 0);
        url = { ...url, method: 'json_ld' };
        if (deterministic.more && row.options.multiple) warnings.push('The page contains more than 50 JobPosting records.');
      }
      await step('extracting', {
        ...(pdf && { pdf, pdfProgress }), ...(url && { url }),
        ...(earlierUrl && { duplicateSourceId: earlierUrl._id }),
      });
      const seen = new Set<string>();
      if (spreadsheet && spreadsheetKind) {
        const itemLimit = row.options.multiple ? AI_IMPORT_SPREADSHEET_JOBS : 1;
        for (const sheet of spreadsheet) {
          signal.throwIfAborted();
          if (!sheet.rows.length) continue;
          const mapping = spreadsheetJobColumns(sheet.headers);
          if (mapping.unknown.length) {
            try {
              const selectedModel = modelFor();
              await step('extracting', { selectedModel, routing: route().routing });
              const { data } = await ai.generateImport(owner, {
                ...spreadsheetColumnExtraction, operation: 'universal_extraction', model: selectedModel, signal, sessionId: id,
                source: { kind: 'text', text: JSON.stringify(mapping.unknown) },
                cache: { eligible: (output) => output.columns.length > 0 },
              });
              addSpreadsheetColumnMapping(mapping, data);
            } catch (error) {
              signal.throwIfAborted();
              partialFailure = failureFor(error);
              warnings.push('AI column mapping did not finish for ' + sheet.name + '. Recognized headings are still used.');
            }
          }
          const skipped: number[] = [];
          for (const { number, cells } of sheet.rows) {
            const item = spreadsheetJobItem(sheet.headers, cells, mapping.columns, spreadsheetLocator(spreadsheetKind, sheet, number));
            if (!item) { skipped.push(number); continue; }
            validationFailures += item.validationFailedFields?.length ?? 0;
            const fingerprint = itemFingerprint(item);
            if (seen.has(fingerprint)) { duplicateRows++; continue; }
            seen.add(fingerprint);
            items.push(item);
            if (items.length === itemLimit) break;
          }
          if (skipped.length) {
            failedRows += skipped.length;
            warnings.push(skipped.length + ' row(s) in ' + sheet.name + ' had no usable job title. Source rows: ' + skipped.slice(0, 8).join(', ')
              + (skipped.length > 8 ? ', …' : '') + '.');
          }
          if (items.length === itemLimit) break;
        }
      }
      const extractionParts = items.length ? [] : parts;
      const parsedAddress = finalAddress ? new URL(finalAddress) : undefined;
      const contextAddress = contextAllowed && parsedAddress && !parsedAddress.search
        && settings.AI_IMPORT_URL_CONTEXT_ORIGINS.includes(parsedAddress.origin) ? parsedAddress.href : undefined;
      for (const [index, part] of extractionParts.entries()) {
        const limit = row.options.multiple ? Math.min(resultLimit, maximumItems - items.length) : 1;
        const imageCount = part.source.kind === 'image_set' ? part.source.images.length : 0;
        const previousRangesCount = items.length;
        if (pdfProgress && part.pdfRange) {
          pdfProgress.currentRange = part.pdfRange;
          await step('extracting', { pdfProgress });
        }
        let stop = false;
        try {
          const extract = async () => {
            const { model, routing } = route();
            await step('extracting', { selectedModel: model, routing });
            const request = {
              ...factualExtraction(row.options.target, limit, imageCount, part.pdfRange, Boolean(part.web), routing.mode === 'smart'),
              operation: 'universal_extraction' as const, model, source: part.source, signal, sessionId: id,
              cache: {
                scope: part.pdfRange && (row.requestHash ?? row.sourceHash) + ':' + part.pdfRange.start + ':' + part.pdfRange.end,
                refresh: Boolean(row.options.retryOf),
                eligible: (output: { items: Parameters<typeof groundItem>[1][] }) => output.items.length > 0 && output.items.every((candidate) => {
                  const item = groundItem(row.options.target, candidate, part);
                  return item && !item.ambiguousFields.length && !item.validationFailedFields?.length;
                }),
              },
            };
            if (routing.mode === 'smart' && contextAddress && part.web && url && part.source.kind === 'url'
              && part.source.text.length < 500 && geminiCapabilities(model)?.urlContextStructured) {
              try {
                const result = await ai.generateImport(owner, { ...request, contextAddress });
                url = { ...url, method: 'gemini_url_context' };
                return result;
              } catch (error) {
                if (!(error instanceof ApiError) || ![ERROR_CODES.AI_PROVIDER_REJECTED, ERROR_CODES.AI_URL_RETRIEVAL_FAILED].some((code) => code === error.code)
                  || error.statusCode === 403) throw error;
                warnings.push('Gemini URL Context could not verify the page. Extraction used the server-retrieved content.');
              }
            }
            return ai.generateImport(owner, request);
          };
          const result = await extract().catch((error) => {
            const fallback = selection?.fallback;
            if (!fallback || !(error instanceof ApiError) || error.code !== ERROR_CODES.AI_MODEL_UNAVAILABLE) throw error;
            selection = { model: fallback, routing: { mode: 'fast', reason: 'The provider could not serve the Smart model. Automatic used Fast.' }, fallback: undefined };
            return extract();
          });
          const unassigned = groundPdfDetails(part, result.data.pdfNotes, result.data.pdfTables);
          pdfNotes = appendPdfNotes(pdfNotes, unassigned.notes);
          pdfTables = appendPdfTables(pdfTables, unassigned.tables);
          const partIssues = acceptedImageIssues(result.data.imageIssues ?? [], imageCount, row.options.target);
          imageIssues.push(...partIssues);
          for (const candidate of result.data.items) {
            const candidateIssues = acceptedImageIssues(candidate.imageIssues ?? [], imageCount, row.options.target);
            imageIssues.push(...candidateIssues);
            const item = groundItem(row.options.target, {
              ...candidate, imageIssues: [...candidateIssues, ...partIssues.filter(({ field, issue }) => field || issue === 'unreadable')],
            }, part);
            if (!item) {
              validationFailures += candidate.facts.length;
              const unassigned = groundPdfDetails(part, candidate.pdfNotes, candidate.pdfTables);
              pdfNotes = appendPdfNotes(pdfNotes, unassigned.notes);
              pdfTables = appendPdfTables(pdfTables, unassigned.tables);
              continue;
            }
            validationFailures += item.validationFailedFields?.length ?? 0;
            const repair = !repairAttempted && selection?.routing.mode === 'smart' && result.data.items.length === 1
              && extractionParts.length === 1 ? fieldRepair(row.options.target, item, part, candidate.ambiguousFields) : undefined;
            if (repair) {
              repairAttempted = true;
              try {
                const retried = await ai.generateImport(owner, { ...repair, operation: 'universal_field_repair',
                  model: modelFor(), source: part.source, signal, sessionId: id });
                const fixed = groundItem(row.options.target, retried.data, part);
                if (fixed) {
                  validationFailures += fixed.validationFailedFields?.length ?? 0;
                  Object.assign(item.fields, fixed.fields);
                  item.evidence.push(...fixed.evidence);
                  item.ambiguousFields = item.ambiguousFields.filter((field) => !Object.hasOwn(fixed.fields, field));
                }
              } catch {
                signal.throwIfAborted();
                warnings.push('A targeted field recheck did not complete. Review the unresolved values.');
              }
            }
            if (part.web && row.options.target === 'job') {
              if (!item.fields.title) continue;
              annotateUrlJob(item);
            }
            if (part.pdfRange && row.options.target === 'job') {
              if (!item.fields.title && !item.fields.referenceNumber) {
                pdfNotes = appendPdfNotes(pdfNotes, [...(item.pdfNotes ?? []),
                  ...item.evidence.flatMap(({ page, field, quote, verbatim }) => page && verbatim ? [{ page, quote, label: field, value: verbatim }] : []),
                ]);
                pdfTables = appendPdfTables(pdfTables, item.pdfTables ?? []);
                continue;
              }
              combinePdfItems(items, item, previousRangesCount);
              continue;
            }
            if (imageCount) {
              combineImageItems(row.options.target, items, item);
              continue;
            }
            const fingerprint = itemFingerprint(item);
            if (seen.has(fingerprint)) continue;
            seen.add(fingerprint);
            items.push(item);
          }
          if (row.options.multiple && result.data.items.length === limit) {
            warnings.push('The extraction reached its result limit for ' + part.locator + '. Additional items may be present.');
          }
        } catch (error) {
          if (signal.aborted) throw error;
          partialFailure = failureFor(error);
          if (pdfProgress && part.pdfRange) pdfProgress.failedRanges.push(part.pdfRange);
          warnings.push('Extraction did not finish for ' + part.locator + '.');
          if ([ERROR_CODES.AI_RATE_LIMITED, ERROR_CODES.AI_DAILY_LIMIT_EXCEEDED, ERROR_CODES.AI_PROVIDER_QUOTA_EXCEEDED,
            ERROR_CODES.AI_PROVIDER_AUTH_FAILED, ERROR_CODES.AI_MODEL_UNAVAILABLE, ERROR_CODES.AI_NOT_CONFIGURED, ERROR_CODES.AI_DISABLED].some((code) => code === partialFailure?.code)) stop = true;
        }
        if (pdfProgress) {
          pdfProgress.processedRanges++;
          delete pdfProgress.currentRange;
          if ((stop || items.length === maximumItems) && index + 1 < parts.length) {
            pdfProgress.failedRanges.push(...parts.slice(index + 1).flatMap(({ pdfRange }) => pdfRange ? [pdfRange] : []));
            warnings.push('Some selected PDF pages were left unprocessed.');
          }
        }
        if (stop || items.length === maximumItems || (!row.options.multiple && items.length)) break;
      }
      if (!items.length) {
        const notice = row.options.target === 'job' && markup && closedNotice(markup.text);
        await finish('failed', { warnings, ...documentResult(), ...(url && { url }), imageIssues: imageIssues.slice(0, 32), failure: partialFailure ?? {
          code: 'NO_SUPPORTED_FACTS', message: notice ? 'The page reports that this opening is closed.' : 'The source did not yield supported facts for the selected target.',
        } });
        return true;
      }
      await step('matching', pdfProgress ? { pdfProgress } : {});
      const matchBatch = spreadsheetJobs ? 4 : 1;
      const catalogCache = spreadsheetJobs ? new Map<string, ReturnType<typeof matchNamed>>() : undefined;
      for (let offset = 0; offset < items.length; offset += matchBatch) {
        signal.throwIfAborted();
        try {
          const matches = await Promise.allSettled(items.slice(offset, offset + matchBatch)
            .map((item) => matchImportItem(row.options.target, item, catalogCache)));
          const failed = matches.find((result) => result.status === 'rejected');
          if (failed) throw failed.reason;
        } catch (error) {
          partialFailure = failureFor(error);
          warnings.push('Some catalog records could not be matched.');
          break;
        }
      }
      if (row.options.target !== 'company' && row.options.companyId) {
        const company = await Company.findById(row.options.companyId).select('name slug').lean();
        if (company) for (const item of items) {
          const selected = { id: String(company._id), name: company.name, slug: company.slug };
          const field = row.options.target === 'job' ? 'companyName' : 'relatedCompanies';
          item.taxonomyMatches = item.taxonomyMatches.filter((match) => match.field !== field
            || (field === 'relatedCompanies' && match.selected?.id !== selected.id));
          item.taxonomyMatches.push({ field, input: company.name, status: 'matched', selected, candidates: [selected] });
        }
      }
      await step('checking_duplicates');
      for (let offset = 0; offset < items.length; offset += matchBatch) {
        signal.throwIfAborted();
        const results = await Promise.allSettled(items.slice(offset, offset + matchBatch).map((item) => checkImportDuplicates(row.options.target, item)));
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) {
          partialFailure = failureFor(failure.reason);
          warnings.push('Some duplicate checks could not finish.');
          break;
        }
      }
      if (pdf && row.options.target === 'job') await matchEarlierPdfPositions(owner, id, items);
      await step('preparing_results');
      if (duplicateRows) warnings.push(duplicateRows + ' repeated spreadsheet rows were combined.');
      for (const item of items) item.missingRequiredFields = imageRequiredFields(row.options.target, item);
      if (row.options.retryOf) {
        const previous = await get(owner, row.options.retryOf);
        const identity = (item: AiImportItem) => [item.fields.title ?? item.fields.name, item.fields.companyName, item.fields.governmentAdvertisementNumber]
          .map((value) => String(value ?? '').trim().toLowerCase()).join('\0');
        let retained = 0;
        const edited = (previous.items ?? []).filter((item) => item.review || item.companyDraft);
        for (const priorItem of edited) {
          if (!(priorItem.fields.title || priorItem.fields.name)) continue;
          const matches = items.filter((item) => identity(item) === identity(priorItem));
          if (matches.length !== 1 || edited.filter((item) => identity(item) === identity(priorItem)).length !== 1) continue;
          matches[0]!.review = priorItem.review && { ...priorItem.review, reviewed: false };
          matches[0]!.companyDraft = priorItem.companyDraft;
          retained++;
        }
        if (retained < edited.length) warnings.push('Some edited records did not match a unique new result. Their edits remain in the earlier import.');
      }
      if (row.options.seo && !partialFailure) {
        for (let offset = 0; offset < items.length; offset += 6) {
          try {
            if (!settings.AI_SEO_GENERATION_ENABLED) throw new ApiError(503, ERROR_CODES.AI_DISABLED, 'AI SEO suggestions are disabled on this server.');
            const batch = items.slice(offset, offset + 6);
            const selectedModel = modelFor();
            await step('preparing_results', { selectedModel, routing: route().routing });
            const result = await ai.generateImport(owner, {
              ...seoExtraction, operation: 'universal_seo', model: modelFor(), signal, sessionId: id,
              source: { kind: 'text', text: JSON.stringify(batch.map((item, index) => ({ index, facts: item.fields }))) },
              cache: { eligible: (output) => output.items.length === batch.length
                && new Set(output.items.map(({ index }) => index)).size === batch.length && output.items.every(({ index }) => index < batch.length),
              refresh: Boolean(row.options.retryOf) },
            });
            for (const { index, ...suggestions } of result.data.items) {
              const item = batch[index];
              if (item && !item.seoSuggestions) item.seoSuggestions = suggestions;
            }
            if (batch.some(({ seoSuggestions }) => !seoSuggestions)) warnings.push('Some SEO suggestions were omitted.');
          } catch (error) {
            partialFailure = failureFor(error);
            warnings.push('Some SEO suggestions could not finish.');
            break;
          }
        }
      }
      signal.throwIfAborted();
      await finish(partialFailure || sourceWarnings.length || failedRows || pdfProgress?.failedRanges.length ? 'partially_failed' : 'review_required',
        { items, warnings, ...(!selection && { routing: { mode: 'local', reason: 'Structured source data was read without a model request.' } }), privateDrafts: items.flatMap((item, index) => item.companyDraft ? [index] : []),
          ...documentResult(), ...(url && { url }), ...(imageIssues.length > 0 && { imageIssues: imageIssues.slice(0, 32) }), ...(partialFailure && { failure: partialFailure }) });
    } catch (error) {
      if (!cancellation.signal.aborted) {
        await finish(items.length ? 'partially_failed' : 'failed', {
          items, warnings, ...documentResult(), ...(imageIssues.length > 0 && { imageIssues: imageIssues.slice(0, 32) }),
          ...(url && { url: url.status === 'pending' ? { ...url, status: 'failed' } : url }),
          failure: deadline.aborted ? failureFor(new ApiError(504, ERROR_CODES.AI_TIMEOUT, 'The import exceeded its processing deadline.')) : failureFor(error),
        });
      }
    } finally {
      clearInterval(poll);
    }
    return true;
  }

  return { options, receive, list, get, change, saveCompanyDraft, saveReview, expireInterrupted, processNext };
}

export const universalImports = createUniversalImportService(env);
let active: Promise<void> | undefined;

export function drainUniversalImports() {
  active ??= (async () => {
    await universalImports.expireInterrupted();
    for (let count = 0; count < 5 && await universalImports.processNext(); count++) {
      // Bound each pass so pending work can move between instances.
    }
  })().finally(() => { active = undefined; });
  return active;
}

export function wakeUniversalImports() {
  if (env.isTest) return;
  void drainUniversalImports().catch(() => logger.warn('Universal import queue pass failed'));
}
