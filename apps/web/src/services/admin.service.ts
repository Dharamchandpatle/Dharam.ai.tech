import type { AdminJobBulkInput, AdminJobDetailsInput, AdminJobStatusInput, AdminJobUpdateInput, ExperienceLevel, JobSector, JobStatus, JobType, PaginatedMeta, SubmissionStatus, WorkMode } from '@jobsetu/shared';
import { API_BASE, apiRequest } from './api-client';

/** Admin API client. The console only calls these; every permission is enforced by the API, not by this file. */

type Q = Record<string, string | number | boolean | undefined>;
const clean = (q: Q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '')) as Record<string, string>;
const enc = encodeURIComponent;

export interface StaffMe {
  roleSlug: string | null;
  perms: string[];
  jobReviewRequired?: boolean;
}

export interface AdminJobRow {
  id: string;
  slug: string;
  title: string;
  companyId: string;
  companyName: string;
  status: JobStatus;
  source: string;
  isFeatured: boolean;
  isUrgent: boolean;
  verified: boolean;
  postedAt: string | null;
  publishAt: string | null;
  lastDateToApply: string | null;
  views: number;
  applyClicks: number;
  updatedAt: string;
}

export type AdminJobDetail = AdminJobRow & AdminJobDetailsInput & {
  description: string;
  jobType: JobType;
  workMode: WorkMode;
  experienceLevel: ExperienceLevel;
  sector: JobSector;
  applyMethod: 'external' | 'email';
  applyUrl: string | null;
  applyEmail: string | null;
  openings: number | null;
};

export interface Submission {
  id: string;
  status: SubmissionStatus;
  submittedAt: string;
  companyId: string | null;
  contact: { name: string; email: string; phone: string | null };
  payload: {
    title: string;
    companyName: string;
    description: string;
    jobType: string;
    workMode: string;
    experienceLevel: string;
    locationText: string | null;
    salaryText: string | null;
    applyUrl: string | null;
    applyEmail: string | null;
    lastDateToApply: string | null;
  };
  reviewNotes: string | null;
  jobId: string | null;
}

