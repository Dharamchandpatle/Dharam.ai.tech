import {
  BellIcon,
  BookmarkIcon,
  BriefcaseIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  SirenIcon,
  UserIcon,
} from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet } from 'react-router';
import { RequireAuth } from '@/components/auth/route-guards';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useUnreadCount } from '@/hooks/use-me';
import { cn } from '@/lib/utils';

const NAV = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboardIcon, end: true },
  { to: '/dashboard/saved', label: 'Saved jobs', icon: BookmarkIcon },
  { to: '/dashboard/applications', label: 'Applications', icon: BriefcaseIcon },
  { to: '/dashboard/alerts', label: 'Job alerts', icon: SirenIcon },
  { to: '/dashboard/recent', label: 'Recently viewed', icon: HistoryIcon },
  { to: '/dashboard/notifications', label: 'Notifications', icon: BellIcon },
  { to: '/dashboard/profile', label: 'Profile', icon: UserIcon },
  { to: '/dashboard/settings', label: 'Settings', icon: SettingsIcon },
] as const;

/** Job-seeker-only area; employers and staff are sent to their account page. */
function SeekerOnly({ children }: { children: ReactNode }) {
  const { account } = useAuth();
  if (account && account.kind !== 'User') return <Navigate to="/account" replace />;
  return children;
}

export function DashboardLayout() {
  return (
    <RequireAuth>
      <SeekerOnly>
        <DashboardShell />
      </SeekerOnly>
    </RequireAuth>
  );
}

function DashboardShell() {
  const { data: unread = 0 } = useUnreadCount();
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors',
      isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
    );

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[14rem_1fr] lg:py-10">
      <nav aria-label="Dashboard" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
        <ul className="flex gap-1 lg:sticky lg:top-24 lg:flex-col">
          {NAV.map(({ to, label, icon: Icon, ...rest }) => (
            <li key={to}>
              <NavLink to={to} end={'end' in rest} className={linkClass}>
                <Icon className="size-4" />
                {label}
                {to === '/dashboard/notifications' && unread > 0 && (
                  <span className="ml-auto rounded-full bg-destructive px-1.5 text-[11px] font-semibold text-primary-foreground">{unread}</span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <section className="min-w-0">
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <Outlet />
        </Suspense>
      </section>
    </div>
  );
}

/** Consistent page header inside the dashboard. */
export function DashboardHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
