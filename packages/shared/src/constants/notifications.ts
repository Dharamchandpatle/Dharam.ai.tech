/**
 * Notification vocabulary. Every email belongs to one category, and preferences are enforced per category. Transactional
 * categories (account_security) cannot be switched off, because they carry sign-in, password and verification messages.
 */
export const NOTIFICATION_CATEGORIES = [
  'job_alerts',
  'deadline_reminders',
  'application_reminders',
  'submission_updates',
  'account_security',
  'announcements',
  'marketing',
  'newsletter',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/** Categories that are sent whatever the preferences say, because the person asked for them or security depends on them. */
export const TRANSACTIONAL_CATEGORIES: readonly NotificationCategory[] = ['account_security', 'submission_updates'];

/** Categories a person may switch off from the email footer or the settings page. Marketing is off until consented. */
export const OPTIONAL_CATEGORIES: readonly NotificationCategory[] = ['job_alerts', 'deadline_reminders', 'application_reminders', 'announcements', 'marketing', 'newsletter'];

export const DELIVERY_CHANNELS = ['email', 'in_app', 'push'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];

export const DELIVERY_STATUSES = ['queued', 'sending', 'sent', 'failed', 'suppressed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** Why a delivery was not sent. Recorded so suppression is explainable, never silent. */
export const SUPPRESSION_REASONS = [
  'unsubscribed',
  'no_consent',
  'frequency_cap',
  'account_suspended',
  'email_not_verified',
  'push_not_configured',
  'category_disabled',
  'recipient_missing',
] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export const ANNOUNCEMENT_STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'cancelled'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

/** Who an announcement goes to. Only job seekers can be targeted; employers and staff are never mailed as audiences. */
export const ANNOUNCEMENT_AUDIENCES = ['all_seekers', 'alert_subscribers', 'saved_job_seekers'] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];
