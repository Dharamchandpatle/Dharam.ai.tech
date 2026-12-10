import { z } from 'zod';

export const AI_IMPORT_SOURCE_KINDS = ['text', 'url', 'image', 'pdf', 'xlsx', 'csv'] as const;
export const AI_IMPORT_TARGETS = ['job', 'company', 'hiring_update'] as const;
export const AI_IMPORT_MODES = ['fast', 'smart', 'automatic'] as const;
export const AI_IMPORT_ACTIVE_STATUSES = ['received', 'validating', 'processing', 'extracting', 'matching', 'checking_duplicates', 'preparing_results'] as const;
export const AI_IMPORT_STATUSES = [...AI_IMPORT_ACTIVE_STATUSES, 'review_required', 'completed', 'partially_failed', 'failed', 'cancelled'] as const;

export const aiImportOptionsSchema = z.object({
  target: z.enum(AI_IMPORT_TARGETS),
  mode: z.enum(AI_IMPORT_MODES).default('automatic'),
  multiple: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  seo: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  sourceUrl: z.string().trim().url().max(2048).refine((value) => {
    const url = URL.canParse(value) ? new URL(value) : null;
    return Boolean(url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password);
  }, 'Enter a public HTTP or HTTPS URL without credentials.').optional(),
  companyId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  retryOf: z.string().regex(/^[a-f\d]{24}$/i).optional(),
}).strict();

export type AiImportOptions = z.output<typeof aiImportOptionsSchema>;
export type AiImportSourceKind = (typeof AI_IMPORT_SOURCE_KINDS)[number];
export type AiImportStatus = (typeof AI_IMPORT_STATUSES)[number];
export type AiImportField = string | number | string[] | number[];
export interface AiImportRouting {
  mode: 'local' | 'fast' | 'smart';
  reason: string;
}
export const AI_IMPORT_SPREADSHEET_ROWS = 1000;
export const AI_IMPORT_SPREADSHEET_COLUMNS = 64;
export const AI_IMPORT_SPREADSHEET_SHEETS = 12;
export const AI_IMPORT_SPREADSHEET_JOBS = 250;
export type AiImportSpreadsheetKind = Extract<AiImportSourceKind, 'xlsx' | 'csv'>;
export interface AiImportSpreadsheetPreview {
  worksheets: {
    index: number;
    name: string;
    headerRow: number | null;
    headers: string[];
    rowCount: number;
    skippedRows: number;
    sample: { number: number; cells: string[] }[];
  }[];
}
export interface AiImportUrlSource {
  originalUrl: string;
  finalUrl?: string;
  domain: string;
  status: 'pending' | 'retrieved' | 'failed';
  retrievedAt?: string;
  method?: 'json_ld' | 'server_html' | 'gemini_url_context' | 'gemini_two_stage' | 'public_pdf';
  contentType?: string;
  cached?: boolean;
}
export interface AiImportJobAvailability {
  status: 'open' | 'closed' | 'expired' | 'unknown';
  evidence?: string;
}

export interface AiImportPdfRange { start: number; end: number }
export interface AiImportPdfSource { pages: number; range: AiImportPdfRange }
export interface AiImportPdfProgress {
  totalRanges: number;
  processedRanges: number;
  failedRanges: AiImportPdfRange[];
  currentRange?: AiImportPdfRange;
}
export interface AiImportPdfNote { label: string; value: string; page: number; quote: string }
export interface AiImportPdfTable {
  kind: 'vacancies' | 'qualification' | 'salary' | 'other';
  title: string;
  columns: string[];
  rows: { cells: string[]; page: number; quote: string }[];
}

export const AI_IMPORT_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const AI_IMPORT_IMAGE_COUNT = 4;
export const AI_IMPORT_IMAGE_BATCH_BYTES = 12_000_000;
export const AI_IMPORT_IMAGE_ISSUES = ['blurry', 'cropped', 'unreadable', 'ambiguous'] as const;
export interface AiImportImageIssue {
  imageIndex: number;
  issue: (typeof AI_IMPORT_IMAGE_ISSUES)[number];
  field?: string;
  visibleText?: string;
}

