import type { Model, Types } from 'mongoose';
import { Category, Company, Job, Location, Skill } from '../../models';
import { escapeRegex, slugify } from '../../utils/strings';
import { applicationUrlKey, cityKey, cleanText, companyKey, titleKey } from '../import/normalize';

export interface SourcePlace { name: string | null; state: string | null; country: string | null }
interface NamedRow {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  aliases?: string[];
  state?: string | null;
  country?: string | null;
  type?: string;
}
type Kind = 'company' | 'category' | 'skill' | 'location';
const catalog = { company: Company, category: Category, skill: Skill, location: Location };
const comparable = (text: string) => cleanText(text).toLowerCase();
const candidate = (row: NamedRow) => ({
  id: String(row._id), name: row.name, slug: row.slug,
  ...(row.country && { country: row.country, state: row.state ?? null, type: row.type }),
});
export type CatalogEntry = ReturnType<typeof candidate>;

export function catalogMatch<T>(input: T, matches: CatalogEntry[] = [], suggestions: CatalogEntry[] = matches) {
  const status = matches.length === 1 ? 'matched' : matches.length > 1 ? 'ambiguous' : suggestions.length ? 'possible' : 'unmatched';
  return { input, status, selected: matches.length === 1 ? matches[0]! : null, candidates: suggestions.slice(0, 8) };
}

export async function matchNamed<K extends Kind>(kind: K, input: string, context?: SourcePlace) {
  if (!input.trim()) return catalogMatch(input);
  const model = catalog[kind] as unknown as Model<NamedRow>;
  const normalized = kind === 'company' ? companyKey(input) : kind === 'location' ? cityKey(input) : comparable(input);
  const names = [...new Set([input, normalized].filter(Boolean))];
  const namesRx = names.map((name) => new RegExp('^' + escapeRegex(name) + '$', 'i'));
  const slugKeys = names.map(slugify).filter(Boolean);
  const base = kind === 'skill' || kind === 'category' ? { isActive: true } : {};
  const fields = 'name slug aliases state country type';
  const filter = [
    { name: { $in: namesRx } }, { slug: { $in: slugKeys } },
    ...(kind === 'skill' ? [{ aliases: { $in: namesRx } }] : []),
  ];
  // Titles with legal suffixes often have longer slugs. A prefix also yields review suggestions.
  const prefix = kind === 'company' && normalized ? normalized : input;
  const suggested = {
    name: new RegExp('^' + escapeRegex(prefix).replace(/\s+/g, '\\s+') + '(?:\\b|$)', 'i'),
  };
  const [exactRows, similarRows] = await Promise.all([
    model.find({ ...base, $or: filter }).select(fields).sort('_id').limit(40).lean(),
    model.find({ ...base, ...suggested }).select(fields).sort('_id').limit(20).lean(),
  ]);
  const rows = [...new Map([...exactRows, ...similarRows].map((row) => [String(row._id), row])).values()];
  const qualified = (row: NamedRow) => (!context?.state || (row.type === 'state'
    ? comparable(row.name) === comparable(context.state) : comparable(row.state ?? '') === comparable(context.state)))
    && (!context?.country || comparable(row.country ?? '') === comparable(context.country));
  const exact = rows.filter((row) => {
    if (kind === 'location') return cityKey(row.name) === normalized && qualified(row);
    if (kind === 'company') return comparable(row.name) === comparable(input) || Boolean(normalized && companyKey(row.name) === normalized);
    return comparable(row.name) === normalized || row.slug === slugify(input)
      || Boolean(row.aliases?.some((alias) => comparable(alias) === normalized));
  });
  return catalogMatch(input, exact.map(candidate), (exact.length ? exact : rows).map(candidate));
}

