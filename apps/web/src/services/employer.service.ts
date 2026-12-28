import type { PaginatedMeta } from '@jobsetu/shared';
import { apiRequest } from './api-client';

/** Employer portal client. Every company-scoped call names the company, and the API checks membership and role. */

export interface EmployerCompanySummary {
  companyId: string;
  name: string;
  slug: string;
  role: 'owner' | 'recruiter' | 'hiring_manager';
  roleLabel: string;
  isVerified: boolean;
  verificationStatus: 'none' | 'requested' | 'approved' | 'rejected';
}

export interface CompanyProfile {
  id: string;
  name: string;
  slug: string;
  industry: string | null;
  website: string | null;
  headquarters: string | null;
  description: string | null;
  size: string | null;
  foundedYear: number | null;
  logoUrl: string | null;
  isVerified: boolean;
  verification: { status: string; officialEmail: string | null; requestedWebsite?: string | null; decisionNote?: string | null };
}

export type SubmissionStatus = 'draft' | 'submitted' | 'under_review' | 'changes_requested' | 'approved' | 'published' | 'rejected' | 'expired';

export interface EmployerSubmission {
  id: string;
  status: SubmissionStatus;
  title: string;
  jobType: string | null;
  workMode: string | null;
  experienceLevel: string | null;
  categoryId: string | null;
  locationIds: string[];
  skillIds: string[];
  deadline: string | null;
  applyUrl: string | null;
  applyEmail: string | null;
  reviewNotes: string | null;
  reviewedAt?: string | null;
  reviewer?: string | null;
  previousSubmissionId?: string | null;
  listing?: { status: string; slug: string } | null;
  description?: string;
  sector?: string;
  preferredSkillIds?: string[];
  educationLevels?: string[];
  batches?: number[];
  experience?: SubmissionInput['experience'];
  salary?: SubmissionInput['salary'];
  openings?: number | null;
  eligibilityNotes?: string | null;
  selectionProcess?: string[];
  jobId: string | null;
  createdById: string | null;
  updatedAt: string;
}

export interface EmployerDashboard {
  days: number;
  submissions: Record<'draft' | 'submitted' | 'underReview' | 'changesRequested' | 'approved' | 'published' | 'rejected' | 'expired', number>;
  pendingApprovals: number;
  listings: { published: number; paused: number; expired: number; closed: number };
  engagement: { views: number; applyClicks: number; note: string };
  topListings: { title: string; slug: string; status: string; views: number; applyClicks: number }[];
}

export interface TeamMember {
  id: string;
  employerId: string;
  name: string;
  email: string;
  role: 'owner' | 'recruiter' | 'hiring_manager';
  roleLabel: string;
  joinedAt: string;
}

export interface SubmissionInput {
  title?: string;
  description?: string;
  jobType?: string;
  workMode?: string;
  experienceLevel?: string;
  sector?: string;
  categoryId?: string | null;
  locationIds?: string[];
  skillIds?: string[];
  preferredSkillIds?: string[];
  educationLevels?: string[];
  batches?: number[];
  experience?: { min: number; max: number | null } | null;
  salary?: { isDisclosed: boolean; min: number | null; max: number | null; period: 'year' | 'month' | 'hour' | 'one_time' } | null;
  openings?: number | null;
  applyUrl?: string | null;
  applyEmail?: string | null;
  lastDateToApply?: string | null;
  eligibilityNotes?: string | null;
  selectionProcess?: string[];
}

const enc = encodeURIComponent;
const base = (companyId: string) => `/api/v1/employer/companies/${enc(companyId)}`;