export interface AiImportEvidence {
  field: string;
  quote: string;
  locator: string;
  verification: 'source_text' | 'model_transcription';
  imageIndex?: number;
  verbatim?: string;
  page?: number;
}

// Incomplete review drafts can be saved while the existing company create schema still governs publication.
export const aiImportCompanyDraftSchema = z.object({
  name: z.string().max(120), slug: z.string().max(160), type: z.string().max(40),
  website: z.string().max(500), careersUrl: z.string().max(500), industry: z.string().max(80),
  headquarters: z.string().max(120), size: z.string().max(40), foundedYear: z.string().max(4),
  logoUrl: z.string().max(500), coverUrl: z.string().max(500), linkedin: z.string().max(500),
  twitter: z.string().max(500), officialProfile: z.string().max(500), metaTitle: z.string().max(70),
  metaDescription: z.string().max(170), officeLocations: z.string().max(2400), description: z.string().max(5000),
}).strict();
export type AiImportCompanyDraft = z.infer<typeof aiImportCompanyDraftSchema>;

export const aiImportEditsSchema = z.record(
  z.string().regex(/^[a-z][a-zA-Z0-9]{0,59}$/).refine((key) => !Object.hasOwn(Object.prototype, key)),
  z.union([z.string().max(100_000), z.boolean(), z.array(z.string().max(500)).max(100)]),
).refine((edits) => Object.keys(edits).length <= 65 && JSON.stringify(edits).length <= 125_000, 'Review edits exceed the size limit.');
export type AiImportEdits = z.infer<typeof aiImportEditsSchema>;

export interface AiImportReview {
  edits: AiImportEdits;
  reviewed: boolean;
}

export interface AiImportSaveResult {
  id?: string;
  slug?: string;
  status?: string;
  publishAt?: string | null;
  error?: string;
}

export interface AiImportItem {
  fields: Record<string, AiImportField>;
  missingFields: string[];
  unresolved?: Record<string, null>;
  validationFailedFields?: string[];
  ambiguousFields: string[];
  evidence: AiImportEvidence[];
  taxonomyMatches: { field: string; input: string; status: string; selected?: { id: string; name: string; slug?: string } | null; candidates: { id: string; name: string; slug?: string }[] }[];
  duplicateWarnings: { reason: string; id?: string; name?: string }[];
  seoSuggestions?: { metaTitle: string; metaDescription: string };
  missingRequiredFields?: string[];
  imageIssues?: AiImportImageIssue[];
  companyDraft?: AiImportCompanyDraft;
  review?: AiImportReview;
  jobAvailability?: AiImportJobAvailability;
  jobDetailUrl?: string;
  pdfNotes?: AiImportPdfNote[];
  pdfTables?: AiImportPdfTable[];
}

export interface AiImportSession {
  id: string;
  status: AiImportStatus;
  sourceKind: AiImportSourceKind;
  options: AiImportOptions;
  model?: string;
  routing?: AiImportRouting;
  validationFailures?: number;
  recoveries?: number;
  duplicateSourceId?: string;
  imageCount?: number;
  imageIssues?: AiImportImageIssue[];
  pdf?: AiImportPdfSource;
  url?: AiImportUrlSource;
  pdfProgress?: AiImportPdfProgress;
  pdfNotes?: AiImportPdfNote[];
  pdfTables?: AiImportPdfTable[];
  items?: AiImportItem[];
  warnings?: string[];
  failure?: { code: string; message: string };
  filename?: string;
  worksheet?: number;
  createdBy?: string;
  processingMs?: number;
  extractedCount?: number;
  duplicateCount?: number;
  failedCount?: number;
  savedCount?: number;
  saves?: Record<number, AiImportSaveResult>;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}
