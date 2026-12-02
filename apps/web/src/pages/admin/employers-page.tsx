import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { staffInviteSchema, SYSTEM_ROLES } from '@jobsetu/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AdminPagination, AdminSearchField, AdminTable, humanize, MutationFeedback, QueryContent, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { formatDate } from '@/lib/format';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import type { AdminUser } from '@/services/admin.service';
import { workspaceService as api } from '@/services/admin-workspace.service';

export function EmployersPage() {
  const { params, page, setFilter } = useAdminFilters();
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const { can } = useAdminPerms();
  const list = useQuery({ queryKey: ['admin', 'employers', page, q, status], queryFn: () => api.list<AdminUser & { companyName: string | null }>('/employers', { page, q, status: status || undefined }) });
  return <>
    <PageHeader title="Employers" description="Browse recruiter accounts and their current account status." />
    <div className="mb-4 flex flex-wrap gap-3">
      <AdminSearchField label="Find an employer" query={q} onChange={(value) => setFilter('q', value)} />
      <Select className="w-auto" aria-label="Account status" value={status} onChange={(event) => setFilter('status', event.target.value)}>
        <option value="">All statuses</option><option value="active">Active</option><option value="pending">Pending</option><option value="suspended">Suspended</option><option value="rejected">Rejected</option>
      </Select>
    </div>
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Employers" rows={list.data.items} columns={[
        { name: 'Name', render: (row) => <>{row.name}<p className="break-all text-muted-foreground">{row.email}</p></> },
        { name: 'Company', render: (row) => row.companyName ?? '—' }, { name: 'Status', render: (row) => row.status },
        { name: 'Email', render: (row) => row.emailVerified ? 'Verified' : 'Unverified' },
        { name: 'Last sign-in', render: (row) => row.lastLoginAt ? formatDate(row.lastLoginAt) : '—' },
        { name: 'Actions', render: (row) => can('employer:manage') && <EmployerAction employer={row} /> },
      ]} /><AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

function EmployerAction({ employer }: { employer: AdminUser }) {
  const qc = useQueryClient();
  const [decision, setDecision] = useState<'active' | 'rejected' | 'suspended' | null>(null);
  const [reason, setReason] = useState('');
  const labels = { active: employer.status === 'suspended' ? 'Reactivate' : 'Approve', rejected: 'Reject', suspended: 'Suspend' };
  const save = useMutation({ mutationFn: (status: keyof typeof labels) => api.write(`/employers/${employer.id}/status`, 'PATCH', { status, reason: reason.trim() || undefined }), onSuccess: async () => {
    setDecision(null);
    setReason('');
    await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'employers'] }), qc.invalidateQueries({ queryKey: ['admin', 'overview'] })]);
  } });
  return <div className="space-y-2">
    {decision ? <>
      {decision !== 'active' && <label className="grid gap-1 text-xs">Reason<Input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></label>}
      <Button size="sm" variant={decision === 'active' ? 'outline' : 'destructive'} disabled={save.isPending || (decision !== 'active' && reason.trim().length < 3)} onClick={() => save.mutate(decision)}>Confirm {labels[decision].toLowerCase()}</Button>
      <Button size="sm" variant="ghost" onClick={() => { setDecision(null); setReason(''); save.reset(); }} disabled={save.isPending}>Cancel</Button>
    </> : <div className="flex flex-wrap items-center gap-1.5">
      {employer.status === 'active' && <Button size="sm" variant="outline" onClick={() => setDecision('suspended')}>Suspend</Button>}
      {employer.status !== 'active' && employer.emailVerified && <Button size="sm" variant="outline" onClick={() => setDecision('active')}>{labels.active}</Button>}
      {employer.status === 'pending' && <Button size="sm" variant="outline" onClick={() => setDecision('rejected')}>Reject</Button>}
      {employer.status !== 'active' && !employer.emailVerified && <span className="text-xs text-muted-foreground">Awaiting email verification</span>}
    </div>}
    <MutationFeedback error={save.error} />
  </div>;
}

export function InviteStaffPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const invite = useMutation({ mutationFn: (input: FormData) => {
    const parsed = staffInviteSchema.safeParse(Object.fromEntries(input));
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
    return api.write('/staff', 'POST', parsed.data);
  }, onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'staff'] }) });
  return <>
    <PageHeader title="Invite staff" description="The new staff member receives an email link to choose a password." actions={<Button asChild variant="outline"><Link to="/admin/people?tab=staff">Staff accounts</Link></Button>} />
    <Card className="max-w-2xl p-4 sm:p-6">
      {invite.isSuccess ? <div className="space-y-3">
        <MutationFeedback message="Staff account created. The activation email was requested." />
        <Button onClick={() => navigate('/admin/people?tab=staff')}>View staff accounts</Button>
      </div> : <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); invite.mutate(new FormData(event.currentTarget)); }}>
        <label className="grid gap-1.5 text-sm font-medium">Full name<Input name="name" required minLength={2} maxLength={80} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Work email<Input name="email" type="email" required maxLength={254} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Role<Select name="role" defaultValue="analyst">{SYSTEM_ROLES.filter((role) => role !== 'super_admin').map((role) => <option key={role} value={role}>{humanize(role)}</option>)}</Select></label>
        <MutationFeedback error={invite.error} /><Button disabled={invite.isPending}>{invite.isPending ? 'Creating account…' : 'Send invitation'}</Button>
      </form>}
    </Card>
  </>;
}
