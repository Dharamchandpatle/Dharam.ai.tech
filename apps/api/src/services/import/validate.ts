import type { ImportField } from '@jobsetu/shared';
import { jobDeadlinePassed } from '../../repositories/job.repository';
import {
  applicationUrlKey,
  cityKey,
  cleanText,
  companyKey,
  displayCity,
  displayCompanyName,
  displayTitle,
  normalizeExperience,
  normalizeJobType,
  normalizeWorkMode,
  parseDeadline,
  parseSalaryUnit,
  parseSkills,
  salaryToAnnual,
  sourceIdentifierOf,
  titleKey,
  type ExperienceLevel,
  type JobTypeValue,
  type WorkModeValue,
} from './normalize';

export interface Issue {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

/** A normalised, validated listing candidate. Everything here is either checked or explicitly null. */
export interface Candidate {
  sourceIdentifier: string | null;
  title: string;
  companyName: string;
  companyKey: string;
  titleKey: string;
  description: string;
  city: string;
  cityKey: string;
  jobType: JobTypeValue | null;
  workMode: WorkModeValue | null;
  experienceLevel: ExperienceLevel | null;
  experienceMin: number | null;
  experienceMax: number | null;
  salaryDisclosed: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  skills: string[];
  applyUrl: string | null;
  urlKey: string | null;
  applyEmail: string | null;
  deadline: string | null;
  deadlineStatus: 'set' | 'unknown';
  qualifications: string | null;
  batch: number | null;
  openings: number | null;
}

export interface Defaults {
  jobType?: string;
  workMode?: string;
  experienceLevel?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Builds a candidate from one mapped source row. `raw` is keyed by canonical field name, and each value is the text the
 * source gave. Missing required data is an error. A missing deadline is a warning, never an expiry.
 */
export function buildCandidate(raw: Partial<Record<ImportField, string>>, defaults: Defaults = {}, now = new Date()): { candidate: Candidate; issues: Issue[] } {
  const issues: Issue[] = [];
  const err = (field: string, message: string) => issues.push({ field, message, severity: 'error' });
  const warn = (field: string, message: string) => issues.push({ field, message, severity: 'warning' });
  const get = (k: ImportField) => cleanText(raw[k]);

  const sourceIdentifier = sourceIdentifierOf(raw.sourceIdentifier);
  if (!sourceIdentifier) err('sourceIdentifier', 'The source gave no identifier for this row, so it cannot be tracked or updated.');

  const title = displayTitle(get('title'));
  if (title.length < 3) err('title', 'The job title is missing or shorter than 3 characters.');
  if (title.length > 150) err('title', 'The job title is longer than 150 characters.');

  const companyName = displayCompanyName(get('companyName'));
  if (!companyName) err('companyName', 'The company name is missing.');

  const description = get('description');
  if (description.length < 30) err('description', 'The description is missing or shorter than 30 characters.');

  const jobTypeRaw = get('jobType');
  let jobType = normalizeJobType(jobTypeRaw);
  if (jobTypeRaw && !jobType) err('jobType', `Unknown employment type "${jobTypeRaw}".`);
  if (!jobTypeRaw) jobType = normalizeJobType(defaults.jobType);
  if (!jobType) err('jobType', 'No employment type, and no default is configured for this source.');

  const workModeRaw = get('workMode');
  let workMode = normalizeWorkMode(workModeRaw);
  if (workModeRaw && !workMode) warn('workMode', `Unknown work mode "${workModeRaw}". The default for this source is used.`);
  if (!workMode) workMode = normalizeWorkMode(defaults.workMode);
  if (!workMode) err('workMode', 'No work mode, and no default is configured for this source.');

  const experienceRaw = get('experienceLevel');
  const experience = normalizeExperience(experienceRaw);
  let experienceLevel: ExperienceLevel | null = experience?.level ?? null;
  let experienceMin = experience?.min ?? null;
  const experienceMax = experience?.max ?? null;
  if (experienceRaw && !experience) warn('experienceLevel', `Could not read the experience "${experienceRaw}".`);
  if (!experienceLevel && defaults.experienceLevel && ['fresher', 'entry', 'mid', 'senior', 'lead'].includes(defaults.experienceLevel)) {
    experienceLevel = defaults.experienceLevel as ExperienceLevel;
    experienceMin ??= 0;
  }
  if (!experienceLevel) err('experienceLevel', 'No readable experience level, and no default is configured for this source.');

  // Salary is annualised only when the unit is known. An amount with no unit is an error, not a guess.
  const salaryMinRaw = get('salaryMin');
  const salaryUnitRaw = get('salaryUnit');
  const unit = parseSalaryUnit(salaryUnitRaw);
  let salaryMin: number | null = null;
  let salaryMax: number | null = null;
  if (salaryMinRaw) {
    if (!unit) err('salaryUnit', 'A salary amount is given without a readable unit (year, month, hour…). It cannot be annualised.');
    salaryMin = salaryToAnnual(salaryMinRaw, unit);
    if (salaryMin === null && unit) err('salaryMin', `The salary "${salaryMinRaw}" is not a number.`);
    const maxRaw = get('salaryMax');
    if (maxRaw) {
      salaryMax = salaryToAnnual(maxRaw, unit);
      if (salaryMax === null && unit) err('salaryMax', `The maximum salary "${maxRaw}" is not a number.`);
      if (salaryMin !== null && salaryMax !== null && salaryMax < salaryMin) err('salaryMax', 'The maximum salary is below the minimum.');
    } else {
      salaryMax = salaryMin;
    }
  }
  const salaryDisclosed = salaryMin !== null;

  const applyUrlRaw = get('applyUrl');
  const applyEmailRaw = get('applyEmail').toLowerCase();
  let applyUrl: string | null = null;
  let urlKey: string | null = null;
  if (applyUrlRaw) {
    if (!/^https:\/\//i.test(applyUrlRaw)) {
      err('applyUrl', 'The application link must start with https://. Links without it are not accepted.');
    } else {
      urlKey = applicationUrlKey(applyUrlRaw);
      if (!urlKey) err('applyUrl', 'The application link is not a valid URL.');
      else applyUrl = applyUrlRaw;
    }
  }
  const applyEmail = applyEmailRaw && EMAIL.test(applyEmailRaw) ? applyEmailRaw : null;
  if (applyEmailRaw && !applyEmail) err('applyEmail', 'The application email address is not valid.');
  if (!applyUrl && !applyEmail && !applyUrlRaw && !applyEmailRaw) {
    err('applyUrl', 'Neither an official application link nor an application email is given. A listing needs a way to apply.');
  }

  // Deadline: unknown is kept as unknown. Only a readable date in the past makes the record unpublishable.
  const deadlineRaw = get('deadline');
  let deadline: string | null = null;
  let deadlineStatus: 'set' | 'unknown' = 'unknown';
  const parsed = parseDeadline(deadlineRaw);
  if (parsed.status === 'invalid') err('deadline', `Could not read the deadline "${deadlineRaw}". Use YYYY-MM-DD or DD/MM/YYYY.`);
  if (parsed.status === 'ok') {
    if (jobDeadlinePassed(parsed.date, true, now)) {
      err('deadline', 'The application deadline has already passed, so this listing cannot be published as open.');
    }
    deadline = parsed.date.toISOString();
    deadlineStatus = 'set';
  }
  if (parsed.status === 'empty') warn('deadline', 'No application deadline is given. The listing is kept, and it is not treated as expired.');

  const city = displayCity(get('city'));
  if (!city) warn('city', 'No city is given. The listing can be reviewed, but it will not appear in city searches.');

  const skills = parseSkills(get('skills'));
  const batchRaw = get('batch');
  const batch = batchRaw ? Number(batchRaw) : null;
  if (batchRaw && (!Number.isInteger(batch) || batch! < 2000 || batch! > 2100)) warn('batch', `The batch year "${batchRaw}" is not a year between 2000 and 2100.`);
  const openingsRaw = get('openings');
  const openings = openingsRaw ? Number(openingsRaw) : null;
  if (openingsRaw && (!Number.isInteger(openings) || openings! < 1)) warn('openings', `The number of openings "${openingsRaw}" is not a whole number.`);

  const candidate: Candidate = {
    sourceIdentifier,
    title,
    companyName,
    companyKey: companyKey(companyName),
    titleKey: titleKey(title),
    description,
    city,
    cityKey: cityKey(city),
    jobType,
    workMode,
    experienceLevel,
    experienceMin,
    experienceMax,
    salaryDisclosed,
    salaryMin,
    salaryMax,
    skills,
    applyUrl,
    urlKey,
    applyEmail,
    deadline,
    deadlineStatus,
    qualifications: get('qualifications') || null,
    batch: batch !== null && Number.isInteger(batch) && batch >= 2000 && batch <= 2100 ? batch : null,
    openings: openings !== null && Number.isInteger(openings) && openings >= 1 ? openings : null,
  };
  return { candidate, issues };
}

/** True when the candidate has no error. Warnings never block approval. */
export function isPublishable(issues: Issue[]): boolean {
  return !issues.some((i) => i.severity === 'error');
}
