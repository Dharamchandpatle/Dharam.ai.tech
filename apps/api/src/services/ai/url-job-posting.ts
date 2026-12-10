import type { AiImportItem, AiImportJobAvailability } from '@jobsetu/shared';
import { groundItem } from './universal-extraction';
import { jsonRecord, schemaDescription, schemaType, valuesOf, visibleHttpLink, type UrlMarkup } from './url-content';

const closed = /^(?:this (?:job|role|position|vacancy|posting|listing|opportunity) (?:is (?:closed|no longer (?:available|open|accepting applications))|has (?:closed|expired|been (?:filled|withdrawn)))|(?:applications|recruitment) (?:are |is |have )?(?:now )?(?:closed|no longer (?:open|accepted))|(?:job|position|vacancy) (?:closed|expired|filled)|no longer accepting applications)\b/i;
const open = /^(?:applications (?:are |now )?open|(?:this )?(?:job|position|vacancy) is open|now accepting applications)\b/i;
const calendarDay = /^\d{4}-\d{2}-\d{2}$/;
const timestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/i;

function validDay(value: string) {
  const time = Date.parse(value + 'T00:00:00Z');
  return calendarDay.test(value) && Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}

export function closedNotice(text: string) {
  return text.split('\n').map((line) => line.trim()).find((line) => closed.test(line) && line.length <= 500);
}

function availability(item: AiImportItem, now: Date): AiImportJobAvailability {
  const status = item.fields.availabilityText;
  if (typeof status === 'string' && closed.test(status)) return { status: 'closed', evidence: status };
  const validity = item.fields.validThrough ?? item.fields.lastDateToApply;
  if (typeof validity === 'string') {
    const timed = timestamp.exec(validity);
    const day = timed?.[1] ?? validity;
    if (validDay(day)) {
      // Date-only and zone-less values remain eligible throughout the named day in every time zone.
      const expires = timed?.[2] ? Date.parse(validity) : Date.parse(day + 'T23:59:59.999Z') + 12 * 3600_000;
      if (expires < now.getTime()) return { status: 'expired', evidence: validity };
    }
  }
  return typeof status === 'string' && open.test(status) ? { status: 'open', evidence: status } : { status: 'unknown' };
}

export function annotateUrlJob(item: AiImportItem, now = new Date()) {
  item.jobAvailability = availability(item, now);
  if (typeof item.fields.jobDetailUrl === 'string') item.jobDetailUrl = item.fields.jobDetailUrl;
  return item;
}

function explicitActionLinks(posting: Record<string, unknown>, address: string) {
  const actions = valuesOf(posting.potentialAction).flatMap((value) => {
    const action = jsonRecord(value);
    if (!action || !schemaType(action['@type'], 'ApplyAction')) return [];
    return valuesOf(action.target).map((target) => typeof target === 'string' ? target : jsonRecord(target)?.urlTemplate);
  });
  return [...new Set([...valuesOf(posting.applicationUrl), ...valuesOf(posting.applyUrl), ...actions]
    .flatMap((value) => {
      const link = typeof value === 'string' && visibleHttpLink(value, address);
      return link ? [link] : [];
    }))];
}

