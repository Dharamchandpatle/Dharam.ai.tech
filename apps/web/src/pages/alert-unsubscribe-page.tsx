import { useMutation } from '@tanstack/react-query';
import { CheckCircle2Icon, XCircleIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthCard } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { meService } from '@/services/me.service';

/** Target of the "Stop this alert" link in alert emails. Works without signing in. */
export default function AlertUnsubscribePage() {
  useDocumentTitle('Unsubscribe from alert');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const unsub = useMutation({ mutationFn: meService.unsubscribeAlert });
  const started = useRef(false);
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    unsub.mutate(token);
  }, [token, unsub]);

  return (
    <AuthCard title="Job alert emails">
      <div className="flex flex-col items-center gap-3 text-center" aria-live="polite">
        {!token ? (
          <p>This link is incomplete. Manage alerts from your dashboard.</p>
        ) : unsub.isPending || unsub.isIdle ? (
          <><WaterWaveLoader size={40} decorative /><p>Updating your alert…</p></>
        ) : unsub.isSuccess ? (
          <><CheckCircle2Icon className="size-10 text-success" /><p className="font-medium">“{unsub.data.name}” is paused. You won’t receive emails for it.</p></>
        ) : (
          <><XCircleIcon className="size-10 text-destructive" /><p className="font-medium">{unsub.error.message}</p></>
        )}
        <Button asChild variant="outline" className="w-full"><Link to="/dashboard/alerts">Manage job alerts</Link></Button>
      </div>
    </AuthCard>
  );
}
