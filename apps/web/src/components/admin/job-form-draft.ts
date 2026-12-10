import { EXPERIENCE_LEVELS, JOB_SECTORS, JOB_TYPES, WORK_MODES } from '@jobsetu/shared';
import type { AiJobResult } from '@/services/admin-ai.service';

export const blankJobFields = {
  title: '', companyId: '', description: '', jobType: '', workMode: '', experienceLevel: '', sector: '', categoryId: '',
  locationIds: [] as string[], skillIds: [] as string[], applyUrl: '', applyEmail: '', deadline: '', deadlineTime: '',
  slug: '', experienceMin: '0', experienceMax: '', openings: '', batches: '', officialSourceUrl: '',
  salaryMin: '', salaryMax: '', currency: 'INR', period: 'year', discloseSalary: false, educationLevels: [] as string[],
  responsibilities: '', requirements: '', qualifications: '', benefits: '', metaTitle: '', metaDescription: '', socialImage: '',
  governmentDepartment: '', governmentAdvertisementNumber: '', governmentTotalVacancies: '', governmentApplicationFee: '',
  governmentAgeLimit: '', governmentSelectionProcess: '', governmentNotificationUrl: '',
};
export type JobFields = typeof blankJobFields;
export type JobField = keyof JobFields;
export type FieldState = 'extracted' | 'inferred' | 'review' | 'missing' | 'manual';
export const jobFieldNames = Object.keys(blankJobFields) as JobField[];

export const jobFieldLabels: Record<JobField, string> = {
  title: 'Job title', companyId: 'Company', description: 'Description', jobType: 'Job type', workMode: 'Work mode',
  experienceLevel: 'Experience level', sector: 'Sector', categoryId: 'Category', locationIds: 'Locations', skillIds: 'Skills',
  applyUrl: 'Application URL', applyEmail: 'Application email', deadline: 'Application deadline', deadlineTime: 'Application deadline time', slug: 'URL slug',
  experienceMin: 'Minimum experience', experienceMax: 'Maximum experience', openings: 'Openings', batches: 'Graduation batches',
  officialSourceUrl: 'Official source URL', salaryMin: 'Minimum salary', salaryMax: 'Maximum salary', currency: 'Currency',
  period: 'Pay period', discloseSalary: 'Display salary', educationLevels: 'Degree eligibility', responsibilities: 'Responsibilities',
  requirements: 'Required qualifications', qualifications: 'Degree names', benefits: 'Benefits',
  metaTitle: 'SEO title', metaDescription: 'SEO description', socialImage: 'Social sharing image',
  governmentDepartment: 'Recruiting department', governmentAdvertisementNumber: 'Notification number',
  governmentTotalVacancies: 'Notification vacancies for this post', governmentApplicationFee: 'Application fee',
  governmentAgeLimit: 'Age criteria', governmentSelectionProcess: 'Selection process', governmentNotificationUrl: 'Official notification URL',
};

export function initialJobFields(smartImport: boolean): JobFields {
  return smartImport ? { ...blankJobFields } : {
    ...blankJobFields, jobType: JOB_TYPES[0], workMode: WORK_MODES[0], experienceLevel: EXPERIENCE_LEVELS[0], sector: JOB_SECTORS[0],
  };
}

export function readJobFields(form: HTMLFormElement): JobFields {
  const data = new FormData(form);
  return Object.fromEntries(jobFieldNames.map((key) => {
    const fallback = blankJobFields[key];
    return [key, Array.isArray(fallback) ? data.getAll(key).map(String) : typeof fallback === 'boolean' ? data.has(key) : String(data.get(key) ?? fallback)];
  })) as JobFields;
}

export function fieldsToFormData(fields: JobFields): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) value.forEach((item) => data.append(name, item));
    else if (value === true) data.append(name, 'on');
    else if (typeof value === 'string') data.append(name, value);
  }
  return data;
}

export function importerFields(result: AiJobResult) {
  const { form, seo, fields } = result;
  const lineText = (values?: string[]) => values?.join('\n');
  const number = (value?: number | null) => value == null ? undefined : String(value);
  const deadline = form.lastDateToApply && new Date(Date.parse(form.lastDateToApply) + 330 * 60_000).toISOString();
  const deadlineTime = deadline ? deadline.slice(11, 23).replace(/\.000$/, '') : undefined;
  const factKeys: Partial<Record<JobField, string>> = {
    companyId: 'companyName', categoryId: 'category', locationIds: 'locations', skillIds: 'skills',
    deadline: 'lastDateToApply', deadlineTime: 'lastDateToApply',
    salaryMin: 'salary', salaryMax: 'salary', currency: 'salary', period: 'salary', discloseSalary: 'salary',
    experienceMin: 'experience', experienceMax: 'experience', requirements: 'eligibilityCriteria',
  };
  const values: Partial<JobFields> = {
    title: form.title, companyId: form.companyId, description: form.description, jobType: form.jobType, workMode: form.workMode,
    experienceLevel: form.experienceLevel, sector: form.sector, categoryId: form.categoryId ?? undefined,
    locationIds: form.locationIds, skillIds: form.skillIds, applyUrl: form.applyUrl ?? undefined, applyEmail: form.applyEmail ?? undefined,
    deadline: deadline ? deadline.slice(0, 10) : undefined,
    deadlineTime: deadlineTime === '23:59:59.999' ? '' : deadlineTime,
    slug: seo?.slug ?? undefined, experienceMin: number(form.experience?.min), experienceMax: number(form.experience?.max),
    openings: number(form.openings), batches: form.batches?.join(', '), officialSourceUrl: form.officialSourceUrl ?? undefined,
    salaryMin: number(form.salary?.min), salaryMax: number(form.salary?.max), currency: form.salary?.currency,
    period: form.salary?.period, discloseSalary: form.salary?.isDisclosed, educationLevels: form.educationLevels,
    responsibilities: lineText(form.responsibilities), requirements: lineText(form.requirements),
    qualifications: lineText(form.qualifications), benefits: lineText(form.benefits),
    metaTitle: seo?.metaTitle, metaDescription: seo?.metaDescription,
  };
  const populated = Object.fromEntries(Object.entries(values).filter(([key, value]) =>
    value !== undefined && (value !== '' || key === 'deadlineTime') && (!Array.isArray(value) || value.length > 0))) as Partial<JobFields>;
  const notes: Partial<Record<JobField, FieldState>> = {};
  for (const key of jobFieldNames) {
    const field = fields[factKeys[key] ?? key];
    if (result.completeness.missingRequired.includes(key)) notes[key] = 'missing';
    if (field?.needsReview) notes[key] = 'review';
    if (populated[key] !== undefined) {
      notes[key] ??= field?.status === 'manually_edited' ? 'manual'
        : field?.status === 'inferred' || !field || ['slug', 'metaTitle', 'metaDescription'].includes(key) ? 'inferred' : 'extracted';
    }
  }
  const needsMatchReview = (match: AiJobResult['matches']['company']) => match.status === 'ambiguous' || match.status === 'possible';
  if (needsMatchReview(result.matches.company)) notes.companyId = 'review';
  if (needsMatchReview(result.matches.category)) notes.categoryId = 'review';
  if (result.matches.locations.some(needsMatchReview)) notes.locationIds = 'review';
  if (result.matches.skills.some(needsMatchReview)) notes.skillIds = 'review';
  return { values: populated, notes };
}
