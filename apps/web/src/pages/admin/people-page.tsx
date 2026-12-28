import { hasPermission } from '@jobsetu/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { AdminUserProfile } from '@jobsetu/shared';
import { MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { useAuth } from '@/contexts/auth-context';
import { formatDate } from '@/lib/format';
import { adminService, type AdminUser, type RoleRow, type StaffMember } from '@/services/admin.service';
import { ApiRequestError } from '@/services/api-client';
import { workspaceService } from '@/services/admin-workspace.service';

const ROLE_OPTIONS = ['super_admin', 'admin', 'job_manager', 'editor', 'moderator', 'analyst'] as const;

export default function PeoplePage() {
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('tab');
  const { can } = useAdminPerms();
  const tab = requestedTab === 'staff' || requestedTab === 'roles' || (!can('user:read') && (can('admin:read') || can('role:read'))) ? 'staff' : 'users';
  const setTab = (t: 'users' | 'staff') => setParams({ tab: t }, { replace: true });
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <>
      <PageHeader title="People & access" description="Job seekers use the public job workspace. Staff use the admin console with permissions assigned through roles."
        actions={can('employer:read') ? <Button asChild variant="outline"><Link to="/admin/employers">Employer accounts</Link></Button> : undefined} />
      {notice && <p role="status" className="mb-4 rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>}
      <div role="tablist" aria-label="People" className="mb-5 flex gap-1 border-b border-border">
        {[{ id: 'users', label: 'Job seekers', show: can('user:read') }, { id: 'staff', label: 'Staff & roles', show: can('admin:read') || can('role:read') }]
          .filter((t) => t.show)
          .map((t) => (
            <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id as 'users' | 'staff')} className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              {t.label}
            </button>
          ))}
      </div>
      {tab === 'users' && can('user:read') && <Users onNotice={setNotice} />}
      {tab === 'staff' && (can('admin:read') || can('role:read')) && (
        <div className="space-y-8">
          <p className="text-sm text-muted-foreground">Staff include analysts, moderators, editors, job managers and administrators. Administrators have broader permissions through their role. Super Admin is the protected role with full access.</p>
          {can('admin:read') && <StaffList onNotice={setNotice} />}
          {can('role:read') && <RoleMatrix onNotice={setNotice} />}
        </div>
      )}
    </>
  );
}

function Users({ onNotice }: { onNotice: (m: string) => void }) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const verified = params.get('verified') ?? '';
  const registeredFrom = params.get('registeredFrom') ?? '';
  const registeredTo = params.get('registeredTo') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (key !== 'page') next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['admin', 'users', q, status, verified, registeredFrom, registeredTo, page],
    queryFn: () => adminService.users({ q, status, verified, registeredFrom, registeredTo, page, limit: 20 }),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <form onSubmit={(e) => { e.preventDefault(); filter('q', String(new FormData(e.currentTarget).get('q')).trim()); }}>
          <Input key={q} name="q" aria-label="Search job seekers" type="search" className="max-w-xs" placeholder="Name or email" defaultValue={q} maxLength={100} />
        </form>
        <Select aria-label="Account status" className="w-auto" value={status} onChange={(e) => filter('status', e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending verification</option>
          <option value="suspended">Suspended</option>
        </Select>
        <Select aria-label="Email verification" className="w-auto" value={verified} onChange={(e) => filter('verified', e.target.value)}>
          <option value="">All verification states</option><option value="true">Verified email</option><option value="false">Unverified email</option>
        </Select>
        <label className="grid gap-1 text-xs">Registered from (IST)<Input type="date" value={registeredFrom} onChange={(event) => filter('registeredFrom', event.target.value)} /></label>
        <label className="grid gap-1 text-xs">Registered through (IST)<Input type="date" value={registeredTo} onChange={(event) => filter('registeredTo', event.target.value)} /></label>
      </div>
      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data && (page > 1 || list.data.pagination.hasNextPage) && <div className="flex gap-2">
        <Button variant="outline" disabled={page <= 1} onClick={() => filter('page', String(page - 1))}>Previous</Button>
        <Button variant="outline" disabled={!list.data.pagination.hasNextPage} onClick={() => filter('page', String(page + 1))}>Next</Button>
      </div>}
      {list.data?.items.length === 0 && <EmptyState title="No job seekers match" />}
      {list.data && list.data.items.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Job seeker accounts</caption>
            <thead className="bg-secondary/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Name</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Email</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Joined</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Last sign-in</th>
                <th scope="col" className="px-4 py-2.5 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.data.items.map((u) => (
                <UserRow key={u.id} user={u} canEdit={can('user:update')} onDone={(m) => { onNotice(m); void qc.invalidateQueries({ queryKey: ['admin', 'users'] }); }} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function UserRow({ user, canEdit, onDone }: { user: AdminUser; canEdit: boolean; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (next: 'active' | 'suspended') => adminService.setUserStatus(user.id, next, reason.trim() || undefined),
    onSuccess: (_r, next) => {
      setAsking(false);
      setReason('');
      onDone(next === 'suspended' ? `${user.name} is suspended and signed out everywhere.` : `${user.name} is active again.`);
    },
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The change could not be saved.'),
  });
  return (
    <tr className="align-top">
      <td className="px-4 py-3 font-medium"><Link className="underline-offset-4 hover:underline" to={`/admin/people/${user.id}`}>{user.name}</Link></td>
      <td className="px-4 py-3 break-all text-muted-foreground">{user.email}</td>
      <td className="px-4 py-3">
        <Badge variant={user.status === 'suspended' ? 'destructive' : 'outline'}>{user.status}</Badge>
        {!user.emailVerified && <span className="ml-2 text-xs text-muted-foreground">email not verified</span>}
      </td>
      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDate(user.createdAt)}</td>
      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Never'}</td>
      <td className="px-4 py-3">
        {canEdit && user.status !== 'pending' && (
          user.status === 'suspended' ? (
            <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate('active')}>Reactivate</Button>
          ) : asking ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`reason-${user.id}`} className="sr-only">Reason for suspending</label>
              <Input id={`reason-${user.id}`} className="h-8 w-56" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (kept in the audit log)" />
              <Button size="sm" variant="outline" className="border-destructive/50 text-destructive" disabled={change.isPending || reason.trim().length < 3} onClick={() => change.mutate('suspended')}>Suspend</Button>
              <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setAsking(true)}>Suspend</Button>
          )
        )}
        {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
      </td>
    </tr>
  );
}

