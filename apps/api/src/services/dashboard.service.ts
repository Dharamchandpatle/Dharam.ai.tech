import type { DashboardSummaryDTO, JobListItemDTO } from '@jobsetu/shared';
import { JobAlert, Notification, SavedJob, User } from '../models';
import { jobRepository, publicJobFilter, type JobFilter } from '../repositories/job.repository';
import { applicationService } from './application.service';
import { toJobListItem, type PopulatedJob } from './mappers';
import { toNotificationDTO } from './notification.service';
import { historyService, hydrateSaved } from './saved-job.service';

const WEEK_MS = 7 * 86_400_000;

/** Up to 6 open jobs matching the user's stated preferences, excluding ones already saved. */
async function recommendations(userId: string): Promise<JobListItemDTO[]> {
  const user = await User.findById(userId).select('skills preferences consent').lean();
  if (!user || user.consent?.personalization === false) return [];
  const p = user.preferences;
  const or: JobFilter[] = [];
  if (user.skills?.length) or.push({ skills: { $in: user.skills } });
  if (p?.categories?.length) or.push({ category: { $in: p.categories } });
  if (!or.length) return [];

  const filter: JobFilter = { ...publicJobFilter(), $or: or };
  if (p?.locations?.length) filter.locations = { $in: p.locations };
  if (p?.jobTypes?.length) filter.jobType = { $in: p.jobTypes };
  if (p?.experienceLevel) filter.experienceLevel = p.experienceLevel;
  const saved = await SavedJob.find({ user: userId }).distinct('job');
  if (saved.length) filter._id = { $nin: saved };

  const docs = await jobRepository.findMany(filter, { isFeatured: -1, postedAt: -1, _id: -1 }, 0, 6, false);
  return (docs as unknown as PopulatedJob[]).map(toJobListItem);
}

export const dashboardService = {
  async summary(userId: string): Promise<DashboardSummaryDTO> {
    const [savedRows, savedCount, activeAlerts, unread, byStatus, recentlyViewed, notifications, recommended] =
      await Promise.all([
        SavedJob.find({ user: userId }).sort({ createdAt: -1 }).limit(200).lean(),
        SavedJob.countDocuments({ user: userId }),
        JobAlert.countDocuments({ user: userId, isActive: true }),
        Notification.countDocuments({ recipient: userId, recipientModel: 'User', readAt: null }),
        applicationService.countsByStatus(userId),
        historyService.list(userId, 5),
        Notification.find({ recipient: userId, recipientModel: 'User' }).sort({ createdAt: -1 }).limit(5).lean(),
        recommendations(userId),
      ]);

    const saved = await hydrateSaved(userId, savedRows as never);
    const horizon = Date.now() + WEEK_MS;
    const closingSoon = saved
      .filter((s) => s.job?.lastDateToApply && Date.parse(s.job.lastDateToApply) <= horizon)
      .sort((a, b) => Date.parse(a.job!.lastDateToApply!) - Date.parse(b.job!.lastDateToApply!))
      .slice(0, 5);

    return {
      counts: {
        savedJobs: savedCount,
        activeAlerts,
        unreadNotifications: unread,
        applications: Object.values(byStatus).reduce((a, b) => a + b, 0),
      },
      applicationsByStatus: byStatus,
      closingSoon,
      recentlyViewed,
      recentNotifications: notifications.map((n) => toNotificationDTO(n as never)),
      recommended,
    };
  },
};
