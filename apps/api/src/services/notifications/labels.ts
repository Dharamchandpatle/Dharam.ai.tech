import type { NotificationCategory } from '@jobsetu/shared';

/** Plain-language names for categories, used in confirmations and admin screens. */
export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  job_alerts: 'job alert',
  deadline_reminders: 'saved job deadline',
  application_reminders: 'application follow-up',
  submission_updates: 'listing update',
  account_security: 'account and security',
  announcements: 'platform announcement',
  marketing: 'offers and updates',
  newsletter: 'weekly jobs digest',
};
