import type { ActivityType, ConsentSettings, NotificationPreferences, UserProfileDTO } from '@jobsetu/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon, ShieldCheckIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChangePasswordForm, VerificationBanner } from '@/components/auth/account-forms';
import { FormAlert } from '@/components/auth/auth-card';
import { PasswordInput } from '@/components/auth/password-input';
import { ErrorState } from '@/components/common/states';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { Pagination } from '@/components/jobs/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Input } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { meKeys, useActivity, useProfile } from '@/hooks/use-me';
import { formatDate } from '@/lib/format';
import { ApiRequestError } from '@/services/api-client';
import { authService } from '@/services/auth.service';
import { meService } from '@/services/me.service';

const ACTIVITY_LABELS: Record<ActivityType, string> = {
  register: 'Account created',
  login: 'Signed in',
  login_google: 'Signed in with Google',
  login_failed: 'Failed sign-in attempt',
  logout: 'Signed out',
  logout_all: 'Signed out of all devices',
  session_revoked: 'Signed out a device',
  password_change: 'Password changed',
  password_reset: 'Password reset',
  email_verified: 'Email verified',
  google_linked: 'Google account linked',
  profile_update: 'Profile updated',
  preferences_update: 'Notification preferences updated',
  consent_update: 'Privacy settings updated',
  data_export: 'Data exported',
};

function Toggle({ label, description, checked, onChange, disabled }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-2">
      <Checkbox className="mt-0.5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-sm">
        <span className="font-medium">{label}</span>
        {description && <span className="block text-muted-foreground">{description}</span>}
      </span>
    </label>
  );
}

function SectionCard({ title, children, tone }: { title: string; children: ReactNode; tone?: 'danger' }) {
  return (
    <Card className={tone === 'danger' ? 'border-destructive/40' : undefined}>
      <CardHeader><CardTitle className={tone === 'danger' ? 'text-destructive' : undefined}>{title}</CardTitle></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function NotificationSettings({ profile }: { profile: UserProfileDTO }) {
  const qc = useQueryClient();
  const [prefs, setPrefs] = useState<NotificationPreferences>(profile.notificationPreferences);
  const save = useMutation({ mutationFn: meService.updateNotificationPreferences, onSuccess: (p) => qc.setQueryData(meKeys.profile, p) });
  const setEmail = (k: keyof NotificationPreferences['email'], v: boolean) => setPrefs((p) => ({ ...p, email: { ...p.email, [k]: v } }));
  const setInApp = (k: keyof NotificationPreferences['inApp'], v: boolean) => setPrefs((p) => ({ ...p, inApp: { ...p.inApp, [k]: v } }));
  const dirty = JSON.stringify(prefs) !== JSON.stringify(profile.notificationPreferences);

  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(prefs); }} className="space-y-4">
      {save.isSuccess && !dirty && <FormAlert tone="success" message="Notification preferences saved." />}
      {save.isError && <FormAlert message={save.error.message} />}
      <div className="grid gap-6 sm:grid-cols-2">
        <fieldset>
          <legend className="text-sm font-semibold">Email</legend>
          <Toggle label="Job alert digests" checked={prefs.email.jobAlerts} onChange={(v) => setEmail('jobAlerts', v)} />
          <Toggle label="Deadline reminders" description="For saved jobs closing within 2 days" checked={prefs.email.deadlineReminders} onChange={(v) => setEmail('deadlineReminders', v)} />
          <Toggle label="Security alerts" description="New sign-ins. Password changes are always emailed." checked={prefs.email.securityAlerts} onChange={(v) => setEmail('securityAlerts', v)} />
          <Toggle label="Product updates" checked={prefs.email.productUpdates} onChange={(v) => setEmail('productUpdates', v)} />
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold">In-app</legend>
          <Toggle label="Job alert matches" checked={prefs.inApp.jobAlerts} onChange={(v) => setInApp('jobAlerts', v)} />
          <Toggle label="Deadline reminders" checked={prefs.inApp.deadlineReminders} onChange={(v) => setInApp('deadlineReminders', v)} />
          <p className="pt-2 text-xs text-muted-foreground">Security notices always appear in-app.</p>
        </fieldset>
      </div>
      <Button type="submit" disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save preferences'}</Button>
    </form>
  );
}

function ConsentSettingsForm({ profile }: { profile: UserProfileDTO }) {
  const qc = useQueryClient();
  const initial: ConsentSettings = { marketingEmails: profile.consent.marketingEmails, personalization: profile.consent.personalization, analytics: profile.consent.analytics };
  const [consent, setConsent] = useState(initial);
  const save = useMutation({ mutationFn: meService.updateConsent, onSuccess: (p) => { qc.setQueryData(meKeys.profile, p); qc.invalidateQueries({ queryKey: meKeys.dashboard }); } });
  const dirty = JSON.stringify(consent) !== JSON.stringify(initial);

  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(consent); }} className="space-y-3">
      {save.isSuccess && !dirty && <FormAlert tone="success" message="Privacy settings saved." />}
      {save.isError && <FormAlert message={save.error.message} />}
      <Toggle label="Personalisation" description="Keep a recently-viewed history and recommend jobs from your preferences." checked={consent.personalization} onChange={(v) => setConsent((c) => ({ ...c, personalization: v }))} />
      <Toggle label="Marketing emails" description="Occasional hiring-season roundups." checked={consent.marketingEmails} onChange={(v) => setConsent((c) => ({ ...c, marketingEmails: v }))} />
      <Toggle label="Usage analytics" description="Anonymous statistics that help us improve DharamAiTech." checked={consent.analytics} onChange={(v) => setConsent((c) => ({ ...c, analytics: v }))} />
      {profile.consent.updatedAt && <p className="text-xs text-muted-foreground">Last updated {formatDate(profile.consent.updatedAt)}</p>}
      <Button type="submit" disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save privacy settings'}</Button>
    </form>
  );
}

