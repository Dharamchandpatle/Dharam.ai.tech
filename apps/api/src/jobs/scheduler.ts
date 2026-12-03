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

const timers: NodeJS.Timeout[] = [];

export const isSchedulerRunning = () => timers.length > 0;

async function runExpireJobs() {
  const expired = await jobService.expireOverdue();
  if (expired) logger.info({ expired }, 'Expired overdue job listings');
}

async function runImports() {
  for (const source of await dueSources(new Date(), 5)) {
    const result = await runSource(String(source._id), { trigger: 'schedule' });
    if (result.kind === 'ran') logger.info({ source: String(source._id), status: result.status, counts: result.counts }, 'Import run finished');
  }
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
}

async function runAlerts() {
  const alerts = await alertService.dispatchDue();
  const reminders = await savedJobService.sendDeadlineReminders();
  if (alerts.processed || reminders) logger.info({ ...alerts, reminders }, 'Alerts and reminders dispatched');
}

/** Each task runs at most once at a time in this process and records its latest completed result. */
function every(name: string, minutes: number, task: () => Promise<unknown>) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    const started = performance.now();
    let status: 'succeeded' | 'failed' = 'succeeded';
    try {
      await task();
    } catch (err) {
      status = 'failed';
      logger.error({ err, task: name }, 'Scheduled task failed');
    }
    try {
      const completedAt = new Date();
      await SchedulerRun.updateOne({ task: name }, { $set: {
        status, completedAt, durationMs: Math.round(performance.now() - started),
        ...(status === 'succeeded' ? { lastSucceededAt: completedAt } : { lastFailedAt: completedAt }),
      } }, { upsert: true });
    } catch {
      logger.warn({ task: name }, 'Could not record scheduled task result');
    } finally {
      running = false;
    }
  }
  const interval = minutes * 60_000;
  const claim = () => { void runWhenDue(name, interval, tick).catch((err) => logger.error({ task: name, err }, 'Scheduled task lock failed')); };
  claim();
  const timer = setInterval(claim, interval);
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
  every('Publishing and maintenance', 10, runAutomation);
  every('Weekly jobs digest', 10, () => newsletterService.queueWeekly());
}

export function stopScheduler(): void {
  timers.splice(0).forEach(clearInterval);
}
