import { useQuery } from '@tanstack/react-query';
import { BriefcaseIcon, Building2Icon, LayoutDashboardIcon, LogOutIcon, UsersIcon } from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/contexts/theme-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { employerService } from '@/services/employer.service';
import { cn } from '@/lib/utils';

/** Only Employer accounts reach the portal. Anyone else is sent to the sign-in page for employers. */
export function RequireEmployer({ children }: { children: ReactNode }) {
  const { account, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <p className="p-8 text-sm text-muted-foreground" role="status">Loading…</p>;
  if (!account) return <Navigate to={`/login?type=employer&next=${encodeURIComponent(location.pathname)}`} replace />;
  if (account.kind !== 'Employer') return <Navigate to="/account" replace />;
  return children;
}

export function EmployerShell() {
  useDocumentTitle('Employer dashboard');
  const { account, signOut } = useAuth();
  const navigate = useNavigate();
  const { companyId } = useParams();
  const { theme, setTheme } = useTheme();
  const companies = useQuery({ queryKey: ['employer', 'companies'], queryFn: () => employerService.companies() });
  const current = companies.data?.find((c) => c.companyId === companyId);
  const base = companyId ? `/employer/${companyId}` : '/employer';

  const cycleTheme = () => setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light');

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a href="#employer-main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/employer" className="flex shrink-0 items-center gap-2 font-semibold">
              <Building2Icon className="size-5 text-primary" aria-hidden /> Employer portal
            </Link>
            {companies.data && companies.data.length > 1 && (
              <label className="sr-only" htmlFor="company-switch">Company</label>
            )}
            {companies.data && companies.data.length > 1 && (
              <select
                id="company-switch"
                value={companyId ?? ''}
                onChange={(e) => navigate(e.target.value ? `/employer/${e.target.value}` : '/employer')}
                className="h-9 max-w-[12rem] truncate rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">Choose a company</option>
                {companies.data.map((c) => (
                  <option key={c.companyId} value={c.companyId}>{c.name}</option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={cycleTheme} aria-label={`Theme: ${theme}. Change theme`}>
              <span className="hidden sm:inline">{theme}</span>
            </Button>
            <span className="hidden max-w-[10rem] truncate text-sm text-muted-foreground md:inline">{account?.name}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await signOut();
                navigate('/login?type=employer', { replace: true });
              }}
            >
              <LogOutIcon /> <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
        {companyId && (
          <nav aria-label="Employer sections" className="mx-auto max-w-7xl overflow-x-auto px-4">
            <ul className="flex gap-1">
              {[
                { to: base, label: 'Dashboard', icon: LayoutDashboardIcon, end: true },
                { to: `${base}/listings`, label: 'Listings', icon: BriefcaseIcon, end: false },
                { to: `${base}/company`, label: 'Company & team', icon: UsersIcon, end: false },
              ].map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn('-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium', isActive ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')
                    }
                  >
                    <item.icon className="size-4" aria-hidden /> {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>
      {current && (
        <p className="mx-auto max-w-7xl px-4 pt-3 text-xs text-muted-foreground">
          {current.name} · Your role: {current.roleLabel}
          {current.isVerified ? ' · Verified company' : ' · Not verified yet'}
        </p>
      )}
      <main id="employer-main" className="mx-auto max-w-7xl p-4 sm:p-6">
        <Suspense fallback={<p className="text-sm text-muted-foreground" role="status">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
