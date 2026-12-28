import { runWhenDue } from './task-lease';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { SchedulerRun } from '../models';
import { alertService } from '../services/alert.service';
import { jobService } from '../services/job.service';
import { savedJobService } from '../services/saved-job.service';
import { dueSources, runSource } from '../services/import/pipeline.service';
import { runAutomationPass } from '../services/import/automation.service';
import { processQueue } from '../services/notifications/delivery.service';
import { campaignService } from '../services/notifications/campaigns.service';
import { newsletterService } from '../services/notifications/newsletter.service';
import { drainUniversalImports } from '../services/ai/universal-import.service';
import { sweepGeminiPdfFiles } from '../services/ai/gemini-pdf-files';
import { cmsService } from '../services/cms.service';

const timers: NodeJS.Timeout[] = [];
const active = new Set<Promise<unknown>>();

export const isSchedulerRunning = () => timers.length > 0;

async function runExpireJobs() {
  const expired = await jobService.expireOverdue();
  if (expired) logger.info({ expired }, 'Expired overdue job listings');
}

async function runImports() {
  let processed = 0;
  let failed = 0;
  for (const source of await dueSources(new Date(), 5)) {
    const result = await runSource(String(source._id), { trigger: 'schedule' });
    if (result.kind === 'ran') { processed++; if (result.status === 'failed') failed++; logger.info({ source: String(source._id), status: result.status, counts: result.counts }, 'Import run finished'); }
  }
  return { processed, failed };
}

async function runDelivery() {
  const counts = await processQueue(new Date(), 200);
  if (counts.sent || counts.failed || counts.retrying) logger.info(counts, 'Notification queue processed');
}

async function runCampaigns() {
  const now = new Date();
  await campaignService.runDue(now);
  await campaignService.applicationFollowUps(now);
}

async function runAutomation() {
  const report = await runAutomationPass(new Date());
  if (report.published || report.archived || report.expired) logger.info(report, 'Automation pass applied');
  return { expired: report.expired, published: report.published, archived: report.archived, linksChecked: report.links.checked, linksBroken: report.links.broken, linksInconclusive: report.links.inconclusive };
}

async function runCmsPublication() {
  const result = await cmsService.publishDue(new Date(), 50);
  if (result.published) logger.info(result, 'Scheduled CMS documents published');
}

async function runAlerts() {
  const alerts = await alertService.dispatchDue();
  const reminders = await savedJobService.sendDeadlineReminders();
  if (alerts.processed || reminders) logger.info({ ...alerts, reminders }, 'Alerts and reminders dispatched');
}

/** Each task runs at most once at a time in this process and records its latest completed result. */
function every(name: string, minutes: number, task: () => Promise<unknown>) {
  let pending: Promise<unknown> | undefined;
  async function tick() {
    const started = performance.now();
    const startedAt = new Date();
    let status: 'succeeded' | 'failed' = 'succeeded';
    let summary: Record<string, number> | null = null;
    try {
      const result = await task();
      if (result && typeof result === 'object' && !Array.isArray(result)) {
        summary = Object.fromEntries(Object.entries(result as Record<string, unknown>).filter(([, value]) => typeof value === 'number' && Number.isFinite(value)).slice(0, 20)) as Record<string, number>;
      } else if (typeof result === 'number' && Number.isFinite(result)) summary = { processed: result };
    } catch (err) {
      status = 'failed';
      logger.error({ err, task: name }, 'Scheduled task failed');
    }
    try {
      const completedAt = new Date();
      await SchedulerRun.updateOne({ task: name }, { $set: {
        status, startedAt, completedAt, nextScheduledAt: new Date(completedAt.getTime() + minutes * 60_000), durationMs: Math.round(performance.now() - started),
        summary: status === 'succeeded' ? summary : null,
        lastError: status === 'failed' ? 'This background task failed. Check service health and restart the configured worker after the underlying issue is resolved.' : null,
        ...(status === 'succeeded' ? { lastSucceededAt: completedAt } : { lastFailedAt: completedAt }),
      } }, { upsert: true });
    } catch {
      logger.warn({ task: name }, 'Could not record scheduled task result');
    }
  }
  const interval = minutes * 60_000;
  const claim = () => {
    if (pending) return;
    const run = runWhenDue(name, interval, tick)
      .catch((err) => logger.error({ task: name, err }, 'Scheduled task lock failed'))
      .finally(() => {
        pending = undefined;
        active.delete(run);
      });
    active.add(run);
    pending = run;
  };
  claim();
  const timer = setInterval(claim, Math.min(interval, 60_000));
  timer.unref();
  timers.push(timer);
}

export function startScheduler(): void {
  if (timers.length) return;
  if (env.ALERT_DISPATCH_INTERVAL_MINUTES > 0) every('Job alerts and reminders', env.ALERT_DISPATCH_INTERVAL_MINUTES, runAlerts);
  if (env.JOB_EXPIRY_INTERVAL_MINUTES > 0) every('Job expiry', env.JOB_EXPIRY_INTERVAL_MINUTES, runExpireJobs);
  every('Notification delivery', 2, runDelivery);
  every('Announcements and follow-ups', 5, runCampaigns);
  every('Job imports', 5, runImports);
  if (env.AI_UNIVERSAL_IMPORT_ENABLED) every('Universal AI imports', 1, drainUniversalImports);
  const geminiKey = env.GEMINI_API_KEY;
  if (geminiKey) every('Gemini PDF cleanup', 1, () => sweepGeminiPdfFiles(geminiKey));
  every('Publishing and maintenance', 10, runAutomation);
  every('Scheduled CMS publication', 1, runCmsPublication);
  every('Weekly jobs digest', 10, () => newsletterService.queueWeekly());
}

export async function stopScheduler(): Promise<void> {
  timers.splice(0).forEach(clearInterval);
  await Promise.all(active);
}
