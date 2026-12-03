import { zodResolver } from '@hookform/resolvers/zod';
import { employerRegisterSchema } from '@jobsetu/shared';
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

const FIELDS = ['name', 'email', 'password', 'companyName', 'designation', 'phone'] as const;

export default function EmployerRegisterPage() {
  useDocumentTitle('Employer registration');
  const navigate = useNavigate();
  const { setAccount } = useAuth();
  const form = useForm({
    resolver: zodResolver(employerRegisterSchema),
    defaultValues: { name: '', email: '', password: '', companyName: '', designation: '', phone: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      setAccount(await authService.registerEmployer(values));
      navigate('/account?welcome=1', { replace: true });
    } catch (err) {
      applyServerErrors(err, form.setError, FIELDS);
    }
  });

  return (
    <AuthCard
      title="Hire on DharamAiTech"
      description="Create an employer account. Our team verifies every company before its jobs go live."
      footer={
        <>
          Already registered? <Link className="font-medium text-primary hover:underline" to="/login?type=employer">Employer sign in</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormAlert message={errors.root?.server?.message} />
        <FormField id="companyName" label="Company name" error={errors.companyName?.message}>
          <Input autoComplete="organization" {...form.register('companyName')} {...fieldAria('companyName', errors.companyName?.message)} />
        </FormField>
        <FormField id="name" label="Your full name" error={errors.name?.message}>
          <Input autoComplete="name" {...form.register('name')} {...fieldAria('name', errors.name?.message)} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="designation" label="Designation (optional)" error={errors.designation?.message}>
            <Input autoComplete="organization-title" placeholder="HR Manager" {...form.register('designation')} {...fieldAria('designation', errors.designation?.message)} />
          </FormField>
          <FormField id="phone" label="Mobile (optional)" error={errors.phone?.message}>
            <Input type="tel" autoComplete="tel-national" inputMode="tel" placeholder="98765 43210" {...form.register('phone')} {...fieldAria('phone', errors.phone?.message)} />
          </FormField>
        </div>
        <FormField id="email" label="Work email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" {...form.register('email')} {...fieldAria('email', errors.email?.message)} />
        </FormField>
        <FormField id="password" label="Password" error={errors.password?.message} hint={PASSWORD_HINT}>
          <PasswordInput autoComplete="new-password" {...form.register('password')} {...fieldAria('password', errors.password?.message, PASSWORD_HINT)} />
        </FormField>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Submitting…' : 'Register company'}
        </Button>
      </form>
    </AuthCard>
  );
}
