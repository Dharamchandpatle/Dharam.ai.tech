import {
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVELS,
  JOB_TYPE_LABELS,
  JOB_TYPES,
  WORK_MODE_LABELS,
  WORK_MODES,
  type ExperienceLevel,
  type JobType,
  type UserProfileDTO,
  type WorkMode,
} from '@jobsetu/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/components/auth/auth-card';
import { ErrorState } from '@/components/common/states';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Input, Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { MultiSelect } from '@/components/ui/multi-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useCategories, useLocations, useSkills } from '@/hooks/use-jobs';
import { meKeys, useProfile } from '@/hooks/use-me';
import { ApiRequestError } from '@/services/api-client';
import { meService } from '@/services/me.service';

const currentYear = new Date().getFullYear();

function ProfileForm({ profile }: { profile: UserProfileDTO }) {
  const qc = useQueryClient();
  const { account, setAccount } = useAuth();
  const { data: skills = [] } = useSkills();
  const { data: locations = [] } = useLocations();
  const { data: categories = [] } = useCategories();

  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [city, setCity] = useState(profile.city ?? '');
  const [state, setState] = useState(profile.state ?? '');
  const [skillSlugs, setSkillSlugs] = useState(profile.skills.map((s) => s.slug));
  const [locationSlugs, setLocationSlugs] = useState(profile.preferredLocations.map((s) => s.slug));
  const [categorySlugs, setCategorySlugs] = useState(profile.preferredCategories.map((s) => s.slug));
  const [jobTypes, setJobTypes] = useState<JobType[]>(profile.jobTypes);
  const [workModes, setWorkModes] = useState<WorkMode[]>(profile.workModes);
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel | ''>(profile.experienceLevel ?? '');
  const [graduationYear, setGraduationYear] = useState(profile.graduationYear ? String(profile.graduationYear) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next.name = 'Enter your full name';
    if (graduationYear && !/^\d{4}$/.test(graduationYear)) next.graduationYear = 'Enter a 4-digit year';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const updated = await meService.updateProfile({
        name: name.trim(),
        phone,
        city: city.trim(),
        state: state.trim(),
        skills: skillSlugs,
        preferredLocations: locationSlugs,
        preferredCategories: categorySlugs,
        jobTypes,
        workModes,
        experienceLevel: experienceLevel || null,
        graduationYear: graduationYear ? Number(graduationYear) : null,
      });
      qc.setQueryData(meKeys.profile, updated);
      qc.invalidateQueries({ queryKey: meKeys.dashboard });
      if (account) setAccount({ ...account, name: updated.name, phone: updated.phone });
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiRequestError && err.details?.length) setErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      else setErrors({ root: err instanceof Error ? err.message : 'Could not save your profile' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <FormAlert message={errors.root} />
      {saved && <FormAlert tone="success" message="Profile saved." />}

      <Card>
        <CardHeader><CardTitle>Personal details</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="name" label="Full name" error={errors.name}>
            <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(errors.name) || undefined} />
          </FormField>
          <FormField id="email" label="Email" hint="Contact support to change your email.">
            <Input id="email" value={profile.email} disabled readOnly />
          </FormField>
          <FormField id="phone" label="Mobile (optional)" error={errors.phone}>
            <Input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" aria-invalid={Boolean(errors.phone) || undefined} />
          </FormField>
          <FormField id="graduationYear" label="Graduation year (optional)" error={errors.graduationYear}>
            <Input id="graduationYear" inputMode="numeric" value={graduationYear} onChange={(e) => setGraduationYear(e.target.value)} placeholder={String(currentYear)} aria-invalid={Boolean(errors.graduationYear) || undefined} />
          </FormField>
          <FormField id="city" label="City (optional)" error={errors.city}>
            <Input id="city" autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} />
          </FormField>
          <FormField id="state" label="State (optional)" error={errors.state}>
            <Input id="state" autoComplete="address-level1" value={state} onChange={(e) => setState(e.target.value)} />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Job preferences</CardTitle></CardHeader>
        <CardContent className="space-y-5">
          <p className="text-sm text-muted-foreground">All optional. Used only for dashboard recommendations — never required to browse or apply.</p>
          <FormField id="experienceLevel" label="Experience level" error={errors.experienceLevel}>
            <Select id="experienceLevel" value={experienceLevel} onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel | '')}>
              <option value="">Not specified</option>
              {EXPERIENCE_LEVELS.map((l) => <option key={l} value={l}>{EXPERIENCE_LEVEL_LABELS[l]}</option>)}
            </Select>
          </FormField>
          <MultiSelect legend="Skills" options={skills.map((s) => ({ value: s.slug, label: s.name }))} value={skillSlugs} onChange={setSkillSlugs} max={50} placeholder="Search skills" />
          <MultiSelect legend="Preferred locations" options={locations.map((l) => ({ value: l.slug, label: l.name }))} value={locationSlugs} onChange={setLocationSlugs} max={20} />
          <MultiSelect legend="Preferred job categories" options={categories.map((c) => ({ value: c.slug, label: c.name }))} value={categorySlugs} onChange={setCategorySlugs} max={20} />
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Job types</legend>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {JOB_TYPES.map((t) => (
                <label key={t} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={jobTypes.includes(t)} onChange={() => setJobTypes((l) => toggleIn(l, t))} /> {JOB_TYPE_LABELS[t]}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Work modes</legend>
            <div className="flex flex-wrap gap-4">
              {WORK_MODES.map((m) => (
                <label key={m} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={workModes.includes(m)} onChange={() => setWorkModes((l) => toggleIn(l, m))} /> {WORK_MODE_LABELS[m]}
                </label>
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</Button>
    </form>
  );
}

export default function ProfilePage() {
  useDocumentTitle('Profile');
  const { data, isLoading, isError, error, refetch } = useProfile();
  return (
    <>
      <DashboardHeader title="Profile" description="Tell us a little about yourself to get better recommendations. Everything except your name is optional." />
      {isError ? <ErrorState error={error} onRetry={() => refetch()} /> : isLoading || !data ? <Skeleton className="h-96 rounded-xl" /> : <ProfileForm profile={data} />}
    </>
  );
}
