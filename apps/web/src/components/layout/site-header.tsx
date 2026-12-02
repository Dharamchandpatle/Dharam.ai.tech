import { ChevronDownIcon, MenuIcon, MonitorIcon, MoonIcon, SearchIcon, SunIcon, UserIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Logo } from '@/components/brand/logo';
import { useGlobalSearch } from '@/components/search/global-search';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/contexts/theme-context';
import { useScrolledPast } from '@/hooks/use-browser';
import { useCategories, useLocations } from '@/hooks/use-jobs';
import { formatCount } from '@/lib/format';
import { paths, ROUTES, batchYears } from '@/lib/routes';
import { slugify } from '@/lib/slug';
import { cn } from '@/lib/utils';
import { NavDropdown, MenuColumn, menuLinkClass } from './nav-dropdown';
import { NAV_OWN_JOB_PATHS, NAV_PRIMARY } from './nav-links';
import { navigationCmsSchema, siteNavigationSchema, type NavigationCms } from '@jobsetu/shared';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { CmsLink } from '@/components/common/cms-content';

function usePrimaryNavigation() {
  const settings = useSiteSettings().data;
  const visible = siteNavigationSchema.safeParse(settings?.['site.navigation']).data;
  return !visible ? NAV_PRIMARY : NAV_PRIMARY.filter((item) => item.key !== 'home' && visible.includes(item.key));
}
import { NotificationBell } from './notification-bell';

/** Below this width the links move into the drawer. The full row needs about 1240px. */
const DESKTOP_NAV = 'hidden xl:flex';

interface StateGroup {
  name: string;
  slug: string;
  openJobs: number;
  cities: { name: string; slug: string; openJobs: number }[];
}

/** Locations grouped by state, busiest first. Derived from the API catalogue, so only real states appear. */
export function useStateGroups(): StateGroup[] {
  const { data } = useLocations();
  return useMemo(() => {
    const map = new Map<string, StateGroup>();
    for (const l of data ?? []) {
      if (!l.state) continue;
      const slug = slugify(l.state);
      const group = map.get(slug) ?? { name: l.state, slug, openJobs: 0, cities: [] };
      group.openJobs += l.openJobs;
      group.cities.push({ name: l.name, slug: l.slug, openJobs: l.openJobs });
      map.set(slug, group);
    }
    return [...map.values()]
      .map((g) => ({ ...g, cities: g.cities.sort((a, b) => b.openJobs - a.openJobs) }))
      .sort((a, b) => b.openJobs - a.openJobs);
  }, [data]);
}

function useTopCities(count: number) {
  const { data } = useLocations();
  return useMemo(() => [...(data ?? [])].filter((l) => l.openJobs > 0).sort((a, b) => b.openJobs - a.openJobs).slice(0, count), [data, count]);
}

function useTopCategories(count: number) {
  const { data } = useCategories();
  return useMemo(() => [...(data ?? [])].filter((c) => c.openJobs > 0).sort((a, b) => b.openJobs - a.openJobs).slice(0, count), [data, count]);
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const next = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
  const Icon = theme === 'light' ? SunIcon : theme === 'dark' ? MoonIcon : MonitorIcon;
  const label = theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System';
  return (
    <Button variant="ghost" size="icon" onClick={() => setTheme(next)} aria-label={`Colour theme: ${label}. Switch to ${next}`} title={`Theme: ${label}`} className="text-muted-foreground">
      <Icon />
    </Button>
  );
}

function SearchButton() {
  const { setOpen } = useGlobalSearch();
  const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => setOpen(true)}
      aria-label="Search jobs, companies and places (keyboard shortcut Control or Command K)"
      className="hidden h-9 gap-2 border-border bg-card text-muted-foreground lg:inline-flex"
    >
      <SearchIcon /> <span className="hidden 2xl:inline">Search</span>
      <kbd className="ml-1 hidden rounded border px-1 text-[11px] font-normal 2xl:inline">{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </Button>
  );
}

function AccountControls() {
  const { account, isLoading } = useAuth();
  if (isLoading) return <div className="hidden h-8 w-40 md:block" aria-hidden />;
  if (account) {
    const home = account.kind === 'User' ? '/dashboard' : '/account';
    return (
      <>
        {account.kind === 'User' && <NotificationBell />}
        <Button asChild variant="ghost" size="sm" className="hidden md:inline-flex">
          <Link to={home}>
            <UserIcon /> {account.name.split(' ')[0]}
          </Link>
        </Button>
      </>
    );
  }
  return (
    <div className="hidden items-center gap-2 md:flex">
      <Button asChild variant="ghost" size="sm">
        <Link to={ROUTES.login}>Sign in</Link>
      </Button>
      <Button asChild size="sm">
        <Link to={ROUTES.register}>Register</Link>
      </Button>
    </div>
  );
}

