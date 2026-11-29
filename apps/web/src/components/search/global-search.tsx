import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { BuildingIcon, BriefcaseIcon, LayersIcon, MapPinIcon, SearchIcon, SparklesIcon, XIcon } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useMemo, useState, type ReactNode, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCategories, useLocations, useSkills } from '@/hooks/use-jobs';
import { useDebounced } from '@/hooks/use-browser';
import { ROUTES, paths } from '@/lib/routes';
import { POPULAR_SEARCHES } from '@/lib/site';
import { catalogService, jobsService } from '@/services/jobs.service';
import { cn } from '@/lib/utils';

interface SearchContextValue {
  open: boolean;
  setOpen: (v: boolean) => void;
}
const SearchContext = createContext<SearchContextValue | null>(null);

/** Opens the search overlay from anywhere: Ctrl+K on Windows and Linux, Cmd+K on macOS. */
export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent | globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey as EventListener);
    return () => window.removeEventListener('keydown', onKey as EventListener);
  }, []);
  return (
    <SearchContext.Provider value={{ open, setOpen }}>
      {children}
      <GlobalSearchDialog />
    </SearchContext.Provider>
  );
}

export function useGlobalSearch(): SearchContextValue {
  const ctx = useContext(SearchContext);
  if (!ctx) throw new Error('useGlobalSearch must be used inside SearchProvider');
  return ctx;
}

interface Option {
  key: string;
  group: string;
  label: string;
  sub?: string;
  to: string;
  icon: typeof BriefcaseIcon;
}

const BROWSE_PAGES: { label: string; to: string }[] = [
  { label: 'Fresher jobs', to: ROUTES.freshers },
  { label: 'Internships', to: ROUTES.internships },
  { label: 'Remote jobs', to: ROUTES.remote },
  { label: 'Government jobs', to: ROUTES.government },
  { label: 'Companies', to: ROUTES.companies },
  { label: 'Closing soon', to: ROUTES.closingSoon },
  { label: 'Hiring updates', to: ROUTES.hiringUpdates },
  { label: 'Articles', to: ROUTES.articles },
];

const isMac = () => typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);

