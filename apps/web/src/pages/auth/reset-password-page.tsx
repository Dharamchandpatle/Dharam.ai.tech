import { zodResolver } from '@hookform/resolvers/zod';
import { passwordSchema, type AccountType } from '@jobsetu/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { AuthCard, FormAlert } from '@/components/auth/auth-card';
import { PASSWORD_HINT, PasswordInput } from '@/components/auth/password-input';
import { Button } from '@/components/ui/button';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { applyServerErrors } from '@/lib/form-errors';
import { authService } from '@/services/auth.service';

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

const parseType = (v: string | null): AccountType => (v === 'employer' || v === 'admin' ? v : 'user');

export default function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const accountType = parseType(params.get('type'));
  const { setAccount } = useAuth();
  const [done, setDone] = useState(false);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });
  const { errors, isSubmitting } = form.formState;
  const loginPath = accountType === 'admin' ? '/admin/login' : `/login${accountType === 'employer' ? '?type=employer' : ''}`;

  const onSubmit = form.handleSubmit(async ({ password }) => {
    try {
      await authService.resetPassword(token, password, accountType);
      setAccount(null); // all sessions were revoked server-side
      setDone(true);
    } catch (err) {
      applyServerErrors(err, form.setError, ['password']);
    }
  });

  if (!token) {
    return (
      <AuthCard title="Invalid reset link" description="Open the link from your email, or request a new one.">
        <Button asChild className="w-full"><Link to={`/forgot-password?type=${accountType}`}>Request a new link</Link></Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      {done ? (
        <div className="space-y-4">
          <FormAlert tone="success" message="Password updated. You’ve been signed out of all devices." />
          <Button asChild className="w-full"><Link to={loginPath}>Sign in</Link></Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormAlert message={errors.root?.server?.message} />
          {errors.root?.server && (
            <Link className="block text-sm text-primary hover:underline" to={`/forgot-password?type=${accountType}`}>Request a new link</Link>
          )}
          <FormField id="password" label="New password" error={errors.password?.message} hint={PASSWORD_HINT}>
            <PasswordInput autoComplete="new-password" {...form.register('password')} {...fieldAria('password', errors.password?.message, PASSWORD_HINT)} />
          </FormField>
          <FormField id="confirm" label="Confirm new password" error={errors.confirm?.message}>
            <PasswordInput autoComplete="new-password" {...form.register('confirm')} {...fieldAria('confirm', errors.confirm?.message)} />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : 'Update password'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