/** Contents of the "All Jobs" dropdown. */
function BrowseMenu() {
  const cities = useTopCities(6);
  const categories = useTopCategories(6);
  const years = batchYears();
  return (
    <div className="grid gap-6 sm:grid-cols-3">
      <MenuColumn title="Browse">
        <MenuLink to={ROUTES.latest} label="Latest jobs" />
        <MenuLink to={ROUTES.closingSoon} label="Closing soon" />
        <MenuLink to={ROUTES.highestPaying} label="Highest paying" />
        <MenuLink to={ROUTES.jobs} label="Everything, with filters" />
      </MenuColumn>
      <MenuColumn title="Top cities">
        {cities.length === 0 && <li className="px-2 py-1.5 text-sm text-muted-foreground">Loading cities…</li>}
        {cities.map((c) => (
          <MenuLink key={c.slug} to={paths.jobsByLocation(c.slug)} label={c.name} count={c.openJobs} />
        ))}
      </MenuColumn>
      <div className="space-y-6">
        <MenuColumn title="Categories">
          {categories.map((c) => (
            <MenuLink key={c.slug} to={paths.jobsByCategory(c.slug)} label={c.name} count={c.openJobs} />
          ))}
        </MenuColumn>
        <MenuColumn title="Graduating batch">
          {years.map((y) => (
            <MenuLink key={y} to={paths.jobsByBatch(y)} label={`Batch ${y}`} />
          ))}
        </MenuColumn>
      </div>
    </div>
  );
}

/** Contents of the "Government Jobs" dropdown: all government and PSU openings, then each state. */
function GovernmentMenu() {
  const states = useStateGroups();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <Link to={ROUTES.government} className={cn(menuLinkClass, 'font-semibold text-primary')}>
          All government and PSU jobs
        </Link>
        <Link to={ROUTES.latest} className={cn(menuLinkClass, 'text-muted-foreground')}>
          Latest across India
        </Link>
      </div>
      <MenuColumn title="Browse by state">
        <div className="grid max-h-72 grid-cols-2 gap-x-6 overflow-y-auto pr-1 sm:grid-cols-3">
          {states.length === 0 && <li className="px-2 py-1.5 text-sm text-muted-foreground">Loading states…</li>}
          {states.map((s) => (
            <li key={s.slug}>
              <Link to={paths.jobsByState(s.slug)} className={menuLinkClass}>
                <span className="truncate">{s.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatCount(s.openJobs)}</span>
              </Link>
            </li>
          ))}
        </div>
      </MenuColumn>
    </div>
  );
}

function MenuLink({ to, label, count }: { to: string; label: string; count?: number }) {
  return (
    <li>
      <Link to={to} className={menuLinkClass}>
        <span className="truncate">{label}</span>
        {count !== undefined && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatCount(count)}</span>}
      </Link>
    </li>
  );
}

/** Mobile drawer. Groups use <details> so they open and close with the keyboard and screen readers without extra code. */
function MobileNav({ onNavigate }: { onNavigate: () => void }) {
  const items = usePrimaryNavigation();
  const custom = navigationCmsSchema.safeParse(useSiteSettings().data?.['cms.navigation']).data;
  const states = useStateGroups().slice(0, 12);
  const cities = useTopCities(6);
  const categories = useTopCategories(6);
  const { account } = useAuth();
  const { pathname } = useLocation();
  const { setOpen: setSearchOpen } = useGlobalSearch();

  const accountLinks = account
    ? account.kind === 'User'
      ? [
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Saved jobs', to: '/dashboard/saved' },
          { label: 'Applications', to: '/dashboard/applications' },
        ]
      : [{ label: 'My account', to: '/account' }]
    : [
        { label: 'Sign in', to: ROUTES.login },
        { label: 'Create account', to: ROUTES.register },
        { label: 'Employers: post a job', to: ROUTES.employerRegister },
      ];

  const link = (to: string, label: string) => (
    <SheetClose asChild key={to}>
      <Link to={to} aria-current={pathname === to ? 'page' : undefined} className={cn(menuLinkClass, 'py-3 text-[15px]', pathname === to && 'bg-primary-soft font-semibold text-primary')}>
        {label}
      </Link>
    </SheetClose>
  );

  return (
    <nav aria-label="Mobile" className="flex flex-1 flex-col overflow-y-auto p-3">
      <Button
        variant="outline"
        className="mb-3 justify-start gap-2"
        onClick={() => {
          onNavigate();
          setSearchOpen(true);
        }}
      >
        <SearchIcon /> Search jobs, companies, places
      </Button>

      {custom ? <ConfiguredNav config={custom} mobile onNavigate={onNavigate} /> : <>
      {items.some((item) => item.key === 'all-jobs') && <details className="group rounded-md" open={pathname.startsWith('/jobs')}>
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-3 text-[15px] font-medium hover:bg-secondary">
          All Jobs <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-1 pb-2 pl-2">
          {link(ROUTES.jobs, 'Everything, with filters')}
          {link(ROUTES.latest, 'Latest jobs')}
          {link(ROUTES.closingSoon, 'Closing soon')}
          {link(ROUTES.highestPaying, 'Highest paying')}
          <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Top cities</p>
          {cities.map((c) => link(paths.jobsByLocation(c.slug), c.name))}
          <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Categories</p>
          {categories.map((c) => link(paths.jobsByCategory(c.slug), c.name))}
        </div>
      </details>}

      {items.filter((n) => n.key !== 'all-jobs' && n.key !== 'government' && n.key !== 'home').map((n) => link(n.to, n.label))}

      {items.some((item) => item.key === 'government') && <details className="group rounded-md">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-3 text-[15px] font-medium hover:bg-secondary">
          Government Jobs <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-1 pb-2 pl-2">
          {link(ROUTES.government, 'All government and PSU jobs')}
          <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">By state</p>
          {states.map((s) => link(paths.jobsByState(s.slug), s.name))}
        </div>
      </details>}
      </>}

      <div className="my-3 border-t" />
      <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Account</p>
      {accountLinks.map((item) => link(item.to, item.label))}
    </nav>
  );
}