function GlobalSearchDialog() {
  const { open, setOpen } = useGlobalSearch();
  const navigate = useNavigate();
  const listId = useId();
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const query = useDebounced(term.trim(), 200);
  const hasQuery = query.length >= 2;

  const jobs = useQuery({
    queryKey: ['search', 'jobs', query],
    queryFn: ({ signal }) => jobsService.list({ q: query, limit: 5 }, signal),
    enabled: open && hasQuery,
    staleTime: 60_000,
  });
  const companies = useQuery({
    queryKey: ['search', 'companies', query],
    queryFn: ({ signal }) => catalogService.companies({ q: query, limit: 4 }, signal),
    enabled: open && hasQuery,
    staleTime: 60_000,
  });
  const categories = useCategories();
  const locations = useLocations();
  const skills = useSkills();

  const options = useMemo<Option[]>(() => {
    const out: Option[] = [];
    if (!hasQuery) {
      POPULAR_SEARCHES.slice(0, 5).forEach((s) => out.push({ key: `pop-${s}`, group: 'Popular searches', label: s, to: paths.search(s), icon: SearchIcon }));
      BROWSE_PAGES.forEach((p) => out.push({ key: `page-${p.to}`, group: 'Browse', label: p.label, to: p.to, icon: BriefcaseIcon }));
      return out;
    }
    const needle = query.toLowerCase();
    jobs.data?.items.forEach((j) =>
      out.push({ key: `job-${j.id}`, group: 'Jobs', label: j.title, sub: `${j.company.name}${j.locations[0] ? ` · ${j.locations[0].name}` : ''}`, to: paths.job(j.slug), icon: BriefcaseIcon }),
    );
    companies.data?.items.forEach((c) =>
      out.push({ key: `co-${c.id}`, group: 'Companies', label: c.name, sub: c.industry ?? undefined, to: paths.company(c.slug), icon: BuildingIcon }),
    );
    categories.data
      ?.filter((c) => c.name.toLowerCase().includes(needle))
      .slice(0, 3)
      .forEach((c) => out.push({ key: `cat-${c.id}`, group: 'Categories', label: c.name, sub: `${c.openJobs} open`, to: paths.jobsByCategory(c.slug), icon: LayersIcon }));
    locations.data
      ?.filter((l) => l.name.toLowerCase().includes(needle))
      .slice(0, 3)
      .forEach((l) => out.push({ key: `loc-${l.id}`, group: 'Locations', label: l.name, sub: l.state ?? undefined, to: paths.jobsByLocation(l.slug), icon: MapPinIcon }));
    skills.data
      ?.filter((s) => s.name.toLowerCase().includes(needle))
      .slice(0, 3)
      .forEach((s) => out.push({ key: `skill-${s.id}`, group: 'Skills', label: s.name, to: paths.jobsBySkill(s.slug), icon: SparklesIcon }));
    out.push({ key: 'all-results', group: 'Search', label: `All jobs for “${query}”`, to: paths.search(query), icon: SearchIcon });
    return out;
  }, [hasQuery, query, jobs.data, companies.data, categories.data, locations.data, skills.data]);

  const safeActive = Math.min(active, Math.max(options.length - 1, 0));

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (options.length ? (i + 1) % options.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (options.length ? (i - 1 + options.length) % options.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = options[safeActive];
      if (chosen) go(chosen.to);
      else if (term.trim()) go(paths.search(term.trim()));
    }
  };

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setTerm('');
      setActive(0);
    }
  };

  const shortcut = isMac() ? '⌘K' : 'Ctrl K';
  const activeId = options[safeActive] ? `${listId}-${safeActive}` : undefined;
  let lastGroup = '';

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/35 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[10vh] z-50 flex max-h-[80vh] w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-pop outline-none data-[state=open]:animate-fade-up"
        >
          <DialogPrimitive.Title className="sr-only">Search JobSetu</DialogPrimitive.Title>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <SearchIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-expanded={options.length > 0}
              aria-controls={listId}
              aria-activedescendant={activeId}
              aria-autocomplete="list"
              aria-label="Search jobs, companies, categories and locations"
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Search jobs, companies, skills or cities"
              className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground sm:inline">Esc</kbd>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary sm:hidden" aria-label="Close search">
              <XIcon className="size-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <ul id={listId} role="listbox" aria-label="Suggestions" className="space-y-0.5">
              {options.map((o, i) => {
                const header = o.group !== lastGroup;
                lastGroup = o.group;
                const Icon = o.icon;
                return (
                  <li key={o.key} role="presentation">
                    {header && <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{o.group}</p>}
                    <div
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === safeActive}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => go(o.to)}
                      className={cn(
                        'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm',
                        i === safeActive ? 'bg-primary-soft text-primary' : 'text-foreground',
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate font-medium">{o.label}</span>
                      {o.sub && <span className="truncate text-xs text-muted-foreground">{o.sub}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>

            {hasQuery && jobs.isPending && <p className="px-3 py-4 text-sm text-muted-foreground" role="status">Searching…</p>}
            {hasQuery && (jobs.isError || companies.isError) && (
              <p className="px-3 py-4 text-sm text-destructive" role="alert">
                Search is unavailable right now. Check your connection and try again.
              </p>
            )}
            {hasQuery && !jobs.isPending && !jobs.isError && options.length === 1 && (
              <p className="px-3 pb-3 text-sm text-muted-foreground">No matches yet. Press Enter to search all jobs.</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            <span className="hidden sm:inline">
              <kbd className="rounded border px-1">↑</kbd> <kbd className="rounded border px-1">↓</kbd> to move · <kbd className="rounded border px-1">Enter</kbd> to open
            </span>
            <span>
              Open anytime with <kbd className="rounded border px-1">{shortcut}</kbd>
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
