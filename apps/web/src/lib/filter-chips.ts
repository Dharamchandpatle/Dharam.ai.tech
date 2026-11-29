import {
  DEADLINE_WITHIN_LABELS,
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_SECTOR_LABELS,
  JOB_TYPE_LABELS,
  POSTED_WITHIN_LABELS,
  WORK_MODE_LABELS,
  type JobListQuery,
  type JobListQueryInput,
} from '@jobsetu/shared';
import { formatCount } from './format';

/** Which slug-valued filter a label belongs to. Used to look up display names. */
export type NamedKind = 'category' | 'industry' | 'location' | 'state' | 'company' | 'skill';

export interface FilterChip {
  id: string;
  label: string;
  /** Patch that removes just this chip's value. */
  remove: JobListQueryInput;
}

export type LabelOf = (kind: NamedKind, slug: string) => string;

/** Fallback when a slug has no known name yet: "bengaluru" → "Bengaluru". */
export function humanize(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
}

const rupeesLpa = (value: number) => {
  const lakhs = value / 100_000;
  return `₹${Number.isInteger(lakhs) ? lakhs : lakhs.toFixed(1)} LPA`;
};
const rupeesMonth = (value: number) => `₹${formatCount(value)}/month`;

function without<T>(list: T[] | undefined, value: T): T[] | undefined {
  const rest = (list ?? []).filter((v) => v !== value);
  return rest.length ? rest : undefined;
}

/**
 * One chip per active value, so every selection can be removed on its own. Works from the URL-owned filters, so
 * route-locked scope (for example "Fresher jobs") never shows as a removable chip.
 */
export function buildFilterChips(f: JobListQuery, labelOf: LabelOf): FilterChip[] {
  const chips: FilterChip[] = [];

  if (f.q) chips.push({ id: 'q', label: `“${f.q}”`, remove: { q: undefined } });

  const listChips = <K extends keyof JobListQuery & string>(
    key: K,
    values: string[] | undefined,
    label: (v: string) => string,
  ) => {
    for (const v of values ?? []) {
      chips.push({ id: `${key}:${v}`, label: label(v), remove: { [key]: without(values, v) } as JobListQueryInput });
    }
  };

  listChips('category', f.category, (v) => labelOf('category', v));
  listChips('industry', f.industry, (v) => labelOf('industry', v));
  listChips('state', f.state, (v) => labelOf('state', v));
  listChips('location', f.location, (v) => labelOf('location', v));
  listChips('company', f.company, (v) => labelOf('company', v));
  listChips('skill', f.skill, (v) => labelOf('skill', v));
  listChips('education', f.education, (v) => EDUCATION_LEVEL_LABELS[v as keyof typeof EDUCATION_LEVEL_LABELS] ?? v);
  listChips('batch', f.batch?.map(String), (v) => `Batch ${v}`);
  listChips('jobType', f.jobType, (v) => JOB_TYPE_LABELS[v as keyof typeof JOB_TYPE_LABELS] ?? v);
  listChips('workMode', f.workMode, (v) => WORK_MODE_LABELS[v as keyof typeof WORK_MODE_LABELS] ?? v);
  listChips('experienceLevel', f.experienceLevel, (v) => EXPERIENCE_LEVEL_LABELS[v as keyof typeof EXPERIENCE_LEVEL_LABELS] ?? v);
  listChips('sector', f.sector, (v) => JOB_SECTOR_LABELS[v as keyof typeof JOB_SECTOR_LABELS] ?? v);

  if (f.expMin !== undefined || f.expMax !== undefined) {
    const lo = f.expMin ?? 0;
    const hi = f.expMax;
    const label = hi === undefined ? `${lo}+ yrs experience` : `${lo}–${hi} yrs experience`;
    chips.push({ id: 'exp', label, remove: { expMin: undefined, expMax: undefined } });
  }

  if (f.salaryMin !== undefined || f.salaryMax !== undefined) {
    const label =
      f.salaryMax === undefined
        ? `${rupeesLpa(f.salaryMin ?? 0)}+`
        : f.salaryMin === undefined
          ? `Up to ${rupeesLpa(f.salaryMax)}`
          : `${rupeesLpa(f.salaryMin)} – ${rupeesLpa(f.salaryMax)}`;
    chips.push({ id: 'salary', label, remove: { salaryMin: undefined, salaryMax: undefined } });
  }

  if (f.stipendMin !== undefined || f.stipendMax !== undefined) {
    const label =
      f.stipendMax === undefined
        ? `${rupeesMonth(f.stipendMin ?? 0)}+ stipend`
        : f.stipendMin === undefined
          ? `Stipend up to ${rupeesMonth(f.stipendMax)}`
          : `Stipend ${rupeesMonth(f.stipendMin)} – ${rupeesMonth(f.stipendMax)}`;
    chips.push({ id: 'stipend', label, remove: { stipendMin: undefined, stipendMax: undefined } });
  }

  if (f.includeUndisclosed && (f.salaryMin !== undefined || f.salaryMax !== undefined || f.stipendMin !== undefined || f.stipendMax !== undefined)) {
    chips.push({ id: 'undisclosed', label: 'Incl. undisclosed pay', remove: { includeUndisclosed: undefined } });
  }

  if (f.postedWithin) chips.push({ id: 'posted', label: POSTED_WITHIN_LABELS[f.postedWithin], remove: { postedWithin: undefined } });
  if (f.deadlineWithin) chips.push({ id: 'deadline', label: DEADLINE_WITHIN_LABELS[f.deadlineWithin], remove: { deadlineWithin: undefined } });
  if (f.verified) chips.push({ id: 'verified', label: 'Verified companies', remove: { verified: undefined } });
  if (f.featured) chips.push({ id: 'featured', label: 'Featured', remove: { featured: undefined } });
  if (f.drive) chips.push({ id: 'drive', label: 'Walk-ins & drives', remove: { drive: undefined } });

  return chips;
}