export async function matchPlaces(places: SourcePlace[]) {
  return Promise.all(places.map(async (place) => {
    const label = place.name ?? place.state ?? place.country;
    if (!label) return catalogMatch(place);
    const locality = place.name ? place : { ...place, state: null };
    const match = await matchNamed('location', label, locality);
    if (match.selected && !place.name && match.selected.type !== (place.state ? 'state' : 'country')) {
      return catalogMatch(place, [], match.candidates);
    }
    return { ...match, input: place };
  }));
}

export async function findJobExtractionDuplicates(input: {
  companyName: string | null;
  companyIds: string[];
  title: string | null;
  applyUrl: string | null;
  placeIds: string[];
  places: SourcePlace[];
  existingJobId?: string;
}) {
  const company = companyKey(input.companyName);
  const title = titleKey(input.title);
  const url = applicationUrlKey(input.applyUrl);
  const markets = new Set(input.places.flatMap((place) => [cityKey(place.name ?? place.state ?? place.country)].filter(Boolean)));
  const locationIds = new Set(input.placeIds);
  const companyIds = new Set(input.companyIds);
  const active = { status: { $ne: 'archived' as const }, ...(input.existingJobId && { _id: { $ne: input.existingJobId } }) };
  const select = 'title companyName company locations dedupe applyUrl status slug';
  const normalizedRows = company && title
    ? Job.find({ ...active, 'dedupe.companyKey': company, 'dedupe.titleKey': title }).select(select).limit(100).lean()
    : [];
  const titleWords = title.split(/[^a-z0-9+#]+/).filter(Boolean).map(escapeRegex);
  const legacyRows = titleWords.length && (companyIds.size || input.companyName)
    ? Job.find({ ...active, $or: [
      ...(companyIds.size ? [{ company: { $in: input.companyIds } }] : []),
      ...(input.companyName ? [{ companyName: new RegExp('^' + escapeRegex(input.companyName) + '$', 'i') }] : []),
    ], title: new RegExp('^[^a-z0-9+#]*' + titleWords.join('[^a-z0-9+#]+') + '[^a-z0-9+#]*$', 'i') }).select(select).limit(100).lean()
    : [];
  // The key ignores tracking/query parameters, just like existing importer duplicate hints.
  const urlRows = url ? Job.find({ ...active, $or: [
    { 'dedupe.urlKey': url },
    { applyUrl: new RegExp('^https?://(?:www\\.)?' + escapeRegex(url) + '/?(?:[?#]|$)', 'i') },
  ] }).select(select).limit(20).lean() : [];
  const rows = new Map((await Promise.all([urlRows, normalizedRows, legacyRows])).flat().map((row) => [String(row._id), row]));
  const ids = [...new Set([...rows.values()].flatMap((row) => (row.locations ?? []).map(String)))];
  const locationNames = markets.size && ids.length
    ? new Map((await Location.find({ _id: { $in: ids } }).select('name').lean()).map((row) => [String(row._id), cityKey(row.name)]))
    : new Map<string, string>();
  return [...rows.values()].flatMap((row) => {
    const reasons: string[] = [];
    const sameUrl = url && (row.dedupe?.urlKey === url || applicationUrlKey(row.applyUrl) === url);
    if (sameUrl) reasons.push('same_application_url');
    if (title && titleKey(row.title) === title && (companyIds.has(String(row.company)) || (company && companyKey(row.companyName) === company))) {
      const locations = row.locations ?? [];
      const namesOverlap = !locationIds.size && locations.some((id) => markets.has(locationNames.get(String(id)) ?? ''));
      const noLocationRefs = !locations.length && Boolean(row.dedupe?.locationKey && markets.has(row.dedupe.locationKey));
      if (namesOverlap || noLocationRefs || locations.some((id) => locationIds.has(String(id)))) reasons.push('same_company_title_location');
      else if (!markets.size || (!locations.length && !row.dedupe?.locationKey)) reasons.push('same_company_title_location_unknown');
    }
    return reasons.length ? [{ jobId: String(row._id), title: row.title, companyName: row.companyName, slug: row.slug, status: row.status, reasons }] : [];
  }).slice(0, 15);
}
