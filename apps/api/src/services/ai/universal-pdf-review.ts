import type { AiImportItem, AiImportPdfNote, AiImportPdfTable } from '@jobsetu/shared';
import { AiImportSessionModel } from '../../models/ai-import-session.model';
import { mergeImportItems } from './universal-image-review';

const read = (item: Pick<AiImportItem, 'fields'>, field: string) => {
  const value = item.fields[field];
  return typeof value === 'string' ? value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ') : '';
};

function samePosition(left: Pick<AiImportItem, 'fields'>, right: Pick<AiImportItem, 'fields'>) {
  const title = read(left, 'title');
  const otherTitle = read(right, 'title');
  if (title && otherTitle && title !== otherTitle) return false;
  const organization = read(left, 'companyName');
  const otherOrganization = read(right, 'companyName');
  if (organization && otherOrganization && organization !== otherOrganization) return false;
  const code = read(left, 'referenceNumber');
  const otherCode = read(right, 'referenceNumber');
  if (code && otherCode && code !== otherCode) return false;
  const notice = read(left, 'governmentAdvertisementNumber');
  const otherNotice = read(right, 'governmentAdvertisementNumber');
  if (notice && otherNotice && notice !== otherNotice) return false;
  for (const field of ['jobType', 'workMode', 'experienceLevel', 'applyUrl']) {
    const leftValue = read(left, field);
    const rightValue = read(right, field);
    if (leftValue && rightValue && leftValue !== rightValue) return false;
  }
  const locations = (fields: AiImportItem['fields']) => Array.isArray(fields.locations)
    ? fields.locations.map((value) => String(value).toLowerCase()).sort().join('\0') : '';
  const first = locations(left.fields);
  const second = locations(right.fields);
  if (first && second && first !== second) return false;
  return Boolean((code && code === otherCode) || (title && title === otherTitle && organization && organization === otherOrganization));
}

export function appendPdfNotes(current: AiImportPdfNote[], added: AiImportPdfNote[], limit = 60) {
  return [...new Map([...current, ...added].map((note) => [JSON.stringify(note), note])).values()].slice(0, limit);
}

export function appendPdfTables(current: AiImportPdfTable[], added: AiImportPdfTable[], limit = 12) {
  const mapped = new Map<string, AiImportPdfTable>();
  for (const table of [...current, ...added]) {
    const key = JSON.stringify([table.kind, table.title, table.columns]);
    const prior = mapped.get(key);
    if (!prior) {
      if (mapped.size < limit) mapped.set(key, { ...table });
      continue;
    }
    prior.rows = [...new Map([...prior.rows, ...table.rows].map((row) => [JSON.stringify([row.page, row.cells]), row])).values()].slice(0, 100);
  }
  return [...mapped.values()];
}

export function combinePdfItems(items: AiImportItem[], incoming: AiImportItem, previousRangesCount: number) {
  // Only consolidate across ranges. Two rows that Gemini splits on a single range can be distinct positions.
  const candidates = items.slice(0, previousRangesCount).filter((entry) => samePosition(entry, incoming));
  const relevant = candidates.filter((entry) => {
    const pages = new Set(entry.evidence.map(({ page }) => page));
    return (read(entry, 'referenceNumber') && read(entry, 'referenceNumber') === read(incoming, 'referenceNumber'))
      || incoming.evidence.some(({ page }) => page !== undefined && pages.has(page));
  });
  if (relevant.length !== 1) {
    items.push(incoming);
    return;
  }
  const match = relevant[0]!;
  mergeImportItems(match, incoming);
  match.pdfNotes = appendPdfNotes(match.pdfNotes ?? [], incoming.pdfNotes ?? [], 30);
  match.pdfTables = appendPdfTables(match.pdfTables ?? [], incoming.pdfTables ?? [], 6);
}

export async function matchEarlierPdfPositions(owner: string, sessionId: string, items: AiImportItem[]) {
  const notices = [...new Set(items.flatMap(({ fields }) => typeof fields.governmentAdvertisementNumber === 'string' ? [fields.governmentAdvertisementNumber] : []))];
  if (!notices.length) return;
  const rows = await AiImportSessionModel.find({
    _id: { $ne: sessionId }, owner, sourceKind: 'pdf', 'options.target': 'job',
    'items.fields.governmentAdvertisementNumber': { $in: notices },
  }).select('items.fields').sort({ createdAt: -1 }).limit(12).lean();
  for (const item of items) {
    const notice = read(item, 'governmentAdvertisementNumber');
    if (!notice) continue;
    for (const row of rows) {
      if (row.items?.some((prior: AiImportItem) => read(prior, 'governmentAdvertisementNumber') === notice && samePosition(item, prior))) {
        item.duplicateWarnings.push({ reason: 'same_position_in_earlier_pdf', id: String(row._id) });
      }
    }
  }
}
