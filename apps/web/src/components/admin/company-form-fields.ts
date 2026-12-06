import { companyCreateSchema, companyUpdateSchema, type CompanyDTO } from '@jobsetu/shared';
import type { AiCompanyResult } from '@/services/admin-ai.service';

export type ManagedCompany = CompanyDTO & {
  archived?: boolean;
  historicalJobs?: number;
  socialLinks?: { linkedin?: string | null; twitter?: string | null; officialProfile?: string | null };
};

export const companyFieldLabels = {
  name: 'Company name', slug: 'Profile URL slug', type: 'Company type', website: 'Website', careersUrl: 'Careers website',
  industry: 'Industry', headquarters: 'Headquarters', size: 'Company size', foundedYear: 'Founded year', logoUrl: 'Logo URL',
  coverUrl: 'Cover image URL', linkedin: 'LinkedIn', twitter: 'X / Twitter', officialProfile: 'Other official profile',
  metaTitle: 'SEO title', metaDescription: 'SEO description', officeLocations: 'Office locations', description: 'Description',
};
export type CompanyField = keyof typeof companyFieldLabels;
export type CompanyDraft = Record<CompanyField, string> & { isVerified: boolean; isFeatured: boolean };
export type CompanyFieldState = 'extracted' | 'review' | 'missing' | 'inferred' | 'manual';
export type CompanyNotes = Partial<Record<CompanyField, CompanyFieldState>>;
export interface CompanyConflict { field: CompanyField; current: string; proposed: string; note: CompanyFieldState }

export function companyDraft(company?: ManagedCompany): CompanyDraft {
  return {
    name: company?.name ?? '', slug: company?.slug ?? '', type: company?.type ?? '', website: company?.website ?? '',
    careersUrl: company?.careersUrl ?? '', industry: company?.industry ?? '', headquarters: company?.headquarters ?? '',
    size: company?.size ?? '', foundedYear: company?.foundedYear?.toString() ?? '', logoUrl: company?.logoUrl ?? '', coverUrl: company?.coverUrl ?? '',
    linkedin: company?.socialLinks?.linkedin ?? '', twitter: company?.socialLinks?.twitter ?? '', officialProfile: company?.socialLinks?.officialProfile ?? '',
    metaTitle: company?.seo?.metaTitle ?? '', metaDescription: company?.seo?.metaDescription ?? '',
    officeLocations: company?.officeLocations?.join('\n') ?? '', description: company?.description ?? '',
    isVerified: Boolean(company?.isVerified), isFeatured: Boolean(company?.isFeatured),
  };
}

export function mergeCompanyProposal(draft: CompanyDraft, result: AiCompanyResult, manual = new Set<CompanyField>()) {
  const values = { ...draft };
  const notes: CompanyNotes = {};
  const conflicts: CompanyConflict[] = [];
  const form = result.form;
  const suggestions: Partial<Record<CompanyField, string | null | undefined>> = {
    name: form.name, type: form.type, industry: form.industry, headquarters: form.headquarters,
    officeLocations: form.officeLocations?.join('\n'), foundedYear: form.foundedYear == null ? undefined : String(form.foundedYear),
    size: form.size, website: form.website, careersUrl: form.careersUrl, description: form.description, logoUrl: form.logoUrl,
    linkedin: form.socialLinks?.linkedin, twitter: form.socialLinks?.twitter, officialProfile: form.socialLinks?.officialProfile,
    slug: result.seo?.slug, metaTitle: result.seo?.metaTitle, metaDescription: result.seo?.metaDescription,
  };
  for (const [key, proposed] of Object.entries(suggestions)) {
    const field = key as CompanyField;
    const current = draft[field];
    if (manual.has(field)) notes[field] = 'manual';
    else if (result.fields[field]?.status === 'ambiguous') notes[field] = 'review';
    else if (!current && result.fields[field]?.status === 'missing') notes[field] = 'missing';
    if (!proposed) continue;
    const note = result.fields[field] ? 'extracted' : 'inferred';
    if (proposed === current) notes[field] ??= note;
    else if (current || manual.has(field)) conflicts.push({ field, current, proposed, note });
    else {
      values[field] = proposed;
      notes[field] = note;
    }
  }
  return { values, notes, conflicts };
}

export function companyWriteInput(values: CompanyDraft, company: ManagedCompany | undefined, canManage: boolean, confirm: boolean) {
  const stored = companyDraft(company);
  const changed = (key: keyof CompanyDraft) => !company || values[key] !== stored[key];
  const nullable = (key: CompanyField) => values[key].trim() || null;
  const links = (['linkedin', 'twitter', 'officialProfile'] as const).filter(changed);
  const body = {
    ...(changed('name') && { name: values.name.trim() }),
    ...(changed('slug') && { slug: nullable('slug') ?? undefined }),
    ...(changed('type') && { type: nullable('type') ?? undefined }),
    ...(changed('website') && { website: nullable('website') }),
    ...(changed('careersUrl') && { careersUrl: nullable('careersUrl') }),
    ...(changed('industry') && { industry: nullable('industry') }),
    ...(changed('headquarters') && { headquarters: nullable('headquarters') }),
    ...(changed('size') && { size: nullable('size') }),
    ...(changed('description') && { description: nullable('description') }),
    ...(changed('foundedYear') && { foundedYear: nullable('foundedYear') === null ? null : Number(values.foundedYear) }),
    ...(changed('logoUrl') && { logoUrl: nullable('logoUrl') }),
    ...(changed('coverUrl') && { coverUrl: nullable('coverUrl') }),
    ...(changed('officeLocations') && { officeLocations: values.officeLocations.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean) }),
    ...(links.length > 0 && { socialLinks: Object.fromEntries(links.map((key) => [key, nullable(key)])) }),
    ...((changed('metaTitle') || changed('metaDescription')) && { seo: { metaTitle: nullable('metaTitle'), metaDescription: nullable('metaDescription') } }),
    ...(canManage && changed('isVerified') && { isVerified: values.isVerified }),
    ...(canManage && changed('isFeatured') && { isFeatured: values.isFeatured }),
    ...(confirm && { confirmNotDuplicate: true }),
  };
  const parsed = (company ? companyUpdateSchema : companyCreateSchema).safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const label = companyFieldLabels[issue?.path.at(-1) as CompanyField];
    throw new Error([label, issue?.message].filter(Boolean).join(' · '));
  }
  return parsed.data;
}
