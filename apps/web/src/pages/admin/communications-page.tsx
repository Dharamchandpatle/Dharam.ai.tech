import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_STATUSES, announcementCreateSchema } from '@jobsetu/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AdminPagination, AdminTable, humanize, MutationFeedback, QueryContent, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { workspaceService as api } from '@/services/admin-workspace.service';

interface Announcement {
  id: string; title: string; status: string; category: string; audience: string; scheduledAt: string | null;
}
interface Delivery {
  id: string; category: string; channel: string; error: string | null; attempts: number; createdAt: string; retryable: boolean;
}

const formatTime = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const label = 'grid min-w-0 gap-1.5 text-sm font-medium';

export function AnnouncementsPage() {
  const { params, page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const status = params.get('status') ?? '';
  const category = params.get('category') ?? '';
  const list = useQuery({ queryKey: ['admin', 'announcements', page, status, category], queryFn: () => api.list<Announcement>('/announcements', { page, status: status || undefined, category: category || undefined }) });
  return <>
    <PageHeader title={category === 'marketing' ? 'Campaigns' : 'Announcements'} description="Review drafts and scheduled messages. Delivery follows audience preferences and consent." actions={can('notification:create') && <Button asChild>
      <Link to={category === 'marketing' ? '/admin/announcements/new?category=marketing' : '/admin/announcements/new'}>Create announcement</Link>
    </Button>} />
    <Select aria-label="Announcement status" className="mb-4 w-auto" value={status} onChange={(event) => setFilter('status', event.target.value)}>
      <option value="">All statuses</option>{ANNOUNCEMENT_STATUSES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
    </Select>
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Announcements" rows={list.data.items} columns={[
        { name: 'Message', render: (row) => <>{row.title}<p className="text-muted-foreground">{row.category}</p></> },
        { name: 'Audience', render: (row) => humanize(row.audience) },
        { name: 'Status', render: (row) => <span className="capitalize">{row.status}</span> },
        { name: 'Scheduled (IST)', render: (row) => row.scheduledAt ? formatTime(row.scheduledAt) : '—' },
        { name: 'Actions', render: (row) => ['draft', 'scheduled'].includes(row.status) && can('notification:update') && <AnnouncementActions row={row} /> },
      ]} />
      <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

function AnnouncementActions({ row }: { row: Announcement }) {
  const [action, setAction] = useState<'schedule' | 'cancel' | null>(null);
  const qc = useQueryClient();
  const apply = useMutation({
    mutationFn: ({ action, at }: { action: 'schedule' | 'cancel'; at?: string }) => api.write(`/announcements/${row.id}/${action}`, 'POST', at ? { scheduledAt: `${at}:00+05:30` } : {}),
    onSuccess: async () => { setAction(null); await qc.invalidateQueries({ queryKey: ['admin', 'announcements'] }); },
  });
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {row.status === 'draft' && <Button size="sm" variant="outline" onClick={() => setAction('schedule')}>Schedule</Button>}
      <Button size="sm" variant="ghost" onClick={() => setAction('cancel')}>Cancel announcement</Button>
    </div>
    {action && <form onSubmit={(event) => {
      event.preventDefault(); apply.mutate({ action, at: String(new FormData(event.currentTarget).get('at') ?? '') });
    }} className="space-y-2 rounded-md border border-border p-2">
      {action === 'schedule' && <label className={label}>Send at (IST)<Input name="at" type="datetime-local" required /></label>}
      <Button size="sm" disabled={apply.isPending}>Confirm {action === 'schedule' ? 'schedule' : 'cancellation'}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setAction(null)}>Back</Button>
    </form>}
    <MutationFeedback error={apply.error} />
  </div>;
}

