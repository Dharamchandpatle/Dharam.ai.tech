import type { AiImportCompanyDraft, AiImportItem } from '@jobsetu/shared';
import { companyDraft, companyFieldLabels, type CompanyField, type CompanyNotes } from './company-form-fields';
import { blankJobFields, jobFieldNames, type FieldState, type JobField, type JobFields } from './job-form-draft';
import type { JobCatalog, JobCatalogChoice } from './job-catalog-picker';

const string = (item: AiImportItem, field: string) => {
  const value = item.fields[field];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
};
const list = (item: AiImportItem, field: string) => {
  const value = item.fields[field];
  return Array.isArray(value) ? value.map(String) : [];
};

function state(item: AiImportItem, field: string, hasValue: boolean, requiredField = field): FieldState | undefined {
  if (item.ambiguousFields.includes(field) || item.imageIssues?.some((issue) => issue.field === field) || (!hasValue && Object.hasOwn(item.fields, field))) return 'review';
  if (hasValue) return item.evidence.some((entry) => entry.field === field && entry.verification === 'source_text') ? 'extracted' : 'review';
  return item.missingRequiredFields?.includes(requiredField) ? 'missing' : undefined;
}

const jobProperties: Partial<Record<JobField, string>> = {
  title: 'title', companyId: 'companyName', description: 'description', jobType: 'jobType',
  workMode: 'workMode', sector: 'sector', experienceLevel: 'experienceLevel', categoryId: 'category',
  skillIds: 'skills', locationIds: 'locations', applyEmail: 'applyEmail', applyUrl: 'applyUrl',
  deadline: 'lastDateToApply', deadlineTime: 'deadlineTime', experienceMin: 'experienceMin', experienceMax: 'experienceMax', openings: 'openings',
  salaryMin: 'salaryMin', salaryMax: 'salaryMax', currency: 'salaryCurrency', period: 'salaryPeriod',
  batches: 'batches', educationLevels: 'educationLevels', requirements: 'requirements', responsibilities: 'responsibilities',
  qualifications: 'qualifications', benefits: 'benefits', officialSourceUrl: 'officialSourceUrl',
};
const recruitmentFields = {
  governmentDepartment: 'governmentDepartment', governmentAdvertisementNumber: 'governmentAdvertisementNumber',
  governmentTotalVacancies: 'governmentTotalVacancies', governmentApplicationFee: 'governmentApplicationFee',
  governmentAgeLimit: 'governmentAgeLimit', governmentSelectionProcess: 'governmentSelectionProcess',
  governmentNotificationUrl: 'governmentNotificationUrl',
} as const;

function jobDescription(item: AiImportItem, recruitment: boolean) {
  const description = string(item, 'description');
  const additional = [
    ['Compensation', string(item, 'compensationText')], ['Deadline', string(item, 'deadlineText')],
    ['Eligibility', string(item, 'eligibilityText').length > 500 ? string(item, 'eligibilityText') : ''],
    ['Application instructions', string(item, 'applicationInstructions')], ['Preferred skills', list(item, 'preferredSkills').join(', ')],
    ['Reference number', string(item, 'referenceNumber')], ['Recruitment drive date', string(item, 'driveDate')],
    ['Recruitment drive venue', string(item, 'driveVenue')],
    ['Application opening date', string(item, 'applicationOpeningDate')], ['Examination date', string(item, 'examDate')],
    ['Notification date', string(item, 'notificationDate')],
    ...(!recruitment ? [
    ['Department', string(item, 'governmentDepartment')],
    ['Advertisement number', string(item, 'governmentAdvertisementNumber')], ['Total vacancies', string(item, 'governmentTotalVacancies')],
    ['Application fee', string(item, 'governmentApplicationFee')], ['Age limit', string(item, 'governmentAgeLimit')],
    ['Selection process', list(item, 'governmentSelectionProcess').join(', ')], ['Official notification', string(item, 'governmentNotificationUrl')],
    ] : []),
  ];
  return [description, ...additional.filter(([, value]) => value && !description.includes(value))
    .map(([label, value]) => label + '\n' + value)].filter(Boolean).join('\n\n');
}

