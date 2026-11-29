import {
  ALERT_FREQUENCIES,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVELS,
  JOB_SECTOR_LABELS,
  JOB_SECTORS,
  JOB_TYPE_LABELS,
  JOB_TYPES,
  WORK_MODE_LABELS,
  WORK_MODES,
  type AlertFrequency,
  type JobAlertDTO,
  type JobAlertInput,
} from '@jobsetu/shared';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { MultiSelect } from '@/components/ui/multi-select';
import { useCategories, useLocations, useSkills } from '@/hooks/use-jobs';
import { ApiRequestError } from '@/services/api-client';

const FREQUENCY_LABELS: Record<AlertFrequency, string> = {
  instant: 'As soon as jobs are posted',
  daily: 'Daily digest',
  weekly: 'Weekly digest',
};

const toLakh = (v: number | null) => (v == null ? '' : String(v / 100_000));
const fromLakh = (v: string) => (v.trim() === '' ? null : Math.round(Number(v) * 100_000));

function EnumChecks<T extends string>({ legend, values, labels, selected, onChange }: { legend: string; values: readonly T[]; labels: Record<T, string>; selected: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {values.map((v) => (
          <label key={v} className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={selected.includes(v)} onChange={() => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v])} />
            {labels[v]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Create/edit form. Validation mirrors the shared Zod schema; server errors map onto fields.
 * Controlled state (not RHF) because most inputs are multi-value pickers.
 */
export function AlertForm({ initial, onSubmit, onCancel }: { initial?: JobAlertDTO; onSubmit: (v: JobAlertInput) => Promise<unknown>; onCancel: () => void }) {
  const { data: skills = [] } = useSkills();
  const { data: locations = [] } = useLocations();
  const { data: categories = [] } = useCategories();

  const [name, setName] = useState(initial?.name ?? '');
  const [keywords, setKeywords] = useState(initial?.keywords ?? '');
  const [skillSlugs, setSkillSlugs] = useState(initial?.skills.map((s) => s.slug) ?? []);
  const [locationSlugs, setLocationSlugs] = useState(initial?.locations.map((s) => s.slug) ?? []);
  const [categorySlugs, setCategorySlugs] = useState(initial?.categories.map((s) => s.slug) ?? []);
  const [jobTypes, setJobTypes] = useState(initial?.jobTypes ?? []);
  const [workModes, setWorkModes] = useState(initial?.workModes ?? []);
  const [experienceLevels, setExperienceLevels] = useState(initial?.experienceLevels ?? []);
  const [sectors, setSectors] = useState(initial?.sectors ?? []);
  const [salaryMin, setSalaryMin] = useState(toLakh(initial?.salaryMin ?? null));
  const [salaryMax, setSalaryMax] = useState(toLakh(initial?.salaryMax ?? null));
  const [frequency, setFrequency] = useState<AlertFrequency>(initial?.frequency ?? 'daily');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next.name = 'Give this alert a name';
    const min = fromLakh(salaryMin);
    const max = fromLakh(salaryMax);
    if (salaryMin && (Number.isNaN(Number(salaryMin)) || Number(salaryMin) < 0)) next.salaryMin = 'Enter a number in lakhs';
    if (salaryMax && (Number.isNaN(Number(salaryMax)) || Number(salaryMax) < 0)) next.salaryMax = 'Enter a number in lakhs';
    if (min != null && max != null && max < min) next.salaryMax = 'Maximum must be at least the minimum';
    const hasCriteria = keywords.trim() || [skillSlugs, locationSlugs, categorySlugs, jobTypes, workModes, experienceLevels, sectors].some((a) => a.length) || min != null;
    if (!hasCriteria) next.keywords = 'Add at least one keyword or filter so the alert is specific';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        keywords: keywords.trim() || null,
        skills: skillSlugs,
        locations: locationSlugs,
        categories: categorySlugs,
        jobTypes,
        workModes,
        experienceLevels,
        sectors,
        salaryMin: min,
        salaryMax: max,
        frequency,
        isActive: initial?.isActive ?? true,
      });
    } catch (err) {
      if (err instanceof ApiRequestError && err.details?.length) {
        setErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      } else {
        setErrors({ root: err instanceof Error ? err.message : 'Could not save the alert' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5 p-4">
      <FormAlert message={errors.root} />
      <FormField id="alert-name" label="Alert name" error={errors.name}>
        <Input id="alert-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Remote React jobs" maxLength={80} aria-invalid={Boolean(errors.name) || undefined} />
      </FormField>
      <FormField id="alert-keywords" label="Keywords" error={errors.keywords} hint="Matches job titles, companies and descriptions.">
        <Input id="alert-keywords" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="e.g. frontend developer" maxLength={120} aria-invalid={Boolean(errors.keywords) || undefined} />
      </FormField>
      <MultiSelect legend="Skills" options={skills.map((s) => ({ value: s.slug, label: s.name }))} value={skillSlugs} onChange={setSkillSlugs} max={20} placeholder="Search skills" />
      <MultiSelect legend="Locations" options={locations.map((l) => ({ value: l.slug, label: l.name }))} value={locationSlugs} onChange={setLocationSlugs} max={20} placeholder="Search locations" />
      <MultiSelect legend="Categories" options={categories.map((c) => ({ value: c.slug, label: c.name }))} value={categorySlugs} onChange={setCategorySlugs} max={20} placeholder="Search categories" />
      <EnumChecks legend="Job type" values={JOB_TYPES} labels={JOB_TYPE_LABELS} selected={jobTypes} onChange={setJobTypes} />
      <EnumChecks legend="Work mode" values={WORK_MODES} labels={WORK_MODE_LABELS} selected={workModes} onChange={setWorkModes} />
      <EnumChecks legend="Experience" values={EXPERIENCE_LEVELS} labels={EXPERIENCE_LEVEL_LABELS} selected={experienceLevels} onChange={setExperienceLevels} />
      <EnumChecks legend="Sector" values={JOB_SECTORS} labels={JOB_SECTOR_LABELS} selected={sectors} onChange={setSectors} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="salaryMin" label="Min salary (₹ lakh/yr)" error={errors.salaryMin}>
          <Input id="salaryMin" inputMode="decimal" value={salaryMin} onChange={(e) => setSalaryMin(e.target.value)} placeholder="e.g. 6" />
        </FormField>
        <FormField id="salaryMax" label="Max salary (₹ lakh/yr)" error={errors.salaryMax}>
          <Input id="salaryMax" inputMode="decimal" value={salaryMax} onChange={(e) => setSalaryMax(e.target.value)} placeholder="Optional" />
        </FormField>
      </div>
      <FormField id="frequency" label="Delivery" error={errors.frequency}>
        <Select id="frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as AlertFrequency)}>
          {ALERT_FREQUENCIES.map((f) => <option key={f} value={f}>{FREQUENCY_LABELS[f]}</option>)}
        </Select>
      </FormField>
      <div className="flex gap-2">
        <Button type="submit" disabled={submitting}>{submitting ? 'Saving…' : initial ? 'Save alert' : 'Create alert'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

export { FREQUENCY_LABELS };