export function AnnouncementEditorPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { params } = useAdminFilters();
  const { can } = useAdminPerms();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [name, setName] = useState('');
  const templates = useQuery({ queryKey: ['admin','message-templates'], queryFn: () => api.read<{ id: string; name: string; title: string; body: string }[]>('/notifications/templates'), enabled: can('notification:read') });
  const manage = useMutation({ mutationFn: (action: 'save' | 'delete') => api.write('/notifications/templates' + (templateId ? '/' + templateId : ''),
    action === 'delete' ? 'DELETE' : templateId ? 'PATCH' : 'POST', action === 'delete' ? undefined : { name, title, body }),
    onSuccess: async () => { setTemplateId(''); setName(''); await templates.refetch(); } });
  const test = useMutation({ mutationFn: () => api.write<{ provider: string }>('/notifications/test-email','POST',{ title, body }) });
  const [timing, setTiming] = useState('draft');
  const [confirm, setConfirm] = useState(false);
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      const read = (name: string) => String(data.get(name) ?? '').trim();
      const payload = announcementCreateSchema.safeParse({
        title: read('title'), body: read('body'), audience: read('audience'), category: read('category'), link: read('link') || null,
        channels: { email: data.has('email'), inApp: data.has('inApp') }, sendNow: timing === 'now',
        scheduledAt: timing === 'schedule' && read('at') ? `${read('at')}:00+05:30` : null,
      });
      if (!payload.success) throw new Error(payload.error.issues[0]?.message);
      return api.write('/announcements', 'POST', payload.data);
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['admin', 'announcements'] }); navigate('/admin/announcements'); },
  });
  return <>
    <PageHeader title="Create announcement" actions={<Button variant="outline" asChild><Link to="/admin/announcements">All announcements</Link></Button>} />
    <Card className="max-w-3xl p-4 sm:p-6"><form className="space-y-4" onSubmit={(event) => {
      event.preventDefault(); if (timing !== 'draft' && !confirm) return; save.mutate(new FormData(event.currentTarget));
    }}>
      {can('notification:read') && <label className={label}>Message template<Select value={templateId} onChange={e => {
        const selected = templates.data?.find(row => row.id === e.target.value); setTemplateId(e.target.value); setName(selected?.name ?? '');
        if (selected) { setTitle(selected.title); setBody(selected.body); }
      }}><option value="">Custom message</option>{templates.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></label>}
      <label className={label}>Title<Input value={title} onChange={e => setTitle(e.target.value)} name="title" required minLength={5} maxLength={140} /></label>
      <label className={label}>Message<Textarea value={body} onChange={e => setBody(e.target.value)} required name="body" rows={6} minLength={20} maxLength={4000} /></label>
      {can('notification:update') && <fieldset className="flex flex-wrap items-end gap-2"><label className={label}>Template name<Input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
        <Button type="button" variant="outline" disabled={manage.isPending || name.trim().length < 2 || title.trim().length < 5 || body.trim().length < 20} onClick={() => manage.mutate('save')}>Save template</Button>
        {templateId && <Button type="button" variant="ghost" onClick={() => { if (window.confirm('Delete this message template?')) manage.mutate('delete'); }}>Delete template</Button>}</fieldset>}
      <Button variant="outline" type="button" disabled={test.isPending || title.trim().length < 5 || body.trim().length < 20} onClick={() => test.mutate()}>Send test to my staff email</Button>
      <MutationFeedback error={manage.error || test.error || templates.error} message={test.data ? 'Test accepted by ' + test.data.provider : manage.isSuccess ? 'Templates updated.' : null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Category<Select name="category" defaultValue={params.get('category') === 'marketing' ? 'marketing' : 'announcements'}><option value="announcements">Platform announcement</option><option value="marketing">Marketing campaign</option></Select></label>
        <label className={label}>Audience<Select name="audience">{ANNOUNCEMENT_AUDIENCES.map((value) => <option value={value} key={value}>{humanize(value)}</option>)}</Select></label>
      </div>
      <label className={label}>Link to a DharamAiTech page<Input name="link" placeholder="/jobs" maxLength={300} /></label>
      <fieldset className="flex flex-wrap gap-4"><legend className="mb-2 text-sm font-medium">Channels</legend>
        <label className="flex items-center gap-2 text-sm"><input name="email" type="checkbox" defaultChecked />Email</label>
        <label className="flex items-center gap-2 text-sm"><input name="inApp" type="checkbox" defaultChecked />In-app</label>
      </fieldset>
      <label className={label}>Delivery<Select value={timing} onChange={(event) => { setTiming(event.target.value); setConfirm(false); }}>
        <option value="draft">Save draft</option><option value="schedule">Schedule</option><option value="now">Queue now</option>
      </Select></label>
      {timing === 'schedule' && <label className={label}>Send at (IST)<Input name="at" type="datetime-local" required /></label>}
      {timing !== 'draft' && <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirm} required onChange={(event) => setConfirm(event.target.checked)} />I checked the message, audience and delivery channels.</label>}
      <MutationFeedback error={save.error} />
      <Button disabled={save.isPending || (timing !== 'draft' && !confirm)}>{save.isPending ? 'Saving…' : timing === 'draft' ? 'Save draft' : timing === 'now' ? 'Queue announcement' : 'Schedule announcement'}</Button>
    </form></Card>
  </>;
}

