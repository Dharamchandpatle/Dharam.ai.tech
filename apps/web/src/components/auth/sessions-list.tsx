import type { SessionDTO } from '@jobsetu/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphoneIcon } from 'lucide-react';
import { useState } from 'react';
import { FormAlert } from '@/components/auth/auth-card';
import { ErrorState, EmptyState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { timeAgo } from '@/lib/format';
import { authService } from '@/services/auth.service';

export const sessionsKey = ['auth', 'sessions'] as const;

/**
 * Devices signed in to this account. The device in use is marked and cannot be signed out here; use the sign-out
 * button for that. Other devices can be signed out one at a time.
 */
export function SessionsList() {
  const qc = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => authService.sessions() });

  const revoke = useMutation({
    mutationFn: (id: string) => authService.revokeSession(id),
    onMutate: () => setNotice(null),
    onSuccess: () => {
      setNotice('That device has been signed out.');
      void qc.invalidateQueries({ queryKey: sessionsKey });
    },
  });

  if (sessions.isPending) return <p className="text-sm text-muted-foreground">Loading your devices…</p>;
  if (sessions.isError) return <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />;

  const rows: SessionDTO[] = sessions.data;
  const others = rows.filter((s) => !s.isCurrent).length;

  return (
    <div className="space-y-3">
      {rows.length === 0 ? (
        <EmptyState title="No devices found" description="Sign in again to see your devices here." />
      ) : (
        <ul className="divide-y rounded-lg border" aria-label="Signed-in devices">
          {rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-start gap-3">
                <MonitorSmartphoneIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {s.device ?? 'Unknown device'}
                    {s.isCurrent && <Badge variant="success">This device</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Last active <time dateTime={s.lastUsedAt}>{timeAgo(s.lastUsedAt)}</time>
                  </p>
                </div>
              </div>
              {!s.isCurrent && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(s.id)}
                  aria-label={`Sign out ${s.device ?? 'this device'}`}
                >
                  Sign out device
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others === 0 && rows.length > 0 && <p className="text-xs text-muted-foreground">No other devices are signed in.</p>}
      {revoke.isError && <FormAlert message={revoke.error.message} />}
      {notice && <FormAlert tone="success" message={notice} />}
    </div>
  );
}