export const employerService = {
  async companies(): Promise<EmployerCompanySummary[]> {
    return (await apiRequest<EmployerCompanySummary[]>('/api/v1/employer/companies')).data;
  },

  async createCompany(body: { name: string; industry?: string | null; website?: string | null; headquarters?: string | null; description?: string | null; confirmNotDuplicate?: boolean }) {
    return (await apiRequest<CompanyProfile>('/api/v1/employer/companies', { method: 'POST', body })).data;
  },

  async company(companyId: string): Promise<CompanyProfile> {
    return (await apiRequest<CompanyProfile>(base(companyId))).data;
  },

  async updateCompany(companyId: string, body: Partial<Pick<CompanyProfile, 'industry' | 'website' | 'headquarters' | 'description' | 'size' | 'foundedYear'>> & { logoUrl?: string | null }) {
    return (await apiRequest<CompanyProfile>(base(companyId), { method: 'PATCH', body })).data;
  },

  async requestVerification(companyId: string, body: { officialEmail: string; website: string; officialPhone?: string | null; note?: string | null }) {
    return (await apiRequest<CompanyProfile>(`${base(companyId)}/verification`, { method: 'POST', body })).data;
  },

  async dashboard(companyId: string, days = 30): Promise<EmployerDashboard> {
    return (await apiRequest<EmployerDashboard>(`${base(companyId)}/dashboard`, { query: { days: String(days) } })).data;
  },

  async submissions(companyId: string, query: { page: number; limit: number; status?: string }) {
    const q: Record<string, string> = { page: String(query.page), limit: String(query.limit) };
    if (query.status) q.status = query.status;
    const { data, meta } = await apiRequest<EmployerSubmission[], PaginatedMeta>(`${base(companyId)}/submissions`, { query: q });
    return { items: data, pagination: meta!.pagination };
  },

  async submission(companyId: string, id: string): Promise<EmployerSubmission> {
    return (await apiRequest<EmployerSubmission>(`${base(companyId)}/submissions/${enc(id)}`)).data;
  },

  async reviewHistory(companyId: string, id: string) {
    return (await apiRequest<{ action: string; actor: string; note: string | null; createdAt: string }[]>(
      `${base(companyId)}/submissions/${enc(id)}/activity`,
    )).data;
  },

  async createSubmission(companyId: string, body: SubmissionInput): Promise<EmployerSubmission> {
    return (await apiRequest<EmployerSubmission>(`${base(companyId)}/submissions`, { method: 'POST', body })).data;
  },

  async updateSubmission(companyId: string, id: string, body: SubmissionInput): Promise<EmployerSubmission> {
    return (await apiRequest<EmployerSubmission>(`${base(companyId)}/submissions/${enc(id)}`, { method: 'PATCH', body })).data;
  },

  /** Returns the submitted record, or throws an ApiRequestError whose details list what is still missing. */
  async submitForReview(companyId: string, id: string): Promise<EmployerSubmission> {
    return (await apiRequest<EmployerSubmission>(`${base(companyId)}/submissions/${enc(id)}/submit`, { method: 'POST', body: {} })).data;
  },

  async duplicate(companyId: string, id: string): Promise<EmployerSubmission> {
    return (await apiRequest<EmployerSubmission>(`${base(companyId)}/submissions/${enc(id)}/duplicate`, { method: 'POST', body: {} })).data;
  },

  async listingAction(companyId: string, id: string, action: 'pause' | 'resume' | 'close') {
    return (await apiRequest<{ jobId: string; status: string }>(`${base(companyId)}/submissions/${enc(id)}/listing`, { method: 'POST', body: { action } })).data;
  },

  async members(companyId: string): Promise<TeamMember[]> {
    return (await apiRequest<TeamMember[]>(`${base(companyId)}/members`)).data;
  },

  async invites(companyId: string) {
    return (await apiRequest<{ id: string; email: string; role: string; roleLabel: string; expiresAt: string }[]>(`${base(companyId)}/invites`)).data;
  },

  async invite(companyId: string, body: { email: string; role: 'recruiter' | 'hiring_manager' }) {
    return (await apiRequest<{ id: string; email: string }>(`${base(companyId)}/invites`, { method: 'POST', body })).data;
  },

  async revokeInvite(companyId: string, inviteId: string) {
    await apiRequest<void>(`${base(companyId)}/invites/${enc(inviteId)}`, { method: 'DELETE' });
  },

  async changeMemberRole(companyId: string, memberId: string, role: 'owner' | 'recruiter' | 'hiring_manager') {
    return (await apiRequest<{ id: string; role: string }>(`${base(companyId)}/members/${enc(memberId)}`, { method: 'PATCH', body: { role } })).data;
  },

  async removeMember(companyId: string, memberId: string) {
    await apiRequest<void>(`${base(companyId)}/members/${enc(memberId)}`, { method: 'DELETE' });
  },

  async activity(companyId: string, page = 1) {
    const { data, meta } = await apiRequest<{ id: string; actor: string; action: string; resourceType: string; createdAt: string }[], PaginatedMeta>(`${base(companyId)}/activity`, { query: { page: String(page) } });
    return { items: data, pagination: meta!.pagination };
  },

  async acceptInvite(token: string) {
    return (await apiRequest<{ companyId: string; role: string }>('/api/v1/employer/invites/accept', { method: 'POST', body: { token } })).data;
  },
};