export function NotificationCenterPage() {
  const { can } = useAdminPerms();
  const stats = useQuery({ queryKey: ['admin', 'notification-summary'], queryFn: () => api.read<{ email: { sent: number; queued: number; failed: number; suppressed: number } }>('/notifications/analytics'), refetchInterval: 60_000 });
  const failed = useQuery({ queryKey: ['admin', 'notification-failures'], queryFn: () => api.read<Delivery[]>('/notifications/failures'), refetchInterval: 60_000 });
  const qc = useQueryClient();
  const retry = useMutation({ mutationFn: (id: string) => api.write(`/notifications/deliveries/${id}/retry`, 'POST', {}), onSuccess: async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'notification-summary'] }), qc.invalidateQueries({ queryKey: ['admin', 'notification-failures'] })]);
  } });
  return <>
    <PageHeader title="Notifications" description="Email delivery over the last 30 days and the latest failures." actions={<Button asChild variant="outline"><Link to="/admin/announcements">Announcements</Link></Button>} />
    <QueryContent query={stats}><div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(stats.data?.email ?? {}).map(([key, value]) => <Card key={key} className="p-4">
      <p className="text-sm capitalize text-muted-foreground">{key}</p><strong className="mt-1 block text-2xl tabular-nums">{value.toLocaleString('en-IN')}</strong>
    </Card>)}</div></QueryContent>
    <MutationFeedback error={retry.error} message={retry.isSuccess ? 'Delivery added to the retry queue.' : null} />
    <QueryContent query={failed}>{failed.data && <AdminTable title="Failed deliveries" empty="No failed deliveries" rows={failed.data} columns={[
      { name: 'Category', render: (row) => humanize(row.category) },
      { name: 'Channel', render: (row) => row.channel }, { name: 'Attempts', render: (row) => row.attempts },
      { name: 'Error', render: (row) => row.error ?? 'Delivery failed' }, { name: 'Created (IST)', render: (row) => formatTime(row.createdAt) },
      { name: 'Actions', render: (row) => can('notification:update') && (row.retryable ? <Button size="sm" variant="outline" disabled={retry.isPending} onClick={() => retry.mutate(row.id)}>Retry delivery</Button> : 'Message unavailable') },
    ]} />}</QueryContent>
  </>;
}

export function NewsletterSubscribersPage() {
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const remove = useMutation({ mutationFn: (id: string) => api.write('/newsletter/' + id, 'DELETE'), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin','newsletter'] }) });
  const { page, setFilter } = useAdminFilters();
  const subscribers = useQuery({ queryKey: ['admin', 'newsletter', page], queryFn: () => api.list<{ id: string; email: string; lastLoginAt: string | null }>('/newsletter', { page }) });
  return <>
    <PageHeader title="Newsletter subscribers" description="Active accounts with a verified email and an explicit weekly digest subscription." />
    <MutationFeedback error={remove.error} message={remove.isSuccess ? 'Subscription removed.' : null} />
    <QueryContent query={subscribers}>{subscribers.data && <>
      <p className="mb-4 text-sm text-muted-foreground">{subscribers.data.pagination.total.toLocaleString('en-IN')} subscribers</p>
      <AdminTable title="Newsletter subscribers" rows={subscribers.data.items} columns={[
        { name: 'Subscription', render: row => can('notification:update') && <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => { if (window.confirm('Unsubscribe this account from the weekly digest?')) remove.mutate(row.id); }}>Unsubscribe</Button> },
        { name: 'Email', render: (row) => row.email }, { name: 'Last sign-in (IST)', render: (row) => row.lastLoginAt ? formatTime(row.lastLoginAt) : '—' },
      ]} />
      <AdminPagination data={subscribers.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}
