import { EDUCATION_LEVELS, SALARY_PERIODS, type AdminJobDetailsInput } from '@jobsetu/shared';
import { useState } from 'react';
import { MediaPicker } from '@/components/admin/media-picker';
import { humanize } from '@/components/admin/admin-data';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { jobFieldLabels } from './job-form-draft';

const TEXT_SECTIONS = {
  responsibilities: 'Roles and responsibilities',
  requirements: 'Required qualifications',
  qualifications: 'Qualification or degree names',
  benefits: 'Benefits',
} as const;

export function jobDetailFields(data: FormData): AdminJobDetailsInput {
  const text = (name: string) => String(data.get(name) ?? '').trim();
  const numeric = (name: string) => text(name) ? Number(text(name)) : null;
  const lines = (name: string) => text(name).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const salaryMin = numeric('salaryMin');
  const salaryMax = numeric('salaryMax');
  const government = {
    department: text('governmentDepartment') || null,
    advertisementNumber: text('governmentAdvertisementNumber') || null,
    totalVacancies: numeric('governmentTotalVacancies'),
    applicationFee: text('governmentApplicationFee') || null,
    ageLimit: text('governmentAgeLimit') || null,
    selectionProcess: lines('governmentSelectionProcess'),
    officialNotificationUrl: text('governmentNotificationUrl') || null,
  };
  const hasGovernment = Object.values(government).some((value) => Array.isArray(value) ? value.length > 0 : value !== null);
  const details = {
    slug: text('slug') || undefined,
    experience: { min: numeric('experienceMin') ?? 0, max: numeric('experienceMax') },
    salary: {
      min: salaryMin, max: salaryMax, currency: text('currency').toUpperCase(),
      period: text('period') as NonNullable<AdminJobDetailsInput['salary']>['period'],
      isDisclosed: data.has('discloseSalary'),
    },
    openings: numeric('openings'),
    batches: [...new Set(text('batches').split(',').map((value) => value.trim()).filter(Boolean).map(Number))],
    educationLevels: data.getAll('educationLevels') as AdminJobDetailsInput['educationLevels'],
    responsibilities: lines('responsibilities'), requirements: lines('requirements'), qualifications: lines('qualifications'), benefits: lines('benefits'),
    officialSourceUrl: text('officialSourceUrl') || null,
    ...(hasGovernment && { government }),
    seo: { metaTitle: text('metaTitle') || null, metaDescription: text('metaDescription') || null, socialImage: text('socialImage') || null },
  };
  return details;
}

