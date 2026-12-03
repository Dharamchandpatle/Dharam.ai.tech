import type { ImportField } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { logger } from '../../config/logger';
import { ImportRun, Job, JobSource, StagedJob, type IImportRun } from '../../models';
import { ApiError } from '../../utils/api-error';
import { fetchFeedText, mapRow, parseFeed, type FeedRows } from './connectors';
import { findDuplicates, type DuplicateMatch } from './duplicates';
import { buildCandidate, type Candidate, type Defaults, type Issue } from './validate';
import type { Resolver } from '../../utils/outbound-url';

/**
 * The import engine. One function, runSource, handles every trigger: a scheduled run, an admin's manual run, a dry-run
 * test, and an uploaded file. It applies the source's rules in order:
 *   window → rate limit → lease → fetch → parse → map → validate → duplicate check → stage → health.
 * A failed run is retried with growing delays. After five failures in a row the source stops and waits for an admin.
 */

export const BACKOFF_MINUTES = [5, 15, 60, 240];
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;
const LEASE_MINUTES = 10;
const MAX_ERRORS_KEPT = 50;
const PREVIEW_ROWS = 20;

export interface RunDeps {
  fetchImpl?: typeof fetch;
  /** DNS lookup used for the feed host check. Tests inject one; production uses the system resolver. */
  resolve?: Resolver;
  now?: () => Date;
}

export interface RunError {
  row: number;
  message: string;
}

export type RunOutcome =
  | { kind: 'ran'; runId: string; status: IImportRun['status']; counts: IImportRun['counts']; errors: RunError[] }
  | { kind: 'deferred'; reason: string; nextRunAt: Date | null }
  | { kind: 'skipped'; reason: string };

/** The hour of day in India time (0-23) for a moment in UTC. */
export function istHour(date: Date): number {
  const minutes = (date.getUTCHours() * 60 + date.getUTCMinutes() + 330) % 1440;
  return Math.floor(minutes / 60);
}

/** True when an hour falls inside a window. A window whose start is after its end wraps past midnight. */
export function inWindow(hour: number, start: number, end: number): boolean {
  if (start <= end) return hour >= start && hour <= end;
  return hour >= start || hour <= end;
}

/** The next moment (on the hour, India time) at which a run window opens. */
export function nextWindowOpen(from: Date, startHour: number): Date {
  const t = new Date(from.getTime());
  t.setUTCSeconds(0, 0);
  for (let i = 0; i < 24 * 60 + 60; i++) {
    t.setUTCMinutes(t.getUTCMinutes() + 1);
    const istMinutes = (t.getUTCHours() * 60 + t.getUTCMinutes() + 330) % 1440;
    if (istMinutes === startHour * 60) return new Date(t.getTime());
  }
  return new Date(from.getTime() + DAY_MS);
}

const DAY_MS = 86_400_000;

/** Minimum gap between two requests to the same source. */
export function requestGapMs(rateLimitPerMinute: number): number {
  return Math.ceil(60_000 / Math.max(1, rateLimitPerMinute));
}

export interface RowResult {
  row: number;
  raw?: Partial<Record<ImportField, string>>;
  defaults?: Defaults;
  candidate: Candidate | null;
  issues: Issue[];
  duplicates: DuplicateMatch[];
  status: 'needs_review' | 'duplicate_review' | 'invalid';
}

/**
 * Validates and checks every row of a feed without writing anything. The caller decides what to store. Each row is
 * independent, so one bad row never stops the others.
 */
export async function evaluateRows(
  feed: FeedRows,
  fieldMap: Record<string, string>,
  defaults: Defaults,
  sourceObjectId: Types.ObjectId | null,
  now: Date,
  limit = Infinity,
): Promise<RowResult[]> {
  const results: RowResult[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < feed.rows.length && results.length < limit; i++) {
    const raw = mapRow(feed.rows[i]!, fieldMap) as Partial<Record<ImportField, string>>;
    const { candidate, issues } = buildCandidate(raw, defaults, now);
    if (candidate.sourceIdentifier && seen.has(candidate.sourceIdentifier)) {
      issues.push({ field: 'sourceIdentifier', message: 'This identifier appears more than once in the file. Only the first row is kept.', severity: 'error' });
    }
    if (candidate.sourceIdentifier) seen.add(candidate.sourceIdentifier);
    const hasError = issues.some((x) => x.severity === 'error');
    const duplicates = !hasError && candidate.sourceIdentifier ? await findDuplicates(candidate, sourceObjectId) : [];
    const status: RowResult['status'] = hasError ? 'invalid' : duplicates.length ? 'duplicate_review' : 'needs_review';
    results.push({ row: i + 2, raw, defaults, candidate, issues, duplicates, status });
  }
  return results;
}

