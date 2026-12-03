import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HOME_SECTIONS, SITE_NAV_ITEMS, siteFaqSchema, siteHeroSchema, siteMaintenanceSchema, siteNavigationSchema, siteSectionsSchema, siteSponsorshipSchema, siteStaticCopySchema, type HealthReport } from '@jobsetu/shared';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { humanize, MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { EmptyState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { SITE_SETTINGS_KEY } from '@/hooks/use-site-settings';
import { adminSettingsService, type SettingRow } from '@/services/admin-catalog.service';
import { workspaceService } from '@/services/admin-workspace.service';
import { SessionsList } from '@/components/auth/sessions-list';

const settingsKey = ['admin', 'settings'];
const formLabel = 'grid gap-1.5 text-sm font-medium';
const knownSettings = ['site.announcement', 'seo.indexing_enabled', 'seo.landing_min_jobs', 'community.whatsapp_url', 'community.telegram_url'];
const titles: Record<string, string> = {
  'site.announcement': 'Announcement text', 'seo.indexing_enabled': 'Search engine indexing', 'seo.landing_min_jobs': 'Minimum jobs for search landing pages',
  'community.whatsapp_url': 'WhatsApp community URL', 'community.telegram_url': 'Telegram community URL',
};
const groupTitles: Record<string, string> = { banner: 'Site announcement banner', seo: 'SEO settings', community: 'Community links', flags: 'Feature flags', maintenance: 'Maintenance mode' };

export function SettingsPage() {
  const [params] = useSearchParams();
  const group = params.get('group') ?? '';
  const { can } = useAdminPerms();
  const list = useQuery({ queryKey: settingsKey, queryFn: adminSettingsService.list });
  const rows = list.data?.filter((row) => knownSettings.includes(row.key) && (
    !group || (group === 'banner' && row.key === 'site.announcement') || (group === 'flags' && row.valueType === 'boolean') || row.group === group
  ));
  return <>
    <PageHeader title={groupTitles[group] ?? 'General settings'} description="Manage the settings used by the public site." />
    <QueryContent query={list}>
      {group === 'maintenance' ? <MaintenanceEditor value={list.data?.find((row) => row.key === 'site.maintenance')?.value} editable={can('setting:configure')} /> :
        rows?.length ? <div className="grid gap-4 xl:grid-cols-2">{rows.map((row) => <SettingEditor key={row.key} row={row} editable={can('setting:configure')} />)}</div>
        : <EmptyState title="No settings in this group" />}
    </QueryContent>
  </>;
}

function MaintenanceEditor({ value, editable }: { value: unknown; editable: boolean }) {
  const current = siteMaintenanceSchema.safeParse(value).data;
  const [enabled, setEnabled] = useState(current?.enabled ?? false);
  return <ContentEditor name="Public browsing" setting="site.maintenance" editable={editable} read={(data) => ({ enabled, message: String(data.get('message') ?? '') })}>
    <p className="text-sm text-muted-foreground">Pauses public job, company and article browsing. Staff sign-in, admin tools and the status page remain available.</p>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} disabled={!editable} onChange={(event) => setEnabled(event.target.checked)} /> Pause public browsing</label>
    <label className={formLabel}>Maintenance notice<Textarea name="message" maxLength={350} rows={4} defaultValue={current?.message ?? ''} readOnly={!editable} /></label>
    {editable && enabled && !current?.enabled && <label className="flex gap-2 text-sm"><input type="checkbox" required /> Confirm that public browsing should pause.</label>}
  </ContentEditor>;
}

function useSettingSave(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: SettingRow['value']) => adminSettingsService.update(key, value),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: settingsKey }), qc.invalidateQueries({ queryKey: SITE_SETTINGS_KEY }),
        qc.invalidateQueries({ queryKey: ['admin', 'seo'] }),
      ]);
    },
  });
}

function SettingEditor({ row, editable }: { row: SettingRow; editable: boolean }) {
  const save = useSettingSave(row.key);
  return <Card className="p-4 sm:p-5"><form className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('value') ?? '');
    save.mutate(row.valueType === 'boolean' ? value === 'true' : row.valueType === 'number' ? Number(value) : value);
  }}>
    <label className={formLabel}>{titles[row.key] ?? row.key}
      {row.valueType === 'boolean' ? <Select name="value" defaultValue={String(row.value)} disabled={!editable || save.isPending}>
        <option value="true">Enabled</option><option value="false">Disabled</option>
      </Select> : row.key === 'site.announcement' ? <Textarea name="value" rows={3} defaultValue={String(row.value)} maxLength={2000} readOnly={!editable} /> :
        <Input name="value" type={row.valueType === 'number' ? 'number' : row.key.endsWith('_url') ? 'url' : 'text'}
          defaultValue={String(row.value)} maxLength={2000} min={row.valueType === 'number' ? 0 : undefined} required={row.valueType === 'number'} readOnly={!editable} />}
    </label>
    {row.description && <p className="text-sm text-muted-foreground">{row.description}</p>}
    <MutationFeedback error={save.error} message={save.isSuccess ? 'Setting saved.' : null} />
    {editable && <Button disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save setting'}</Button>}
  </form></Card>;
}

