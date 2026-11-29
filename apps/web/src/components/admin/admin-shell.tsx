import {
  BarChart3Icon,
  BriefcaseIcon,
  ChevronLeftIcon,
  ClipboardCheckIcon,
  HistoryIcon,
  LogOutIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  NewspaperIcon,
  SearchIcon,
  ShieldIcon,
  SunIcon,
  UsersIcon,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/contexts/theme-context';
import { adminService, type StaffMe } from '@/services/admin.service';
import { cn } from '@/lib/utils';

/** Sidebar entries. `perm` only decides whether the entry is shown; the API enforces the permission itself. */
const NAV = [
  { to: '/admin', label: 'Dashboard', icon: BarChart3Icon, end: true, perm: 'analytics:read' },
  { to: '/admin/jobs', label: 'Jobs', icon: BriefcaseIcon, perm: 'job:read' },
  { to: '/admin/review', label: 'Review queue', icon: ClipboardCheckIcon, perm: 'submission:read' },
  { to: '/admin/articles', label: 'Articles', icon: NewspaperIcon, perm: 'article:read' },
  { to: '/admin/seo', label: 'SEO', icon: SearchIcon, perm: 'setting:read' },
  { to: '/admin/people', label: 'People & access', icon: UsersIcon, perm: 'user:read' },
  { to: '/admin/audit', label: 'Audit log', icon: HistoryIcon, perm: 'audit_log:read' },
] as const;

/** Every admin page must be reachable from one of these. Used for the breadcrumb label. */
const SECTION_LABEL: Record<string, string> = {
  '/admin': 'Dashboard',
  '/admin/jobs': 'Jobs',
  '/admin/review': 'Review queue',
  '/admin/articles': 'Articles',
  '/admin/seo': 'SEO',
  '/admin/people': 'People & access',
  '/admin/audit': 'Audit log',
};

export function visibleNav(perms: string[] | undefined) {
  const granted = new Set(perms ?? []);
  const has = (p: string) => granted.has('*:manage') || granted.has(p) || granted.has(`${p.split(':')[0]}:manage`);
  return NAV.filter((n) => has(n.perm));
}

export function AdminShell() {
  const { account, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const me = useQuery({ queryKey: ['admin', 'me'], queryFn: () => adminService.me(), staleTime: 60_000 });
  const nav = visibleNav((me.data as StaffMe | undefined)?.perms);

  const section = Object.keys(SECTION_LABEL)
    .filter((p) => location.pathname === p || (p !== '/admin' && location.pathname.startsWith(`${p}/`)))
    .sort((a, b) => b.length - a.length)[0];
  const crumbs: { label: string; to?: string }[] = [{ label: 'Admin', to: '/admin' }];
  if (section && section !== '/admin') crumbs.push({ label: SECTION_LABEL[section]!, to: section });
  else crumbs.push({ label: 'Dashboard' });

  const cycleTheme = () => setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light');
  const ThemeIcon = theme === 'dark' ? MoonIcon : theme === 'system' ? MonitorIcon : SunIcon;

  const onSignOut = async () => {
    await signOut();
    navigate('/admin/login', { replace: true });
  };

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside
          aria-label="Admin navigation"
          className={cn(
            'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-card transition-[width,transform] duration-200',
            collapsed ? 'w-16' : 'w-60',
            mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
          )}
        >
          <div className="flex h-14 items-center justify-between gap-2 border-b border-border px-3">
            <Link to="/admin" className={cn('flex items-center gap-2 font-semibold', collapsed && 'lg:sr-only')}>
              <ShieldIcon className="size-5 text-primary" aria-hidden /> Admin console
            </Link>
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden rounded-md p-1.5 text-muted-foreground hover:bg-secondary lg:inline-flex"
            >
              <ChevronLeftIcon className={cn('size-4 transition-transform', collapsed && 'rotate-180')} />
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto p-2">
            <ul className="space-y-1">
              {nav.map(({ to, label, icon: Icon, ...rest }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={'end' in rest ? rest.end : false}
                    onClick={() => setMobileOpen(false)}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                        isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                        collapsed && 'lg:justify-center lg:px-2',
                      )
                    }
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className={cn(collapsed && 'lg:sr-only')}>{label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
            {me.isError && <p className="px-3 pt-4 text-xs text-destructive">Could not load your permissions. Refresh the page.</p>}
          </nav>
          <div className={cn('border-t border-border p-3 text-xs text-muted-foreground', collapsed && 'lg:hidden')}>
            <p className="truncate font-medium text-foreground">{account?.name}</p>
            <p className="truncate">{account?.role?.name ?? 'Staff'}</p>
          </div>
        </aside>

        {mobileOpen && <button type="button" aria-label="Close navigation" className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setMobileOpen(false)} />}

        <div className={cn('flex min-w-0 flex-1 flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-16' : 'lg:pl-60')}>
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" onClick={() => setMobileOpen(true)} aria-label="Open navigation" className="rounded-md p-1.5 hover:bg-secondary lg:hidden">
                <MenuIcon className="size-5" />
              </button>
              <nav aria-label="Breadcrumb" className="truncate text-sm text-muted-foreground">
                <ol className="flex items-center gap-1.5">
                  {crumbs.map((c, i) => (
                    <li key={c.label} className="flex items-center gap-1.5">
                      {i > 0 && <span aria-hidden>/</span>}
                      {c.to && i < crumbs.length - 1 ? <Link to={c.to} className="hover:text-foreground">{c.label}</Link> : <span aria-current="page" className="font-medium text-foreground">{c.label}</span>}
                    </li>
                  ))}
                </ol>
              </nav>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={cycleTheme} aria-label={`Theme: ${theme}. Change theme`}>
                <ThemeIcon className="size-4" aria-hidden /> <span className="hidden sm:inline">{theme}</span>
              </Button>
              <details className="relative">
                <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-secondary">
                  <span className="grid size-7 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary" aria-hidden>
                    {account?.name?.charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden max-w-[10rem] truncate sm:inline">{account?.name}</span>
                </summary>
                <div className="absolute right-0 z-30 mt-2 w-56 rounded-md border border-border bg-card p-2 text-sm shadow-md">
                  <p className="truncate px-2 py-1 text-xs text-muted-foreground">{account?.email}</p>
                  <p className="px-2 pb-2 text-xs text-muted-foreground">Role: {account?.role?.name ?? 'Staff'}</p>
                  <button type="button" onClick={onSignOut} className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-secondary">
                    <LogOutIcon className="size-4" aria-hidden /> Sign out
                  </button>
                </div>
              </details>
            </div>
          </header>
          <main id="admin-main" className="min-w-0 flex-1 p-4 sm:p-6">
            <Suspense fallback={<p className="text-sm text-muted-foreground" role="status">Loading…</p>}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </div>
  );
}

/** Shared page heading with an optional action area. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
