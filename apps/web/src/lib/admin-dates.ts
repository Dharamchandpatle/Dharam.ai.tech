export const ADMIN_TIME_ZONE = 'Asia/Kolkata';
const DAY_MS = 86_400_000;

export function calendarDay(date: Date, timeZone = ADMIN_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (name: string) => parts.find((part) => part.type === name)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function shiftDays(day: string, count: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}

export const ANALYTICS_RANGES = [
  { label: 'Today', value: 'today' }, { label: 'Yesterday', value: 'yesterday' },
  { label: 'Last 7 days', value: '7' }, { label: 'Last 30 days', value: '30' },
  { label: 'This month', value: 'this-month' }, { label: 'Previous month', value: 'previous-month' },
  { label: 'Last 90 days', value: '90' }, { label: 'Custom range', value: 'custom' },
] as const;

export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number]['value'];
type DateRange = { from: string; to: string };

export function analyticsRange(range: AnalyticsRange, today: string, custom: DateRange | null = null): DateRange {
  if (range === 'custom' && custom) return custom;
  if (range === 'today') return { from: today, to: today };
  if (range === 'yesterday') {
    const yesterday = shiftDays(today, -1);
    return { from: yesterday, to: yesterday };
  }
  const monthStart = today.slice(0, 7) + '-01';
  if (range === 'this-month') return { from: monthStart, to: today };
  if (range === 'previous-month') {
    const to = shiftDays(monthStart, -1);
    return { from: to.slice(0, 7) + '-01', to };
  }
  return { from: shiftDays(today, 1 - Number(range === 'custom' ? 30 : range)), to: today };
}

/** Find the first UTC instant on a local date, including dates that begin with a DST offset change. */
function localDayStart(day: string, timeZone: string) {
  const midnight = Date.parse(`${day}T00:00:00Z`);
  let before = midnight - DAY_MS;
  let after = midnight + DAY_MS;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (calendarDay(new Date(middle), timeZone) < day) before = middle;
    else after = middle;
  }
  return after;
}

export function auditDateBounds(from: string, to: string, timeZone: string) {
  return {
    from: from ? new Date(localDayStart(from, timeZone)).toISOString() : undefined,
    to: to ? new Date(localDayStart(shiftDays(to, 1), timeZone) - 1).toISOString() : undefined,
  };
}

export function auditTimestamp(utc: string, timeZone: string) {
  return new Date(utc).toLocaleString('en-IN', {
    timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23', timeZoneName: 'short',
  });
}
