import { adminJobCreateSchema, ERROR_CODES, hasPermission, type AdminJobCreateInput } from '@jobsetu/shared';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AiJobExtraction, Company, Job, SlugRedirect } from '../../models';
import { ApiError } from '../../utils/api-error';
import { slugify } from '../../utils/strings';
import { cleanText, companyKey } from '../import/normalize';
import { recordAudit, type AuditEntry } from '../audit.service';
import { assertJobSlugAvailable } from '../seo/redirects';
import { aiService } from './ai.service';
import { catalogMatch, findJobExtractionDuplicates, matchNamed, matchPlaces, type SourcePlace } from './job-extraction-catalog';
import {
  experienceLevelFromMinimum, findQuote, jobTypeLabels, parseCompensation, parseEducation, parseJobDate,
  parseJobExperience, parseSector, prepareHiringSource, singleLabel, workModeLabels,
} from './job-extraction-normalize';
import { jobQuoteInstructions, jobQuoteJsonSchema, jobQuoteSchema, safeJobLink, type JobExtractionInput, type QuoteField } from './job-extraction.schema';

type Status = 'extracted' | 'inferred' | 'missing' | 'manually_edited';
interface Field<T> { value: T; status: Status; evidence: string[]; needsReview: boolean }
interface Warning { field: string; code: string; message: string }
interface Actor { staffId: string; permissions: readonly string[] | undefined }

function fact<T>(value: T, quotes: string[] = [], needsReview = false, status?: Status): Field<T> {
  const missing = value === null || (Array.isArray(value) && !value.length);
  return { value, status: status ?? (missing ? 'missing' : 'extracted'), evidence: quotes.map((quote) => quote.slice(0, 240)), needsReview };
}

const draftRequired = Object.entries(adminJobCreateSchema.shape).filter(([, schema]) => !schema.isOptional())
  .map(([field]) => field as keyof typeof adminJobCreateSchema.shape);
const draftPreviewSchema = adminJobCreateSchema.partial().strict();
const experienceLabels = {
  fresher: /\b(?:freshers?|no experience required)\b/i, entry: /\bentry[- ]level\b/i,
  mid: /\bmid[- ]level\b/i, senior: /\bsenior\b/i, lead: /\b(?:lead|principal)\b/i,
};

function hasSourceLabel(text: string, lines: string[], marker: RegExp) {
  return lines.some((line, index) => {
    const clean = cleanText(line);
    const at = clean.indexOf(text);
    if (at === -1) return false;
    const prefix = clean.slice(0, at).replace(/https?:\/\/\S+/gi, '');
    return marker.test(prefix.slice(-120)) || marker.test(text)
      || (!prefix.replace(/[\s\-*•]/g, '') && marker.test(lines[index - 1] ?? ''));
  });
}

function completeNumericContext(text: string, lines: string[], date = false) {
  const rangeEnd = /^\s*(?:[-–—]|to\b)\s*(?:(?:INR|USD|EUR|GBP|CAD|AUD|SGD|AED|JPY|CNY|NZD|CHF|HKD|ZAR|PKR|BDT)\s*)?[$₹€£]?\s*\d/i;
  return !lines.some((line) => {
    const clean = cleanText(line);
    const start = clean.indexOf(text);
    if (start < 0) return false;
    const before = clean.slice(0, start);
    const after = clean.slice(start + text.length);
    return rangeEnd.test(after) || /\d\s*(?:[a-z]+\s*)?(?:[-–—]|\bto)\s*$/i.test(before)
      || (date && /^(?:\s*(?:at\s+)?\d{1,2}:\d{2}|T\d{2}:\d{2})/i.test(after));
  });
}

function markedApplicationUrl(text: string, lines: string[]) {
  const marker = /\b(?:apply(?:\s+(?:here|now|online|at|link))?|application\s+(?:link|url|portal|form)|submit\s+(?:your\s+)?application)\b/i;
  // Inspect labels around the link only. A path containing "apply" is not itself a source label.
  const index = lines.findIndex((line, i) => {
    const at = line.indexOf(text);
    if (at < 0) return false;
    const prefix = line.slice(0, at).replace(/https?:\/\/\S+/gi, '');
    return marker.test(prefix) || (!prefix.replace(/[\s\-*•]/g, '') && marker.test(lines[i - 1] ?? ''));
  });
  return index >= 0 ? safeJobLink(text) : null;
}