function countsFrom(results: RowResult[], malformed: number) {
  return {
    fetched: results.length + malformed,
    staged: results.filter((r) => r.status !== 'invalid').length,
    invalid: results.filter((r) => r.status === 'invalid').length + malformed,
    duplicates: results.filter((r) => r.status === 'duplicate_review').length,
    unchanged: 0,
  };
}

function errorsFrom(results: RowResult[], malformed: FeedRows['malformed']): RunError[] {
  const out: RunError[] = [];
  for (const m of malformed) out.push({ row: m.line, message: m.message });
  for (const r of results) {
    for (const i of r.issues) {
      if (i.severity === 'error') out.push({ row: r.row, message: `${i.field}: ${i.message}` });
    }
  }
  return out.slice(0, MAX_ERRORS_KEPT);
}

/** Writes staged records. A record already published or decided is only seen again, never overwritten. */
async function stage(results: RowResult[], opts: { sourceKey: string; source: Types.ObjectId | null; sourceName: string; runId: Types.ObjectId; sourceUrl: string | null; now: Date }) {
  let unchanged = 0;
  for (const r of results) {
    if (!r.candidate?.sourceIdentifier) continue;
    if (r.issues.some((x) => x.severity === 'error' && x.field === 'sourceIdentifier' && /more than once/.test(x.message))) continue;
    const existing = await StagedJob.findOne({ sourceKey: opts.sourceKey, sourceIdentifier: r.candidate.sourceIdentifier }).select('status job').lean<{ status: string; job?: Types.ObjectId }>();
    if (existing && ['published', 'approved', 'rejected'].includes(existing.status)) {
      await StagedJob.updateOne({ sourceKey: opts.sourceKey, sourceIdentifier: r.candidate.sourceIdentifier }, { $set: { lastSeenAt: opts.now } });
      if (existing.job) await Job.updateOne({ _id: existing.job }, { $max: { 'attribution.lastSeenInSourceAt': opts.now } }, { timestamps: false });
      unchanged++;
      continue;
    }
    const fields = { ...r.candidate };
    try { await StagedJob.updateOne(
      { sourceKey: opts.sourceKey, sourceIdentifier: r.candidate.sourceIdentifier, status: { $nin: ['published','approved','rejected'] } },
      {
        $set: {
          source: opts.source,
          sourceName: opts.sourceName,
          run: opts.runId,
          fields, retryFields: r.status === 'invalid' ? r.raw : null, retryDefaults: r.status === 'invalid' ? r.defaults : null,
          issues: r.issues,
          duplicateOf: r.duplicates.map((d) => ({ job: d.job, reason: d.reason })),
          status: r.status,
          sourceUrl: opts.sourceUrl ?? r.candidate.applyUrl ?? null,
          lastSeenAt: opts.now,
        },
        $setOnInsert: { sourceKey: opts.sourceKey, sourceIdentifier: r.candidate.sourceIdentifier, createdAt: opts.now },
      },
      { upsert: true },
    ); } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      unchanged++;
    }
  }
  return unchanged;
}

/** Updates a source's health from one run. Health is recomputed from recent runs, not from one lucky or unlucky run. */
function healthAfter(source: { health?: { consecutiveFailures?: number; recentRuns?: boolean[] } }, ok: boolean, now: Date) {
  const recent = [...(source.health?.recentRuns ?? []), ok].slice(-10);
  const reliability = Math.round((recent.filter(Boolean).length / recent.length) * 100);
  const failures = ok ? 0 : (source.health?.consecutiveFailures ?? 0) + 1;
  const state = failures >= 3 ? 'failing' : !ok || reliability < 60 ? 'degraded' : 'healthy';
  return {
    'health.state': state,
    'health.lastRunAt': now,
    'health.consecutiveFailures': failures,
    'health.recentRuns': recent,
    'health.reliability': reliability,
    ...(ok ? { 'health.lastSuccessAt': now, 'health.lastError': null } : {}),
  };
}

