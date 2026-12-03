import { ChevronDownIcon, MenuIcon, MonitorIcon, MoonIcon, SearchIcon, SunIcon, UserIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { ALL_JOB_MENU, GOVERNMENT_JOB_MENU, NAV_OWN_JOB_PATHS, NAV_PRIMARY } from './nav-links';
import { navigationCmsSchema, siteNavigationSchema, type NavigationCms } from '@jobsetu/shared';
import { useBranding, useSiteSettings } from '@/hooks/use-site-settings';
import { CmsLink } from '@/components/common/cms-content';
import { NotificationBell } from './notification-bell';

function usePrimaryNavigation() {
  const settings = useSiteSettings().data;
  const visible = siteNavigationSchema.safeParse(settings?.['site.navigation']).data;
  return !visible ? NAV_PRIMARY : NAV_PRIMARY.filter((item) => item.key !== 'home' && visible.includes(item.key));
}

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
    <Button variant="ghost" size="icon" onClick={() => setTheme(next)} aria-label={`Colour theme: ${label}. Switch to ${next}`} title={`Theme: ${label}`} className="h-10 w-10 shrink-0 text-muted-foreground">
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
      aria-label="Search (Control or Command K)" aria-keyshortcuts="Control+K Meta+K"
      className="h-10 w-10 shrink-0 gap-2 border-border bg-card px-0 text-muted-foreground min-[1440px]:w-auto min-[1440px]:px-2.5"
    >
      <SearchIcon /> <span className="hidden min-[1440px]:inline">Search</span>
      <kbd className="hidden rounded border px-1 text-[11px] font-normal min-[1440px]:inline">{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </Button>
  );
}

function AccountControls() {
  const { account, isLoading } = useAuth();
  const links = account?.kind === 'User' ? [
    { to: '/dashboard', label: 'Dashboard' },
    { to: '/dashboard/saved', label: 'Saved jobs' },
    { to: '/dashboard/applications', label: 'Applications' },
    { to: '/account', label: 'Account settings' },
  ] : account ? [
    { to: '/account', label: 'My account' },
    ...(account.kind === 'Employer' ? [{ to: '/employer', label: 'Employer dashboard' }] : []),
    ...(account.kind === 'Admin' ? [{ to: '/admin', label: 'Admin dashboard' }] : []),
  ] : [
    { to: ROUTES.login, label: 'Sign in' },
    { to: ROUTES.register, label: 'Create account' },
    { to: ROUTES.employerRegister, label: 'Employers: post a job' },
  ];
  return <div className="site-desktop-account hidden shrink-0 items-center gap-1">
    {account?.kind === 'User' && <NotificationBell />}
    {isLoading ? <span aria-hidden className="size-10 animate-pulse rounded-md bg-muted" /> :
      <NavDropdown compact icon={UserIcon} label={account ? 'Account' : 'Platform'} active={false} align="right">
        <ul>{links.map((link) => <MenuLink key={link.to} {...link} />)}</ul>
      </NavDropdown>}
  </div>;
}

