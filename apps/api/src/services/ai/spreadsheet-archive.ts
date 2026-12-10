import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';
import { zipSync } from 'fflate';
import { Parser } from 'saxen';
import { AI_IMPORT_SPREADSHEET_COLUMNS, AI_IMPORT_SPREADSHEET_ROWS, AI_IMPORT_SPREADSHEET_SHEETS } from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';

const inflate = promisify(inflateRaw);
const maxExpandedBytes = 12_000_000;
const maxEntries = 256;
const activeContent = /(?:macroenabled|macrosheet|vbaproject|vbadata|activex|oleobject|embeddedpackage|externallink|querytable|connections)/i;
const worksheetContent = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const workbookContent = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
const invalid = () => ApiError.badRequest('Upload a valid .xlsx workbook within the worksheet, row, column and archive limits.');
const unsafe = () => ApiError.badRequest('Workbooks with macros, embedded executables or external workbook connections are unsupported.');

function archiveEntries(file: Buffer) {
  // XLSX uploads use a single-disk ZIP directory. The bounded upload does not need ZIP64.
  let end = file.length - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && (file.readUInt32LE(end) !== 0x06054b50 || end + 22 + file.readUInt16LE(end + 20) !== file.length)) end--;
  if (end < earliest || file.readUInt32LE(end + 4) !== 0) throw invalid();
  const count = file.readUInt16LE(end + 10);
  const directory = file.readUInt32LE(end + 16);
  if (!count || count > maxEntries || file.readUInt16LE(end + 8) !== count || directory + file.readUInt32LE(end + 12) !== end) throw invalid();

  const entries = [];
  const names = new Set<string>();
  let expanded = 0;
  let offset = directory;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || file.readUInt32LE(offset) !== 0x02014b50) throw invalid();
    const flags = file.readUInt16LE(offset + 8);
    const method = file.readUInt16LE(offset + 10);
    const checksum = file.readUInt32LE(offset + 16);
    const compressed = file.readUInt32LE(offset + 20);
    const size = file.readUInt32LE(offset + 24);
    const nameLength = file.readUInt16LE(offset + 28);
    const nameStart = offset + 46;
    const name = file.toString('utf8', nameStart, nameStart + nameLength);
    const local = file.readUInt32LE(offset + 42);
    if (file.readUInt16LE(offset + 34) !== 0) throw invalid();
    offset = nameStart + nameLength + file.readUInt16LE(offset + 30) + file.readUInt16LE(offset + 32);
    expanded += size;
    if (offset > end || expanded > maxExpandedBytes || names.has(name.toLowerCase()) || !/^[a-z0-9_[\]. /-]+$/i.test(name)
      || name.startsWith('/') || name.split('/').some((segment) => segment === '..' || segment === '.')
      || (flags & ~0x080e) || (method !== 0 && method !== 8) || (method === 0 && compressed !== size)
      || local + 30 > directory || file.readUInt32LE(local) !== 0x04034b50
      || file.readUInt16LE(local + 6) !== flags || file.readUInt16LE(local + 8) !== method) throw invalid();
    names.add(name.toLowerCase());
    if (activeContent.test(name) || /(?:^|\/)embeddings(?:\/|$)|\.(?:exe|dll|com|cmd|bat|js|vbs|ps1|scr|msi)$/i.test(name)) throw unsafe();
    const localNameLength = file.readUInt16LE(local + 26);
    const start = local + 30 + localNameLength + file.readUInt16LE(local + 28);
    if (start + compressed > directory || localNameLength !== nameLength || file.toString('utf8', local + 30, local + 30 + localNameLength) !== name) throw invalid();
    entries.push({ name, method, checksum, size, start, compressed, local });
  }
  if (offset !== end) throw invalid();
  entries.sort((left, right) => left.local - right.local);
  let previousEnd = 0;
  for (const entry of entries) {
    if (entry.local < previousEnd) throw invalid();
    previousEnd = entry.start + entry.compressed;
  }
  return entries;
}

function validCell(ref: string) {
  const [, letters, row] = /^([A-Z]{1,2})([1-9]\d{0,3})$/.exec(ref) ?? [];
  if (!letters || Number(row) > AI_IMPORT_SPREADSHEET_ROWS) return false;
  return [...letters].reduce((column, letter) => column * 26 + letter.charCodeAt(0) - 64, 0) <= AI_IMPORT_SPREADSHEET_COLUMNS;
}

