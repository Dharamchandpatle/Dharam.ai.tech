import { EDUCATION_LEVELS, JOB_SECTORS, adminJobDetailsSchema, type SalaryPeriod } from '@jobsetu/shared';
import { z } from 'zod';
import { cleanText, levelForYears, parseDeadline, parseSalaryUnit } from '../import/normalize';

const emails = /[A-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const phones = /(?<![\w./])(?:\+?\d{1,3}[- .])?(?:\(\d{2,4}\)[- .]?)?\d{3,5}[- .]\d{3,5}(?:[- .]\d{3,5})?(?![\w./])/g;
const instruction = /ignore\s+(?:all|any|the|previous|prior|above|your)\b|\b(?:system|developer|assistant)\s+(?:prompt|message|instructions?)\b|^\s*(?:system|developer|assistant)\s*:\s*(?:ignore|override|set|return|output|reveal)\b|(?:output|return|invent|fabricate|set)\s+(?:only\s+)?(?:the\s+)?(?:json|a fake|a fabricated|salary\s+to|application url\s+to)|(?:override|bypass)\s+(?:the|your|all)\b/i;

export function prepareHiringSource(text: string) {
  let ignoredLines = false;
  let removedMarkup = false;
  const withoutBlocks = text.replace(/<(script|style|iframe|object|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, () => {
    removedMarkup = true;
    return '\n';
  });
  const lines = withoutBlocks.split(/\r?\n/).filter((line) => {
    if (/<\/?(?:script|style|iframe|object|embed|svg|math)\b|<[^>]*\bon[a-z]+\s*=|\bjavascript\s*:/i.test(line.normalize('NFKC'))) {
      removedMarkup = true;
      return false;
    }
    if (!instruction.test(line)) return true;
    ignoredLines = true;
    return false;
  });
  const filteredText = lines.join('\n');
  const emailMatches = lines.flatMap((line) => {
    const application = line.match(/\b(?:apply\s*:|apply (?:by email|via email|at|to|by)\b|application e-?mail(?: address)?|e-?mail (?:your )?(?:cv|resume)|send\s+(?:your\s+)?(?:cv|resume)(?:\s+to)?)\s*[:–-]?\s*/i);
    if (!application) return [];
    const addresses = line.slice(application.index! + application[0].length).match(emails) ?? [];
    return addresses.map((address) => address.toLowerCase()).filter((address) => z.string().email().max(254).safeParse(address).success);
  });
  // Keep URL path digits and salary/experience ranges. Only strip numbers with phone formatting or a contact label.
  const source = filteredText.replace(emails, '[email redacted]').split('\n').map((line) => {
    if (/\b(?:contact|phone|mobile|whatsapp|call|tel)\b/i.test(line)) {
      return line.replace(/(?<![\w./])\+?(?:\(?\d{1,4}\)?[ .-]?){3,7}(?![\w./])/g, (value) =>
        value.replace(/\D/g, '').length >= 8 ? '[phone redacted]' : value);
    }
    return line.replace(phones, (value) => {
      const digits = value.replace(/\D/g, '').length;
      return digits >= 10 && digits <= 15 && /(?:\+|\(|[ .-]\d{3,4}[ .-])/.test(value) ? '[phone redacted]' : value;
    }).replace(/(?<![\w./])(?:\+91[- ]?)?[6-9]\d{9}(?![\w./])/g, '[phone redacted]');
  }).join('\n');
  return { source, ignoredLines, removedMarkup, applicationEmails: [...new Set(emailMatches)] };
}

export function findQuote(source: string, proposed: string): string | null {
  const quote = cleanText(proposed);
  if (!quote || /\[(?:email|phone) redacted\]/i.test(quote)) return null;
  const isLink = /^(?:https?|javascript|data):/i.test(quote);
  const word = isLink ? /[^\s<>"'()[\]]/u : /[\p{L}\p{N}_]/u;
  let from = 0;
  while (from < source.length) {
    const offset = source.indexOf(quote, from);
    if (offset === -1) return null;
    const end = offset + quote.length;
    const next = source[end] ?? '';
    const endsLink = isLink && /[.,;]/.test(next) && !word.test(source[end + 1] ?? '');
    if ((!word.test(quote[0]!) || !word.test(source[offset - 1] ?? ''))
      && (endsLink || !word.test(quote.at(-1)!) || !word.test(next))) return source.slice(offset, end);
    from = offset + quote.length;
  }
  return null;
}

export function parseJobDate(value: string, deadline: boolean): string | null {
  const isoTime = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (isoTime) {
    const valid = z.string().datetime({ offset: true }).safeParse(value);
    if (!valid.success || parseDeadline(isoTime[1]).status !== 'ok' || !Number.isFinite(Date.parse(value))) return null;
    return new Date(value).toISOString();
  }
  // Numeric day and month can be transposed. Explicit times need an offset.
  const numeric = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}$/.exec(value);
  if ((numeric && Number(numeric[1]) <= 12 && Number(numeric[2]) <= 12 && numeric[1] !== numeric[2])
    || /\d{1,2}:\d\d|\b(?:today|tomorrow|next)\b/i.test(value)) return null;
  const monthFirst = /^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/i.exec(value);
  const result = parseDeadline(monthFirst ? [monthFirst[2], monthFirst[1], monthFirst[3]].join(' ') : value);
  if (result.status !== 'ok') return null;
  return new Date(result.date.getTime() - (deadline ? 0 : 86_399_999)).toISOString();
}

export function parseCompensation(value: string) {
  const matches = [...value.matchAll(/\d+(?:,\d{2,3})*(?:\.\d+)?\s*(?:lakhs?|lacs?|crores?|lpa|k\b)?/gi)];
  const currencies = new Set([
    ...([...value.matchAll(/\b(?:INR|USD|EUR|GBP|CAD|AUD|SGD|AED|JPY|NZD|CHF|HKD|ZAR|PKR|BDT)\b/gi)].map((item) => item[0].toUpperCase())),
    ...(/₹/.test(value) ? ['INR'] : []), ...(/US\$/i.test(value) ? ['USD'] : []),
    ...(/€/.test(value) ? ['EUR'] : []), ...(/£/.test(value) ? ['GBP'] : []),
  ]);
  const unit = parseSalaryUnit(value.replace(/\b(?:lakhs?|lacs?|crores?)\b/gi, ''));
  const period: SalaryPeriod | null = unit === 'lpa' ? 'year'
    : unit === 'month' || unit === 'hour' || unit === 'year' ? unit
      : /\bone[- ]time\b|\blump sum\b/i.test(value) ? 'one_time' : null;
  const currency = currencies.size === 1 ? [...currencies][0]! : null;
  const uncertain = /\b(?:or|negotiable|depending|varies|approx(?:imately)?|around)\b/i.test(value);
  const annual = /\b(?:lpa|annum|yearly|annual|per year)\b/i.test(value);
  const shorter = /\b(?:monthly|hourly|per (?:month|hour)|one[- ]time|lump sum)\b|\/\s*(?:month|hour)\b/i.test(value);
  const noRange = { min: null, max: null, currency, period };
  if (currencies.size > 1 || uncertain || (annual && shorter) || matches.length < 1 || matches.length > 2) return noRange;
  const scale = (value: string) => /crores?$/i.test(value.trim()) ? 10_000_000
    : /(?:lakhs?|lacs?|lpa)$/i.test(value.trim()) ? 100_000 : /k$/i.test(value.trim()) ? 1000 : null;
  const first = matches[0]!;
  const second = matches[1];
  if (/-\s*$/.test(value.slice(0, first.index))) return noRange;
  if (second) {
    const separator = value.slice(first.index! + first[0].length, second.index).replace(/₹|US\$|€|£|\b(?:INR|USD|EUR|GBP|CAD|AUD|SGD|AED|JPY|NZD|CHF|HKD|ZAR|PKR|BDT)\b/gi, '').trim();
    if (!/^(?:[-–—]|to)$/i.test(separator)) return noRange;
  }
  const number = (item: RegExpMatchArray) => Number(item[0].replace(/,/g, '').match(/^\d+(?:\.\d+)?/)?.[0]);
  const amount = number(first) * (scale(first[0]) ?? (second && scale(second[0])) ?? 1);
  const high = second ? number(second) * (scale(second[0]) ?? scale(first[0]) ?? 1) : amount;
  const min = !second && /\b(?:up to|maximum)\b/i.test(value) ? null : amount;
  const max = !second && /\b(?:from|minimum|starting|at least|plus)\b|\d\s*\+/i.test(value) ? null : high;
  const bounds = adminJobDetailsSchema.shape.salary.unwrap().pick({ min: true, max: true });
  return bounds.safeParse({ min, max }).success && (min === null || max === null || min <= max)
    ? { min, max, currency, period } : noRange;
}

export function parseJobExperience(value: string) {
  if (/\bno experience (?:is )?required\b/i.test(value)) return { min: 0, max: null };
  if (/\bnot required\b|\bor\b(?!\s+(?:more|above|higher)\b)/i.test(value)) return null;
  const units = [...value.matchAll(/\b(?:years?|yrs?|months?|mos?)\b/gi)];
  const unit = units.at(-1)?.[0]?.toLowerCase();
  const range = /(\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?)/i.exec(value);
  const numbers = value.match(/\d+(?:\.\d+)?/g) ?? [];
  if (!numbers.length && /\bfreshers?\b/i.test(value)) return { min: 0, max: 0 };
  if (!unit || !numbers.length || numbers.length > 2 || (numbers.length === 2 && !range)
    || units.some((match) => /^m/i.test(match[0]) !== /^m/.test(unit))) return null;
  const divisor = /^m/.test(unit) ? 12 : 1;
  const amount = Number(numbers[0]) / divisor;
  const min = /\b(?:up to|maximum)\b/i.test(value) ? null : amount;
  const max = range ? Number(range[2]) / divisor : min === null ? amount : null;
  return amount <= 50 && (max === null || (max <= 50 && (min === null || min <= max))) ? { min, max } : null;
}

export const experienceLevelFromMinimum = levelForYears;
export const jobTypeLabels = {
  full_time: /\bfull[-_ ]?time\b/i, part_time: /\bpart[-_ ]?time\b/i, internship: /\bintern(?:s|ship|ships)?\b/i,
  contract: /\b(?:contract(?:ual)?|fixed[- ]term|temporary)\b/i, apprenticeship: /\bapprentice(?:ship|ships)?\b/i, freelance: /\bfreelanc(?:e|er|ing)\b/i,
};
export const workModeLabels = {
  onsite: /\bon[-_ ]?site\b|\b(?:in office|work from office)\b/i,
  remote: /\b(?:remote|work from home|wfh)\b/i, hybrid: /\bhybrid\b/i,
};

export function singleLabel<K extends string>(text: string, labels: Record<K, RegExp>): K | null {
  if (/\b(?:not|no|non)\b/i.test(text)) return null;
  const found = (Object.keys(labels) as K[]).filter((key) => labels[key].test(text));
  return found.length === 1 ? found[0]! : null;
}

export function parseEducation(text: string) {
  const aliases = {
    '10th': /^(?:10th|class 10|ssc)$/i, '12th': /^(?:12th|class 12|hsc)$/i,
    diploma: /\bdiploma\b/i, graduate: /^(?:graduate|bachelor(?:'s)?|b[. ]?tech|b[. ]?e|bsc|bca|bcom|ba|bba)\.?$/i,
    postgraduate: /^(?:postgraduate|master(?:'s)?|m[. ]?tech|m[. ]?e|msc|mca|mcom|ma|mba)\.?$/i,
    doctorate: /^(?:doctorate|ph[. ]?d)\.?$/i,
  };
  const level = singleLabel(text, aliases);
  return level && EDUCATION_LEVELS.includes(level) ? level : null;
}

export function parseSector(text: string) {
  const value = text.toLowerCase();
  return JOB_SECTORS.find((sector) => sector === value) ?? null;
}