const ACCOUNT_SUPPORT = {
  revoke_sessions: 'Revoke sessions',
  password_reset: 'Send password reset link',
  withdraw_marketing: 'Withdraw marketing consent',
} as const;

export function UserProfilePage() {
  const { id } = useParams();
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const [action, setAction] = useState<keyof typeof ACCOUNT_SUPPORT | null>(null);
  const [notice, setNotice] = useState('');
  const key = ['admin', 'users', 'profile', id];
  const profile = useQuery({ queryKey: key, queryFn: () => workspaceService.read<AdminUserProfile>(`/users/${id}`) });
  const support = useMutation({
    mutationFn: (next: keyof typeof ACCOUNT_SUPPORT) => workspaceService.write(`/users/${id}/support`, 'POST', { action: next }),
    onSuccess: async (_response, next) => {
      setAction(null);
      setNotice({ revoke_sessions: 'Sessions were revoked.', password_reset: 'Password reset email requested.', withdraw_marketing: 'Marketing consent withdrawn.' }[next]);
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  const exportFile = useMutation({
    mutationFn: () => workspaceService.read<AdminUserProfile>(`/users/${id}/export`),
    onSuccess: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.download = `jobsetu-account-${data.id}.json`;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Account profile exported.');
    },
  });
  const user = profile.data;
  return <>
    <PageHeader title={user?.name ?? 'Job seeker profile'} actions={<>
      {can('user:export') && <Button variant="outline" disabled={!user || exportFile.isPending} onClick={() => exportFile.mutate()}>Export profile</Button>}
      <Button variant="outline" asChild><Link to="/admin/people">All job seekers</Link></Button>
    </>} />
    <MutationFeedback error={support.error ?? exportFile.error} message={notice} />
    <QueryContent query={profile}>{user && <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Account</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Email</dt><dd className="break-all">{user.email}</dd></div>
          <div><dt className="text-muted-foreground">Status</dt><dd>{user.status}</dd></div>
          <div><dt className="text-muted-foreground">Joined</dt><dd>{formatDate(user.createdAt)}</dd></div>
          <div><dt className="text-muted-foreground">Email verified</dt><dd>{user.emailVerifiedAt ? formatDate(user.emailVerifiedAt) : 'Pending'}</dd></div>
          <div><dt className="text-muted-foreground">Saved jobs</dt><dd>{user.savedJobs}</dd></div>
        </dl>
        {can('user:manage') && <div className="flex flex-wrap gap-2">
          {Object.entries(ACCOUNT_SUPPORT).filter(([key]) => key !== 'password_reset' || user.status !== 'suspended').map(([key, label]) =>
            <Button key={key} size="sm" variant="outline" onClick={() => { support.reset(); setNotice(''); setAction(key as keyof typeof ACCOUNT_SUPPORT); }}>{label}</Button>)}
        </div>}
        {action && <div className="flex flex-wrap gap-2" role="group" aria-label="Confirm support action">
          <Button size="sm" disabled={support.isPending} onClick={() => support.mutate(action)}>Confirm: {ACCOUNT_SUPPORT[action]}</Button>
          <Button size="sm" variant="ghost" disabled={support.isPending} onClick={() => setAction(null)}>Cancel</Button>
        </div>}
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Alerts and consent</h2>
        <ul className="space-y-1 text-sm">
          <li>Email job alerts: {user.emailPreferences.jobAlerts ? 'On' : 'Off'}</li>
          <li>Email deadline reminders: {user.emailPreferences.deadlineReminders ? 'On' : 'Off'}</li>
          <li>Product emails: {user.emailPreferences.productUpdates ? 'On' : 'Off'}</li>
          <li>Marketing consent: {user.consent.marketingEmails ? 'Granted' : 'Off'}</li>
          <li>Personalization: {user.consent.personalization ? 'On' : 'Off'}</li>
          <li>Analytics consent: {user.consent.analytics ? 'Granted' : 'Off'}</li>
        </ul>
        <h3 className="text-sm font-medium">Job alerts</h3>
        {user.jobAlerts.length ? <ul className="space-y-1 text-sm">
          {user.jobAlerts.map((alert, index) => <li key={index}>{alert.frequency} · {alert.active ? 'Active' : 'Paused'}</li>)}
        </ul> : <p className="text-sm text-muted-foreground">No job alerts.</p>}
      </Card>
      <Card className="space-y-3 p-4 lg:col-span-2">
        <h2 className="font-semibold">Recent account activity</h2>
        {user.activity.length ? <ul className="space-y-1 text-sm">
          {user.activity.map((entry) => <li key={entry.id}>{entry.type.replaceAll('_', ' ')} · {new Date(entry.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</li>)}
        </ul> : <p className="text-sm text-muted-foreground">No account activity recorded.</p>}
      </Card>
    </div>}</QueryContent>
  </>;
}

function StaffList({ onNotice }: { onNotice: (m: string) => void }) {
  const { account } = useAuth();
  const staff = useQuery({ queryKey: ['admin', 'staff'], queryFn: () => adminService.staff() });
  const { can } = useAdminPerms();
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => adminService.roles(), enabled: can('role:read') });
  const activeOwners = staff.data?.filter((member) => member.role?.slug === 'super_admin' && member.status === 'active').length ?? 0;
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
  return (
    <section aria-labelledby="staff-h" className="space-y-3">
      <h2 id="staff-h" className="font-semibold">Staff accounts</h2>
      <p className="text-sm text-muted-foreground">New staff accept an email invitation to activate their account. Changing someone’s role ends their current sessions.</p>
      {can('*:manage') && <Button variant="outline" size="sm" asChild><Link to="/admin/staff/new">Invite staff</Link></Button>}
      {staff.isError && <ErrorState error={staff.error} onRetry={() => staff.refetch()} />}
      {staff.data && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">Staff accounts and their roles</caption>
            <thead className="bg-secondary/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Name</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Role</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Last sign-in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {staff.data.map((s) => (
                <StaffRow key={s.id} member={s}
                  roleOptions={(roles.data?.roles.map((r) => r.slug) ?? [...ROLE_OPTIONS]).filter((slug) => slug !== 'super_admin' || can('*:manage'))}
                  canManage={can('admin:manage') && account?.id !== s.id && (s.role?.slug !== 'super_admin' || can('*:manage') && (s.status !== 'active' || activeOwners > 1))}
                  onDone={(m) => { onNotice(m); refresh(); }} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function StaffRow({ member, roleOptions, canManage, onDone }: { member: StaffMember; roleOptions: string[]; canManage: boolean; onDone: (m: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const revoke = useMutation({ mutationFn: () => adminService.revokeStaffSessions(member.id), onSuccess: () => onDone('Staff sessions revoked.'), onError: () => setError('Unable to revoke these sessions.') });
  const setRole = useMutation({
    mutationFn: (role: string) => adminService.setStaffRole(member.id, role),
    onSuccess: () => onDone(`${member.name} now has the new role.`),
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The role could not be changed.'),
  });
  const setStatus = useMutation({
    mutationFn: (next: 'active' | 'suspended') => adminService.setStaffStatus(member.id, next),
    onSuccess: (_r, next) => onDone(next === 'suspended' ? `${member.name} is suspended and cannot use the console.` : `${member.name} is active again.`),
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The status could not be changed.'),
  });
  return (
    <tr className="align-top">
      <td className="px-4 py-3">
        <p className="font-medium">{member.name}</p>
        <p className="text-xs text-muted-foreground">{member.email}</p>
      </td>
      <td className="px-4 py-3">
        {canManage ? (
          <>
            <label htmlFor={`role-${member.id}`} className="sr-only">Role for {member.name}</label>
            <Select id={`role-${member.id}`} className="w-auto" value={member.role?.slug ?? ''} disabled={setRole.isPending} onChange={(e) => { if (window.confirm(`Assign ${member.name} the ${e.target.value} role and end current sessions?`)) setRole.mutate(e.target.value); }}>
              {roleOptions.map((r) => (
                <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
              ))}
            </Select>
          </>
        ) : (
          <span>{member.role?.name ?? 'No role'}</span>
        )}
      </td>
      <td className="px-4 py-3">
        <Badge variant={member.status === 'suspended' ? 'destructive' : 'outline'}>{member.status}</Badge>
        {canManage && member.status === 'active' && <Button size="sm" variant="outline" disabled={revoke.isPending} onClick={() => { if (window.confirm(`Sign ${member.name} out of all devices?`)) revoke.mutate(); }}>Revoke sessions</Button>}
        {canManage && member.status !== 'pending' && (
          <Button size="sm" variant="ghost" className="ml-2" disabled={setStatus.isPending} onClick={() => { const next = member.status === 'suspended' ? 'active' : 'suspended'; if (window.confirm(`Change ${member.name} to ${next}?`)) setStatus.mutate(next); }}>
            {member.status === 'suspended' ? 'Reactivate' : 'Suspend'}
          </Button>
        )}
        {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
      </td>
      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{member.lastLoginAt ? formatDate(member.lastLoginAt) : 'Never'}</td>
    </tr>
  );
}

/** Role-permission matrix. Read-only unless the viewer holds `role:manage`. The Super Admin role is always locked. */
function RoleMatrix({ onNotice }: { onNotice: (m: string) => void }) {
  const data = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => adminService.roles() });
  const { can } = useAdminPerms();
  const [slug, setSlug] = useState<string | null>(null);
  if (data.isError) return <ErrorState error={data.error} onRetry={() => data.refetch()} />;
  if (!data.data) return <p className="text-sm text-muted-foreground" role="status">Loading roles…</p>;
  const roles = data.data.roles;
  const current = roles.find((r) => r.slug === (slug ?? roles[0]?.slug)) ?? roles[0];
  const byResource = data.data.catalog.reduce<Record<string, string[]>>((acc, p) => {
    (acc[p.resource] ??= []).push(p.key);
    return acc;
  }, {});

  return (
    <section aria-labelledby="matrix-h" className="space-y-3">
      <h2 id="matrix-h" className="font-semibold">Role permissions</h2>
      <p className="text-sm text-muted-foreground">Each role can only be given permissions held by the person making the change. The Super Admin role always holds everything.</p>
      {current && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a role">
            {roles.map((r) => (
              <button key={r.slug} type="button" aria-pressed={r.slug === current.slug} onClick={() => setSlug(r.slug)} className={`rounded-full border px-3 py-1 text-sm ${r.slug === current.slug ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-secondary'}`}>
                {r.name}{r.locked ? ' (locked)' : ''}
              </button>
            ))}
          </div>
          <PermissionEditor key={current.slug} role={current} byResource={byResource} editable={can('role:manage') && !current.locked} onSaved={(m) => { onNotice(m); void data.refetch(); }} />
        </>
      )}
    </section>
  );
}

function PermissionEditor({ role, byResource, editable, onSaved }: { role: RoleRow; byResource: Record<string, string[]>; editable: boolean; onSaved: (m: string) => void }) {
  const [selected, setSelected] = useState<string[]>(role.permissions);
  const [error, setError] = useState<string | null>(null);
  const dirty = selected.slice().sort().join(',') !== role.permissions.slice().sort().join(',');
  const save = useMutation({
    mutationFn: () => adminService.setRolePermissions(role.slug, selected),
    onSuccess: () => { setError(null); onSaved(`${role.name} permissions saved.`); },
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The permissions could not be saved.'),
  });
  const toggle = (k: string) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {role.description ?? 'No description.'} {role.locked ? 'Locked: the Super Admin role always has every permission.' : ''}
          </p>
          {editable && (
            <div className="flex gap-2">
              <Button size="sm" disabled={!dirty || save.isPending} onClick={() => { if (window.confirm(`Apply these permissions to every ${role.name} account?`)) save.mutate(); }}>{save.isPending ? 'Saving…' : 'Save permissions'}</Button>
              <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setSelected(role.permissions)}>Discard</Button>
            </div>
          )}
        </div>
        <details className="text-sm"><summary>Preview effective permissions</summary>
          <p className="mt-2 break-words">{Object.values(byResource).flat().filter(key => role.locked || hasPermission(selected, key)).join(', ') || 'No permissions'}</p>
        </details>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(byResource).map(([resource, keys]) => (
            <fieldset key={resource} className="space-y-1.5">
              <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{resource.replace('_', ' ')}</legend>
              {keys.map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={role.locked || selected.includes(k)}
                    disabled={!editable}
                    onChange={() => toggle(k)}
                  />
                  <span className="font-mono text-xs">{k}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
