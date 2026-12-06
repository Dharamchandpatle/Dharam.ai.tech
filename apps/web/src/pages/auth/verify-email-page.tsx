import { useMutation } from '@tanstack/react-query';
import { CheckCircle2Icon, XCircleIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthCard } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { authService } from '@/services/auth.service';

export default function VerifyEmailPage() {
  useDocumentTitle('Verify email');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { account, setAccount } = useAuth();
  const verify = useMutation({
    mutationFn: authService.verifyEmail,
    onSuccess: (verified) => {
      // Refresh the cached session if the verified account is the signed-in one.
      if (account && account.id === verified.id) setAccount(verified);
    },
  });

  // Tokens are single-use: guard against StrictMode's double effect in development.
  const started = useRef(false);
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verify.mutate(token);
  }, [token, verify]);

  if (!token) {
    return (
      <AuthCard title="Missing verification link" description="Open the link from your email, or request a new one from your account page.">
        <Button asChild className="w-full"><Link to="/account">Go to my account</Link></Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Email verification">
      <div className="flex flex-col items-center gap-3 text-center" aria-live="polite">
        {verify.isPending || verify.isIdle ? (
          <>
            <WaterWaveLoader size={40} decorative />
            <p>Verifying your email…</p>
          </>
        ) : verify.isSuccess ? (
          <>
            <CheckCircle2Icon className="size-10 text-success" />
            <p className="font-medium">Your email {verify.data.email} is verified.</p>
            <Button asChild className="w-full"><Link to={account ? '/account' : '/login'}>{account ? 'Go to my account' : 'Sign in'}</Link></Button>
          </>
        ) : (
          <>
            <XCircleIcon className="size-10 text-destructive" />
            <p className="font-medium">{verify.error.message}</p>
            <Button asChild variant="outline" className="w-full"><Link to="/account">Request a new link</Link></Button>
          </>
        )}
      </div>
    </AuthCard>
  );
}