/** Contents of the "All Jobs" dropdown. */
function BrowseMenu({ compact = false }: { compact?: boolean }) {
  const cities = useTopCities(6);
  const categories = useTopCategories(6);
  const years = batchYears();
  return (
    <div className={cn('grid gap-5', !compact && 'sm:grid-cols-[2fr_1fr_1fr]')}>
      <MenuColumn title="Browse" listClassName="grid grid-cols-2 gap-x-2">
        {ALL_JOB_MENU.map((item) => <MenuLink key={item.to} {...item} />)}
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

function useGovernmentLinks() {
  const { data: categories } = useCategories();
  const labels: Record<string, string> = {
    banking: 'Banking jobs', railway: 'Railway jobs', railways: 'Railway jobs',
    defence: 'Defence jobs', defense: 'Defence jobs',
    'central-government': 'Central government', 'state-government': 'State government',
  };
  return [...GOVERNMENT_JOB_MENU, ...(categories ?? []).flatMap(({ slug }) => labels[slug]
    ? [{ to: ROUTES.government + '?category=' + encodeURIComponent(slug), label: labels[slug] }] : [])];
}

function GovernmentMenu() {
  const states = useStateGroups();
  const links = useGovernmentLinks();
  return <div className="space-y-4">
    <MenuColumn title="Government and PSU" listClassName="grid grid-cols-2 gap-x-3">
      {links.map((item) => <MenuLink key={item.to} {...item} />)}
    </MenuColumn>
    {states.length > 0 && <MenuColumn title="Browse government openings by location" listClassName="grid max-h-56 grid-cols-2 gap-x-3 overflow-y-auto">
      {states.map((state) => <MenuLink key={state.slug} to={ROUTES.government + '?state=' + encodeURIComponent(state.slug)} label={state.name} />)}
    </MenuColumn>}
  </div>;
}

function MenuLink({ to, label, count }: { to: string; label: string; count?: number }) {
  return (
    <li>
      <Link to={to} className={menuLinkClass}>
        <span className="min-w-0 break-words">{label}</span>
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
  const governmentLinks = useGovernmentLinks();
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
          { label: 'Notifications', to: '/dashboard/notifications' },
        ]
      : [{ label: 'My account', to: '/account' },
          ...(account.kind === 'Employer' ? [{ label: 'Employer dashboard', to: '/employer' }] : []),
          ...(account.kind === 'Admin' ? [{ label: 'Admin dashboard', to: '/admin' }] : [])]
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
    <nav aria-label="Mobile" className="flex flex-1 flex-col overflow-y-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <Button
        variant="outline"
        className="mb-3 justify-start gap-2"
        onClick={() => {
          onNavigate();
          setSearchOpen(true);
        }}
      >
        <SearchIcon /> Search the site
      </Button>

      {custom ? <ConfiguredNav config={custom} mobile onNavigate={onNavigate} /> : <>
      {items.some((item) => item.key === 'all-jobs') && <details className="group rounded-md" open={pathname.startsWith('/jobs')}>
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-3 text-[15px] font-medium hover:bg-secondary">
          All Jobs <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-1 pb-2 pl-2">
          {ALL_JOB_MENU.map((item) => link(item.to, item.label))}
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
          {governmentLinks.map((item) => link(item.to, item.label))}
          <p className="px-3 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">By state</p>
          {states.map((s) => link(ROUTES.government + '?state=' + encodeURIComponent(s.slug), s.name))}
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
  const direct = mobile ? items : items.filter((item) => item.label.length <= 18).slice(0, 3);
  const more = items.filter((item) => !direct.includes(item));
  const configuredLink = (item: { url: string; label: string }, className = menuLinkClass) =>
    <CmsLink href={item.url} aria-current={pathname === item.url ? 'page' : undefined} className={className} onClick={onNavigate}>{item.label}</CmsLink>;
  const submenu = (item: NavigationCms['items'][number], compact = false) => {
    if (item.children.length) return <>
      {configuredLink(item)}
      {item.children.map((child, index) => <div key={index}>{configuredLink(child)}</div>)}
    </>;
    if (item.url === ROUTES.jobs) return <BrowseMenu compact={compact} />;
    if (item.url === ROUTES.government) return <GovernmentMenu />;
    return null;
  };
  const disclosure = (item: NavigationCms['items'][number], index: number) => {
    const content = submenu(item, true);
    return content ? <details className="rounded-md px-2 py-1" key={index}>
      <summary className="cursor-pointer break-words py-2 font-medium">{item.label}</summary>
      <div className="pl-2" onClick={(event) => { if ((event.target as Element).closest('a')) onNavigate?.(); }}>{content}</div>
    </details> : <div key={index}>{configuredLink(item, cn(menuLinkClass, 'break-words py-3'))}</div>;
  };
  if (mobile) return <>{direct.map(disclosure)}</>;
  return <>
    {direct.map((item, index) => {
      const content = submenu(item);
      const isWest = index === 0;
      const jobs = item.url === ROUTES.jobs && item.children.length === 0;
      const government = item.url === ROUTES.government && item.children.length === 0;
      return content ? <NavDropdown key={index} compact={!jobs && !government} label={item.label} active={item.url === pathname}
        align={isWest ? 'left' : 'right'} panelClassName={government ? 'max-w-[31rem]' : undefined}>{content}</NavDropdown>
        : <div key={index}>{configuredLink(item, cn(menuLinkClass, 'block whitespace-nowrap px-2 py-2'))}</div>;
    })}
    {more.length > 0 && <NavDropdown compact label="More" active={more.some((item) => pathname === item.url)} align="right"
      panelClassName="w-[min(34rem,calc(100vw-2rem))]">{more.map(disclosure)}</NavDropdown>}
  </>;
}

export function SiteHeader() {
  const items = usePrimaryNavigation();
  const custom = navigationCmsSchema.safeParse(useSiteSettings().data?.['cms.navigation']).data;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const scrolled = useScrolledPast(8);
  const { name } = useBranding();
  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const style = document.documentElement.style;
    const update = () => style.setProperty('--site-header-height', header.offsetHeight + 'px');
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => {
      observer.disconnect();
      style.removeProperty('--site-header-height');
    };
  }, []);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const close = () => { if (desktop.matches) setDrawerOpen(false); };
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);
  const secondary = items.filter((item) => ['companies', 'hiring-updates', 'articles'].includes(item.key));

  const isJobsActive = pathname === '/jobs' || (pathname.startsWith('/jobs/') && !NAV_OWN_JOB_PATHS.includes(pathname as never));
  const isActive = (key: string, to: string) => {
    if (key === 'all-jobs') return isJobsActive;
    if (key === 'government') return pathname === ROUTES.government || pathname.startsWith('/jobs/state/');
    if (key === 'home') return pathname === '/';
    return pathname === to;
  };

  return (
    <header
      ref={headerRef}
      className={cn('sticky top-0 z-40 border-b border-border bg-background transition-shadow duration-200', scrolled && 'shadow-card')}
      data-scrolled={scrolled}
    >
      <div className="site-header-row">
        <Logo className="site-header-brand" responsive />

        <nav className="site-desktop-nav" aria-label="Primary">
          {/* The logo already links home, so the row starts with the job sections. */}
          {custom ? <ConfiguredNav config={custom} /> : items.filter((item) => item.key !== 'home').map((item) => {
            const active = isActive(item.key, item.to);
            const secondaryLink = secondary.some((link) => link.key === item.key);
            if (item.key === 'all-jobs') {
              return (
                <NavDropdown key={item.key} label={item.label} active={active} className="shrink-0">
                  <BrowseMenu />
                </NavDropdown>
              );
            }
            if (item.key === 'government') {
              return (
                <NavDropdown key={item.key} label={item.label} active={active} align="right" panelClassName="max-w-[31rem]" className="shrink-0">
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
                  active ? 'bg-primary-soft text-foreground' : 'text-muted-foreground',
                  secondaryLink && 'site-nav-secondary',
                )}
              >
                {item.label}
              </Link>
            );
          })}
          {!custom && secondary.length > 0 && <NavDropdown compact label="More" active={secondary.some((item) => isActive(item.key, item.to))} align="right" className="site-nav-more">
            <ul>{secondary.map(({ key, to, label }) => <MenuLink key={key} to={to} label={label} />)}</ul>
          </NavDropdown>}
        </nav>

        <div className="site-header-actions">
          <SearchButton />
          <AccountControls />
          <ThemeToggle />
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="site-drawer-trigger h-10 w-10 shrink-0" aria-label="Open navigation menu">
                <MenuIcon />
              </Button>
            </SheetTrigger>
            <SheetContent title={name + ' navigation'} side="right">
              <MobileNav onNavigate={() => setDrawerOpen(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