export interface Report {
  assigneeName: string | null;
  history: { at: string; action: string; status: string; note: string | null }[];
  id: string;
  targetType: 'Job' | 'Company' | 'Article';
  target: { id: string; title: string | null; slug: string | null; status: string | null } | null;
  reason: string;
  details: string | null;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  resolutionNote: string | null;
  reporter: { kind: string; userId: string | null; emailMasked: string | null };
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  status: 'pending' | 'active' | 'suspended';
  emailVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  status: 'pending' | 'active' | 'suspended';
  role: { slug: string; name: string } | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface RoleRow {
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  locked: boolean;
  permissions: string[];
}

export interface AuditRow {
  id: string;
  actor: { kind: string; id: string | null; email: string | null; role: string | null };
  action: string;
  result: 'success' | 'failure';
  reason: string | null;
  resource: { type: string; id: string | null };
  changes: { before?: unknown; after?: unknown } | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  requestId: string | null;
  createdAt: string;
}

export interface Series {
  date: string;
  jobsPublished: number;
  registrations: number;
  views: number;
  applyClicks: number;
}

export interface Totals {
  jobs: number;
  published: number;
  active: number;
  pendingReview: number;
  draft: number;
  expired: number;
  closed: number;
  archived: number;
  companies: number;
  verifiedCompanies: number;
  users: number;
  employers: number;
  pendingSubmissions: number;
  openReports: number;
  scheduled: number;
  featured: number;
  closingSoon: number;
  articles: number;
  activeUsers: number;
  pendingEmployers: number;
  pendingVerifications: number;
  savedJobs: number;
  newsletterSubscribers: number;
  applyClicks: number;
  reports: number;
}

export interface Period {
  jobsPublished: number;
  registrations: number;
  views: number;
  applyClicks: number;
  reportsOpened: number;
}

export interface Overview {
  window: { from: string; to: string; days: number };
  comparison: { from: string; to: string; days: number } | null;
  totals: Totals;
  current: Period;
  previous: Period | null;
  growth: Record<'daily' | 'weekly' | 'monthly', Record<'registrations' | 'jobsPublished', { current: number; previous: number; changePct: number | null }>>;
  series: Series[];
  upcomingDeadlines: { id: string; title: string; companyName: string; deadline: string }[];
  distributions: {
    categories: { id: string | null; name: string; count: number }[];
    cities: { id: string; name: string; count: number }[];
    topCompanies: { id: string; name: string; openJobs: number }[];
    jobTypes: { id: string; name: string; count: number }[];
    workModes: { id: string; name: string; count: number }[];
  };
  engagement: { topJobs: JobEngagement[]; mostClicked: JobEngagement[] };
  popularSearches: { id: string; label: string; count: number }[] | null;
  articlePerformance: { id: string; label: string; count: number; slug: string | null }[];
}

interface JobEngagement {
  id: string;
  title: string;
  slug: string | null;
  companyName: string | null;
  views: number;
  applyClicks: number;
}

export interface CompanyOption {
  id: string;
  name: string;
}

const get = <T, M = undefined>(path: string, query?: Q) =>
  apiRequest<T, M>(path, query ? { query: clean(query) } : {});
const send = <T>(method: 'POST' | 'PATCH' | 'PUT', path: string, body?: unknown) =>
  apiRequest<T>(path, { method, body: body ?? {} }).then((r) => r.data);

export const adminService = {
  me: () => get<StaffMe>('/api/v1/admin/me').then((r) => r.data),

  jobs: (q: Q) => get<AdminJobRow[], PaginatedMeta>('/api/v1/admin/jobs', q).then((r) => ({ items: r.data, pagination: r.meta!.pagination })),
  job: (id: string) => get<AdminJobDetail>(`/api/v1/admin/jobs/${enc(id)}`).then((r) => r.data),
  updateJob: (id: string, body: AdminJobUpdateInput) =>
    send<AdminJobDetail>('PATCH', `/api/v1/admin/jobs/${enc(id)}`, body),
  jobAction: (id: string, body: AdminJobStatusInput) => send<AdminJobDetail>('POST', `/api/v1/admin/jobs/${enc(id)}/status`, body),
  verifyJob: (id: string, verified: boolean) => send('POST', `/api/v1/admin/jobs/${enc(id)}/verification`, { verified }),
  bulkJobs: (body: AdminJobBulkInput) =>
    send<{ updated: string[]; failed: { id: string; reason: string }[] }>('POST', '/api/v1/admin/jobs/bulk', body),
  setFeatured: (id: string, featured: boolean) => send<AdminJobDetail>('POST', `/api/v1/admin/jobs/${enc(id)}/feature`, { featured }),
  duplicateJob: (id: string) => send<AdminJobDetail>('POST', `/api/v1/admin/jobs/${enc(id)}/duplicate`),
  jobHistory: (id: string) => get<AuditRow[], PaginatedMeta>(`/api/v1/admin/jobs/${enc(id)}/history`).then((r) => r.data),

  submissions: (q: Q) => get<Submission[], PaginatedMeta>('/api/v1/admin/submissions', q).then((r) => ({ items: r.data, pagination: r.meta!.pagination })),
  decideSubmission: (id: string, body: { decision: 'approve'; companyId?: string } | { decision: 'reject'; reason: string } | { decision: 'request_changes'; note: string }) =>
    send<Submission>('POST', `/api/v1/admin/submissions/${enc(id)}/decision`, body),

  reports: (q: Q) => get<Report[], PaginatedMeta>('/api/v1/admin/reports', q).then((r) => ({ items: r.data, pagination: r.meta!.pagination })),
  reportSummary: () => get<Record<string, number>>('/api/v1/admin/reports/summary').then(r => r.data),
  reportModerators: () => get<{ id: string; name: string }[]>('/api/v1/admin/reports/moderators').then(r => r.data),
  revokeStaffSessions: (id: string) => send('POST', `/api/v1/admin/staff/${enc(id)}/revoke-sessions`, {}),
  triageReport: (id: string, body: { status: Report['status']; resolutionNote?: string; closeListing?: boolean; archiveArticle?: boolean; internalNote?: string; assignee?: string; correction?: string }) =>
    send<Report>('PATCH', `/api/v1/admin/reports/${enc(id)}`, body),

  users: (q: Q) => get<AdminUser[], PaginatedMeta>('/api/v1/admin/users', q).then((r) => ({ items: r.data, pagination: r.meta!.pagination })),
  setUserStatus: (id: string, status: 'active' | 'suspended', reason?: string) =>
    send<{ id: string; status: string }>('PATCH', `/api/v1/admin/users/${enc(id)}/status`, { status, reason }),

  staff: () => get<StaffMember[]>('/api/v1/admin/staff').then((r) => r.data),
  setStaffRole: (id: string, role: string) => send<StaffMember>('PATCH', `/api/v1/admin/staff/${enc(id)}/role`, { role }),
  setStaffStatus: (id: string, status: 'active' | 'suspended', reason?: string) =>
    send<{ id: string; status: string }>('PATCH', `/api/v1/admin/staff/${enc(id)}/status`, { status, reason }),

  roles: () => get<{ roles: RoleRow[]; catalog: { key: string; resource: string; action: string }[] }>('/api/v1/admin/roles').then((r) => r.data),
  setRolePermissions: (slug: string, permissions: string[]) =>
    send<{ slug: string; permissions: string[] }>('PUT', `/api/v1/admin/roles/${enc(slug)}/permissions`, { permissions }),

  overview: (q: Q) => get<Overview>('/api/v1/admin/analytics/overview', q).then((r) => r.data),

  audit: (q: Q) => get<AuditRow[], PaginatedMeta>('/api/v1/admin/audit', q).then((r) => ({ items: r.data, pagination: r.meta!.pagination })),

  companies: () => get<CompanyOption[], PaginatedMeta>('/api/v1/admin/companies', { limit: 50 }).then((r) => r.data),
};

/** Downloads a CSV from an admin export. Uses the session cookie, so the server still checks permission. */
export async function downloadCsv(path: string, query: Q, filename: string) {
  const qs = new URLSearchParams(clean(query)).toString();
  const res = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ''}`, { credentials: 'include' });
  if (!res.ok) throw new Error('The export could not be downloaded.');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
