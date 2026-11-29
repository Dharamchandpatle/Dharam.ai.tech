import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema } from '@jobsetu/shared';
import { useMutation } from '@tanstack/react-query';
import { MailWarningIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { applyServerErrors } from '@/lib/form-errors';
import { authService } from '@/services/auth.service';
import { FormAlert } from './auth-card';
import { PASSWORD_HINT, PasswordInput } from './password-input';

export function VerificationBanner() {
  const resend = useMutation({ mutationFn: authService.resendVerification });
  return (
    <Card className="border-accent/50 bg-accent/10">
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <MailWarningIcon className="size-6 shrink-0 text-accent-foreground dark:text-accent" />
        <div className="flex-1 text-sm">
          <p className="font-medium">Please verify your email</p>
          <p className="text-muted-foreground">
            {resend.isSuccess ? 'A new verification link is on its way. Check your inbox and spam folder.' : 'Open the link we emailed you to receive alert and reminder emails.'}
          </p>
          {resend.isError && <p className="text-destructive">{resend.error.message}</p>}
        </div>
        <Button variant="outline" size="sm" disabled={resend.isPending || resend.isSuccess} onClick={() => resend.mutate()}>
          {resend.isPending ? 'Sending…' : resend.isSuccess ? 'Sent' : 'Resend link'}
        </Button>
      </CardContent>
    </Card>
  );
}

export function ChangePasswordForm() {
  const [done, setDone] = useState(false);
  const form = useForm({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: '', newPassword: '' } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setDone(false);
    try {
      await authService.changePassword(currentPassword, newPassword);
      form.reset();
      setDone(true);
    } catch (err) {
      applyServerErrors(err, form.setError, ['currentPassword', 'newPassword']);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormAlert message={errors.root?.server?.message} />
      {done && <FormAlert tone="success" message="Password changed. Other devices have been signed out." />}
      <FormField id="currentPassword" label="Current password" error={errors.currentPassword?.message}>
        <PasswordInput autoComplete="current-password" {...form.register('currentPassword')} {...fieldAria('currentPassword', errors.currentPassword?.message)} />
      </FormField>
      <FormField id="newPassword" label="New password" error={errors.newPassword?.message} hint={PASSWORD_HINT}>
        <PasswordInput autoComplete="new-password" {...form.register('newPassword')} {...fieldAria('newPassword', errors.newPassword?.message, PASSWORD_HINT)} />
      </FormField>
      <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Updating…' : 'Change password'}</Button>
    </form>
  );
}
