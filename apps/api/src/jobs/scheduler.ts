import { env } from '../config/env';
import { logger } from '../config/logger';
import { alertService } from '../services/alert.service';
import { jobService } from '../services/job.service';
import { savedJobService } from '../services/saved-job.service';
import { dueSources, runSource } from '../services/import/pipeline.service';
import { runAutomationPass } from '../services/import/automation.service';
import { processQueue } from '../services/notifications/delivery.service';
import { campaignService } from '../services/notifications/campaigns.service';

/**
 * In-process scheduler for periodic maintenance.
 *
 * Fine for a single API instance. When the API scales horizontally (or alert emails arrive),
 * move these to BullMQ repeatable jobs on Redis so each run executes exactly once.
 */
const timers: NodeJS.Timeout[] = [];

async function runExpireJobs() {
  try {
    const expired = await jobService.expireOverdue();
    if (expired) logger.info({ expired }, 'Expired overdue job listings');
  } catch (err) {
    logger.error({ err }, 'expire-jobs task failed');
  }
}

/** Runs every configured source whose next run is due. Each run respects its own window, rate limit and lease. */
async function runImportTick() {
  try {
    for (const source of await dueSources(new Date(), 5)) {
      const outcome = await runSource(String(source._id), { trigger: 'schedule' });
      if (outcome.kind === 'ran') logger.info({ source: String(source._id), status: outcome.status, counts: outcome.counts }, 'Import run finished');
    }
  } catch (err) {
    logger.error({ err }, 'import tick failed');
  }
}

/** Sends queued notification emails in the background, with retries. Never called from a request. */
async function runDeliveryTick() {
  try {
    const r = await processQueue(new Date(), 200);
    if (r.sent || r.failed || r.retrying) logger.info(r, 'Notification queue processed');
  } catch (err) {
    logger.error({ err }, 'delivery tick failed');
  }
}

/** Expands due announcements and sends application follow-up reminders. */
async function runCampaignTick() {
  try {
    await campaignService.runDue(new Date());
    await campaignService.applicationFollowUps(new Date());
  } catch (err) {
    logger.error({ err }, 'campaign tick failed');
  }
}

/** Scheduled publishing, expired-job archival and link checks. Each step is repeatable, so overlapping ticks are harmless. */
async function runAutomationTick() {
  try {
    const report = await runAutomationPass(new Date());
    if (report.published || report.archived || report.expired) logger.info(report, 'Automation pass applied');
  } catch (err) {
    logger.error({ err }, 'automation tick failed');
  }
}

async function runAlertsAndReminders() {
  try {
    const alerts = await alertService.dispatchDue();
    const reminders = await savedJobService.sendDeadlineReminders();
    if (alerts.processed || reminders) logger.info({ ...alerts, reminders }, 'Alerts and reminders dispatched');
  } catch (err) {
    logger.error({ err }, 'alerts/reminders task failed');
  }
}

function every(minutes: number, task: () => Promise<void>) {
  void task();
  const timer = setInterval(task, minutes * 60 * 1000);
  timer.unref();
  timers.push(timer);
}

export function startScheduler(): void {
  if (env.ALERT_DISPATCH_INTERVAL_MINUTES > 0) {
    every(env.ALERT_DISPATCH_INTERVAL_MINUTES, runAlertsAndReminders);
    logger.info({ everyMinutes: env.ALERT_DISPATCH_INTERVAL_MINUTES }, 'Alert dispatcher started');
  }
  every(2, runDeliveryTick);
  every(5, runCampaignTick);
  every(5, runImportTick);
  every(10, runAutomationTick);
  logger.info('Import scheduler (5 min) and automation (10 min) started');
  const minutes = env.JOB_EXPIRY_INTERVAL_MINUTES;
  if (minutes <= 0) {
    logger.info('Job expiry scheduler disabled');
    return;
  }
  void runExpireJobs();
  const timer = setInterval(runExpireJobs, minutes * 60 * 1000);
  timer.unref();
  timers.push(timer);
  logger.info({ everyMinutes: minutes }, 'Job expiry scheduler started');
}

export function stopScheduler(): void {
  timers.splice(0).forEach(clearInterval);
}
