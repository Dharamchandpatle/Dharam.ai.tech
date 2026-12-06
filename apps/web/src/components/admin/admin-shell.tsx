import { ChevronDownIcon, LogOutIcon, MenuIcon, MonitorIcon, MoonIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, SearchIcon, ShieldIcon, SunIcon } from 'lucide-react';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { ADMIN_ACTIONS, ADMIN_GROUPS, ADMIN_HEADER_LINKS, matchAdminLink, type AdminLink } from '@/components/admin/admin-navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/contexts/theme-context';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { useBranding } from '@/hooks/use-site-settings';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { cn } from '@/lib/utils';
import { AdminToasts } from './admin-toast';

const SIDEBAR_KEY = 'jobsetu-admin-sidebar';
const isCollapsed = () => {
  try { return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; }
  catch { return false; }
};

export function AdminShell() {
  const { account, signOut } = useAuth();
  const { can, loading, error } = useAdminPerms();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(isCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const mayOpen = (item: AdminLink) => can(item.permission) && (!item.alsoRequires || can(item.alsoRequires));
  const groups = ADMIN_GROUPS.map((group) => ({ ...group, links: group.links.filter(mayOpen) })).filter((group) => group.links.length > 0);
  const allLinks = groups.flatMap((group) => group.links);
  const active = allLinks.map((item) => ({ item, rank: matchAdminLink(item, pathname, search) }))
    .filter((candidate) => candidate.rank >= 0).sort((a, b) => b.rank - a.rank)[0]?.item;
  const { name } = useBranding();
  useDocumentTitle(active?.label ?? 'Admin Dashboard');
  const searchTerm = term.trim().toLowerCase();
  const matchResults = [...allLinks, ...ADMIN_ACTIONS.filter(mayOpen)]
    .filter((item, index, entries) => entries.findIndex(({ to }) => to === item.to) === index)
    .filter((item) => item.label.toLowerCase().includes(searchTerm));
  const recordLinks = searchTerm ? [
    { label: 'Search job records', to: `/admin/jobs?q=${encodeURIComponent(term.trim().slice(0, 100))}`, permission: 'job:read' },
    { label: 'Search companies', to: `/admin/companies?q=${encodeURIComponent(term.trim().slice(0, 80))}`, permission: 'company:read' },
    { label: 'Search job seekers', to: `/admin/people?q=${encodeURIComponent(term.trim().slice(0, 100))}`, permission: 'user:read' },
  ].filter((item) => can(item.permission)) : [];

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(SIDEBAR_KEY, next ? 'collapsed' : 'expanded'); }
    catch { /* Sidebar remains usable without browser storage. */ }
  }

  function navigation(compact: boolean) {
    return (
      <nav aria-label="Console modules" className="space-y-2 p-2">
        {groups.map(({ label, icon: Icon, links }, index) => {
          const open = expanded[label] ?? (index === 0 || links.includes(active!));
          return (
            <section key={label}>
              {compact ? (
                <Link to={links[0]!.to} title={label} aria-label={label} className="mx-auto flex size-10 items-center justify-center rounded-lg hover:bg-secondary">
                  <Icon className="size-5" aria-hidden />
                </Link>
              ) : (
                <>
                  <button type="button" aria-expanded={open} onClick={() => setExpanded((previous) => ({ ...previous, [label]: !open }))}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-secondary">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">{label}</span>
                    <ChevronDownIcon className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', !open && '-rotate-90')} aria-hidden />
                  </button>
                  {open && <ul className="ml-5 space-y-0.5 border-l border-border pl-2">
                    {links.map((item) => <li key={item.label}>
                      <Link to={item.to} aria-current={item === active ? 'page' : undefined} onClick={() => setMobileOpen(false)}
                        className={cn('block rounded-lg px-3 py-2 text-sm', item === active ? 'bg-primary/15 font-semibold text-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground')}>
                        {item.label}
                      </Link>
                    </li>)}
                  </ul>}
                </>
              )}
            </section>
          );
        })}
        {loading && <Skeleton className="mx-2 h-24" />}
        {error && <p className="p-2 text-sm text-destructive" role="alert">Could not load staff permissions.</p>}
      </nav>
    );
  }

  function onSearchLink(item: AdminLink) {
    setSearchOpen(false);
    setTerm('');
    navigate(item.to);
  }

  const themeIcon = theme === 'dark' ? MoonIcon : theme === 'system' ? MonitorIcon : SunIcon;
  const ThemeIcon = themeIcon;
  const notifications = ADMIN_HEADER_LINKS.notifications;

  return (
    <div className="admin-workspace flex min-h-dvh bg-background text-foreground">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:p-3">Skip to content</a>
      <aside aria-label="Admin sidebar" className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 motion-reduce:transition-none lg:flex', collapsed ? 'w-16' : 'w-64')}>
        <div className={cn('flex h-16 shrink-0 items-center justify-between gap-1 border-b border-border px-3', collapsed && 'justify-center')}>
          {!collapsed && <Link to="/admin" className="flex min-w-0 items-center gap-2 font-semibold"><ShieldIcon className="size-5 shrink-0 text-primary" aria-hidden /><span className="truncate">{name} Admin</span></Link>}
          <Button variant="ghost" size="icon" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={toggleSidebar}>
            {collapsed ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />}
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto">{navigation(collapsed)}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 min-w-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation"><MenuIcon /></Button></SheetTrigger>
              <SheetContent className="admin-workspace bg-card text-foreground" title={name + ' Admin'}>{navigation(false)}</SheetContent>
            </Sheet>
            <nav aria-label="Breadcrumb" className="min-w-0 truncate text-sm text-muted-foreground">
              <Link to="/admin" className="hidden hover:underline sm:inline">Admin</Link>
              <span aria-hidden className="mx-2 hidden sm:inline">/</span>
              <span aria-current="page" className="font-medium text-foreground">{active?.label ?? (pathname === '/admin' ? 'Dashboard' : 'Console')}</span>
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
            <Sheet open={searchOpen} onOpenChange={setSearchOpen}>
              <SheetTrigger asChild><Button variant="ghost" size="sm" aria-label="Search admin"><SearchIcon /><span className="hidden md:inline">Search admin</span></Button></SheetTrigger>
              <SheetContent side="right" className="admin-workspace text-foreground" title="Search admin">
                <div className="space-y-3 p-4">
                  <Input type="search" aria-label="Search modules and records" placeholder="Modules, actions, jobs or companies" maxLength={100} value={term} onChange={(event) => setTerm(event.target.value)} />
                  <ul className="space-y-1">{[...recordLinks, ...matchResults].map((item) => <li key={item.to}>
                    <button type="button" className="w-full rounded-md p-2 text-left text-sm hover:bg-secondary" onClick={() => onSearchLink(item)}>{item.label}</button>
                  </li>)}</ul>
                  {matchResults.length === 0 && recordLinks.length === 0 && <p className="text-sm text-muted-foreground">No matching modules.</p>}
                </div>
              </SheetContent>
            </Sheet>
            {can(notifications.permission) && <Button asChild variant="ghost" size="icon"><Link to={notifications.to} aria-label="Notifications"><notifications.icon /></Link></Button>}
            <Button variant="ghost" size="icon" onClick={() => setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light')}
              aria-label={`Theme: ${theme}. Change theme`}><ThemeIcon /></Button>
            <details className="relative">
              <summary aria-label="Staff account" className="grid size-9 cursor-pointer list-none place-items-center rounded-full bg-primary/15 text-sm font-semibold">
                {account?.name.charAt(0).toUpperCase()}
              </summary>
              <div className="absolute top-full right-0 mt-2 w-56 rounded-xl border border-border bg-card p-2 text-sm shadow-md">
                <p className="truncate px-2 py-1 font-medium">{account?.name}</p>
                <p className="truncate px-2 pb-2 text-xs text-muted-foreground">{account?.role?.name ?? 'Staff'}</p>
                <Link to="/" className="block rounded-md px-2 py-2 hover:bg-secondary">View public site</Link>
                <button type="button" onClick={() => { void signOut().finally(() => navigate('/admin/login', { replace: true })); }} className="flex w-full items-center gap-2 rounded-md px-2 py-2 hover:bg-secondary">
                  <LogOutIcon className="size-4" aria-hidden /> Sign out
                </button>
              </div>
            </details>
          </div>
        </header>
        <main id="admin-main" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[100rem] flex-1 p-3 outline-none sm:p-6 lg:p-8">
          <AdminToasts><Suspense fallback={<AdminSkeleton />}><Outlet /></Suspense></AdminToasts>
        </main>
      </div>
    </div>
  );
}

export function AdminSkeleton() {
  return <div role="status" aria-busy="true" aria-label="Loading admin content" className="space-y-4">
    <WaterWaveLoader size={40} decorative />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => <Skeleton className="h-24 rounded-xl" key={index} />)}
    </div>
  </div>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
