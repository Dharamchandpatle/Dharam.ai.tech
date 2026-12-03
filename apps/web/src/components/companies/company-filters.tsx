import { JOB_SECTOR_LABELS, type CompanyDirectoryFacets } from '@jobsetu/shared';
import { FacetGroup } from '@/components/jobs/facet-group';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/form-controls';
import { useCompanyFilters } from '@/hooks/use-company-filters';
import { humanize } from '@/lib/filter-chips';

const LPA = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50] as const;

/**
 * Directory filters. Industries and company types count companies; categories, locations and batches count open
 * listings, and say so, because a company can have several.
 */
export function CompanyFilters({ facets }: { facets?: CompanyDirectoryFacets }) {
  const { filters: f, update, clear, activeCount } = useCompanyFilters();
  const toggle = (key: 'industry' | 'category' | 'location' | 'jobType', value: string) => {
    const current = (f[key] as string[] | undefined) ?? [];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    update({ [key]: next.length ? next : undefined } as never);
  };

  return (
    <div className="space-y-7">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Filter companies</h2>
        {activeCount > 0 && (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={clear}>
            Clear all ({activeCount})
          </Button>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">Company name</legend>
        <Input
          type="search"
          aria-label="Search companies by name"
          placeholder="Search by name"
          defaultValue={f.q ?? ''}
          key={f.q ?? ''}
          onKeyDown={(e) => {
            if (e.key === 'Enter') update({ q: (e.target as HTMLInputElement).value.trim() || undefined });
          }}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v !== (f.q ?? '')) update({ q: v || undefined });
          }}
          className="h-9 text-sm"
        />
      </fieldset>

      <FacetGroup
        title="Industry"
        options={facets?.industries ?? []}
        selected={f.industry ?? []}
        onToggle={(v) => toggle('industry', v)}
        searchable
        labelFor={humanize}
      />

      <FacetGroup
        title="Company type"
        options={(facets?.types ?? []).map((t) => ({ ...t, label: JOB_SECTOR_LABELS[t.value as keyof typeof JOB_SECTOR_LABELS] ?? t.label }))}
        selected={f.type ? [f.type] : []}
        onToggle={(v) => update({ type: f.type === v ? undefined : (v as never) })}
      />

      <FacetGroup
        title="Hiring category (open roles)"
        options={facets?.categories ?? []}
        selected={f.category ?? []}
        onToggle={(v) => toggle('category', v)}
        searchable
        labelFor={humanize}
      />

      <FacetGroup
        title="Location (open roles)"
        options={facets?.locations ?? []}
        selected={f.location ?? []}
        onToggle={(v) => toggle('location', v)}
        searchable
        labelFor={humanize}
      />

      <FacetGroup
        title="Graduation batch (open roles)"
        options={facets?.batches ?? []}
        selected={(f.batch ?? []).map(String)}
        onToggle={(v) => {
          const n = Number(v);
          const current = f.batch ?? [];
          const next = current.includes(n) ? current.filter((b) => b !== n) : [...current, n];
          update({ batch: next.length ? next : undefined });
        }}
        labelFor={(v) => `Batch ${v}`}
      />

      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-sm font-semibold">Annual salary (disclosed pay)</legend>
        <div className="grid grid-cols-2 gap-2">
          <Select
            aria-label="Minimum annual salary"
            value={f.salaryMin ?? ''}
            onChange={(e) => {
              const v = e.target.value === '' ? undefined : Number(e.target.value);
              update({ salaryMin: v, salaryMax: v !== undefined && f.salaryMax !== undefined && f.salaryMax < v ? v : f.salaryMax });
            }}
            className="h-9 text-sm"
          >
            <option value="">Min: any</option>
            {LPA.map((l) => (
              <option key={l} value={l * 100_000}>
                ₹{l} LPA
              </option>
            ))}
          </Select>
          <Select
            aria-label="Maximum annual salary"
            value={f.salaryMax ?? ''}
            onChange={(e) => {
              const v = e.target.value === '' ? undefined : Number(e.target.value);
              update({ salaryMax: v, salaryMin: v !== undefined && f.salaryMin !== undefined && f.salaryMin > v ? v : f.salaryMin });
            }}
            className="h-9 text-sm"
          >
            <option value="">Max: any</option>
            {LPA.map((l) => (
              <option key={l} value={l * 100_000}>
                ₹{l} LPA
              </option>
            ))}
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">Only companies with a listing that publishes pay in this range are shown.</p>
      </fieldset>

      <fieldset className="space-y-2.5">
        <legend className="mb-2 text-sm font-semibold">Status</legend>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox checked={Boolean(f.hasOpenJobs)} onChange={(e) => update({ hasOpenJobs: e.target.checked || undefined })} />
          Hiring now (has open roles)
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox checked={Boolean(f.verified)} onChange={(e) => update({ verified: e.target.checked || undefined })} />
          Verified by DharamAiTech only
        </label>
      </fieldset>
    </div>
  );
}
