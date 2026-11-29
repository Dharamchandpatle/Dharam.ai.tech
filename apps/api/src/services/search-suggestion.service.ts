import { jobRepository } from '../repositories/job.repository';
import { taxonomyRepository } from '../repositories/taxonomy.repository';
import { escapeRegex } from '../utils/strings';

export interface SearchSuggestions {
  jobs: { slug: string; title: string; company: string }[];
  companies: { slug: string; name: string }[];
  skills: { slug: string; name: string }[];
  categories: { slug: string; name: string }[];
  locations: { slug: string; name: string }[];
}

const PER_GROUP = 4;

/**
 * Suggestions for the keyword box. Only public, open listings can appear as job suggestions, so a suggestion never
 * leads to a page that is not there.
 */
export const searchSuggestionService = {
  async suggest(q: string): Promise<SearchSuggestions> {
    const pattern = new RegExp(escapeRegex(q), 'i');
    const [titles, names] = await Promise.all([
      jobRepository.titleSuggestions(pattern, PER_GROUP + 1),
      taxonomyRepository.suggestNames(q, PER_GROUP),
    ]);
    return {
      jobs: titles.map((j) => ({ slug: j.slug, title: j.title, company: j.companyName })),
      companies: names.companies,
      skills: names.skills,
      categories: names.categories,
      locations: names.locations,
    };
  },
};