export function jobsFromUrlMarkup(markup: UrlMarkup, address: string, limit: number, now = new Date()) {
  const items: AiImportItem[] = [];
  const seen = new Set<string>();
  const single = markup.postings.length === 1;
  for (const posting of markup.postings) {
    const organization = jsonRecord(posting.hiringOrganization);
    const title = typeof posting.title === 'string' ? posting.title : typeof posting.name === 'string' ? posting.name : '';
    const description = typeof posting.description === 'string' ? schemaDescription(posting.description, 1600) : '';
    if (!title.trim() || !description || typeof organization?.name !== 'string' || !organization.name.trim()) continue;
    const facts: { field: string; verbatim: string; quote: string; page: null }[] = [];
    const add = (field: string, label: string, candidate: unknown) => {
      if (facts.length >= 50 || typeof candidate !== 'string' && typeof candidate !== 'number') return;
      const verbatim = String(candidate).trim();
      if (verbatim.length && verbatim.length <= 1600) facts.push({ field, verbatim, quote: label + ': ' + verbatim, page: null });
    };
    add('title', 'JobPosting title', title);
    add('description', 'JobPosting description', description);
    add('companyName', 'JobPosting hiringOrganization.name', organization.name);
    add('referenceNumber', 'JobPosting identifier', jsonRecord(posting.identifier)?.value ?? posting.identifier);
    if (typeof posting.datePosted === 'string' && validDay(posting.datePosted)) add('postedAt', 'JobPosting datePosted', posting.datePosted);
    if (typeof posting.validThrough === 'string' && validDay(timestamp.exec(posting.validThrough)?.[1] ?? posting.validThrough)) {
      add('validThrough', 'JobPosting validThrough', posting.validThrough);
    }
    const detail = typeof posting.url === 'string' ? visibleHttpLink(posting.url, address) : null;
    add('jobDetailUrl', 'JobPosting url', detail);
    const applications = explicitActionLinks(posting, address);
    const applyLinks = applications.length ? applications : single && !markup.truncated ? markup.applyLinks : [];
    for (const link of applyLinks.slice(0, 3)) add('applyUrl', applications.length ? 'JobPosting application destination' : 'Page application link', link);
    for (const employment of valuesOf(posting.employmentType)) {
      const jobType = employment === 'CONTRACTOR' ? 'contract' : employment;
      if (jobType === employment) add('jobType', 'JobPosting employmentType', employment);
      else facts.push({ field: 'jobType', verbatim: 'contract', quote: 'JobPosting employmentType: CONTRACTOR (contract)', page: null });
    }
    if (posting.jobLocationType === 'TELECOMMUTE') {
      facts.push({ field: 'workMode', verbatim: 'remote', quote: 'JobPosting jobLocationType: TELECOMMUTE (remote)', page: null });
    }
    for (const place of valuesOf(posting.jobLocation).slice(0, 12)) {
      const postal = jsonRecord(jsonRecord(place)?.address);
      add('locations', 'JobPosting jobLocation', postal?.addressLocality ?? postal?.addressRegion ?? postal?.addressCountry);
    }
    for (const [field, property] of [['qualifications', 'qualifications'], ['responsibilities', 'responsibilities'], ['requirements', 'experienceRequirements'], ['benefits', 'jobBenefits'], ['skills', 'skills']] as const) {
      for (const value of valuesOf(posting[property]).slice(0, 8)) {
        if (typeof value === 'string') add(field, 'JobPosting ' + property, schemaDescription(value, field === 'skills' ? 100 : 200));
      }
    }
    add('openings', 'JobPosting totalJobOpenings', posting.totalJobOpenings);
    const salary = jsonRecord(posting.baseSalary);
    const amount = jsonRecord(salary?.value);
    if (amount) {
      add('salaryMin', 'JobPosting baseSalary minimum or fixed value', amount.minValue ?? amount.value);
      add('salaryMax', 'JobPosting baseSalary maximum or fixed value', amount.maxValue ?? amount.value);
      add('salaryCurrency', 'JobPosting baseSalary currency', salary?.currency);
      add('salaryPeriod', 'JobPosting baseSalary unitText', amount.unitText);
    }
    const notice = single ? closedNotice(markup.text) : undefined;
    if (notice) facts.push({ field: 'availabilityText', verbatim: notice, quote: notice, page: null });
    const item = groundItem('job', { facts, ambiguousFields: applyLinks.length > 1 ? ['applyUrl'] : [] }, {
      source: { kind: 'url', url: address, text: facts.map(({ quote }) => quote).join('\n') },
      locator: address, web: { applyLinks },
    });
    if (!item?.fields.title || !item.fields.companyName || !item.fields.description) continue;
    const key = JSON.stringify(item.fields);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(annotateUrlJob(item, now));
    if (items.length > limit) break;
  }
  return { items: items.slice(0, limit), more: items.length > limit };
}
