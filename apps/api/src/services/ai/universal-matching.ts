import type { AiImportItem, AiImportOptions } from '@jobsetu/shared';
import { Article } from '../../models/article.model';
import { escapeRegex } from '../../utils/strings';
import { companyService } from '../company.service';
import { findJobExtractionDuplicates, matchNamed } from './job-extraction-catalog';

const string = (item: AiImportItem, field: string) => typeof item.fields[field] === 'string' ? item.fields[field] : null;
const strings = (item: AiImportItem, field: string) => {
  const values = item.fields[field];
  return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : [];
};

export async function matchImportItem(target: AiImportOptions['target'], item: AiImportItem, cache?: Map<string, ReturnType<typeof matchNamed>>) {
  const match = async (field: string, kind: Parameters<typeof matchNamed>[0], input: string) => {
    const key = kind + '\0' + input;
    let lookup = cache?.get(key);
    if (!lookup) {
      lookup = matchNamed(kind, input);
      cache?.set(key, lookup);
    }
    const result = await lookup;
    if (!cache) return { field, ...result };
    // Keep the bulk review payload bounded while retaining each match's status and selected ID.
    const reference = ({ id, name, slug }: (typeof result.candidates)[number]) => ({ id, name, slug });
    return { field, input, status: result.status, selected: result.selected && reference(result.selected),
      candidates: result.candidates.slice(0, 3).map(reference) };
  };
  const matches: Promise<AiImportItem['taxonomyMatches'][number]>[] = [];
  const companyName = string(item, 'companyName');
  const name = string(item, 'name');
  if (companyName) matches.push(match('companyName', 'company', companyName));
  const category = string(item, 'category');
  if (target === 'job' && category) matches.push(match('category', 'category', category));
  for (const field of ['skills', 'preferredSkills']) {
    for (const skill of strings(item, field)) matches.push(match(field, 'skill', skill));
  }
  for (const field of ['locations', 'officeLocations']) {
    for (const location of strings(item, field)) matches.push(match(field, 'location', location));
  }
  const headquarters = string(item, 'headquarters');
  if (headquarters) matches.push(match('headquarters', 'location', headquarters));
  if (name) matches.push(match('name', 'company', name));
  for (const company of strings(item, 'relatedCompanies')) matches.push(match('relatedCompanies', 'company', company));
  item.taxonomyMatches = await Promise.all(matches);
}

export async function checkImportDuplicates(target: AiImportOptions['target'], item: AiImportItem) {
  const companyName = string(item, 'companyName');
  const name = string(item, 'name');
  const website = string(item, 'website');
  const locations = strings(item, 'locations');
  if (target === 'job') {
    item.duplicateWarnings = (await findJobExtractionDuplicates({
      companyName, title: string(item, 'title'), applyUrl: string(item, 'applyUrl'),
      companyIds: item.taxonomyMatches.filter(({ field, status }) => field === 'companyName' && status === 'matched').flatMap(({ selected }) => selected ? [selected.id] : []),
      placeIds: item.taxonomyMatches.filter(({ field }) => field === 'locations').flatMap(({ selected }) => selected ? [selected.id] : []),
      places: locations.map((name) => ({ name, state: null, country: null })),
    })).flatMap(({ jobId, title, reasons }) => reasons.map((reason) => ({ id: jobId, name: title, reason })));
  }
  if (target === 'company' && (name || website)) {
    item.duplicateWarnings = (await companyService.findDuplicates({ name: name ?? '', website })).slice(0, 15);
  }
  if (target === 'hiring_update') {
    const title = string(item, 'title');
    const reference = string(item, 'officialSourceUrl');
    const conditions = [
      ...(title ? [{ title: new RegExp('^' + escapeRegex(title) + '$', 'i') }] : []),
      ...(reference ? [{ officialSourceUrl: reference }] : []),
    ];
    if (conditions.length) {
      const rows = await Article.find({ $or: conditions }).select('title officialSourceUrl').limit(15).lean();
      item.duplicateWarnings = rows.map((row) => ({
        id: String(row._id), name: row.title,
        reason: reference && row.officialSourceUrl === reference ? 'same_official_source' : 'same_title',
      }));
    }
  }
}
