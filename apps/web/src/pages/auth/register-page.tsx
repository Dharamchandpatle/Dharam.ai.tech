import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema } from '@jobsetu/shared';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { AuthCard, FormAlert } from '@/components/auth/auth-card';
import { PASSWORD_HINT, PasswordInput } from '@/components/auth/password-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { applyServerErrors } from '@/lib/form-errors';
import { authService } from '@/services/auth.service';


export default function RegisterPage() {
  useDocumentTitle('Create account');
  const navigate = useNavigate();
  const { setAccount } = useAuth();
  const form = useForm({ resolver: zodResolver(registerSchema), defaultValues: { name: '', email: '', password: '' } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      setAccount(await authService.register(values));
      navigate('/dashboard?welcome=1', { replace: true });
    } catch (err) {
      applyServerErrors(err, form.setError, ['name', 'email', 'password']);
    }
  });

  return (
    <AuthCard
      title="Create your free account"
      description="Save jobs and get alerts for new openings. Takes 30 seconds."
      footer={
        <>
          Already have an account? <Link className="font-medium text-primary hover:underline" to="/login">Sign in</Link>
          <span className="mx-2">·</span>
          <Link className="font-medium text-primary hover:underline" to="/employer/register">Hiring? Register as employer</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={errors.root?.server?.message} />
        <FormField id="name" label="Full name" error={errors.name?.message}>
          <Input autoComplete="name" {...form.register('name')} {...fieldAria('name', errors.name?.message)} />
        </FormField>
        <FormField id="email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" {...form.register('email')} {...fieldAria('email', errors.email?.message)} />
        </FormField>
        <FormField id="password" label="Password" error={errors.password?.message} hint={PASSWORD_HINT}>
          <PasswordInput autoComplete="new-password" {...form.register('password')} {...fieldAria('password', errors.password?.message, PASSWORD_HINT)} />
        </FormField>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
        <p className="text-center text-xs text-muted-foreground">We’ll send a link to verify your email.</p>
      </form>
    </AuthCard>
  );
}
