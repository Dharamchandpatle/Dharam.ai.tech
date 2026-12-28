import type { AdminJobCreateInput, CompanyCreateInput, CompanyDuplicateCandidateDTO } from '@jobsetu/shared';
import { workspaceService as api } from './admin-workspace.service';
import { ApiRequestError } from './api-client';

export interface AiField {
  value: unknown;
  status: 'extracted' | 'inferred' | 'missing' | 'manually_edited';
  evidence: string[];
  needsReview: boolean;
}

export interface AiCatalogEntry {
  id: string;
  name: string;
  slug: string;
  country?: string;
  state?: string | null;
  type?: string;
}

export interface AiCatalogMatch {
  input: string | { name: string | null; state: string | null; country: string | null };
  status: 'matched' | 'ambiguous' | 'possible' | 'unmatched';
  selected: AiCatalogEntry | null;
  candidates: AiCatalogEntry[];
}

export interface AiJobResult {
  form: Partial<AdminJobCreateInput>;
  fields: Record<string, AiField>;
  matches: { company: AiCatalogMatch; category: AiCatalogMatch; locations: AiCatalogMatch[]; skills: AiCatalogMatch[]; preferredSkills: AiCatalogMatch[] };
  duplicates: { jobId: string; title: string; slug: string; companyName: string; status: string; reasons: string[] }[];
  warnings: { field: string; code: string; message: string }[];
  completeness: { requiredFields: string[]; percent: number; missingRequired: string[] };
  seo: { metaTitle: string; metaDescription: string; slug: string | null } | null;
}

export interface AiCompanyResult {
  importId: string | null;
  form: Partial<CompanyCreateInput>;
  fields: Record<string, { value: string | number | string[] | null; status: 'extracted' | 'missing' | 'ambiguous'; evidence: string[] }>;
  duplicates: CompanyDuplicateCandidateDTO[];
  duplicateCount: number;
  extractedCount: number;
  missingRequired: string[];
  warnings: { field: string; code: string; message: string }[];
  seo: { metaTitle: string; metaDescription: string; slug: string | null } | null;
}

type AiImportOptions = { enabled: boolean; configured: boolean; maxInputChars: number; seoEnabled: boolean };

export const adminAiService = {
  jobSeoOptions: () => api.read<{ available: boolean }>('/ai/jobs/seo/options'),
  suggestJobSeo: (input: { title: string; company: string; description: string; jobId?: string }) =>
    api.write<{ metaTitle: string | null; metaDescription: string | null }>('/ai/jobs/seo', 'POST', input),
  options: () => api.read<AiImportOptions>('/ai/jobs/options'),
  extract: (input: { text: string; sourceUrl?: string; companyId?: string; includeSeo?: boolean }) =>
    api.write<AiJobResult>('/ai/jobs/extract', 'POST', input),
  companyOptions: () => api.read<AiImportOptions>('/ai/companies/options'),
  extractCompany: (input: { text: string; sourceUrl?: string; existingCompanyId?: string; includeSeo?: boolean }) =>
    api.write<AiCompanyResult>('/ai/companies/extract', 'POST', input),
};

export function aiImportError(error: unknown, subject: 'job' | 'company') {
  if (!(error instanceof ApiRequestError)) return error;
  const hints: Partial<Record<ApiRequestError['code'], string>> = {
    AI_PROVIDER_AUTH_FAILED: 'The AI provider rejected the API key or model access. Ask an administrator to check the provider settings.',
    AI_TIMEOUT: 'The AI provider timed out. Try again or shorten the pasted text. Your form is still available.',
    AI_RATE_LIMITED: 'The AI request limit was reached. Try again next minute.',
    AI_DAILY_LIMIT_EXCEEDED: 'The daily AI request limit was reached. It resets at midnight UTC.',
    AI_PROVIDER_QUOTA_EXCEEDED: 'The AI provider quota was reached. Try again when your provider allowance resets.',
    AI_INVALID_OUTPUT: 'The AI response could not be validated. Try again or enter the details manually.',
    AI_DISABLED: `AI ${subject} extraction is disabled. You can still fill out the form.`,
    AI_NOT_CONFIGURED: 'AI settings are incomplete. Ask an administrator to configure the selected provider.',
  };
  return hints[error.code] ? new Error(hints[error.code]) : error;
}
