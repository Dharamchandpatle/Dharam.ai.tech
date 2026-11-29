import type { ReactNode } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';

function Pending() {
  return (
    <div className="mx-auto max-w-md space-y-3 px-4 py-16" aria-busy>
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/** Only allow internal paths as post-login redirects (prevents open redirects). */
export function safeNext(value: string | null, fallback = '/dashboard'): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { account, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <Pending />;
  if (!account) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return children;
}

/** Staff console: only signed-in Admin accounts. Anyone else is sent to the staff sign-in page. */
export function RequireStaff({ children }: { children: ReactNode }) {
  const { account, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <Pending />;
  if (!account) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/admin/login?next=${next}`} replace />;
  }
  if (account.kind !== 'Admin') return <Navigate to="/account" replace />;
  return children;
}

/** Where a signed-in account lands by default: staff to the console, everyone else to their workspace. */
export const homeFor = (kind: string | undefined) => (kind === 'Admin' ? '/admin' : '/dashboard');

/** Login/register pages: signed-in visitors go straight to their destination. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { account, isLoading } = useAuth();
  const [params] = useSearchParams();
  if (isLoading) return <Pending />;
  if (account) return <Navigate to={safeNext(params.get('next'), homeFor(account.kind))} replace />;
  return children;
}
