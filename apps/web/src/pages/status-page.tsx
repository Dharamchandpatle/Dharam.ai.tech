import { ActivityIcon, CheckCircle2Icon, XCircleIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useSystemHealth } from '@/hooks/use-jobs';

/** Live view of the API readiness probe — verifies web → API → MongoDB end to end. */
export default function StatusPage() {
  useDocumentTitle('System status');
  const { data, isLoading, isError, error, dataUpdatedAt } = useSystemHealth();
  const ok = data?.status === 'ok';

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
        <ActivityIcon className="size-7" /> System status
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">Refreshes every 15 seconds.</p>

      <Card className="mt-6">
        <CardContent className="space-y-5">
          {isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : isError || !data ? (
            <div className="flex items-center gap-3 text-destructive" role="alert">
              <XCircleIcon className="size-6" />
              <div>
                <p className="font-semibold">API unreachable</p>
                <p className="text-sm">{(error as Error | null)?.message}</p>
              </div>
            </div>
          ) : (
            <>
              <div className={`flex items-center gap-3 ${ok ? 'text-success' : 'text-destructive'}`}>
                {ok ? <CheckCircle2Icon className="size-6" /> : <XCircleIcon className="size-6" />}
                <p className="text-lg font-semibold">{ok ? 'All systems operational' : 'Service degraded'}</p>
              </div>
              <ul className="divide-y rounded-lg border">
                {Object.entries(data.checks).map(([name, check]) => (
                  <li key={name} className="flex items-center justify-between px-4 py-3 text-sm">
                    <span className="font-medium capitalize">{name}</span>
                    <span className="flex items-center gap-2">
                      {check.latencyMs !== undefined && <span className="text-muted-foreground">{check.latencyMs} ms</span>}
                      <Badge variant={check.status === 'up' ? 'success' : check.status === 'down' ? 'destructive' : 'secondary'}>
                        {check.status}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><dt className="text-muted-foreground">Service</dt><dd className="font-mono">{data.service}</dd></div>
                <div><dt className="text-muted-foreground">Version</dt><dd className="font-mono">{data.version}</dd></div>
                <div><dt className="text-muted-foreground">Environment</dt><dd className="font-mono">{data.environment}</dd></div>
                <div><dt className="text-muted-foreground">Uptime</dt><dd className="font-mono">{Math.floor(data.uptimeSeconds / 60)} min</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">Last checked {new Date(dataUpdatedAt).toLocaleTimeString('en-IN')}</p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
