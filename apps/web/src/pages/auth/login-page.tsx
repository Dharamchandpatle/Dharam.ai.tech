import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type AccountType } from '@jobsetu/shared';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AuthCard, FormAlert } from '@/components/auth/auth-card';
import { PasswordInput } from '@/components/auth/password-input';
import { safeNext } from '@/components/auth/route-guards';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { applyServerErrors } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { API_BASE } from '@/services/api-client';
import { authService } from '@/services/auth.service';

const OAUTH_ERRORS: Record<string, string> = {
  google_cancelled: 'Google sign-in was cancelled.',
  google_unverified: 'Your Google account email is not verified. Verify it with Google or sign in with email.',
  google_failed: 'Google sign-in failed. Please try again or use email and password.',
};

function GoogleButton({ next }: { next: string }) {
  // Shown only when the API reports Google OAuth as configured.
  const { data } = useQuery({ queryKey: ['auth', 'providers'], queryFn: authService.providers, staleTime: Infinity });
  if (!data?.google) return null;
  return (
    <>
      <Button asChild variant="outline" className="w-full">
        <a href={`${API_BASE}/api/v1/auth/google?next=${encodeURIComponent(next)}`}>
          <svg aria-hidden viewBox="0 0 24 24" className="size-4"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.9l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z"/></svg>
          Continue with Google
        </a>
      </Button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
    </>
  );
}

const TABS: { type: AccountType; label: string }[] = [
  { type: 'user', label: 'Job seeker' },
  { type: 'employer', label: 'Employer' },
];

/** Shared sign-in for job seekers and employers; `/admin/login` renders it with `staff`. */
export default function LoginPage({ staff = false }: { staff?: boolean }) {
  useDocumentTitle(staff ? 'Staff sign in' : 'Sign in');
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { setAccount } = useAuth();
  const accountType: AccountType = staff ? 'admin' : params.get('type') === 'employer' ? 'employer' : 'user';

  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', accountType },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const account = await authService.login({ ...values, accountType });
      setAccount(account);
      navigate(safeNext(params.get('next'), staff ? '/admin' : '/dashboard'), { replace: true });
    } catch (err) {
      applyServerErrors(err, form.setError, ['email', 'password']);
    }
  });

  const selectTab = (type: AccountType) => {
    const next = new URLSearchParams(params);
    if (type === 'user') next.delete('type');
    else next.set('type', type);
    setParams(next, { replace: true });
    form.clearErrors();
  };

  return (
    <AuthCard
      title={staff ? 'Staff sign in' : 'Welcome back'}
      description={staff ? 'For DharamAiTech team members only.' : 'Sign in to save jobs and manage alerts. Browsing never needs an account.'}
      footer={
        !staff && (
          <>
            New here?{' '}
            <Link className="font-medium text-primary hover:underline" to={accountType === 'employer' ? '/employer/register' : '/register'}>
              {accountType === 'employer' ? 'Register as an employer' : 'Create a free account'}
            </Link>
          </>
        )
      }
    >
      {!staff && (
        <div role="tablist" aria-label="Account type" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {TABS.map((t) => (
            <button
              key={t.type}
              role="tab"
              type="button"
              aria-selected={accountType === t.type}
              onClick={() => selectTab(t.type)}
              className={cn(
                'rounded-md py-1.5 text-sm font-medium transition',
                accountType === t.type ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {accountType === 'user' && <GoogleButton next={safeNext(params.get('next'))} />}

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={errors.root?.server?.message ?? OAUTH_ERRORS[params.get('error') ?? '']} />
        <FormField id="email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" {...form.register('email')} {...fieldAria('email', errors.email?.message)} />
        </FormField>
        <FormField id="password" label="Password" error={errors.password?.message}>
          <PasswordInput autoComplete="current-password" {...form.register('password')} {...fieldAria('password', errors.password?.message)} />
        </FormField>
        <div className="flex justify-end">
          <Link to={`/forgot-password?type=${accountType}`} className="text-sm text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthCard>
  );
}
