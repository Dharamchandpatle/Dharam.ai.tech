import { zodResolver } from '@hookform/resolvers/zod';
import { updateProfileSchema, type AuthAccountDTO } from '@jobsetu/shared';
import { apiRequest } from '@/services/api-client';
import type { NotificationDTO } from '@jobsetu/shared';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ClockIcon, LogOutIcon, ShieldCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ChangePasswordForm, VerificationBanner } from '@/components/auth/account-forms';
import { FormAlert } from '@/components/auth/auth-card';
import { SessionsList } from '@/components/auth/sessions-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/form-controls';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { formatDate } from '@/lib/format';
import { applyServerErrors } from '@/lib/form-errors';
import { authService } from '@/services/auth.service';

const KIND_LABEL = { User: 'Job seeker', Employer: 'Employer', Admin: 'Staff' } as const;

function ProfileForm({ account }: { account: AuthAccountDTO }) {
  const { setAccount } = useAuth();
  const [saved, setSaved] = useState(false);
  const form = useForm({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { name: account.name, phone: account.phone ?? '' },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setSaved(false);
    try {
      const updated = await authService.updateProfile(values);
      setAccount(updated);
      form.reset({ name: updated.name, phone: updated.phone ?? '' });
      setSaved(true);
    } catch (err) {
      applyServerErrors(err, form.setError, ['name', 'phone']);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormAlert message={errors.root?.server?.message} />
      {saved && !isDirty && <FormAlert tone="success" message="Profile saved." />}
      <FormField id="name" label="Full name" error={errors.name?.message}>
        <Input autoComplete="name" {...form.register('name')} {...fieldAria('name', errors.name?.message)} />
      </FormField>
      <FormField id="phone" label="Mobile number" error={errors.phone?.message} hint="Optional. 10-digit Indian mobile.">
        <Input type="tel" inputMode="tel" autoComplete="tel-national" {...form.register('phone')} {...fieldAria('phone', errors.phone?.message, 'Optional. 10-digit Indian mobile.')} />
      </FormField>
      <Button type="submit" disabled={isSubmitting || !isDirty}>
        {isSubmitting ? 'Saving…' : 'Save changes'}
      </Button>
    </form>
  );
}

function AccountInbox({ accountId }: { accountId: string }) {
  const [page, setPage] = useState(1);
  const inbox = useQuery({ queryKey: ['account-inbox',accountId,page], queryFn: () => apiRequest<NotificationDTO[]>('/api/v1/notifications/inbox', { query: { page, limit: 10 } }), refetchInterval: 60000 });
  const read = useMutation({ mutationFn: (id: string) => apiRequest('/api/v1/notifications/inbox/' + id + '/read', { method: 'POST' }), onSuccess: () => inbox.refetch() });
  return <section className="space-y-3 border-t pt-4"><h2 className="font-semibold">Account notifications</h2>
    {inbox.isPending && <p role="status">Loading notifications…</p>}
    {(inbox.isError || read.isError) && <p role="alert">Unable to load or update notifications.</p>}
    {inbox.data?.data.length === 0 && <p>No account notifications.</p>}
    <ul className="space-y-3">{inbox.data?.data.map(item => <li key={item.id}><strong>{item.title}</strong><p>{item.message}</p>
      {!item.readAt && <Button variant="outline" size="sm" disabled={read.isPending} onClick={() => read.mutate(item.id)}>Mark read</Button>}</li>)}</ul>
    <div className="flex gap-2">{page > 1 && <Button size="sm" variant="outline" onClick={() => setPage(page-1)}>Previous</Button>}
      {inbox.data?.data.length === 10 && <Button size="sm" variant="outline" onClick={() => setPage(page+1)}>Next</Button>}</div>
  </section>;
}
export default function AccountPage() {
  useDocumentTitle('My account');
  const { account, signOut, setAccount } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const logoutAll = useMutation({
    mutationFn: authService.logoutAll,
    onSuccess: () => {
      setAccount(null);
      navigate('/login', { replace: true });
    },
  });
  if (!account) return null; // RequireAuth guarantees an account
  if (account.kind === 'User') return <Navigate to="/dashboard/settings" replace />;

  const canEditProfile = account.kind !== 'Admin';

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {params.get('welcome') ? `Welcome, ${account.name.split(' ')[0]}!` : 'My account'}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {account.email}
            <Badge variant="secondary">{KIND_LABEL[account.kind]}</Badge>
            {account.emailVerified && (
              <Badge variant="success"><ShieldCheckIcon /> Verified</Badge>
            )}
          </p>
        </div>
        <Button variant="outline" onClick={async () => { await signOut(); navigate('/'); }}>
          <LogOutIcon /> Sign out
        </Button>
      </header>

      {!account.emailVerified && account.kind !== 'Admin' && <VerificationBanner />}

      {account.kind === 'Employer' && account.status === 'pending' && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="flex gap-3 text-sm">
            <ClockIcon className="size-5 shrink-0 text-primary" />
            <div>
              <p className="font-medium">Verification pending for {account.companyName}</p>
              <p className="text-muted-foreground">Our team reviews every employer before jobs can be posted. We’ll email you when your account is approved.</p>
            </div>
          </CardContent>
        </Card>
      )}

      {account.kind === 'Admin' && account.role && (
        <Card>
          <CardHeader><CardTitle>Staff access</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>Role: <span className="font-medium">{account.role.name}</span></p>
            <div className="flex flex-wrap gap-1.5">
              {account.permissions?.map((p) => <Badge key={p} variant="outline" className="font-mono">{p}</Badge>)}
            </div>
          </CardContent>
        </Card>
      )}

      {canEditProfile && (
        <Card>
          <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
          <CardContent><ProfileForm account={account} /></CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Password</CardTitle></CardHeader>
        <CardContent><ChangePasswordForm /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Sessions</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            Member since {formatDate(account.createdAt)}. Sign out a device you no longer use, or sign out everywhere if you lost one or used a
            shared computer.
          </p>
          <SessionsList />
          <AccountInbox accountId={account.id} />
          {logoutAll.isError && <FormAlert message={logoutAll.error.message} />}
          <Button variant="outline" disabled={logoutAll.isPending} onClick={() => logoutAll.mutate()}>
            {logoutAll.isPending ? 'Signing out…' : 'Sign out of all devices'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
