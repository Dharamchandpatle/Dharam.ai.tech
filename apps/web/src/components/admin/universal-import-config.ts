import { aiImportEditsSchema, type AiImportEdits, type AiImportOptions, type AiImportSession, type AiImportSourceKind } from '@jobsetu/shared';
import { FileImageIcon, FileSpreadsheetIcon, FileTextIcon, Link2Icon, Table2Icon, TextIcon } from 'lucide-react';

export const importPath = '/admin/content/ai-importer';
export const importApi = '/api/v1/admin/ai/imports';
export const importQuery = ['admin', 'universal-imports'];
export const sources = {
  text: { slug: 'text-to-job', title: 'Text to Job', format: 'Plain text', description: 'Paste a job post, hiring message or notice.', icon: TextIcon },
  image: { slug: 'screenshot-to-job', title: 'Screenshot to Job', format: 'PNG, JPEG, WebP', description: 'Upload or paste hiring posters and screenshots.', icon: FileImageIcon },
  pdf: { slug: 'pdf-to-job', title: 'PDF to Job', format: 'PDF', description: 'Read recruitment notices and scanned documents.', icon: FileTextIcon },
  url: { slug: 'url-to-job', title: 'URL to Job', format: 'Public HTTP or HTTPS', description: 'Retrieve a public job page or recruitment notice.', icon: Link2Icon },
  xlsx: { slug: 'excel-to-jobs', title: 'Excel to Jobs', format: 'XLSX', description: 'Preview a worksheet and extract its job rows.', icon: FileSpreadsheetIcon },
  csv: { slug: 'csv-to-jobs', title: 'CSV to Jobs', format: 'UTF-8 CSV', description: 'Turn rows from a CSV export into job drafts.', icon: Table2Icon },
} satisfies Record<AiImportSourceKind, { slug: string; title: string; format: string; description: string; icon: typeof TextIcon }>;

export const targetLabels = { job: 'Jobs', company: 'Companies', hiring_update: 'Hiring updates' };
export const wizardUrl = (session: AiImportSession) => importPath + '?session=' + session.id;
export const retryUrl = (session: AiImportSession) => importPath + '/' + sources[session.sourceKind].slug + '?retry=' + session.id;
export const importEditsKey = (staffId: string | undefined, sessionId: string) => 'ai-import-edits:' + staffId + ':' + sessionId;

export function readImportEdits(key: string): Record<number, AiImportEdits> {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? '{}');
    if (!value || typeof value !== 'object') return {};
    return Object.fromEntries(Object.entries(value).flatMap(([index, fields]) => {
      const edits = aiImportEditsSchema.safeParse(fields);
      return /^\d{1,3}$/.test(index) && edits.success ? [[index, edits.data]] : [];
    }));
  } catch { return {}; }
}

export interface IntakeOptions {
  enabled: boolean;
  targets: AiImportOptions['target'][];
  seoEnabled: boolean;
  maxFileBytes: number;
  maxInputChars: number;
  maxImageCount: number;
  maxImageBatchBytes: number;
  maxPdfBytes: number;
  maxPdfPages: number;
}
