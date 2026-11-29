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

export function parseCsvText(input: string): ParsedCsv {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  const lineOf: number[] = [];
  let line = 1;
  let recordStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (!(row.length === 1 && row[0] === '')) {
        records.push(row);
        lineOf.push(recordStartLine);
      }
      row = [];
      line++;
      recordStartLine = line;
    } else {
      field += ch;
    }
  }
  if (inQuotes) return { headers: [], rows: [], malformed: [{ line: recordStartLine, message: 'A quoted field is never closed.' }] };
  if (field !== '' || row.length > 0) {
    row.push(field);
    records.push(row);
    lineOf.push(recordStartLine);
  }
  if (records.length === 0) return { headers: [], rows: [], malformed: [] };

  const headers = records[0]!.map((h) => h.trim());
  const malformed: ParsedCsv['malformed'] = [];
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < records.length; r++) {
    const cells = records[r]!;
    if (cells.length !== headers.length) {
      malformed.push({ line: lineOf[r]!, message: `Expected ${headers.length} columns but found ${cells.length}.` });
      continue;
    }
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx]!;
    });
    rows.push(obj);
  }
  return { headers, rows, malformed };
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