export function SiteContentPage() {
  const [params] = useSearchParams();
  const section = params.get('section');
  const list = useQuery({ queryKey: settingsKey, queryFn: adminSettingsService.list });
  const value = (key: string) => list.data?.find((row) => row.key === key)?.value;
  const sponsorship = siteSponsorshipSchema.safeParse(value('site.sponsorship')).data;
  const { can } = useAdminPerms();
  const editable = can('setting:configure');
  return <>
    <PageHeader title="Public site content" description="Saved changes appear on the public site after its cache refreshes." actions={<Button asChild variant="outline"><Link to="/">View public site</Link></Button>} />
    <QueryContent query={list}><div className="grid items-start gap-4 xl:grid-cols-2">
      {(!section || section === 'hero') && <ContentEditor name="Hero section" setting="site.hero" editable={editable} read={(data) => ({ title: String(data.get('title')), description: String(data.get('description')) })}>
        <label className={formLabel}>Headline<Input name="title" maxLength={120} defaultValue={siteHeroSchema.safeParse(value('site.hero')).data?.title} readOnly={!editable} /></label>
        <label className={formLabel}>Introduction<Textarea name="description" maxLength={360} rows={4} defaultValue={siteHeroSchema.safeParse(value('site.hero')).data?.description} readOnly={!editable} /></label>
        <p className="text-xs text-muted-foreground">Leave either field empty to use the default text.</p>
      </ContentEditor>}
      {(!section || section === 'sections') && <ContentEditor name="Homepage sections" setting="site.home_sections" editable={editable} read={(data) => data.getAll('sections').map(String)}>
        <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm text-muted-foreground">Visible sections</legend>
          {HOME_SECTIONS.map((item) => <label className="flex items-center gap-2 text-sm capitalize" key={item}>
            <input name="sections" type="checkbox" value={item} disabled={!editable} defaultChecked={(siteSectionsSchema.safeParse(value('site.home_sections')).data ?? HOME_SECTIONS).includes(item)} /> {humanize(item)}
          </label>)}
        </fieldset>
      </ContentEditor>}
      {(!section || section === 'faq') && <FaqEditor editable={editable} initial={siteFaqSchema.safeParse(value('site.faq')).data ?? []} />}
      {(!section || section === 'footer') && <ContentEditor name="Footer and branding" setting="site.footer_copy" editable={editable} read={(data) => String(data.get('copy'))}>
        <label className={formLabel}>Short description<Textarea name="copy" maxLength={360} rows={4} defaultValue={String(value('site.footer_copy') ?? '')} readOnly={!editable} /></label>
        <p className="text-xs text-muted-foreground">Clear the description to use DharamAiTech’s default.</p>
      </ContentEditor>}
      {(!section || section === 'navigation') && <ContentEditor name="Primary navigation" setting="site.navigation" editable={editable} read={(data) => data.getAll('nav').map(String)}>
        <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm text-muted-foreground">Visible links</legend>
          {SITE_NAV_ITEMS.map((item) => <label key={item} className="flex items-center gap-2 text-sm capitalize">
            <input name="nav" type="checkbox" value={item} disabled={!editable} defaultChecked={(siteNavigationSchema.safeParse(value('site.navigation')).data ?? SITE_NAV_ITEMS).includes(item)} />{item.replaceAll('-', ' ')}
          </label>)}
        </fieldset>
      </ContentEditor>}
      {(!section || section === 'pages') && <ContentEditor name="Static page introductions" setting="site.static_copy" editable={editable} read={(data) => ({ about: String(data.get('about') ?? ''), contact: String(data.get('contact') ?? '') })}>
        <label className={formLabel}>About page<Textarea name="about" rows={5} maxLength={1200} defaultValue={siteStaticCopySchema.safeParse(value('site.static_copy')).data?.about} readOnly={!editable} /></label>
        <label className={formLabel}>Contact page<Textarea name="contact" rows={4} maxLength={500} defaultValue={siteStaticCopySchema.safeParse(value('site.static_copy')).data?.contact} readOnly={!editable} /></label>
      </ContentEditor>}
      {section === 'advertising' && <ContentEditor name="Homepage sponsored placement" setting="site.sponsorship" editable={editable} read={(data) => ({
        enabled: data.has('enabled'), title: String(data.get('title') ?? ''), description: String(data.get('description') ?? ''), url: String(data.get('url') ?? ''),
      })}>
        <label className="flex gap-2 text-sm"><input name="enabled" type="checkbox" defaultChecked={sponsorship?.enabled ?? false} disabled={!editable} /> Show this placement</label>
        <label className={formLabel}>Title<Input name="title" maxLength={120} defaultValue={sponsorship?.title} readOnly={!editable} /></label>
        <label className={formLabel}>Description<Textarea name="description" maxLength={350} rows={4} defaultValue={sponsorship?.description} readOnly={!editable} /></label>
        <label className={formLabel}>Destination (HTTPS)<Input name="url" type="url" maxLength={500} defaultValue={sponsorship?.url} readOnly={!editable} /></label>
      </ContentEditor>}
    </div></QueryContent>
  </>;
}