/** Fetches a configured source's feed (or accepts already-read rows). Connector errors become a thrown error. */
async function readFeed(source: { connectorType: string; url: string }, deps: RunDeps): Promise<FeedRows> {
  if (source.connectorType === 'csv_url' || source.connectorType === 'json_url') {
    const body = await fetchFeedText(source.url, { fetchImpl: deps.fetchImpl, resolve: deps.resolve });
    return parseFeed(source.connectorType === 'csv_url' ? 'csv' : 'json', body);
  }
  throw new Error(`The connector "${source.connectorType}" does not read a remote feed.`);
}

/**
 * Runs one configured source. Scheduled runs respect the source's window and are deferred outside it. Every run, manual or
 * scheduled, respects the source's rate limit and cannot overlap another run on the same source (the lease).
 */
export async function runSource(sourceId: string, opts: { trigger: 'schedule' | 'manual'; triggeredBy?: string | null }, deps: RunDeps = {}): Promise<RunOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const source = await JobSource.findById(sourceId);
  if (!source) throw ApiError.notFound('Source');
  if (opts.trigger === 'schedule' && !source.enabled) return { kind: 'skipped', reason: 'The source is disabled.' };
  if (opts.trigger === 'manual' && !source.enabled) throw ApiError.conflict('Enable the source before running it. Use "Test" to check it without enabling.');

  if (opts.trigger === 'schedule' && !inWindow(istHour(now), source.window.startHour, source.window.endHour)) {
    const next = nextWindowOpen(now, source.window.startHour);
    await JobSource.updateOne({ _id: source._id }, { $set: { nextRunAt: next } });
    return { kind: 'deferred', reason: 'Outside the configured run window.', nextRunAt: next };
  }

  const gap = requestGapMs(source.rateLimitPerMinute);
  if (source.lastRequestAt && now.getTime() - new Date(source.lastRequestAt).getTime() < gap) {
    const next = new Date(new Date(source.lastRequestAt).getTime() + gap);
    await JobSource.updateOne({ _id: source._id }, { $set: { nextRunAt: next } });
    return { kind: 'deferred', reason: 'Waiting for the rate limit to reset.', nextRunAt: next };
  }

  // Lease: only one worker may run a source at a time. A crashed worker's lease expires on its own.
  const leaseUntil = new Date(now.getTime() + LEASE_MINUTES * 60_000);
  const claimed = await JobSource.findOneAndUpdate(
    { _id: source._id, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
    { $set: { leaseUntil, lastRequestAt: now } },
    { new: true },
  );
  if (!claimed) return { kind: 'skipped', reason: 'Another run of this source is already in progress.' };

  const attempt = (source.health?.consecutiveFailures ?? 0) + 1;
  const run = await ImportRun.create({
    source: source._id,
    sourceName: source.name,
    trigger: opts.trigger,
    triggeredBy: opts.triggeredBy ?? null,
    status: 'running',
    attempt,
    startedAt: now,
  });

  try {
    const feed = await readFeed(source, deps);
    const results = await evaluateRows(feed, (source.fieldMap ?? {}) as Record<string, string>, (source.defaults ?? {}) as Defaults, source._id, now);
    const unchanged = await stage(results, {
      sourceKey: String(source._id),
      source: source._id,
      sourceName: source.name,
      runId: run._id,
      sourceUrl: source.url,
      now,
    });
    const counts = { ...countsFrom(results, feed.malformed.length), unchanged };
    const errors = errorsFrom(results, feed.malformed);
    const status: IImportRun['status'] = feed.rows.length === 0 ? 'partial' : counts.invalid > 0 ? 'partial' : 'succeeded';
    const finishedAt = (deps.now ?? (() => new Date()))();
    await ImportRun.updateOne({ _id: run._id }, { $set: { status, counts, errors: errors as never, finishedAt, error: feed.rows.length === 0 ? 'The feed contained no rows.' : null } });
    await JobSource.updateOne(
      { _id: source._id },
      {
        $set: {
          ...healthAfter(source.toObject() as never, status === 'succeeded', finishedAt),
          nextRunAt: new Date(finishedAt.getTime() + source.frequencyMinutes * 60_000),
          leaseUntil: null,
        },
      },
    );
    return { kind: 'ran', runId: String(run._id), status, counts, errors };
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const finishedAt = (deps.now ?? (() => new Date()))();
    const failures = (source.health?.consecutiveFailures ?? 0) + 1;
    const retryIn = BACKOFF_MINUTES[failures - 1];
    const nextRunAt = retryIn !== undefined ? new Date(finishedAt.getTime() + retryIn * 60_000) : null;
    await ImportRun.updateOne({ _id: run._id }, { $set: { status: 'failed', error: message, finishedAt, nextAttemptAt: nextRunAt } });
    await JobSource.updateOne(
      { _id: source._id },
      {
        $set: {
          ...healthAfter(source.toObject() as never, false, finishedAt),
          'health.lastError': message,
          nextRunAt,
          leaseUntil: null,
        },
      },
    );
    logger.warn({ source: source.name, attempt, nextRunAt, message }, 'Import run failed');
    return { kind: 'ran', runId: String(run._id), status: 'failed', counts: { fetched: 0, staged: 0, invalid: 0, duplicates: 0, unchanged: 0 }, errors: [{ row: 0, message }] };
  }
}

