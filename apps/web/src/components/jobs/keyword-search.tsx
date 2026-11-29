import { BriefcaseIcon, BuildingIcon, ClockIcon, LayersIcon, MapPinIcon, SearchIcon, SparklesIcon, TrendingUpIcon, XIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useRecentSearches } from '@/hooks/use-recent-searches';
import { useDebounced } from '@/hooks/use-browser';
import { useSearchSuggestions } from '@/hooks/use-jobs';
import type { NamedKind } from '@/lib/filter-chips';
import { paths } from '@/lib/routes';
import { POPULAR_SEARCHES } from '@/lib/site';
import { cn } from '@/lib/utils';

type Option =
  | { key: string; group: string; label: string; sub?: string; icon: typeof SearchIcon; kind: 'text'; text: string }
  | { key: string; group: string; label: string; sub?: string; icon: typeof SearchIcon; kind: 'job'; slug: string }
  | { key: string; group: string; label: string; sub?: string; icon: typeof SearchIcon; kind: 'filter'; filter: NamedKind; slug: string };

interface Props {
  /** The keyword in the URL. The box follows it when the user goes back or forward. */
  value: string;
  /** Runs a keyword search. An empty string clears the keyword. */
  onSubmit: (term: string) => void;
  /** A suggested company, skill, category or city is applied as a filter, not as text. */
  onPickFilter: (kind: NamedKind, slug: string, label: string) => void;
  className?: string;
}

/**
 * Keyword box with suggestions. Suggestions come from the API after a short pause, and recent and popular searches
 * show when the box is empty. Arrow keys move through the list, Enter picks, Escape closes.
 */
export function KeywordSearch({ value, onSubmit, onPickFilter, className }: Props) {
  const navigate = useNavigate();
  const listId = useId();
  const [term, setTerm] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const debounced = useDebounced(term.trim(), 250);
  const suggestions = useSearchSuggestions(debounced);
  const { recent, add: rememberSearch, clear: clearRecent } = useRecentSearches();
  const input = useRef<HTMLInputElement>(null);

  // Follow the URL: back/forward or a removed chip changes the keyword.
  useEffect(() => setTerm(value), [value]);

  const options = useMemo<Option[]>(() => {
    const out: Option[] = [];
    const typed = term.trim();
    if (!typed) {
      recent.forEach((r) => out.push({ key: `recent-${r}`, group: 'Recent searches', label: r, icon: ClockIcon, kind: 'text', text: r }));
      POPULAR_SEARCHES.slice(0, 5).forEach((p) =>
        out.push({ key: `popular-${p}`, group: 'Popular searches', label: p, icon: TrendingUpIcon, kind: 'text', text: p }),
      );
      return out;
    }
    const s = suggestions.data;
    s?.jobs.forEach((j) => out.push({ key: `job-${j.slug}`, group: 'Jobs', label: j.title, sub: j.company, icon: BriefcaseIcon, kind: 'job', slug: j.slug }));
    s?.companies.forEach((c) => out.push({ key: `co-${c.slug}`, group: 'Companies', label: c.name, icon: BuildingIcon, kind: 'filter', filter: 'company', slug: c.slug }));
    s?.skills.forEach((k) => out.push({ key: `sk-${k.slug}`, group: 'Skills', label: k.name, icon: SparklesIcon, kind: 'filter', filter: 'skill', slug: k.slug }));
    s?.categories.forEach((c) => out.push({ key: `cat-${c.slug}`, group: 'Categories', label: c.name, icon: LayersIcon, kind: 'filter', filter: 'category', slug: c.slug }));
    s?.locations.forEach((l) => out.push({ key: `loc-${l.slug}`, group: 'Cities', label: l.name, icon: MapPinIcon, kind: 'filter', filter: 'location', slug: l.slug }));
    out.push({ key: 'search-text', group: 'Search', label: `Search for “${typed}”`, icon: SearchIcon, kind: 'text', text: typed });
    return out;
  }, [term, recent, suggestions.data]);

  const listOpen = open && options.length > 0;
  const activeOption = listOpen && active >= 0 ? options[active] : undefined;

  const submitText = (text: string) => {
    rememberSearch(text);
    setTerm(text);
    setOpen(false);
    setActive(-1);
    onSubmit(text);
  };

  const choose = (o: Option) => {
    if (o.kind === 'text') return submitText(o.text);
    if (o.kind === 'job') {
      setOpen(false);
      return navigate(paths.job(o.slug));
    }
    setTerm('');
    setOpen(false);
    setActive(-1);
    onPickFilter(o.filter, o.slug, o.label);
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (activeOption) return choose(activeOption);
    submitText(term.trim());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i + 1) % options.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (options.length ? (i <= 0 ? options.length - 1 : i - 1) : -1));
    } else if (e.key === 'Escape') {
      if (listOpen) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      }
    }
  };

  return (
    <form role="search" aria-label="Search jobs" onSubmit={onFormSubmit} className={cn('relative', className)}>
      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-1.5 shadow-xs sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded={listOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeOption ? `${listId}-${active}` : undefined}
            aria-label="Keyword: job title, skill, company, category or city"
            autoComplete="off"
            maxLength={120}
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
            onKeyDown={onKeyDown}
            placeholder="Job title, skill, company or city"
            className="h-11 w-full rounded-lg bg-transparent pl-10 pr-9 text-[15px] outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40"
          />
          {term && (
            <button
              type="button"
              aria-label="Clear keyword"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setTerm('');
                setActive(-1);
                input.current?.focus();
                onSubmit('');
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <XIcon className="size-4" />
            </button>
          )}
        </div>
        <Button type="submit" size="lg" className="h-11 sm:px-6">
          <SearchIcon /> Search
        </Button>
      </div>

      {listOpen && (
        <div className="absolute left-0 right-0 top-full z-40 mt-2 max-h-[min(24rem,70vh)] overflow-y-auto rounded-xl border border-border bg-popover p-2 shadow-pop">
          <ul id={listId} role="listbox" aria-label="Search suggestions" className="space-y-0.5">
            {options.map((o, i) => {
              const header = i === 0 || options[i - 1]!.group !== o.group;
              const Icon = o.icon;
              return (
                <li key={o.key} role="presentation">
                  {header && (
                    <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground first:pt-1">
                      {o.group}
                    </p>
                  )}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(o)}
                    className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm', i === active ? 'bg-primary-soft text-primary' : 'text-foreground')}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.sub && <span className="max-w-[40%] truncate text-xs text-muted-foreground">{o.sub}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          {!term.trim() && recent.length > 0 && (
            <div className="mt-1 flex justify-end border-t pt-2">
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={clearRecent} className="px-3 text-xs font-medium text-muted-foreground hover:text-foreground">
                Clear recent searches
              </button>
            </div>
          )}
          {term.trim().length >= 2 && suggestions.isError && (
            <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">
              Suggestions are unavailable right now. Press Enter to search anyway.
            </p>
          )}
        </div>
      )}
    </form>
  );
}