export function imageJobProposal(item: AiImportItem, recruitment = false) {
  const values: JobFields = { ...blankJobFields };
  const notes: Partial<Record<JobField, FieldState>> = {};
  const suggestions: Partial<Record<JobCatalog, JobCatalogChoice[]>> = {};
  const properties: Partial<Record<JobField, string>> = { ...jobProperties, ...(recruitment && recruitmentFields) };
  for (const [name, field] of Object.entries(properties)) {
    if (typeof blankJobFields[name as JobField] === 'string') Object.assign(values, { [name]: string(item, field) });
  }
  for (const [catalog, name, field] of [
    ['companies', 'companyId', 'companyName'], ['categories', 'categoryId', 'category'],
    ['skills', 'skillIds', 'skills'], ['locations', 'locationIds', 'locations'],
  ] as const) {
    const matches = item.taxonomyMatches.filter((match) => match.field === field);
    suggestions[catalog] = [...new Map(matches.flatMap((match) => match.candidates).map((candidate) => [candidate.id, candidate])).values()];
    const selections = matches.flatMap(({ selected }) => selected ? [selected.id] : []);
    Object.assign(values, { [name]: catalog === 'skills' || catalog === 'locations' ? selections : selections[0] ?? '' });
  }
  for (const field of ['requirements', 'responsibilities', 'qualifications', 'benefits'] as const) values[field] = list(item, field).join('\n');
  const eligibility = string(item, 'eligibilityText');
  if (eligibility && eligibility.length <= 500 && !values.requirements.includes(eligibility)) values.requirements = [values.requirements, eligibility].filter(Boolean).join('\n');
  values.description = jobDescription(item, recruitment);
  if (recruitment) values.governmentSelectionProcess = list(item, 'governmentSelectionProcess').join('\n');
  const deadlineText = string(item, 'deadlineText');
  const unresolvedTime = !values.deadlineTime && (item.ambiguousFields.includes('deadlineTime')
    || /[\d०-९]\s*(?:am|pm|बजे)|[\d०-९]:[\d०-९]/iu.test(deadlineText));
  if (unresolvedTime) values.deadline = '';
  if (!values.deadline) values.deadlineTime = '';
  values.batches = list(item, 'batches').map(String);
  values.educationLevels = list(item, 'educationLevels');
  if (values.period && values.currency) values.discloseSalary = Boolean(values.salaryMin || values.salaryMax);
  else {
    // Keep exact compensation in the description until its currency and period can be confirmed.
    values.salaryMin = '';
    values.salaryMax = '';
  }
  values.currency ||= blankJobFields.currency;
  values.period ||= blankJobFields.period;
  values.metaTitle = item.seoSuggestions?.metaTitle ?? '';
  values.metaDescription = item.seoSuggestions?.metaDescription ?? '';
  for (const name of jobFieldNames) {
    const field = properties[name];
    if (!field) continue;
    const value = values[name];
    const hasValue = Array.isArray(value) ? value.length > 0 : name === 'currency' || name === 'period' ? Boolean(item.fields[field]) : Boolean(value);
    notes[name] = state(item, field, hasValue, name === 'companyId' ? name : field);
  }
  if (unresolvedTime) {
    notes.deadline = 'review';
    notes.deadlineTime = 'review';
  }
  if (values.metaTitle) notes.metaTitle = 'inferred';
  if (values.metaDescription) notes.metaDescription = 'inferred';
  return { values, notes, suggestions };
}

export function imageCompanyProposal(item: AiImportItem) {
  const values = companyDraft();
  const notes: CompanyNotes = {};
  const fields = ['name', 'type', 'industry', 'headquarters', 'officeLocations', 'foundedYear', 'size',
    'website', 'careersUrl', 'description', 'linkedin', 'twitter', 'officialProfile'] as const;
  for (const field of fields) {
    values[field] = field === 'officeLocations' ? list(item, field).join('\n') : string(item, field);
    const note = state(item, field, Boolean(values[field]));
    notes[field] = note === 'inferred' ? 'review' : note;
  }
  values.metaTitle = item.seoSuggestions?.metaTitle ?? '';
  values.metaDescription = item.seoSuggestions?.metaDescription ?? '';
  if (values.metaTitle) notes.metaTitle = 'inferred';
  if (values.metaDescription) notes.metaDescription = 'inferred';
  for (const field of Object.keys(item.companyDraft ?? {}) as CompanyField[]) {
    const saved = item.companyDraft?.[field] ?? '';
    if (values[field] !== saved) notes[field] = 'manual';
    values[field] = saved;
  }
  return { values, notes };
}

export function editableCompanyDraft(values: AiImportCompanyDraft) {
  return Object.fromEntries((Object.keys(companyFieldLabels) as CompanyField[]).map((name) => [name, values[name]])) as AiImportCompanyDraft;
}