/** Dry run: reads the feed and shows what would be staged for the first rows. Writes nothing to staging. */
export async function previewSource(sourceId: string, deps: RunDeps = {}) {
  const source = await JobSource.findById(sourceId);
  if (!source) throw ApiError.notFound('Source');
  const feed = await readFeed(source, deps);
  const results = await evaluateRows(feed, (source.fieldMap ?? {}) as Record<string, string>, (source.defaults ?? {}) as Defaults, source._id, new Date(), PREVIEW_ROWS);
  return summarisePreview(results, feed);
}

export function summarisePreview(results: RowResult[], feed: FeedRows) {
  return {
    headers: feed.headers,
    totalRows: feed.rows.length,
    malformedRows: feed.malformed.length,
    counts: countsFrom(results, feed.malformed.length),
    rows: results.map((r) => ({
      row: r.row,
      status: r.status,
      title: r.candidate?.title ?? null,
      companyName: r.candidate?.companyName ?? null,
      city: r.candidate?.city ?? null,
      deadline: r.candidate?.deadline ?? null,
      issues: r.issues,
      duplicates: r.duplicates.map((d) => ({ job: String(d.job), reason: d.reason })),
    })),
  };
}

/** Stages an uploaded CSV that was already parsed and checked by the caller. Runs under an upload key, not a source. */
export async function stageUpload(
  feed: FeedRows,
  fieldMap: Record<string, string>,
  defaults: Defaults,
  opts: { sourceName: string; triggeredBy: string | null },
  deps: RunDeps = {},
) {
  const now = (deps.now ?? (() => new Date()))();
  const run = await ImportRun.create({ sourceName: opts.sourceName, trigger: 'upload', triggeredBy: opts.triggeredBy, status: 'running', startedAt: now });
  const results = await evaluateRows(feed, fieldMap, defaults, null, now);
  const unchanged = await stage(results, { sourceKey: `upload:${run._id}`, source: null, sourceName: opts.sourceName, runId: run._id, sourceUrl: null, now });
  const counts = { ...countsFrom(results, feed.malformed.length), unchanged };
  const errors = errorsFrom(results, feed.malformed);
  const status: IImportRun['status'] = counts.invalid > 0 || feed.rows.length === 0 ? 'partial' : 'succeeded';
  await ImportRun.updateOne({ _id: run._id }, { $set: { status, counts, errors: errors as never, finishedAt: new Date() } });
  return { runId: String(run._id), status, counts, errors };
}

/** Sources whose next run is due, most overdue first. */
export async function dueSources(now: Date, limit = 5) {
  return JobSource.find({ enabled: true, nextRunAt: { $lte: now, $ne: null } }).sort({ nextRunAt: 1 }).limit(limit).select('_id').lean<{ _id: Types.ObjectId }[]>();
}

