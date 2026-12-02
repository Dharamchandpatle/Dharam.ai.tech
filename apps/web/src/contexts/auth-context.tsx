import type { AuthAccountDTO } from '@jobsetu/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { onSessionExpired } from '@/services/api-client';
import { authService } from '@/services/auth.service';

export const SESSION_KEY = ['auth', 'session'] as const;

interface AuthContextValue {
  account: AuthAccountDTO | null;
  /** True only during the initial session bootstrap. */
  isLoading: boolean;
  setAccount: (account: AuthAccountDTO | null) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Session state lives in TanStack Query under one key. `/auth/session` bootstraps it in a single
 * request (rotating the refresh cookie if the access cookie has expired).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: SESSION_KEY,
    queryFn: authService.session,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const setAccount = useCallback(
    (account: AuthAccountDTO | null) => {
      // Drop every cached private query on sign-out / account switch.
      if (!account || account.id !== queryClient.getQueryData<AuthAccountDTO | null>(SESSION_KEY)?.id) {
        queryClient.removeQueries({ queryKey: ['me'] });
        queryClient.removeQueries({ queryKey: ['admin'] });
        queryClient.removeQueries({ queryKey: ['auth', 'sessions'] });
      }
      queryClient.setQueryData(SESSION_KEY, account);
    },
    [queryClient],
  );

  useEffect(() => onSessionExpired(() => setAccount(null)), [setAccount]);

  const signOut = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      setAccount(null);
    }
  }, [setAccount]);

  const value = useMemo(
    () => ({ account: data ?? null, isLoading, setAccount, signOut }),
    [data, isLoading, setAccount, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