function ContentEditor({ name, setting, editable, read, children }: { name: string; setting: string; editable: boolean; read: (data: FormData) => SettingRow['value']; children: ReactNode }) {
  const save = useSettingSave(setting);
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); save.mutate(read(new FormData(event.currentTarget))); }
  return <Card className="p-4 sm:p-5"><form className="space-y-3" onSubmit={submit}>
    <h2 className="text-lg font-semibold">{name}</h2>{children}
    <MutationFeedback error={save.error} message={save.isSuccess ? 'Public content saved.' : null} />
    {editable && <Button disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</Button>}
  </form></Card>;
}

function FaqEditor({ editable, initial }: { editable: boolean; initial: { question: string; answer: string }[] }) {
  const [rows, setRows] = useState(() => initial.map((row, index) => ({ ...row, id: String(index) })));
  return <ContentEditor name="Additional FAQs" setting="site.faq" editable={editable} read={() => rows.map(({ question, answer }) => ({ question, answer }))}>
    {rows.map((row, index) => <fieldset key={row.id} className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">FAQ {index + 1}</legend>
      <label className={formLabel}>Question<Input value={row.question} required minLength={3} maxLength={160} readOnly={!editable} onChange={(event) => setRows(rows.map((entry) => entry.id === row.id ? { ...entry, question: event.target.value } : entry))} /></label>
      <label className={formLabel}>Answer<Textarea value={row.answer} required minLength={3} maxLength={1800} readOnly={!editable} onChange={(event) => setRows(rows.map((entry) => entry.id === row.id ? { ...entry, answer: event.target.value } : entry))} /></label>
      {editable && <Button type="button" variant="outline" size="sm" onClick={() => setRows(rows.filter((entry) => entry.id !== row.id))}>Remove FAQ</Button>}
    </fieldset>)}
    {editable && rows.length < 20 && <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, { question: '', answer: '', id: crypto.randomUUID() }])}>Add FAQ</Button>}
  </ContentEditor>;
}

export function SystemHealthPage() {
  type AdminHealth = HealthReport & { databaseMode: string; databaseName: string | null; scheduler: {
    running: boolean; tasks: { name: string; status: string; completedAt: string; durationMs: number }[];
    lastSuccessfulTask: { name: string; completedAt: string } | null;
    recentFailures: { name: string; completedAt: string }[];
  } };
  const health = useQuery({ queryKey: ['admin', 'system-health'], queryFn: () => workspaceService.read<AdminHealth>('/system/health'), refetchInterval: 30_000 });
  return <>
    <PageHeader title="System health" description="The API and database are checked every 30 seconds." actions={<Button variant="outline" disabled={health.isFetching} onClick={() => { void health.refetch(); }}>Refresh</Button>} />
    <QueryContent query={health}>{health.data && <Card className="max-w-2xl space-y-3 p-5">
      <p className="font-semibold">{health.data.status === 'ok' ? 'API ready' : 'API needs attention'}</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Database</dt><dd>{health.data.checks.database?.status === 'up' ? 'Connected' : 'Unavailable'}</dd></div>
        <div><dt className="text-muted-foreground">Database latency</dt><dd>{health.data.checks.database?.latencyMs ?? '—'} ms</dd></div>
        <div><dt className="text-muted-foreground">Database mode</dt><dd>{health.data.databaseMode}</dd></div>
        <div><dt className="text-muted-foreground">Database name</dt><dd>{health.data.databaseName ?? '—'}</dd></div>
        <div><dt className="text-muted-foreground">Background scheduler</dt><dd>{health.data.scheduler.running ? 'Running' : 'Stopped'}</dd></div>
        <div><dt className="text-muted-foreground">Last successful task</dt><dd>{health.data.scheduler.lastSuccessfulTask ? `${health.data.scheduler.lastSuccessfulTask.name} · ${new Date(health.data.scheduler.lastSuccessfulTask.completedAt).toLocaleString('en-IN')}` : 'No run recorded'}</dd></div>
        <div><dt className="text-muted-foreground">Version</dt><dd>{health.data.version}</dd></div>
        <div><dt className="text-muted-foreground">Checked at</dt><dd>{new Date(health.data.timestamp).toLocaleString('en-IN')}</dd></div>
      </dl>
      <div><h2 className="mb-2 font-medium">Scheduled tasks</h2>{health.data.scheduler.tasks.length ? <ul className="space-y-1 text-sm">{health.data.scheduler.tasks.map((task) => <li key={task.name} className="flex flex-wrap justify-between gap-2"><span>{task.name}</span><span className={task.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{task.status} · {new Date(task.completedAt).toLocaleString('en-IN')}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No task run recorded yet.</p>}</div>
    </Card>}</QueryContent>
  </>;
}

export function StaffSessionsPage() {
  return <><PageHeader title="Active sessions" description="Review or sign out devices connected to your staff account." /><SessionsList /></>;
}
