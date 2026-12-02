import { BuildingIcon, LayersIcon, MapPinIcon, SearchIcon, SparklesIcon, XIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { useCategories, useCompanies, useLocations, useSkills } from '@/hooks/use-jobs';
import { cn } from '@/lib/utils';

export interface SearchParams {
  q?: string;
  location?: string;
  category?: string;
  skill?: string;
  company?: string;
}

/** Turns the search form into the same query keys the jobs page reads from the URL. */
export function searchParamsToPath(p: SearchParams): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(p)) if (value) sp.set(key, value);
  const qs = sp.toString();
  return `/jobs${qs ? `?${qs}` : ''}`;
}

const fieldClass = 'h-12 border-0 bg-transparent pl-10 text-[15px] shadow-none focus-visible:ring-0 sm:text-sm';
const iconClass = 'pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground';

/**
 * Multi-field job search. Skill and company are typed, then matched against the API's own lists on submit,
 * so a search never sends a name the API does not know.
 */
export function HeroSearch({ onSearch, className, placeholder }: { onSearch?: (path: string) => void; className?: string; placeholder?: string }) {
  const ids = { q: useId(), location: useId(), category: useId(), skill: useId(), company: useId(), err: useId() };
  const { data: locations } = useLocations();
  const { data: categories } = useCategories();
  const { data: skills } = useSkills();
  const { data: companies } = useCompanies({ limit: 50 });

  const [keyword, setKeyword] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('');
  const [skillText, setSkillText] = useState('');
  const [companyText, setCompanyText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const hasAny = Boolean(keyword || location || category || skillText || companyText);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const skill = skillText.trim();
    const company = companyText.trim();
    const skillSlug = skill ? skills?.find((s) => s.name.toLowerCase() === skill.toLowerCase())?.slug : undefined;
    const companySlug = company
      ? companies?.items.find((c) => c.name.toLowerCase() === company.toLowerCase())?.slug
      : undefined;

    if (skill && !skillSlug) {
      setError(`"${skill}" is not in our skills list yet. Pick a suggestion or search it in the keyword box.`);
      return;
    }
    if (company && !companySlug) {
      setError(`Pick a company from the suggestions, or search "${company}" in the keyword box.`);
      return;
    }
    setError(null);
    const path = searchParamsToPath({
      q: keyword.trim() || undefined,
      location: location || undefined,
      category: category || undefined,
      skill: skillSlug,
      company: companySlug,
    });
    onSearch?.(path);
  };

  const clear = () => {
    setKeyword('');
    setLocation('');
    setCategory('');
    setSkillText('');
    setCompanyText('');
    setError(null);
  };

  return (
    <form
      role="search"
      aria-label="Search jobs"
      onSubmit={submit}
      noValidate
      className={cn('rounded-2xl border border-border bg-card p-2 shadow-pop', className)}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-stretch">
        <div className="relative min-w-0 flex-1">
          <label htmlFor={ids.q} className="sr-only">
            Job title, skill or company
          </label>
          <SearchIcon className={iconClass} aria-hidden />
          <Input
            id={ids.q}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            maxLength={120}
            autoComplete="off"
            placeholder={placeholder || 'Job title, keyword or company'}
            className={fieldClass}
          />
        </div>

        <div className="relative sm:w-56 sm:border-l sm:border-border">
          <label htmlFor={ids.location} className="sr-only">
            Location
          </label>
          <MapPinIcon className={iconClass} aria-hidden />
          <Select
            id={ids.location}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className={cn(fieldClass, 'pr-8')}
          >
            <option value="">All India</option>
            {locations?.map((l) => (
              <option key={l.slug} value={l.slug}>
                {l.name}
                {l.openJobs ? ` (${l.openJobs})` : ''}
              </option>
            ))}
          </Select>
        </div>

        <Button type="submit" size="lg" className="h-12 px-6 sm:shrink-0">
          <SearchIcon /> Search jobs
        </Button>
      </div>

      <div className="mt-2 grid gap-2 border-t border-border px-1 pt-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center">
        <div className="relative">
          <label htmlFor={ids.category} className="sr-only">
            Category
          </label>
          <LayersIcon className={cn(iconClass, 'left-3')} aria-hidden />
          <Select id={ids.category} value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 border-0 bg-muted/60 pl-9 text-sm shadow-none">
            <option value="">All categories</option>
            {categories?.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="relative">
          <label htmlFor={ids.skill} className="sr-only">
            Skill
          </label>
          <SparklesIcon className={cn(iconClass, 'left-3')} aria-hidden />
          <Input
            id={ids.skill}
            list={`${ids.skill}-list`}
            value={skillText}
            onChange={(e) => setSkillText(e.target.value)}
            autoComplete="off"
            placeholder="Skill, e.g. Excel"
            className="h-10 border-0 bg-muted/60 pl-9 text-sm shadow-none"
          />
          <datalist id={`${ids.skill}-list`}>
            {skills?.map((s) => (
              <option key={s.slug} value={s.name} />
            ))}
          </datalist>
        </div>

        <div className="relative">
          <label htmlFor={ids.company} className="sr-only">
            Company
          </label>
          <BuildingIcon className={cn(iconClass, 'left-3')} aria-hidden />
          <Input
            id={ids.company}
            list={`${ids.company}-list`}
            value={companyText}
            onChange={(e) => setCompanyText(e.target.value)}
            autoComplete="off"
            placeholder="Company name"
            className="h-10 border-0 bg-muted/60 pl-9 text-sm shadow-none"
          />
          <datalist id={`${ids.company}-list`}>
            {companies?.items.map((c) => (
              <option key={c.slug} value={c.name} />
            ))}
          </datalist>
        </div>

        {hasAny ? (
          <Button type="button" variant="ghost" size="sm" onClick={clear} className="justify-self-start text-muted-foreground sm:justify-self-end">
            <XIcon /> Clear
          </Button>
        ) : (
          <span className="hidden sm:block" aria-hidden />
        )}
      </div>

      {error && (
        <p id={ids.err} role="alert" className="px-3 pb-1 pt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
