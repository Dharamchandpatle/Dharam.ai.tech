import { COMPANY_SIZES, COMPANY_TYPES, ERROR_CODES, companyCreateSchema, hasPermission } from '@jobsetu/shared';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { Company } from '../../models';
import { AiCompanyExtraction } from '../../models/ai-company-extraction.model';
import { ApiError } from '../../utils/api-error';
import { slugify } from '../../utils/strings';
import { recordAudit, type AuditEntry } from '../audit.service';
import { companyService } from '../company.service';
import { cleanText } from '../import/normalize';
import { aiService } from './ai.service';
import {
  companyQuoteInstructions, companyQuoteJsonSchema, companyQuoteSchema, publicCompanyLink,
  type CompanyExtractionInput, type CompanyQuoteField,
} from './company-extraction.schema';
import { findQuote, prepareHiringSource } from './job-extraction-normalize';

const editableCompany = companyCreateSchema.pick({
  name: true, description: true, industry: true, headquarters: true, officeLocations: true, foundedYear: true,
  size: true, website: true, careersUrl: true, socialLinks: true, type: true, logoUrl: true,
}).partial().extend({ type: companyCreateSchema.shape.type.removeDefault().optional() }).strict();
type Actor = { staffId: string; permissions: readonly string[] | undefined };
type Warning = { field: string; code: string; message: string };

function fact<T>(value: T | null, evidence: string[], ambiguous: boolean) {
  return { value, evidence: evidence.map((quote) => quote.slice(0, 350)),
    status: ambiguous ? 'ambiguous' as const : value === null || (Array.isArray(value) && !value.length) ? 'missing' as const : 'extracted' as const };
}

function companyType(value: string) {
  const label = value.replace(/^(?:company )?type\s*:\s*/i, '').trim().toLowerCase();
  const aliases = {
    'multinational': 'mnc', 'multinational company': 'mnc', 'start-up': 'startup', 'government agency': 'government',
    'public sector undertaking': 'psu', 'privately held': 'private', 'private company': 'private', 'private limited company': 'private',
    'non-governmental organization': 'ngo',
  } as const;
  return COMPANY_TYPES.find((type) => type === label) ?? aliases[label as keyof typeof aliases] ?? null;
}

function foundedYear(quote: string) {
  if (!/\b(?:founded|established|incorporated|founding year)\b/i.test(quote) || /\b(?:around|approximately|about|since before)\b/i.test(quote)) return null;
  const years = [...new Set(quote.match(/\b(?:18|19|20)\d{2}\b/g) ?? [])];
  const year = Number(years[0]);
  return years.length === 1 && year <= new Date().getUTCFullYear() ? year : null;
}

function companySize(quote: string) {
  if (!/\b(?:employees?|workforce|staff|headcount|company size|team size)\b/i.test(quote)
    || /\b(?:around|approximately|about|up to|less than|more than|estimated|or)\b/i.test(quote)) return null;
  const range = /\b(\d+(?:,\d{3})*)(?:\s*(?:[-–—]|\bto\b)\s*(\d+(?:,\d{3})*)|(\s*\+))?/.exec(quote);
  if (!range || /\d/.test(quote.slice(0, range.index) + quote.slice(range.index + range[0].length))) return null;
  const low = Number(range[1]!.replace(/,/g, ''));
  const high = range[3] ? Infinity : Number((range[2] ?? range[1]!).replace(/,/g, ''));
  if (low < 1 || high < low) return null;
  return COMPANY_SIZES.find((size) => {
    const [min, max] = size.split(/[-+]/).map(Number);
    return low >= min! && high <= (max || Infinity);
  }) ?? null;
}

