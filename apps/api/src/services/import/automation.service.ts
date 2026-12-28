import { publicFetch } from '../../utils/public-fetch';
import type { Types } from 'mongoose';
import { logger } from '../../config/logger';
import { Job } from '../../models';
import { closingSoonJobFilter, deadlinePassedClauses } from '../../repositories/job.repository';
import { assertSafeOutboundUrl, type Resolver } from '../../utils/outbound-url';
import { applicationUrlKey } from './normalize';
import { jobService } from '../job.service';

/**
 * Background maintenance for the job catalogue. Each function is safe to run repeatedly: it only changes jobs that meet
 * its condition, so a second run in the same minute does nothing.
 *
 * Expiry follows the rule that a deadline must be known to expire a listing. A job with no deadline stays open until someone
 * closes it. The archive step only applies to listings that expired because their deadline passed.
 */

const DAY_MS = 86_400_000;
export const ARCHIVE_AFTER_DAYS = 30;
export const LINK_RECHECK_DAYS = 7;
export const LINK_FAILURES_BEFORE_BROKEN = 2;

/** Drafts whose publish time has arrived go live, unless their deadline has already passed. */
export async function publishScheduled(now = new Date()): Promise<number> {
  const res = await Job.updateMany(
    {
      status: { $in: ['draft', 'approved'] },
      publishAt: { $ne: null, $lte: now },
      $nor: deadlinePassedClauses(now),
    },
    { $set: { status: 'published', postedAt: now, publishAt: null } },
  ).exec();
  return res.modifiedCount;
}

/** Expired listings with a known deadline move to archived after the grace period. Listings with no deadline never move. */
export async function archiveExpired(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ARCHIVE_AFTER_DAYS * DAY_MS);
  const res = await Job.updateMany(
    { status: 'expired', lastDateToApply: { $ne: null, $lt: cutoff }, archivedAt: null },
    { $set: { status: 'archived', archivedAt: now } },
  ).exec();
  return res.modifiedCount;
}

/** Live listings whose deadline falls within the next seven days. Used for the closing-soon view and the monitoring dashboard. */
export async function closingSoonCount(now = new Date()): Promise<number> {
  return Job.countDocuments(closingSoonJobFilter(now));
}

export interface LinkCheckResult {
  ok: boolean;
  /** HTTP status when one was received. Null for network failures and timeouts. */
  status: number | null;
  /** True when the answer does not tell us anything (for example the server refuses HEAD requests). Not counted as broken. */
  inconclusive?: boolean;
}

export interface LinkDeps {
  /** Checks one application link. Injected so tests never touch the network. */
  checkLink?: (url: string) => Promise<LinkCheckResult>;
  /** Pause between requests to one host. */
  sleep?: (ms: number) => Promise<void>;
  minGapMsPerHost?: number;
}

/** A HEAD request with a timeout. It identifies the importer, does not send cookies, and does not follow to other hosts. */
export async function defaultCheckLink(url: string, fetchImpl: typeof fetch = publicFetch, resolve?: Resolver): Promise<LinkCheckResult> {
  // Redirects are followed by hand so that every hop is checked. An employer-supplied link must not be able to send the
  // server to a private or internal address.
  let current = url;
  try {
    for (let hop = 0; hop <= 3; hop++) {
      await assertSafeOutboundUrl(current, resolve);
      const res = await fetchImpl(current, {
        method: 'HEAD',
        redirect: 'manual',
        headers: { 'User-Agent': 'JobSetuImporter/1.0 (link check; https://jobsetu.example/importer)' },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return { ok: false, status: res.status, inconclusive: true };
        current = new URL(location, current).toString();
        continue;
      }
      // Access controls, rate limits and server failures do not prove that an employer's application page is gone.
      if ([401, 403, 405, 408, 429, 500, 501, 502, 503, 504].includes(res.status)) return { ok: false, status: res.status, inconclusive: true };
      return { ok: res.status < 400, status: res.status };
    }
    return { ok: false, status: null, inconclusive: true };
  } catch {
    // DNS, TLS, timeout and network failures cannot distinguish a dead page from an automated-request block.
    return { ok: false, status: null, inconclusive: true };
  }
}

/**
 * Checks the official application links of live jobs that have not been checked recently. Failures are counted, and a
 * link is marked broken only after repeated failures, so one slow response does not raise an alarm.
 */
export async function checkApplicationLinks(now = new Date(), limit = 25, deps: LinkDeps = {}) {
  const due = await Job.find({
    status: 'published',
    applyUrl: { $ne: null },
    $or: [{ 'attribution.applicationUrlCheckedAt': null }, { 'attribution.applicationUrlCheckedAt': { $lt: new Date(now.getTime() - LINK_RECHECK_DAYS * DAY_MS) } }],
  })
    .sort({ 'attribution.applicationUrlCheckedAt': 1, _id: 1 })
    .limit(limit)
    .select('applyUrl attribution.applicationUrlFailures attribution.applicationUrlStatus')
    .lean<{ _id: Types.ObjectId; applyUrl: string; attribution: { applicationUrlFailures: number; applicationUrlStatus: string } }[]>();

  const check = deps.checkLink ?? ((u: string) => defaultCheckLink(u));
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const gap = deps.minGapMsPerHost ?? 1000;
  const lastByHost = new Map<string, number>();
  const report = { checked: 0, ok: 0, broken: 0, failing: 0, inconclusive: 0 };

  for (const job of due) {
    const host = applicationUrlKey(job.applyUrl)?.split('/')[0] ?? job.applyUrl;
    const wait = (lastByHost.get(host) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastByHost.set(host, Date.now());

    let result: LinkCheckResult;
    try {
      result = await check(job.applyUrl);
    } catch (err) {
      logger.warn({ err, job: String(job._id) }, 'Link check raised an error');
      result = { ok: false, status: null };
    }
    report.checked++;

    if (result.inconclusive) {
      report.inconclusive++;
      await Job.updateOne({ _id: job._id }, { $set: { 'attribution.applicationUrlCheckedAt': now } });
      continue;
    }
    if (result.ok) {
      report.ok++;
      await Job.updateOne({ _id: job._id }, { $set: { 'attribution.applicationUrlCheckedAt': now, 'attribution.applicationUrlFailures': 0, 'attribution.applicationUrlStatus': 'ok' } });
      continue;
    }
    const failures = (job.attribution?.applicationUrlFailures ?? 0) + 1;
    const broken = failures >= LINK_FAILURES_BEFORE_BROKEN;
    if (broken) report.broken++;
    else report.failing++;
    await Job.updateOne(
      { _id: job._id },
      { $set: { 'attribution.applicationUrlCheckedAt': now, 'attribution.applicationUrlFailures': failures, 'attribution.applicationUrlStatus': broken ? 'broken' : job.attribution?.applicationUrlStatus ?? 'unchecked' } },
    );
  }
  return report;
}

/** One pass of every automatic status change. Returns the counts for the monitoring log. */
export async function runAutomationPass(now = new Date(), deps: LinkDeps = {}) {
  // Order matters: expire first, so a listing past its deadline is never published by the scheduled step in the same pass.
  const expired = await jobService.expireOverdue();
  const published = await publishScheduled(now);
  const archived = await archiveExpired(now);
  const links = await checkApplicationLinks(now, 25, deps);
  return { expired, published, archived, links };
}
