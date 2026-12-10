import readWorkbook from 'read-excel-file/node';
import {
  AI_IMPORT_SPREADSHEET_COLUMNS, AI_IMPORT_SPREADSHEET_ROWS, AI_IMPORT_SPREADSHEET_SHEETS, ERROR_CODES,
  type AiImportSpreadsheetKind, type AiImportSpreadsheetPreview,
} from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';
import { readCsvRecords } from '../import/csv';
import { safeSpreadsheetArchive } from './spreadsheet-archive';
import { jobSpreadsheetField } from './universal-extraction';

interface SpreadsheetRow { number: number; cells: string[] }
export interface ImportWorksheet {
  index: number;
  name: string;
  headerRow: number | null;
  headers: string[];
  rows: SpreadsheetRow[];
  skippedRows: number[];
}

const maxTableChars = 1_500_000;
const previewCell = (cell: string) => cell.length <= 160 ? cell : cell.slice(0, 159) + '…';

function detectHeader(rows: SpreadsheetRow[]) {
  let best = 0;
  let bestScore = -Infinity;
  for (let index = 0; index < Math.min(rows.length - 1, 20); index++) {
    const { cells } = rows[index]!;
    const labels = cells.map((cell) => cell.trim()).filter(Boolean);
    const known = new Set(labels.map(jobSpreadsheetField).filter(Boolean)).size;
    const plausible = labels.filter((cell) => cell.length <= 80 && /\p{L}/u.test(cell) && !/[\r\n]|^https?:\/\//i.test(cell)).length;
    const next = rows[index + 1]!;
    const score = known * 20 + (plausible === labels.length ? 8 : 0) + Math.min(labels.length, 10)
      + (next.cells.length === cells.length ? 4 : 0) - (labels.length === 1 && next.cells.filter(Boolean).length > 1 ? 12 : 0);
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  }
  return best;
}

function tabulate(name: string, index: number, records: SpreadsheetRow[], csv = false): ImportWorksheet {
  const nonempty = records.filter(({ cells }) => cells.some((cell) => cell.trim()));
  const headerIndex = detectHeader(nonempty);
  const header = nonempty[headerIndex];
  const headers = header?.cells.map((cell) => cell.trim()) ?? [];
  const rows = [];
  const skippedRows = [];
  for (const row of nonempty.slice(headerIndex + 1)) {
    if (csv && row.cells.length !== headers.length) skippedRows.push(row.number);
    else rows.push(row);
  }
  return { index, name, headerRow: header?.number ?? null, headers, rows, skippedRows };
}

export function validateSpreadsheetFile(kind: AiImportSpreadsheetKind, bytes: Buffer, filename?: string) {
  if (filename && !filename.toLowerCase().endsWith('.' + kind)) throw ApiError.badRequest('Choose a .' + kind + ' file.');
  if (kind === 'xlsx' && (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50)) {
    throw ApiError.badRequest('Upload a valid .xlsx workbook.');
  }
  if (kind === 'csv' && !bytes.length) throw ApiError.badRequest('Upload a nonempty CSV file.');
}

export async function readImportSpreadsheet(kind: AiImportSpreadsheetKind, bytes: Buffer, signal?: AbortSignal): Promise<ImportWorksheet[]> {
  validateSpreadsheetFile(kind, bytes);
  signal?.throwIfAborted();
  let length = 0;
  const countText = (value: string) => {
    length += value.length;
    if (length > maxTableChars) throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The spreadsheet exceeds the decoded text limit.');
    return value;
  };
  try {
    if (kind === 'csv') {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (/(?![\t\r\n])\p{Cc}|^\s*(?:%PDF-|<\?xml|<!doctype\s+html|<html(?:\s|>))/iu.test(text)) {
        throw ApiError.badRequest('Upload a UTF-8 CSV file.');
      }
      const { records, malformed } = readCsvRecords(countText(text), {
        rows: AI_IMPORT_SPREADSHEET_ROWS, columns: AI_IMPORT_SPREADSHEET_COLUMNS, strict: true,
      });
      if (malformed[0]) throw ApiError.badRequest('CSV line ' + malformed[0].line + '. ' + malformed[0].message);
      const sheet = tabulate('CSV', 1, records.map(({ line, cells }) => ({ number: line, cells })), true);
      if (sheet.headerRow === null) throw ApiError.badRequest('The CSV has no readable rows.');
      return [sheet];
    }
    const archive = await safeSpreadsheetArchive(bytes, signal);
    const workbook = await readWorkbook(Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength), { trim: false });
    signal?.throwIfAborted();
    if (!workbook.length || workbook.length > AI_IMPORT_SPREADSHEET_SHEETS) throw new RangeError();
    return workbook.map(({ sheet, data }, index) => {
      if (data.length > AI_IMPORT_SPREADSHEET_ROWS) throw new RangeError();
      const records = data.map((row, position) => {
        if (row.length > AI_IMPORT_SPREADSHEET_COLUMNS) throw new RangeError();
        return { number: position + 1, cells: row.map((cell) => countText(cell instanceof Date ? cell.toISOString() : String(cell ?? ''))) };
      });
      return tabulate(sheet, index + 1, records);
    });
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ApiError) throw error;
    throw ApiError.badRequest(kind === 'xlsx' ? 'Upload a valid .xlsx workbook within the worksheet, row, column and archive limits.'
      : error instanceof RangeError ? 'The CSV exceeds the permitted row or column count.' : 'Upload a UTF-8 CSV file.');
  }
}

export function selectImportWorksheets(sheets: ImportWorksheet[], index?: number) {
  const selected = index === undefined ? sheets : sheets.filter((sheet) => sheet.index === index);
  if (!selected.length) throw ApiError.badRequest('The selected worksheet does not exist.');
  if (!selected.some(({ rows }) => rows.length)) throw ApiError.badRequest('The selected source has no readable data rows.');
  return selected;
}

export function spreadsheetPreview(sheets: ImportWorksheet[]): AiImportSpreadsheetPreview {
  return { worksheets: sheets.map(({ rows, skippedRows, headers, ...sheet }) => ({
    ...sheet, rowCount: rows.length, skippedRows: skippedRows.length, headers: headers.map(previewCell),
    sample: rows.slice(0, 5).map(({ number, cells }) => ({ number, cells: cells.map(previewCell) })),
  })) };
}

export function spreadsheetLocator(kind: AiImportSpreadsheetKind, sheet: ImportWorksheet, row: number) {
  return kind === 'csv' ? 'CSV line ' + row : sheet.name.slice(0, 120) + ', row ' + row;
}
