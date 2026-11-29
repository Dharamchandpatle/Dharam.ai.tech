/**
 * Employer portal roles and company-scoped permissions. A person's role applies only inside the company they belong to,
 * so the same account can own one company and recruit for another.
 */
export const COMPANY_ROLES = ['owner', 'recruiter', 'hiring_manager'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

export const COMPANY_PERMISSIONS = [
  'profile:manage',
  'members:manage',
  'verification:request',
  'jobs:create',
  'jobs:edit',
  'jobs:pause',
  'jobs:close',
  'analytics:read',
  'activity:read',
] as const;
export type CompanyPermission = (typeof COMPANY_PERMISSIONS)[number];

export const COMPANY_ROLE_PERMISSIONS: Record<CompanyRole, readonly CompanyPermission[]> = {
  owner: COMPANY_PERMISSIONS,
  recruiter: ['jobs:create', 'jobs:edit', 'jobs:pause', 'jobs:close', 'analytics:read', 'activity:read'],
  // A hiring manager can draft and submit roles and edit only the drafts they created. They cannot pause or close listings.
  hiring_manager: ['jobs:create', 'jobs:edit', 'analytics:read'],
};

export const COMPANY_ROLE_LABELS: Record<CompanyRole, string> = {
  owner: 'Company owner',
  recruiter: 'Recruiter',
  hiring_manager: 'Hiring manager',
};

export const COMPANY_VERIFICATION_STATUSES = ['none', 'requested', 'approved', 'rejected'] as const;
export type CompanyVerificationStatus = (typeof COMPANY_VERIFICATION_STATUSES)[number];