/** Repackages only validated XML. Inflation has a hard ceiling even if ZIP metadata lies. */
export async function safeSpreadsheetArchive(file: Buffer, signal?: AbortSignal) {
  if (file.length < 22 || file.readUInt32LE(0) !== 0x04034b50) throw invalid();
  const files: Record<string, Uint8Array> = Object.create(null);
  const worksheetPaths = new Set<string>();
  let workbookType = false;
  let tags = 0;
  let sheets = 0;
  const entries = archiveEntries(file);
  // Read content types first to recognize worksheets stored at custom package paths.
  const contentTypes = entries.find(({ name }) => name === '[Content_Types].xml');
  if (!contentTypes) throw invalid();
  for (const entry of [contentTypes, ...entries.filter((candidate) => candidate !== contentTypes)]) {
    signal?.throwIfAborted();
    const { name, method, checksum, start, compressed, size } = entry;
    if (!/\.(?:xml|rels)$/i.test(name)) continue;
    const payload = file.subarray(start, start + compressed);
    const contents = method === 0 ? payload : await inflate(payload, { maxOutputLength: Math.max(1, size) });
    if (contents.length !== size || crc32(contents) !== checksum) throw invalid();
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(contents);
    if (/<!DOCTYPE|<!ENTITY|\0/i.test(xml)) throw invalid();
    const parser = new Parser();
    const stack: string[] = [];
    let roots = 0;
    let rows = 0;
    let cells = 0;
    let worksheet = false;
    parser.on('error', () => { throw invalid(); });
    parser.on('openTag', (qualified, attributes, decode) => {
      if (++tags > 400_000 || stack.length >= 64 || (!stack.length && ++roots > 1)) throw invalid();
      stack.push(qualified);
      const tag = qualified.split(':').at(-1)!;
      if (stack.length === 1) worksheet = tag === 'worksheet' || worksheetPaths.has(name);
      if (name === '[Content_Types].xml' && (tag === 'Default' || tag === 'Override')) {
        const attrs = attributes();
        const type = decode(attrs.ContentType ?? '');
        const part = decode(attrs.PartName ?? '');
        if (activeContent.test(type)) throw unsafe();
        if (part === '/xl/workbook.xml' && type === workbookContent) workbookType = true;
        if (part.startsWith('/') && type === worksheetContent) worksheetPaths.add(part.slice(1));
      }
      if (tag === 'Relationship' && /\.rels$/i.test(name)) {
        const attrs = attributes();
        const type = decode(attrs.Type ?? '');
        if (activeContent.test(type) || (decode(attrs.TargetMode ?? '').toLowerCase() === 'external' && !type.endsWith('/hyperlink'))) throw unsafe();
      }
      if (tag === 'sheet' && name === 'xl/workbook.xml' && ++sheets > AI_IMPORT_SPREADSHEET_SHEETS) throw invalid();
      if (!worksheet) return;
      const ref = (key: string) => decode(attributes()[key] ?? '');
      if (tag === 'row') {
        const row = ref('r');
        cells = 0;
        if (++rows > AI_IMPORT_SPREADSHEET_ROWS || (row && (!/^[1-9]\d{0,3}$/.test(row) || Number(row) > AI_IMPORT_SPREADSHEET_ROWS))) throw invalid();
      }
      if (tag === 'c' && (++cells > AI_IMPORT_SPREADSHEET_COLUMNS || !validCell(ref('r')))) throw invalid();
      if (tag === 'dimension') {
        const range = ref('ref').split(':');
        if (range.length > 2 || !range.every(validCell)) throw invalid();
      }
    });
    parser.on('closeTag', (tag) => { if (stack.pop() !== tag) throw invalid(); });
    parser.write(xml);
    parser.end();
    if (roots !== 1 || stack.length) throw invalid();
    files[name] = contents;
  }
  if (!workbookType || !files['xl/workbook.xml'] || !files['xl/_rels/workbook.xml.rels'] || !sheets) throw invalid();
  return zipSync(files, { level: 0 });
}
