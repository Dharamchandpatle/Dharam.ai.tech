/**
 * Job acquisition vocabulary. Imported listings are never "verified" just because an import succeeded: verification is a
 * separate staff decision recorded on the job (see JOB_VERIFICATION).
 */
export const IMPORT_CONNECTOR_TYPES = ['csv_url', 'json_url', 'csv_upload', 'manual'] as const;
export type ImportConnectorType = (typeof IMPORT_CONNECTOR_TYPES)[number];

export const IMPORT_RUN_STATUSES = ['queued', 'running', 'succeeded', 'partial', 'failed'] as const;
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];

/** needs_review: waits for an admin. duplicate_review: possibly the same job as an existing one. invalid: cannot be published. */
export const STAGED_STATUSES = ['needs_review', 'duplicate_review', 'invalid', 'approved', 'rejected', 'published'] as const;
export type StagedStatus = (typeof STAGED_STATUSES)[number];

export const SOURCE_HEALTH_STATES = ['unknown', 'healthy', 'degraded', 'failing', 'disabled'] as const;
export type SourceHealthState = (typeof SOURCE_HEALTH_STATES)[number];

export const JOB_VERIFICATION = ['unverified', 'staff_verified'] as const;
export type JobVerification = (typeof JOB_VERIFICATION)[number];

export const APPLICATION_URL_STATUSES = ['unchecked', 'ok', 'broken'] as const;
export type ApplicationUrlStatus = (typeof APPLICATION_URL_STATUSES)[number];

/** What happens to an approved import: publish straight away, or publish on the chosen date. */
export const PUBLISH_POLICIES = ['on_approval', 'scheduled'] as const;
export type PublishPolicy = (typeof PUBLISH_POLICIES)[number];

/** Canonical fields a source mapping can target. Column names in the source file are mapped onto these. */
export const IMPORT_FIELDS = [
  'sourceIdentifier',
  'title',
  'companyName',
  'description',
  'city',
  'state',
  'jobType',
  'workMode',
  'experienceLevel',
  'salaryMin',
  'salaryMax',
  'salaryUnit',
  'skills',
  'applyUrl',
  'applyEmail',
  'deadline',
  'qualifications',
  'batch',
  'openings',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
