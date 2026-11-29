import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPasswordSchema, type AccountType } from '@jobsetu/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';
import { AuthCard, FormAlert } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { applyServerErrors } from '@/lib/form-errors';
import { authService } from '@/services/auth.service';

const parseType = (v: string | null): AccountType => (v === 'employer' || v === 'admin' ? v : 'user');

export default function ForgotPasswordPage() {
  useDocumentTitle('Reset password');
  const [params] = useSearchParams();
  const accountType = parseType(params.get('type'));
  const [sentMessage, setSentMessage] = useState<string>();
  const form = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '', accountType } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ email }) => {
    try {
      setSentMessage((await authService.forgotPassword(email, accountType)).message);
    } catch (err) {
      applyServerErrors(err, form.setError, ['email']);
    }
  });

  return (
    <AuthCard
      title="Forgot your password?"
      description="Enter your account email and we’ll send you a reset link."
      footer={<Link className="font-medium text-primary hover:underline" to={accountType === 'admin' ? '/admin/login' : `/login${accountType === 'employer' ? '?type=employer' : ''}`}>Back to sign in</Link>}
    >
      {sentMessage ? (
        <FormAlert tone="success" message={`${sentMessage} The link expires in 60 minutes.`} />
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormAlert message={errors.root?.server?.message} />
          <FormField id="email" label="Email" error={errors.email?.message}>
            <Input type="email" autoComplete="email" {...form.register('email')} {...fieldAria('email', errors.email?.message)} />
          </FormField>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
