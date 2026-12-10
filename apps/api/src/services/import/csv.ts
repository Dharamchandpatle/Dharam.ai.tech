/**
 * RFC 4180 CSV parsing with no dependencies. Handles quoted fields, embedded commas and line breaks, doubled quotes,
 * CRLF or LF line endings, and a leading byte-order mark. Rows with the wrong number of columns are reported, not guessed.
 */
export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  /** Rows whose column count does not match the header. Reported to the admin, never imported. */
  malformed: { line: number; message: string }[];
}

export function parseCsvText(input: string, limits?: { rows: number; columns: number; onRow?: (line: number) => void }): ParsedCsv {
  const { records, malformed } = readCsvRecords(input, limits);
  const headers = records[0]?.cells.map((h) => h.trim()) ?? [];
  const rows: Record<string, string>[] = [];
  for (const { line, cells } of records.slice(1)) {
    if (cells.length !== headers.length) {
      malformed.push({ line, message: `Expected ${headers.length} columns but found ${cells.length}.` });
      continue;
    }
    rows.push(Object.fromEntries(headers.map((header, index) => [header, cells[index]!])));
    limits?.onRow?.(line);
  }
  return { headers, rows, malformed };
}

export function readCsvRecords(input: string, limits?: { rows: number; columns: number; strict?: boolean }) {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: { line: number; cells: string[] }[] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  let closedQuote = false;
  let line = 1;
  let recordStartLine = 1;
  const malformedRecord = (message: string) => ({ records: [], malformed: [{ line: recordStartLine, message }] });
  function finishRecord() {
    row.push(field);
    if (limits && row.length > limits.columns) throw new RangeError('CSV exceeds the permitted column count.');
    if (row.length === 1 && row[0] === '') return;
    if (limits && records.length >= limits.rows) throw new RangeError('CSV exceeds the permitted row count.');
    records.push({ line: recordStartLine, cells: row });
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          closedQuote = true;
        }
      } else {
        if (ch === '\n' || (ch === '\r' && text[i + 1] !== '\n')) line++;
        field += ch;
      }
      continue;
    }
    if (limits?.strict && closedQuote && ch !== ',' && ch !== '\r' && ch !== '\n') {
      return malformedRecord('Unexpected text after a quoted field.');
    }
    if (ch === '"') {
      if (limits?.strict && field) return malformedRecord('Unexpected quote in an unquoted field.');
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      if (limits && row.length >= limits.columns) throw new RangeError('CSV exceeds the permitted column count.');
      field = '';
      closedQuote = false;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      finishRecord();
      field = '';
      row = [];
      closedQuote = false;
      line++;
      recordStartLine = line;
    } else {
      field += ch;
    }
  }
  if (inQuotes) return malformedRecord('A quoted field is never closed.');
  if (field !== '' || row.length > 0) finishRecord();
  return { records, malformed: [] as ParsedCsv['malformed'] };
}

/** Serialises rows for a download. Formula-like cells are neutralised, as in the admin exports. */
export function toCsvDownload(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
