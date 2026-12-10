import { ERROR_CODES, type AiImportPdfRange, type AiImportPdfSource, type AiImportSourceKind } from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';
import { fetchPublicResponse } from '../../utils/public-fetch';
import { normalizeImportImages, type IncomingImportImage, type ImportImage } from './import-images';
import { inspectImportPdf, validatePdfSignature } from './import-pdf';
import { readImportSpreadsheet, spreadsheetLocator, validateSpreadsheetFile, type ImportWorksheet } from './import-spreadsheet';
import type { AiSource } from './provider';
import { retrieveImportUrl } from './url-retrieval';

export interface ImportSource {
  kind: AiImportSourceKind;
  filename?: string;
  value?: string;
  bytes?: Buffer;
  images?: IncomingImportImage[];
  pdfRange?: Partial<AiImportPdfRange>;
  worksheet?: number;
}

export type PreparedImportSource = ImportSource & {
  normalizedImages?: ImportImage[];
  maxPdfPages?: number;
  pdfInlineBytes?: number;
  maxPdfBytes?: number;
  urlOwner?: string;
  blockedDomains?: string[];
  spreadsheet?: ImportWorksheet[];
  spreadsheetJobs?: boolean;
};
interface Excerpt {
  locator: string;
  text: string;
}

export interface SourcePart {
  source: AiSource;
  locator: string;
  excerpts?: Excerpt[];
  pdfRange?: AiImportPdfRange;
  web?: { applyLinks: string[] };
}

function enforceLength(length: number, limit: number) {
  if (length > limit) throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Source text exceeds the configured character limit.');
}

export function validateSourceFile(kind: 'pdf' | 'xlsx' | 'csv', bytes: Buffer) {
  if (kind === 'pdf') {
    validatePdfSignature(bytes);
    return 'application/pdf';
  }
  validateSpreadsheetFile(kind, bytes);
  return null;
}

export async function prepareImportSource(input: PreparedImportSource, limit: number, signal: AbortSignal, fetcher = fetchPublicResponse) {
  const warnings: string[] = [];
  const parts: SourcePart[] = [];
  let pdf: AiImportPdfSource | undefined;
  const failedPdfRanges: AiImportPdfRange[] = [];
  let spreadsheet: ImportWorksheet[] | undefined;
  if (input.kind === 'text') parts.push({ source: { kind: 'text', text: input.value! }, locator: 'Pasted text' });
  const web = input.kind === 'url' ? await retrieveImportUrl(input.value!, {
    limit, maxPdfBytes: input.maxPdfBytes ?? 12_000_000, blockedDomains: input.blockedDomains, owner: input.urlOwner, signal, fetcher,
  }) : undefined;
  const markup = web?.markup;
  if (markup) {
    const url = web!.metadata.finalUrl!;
    parts.push({ source: { kind: 'url', url, text: markup.text }, locator: url, web: { applyLinks: markup.applyLinks } });
    if (markup.truncated) warnings.push('The page text exceeded the extraction limit and was shortened.');
  }
  if (input.kind === 'image') {
    const images = input.normalizedImages ?? await normalizeImportImages([{ bytes: input.bytes! }], signal);
    parts.push({ source: { kind: 'image_set', images }, locator: images.length === 1 ? 'Image 1' : 'Images 1–' + images.length });
  }
  if (input.kind === 'pdf' || web?.pdfBytes) {
    const result = await inspectImportPdf(web?.pdfBytes ?? input.bytes!, input.maxPdfPages ?? 60, input.pdfRange, true, signal);
    pdf = result.info;
    for (const { bytes, links, range } of result.chunks ?? []) {
      if (!bytes) {
        failedPdfRanges.push(range);
        warnings.push('Could not prepare PDF pages ' + range.start + '–' + range.end + '.');
        continue;
      }
      parts.push({
        source: {
          kind: 'pdf', mimeType: 'application/pdf', bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), links,
          useFilesApi: bytes.byteLength > (input.pdfInlineBytes ?? 4_000_000),
        },
        pdfRange: range,
        locator: 'PDF pages ' + range.start + '–' + range.end,
      });
    }
  }
  if (input.kind === 'csv' || input.kind === 'xlsx') {
    const kind = input.kind;
    const sheets = input.spreadsheet ?? await readImportSpreadsheet(kind, input.bytes!, signal);
    for (const sheet of sheets) {
      for (const line of sheet.skippedRows.slice(0, 10)) warnings.push('CSV line ' + line + '. The column count differs from the header.');
      if (sheet.skippedRows.length > 10) warnings.push((sheet.skippedRows.length - 10) + ' more CSV records had mismatched columns.');
    }
    if (input.spreadsheetJobs) spreadsheet = sheets;
    else {
      const excerpts = sheets.flatMap((sheet) => sheet.rows.map(({ number, cells }) => ({
        locator: spreadsheetLocator(kind, sheet, number),
        text: cells.flatMap((cell, column) => cell ? [(sheet.headers[column] || 'Column ' + (column + 1)) + ': ' + cell] : []).join('\n'),
      })));
      if (excerpts.length > 120) throw ApiError.badRequest('Use up to 120 spreadsheet data rows for this extraction target.');
      enforceLength(excerpts.reduce((length, { locator, text }) => length + locator.length + text.length + 3, 0), limit);
      for (let offset = 0; offset < excerpts.length; offset += 10) {
        const batch = excerpts.slice(offset, offset + 10);
        const text = batch.map((excerpt) => excerpt.locator + '\n' + excerpt.text).join('\n\n');
        parts.push({ source: { kind: 'text', text }, locator: batch[0]!.locator, excerpts: batch });
      }
    }
  }
  signal.throwIfAborted();
  for (const { source } of parts) {
    if (source.kind !== 'text' && source.kind !== 'url') continue;
    enforceLength(source.text.length, limit);
    if (!source.text.trim() && !markup?.postings.length) throw ApiError.badRequest('The source has no readable text.');
  }
  if (!parts.length && !pdf && !spreadsheet?.some(({ rows }) => rows.length)) throw ApiError.badRequest('The source has no readable data rows.');
  return { parts, warnings, pdf, failedPdfRanges, url: web?.metadata, markup, contextAllowed: web?.contextAllowed ?? false, spreadsheet };
}
