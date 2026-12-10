import type { AiImportField, AiImportItem, AiImportOptions } from '@jobsetu/shared';

const key = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const scalar = (item: AiImportItem, name: string) => typeof item.fields[name] === 'string' ? item.fields[name] : undefined;
const equals = (first: unknown, second: unknown) => JSON.stringify(first) === JSON.stringify(second);

function sameOpportunity(target: AiImportOptions['target'], first: AiImportItem, second: AiImportItem) {
  if (equals(Object.entries(first.fields).sort(), Object.entries(second.fields).sort())) return true;
  if (target === 'company') {
    const name = scalar(first, 'name');
    const other = scalar(second, 'name');
    if (!name || !other || key(name) !== key(other)) return false;
    const site = scalar(first, 'website');
    const otherSite = scalar(second, 'website');
    return !site || !otherSite || site === otherSite;
  }
  if (target !== 'job') return false;
  const title = scalar(first, 'title');
  const otherTitle = scalar(second, 'title');
  if (!title || !otherTitle || key(title) !== key(otherTitle)) return false;
  const company = scalar(first, 'companyName');
  const otherCompany = scalar(second, 'companyName');
  const link = scalar(first, 'applyUrl');
  const otherLink = scalar(second, 'applyUrl');
  if (company && otherCompany && key(company) !== key(otherCompany)) return false;
  if (!(company && otherCompany) && !(link && link === otherLink)) return false;
  if (link && otherLink && link !== otherLink) return false;
  for (const field of ['referenceNumber', 'jobType', 'workMode', 'experienceLevel', 'sector']) {
    if (first.fields[field] && second.fields[field] && !equals(first.fields[field], second.fields[field])) return false;
  }
  const left = first.fields.locations;
  const right = second.fields.locations;
  if (Array.isArray(left) && Array.isArray(right) && !equals(left.map(String).map(key).sort(), right.map(String).map(key).sort())) return false;
  const indexes = new Set(first.evidence.map(({ imageIndex }) => imageIndex));
  return second.evidence.some(({ imageIndex }) => !indexes.has(imageIndex));
}

export function combineImageItems(target: AiImportOptions['target'], items: AiImportItem[], incoming: AiImportItem) {
  const matches = items.filter((item) => sameOpportunity(target, item, incoming));
  if (matches.length !== 1) {
    items.push(incoming);
    return;
  }
  mergeImportItems(matches[0]!, incoming);
}

export function mergeImportItems(match: AiImportItem, incoming: AiImportItem) {
  const ambiguous = new Set([...match.ambiguousFields, ...incoming.ambiguousFields]);
  for (const [field, value] of Object.entries(incoming.fields)) {
    const current = match.fields[field];
    if (current === undefined) match.fields[field] = value;
    else if (equals(current, value)) continue;
    else if (Array.isArray(current) && Array.isArray(value)) match.fields[field] = [...new Set([...current, ...value])].slice(0, 12) as AiImportField;
    else if (!(typeof current === 'string' && typeof value === 'string' && key(current) === key(value))) ambiguous.add(field);
  }
  for (const field of ambiguous) delete match.fields[field];
  match.ambiguousFields = [...ambiguous];
  match.missingFields = [...new Set([...match.missingFields, ...incoming.missingFields])]
    .filter((field) => !Object.hasOwn(match.fields, field) && !ambiguous.has(field));
  const evidence = [...match.evidence, ...incoming.evidence];
  match.evidence = [...new Map(evidence.map((entry) => [JSON.stringify(entry), entry])).values()].slice(0, 120);
  if (match.imageIssues || incoming.imageIssues) {
    match.imageIssues = [...(match.imageIssues ?? []), ...(incoming.imageIssues ?? [])].slice(0, 32);
  }
}

export function imageRequiredFields(target: AiImportOptions['target'], item: AiImportItem) {
  if (target === 'company') return item.fields.name ? [] : ['name'];
  if (target === 'hiring_update') return ['title', 'category', 'content'].filter((field) => !item.fields[field]);
  const missing = ['title', 'jobType', 'workMode', 'experienceLevel'].filter((field) => !item.fields[field]);
  if (typeof item.fields.description !== 'string' || item.fields.description.length < 30) missing.push('description');
  if (!item.taxonomyMatches.some(({ field, selected }) => field === 'companyName' && selected)) missing.push('companyId');
  return missing;
}
