import {
  DEADLINE_WITHIN,
  DEADLINE_WITHIN_LABELS,
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_SECTOR_LABELS,
  JOB_TYPE_LABELS,
  POSTED_WITHIN,
  POSTED_WITHIN_LABELS,
  WORK_MODE_LABELS,
  type FacetOption,
  type JobFacets,
  type JobListQueryInput,
} from '@jobsetu/shared';
import { useCallback, useState } from 'react';
import { FacetGroup } from '@/components/jobs/facet-group';
import { Button } from '@/components/ui/button';
import { Checkbox, Select } from '@/components/ui/form-controls';
import { SheetClose } from '@/components/ui/sheet';
import { useJobFilters } from '@/hooks/use-job-filters';
import { humanize } from '@/lib/filter-chips';
import { formatCount } from '@/lib/format';

const LPA = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50] as const;
const STIPEND = [5000, 10000, 15000, 20000, 25000, 30000, 40000, 50000] as const;
const YEARS = Array.from({ length: 16 }, (_, i) => i);

/** The four opportunity types, each mapped to the underlying filter values it switches on. */
const OPPORTUNITIES = [
  { id: 'fresher', label: 'Fresher jobs', key: 'experienceLevel', values: ['fresher'] },
  { id: 'experienced', label: 'Experienced', key: 'experienceLevel', values: ['mid', 'senior', 'lead'] },
  { id: 'internship', label: 'Internships', key: 'jobType', values: ['internship'] },
  { id: 'government', label: 'Government & PSU', key: 'sector', values: ['government', 'psu'] },
] as const;

type ArrayKey = 'experienceLevel' | 'jobType' | 'sector' | 'workMode' | 'category' | 'industry' | 'skill' | 'state' | 'location' | 'company' | 'education' | 'batch';

interface Props {
  /** Route-owned filter keys. Their groups are hidden because the page already scopes by them. */
  locked?: string[];
  facets?: JobFacets;
}

const isLocked = (locked: string[], ...keys: string[]) => keys.some((k) => locked.includes(k));

/** Option list for a facet group. Batch years are numbers in the data and strings in the URL. */
const opts = (list: FacetOption[] | undefined) => list ?? [];

/**
 * Every filter group on the jobs page. Counts come from the API facets for the current results, so an option shows
 * how many jobs it would match. Range and date controls only offer values that keep the range valid.
 */
