/**
 * Normalisation for imported job data. Every function here is pure: no database, no network. Unknown or ambiguous input
 * returns null (or a flagged result) rather than a guess, so the validator can report it and a reviewer can decide.
 */

/** Collapses whitespace and removes control characters. Keeps the original casing for display. */
export function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFKC')
    .split('')
    .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

const LEGAL_SUFFIXES = /\b(private|pvt|limited|ltd|llp|inc|incorporated|corporation|corp|company|co|india|opc|plc)\b/g;

/** Key used to match companies across sources: "Acme Technologies Pvt. Ltd." and "acme technologies" match. */
export function companyKey(name: unknown): string {
  return cleanText(name)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(LEGAL_SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Display name: the cleaned name, with an all-capitals name turned into title case. */
export function displayCompanyName(name: unknown): string {
  const cleaned = cleanText(name);
  if (cleaned && cleaned === cleaned.toUpperCase() && /[A-Z]{3,}/.test(cleaned)) {
    return cleaned.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return cleaned;
}

/** Key used to match titles: case, punctuation and extra spaces do not matter. */
export function titleKey(title: unknown): string {
  return cleanText(title)
    .toLowerCase()
    .replace(/[^a-z0-9\s+#.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Display title: cleaned, and title-cased when it arrived in all capitals. */
export function displayTitle(title: unknown): string {
  const cleaned = cleanText(title);
  if (cleaned && cleaned === cleaned.toUpperCase() && /[A-Z]{3,}/.test(cleaned)) {
    return cleaned.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return cleaned;
}

/** Common alternative spellings of Indian cities, mapped to one name. Unknown names are returned as cleaned text. */
const CITY_ALIASES: Record<string, string> = {
  bangalore: 'bengaluru',
  bombay: 'mumbai',
  calcutta: 'kolkata',
  madras: 'chennai',
  gurgaon: 'gurugram',
  'new delhi': 'delhi',
  ncr: 'delhi',
  poona: 'pune',
  trivandrum: 'thiruvananthapuram',
  baroda: 'vadodara',
  mysore: 'mysuru',
  cochin: 'kochi',
  allahabad: 'prayagraj',
};

export function cityKey(city: unknown): string {
  const base = cleanText(city)
    .toLowerCase()
    .replace(/\b(city|district|urban|rural)\b/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return CITY_ALIASES[base] ?? base;
}

export function displayCity(city: unknown): string {
  const key = cityKey(city);
  if (!key) return '';
  return key.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/** Canonical form of an application link: host without "www", path without a trailing slash, no query or fragment. */
export function applicationUrlKey(url: unknown): string | null {
  const raw = cleanText(url);
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${path}`;
  } catch {
    return null;
  }
}

export type SalaryUnit = 'year' | 'month' | 'week' | 'day' | 'hour' | 'lpa';

/** Working days and hours used to annualise day and hour rates. Stated here so the basis is visible. */
const ANNUAL_FACTOR: Record<SalaryUnit, number> = { year: 1, lpa: 1, month: 12, week: 52, day: 260, hour: 2080 };

export function parseSalaryUnit(text: unknown): SalaryUnit | null {
  const t = cleanText(text).toLowerCase();
  if (!t) return null;
  if (/\b(lpa|lakhs?|lacs?\s*(per\s*)?(annum|year|pa)?)\b/.test(t)) return 'lpa';
  if (/\b(annum|annual|yearly|per\s*year|a\s*year|pa|p\.a\.?|year)\b/.test(t)) return 'year';
  if (/\b(month|monthly|per\s*month|pm|p\.m\.?)\b/.test(t)) return 'month';
  if (/\b(week|weekly)\b/.test(t)) return 'week';
  if (/\b(day|daily|per\s*day)\b/.test(t)) return 'day';
  if (/\b(hour|hourly|per\s*hour)\b/.test(t)) return 'hour';
  return null;
}

/**
 * Converts a pay amount to rupees a year. Returns null when the unit is unknown, because guessing a unit can turn a
 * ₹15,000 stipend into a ₹15,000,000 salary. The validator reports the missing unit.
 */
export function salaryToAnnual(amount: unknown, unit: SalaryUnit | null): number | null {
  const n = typeof amount === 'number' ? amount : Number(cleanText(amount).replace(/[₹,\s]|rs\.?|inr/gi, ''));
  if (!Number.isFinite(n) || n < 0 || unit === null) return null;
  const annual = unit === 'lpa' ? n * 100_000 : n * ANNUAL_FACTOR[unit];
  return Math.round(annual);
}

export type ExperienceLevel = 'fresher' | 'entry' | 'mid' | 'senior' | 'lead';

export interface ExperienceResult {
  level: ExperienceLevel;
  min: number;
  max: number | null;
}

/** Reads "0-2 years", "3+ yrs", "fresher", "entry level" and returns the level and the year range. Null if unreadable. */
export function normalizeExperience(text: unknown): ExperienceResult | null {
  const t = cleanText(text).toLowerCase();
  if (!t) return null;
  if (/fresh/.test(t)) return { level: 'fresher', min: 0, max: 0 };
  const range = /(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/.exec(t);
  const plus = /(\d+(?:\.\d+)?)\s*\+/.exec(t);
  const single = /(\d+(?:\.\d+)?)\s*(?:years?|yrs?)/.exec(t);
  let min: number | null = null;
  let max: number | null = null;
  if (range) {
    min = Number(range[1]);
    max = Number(range[2]);
  } else if (plus) {
    min = Number(plus[1]);
  } else if (single) {
    min = Number(single[1]);
    max = min;
  } else if (/entry/.test(t)) {
    return { level: 'entry', min: 0, max: 2 };
  } else if (/\bsenior|\blead|\bprincipal/.test(t)) {
    return { level: /lead|principal/.test(t) ? 'lead' : 'senior', min: /lead|principal/.test(t) ? 10 : 5, max: null };
  } else {
    return null;
  }
  if (min === null || min < 0 || (max !== null && max < min)) return null;
  return { level: levelForYears(min), min, max };
}

/** Level bands from the platform’s definitions: fresher 0, entry 0–2, mid 2–5, senior 5–10, lead 10+. */
export function levelForYears(min: number): ExperienceLevel {
  if (min < 1) return 'fresher';
  if (min < 2) return 'entry';
  if (min < 5) return 'mid';
  if (min < 10) return 'senior';
  return 'lead';
}

export type JobTypeValue = 'full_time' | 'part_time' | 'internship' | 'contract' | 'apprenticeship' | 'freelance';

export function normalizeJobType(text: unknown): JobTypeValue | null {
  const t = cleanText(text).toLowerCase();
  if (!t) return null;
  if (/intern/.test(t)) return 'internship';
  if (/apprentice/.test(t)) return 'apprenticeship';
  if (/freelanc/.test(t)) return 'freelance';
  if (/contract|temporary|fixed[- ]term/.test(t)) return 'contract';
  if (/part[- ]?time/.test(t)) return 'part_time';
  if (/full[- ]?time|permanent|regular/.test(t)) return 'full_time';
  return null;
}

export type WorkModeValue = 'onsite' | 'remote' | 'hybrid';

export function normalizeWorkMode(text: unknown): WorkModeValue | null {
  const t = cleanText(text).toLowerCase();
  if (!t) return null;
  if (/hybrid/.test(t)) return 'hybrid';
  if (/remote|work from home|wfh|anywhere/.test(t)) return 'remote';
  if (/on[- ]?site|office|in[- ]?office|work from office/.test(t)) return 'onsite';
  return null;
}

/** Splits a skills cell on commas, semicolons, pipes, slashes or new lines. Removes duplicates and empties. */
export function parseSkills(text: unknown, max = 30): string[] {
  const parts = cleanText(text)
    .split(/[,;|/\n]+/)
    .map((p) => cleanText(p))
    .filter((p) => p.length >= 1 && p.length <= 60);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}

export type DateParse = { status: 'ok'; date: Date } | { status: 'empty' } | { status: 'invalid' };

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/**
 * Reads a deadline. A date without a time means the end of that day in India time, so "31/12/2026" stays valid all day.
 * An empty cell is "empty", which is not the same as "passed": the record is kept, with its deadline unknown.
 */
export function parseDeadline(text: unknown): DateParse {
  const t = cleanText(text);
  if (!t) return { status: 'empty' };
  // 18:29:59.999 UTC is 23:59:59.999 in India time, the last moment of that calendar day.
  const endOfDayIST = (y: number, m: number, d: number): DateParse => ({ status: 'ok', date: new Date(Date.UTC(y, m, d, 18, 29, 59, 999)) });
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(t);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
    if (!validDay(y, m, d)) return { status: 'invalid' };
    if (/[T ]\d/.test(t)) {
      const date = new Date(t.includes('+') || t.endsWith('Z') ? t : `${t}+05:30`);
      return Number.isNaN(date.getTime()) ? { status: 'invalid' } : { status: 'ok', date };
    }
    return endOfDayIST(y, m, d);
  }
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (dmy) {
    const [d, m, y] = [Number(dmy[1]), Number(dmy[2]) - 1, Number(dmy[3])];
    if (!validDay(y, m, d)) return { status: 'invalid' };
    return endOfDayIST(y, m, d);
  }
  const named = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/i.exec(t);
  if (named && MONTHS[named[2]!.toLowerCase()] !== undefined) {
    const [d, m, y] = [Number(named[1]), MONTHS[named[2]!.toLowerCase()]!, Number(named[3])];
    if (!validDay(y, m, d)) return { status: 'invalid' };
    return endOfDayIST(y, m, d);
  }
  return { status: 'invalid' };
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 0 || m > 11 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m && date.getUTCDate() === d;
}

/** Stable identifier for a row: the source's own id when present. Returns null when the source gave none. */
export function sourceIdentifierOf(value: unknown): string | null {
  const v = cleanText(value);
  return v.length >= 1 && v.length <= 200 ? v : null;
}