async function matchAlternatives(kind: 'company' | 'category', evidence: string[]) {
  const options = await Promise.all(evidence.map((quote) => matchNamed(kind, quote)));
  const entries = [...new Map(options.flatMap((option) => option.candidates.map((row) => [row.id, row] as const))).values()];
  const match = catalogMatch(evidence.join(' / '), [], entries);
  return evidence.length > 1 ? { ...match, status: 'ambiguous' as const } : match;
}

function parseBatches(text: string): number[] {
  const range = /\b(20\d\d|2100)\s*(?:[-–—]|to)\s*(20\d\d|2100)\b/i.exec(text);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return max >= min && max - min <= 10 ? Array.from({ length: max - min + 1 }, (_, index) => min + index) : [];
  }
  return (text.match(/\b(?:20\d\d|2100)\b/g) ?? []).map(Number);
}

async function suggestSeo(title: string | null, company: string | null, existingJobId?: string) {
  if (!title) return null;
  const label = company ? title + ' at ' + company : title;
  const base = slugify(label);
  let slug: string | null = null;
  if (base) {
    const options = [base, base.slice(0, 110).replace(/-$/, '') + '-job'];
    const [jobs, redirects] = await Promise.all([
      Job.find({ slug: { $in: options }, ...(existingJobId && { _id: { $ne: existingJobId } }) }).distinct('slug'),
      SlugRedirect.find({ entityType: 'job', fromSlug: { $in: options } }).distinct('fromSlug'),
    ]);
    slug = options.find((option) => {
      if (jobs.includes(option) || redirects.includes(option)) return false;
      try { assertJobSlugAvailable(option); return true; } catch { return false; }
    }) ?? null;
  }
  return { metaTitle: label.slice(0, 70).trimEnd(), metaDescription: ('See the ' + label + ' listing and application details.').slice(0, 170).trimEnd(), slug };
}