export function JobFilters({ locked = [], facets }: Props) {
  const { urlFilters: f, update, toggle, activeCount, clear } = useJobFilters();
  const counts = facets?.options;

  const countOf = useCallback(
    (list: FacetOption[] | undefined, value: string) => list?.find((o) => o.value === value)?.count ?? 0,
    [],
  );

  const setArray = (key: ArrayKey, next: string[]) => update({ [key]: next.length ? next : undefined } as JobListQueryInput);

  /** Opportunity types switch on or off all the values they stand for. */
  const toggleOpportunity = (o: (typeof OPPORTUNITIES)[number]) => {
    const current = (f[o.key as ArrayKey] as string[] | undefined) ?? [];
    const on = o.values.every((v) => current.includes(v));
    const next = on ? current.filter((v) => !(o.values as readonly string[]).includes(v)) : [...current, ...o.values.filter((v) => !current.includes(v))];
    setArray(o.key as ArrayKey, next);
  };
  const opportunityCount = (o: (typeof OPPORTUNITIES)[number]) => {
    if (o.key === 'experienceLevel') return o.values.reduce((n, v) => n + countOf(counts?.experienceLevel, v), 0);
    if (o.key === 'jobType') return countOf(counts?.jobType, o.values[0]);
    return o.values.reduce((n, v) => n + countOf(counts?.sector, v), 0);
  };

  // Range pairs keep min ≤ max. Setting one side past the other moves the other side too, so a 422 is never sent.
  const setExpRange = (min?: number, max?: number) => {
    let lo = min;
    let hi = max;
    if (lo !== undefined && hi !== undefined && lo > hi) {
      if (min !== undefined) hi = lo;
      else lo = hi;
    }
    update({ expMin: lo, expMax: hi });
  };

  const [pay, setPay] = useState<'annual' | 'stipend'>(f.stipendMin !== undefined || f.stipendMax !== undefined ? 'stipend' : 'annual');
  const setSalaryRange = (min?: number, max?: number) => {
    let lo = min;
    let hi = max;
    if (lo !== undefined && hi !== undefined && lo > hi) {
      if (min !== undefined) hi = lo;
      else lo = hi;
    }
    if (pay === 'annual') update({ salaryMin: lo, salaryMax: hi });
    else update({ stipendMin: lo, stipendMax: hi });
  };

  const salaryActive = f.salaryMin !== undefined || f.salaryMax !== undefined || f.stipendMin !== undefined || f.stipendMax !== undefined;
  const parse = (v: string) => (v === '' ? undefined : Number(v));

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Filters</h2>
        {activeCount > 0 && (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={clear} aria-label={`Clear all ${activeCount} filters`}>
            Clear all ({activeCount})
          </Button>
        )}
      </div>

      {!isLocked(locked, 'experienceLevel', 'jobType', 'sector') && (
        <fieldset className="space-y-2.5">
          <legend className="mb-2 text-sm font-semibold">Opportunity</legend>
          <ul className="space-y-1.5">
            {OPPORTUNITIES.map((o) => {
              const current = (f[o.key as ArrayKey] as string[] | undefined) ?? [];
              const checked = o.values.every((v) => current.includes(v));
              const count = opportunityCount(o);
              const unavailable = count === 0 && !checked;
              const id = `opp-${o.id}`;
              return (
                <li key={o.id}>
                  <label htmlFor={id} className={`flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1 text-sm hover:bg-secondary/60 ${unavailable ? 'cursor-not-allowed opacity-60' : ''}`}>
                    <Checkbox id={id} checked={checked} disabled={unavailable} onChange={() => toggleOpportunity(o)} />
                    <span className="flex-1">{o.label}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{formatCount(count)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      {!isLocked(locked, 'experienceLevel') && (
        <FacetGroup
          title="Experience level"
          options={opts(counts?.experienceLevel)}
          selected={f.experienceLevel ?? []}
          onToggle={(v) => toggle('experienceLevel', v)}
          labelFor={(v) => EXPERIENCE_LEVEL_LABELS[v as keyof typeof EXPERIENCE_LEVEL_LABELS] ?? v}
        />
      )}

      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-sm font-semibold">Years of experience</legend>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs text-muted-foreground">
            From
            <Select aria-label="Minimum years of experience" value={f.expMin ?? ''} onChange={(e) => setExpRange(parse(e.target.value), f.expMax)} className="h-9 text-sm">
              <option value="">Any</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y} {y === 1 ? 'year' : 'years'}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            To
            <Select aria-label="Maximum years of experience" value={f.expMax ?? ''} onChange={(e) => setExpRange(f.expMin, parse(e.target.value))} className="h-9 text-sm">
              <option value="">Any</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y} {y === 1 ? 'year' : 'years'}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </fieldset>

      {!isLocked(locked, 'jobType') && (
        <FacetGroup
          title="Employment type"
          options={opts(counts?.jobType)}
          selected={f.jobType ?? []}
          onToggle={(v) => toggle('jobType', v)}
          labelFor={(v) => JOB_TYPE_LABELS[v as keyof typeof JOB_TYPE_LABELS] ?? v}
        />
      )}

      {!isLocked(locked, 'workMode') && (
        <FacetGroup
          title="Work mode"
          options={opts(counts?.workMode)}
          selected={f.workMode ?? []}
          onToggle={(v) => toggle('workMode', v)}
          labelFor={(v) => WORK_MODE_LABELS[v as keyof typeof WORK_MODE_LABELS] ?? v}
        />
      )}

      {!isLocked(locked, 'salaryMin', 'salaryMax', 'stipendMin', 'stipendMax') && (
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-semibold">Salary</legend>
          <div role="group" aria-label="Pay basis" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
            {(['annual', 'stipend'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={pay === mode}
                onClick={() => setPay(mode)}
                className={`rounded-md px-2 py-1.5 font-medium transition-colors ${pay === mode ? 'bg-card shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {mode === 'annual' ? 'Yearly (LPA)' : 'Monthly stipend'}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs text-muted-foreground">
              {pay === 'annual' ? 'Minimum' : 'Minimum / month'}
              <Select
                aria-label={pay === 'annual' ? 'Minimum salary in lakh per annum' : 'Minimum monthly stipend'}
                value={(pay === 'annual' ? f.salaryMin : f.stipendMin) ?? ''}
                onChange={(e) => setSalaryRange(parse(e.target.value), pay === 'annual' ? f.salaryMax : f.stipendMax)}
                className="h-9 text-sm"
              >
                <option value="">Any</option>
                {pay === 'annual'
                  ? LPA.map((l) => (
                      <option key={l} value={l * 100_000}>
                        ₹{l} LPA
                      </option>
                    ))
                  : STIPEND.map((s) => (
                      <option key={s} value={s}>
                        ₹{formatCount(s)}
                      </option>
                    ))}
              </Select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              {pay === 'annual' ? 'Maximum' : 'Maximum / month'}
              <Select
                aria-label={pay === 'annual' ? 'Maximum salary in lakh per annum' : 'Maximum monthly stipend'}
                value={(pay === 'annual' ? f.salaryMax : f.stipendMax) ?? ''}
                onChange={(e) => setSalaryRange(pay === 'annual' ? f.salaryMin : f.stipendMin, parse(e.target.value))}
                className="h-9 text-sm"
              >
                <option value="">Any</option>
                {pay === 'annual'
                  ? LPA.map((l) => (
                      <option key={l} value={l * 100_000}>
                        ₹{l} LPA
                      </option>
                    ))
                  : STIPEND.map((s) => (
                      <option key={s} value={s}>
                        ₹{formatCount(s)}
                      </option>
                    ))}
              </Select>
            </label>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={Boolean(f.includeUndisclosed)}
              disabled={!salaryActive}
              onChange={(e) => update({ includeUndisclosed: e.target.checked || undefined })}
            />
            <span className={salaryActive ? '' : 'text-muted-foreground'}>
              Include jobs that don’t disclose pay
              <span className="block text-xs text-muted-foreground">Listings without a published salary are hidden when a range is set.</span>
            </span>
          </label>
        </fieldset>
      )}

      {!isLocked(locked, 'category') && (
        <FacetGroup
          title="Category"
          options={opts(counts?.category)}
          selected={f.category ?? []}
          onToggle={(v) => toggle('category', v)}
          labelFor={humanize}
        />
      )}

      {!isLocked(locked, 'industry') && (
        <FacetGroup
          title="Industry"
          options={opts(counts?.industry)}
          selected={f.industry ?? []}
          onToggle={(v) => toggle('industry', v)}
          searchable
          labelFor={humanize}
        />
      )}

      {!isLocked(locked, 'skill') && (
        <FacetGroup
          title="Skills & technologies"
          options={opts(counts?.skill)}
          selected={f.skill ?? []}
          onToggle={(v) => toggle('skill', v)}
          searchable
          limit={8}
          labelFor={humanize}
        />
      )}

      {!isLocked(locked, 'state') && (
        <FacetGroup
          title="State"
          options={opts(counts?.state)}
          selected={f.state ?? []}
          onToggle={(v) => toggle('state', v)}
          labelFor={humanize}
        />
      )}

      {!isLocked(locked, 'location') && (
        <FacetGroup
          title="City & work location"
          options={opts(counts?.location)}
          selected={f.location ?? []}
          onToggle={(v) => toggle('location', v)}
          searchable
          limit={8}
          labelFor={humanize}
        />
      )}

      {!isLocked(locked, 'company') && (
        <FacetGroup
          title="Company"
          options={opts(counts?.company)}
          selected={f.company ?? []}
          onToggle={(v) => toggle('company', v)}
          searchable
          labelFor={humanize}
        />
      )}

      {!isLocked(locked, 'education') && (
        <FacetGroup
          title="Education"
          options={opts(counts?.education)}
          selected={f.education ?? []}
          onToggle={(v) => toggle('education', v)}
          labelFor={(v) => EDUCATION_LEVEL_LABELS[v as keyof typeof EDUCATION_LEVEL_LABELS] ?? v}
          emptyText="No listings with a stated education requirement match."
        />
      )}

      {!isLocked(locked, 'batch') && (
        <FacetGroup
          title="Graduation batch"
          options={opts(counts?.batch)}
          selected={(f.batch ?? []).map(String)}
          onToggle={(v) => update({ batch: (f.batch ?? []).includes(Number(v)) ? (f.batch ?? []).filter((b) => b !== Number(v)) : [...(f.batch ?? []), Number(v)] })}
          labelFor={(v) => `Batch ${v}`}
        />
      )}

      {!isLocked(locked, 'sector') && (
        <FacetGroup
          title="Sector"
          options={opts(counts?.sector)}
          selected={f.sector ?? []}
          onToggle={(v) => toggle('sector', v)}
          labelFor={(v) => JOB_SECTOR_LABELS[v as keyof typeof JOB_SECTOR_LABELS] ?? v}
        />
      )}

      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-sm font-semibold">Deadline & posting</legend>
        <label className="block space-y-1 text-xs text-muted-foreground">
          Application deadline
          <Select aria-label="Application deadline" value={f.deadlineWithin ?? ''} onChange={(e) => update({ deadlineWithin: (e.target.value || undefined) as JobListQueryInput['deadlineWithin'] })} className="h-9 text-sm">
            <option value="">Any deadline</option>
            {DEADLINE_WITHIN.map((d) => (
              <option key={d} value={d}>
                {DEADLINE_WITHIN_LABELS[d]}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1 text-xs text-muted-foreground">
          Date posted
          <Select aria-label="Date posted" value={f.postedWithin ?? ''} onChange={(e) => update({ postedWithin: (e.target.value || undefined) as JobListQueryInput['postedWithin'] })} className="h-9 text-sm">
            <option value="">Any time</option>
            {POSTED_WITHIN.map((p) => (
              <option key={p} value={p}>
                {POSTED_WITHIN_LABELS[p]}
              </option>
            ))}
          </Select>
        </label>
      </fieldset>

      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-sm font-semibold">Listings</legend>
        {[
          { key: 'verified', label: 'Verified companies only', count: facets?.verified ?? 0 },
          { key: 'featured', label: 'Featured jobs', count: facets?.featured ?? 0 },
          { key: 'drive', label: 'Walk-ins & hiring drives', count: facets?.drive ?? 0 },
        ].map((item) => {
          const checked = Boolean(f[item.key as 'verified' | 'featured' | 'drive']);
          const unavailable = item.count === 0 && !checked;
          const id = `flag-${item.key}`;
          return (
            <label key={item.key} htmlFor={id} className={`flex cursor-pointer items-center gap-2.5 text-sm ${unavailable ? 'cursor-not-allowed opacity-60' : ''}`}>
              <Checkbox
                id={id}
                checked={checked}
                disabled={unavailable}
                onChange={(e) => update({ [item.key]: e.target.checked || undefined } as JobListQueryInput)}
              />
              <span className="flex-1">{item.label}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{formatCount(item.count)}</span>
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}

/** Footer for the mobile sheet: clears everything and closes the drawer on "Show results". */
export function FilterSheetFooter({ count, onClear, activeCount }: { count?: number; onClear: () => void; activeCount: number }) {
  return (
    <div className="sticky bottom-0 flex gap-2 border-t bg-background p-4">
      <Button variant="outline" className="flex-1" onClick={onClear} disabled={activeCount === 0}>
        Clear all
      </Button>
      <SheetClose asChild>
        <Button className="flex-1">{count === undefined ? 'Show results' : `Show ${formatCount(count)} results`}</Button>
      </SheetClose>
    </div>
  );
}

