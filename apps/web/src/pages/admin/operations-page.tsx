import { useQuery } from '@tanstack/react-query';
import { ACTIVITY_TYPES } from '@jobsetu/shared';
import { Link, useParams } from 'react-router';
import { AdminPagination, AdminTable, humanize, QueryContent, StaffPermission, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { EmptyState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { workspaceService as api } from '@/services/admin-workspace.service';

const dateText = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const vocabulary = {
  jobType: 'Job and employment types', experienceLevel: 'Experience levels', workMode: 'Work modes',
  qualifications: 'Qualifications', batches: 'Graduation batches', industries: 'Industries',
} as const;

export function VocabularyPage() {
  const facet = useParams().facet as keyof typeof vocabulary;
  if (!Object.hasOwn(vocabulary, facet)) return <EmptyState title="Catalog not found" />;
  return <StaffPermission permission={facet === 'industries' ? 'company:read' : 'job:read'}><Vocabulary facet={facet} /></StaffPermission>;
}

function Vocabulary({ facet }: { facet: keyof typeof vocabulary }) {
  const companies = facet === 'industries';
  const results = useQuery({ queryKey: ['admin', 'vocabulary', facet], queryFn: () => api.read<{ id: string; label: string; count: number }[]>(companies ? '/taxonomy/industries' : `/taxonomy/jobs/${facet}`) });
  const source = companies ? '/admin/companies' : '/admin/jobs';
  return <>
    <PageHeader title={vocabulary[facet]} description={companies ? 'From the industry field on company profiles.' : 'Values and usage from job listings.'}
      actions={<Button asChild variant="outline"><Link to={source}>{companies ? 'Manage companies' : 'Manage jobs'}</Link></Button>} />
    <QueryContent query={results}>{results.data && <AdminTable title={vocabulary[facet]} rows={results.data} columns={[
      { name: 'Value', render: (row) => humanize(row.label) }, { name: companies ? 'Companies' : 'Jobs', render: (row) => row.count.toLocaleString('en-IN') },
    ]} />}</QueryContent>
  </>;
}

export function AccountActivityPage() {
  const { params, page, setFilter } = useAdminFilters();
  const kind = params.get('kind') ?? 'Admin';
  const type = params.get('type') ?? '';
  const list = useQuery({ queryKey: ['admin', 'account-activity', kind, type, page], queryFn: () => api.list<{ id: string; accountId: string; type: string; ipMasked: string | null; createdAt: string }>('/activity', { kind, type: type || undefined, page }) });
  return <>
    <PageHeader title={kind === 'User' ? 'User activity' : kind === 'Employer' ? 'Employer activity' : 'Staff security events'} description="Account activity and sign-in history. Network addresses are masked." />
    <div className="mb-4 flex flex-wrap gap-3">
      <Select aria-label="Account type" className="w-auto" value={kind} onChange={(event) => setFilter('kind', event.target.value)}>
        <option value="Admin">Staff</option><option value="Employer">Employers</option><option value="User">Job seekers</option>
      </Select>
      <Select aria-label="Event type" className="w-auto" value={type} onChange={(event) => setFilter('type', event.target.value)}>
        <option value="">All activity</option>{ACTIVITY_TYPES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
      </Select>
    </div>
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Account activity" rows={list.data.items} columns={[
        { name: 'Event', render: (row) => humanize(row.type) }, { name: 'Account ID', render: (row) => <code>{row.accountId}</code> },
        { name: 'Network', render: (row) => row.ipMasked ?? '—' }, { name: 'Observed (IST)', render: (row) => dateText(row.createdAt) },
      ]} /><AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

export function IntegrationsPage() {
  const { params } = useAdminFilters();
  const { can } = useAdminPerms();
  const section = params.get('section');
  const config = useQuery({ queryKey: ['admin', 'integration-status'], queryFn: () => api.read<{
    googleSignIn: boolean; emailTransport: string; secureCookies: boolean; accessLifetime: string; refreshLifetime: string; lockoutAttempts: number; lockoutMinutes: number;
    jobSeekerRegistration: boolean; employerRegistration: boolean; verifiedWorkspace: boolean; staffJobReview: boolean; approvedEmployerSubmissions: boolean;
    providers: Record<string, { configured: boolean; active?: boolean }>;
  }>('/system/integrations') });
  return <>
    <PageHeader title={section === 'auth' ? 'Authentication settings' : section === 'email' ? 'Email settings' : 'Integrations'} description="Current deployment configuration. Credential values are managed on the API host." />
    <QueryContent query={config}>{config.data && <div className="grid gap-4 xl:grid-cols-2">
      {section !== 'email' && <Card className="space-y-3 p-5"><h2 className="font-semibold">Authentication</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Google sign-in</dt><dd>{config.data.googleSignIn ? 'Configured' : 'Disabled'}</dd></div>
          <div><dt className="text-muted-foreground">Secure cookies</dt><dd>{config.data.secureCookies ? 'Enabled' : 'Disabled'}</dd></div>
          <div><dt className="text-muted-foreground">Access token lifetime</dt><dd>{config.data.accessLifetime}</dd></div>
          <div><dt className="text-muted-foreground">Refresh token lifetime</dt><dd>{config.data.refreshLifetime}</dd></div>
          <div><dt className="text-muted-foreground">Temporary lockout</dt><dd>{config.data.lockoutAttempts} failures · {config.data.lockoutMinutes} minutes</dd></div>
          <div><dt className="text-muted-foreground">Job seeker registration</dt><dd>{config.data.jobSeekerRegistration ? 'Open' : 'Paused'}</dd></div>
          <div><dt className="text-muted-foreground">Employer registration</dt><dd>{config.data.employerRegistration ? 'Open' : 'Paused'}</dd></div>
          <div><dt className="text-muted-foreground">Email verification for job seeker workspace</dt><dd>{config.data.verifiedWorkspace ? 'Required' : 'Optional'}</dd></div>
          <div><dt className="text-muted-foreground">Review before staff job publication</dt><dd>{config.data.staffJobReview ? 'Required' : 'Optional'}</dd></div>
          <div><dt className="text-muted-foreground">Employer approval before job submission</dt><dd>{config.data.approvedEmployerSubmissions ? 'Required' : 'Optional'}</dd></div>
        </dl>
      </Card>}
      {section !== 'auth' && <Card className="space-y-3 p-5"><h2 className="font-semibold">Email delivery</h2>
        <p className="text-sm">Transport <strong>{config.data.emailTransport}</strong></p>
        <div className="flex flex-wrap gap-2">
          {can('audit_log:read') && <Button asChild variant="outline" size="sm"><Link to="/admin/email-logs">Email logs</Link></Button>}
          {can('notification:read') && <Button asChild variant="outline" size="sm"><Link to="/admin/notifications">Delivery queue</Link></Button>}
        </div>
      </Card>}
      {!section && <Card className="space-y-3 p-5"><h2 className="font-semibold">Provider configuration</h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">{Object.entries(config.data.providers).map(([name, provider]) => <div key={name}><dt className="text-muted-foreground">{humanize(name)}</dt><dd>{provider.configured ? provider.active === false ? 'Configured, inactive' : 'Configured' : 'Not configured'}</dd></div>)}
          <div><dt className="text-muted-foreground">Google Analytics</dt><dd>{import.meta.env.VITE_GA_MEASUREMENT_ID ? 'Configured in this web build' : 'Not configured in this web build'}</dd></div>
          <div><dt className="text-muted-foreground">Search Console verification</dt><dd>{import.meta.env.VITE_GOOGLE_SITE_VERIFICATION ? 'Configured in this web build' : 'Not configured in this web build'}</dd></div>
        </dl>
      </Card>}
    </div>}</QueryContent>
  </>;
}

export function EmailLogsPage() {
  const { params, page, setFilter } = useAdminFilters();
  const status = params.get('status') ?? '';
  const list = useQuery({ queryKey: ['admin', 'email-logs', status, page], queryFn: () => api.list<{
    id: string; provider: string; tag: string; to: string; subject: string; status: string; error: string | null; createdAt: string;
  }>('/email-logs', { page, status: status || undefined }) });
  return <>
    <PageHeader title="Email logs" description="Delivery attempts with masked addresses." />
    <Select aria-label="Email status" className="mb-4 w-auto" value={status} onChange={(event) => setFilter('status', event.target.value)}>
      <option value="">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option>
    </Select>
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Email attempts" rows={list.data.items} columns={[
        { name: 'Recipient', render: (row) => row.to }, { name: 'Subject', render: (row) => row.subject }, { name: 'Provider', render: (row) => row.provider },
        { name: 'Result', render: (row) => <>{row.status}<p className="text-muted-foreground">{row.error}</p></> }, { name: 'Time (IST)', render: (row) => dateText(row.createdAt) },
      ]} /><AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}