export async function extractAiJob(actor: Actor, input: JobExtractionInput, context?: AuditEntry['context']) {
  const can = (permission: string) => hasPermission(actor.permissions, permission);
  if (!can('ai:extract_job') || (input.existingJobId ? !can('job:read') || !can('job:update') : !can('job:create'))) {
    throw ApiError.forbidden();
  }
  if (input.includeSeo && !hasPermission(actor.permissions, 'ai:generate_seo')) throw ApiError.forbidden();
  if (input.includeSeo && !env.AI_SEO_GENERATION_ENABLED) {
    throw new ApiError(503, ERROR_CODES.AI_DISABLED, 'AI SEO suggestions are disabled on this server.');
  }
  if (input.text.length > env.AI_MAX_INPUT_CHARS) {
    throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'AI source text exceeds the configured character limit.');
  }
  const [existing, pinned] = await Promise.all([
    input.existingJobId ? Job.findById(input.existingJobId).select('title company companyName jobType workMode experienceLevel description applyUrl category locations skills preferredSkills status slug').lean() : null,
    input.companyId ? Company.findById(input.companyId).select('name slug industry type').lean() : null,
  ]);
  if (input.existingJobId && !existing) throw ApiError.notFound('Job');
  if (input.companyId && !pinned) throw ApiError.notFound('Company');
  const prepared = prepareHiringSource(input.text);
  if (!prepared.source.trim() || !cleanText(prepared.source.replace(/\[(?:email|phone) redacted\]/g, ''))) {
    throw ApiError.badRequest('Paste the hiring details without instruction-only or contact-only text.');
  }

  const warnings: Warning[] = [];
  const warn = (field: string, code: string, message: string) => warnings.push({ field, code, message });
  if (prepared.ignoredLines) warn('text', 'instruction_like_text_removed', 'Review the source. Instruction-like lines were excluded from extraction.');
  if (prepared.removedMarkup) warn('text', 'executable_markup_removed', 'Active markup was removed before extraction.');
  let provider: string | undefined;
  let model: string | undefined;
  const saveHistory = async (summary: { status: string; companyId?: string; completenessPercent?: number; duplicateCount?: number }) => {
    const metadata = { existingJobId: input.existingJobId, sourceChars: input.text.length,
      hasSourceUrl: Boolean(input.sourceUrl), provider, model, warningCodes: [...new Set(warnings.map((item) => item.code))], ...summary };
    let id: string | null = null;
    try {
      const record = await AiJobExtraction.create({ at: new Date(), staffId: actor.staffId, ...metadata });
      id = String(record._id);
    } catch {
      logger.warn({ status: summary.status }, 'Could not persist AI job extraction history');
    }
    await recordAudit({ actor: { kind: 'Admin', id: actor.staffId }, action: 'ai.job_extract',
      resource: { type: 'AiJobExtraction', id }, metadata, result: summary.status === 'success' ? 'success' : 'failure', context });
    return id;
  };

  try {
    const result = await aiService.generate(actor, {
      operation: 'job_extraction', instructions: jobQuoteInstructions, sourceText: prepared.source,
      jsonSchema: jobQuoteJsonSchema, schema: jobQuoteSchema,
    });
    ({ provider, model } = result);
    const source = cleanText(prepared.source);
    const lines = prepared.source.split(/\r?\n/);
    const audited = (name: QuoteField) => {
      const given = result.data[name];
      const checked = given.map((quote) => findQuote(source, quote));
      const verified = [...new Set(checked.filter((quote): quote is string => quote !== null))];
      const needsReview = checked.includes(null);
      if (needsReview) warn(name, 'unverified_evidence', 'The provider returned a quote that did not match the supplied post.');
      return { verified, needsReview };
    };
    function scalar<T = string>(name: QuoteField, normalize: (quote: string) => T | null = (quote) => quote as T): Field<T | null> {
      const { verified, needsReview } = audited(name);
      if (verified.length > 1) {
        warn(name, 'ambiguous_field', 'The source gave multiple values. Choose the intended value.');
        return fact(null, verified, true);
      }
      const value = verified[0] ? normalize(verified[0]) : null;
      if (verified.length && value === null) warn(name, 'unsupported_or_unclear_value', 'The source value needs clarification before it can be used.');
      return fact(value, verified, needsReview || (verified.length > 0 && value === null));
    }
    function list<T = string>(name: QuoteField, normalize: (quote: string) => T[] = (quote) => [quote as T], limit = 30): Field<T[]> {
      const { verified, needsReview } = audited(name);
      const groups = verified.map(normalize);
      const values = [...new Set(groups.flat())];
      const incomplete = groups.some((group) => !group.length) || values.length > limit;
      if (incomplete) warn(name, 'unsupported_or_unclear_value', 'Some values need review or exceed the form limit.');
      return fact(values.slice(0, limit), verified, needsReview || incomplete);
    }
    function narrative(name: 'description' | 'aboutCompany') {
      const { verified, needsReview } = audited(name);
      const originals = new Map(result.data[name].filter((quote) => prepared.source.includes(quote)).map((quote) => [cleanText(quote), quote]));
      const value = verified.sort((a, b) => source.indexOf(a) - source.indexOf(b)).map((quote) => originals.get(quote) ?? quote).join('\n\n');
      const overflow = value.length > (name === 'description' ? 20_000 : 5000);
      if (overflow) warn(name, 'over_form_limit', 'The selected text exceeds the field length limit.');
      return fact(overflow ? null : value || null, verified, needsReview || overflow);
    }
    function compensation(name: 'salary' | 'stipend') {
      const marker = name === 'stipend' ? /\bstipend\b/i : /\b(?:salary|compensation|pay|ctc|package)\b/i;
      const field = scalar(name, (text) => hasSourceLabel(text, lines, marker) && completeNumericContext(text, lines) ? parseCompensation(text) : null);
      if (field.value && field.value.min === null && field.value.max === null) {
        warn(name, 'ambiguous_compensation', 'Pay is unclear. Confirm a currency, period and amount or range.');
        return fact(null, field.evidence, true);
      }
      if (field.value && (!field.value.currency || !field.value.period)) {
        warn(name, 'incomplete_compensation', 'Confirm the missing currency or pay period before using the amount.');
        return { ...field, needsReview: true };
      }
      return field;
    }

    const places: SourcePlace[] = [];
    const placeEvidence: string[] = [];
    let locationReview = false;
    for (const proposed of result.data.locations) {
      const place = {
        name: proposed.name && findQuote(source, proposed.name),
        state: proposed.state && findQuote(source, proposed.state),
        country: proposed.country && findQuote(source, proposed.country),
      };
      if (Object.keys(place).some((key) => proposed[key as keyof SourcePlace] && !place[key as keyof SourcePlace])) {
        locationReview = true;
        continue;
      }
      const names = Object.values(place).filter((name): name is string => Boolean(name));
      if (!names.length) continue;
      // Keep grouped components local in the source. This prevents pairing a city with a different office's state.
      if (names.length > 1 && !lines.some((line) => names.every((name) => findQuote(cleanText(line), name)))) {
        locationReview = true;
        places.push({ name: place.name, state: null, country: null });
      } else places.push(place);
      placeEvidence.push(...names);
    }
    if (locationReview) warn('locations', 'unverified_location_context', 'Some location details could not be tied to the same place in the post.');
    const dedupedPlaces = [...new Map(places.filter((place) => place.name || place.state || place.country)
      .map((place) => [JSON.stringify(place), place])).values()];

    const explicitCompany = scalar('companyName');
    const rawJobType = scalar('jobType', (text) => singleLabel(text, jobTypeLabels));
    const employmentType = scalar('employmentType');
    const employmentJobType = employmentType.value ? singleLabel(employmentType.value, jobTypeLabels) : null;
    const extractedExperience = scalar('experience', (text) => completeNumericContext(text, lines) ? parseJobExperience(text) : null);
    const explicitLevel = scalar('experienceLevel', (text) => singleLabel(text, experienceLabels));
    const derivedLevel = extractedExperience.value?.min == null ? null : experienceLevelFromMinimum(extractedExperience.value.min);
    const explicitSource = scalar('officialSourceUrl', safeJobLink);
    const statedApplication = scalar('applyUrl', (text) => markedApplicationUrl(text, lines));
    const email = prepared.applicationEmails.length === 1 ? prepared.applicationEmails[0]! : null;
    if (prepared.applicationEmails.length > 1) warn('applyEmail', 'ambiguous_application_email', 'The post contains multiple application email addresses.');
    const fields = {
      companyName: pinned ? fact(pinned.name, explicitCompany.evidence, explicitCompany.needsReview, 'manually_edited') : explicitCompany,
      title: scalar('title'),
      jobType: rawJobType.value || rawJobType.needsReview || !employmentType.value ? rawJobType
        : fact(employmentJobType, employmentType.evidence, false, employmentJobType ? 'inferred' : 'missing'),
      employmentType,
      category: scalar('category'), industry: scalar('industry'),
      locations: fact(dedupedPlaces, [...new Set(placeEvidence)], locationReview),
      workMode: scalar('workMode', (text) => singleLabel(text, workModeLabels)),
      sector: scalar('sector', parseSector),
      experience: extractedExperience,
      experienceLevel: explicitLevel.value || explicitLevel.needsReview || !derivedLevel
        ? explicitLevel : fact(derivedLevel, extractedExperience.evidence, false, 'inferred'),
      batches: list('batches', parseBatches),
      qualifications: list('qualifications'),
      branches: list('branches'),
      educationLevels: list('educationLevels', (text) => { const level = parseEducation(text); return level ? [level] : []; }, 6),
      skills: list('skills'), preferredSkills: list('preferredSkills'),
      salary: compensation('salary'), stipend: compensation('stipend'),
      internshipDuration: scalar('internshipDuration'),
      openings: scalar('openings', (text) => {
        const match = /^(?:total\s+)?(\d[\d,]*)\s*(?:openings?|vacancies|vacancy|positions?|roles?)?$/i.exec(text);
        const value = match ? Number(match[1]!.replace(/,/g, '')) : 0;
        return value > 0 && value <= 10_000 ? value : null;
      }),
      description: narrative('description'), aboutCompany: narrative('aboutCompany'),
      responsibilities: list('responsibilities'), requiredQualifications: list('requiredQualifications'),
      preferredQualifications: list('preferredQualifications'), eligibilityCriteria: list('eligibilityCriteria'),
      benefits: list('benefits'), selectionProcess: list('selectionProcess'), applicationInstructions: scalar('applicationInstructions'),
      applyUrl: statedApplication, applyEmail: fact(email, email ? ['[application email redacted]'] : [], prepared.applicationEmails.length > 1),
      officialSourceUrl: input.sourceUrl ? fact(input.sourceUrl, explicitSource.evidence, explicitSource.needsReview, 'manually_edited') : explicitSource,
      lastDateToApply: scalar('lastDateToApply', (text) => hasSourceLabel(text, lines,
        /\b(?:deadline|last date|apply by|closing date|applications close)\b/i) && completeNumericContext(text, lines, true) ? parseJobDate(text, true) : null),
      postedAt: scalar('postedAt', (text) => hasSourceLabel(text, lines, /\b(?:posted|posting date|published|publication date)\b/i) ? parseJobDate(text, false) : null),
    };

    if (pinned && explicitCompany.value && companyKey(pinned.name) !== companyKey(explicitCompany.value)) {
      fields.companyName.needsReview = true;
      warn('companyId', 'company_context_conflict', 'The selected company differs from the company named in the post.');
    }
    if (existing && explicitCompany.value && companyKey(existing.companyName) !== companyKey(explicitCompany.value)) {
      warn('companyId', 'existing_company_conflict', 'The post names a different company from the job being edited.');
    }
    if (input.sourceUrl && explicitSource.value && input.sourceUrl !== explicitSource.value) {
      fields.officialSourceUrl.needsReview = true;
      warn('officialSourceUrl', 'source_url_conflict', 'The supplied source URL differs from the one quoted in the post.');
    }
    const [company, category, locations, skills, preferredSkills] = await Promise.all([
      pinned ? catalogMatch(explicitCompany.value ?? pinned.name, [{ id: String(pinned._id), name: pinned.name, slug: pinned.slug }])
        : explicitCompany.value ? matchNamed('company', explicitCompany.value)
          : explicitCompany.evidence.length ? matchAlternatives('company', explicitCompany.evidence)
          : existing && !explicitCompany.needsReview
            ? catalogMatch(existing.companyName, await Company.findById(existing.company).select('name slug').lean()
              .then((row) => row ? [{ id: String(row._id), name: row.name, slug: row.slug }] : []))
            : catalogMatch(''),
      fields.category.value ? matchNamed('category', fields.category.value)
        : fields.category.evidence.length ? matchAlternatives('category', fields.category.evidence) : catalogMatch(''),
      matchPlaces(dedupedPlaces),
      Promise.all(fields.skills.value.map((name) => matchNamed('skill', name))),
      Promise.all(fields.preferredSkills.value.map((name) => matchNamed('skill', name))),
    ]);
    if (!fields.companyName.value && company.selected && !explicitCompany.needsReview) {
      fields.companyName = fact(company.selected.name, [], false, 'inferred');
    }
    for (const [name, matches] of Object.entries({
      companyId: company.input ? [company] : [], categoryId: category.input ? [category] : [],
      locationIds: locations, skillIds: skills, preferredSkills,
    })) {
      if (matches.some((match) => match.status !== 'matched')) warn(name, 'catalog_match_needs_review', 'Choose an existing catalog match or review the unmatched value.');
    }

    const selectedIds = (matches: { selected: { id: string } | null }[]) => [...new Set(matches.flatMap((match) => match.selected?.id ?? []))];
    const proposed: Partial<AdminJobCreateInput> = {
      title: fields.title.value ?? undefined, companyId: company.selected?.id,
      description: fields.description.value ?? undefined, jobType: fields.jobType.value ?? undefined,
      workMode: fields.workMode.value ?? undefined, experienceLevel: fields.experienceLevel.value ?? undefined,
      sector: fields.sector.value ?? undefined, categoryId: category.selected?.id,
      locationIds: selectedIds(locations), skillIds: selectedIds(skills),
      applyUrl: fields.applyUrl.value, applyEmail: email, officialSourceUrl: fields.officialSourceUrl.value,
      lastDateToApply: fields.lastDateToApply.value, openings: fields.openings.value,
      batches: fields.batches.value, educationLevels: fields.educationLevels.value, responsibilities: fields.responsibilities.value,
      qualifications: [...new Set([...fields.qualifications.value, ...fields.requiredQualifications.value])],
      requirements: fields.eligibilityCriteria.value,
      benefits: fields.benefits.value,
    };
    if (fields.experience.value?.min != null) proposed.experience = { min: fields.experience.value.min, max: fields.experience.value.max };
    const pay = fields.salary.value ?? (fields.jobType.value === 'internship' ? fields.stipend.value : null);
    if (pay?.currency && pay.period) proposed.salary = { ...pay, currency: pay.currency, period: pay.period, isDisclosed: true };

    // Validate preview field-by-field so a short description or optional over-limit list never invalidates the whole result.
    const form: Partial<AdminJobCreateInput> = {};
    for (const [field, value] of Object.entries(proposed)) {
      if (value === undefined) continue;
      const key = field as keyof typeof draftPreviewSchema.shape;
      const parsed = draftPreviewSchema.shape[key].safeParse(value);
      if (parsed.success) Object.assign(form, { [key]: value });
      else warn(key, 'form_validation', parsed.error.issues[0]?.message ?? 'Check this field in the job editor.');
    }
    const missingRequired = draftRequired.filter((field) => form[field] === undefined);
    const complete = draftRequired.length - missingRequired.length;
    const percent = Math.round(complete / draftRequired.length * 100);
    const missingApplication = !form.applyUrl && !form.applyEmail;
    if (missingApplication) warn('applyUrl', 'application_contact_missing', 'Add an application URL or email before publishing.');
    const deadline = fields.lastDateToApply.value;
    if (deadline && new Date(deadline).getTime() < Date.now()) warn('lastDateToApply', 'deadline_expired', 'The application deadline has passed.');

    const [duplicates, seo] = await Promise.all([
      findJobExtractionDuplicates({
        companyName: company.selected?.name ?? explicitCompany.value ?? existing?.companyName ?? null,
        companyIds: company.selected ? [company.selected.id] : company.candidates.map((item) => item.id),
        title: form.title ?? existing?.title ?? null, applyUrl: form.applyUrl ?? existing?.applyUrl ?? null,
        placeIds: form.locationIds?.length ? form.locationIds : dedupedPlaces.length ? [] : existing?.locations?.map(String) ?? [],
        places: dedupedPlaces, existingJobId: input.existingJobId,
      }),
      input.includeSeo ? suggestSeo(form.title ?? null, fields.companyName.value, input.existingJobId) : null,
    ]);
    if (duplicates.length) warn('duplicates', 'possible_duplicate', 'Review matching jobs before creating a new listing.');
    const importId = await saveHistory({ status: 'success', companyId: company.selected?.id, completenessPercent: percent, duplicateCount: duplicates.length });
    return {
      importId, provider, model, form, fields, matches: { company, category, locations, skills, preferredSkills },
      duplicates, seo, warnings, completeness: { requiredFields: draftRequired, complete, total: draftRequired.length, percent, missingRequired },
      reviewOnly: {
        preferredSkillIds: selectedIds(preferredSkills),
        sourcePostedAt: fields.postedAt.value,
        government: fields.sector.value === 'government' || fields.sector.value === 'psu'
          ? { selectionProcess: fields.selectionProcess.value, officialNotificationUrl: fields.officialSourceUrl.value } : null,
      },
      existingJob: existing && {
        id: String(existing._id), title: existing.title, companyId: String(existing.company), companyName: existing.companyName,
        jobType: existing.jobType, workMode: existing.workMode, experienceLevel: existing.experienceLevel, slug: existing.slug, status: existing.status,
      },
    };
  } catch (error) {
    await saveHistory({ status: error instanceof ApiError ? error.code : 'INTERNAL_ERROR', companyId: input.companyId });
    throw error;
  }
}
