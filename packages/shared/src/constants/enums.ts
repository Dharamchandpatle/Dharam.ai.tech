/**
 * Domain enums shared by the API (Mongoose enums + Zod validation) and the web app (filters, labels).
 * Each enum is a readonly tuple so it can feed `z.enum()` and Mongoose `enum` directly.
 */

const labels = <T extends readonly string[]>(_values: T, map: Record<T[number], string>) => map;

// ---------- Jobs ----------
export const JOB_TYPES = [
  'full_time',
  'part_time',
  'internship',
  'contract',
  'apprenticeship',
  'freelance',
] as const;
export type JobType = (typeof JOB_TYPES)[number];
export const JOB_TYPE_LABELS = labels(JOB_TYPES, {
  full_time: 'Full-time',
  part_time: 'Part-time',
  internship: 'Internship',
  contract: 'Contract',
  apprenticeship: 'Apprenticeship',
  freelance: 'Freelance',
});

export const WORK_MODES = ['onsite', 'remote', 'hybrid'] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export const WORK_MODE_LABELS = labels(WORK_MODES, {
  onsite: 'On-site',
  remote: 'Remote',
  hybrid: 'Hybrid',
});

export const EXPERIENCE_LEVELS = ['fresher', 'entry', 'mid', 'senior', 'lead'] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export const EXPERIENCE_LEVEL_LABELS = labels(EXPERIENCE_LEVELS, {
  fresher: 'Fresher (0 yrs)',
  entry: 'Entry (0–2 yrs)',
  mid: 'Mid (2–5 yrs)',
  senior: 'Senior (5–10 yrs)',
  lead: 'Lead (10+ yrs)',
});

/** Hiring sector — drives "Government jobs", "MNC hiring" etc. */
export const JOB_SECTORS = ['private', 'government', 'psu', 'mnc', 'startup', 'ngo'] as const;
export type JobSector = (typeof JOB_SECTORS)[number];
export const JOB_SECTOR_LABELS = labels(JOB_SECTORS, {
  private: 'Private',
  government: 'Government',
  psu: 'PSU',
  mnc: 'MNC',
  startup: 'Startup',
  ngo: 'NGO',
});

