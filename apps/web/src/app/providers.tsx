import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { CmsBranding } from '@/components/layout/cms-branding';
import { AuthProvider } from '@/contexts/auth-context';
import { ThemeProvider } from '@/contexts/theme-context';
import { ApiRequestError } from '@/services/api-client';

const ReactQueryDevtools = import.meta.env.DEV
  ? lazy(() => import('@tanstack/react-query-devtools').then((m) => ({ default: m.ReactQueryDevtools })))
  : () => null;

function createQueryClient() {
  const logError = (error: unknown) => {
    if (import.meta.env.DEV) console.error('[api]', error);
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: logError }),
    mutationCache: new MutationCache({ onError: logError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Don't hammer the API on client errors (404, 422); retry network/5xx twice.
        retry: (count, error) =>
          !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500) && count < 2,
      },
    },
  });
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <ThemeProvider>
      {/* "user" makes every Framer Motion animation honour the OS reduced-motion setting. */}
      <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <CmsBranding />
        <AuthProvider>{children}</AuthProvider>
        <Suspense>
          <ReactQueryDevtools buttonPosition="bottom-left" />
        </Suspense>
      </QueryClientProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