function extractLink(quote: string, field: 'website' | 'careersUrl' | 'linkedin' | 'twitter' | 'officialProfile' | 'logoUrl') {
  const values = quote.match(/https?:\/\/[^\s<>"'()[\]]+/gi) ?? [];
  if (values.length !== 1) return null;
  const link = values[0]!.replace(/[.,;]+$/, '');
  const url = publicCompanyLink(link, field === 'logoUrl');
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (field === 'linkedin' && (!/(^|\.)linkedin\.com$/.test(host) || !/^\/(?:company|school)\/[^/]+\/?$/.test(url.pathname))) return null;
  if (field === 'twitter' && (!['x.com', 'twitter.com'].includes(host) || !/^\/[A-Za-z0-9_]{1,15}\/?$/.test(url.pathname))) return null;
  const context = quote.replace(link, '');
  if (field === 'logoUrl' && !/\blogo\b/i.test(context)) return null;
  if (field === 'website' && !/\b(?:website|homepage|visit|official site|web site)\b/i.test(context)) return null;
  if (field === 'careersUrl' && !/\b(?:careers?|jobs|recruitment|opportunities)\b/i.test(context)) return null;
  if (field === 'officialProfile' && !/\b(?:official|profile|follow|instagram|facebook|youtube|threads|github)\b/i.test(context)) return null;
  return link;
}

async function suggestSeo(name: string, description: string | null, existingCompanyId?: string) {
  const base = slugify(name).slice(0, 155).replace(/-+$/, '');
  const options = base ? [base, base + '-company', base + '-profile'].filter((candidate) => candidate.length <= 160) : [];
  const inUse = await Company.find({ slug: { $in: options }, ...(existingCompanyId && { _id: { $ne: existingCompanyId } }) })
    .select('slug').lean();
  const slug = options.find((candidate) => !inUse.some((row) => row.slug === candidate)) ?? null;
  return { metaTitle: (name + ' | Company Profile').slice(0, 70).trimEnd(),
    metaDescription: (description ?? ('View the ' + name + ' company profile on DharamAiTech.')).slice(0, 170).trimEnd(), slug };
}

export async function extractAiCompany(actor: Actor, input: CompanyExtractionInput, context?: AuditEntry['context']) {
  const allowed = (permission: string) => hasPermission(actor.permissions, permission);
  if (!allowed('ai:extract_company') || (input.existingCompanyId ? !allowed('company:update') || !allowed('company:read') : !allowed('company:manage'))) {
    throw ApiError.forbidden();
  }
  if (input.includeSeo && !allowed('ai:generate_seo')) throw ApiError.forbidden();
  if (input.includeSeo && !env.AI_SEO_GENERATION_ENABLED) throw new ApiError(503, ERROR_CODES.AI_DISABLED, 'AI SEO suggestions are disabled on this server.');
  if (input.text.length > env.AI_MAX_INPUT_CHARS) throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'AI source text exceeds the configured character limit.');
  const existing = input.existingCompanyId
    ? await Company.findById(input.existingCompanyId).select('name website').lean()
    : null;
  if (input.existingCompanyId && !existing) throw ApiError.notFound('Company');
  const prepared = prepareHiringSource(input.text);
  const source = cleanText(prepared.source);
  if (!cleanText(source.replace(/\[(?:email|phone) redacted\]/g, ''))) {
    throw ApiError.badRequest('Paste company details from the source, including its name when available.');
  }

  const warnings: Warning[] = [];
  const warn = (field: string, code: string, message: string) => warnings.push({ field, code, message });
  if (prepared.ignoredLines) warn('text', 'instruction_like_text_removed', 'Instruction-like lines were excluded from extraction.');
  if (prepared.removedMarkup) warn('text', 'executable_markup_removed', 'Active markup was removed before extraction.');
  let provider: string | undefined;
  let model: string | undefined;
  async function saveHistory(status: string, summary?: { extractedCount: number; duplicateCount: number }) {
    const metadata = { sourceChars: input.text.length, hasSourceUrl: Boolean(input.sourceUrl), provider, model, status,
      warningCodes: [...new Set(warnings.map((item) => item.code))], ...summary };
    let id: string | null = null;
    try {
      const row = await AiCompanyExtraction.create({ at: new Date(), staffId: actor.staffId, existingCompanyId: input.existingCompanyId, ...metadata });
      id = String(row._id);
    } catch {
      logger.warn({ status }, 'Could not persist AI company extraction history');
    }
    await recordAudit({ actor: { kind: 'Admin', id: actor.staffId }, action: 'ai.company_extract',
      resource: { type: 'AiCompanyExtraction', id }, metadata: { ...metadata, existingCompanyId: input.existingCompanyId },
      result: status === 'success' ? 'success' : 'failure', context });
    return id;
  }

  try {
    const result = await aiService.generate(actor, { operation: 'company_extraction', instructions: companyQuoteInstructions,
      sourceText: prepared.source, jsonSchema: companyQuoteJsonSchema, schema: companyQuoteSchema });
    ({ provider, model } = result);
    function evidence(field: CompanyQuoteField) {
      const checked = result.data[field].map((quote) => findQuote(source, quote));
      const verified = [...new Set(checked.filter((quote): quote is string => quote !== null))];
      const unverified = checked.includes(null);
      if (unverified) warn(field, 'unverified_evidence', 'A proposed quote did not match the pasted source.');
      return { verified, unverified };
    }
    function scalar<T>(field: CompanyQuoteField, normalize: (quote: string) => T | null) {
      const { verified, unverified } = evidence(field);
      const values = [...new Set(verified.map(normalize))];
      const ambiguous = values.length > 1 || values.includes(null);
      if (ambiguous) warn(field, 'unclear_company_field', 'Review the source before entering this value.');
      return fact(ambiguous ? null : values[0] ?? null, verified, unverified || ambiguous);
    }
    function list(field: CompanyQuoteField, maxLength: number) {
      const { verified, unverified } = evidence(field);
      const values = verified.filter((value) => value.length >= 2 && value.length <= maxLength);
      const ambiguous = values.length !== verified.length;
      if (ambiguous) warn(field, 'unclear_company_field', 'Some source entries need to be reviewed for length.');
      return fact(values, verified, ambiguous || unverified);
    }
    const within = (max: number, min = 2) => (quote: string) => quote.length >= min && quote.length <= max ? quote : null;
    const fields = {
      name: scalar('name', within(120)), description: scalar('description', within(5000)),
      industry: scalar('industry', within(80)), headquarters: scalar('headquarters', within(120)),
      officeLocations: list('officeLocations', 120), foundedYear: scalar('foundedYear', foundedYear),
      size: scalar('size', companySize), type: scalar('type', companyType),
      website: scalar('website', (quote) => extractLink(quote, 'website')), careersUrl: scalar('careersUrl', (quote) => extractLink(quote, 'careersUrl')),
      linkedin: scalar('linkedin', (quote) => extractLink(quote, 'linkedin')), twitter: scalar('twitter', (quote) => extractLink(quote, 'twitter')),
      officialProfile: scalar('officialProfile', (quote) => extractLink(quote, 'officialProfile')), logoUrl: scalar('logoUrl', (quote) => extractLink(quote, 'logoUrl')),
      shortDescription: scalar('shortDescription', within(500)), productsAndServices: list('productsAndServices', 300),
      specializations: list('specializations', 300),
    };
    const use = <T>(field: ReturnType<typeof fact<T>>) => field.status === 'extracted' ? field.value ?? undefined : undefined;
    const socials = { linkedin: use(fields.linkedin), twitter: use(fields.twitter), officialProfile: use(fields.officialProfile) };
    const form = editableCompany.parse({
      name: use(fields.name), description: use(fields.description), industry: use(fields.industry), headquarters: use(fields.headquarters),
      officeLocations: use(fields.officeLocations), foundedYear: use(fields.foundedYear), size: use(fields.size), type: use(fields.type),
      website: use(fields.website), careersUrl: use(fields.careersUrl), logoUrl: use(fields.logoUrl),
      socialLinks: Object.values(socials).some(Boolean) ? socials : undefined,
    });
    const name = form.name ?? existing?.name ?? '';
    const website = form.website ?? existing?.website;
    const [duplicates, seo] = await Promise.all([
      name || website ? companyService.findDuplicates({ name, website }, input.existingCompanyId) : [],
      input.includeSeo && form.name ? suggestSeo(form.name, form.description ?? null, input.existingCompanyId) : null,
    ]);
    if (duplicates.length) warn('duplicates', 'possible_duplicate', 'Review matching companies before saving.');
    if (!form.name) warn('name', 'missing_company_name', 'Enter a company name if starting a new profile.');
    const extractedCount = Object.values(fields).filter((field) => field.status === 'extracted').length;
    const importId = await saveHistory('success', { extractedCount, duplicateCount: duplicates.length });
    return { importId, provider, model, form, fields, warnings, duplicates: duplicates.slice(0, 20), duplicateCount: duplicates.length,
      seo, extractedCount, missingRequired: form.name || existing ? [] : ['name'], sourceUrl: input.sourceUrl ?? null };
  } catch (error) {
    await saveHistory(error instanceof ApiError ? error.code : 'INTERNAL_ERROR');
    throw error;
  }
}