export const JOB_STATUSES = [
  'draft',
  'pending_review',
  'approved',
  'rejected',
  'published',
  'expired',
  'closed',
  'archived',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_SOURCES = ['admin', 'employer', 'submission', 'import'] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

export const APPLY_METHODS = ['external', 'email'] as const;
export type ApplyMethod = (typeof APPLY_METHODS)[number];

export const SALARY_PERIODS = ['year', 'month', 'hour', 'one_time'] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export const JOB_SORTS = ['relevance', 'recent', 'deadline', 'salary_desc', 'views', 'updated'] as const;
export type JobSort = (typeof JOB_SORTS)[number];

export const POSTED_WITHIN = ['1d', '3d', '7d', '30d'] as const;
export const POSTED_WITHIN_LABELS = labels(POSTED_WITHIN, { '1d': 'Last 24 hours', '3d': 'Last 3 days', '7d': 'Last 7 days', '30d': 'Last 30 days' });

/** Application deadline windows: "closing within N days". */
export const DEADLINE_WITHIN = ['3d', '7d', '14d', '30d'] as const;
export type DeadlineWithin = (typeof DEADLINE_WITHIN)[number];
export const DEADLINE_WITHIN_LABELS = labels(DEADLINE_WITHIN, { '3d': 'Closing in 3 days', '7d': 'Closing in 7 days', '14d': 'Closing in 14 days', '30d': 'Closing in 30 days' });

/** Education qualification levels a listing can ask for. A listing with none stated matches every level. */
export const EDUCATION_LEVELS = ['10th', '12th', 'diploma', 'graduate', 'postgraduate', 'doctorate'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export const EDUCATION_LEVEL_LABELS = labels(EDUCATION_LEVELS, {
  '10th': '10th pass',
  '12th': '12th pass',
  diploma: 'Diploma',
  graduate: 'Graduate',
  postgraduate: 'Postgraduate',
  doctorate: 'Doctorate (PhD)',
});
export type PostedWithin = (typeof POSTED_WITHIN)[number];

// ---------- Companies ----------
export const COMPANY_TYPES = ['mnc', 'startup', 'government', 'psu', 'private', 'ngo'] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

export const COMPANY_SIZES = ['1-10', '11-50', '51-200', '201-1000', '1001-5000', '5001+'] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

// ---------- Locations ----------
export const LOCATION_TYPES = ['city', 'state', 'country', 'remote'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

// ---------- Accounts ----------
export const ACCOUNT_STATUSES = ['pending', 'active', 'suspended'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ACTOR_MODELS = ['User', 'Employer', 'Admin', 'System'] as const;
export type ActorModel = (typeof ACTOR_MODELS)[number];

/** Built-in RBAC roles for staff (Admin model). */
export const SYSTEM_ROLES = ['super_admin', 'admin', 'job_manager', 'editor', 'moderator', 'analyst'] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const AI_PERMISSION_ACTIONS = ['test', 'extract_job', 'extract_company', 'generate_seo', 'bulk_import', 'universal_import', 'read', 'manage'] as const;

export const PERMISSION_ACTIONS = [
  'create',
  'read',
  'update',
  'delete',
  'publish',
  'approve',
  'reject',
  'import',
  'export',
  'configure',
  'manage',
  'test',
  'extract_job',
  'extract_company',
  'generate_seo',
  'bulk_import',
  'universal_import',
] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const PERMISSION_RESOURCES = [
  'ai',
  'notification',
  'import',
  'job',
  'company',
  'category',
  'skill',
  'location',
  'article',
  'user',
  'employer',
  'admin',
  'role',
  'submission',
  'report',
  'setting',
  'audit_log',
  'analytics',
] as const;
export type PermissionResource = (typeof PERMISSION_RESOURCES)[number];

// ---------- Alerts / notifications ----------
export const ALERT_FREQUENCIES = ['instant', 'daily', 'weekly'] as const;
export type AlertFrequency = (typeof ALERT_FREQUENCIES)[number];

export const NOTIFICATION_TYPES = [
  'job_alert',
  'saved_job_deadline',
  'submission_status',
  'report_update',
  'account',
  'security',
  'system',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_CHANNELS = ['in_app', 'email'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

// ---------- Articles (hiring news only — no learning content) ----------
export const ARTICLE_CATEGORIES = [
  'hiring_news',
  'recruitment_drive',
  'government_notification',
  'exam_result',
  'admit_card',
  'company_update',
  'article',
  'recruitment_announcement',
  'internship_update',
  'placement_update',
  'platform_announcement',
] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

export const CONTENT_STATUSES = ['draft', 'review', 'approved', 'published', 'archived'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

// ---------- Moderation ----------
/** Employer and public job submissions, from first draft to live listing. See docs/EMPLOYER_PORTAL.md for the transitions. */
export const SUBMISSION_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'changes_requested',
  'approved',
  'published',
  'rejected',
  'expired',
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const REPORT_TARGETS = ['Job', 'Company', 'Article'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  'fake_or_scam',
  'asks_for_payment',
  'expired',
  'incorrect_details',
  'duplicate',
  'broken_link',
  'suspicious_company',
  'fraudulent_recruitment',
  'inappropriate_content',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['open', 'investigating', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

// ---------- Settings ----------
export const SETTING_VALUE_TYPES = ['string', 'number', 'boolean', 'json'] as const;
export type SettingValueType = (typeof SETTING_VALUE_TYPES)[number];

// ---------- Job seeker workspace ----------
export const APPLICATION_STATUSES = [
  'interested',
  'applied',
  'assessment',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const APPLICATION_STATUS_LABELS = labels(APPLICATION_STATUSES, {
  interested: 'Interested',
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
});

export const ACTIVITY_TYPES = [
  'register',
  'login',
  'login_google',
  'login_failed',
  'logout',
  'logout_all',
  'session_revoked',
  'password_change',
  'password_reset',
  'email_verified',
  'google_linked',
  'profile_update',
  'preferences_update',
  'consent_update',
  'data_export',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