export function ConfiguredNav({ config, mobile = false, onNavigate }: { config: NavigationCms; mobile?: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const items = config.items.filter((item) => item.enabled && item.device !== (mobile ? 'desktop' : 'mobile'));
  const plainLink = (item: { url: string; label: string }, className = menuLinkClass) =>
    <CmsLink href={item.url} aria-current={pathname === item.url ? 'page' : undefined} className={className} onClick={onNavigate}>{item.label}</CmsLink>;
  const children = (item: NavigationCms['items'][number]) => <>
    {plainLink(item)}
    {item.children.map((child, index) => <div key={index}>{plainLink(child)}</div>)}
  </>;
  const direct = mobile ? items : items.slice(0, 5);
  return <>
    {direct.map((item, index) => item.children.length ? mobile ? <details className="rounded-md px-2 py-1" key={index}>
      <summary className="cursor-pointer py-2 font-medium">{item.label}</summary>
      <div className="pl-2">{children(item)}</div>
    </details> : <NavDropdown key={index} compact label={item.label} active={item.url === pathname} align={index > 2 ? 'right' : 'left'}>
      {children(item)}
    </NavDropdown> : <div key={index}>{plainLink(item, cn(menuLinkClass, mobile ? 'py-3' : 'max-w-32 truncate'))}</div>)}
    {!mobile && items.length > direct.length && <NavDropdown compact label="More" active={false} align="right">
      {items.slice(direct.length).map((item, index) => <div key={index} className="border-b py-1 last:border-0">{children(item)}</div>)}
    </NavDropdown>}
  </>;
}

export function SiteHeader() {
  const items = usePrimaryNavigation();
  const custom = navigationCmsSchema.safeParse(useSiteSettings().data?.['cms.navigation']).data;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { pathname } = useLocation();
  const scrolled = useScrolledPast(8);
  const { setOpen: setSearchOpen } = useGlobalSearch();

  const isJobsActive = pathname === '/jobs' || (pathname.startsWith('/jobs/') && !NAV_OWN_JOB_PATHS.includes(pathname as never));
  const isActive = (key: string, to: string) => {
    if (key === 'all-jobs') return isJobsActive;
    if (key === 'government') return pathname === ROUTES.government || pathname.startsWith('/jobs/state/');
    if (key === 'home') return pathname === '/';
    return pathname === to;
  };

  return (
    <header
      className={cn('sticky top-0 z-40 border-b border-border bg-background transition-shadow duration-200', scrolled && 'shadow-card')}
      data-scrolled={scrolled}
    >
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 px-4 sm:px-6 xl:gap-4">
        <Logo />

        <nav className={cn(DESKTOP_NAV, 'min-w-0 flex-1 items-center justify-center gap-0.5')} aria-label="Primary">
          {/* The logo already links home, so the row starts with the job sections. */}
          {custom ? <ConfiguredNav config={custom} /> : items.filter((item) => item.key !== 'home').map((item) => {
            const active = isActive(item.key, item.to);
            if (item.key === 'all-jobs') {
              return (
                <NavDropdown key={item.key} label={item.label} active={active} className="shrink-0">
                  <BrowseMenu />
                </NavDropdown>
              );
            }
            if (item.key === 'government') {
              return (
                <NavDropdown key={item.key} label={item.label} active={active} className="shrink-0">
                  <GovernmentMenu />
                </NavDropdown>
              );
            }
            return (
              <Link
                key={item.key}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-md px-2 py-2 text-sm font-medium outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40',
                  active ? 'bg-primary-soft text-primary' : 'text-muted-foreground',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1 xl:ml-0">
          <SearchButton />
          <AccountControls />
          <ThemeToggle />
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="xl:hidden" aria-label="Open navigation menu">
                <MenuIcon />
              </Button>
            </SheetTrigger>
            <SheetContent title="Browse JobSetu" side="right">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <Logo />
                <Button variant="ghost" size="sm" onClick={() => setSearchOpen(true)} className="sm:hidden">
                  <SearchIcon /> Search
                </Button>
              </div>
              <MobileNav onNavigate={() => setDrawerOpen(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
