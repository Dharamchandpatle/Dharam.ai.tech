/**
 * Builds the denormalised `searchText` field that the job text index reads. It holds every name a visitor
 * might type: title, company, category, skills, locations and tags.
 *
 * Every code path that creates or updates a job must call this, or keyword search will miss that job's
 * skills, category and location. The seed does; future admin and employer writers must too.
 */
export interface SearchTextParts {
  title: string;
  companyName: string;
  categoryName?: string | null;
  skillNames: string[];
  locationNames: string[];
  tags: string[];
  sectorLabel?: string;
}

export function buildSearchText(parts: SearchTextParts): string {
  const words = [
    parts.title,
    parts.companyName,
    parts.categoryName ?? '',
    ...parts.skillNames,
    ...parts.locationNames,
    ...parts.tags,
    parts.sectorLabel ?? '',
  ]
    .map((w) => w.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  // Stored lowercase and de-duplicated word by word, so the text index stays small and stable.
  return [...new Set(words.join(' ').toLowerCase().split(/\s+/).filter(Boolean))].join(' ').slice(0, 4000);
}
