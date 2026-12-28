import type { JobListItemDTO, SalaryDTO } from '@jobsetu/shared';

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const DAY_MS = 24 * 60 * 60 * 1000;

function lakh(value: number): string {
  const l = value / 100_000;
  return l >= 10 ? l.toFixed(0) : l.toFixed(1).replace(/\.0$/, '');
}

/** "₹3.5–4.5 LPA", "₹20,000–25,000/month", "Not disclosed". */
export function formatSalary(salary: SalaryDTO): string {
  if (!salary.isDisclosed || (salary.min === null && salary.max === null)) return 'Not disclosed';
  const { min, max, period } = salary;

  if (period === 'year' && (max ?? min ?? 0) >= 100_000) {
    const range = min && max && min !== max ? `${lakh(min)}–${lakh(max)}` : lakh((max ?? min)!);
    return `₹${range} LPA`;
  }
  const range =
    min !== null && max !== null && min !== max
      ? `${inr.format(min)}–${inr.format(max)}`
      : inr.format((max ?? min)!);
  const suffix = { year: '/year', month: '/month', hour: '/hr', one_time: ' one-time' }[period];
  return `₹${range}${suffix}`;
}

export function formatExperience(exp: JobListItemDTO['experience']): string {
  if (exp.min === 0 && (exp.max === 0 || exp.max === null)) return 'Fresher';
  if (exp.max === null) return `${exp.min}+ yrs`;
  if (exp.min === exp.max) return `${exp.min} yrs`;
  return `${exp.min}–${exp.max} yrs`;
}

const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });

export function timeAgo(iso: string, now = Date.now()): string {
  const diff = Date.parse(iso) - now;
  const days = Math.round(diff / DAY_MS);
  if (Math.abs(days) >= 1) return rtf.format(days, 'day');
  const hours = Math.round(diff / (60 * 60 * 1000));
  if (Math.abs(hours) >= 1) return rtf.format(hours, 'hour');
  return 'just now';
}

/** Days left including today (deadline is inclusive), or null when there is no deadline. */
export function daysLeft(iso: string | null, now = Date.now()): number | null {
  if (!iso) return null;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const deadline = new Date(iso);
  deadline.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((deadline.getTime() - today.getTime()) / DAY_MS));
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatJobDeadline(iso: string, exact = false): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
    ...(exact ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}),
  });
}

export function formatCount(n: number): string {
  return inr.format(n);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
}