export function JobDetailFields({ detail, onMediaChange, recruitment = false }: {
  detail?: AdminJobDetailsInput; onMediaChange?: (url: string | null) => void; recruitment?: boolean;
}) {
  const { can } = useAdminPerms();
  const [image, setImage] = useState(detail?.seo?.socialImage ?? '');
  const canPickMedia = ['article:read', 'article:create', 'article:update', 'company:update', 'company:manage'].some(can);
  return <details className="min-w-0 space-y-4 rounded-lg border border-border p-4">
    <summary className="cursor-pointer font-medium">Eligibility, compensation and SEO</summary>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="grid gap-1 text-sm">URL slug<Input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={160} defaultValue={detail?.slug} placeholder="Generated if blank" /></label>
      <label className="grid gap-1 text-sm">Minimum experience (years)<Input name="experienceMin" type="number" min={0} max={50} step="any" defaultValue={detail?.experience?.min ?? 0} /></label>
      <label className="grid gap-1 text-sm">Maximum experience (years)<Input name="experienceMax" type="number" min={0} max={50} step="any" defaultValue={detail?.experience?.max ?? ''} /></label>
      <label className="grid gap-1 text-sm">Openings<Input name="openings" type="number" min={1} max={10000} defaultValue={detail?.openings ?? ''} /></label>
      <label className="grid gap-1 text-sm">Graduation batches<Input name="batches" defaultValue={detail?.batches?.join(', ')} placeholder="2025, 2026, 2027" /></label>
      <label className="grid gap-1 text-sm">Official source URL<Input name="officialSourceUrl" type="url" defaultValue={detail?.officialSourceUrl ?? ''} /></label>
      <label className="grid gap-1 text-sm">Minimum salary or stipend<Input name="salaryMin" type="number" min={0} max={100000000} step="any" defaultValue={detail?.salary?.min ?? ''} /></label>
      <label className="grid gap-1 text-sm">Maximum salary or stipend<Input name="salaryMax" type="number" min={0} max={100000000} step="any" defaultValue={detail?.salary?.max ?? ''} /></label>
      <label className="grid gap-1 text-sm">Currency<Input name="currency" pattern="[A-Za-z]{3}" defaultValue={detail?.salary?.currency ?? 'INR'} maxLength={3} /></label>
      <label className="grid gap-1 text-sm">Pay period<Select name="period" defaultValue={detail?.salary?.period ?? 'year'}>{SALARY_PERIODS.map((period) => <option key={period} value={period}>{humanize(period)}</option>)}</Select></label>
      <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="discloseSalary" defaultChecked={detail?.salary?.isDisclosed} />Display salary on the listing</label>
    </div>
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">Degree eligibility</legend>
      <div className="flex flex-wrap gap-3">{EDUCATION_LEVELS.map((education) => <label key={education} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="educationLevels" value={education} defaultChecked={detail?.educationLevels?.includes(education)} />{humanize(education)}</label>)}</div>
    </fieldset>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {Object.entries(TEXT_SECTIONS).map(([name, label]) => <label key={name} className="grid gap-1 text-sm">{label} (one per line)
        <Textarea name={name} rows={3} defaultValue={detail?.[name as keyof typeof TEXT_SECTIONS]?.join('\n')} />
      </label>)}
      <label className="grid gap-1 text-sm">SEO title<Input name="metaTitle" maxLength={70} defaultValue={detail?.seo?.metaTitle ?? ''} /></label>
      <label className="grid gap-1 text-sm">SEO description<Input name="metaDescription" maxLength={170} defaultValue={detail?.seo?.metaDescription ?? ''} /></label>
      <div><label className="grid gap-1 text-sm">Social sharing image URL<Input name="socialImage" value={image} onChange={(event) => setImage(event.target.value)} /></label>
        {canPickMedia && <MediaPicker onSelect={(url) => { setImage(url); onMediaChange?.(url); }} />}
      </div>
    </div>
    {recruitment && <fieldset className="space-y-3 border-t border-border pt-3">
      <legend className="font-medium">Recruitment notification</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          ['governmentDepartment', 'department', 200],
          ['governmentAdvertisementNumber', 'advertisementNumber', 100],
          ['governmentApplicationFee', 'applicationFee', 300],
          ['governmentAgeLimit', 'ageLimit', 200],
        ] as const).map(([name, field, limit]) => <label key={name} className="grid gap-1 text-sm">{jobFieldLabels[name]}
          <Input name={name} maxLength={limit} defaultValue={detail?.government?.[field] ?? ''} />
        </label>)}
        <label className="grid gap-1 text-sm">{jobFieldLabels.governmentTotalVacancies}
          <Input name="governmentTotalVacancies" type="number" min={1} step={1} defaultValue={detail?.government?.totalVacancies ?? ''} />
        </label>
        <label className="grid gap-1 text-sm">{jobFieldLabels.governmentNotificationUrl}
          <Input name="governmentNotificationUrl" type="url" maxLength={500} defaultValue={detail?.government?.officialNotificationUrl ?? ''} />
        </label>
      </div>
      <label className="grid gap-1 text-sm">{jobFieldLabels.governmentSelectionProcess} (one step per line)
        <Textarea name="governmentSelectionProcess" rows={3} defaultValue={detail?.government?.selectionProcess?.join('\n') ?? ''} />
      </label>
    </fieldset>}
  </details>;
}