function ActivityHistory() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useActivity(page);
  if (isError) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading || !data) return <Skeleton className="h-40" />;
  if (!data.items.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <>
      <ul className="divide-y text-sm">
        {data.items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className={a.type === 'login_failed' ? 'font-medium text-destructive' : 'font-medium'}>{ACTIVITY_LABELS[a.type]}</span>
            <span className="text-xs text-muted-foreground">
              {[a.device, a.ip].filter(Boolean).join(' · ')} {a.device || a.ip ? '·' : ''} {new Date(a.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </li>
        ))}
      </ul>
      <Pagination meta={data.meta.pagination} onPage={setPage} />
    </>
  );
}

function DataExport() {
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const download = async () => {
    setState('working');
    try {
      const data = await meService.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `jobsetu-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setState('done');
    } catch {
      setState('error');
    }
  };
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">Download a copy of your profile, saved jobs, applications, alerts, notifications and activity as JSON.</p>
      {state === 'done' && <FormAlert tone="success" message="Your data export has been downloaded." />}
      {state === 'error' && <FormAlert message="Export failed. Please try again in a few minutes." />}
      <Button variant="outline" onClick={download} disabled={state === 'working'}><DownloadIcon /> {state === 'working' ? 'Preparing…' : 'Download my data'}</Button>
    </div>
  );
}

function DeleteAccount({ profile }: { profile: UserProfileDTO }) {
  const { setAccount } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmEmail.trim().toLowerCase() !== profile.email) {
      setErrors({ confirmEmail: 'Type your account email exactly to confirm' });
      return;
    }
    setBusy(true);
    try {
      await meService.deleteAccount({ confirmEmail: confirmEmail.trim(), ...(profile.hasPassword && { password }) });
      setAccount(null);
      navigate('/?account=deleted', { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError && err.details?.length) setErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      else setErrors({ root: err instanceof Error ? err.message : 'Could not delete the account' });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-muted-foreground">Permanently delete your account, saved jobs, applications, alerts, notifications and history. This cannot be undone.</p>
        <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10" onClick={() => setOpen(true)}>Delete my account</Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormAlert message={errors.root ?? 'This permanently deletes your data. You can still browse jobs without an account.'} />
      <FormField id="confirmEmail" label={`Type ${profile.email} to confirm`} error={errors.confirmEmail}>
        <Input id="confirmEmail" type="email" autoComplete="off" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} aria-invalid={Boolean(errors.confirmEmail) || undefined} />
      </FormField>
      {profile.hasPassword && (
        <FormField id="deletePassword" label="Password" error={errors.password}>
          <PasswordInput id="deletePassword" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(errors.password) || undefined} />
        </FormField>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} className="bg-destructive text-primary-foreground hover:bg-destructive/90">{busy ? 'Deleting…' : 'Permanently delete account'}</Button>
        <Button type="button" variant="ghost" onClick={() => { setOpen(false); setErrors({}); }}>Cancel</Button>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  useDocumentTitle('Settings');
  const { data: profile, isLoading, isError, error, refetch } = useProfile();
  const { setAccount } = useAuth();
  const navigate = useNavigate();
  const logoutAll = useMutation({
    mutationFn: authService.logoutAll,
    onSuccess: () => { setAccount(null); navigate('/login', { replace: true }); },
  });

  if (isError) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading || !profile) return <Skeleton className="h-96 rounded-xl" />;

  return (
    <>
      <DashboardHeader title="Settings" description="Notifications, privacy, security and your data." />
      <div className="space-y-6">
        {!profile.emailVerified && <VerificationBanner />}
        <SectionCard title="Notifications"><NotificationSettings profile={profile} /></SectionCard>
        <SectionCard title="Privacy & consent"><ConsentSettingsForm profile={profile} /></SectionCard>
        <SectionCard title="Sign-in & security">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{profile.email}</span>
              {profile.emailVerified && <Badge variant="success"><ShieldCheckIcon /> Verified</Badge>}
              {profile.googleLinked && <Badge variant="secondary">Google linked</Badge>}
              <Badge variant="outline">Member since {formatDate(profile.createdAt)}</Badge>
            </div>
            {profile.hasPassword ? (
              <ChangePasswordForm />
            ) : (
              <p className="text-sm text-muted-foreground">
                You sign in with Google. To also sign in with a password, <Link to="/forgot-password" className="font-medium text-primary hover:underline">set a password via email</Link>.
              </p>
            )}
            <div className="border-t pt-4">
              <p className="mb-2 text-sm text-muted-foreground">Lost a device or used a shared computer?</p>
              {logoutAll.isError && <FormAlert message={logoutAll.error.message} />}
              <Button variant="outline" onClick={() => logoutAll.mutate()} disabled={logoutAll.isPending}>{logoutAll.isPending ? 'Signing out…' : 'Sign out of all devices'}</Button>
            </div>
          </div>
        </SectionCard>
        <SectionCard title="Account activity"><ActivityHistory /></SectionCard>
        <SectionCard title="Your data"><DataExport /></SectionCard>
        <SectionCard title="Delete account" tone="danger"><DeleteAccount profile={profile} /></SectionCard>
      </div>
    </>
  );
}
