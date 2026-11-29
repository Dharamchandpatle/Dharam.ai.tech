/** Legal and generic words that do not tell two company names apart ("Acme Pvt Ltd" and "Acme" are one company). */
const NOISE = new Set(['pvt', 'private', 'ltd', 'limited', 'llp', 'inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'opc', 'plc', 'india']);

/**
 * Comparison key for a company name: lowercase ASCII words, "&" read as "and", legal suffixes removed.
 * Two names with the same key are flagged as possible duplicates. The key never merges records on its own.
 */
export function companyNameKey(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !NOISE.has(w));
  return words.join('');
}

/** Host of a website without "www.", for comparing company sites. Null when the URL is not parseable. */
export function websiteHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}
