import crypto from 'node:crypto';

/** URL-safe slug: lowercase ASCII, hyphen-separated, max 120 chars. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/g, '');
}

/**
 * Slug for a job created at runtime. A random suffix keeps it unique across titles that repeat, so the unique
 * slug index never rejects a new listing. Seeded jobs keep their own slugs.
 */
export function newJobSlug(title: string, companyName: string): string {
  const base = [slugify(title), slugify(companyName)].filter(Boolean).join('-').slice(0, 100).replace(/-+$/, '') || 'job';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

/** Escape user input before embedding it in a RegExp (prevents ReDoS / regex injection). */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

