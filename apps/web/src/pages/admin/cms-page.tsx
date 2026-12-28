import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BANNER_PLACEMENTS, BRAND, HOME_SECTIONS, LEGAL_CMS_PAGES, STATIC_CMS_PAGES, bannerCmsSchema, brandingCmsSchema, cmsKeySchema,
  cmsHttps, footerCmsSchema, homeCmsSchema, SOCIAL_PLATFORMS, socialMediaCmsSchema, type SocialPlatform, navigationCmsSchema, preferencesCmsSchema, siteHeroSchema, siteNavigationSchema, siteSectionsSchema, staticPageCmsSchema,
  type CmsAction, type CmsDocument, type CmsKey, type CmsOverview, type StaticCmsKey } from '@jobsetu/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { humanize, MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { BannerFields, BrandingFields, FooterFields, HomeFields, NavigationFields, PreferencesFields, SocialMediaFields, StaticFields, newHomeSection } from '@/components/admin/cms-fields';
import { PageHeader } from '@/components/admin/admin-shell';
import { SocialSettingsNotice } from '@/components/admin/social-settings-notice';
import { importPath } from '@/components/admin/universal-import-config';
import { CmsRichText } from '@/components/common/cms-content';
import { EmptyState } from '@/components/common/states';
import { CmsBannerSlot } from '@/components/layout/cms-banner';
import { FOOTER_COMPANY_LINKS, FOOTER_JOB_LINKS, FOOTER_LEGAL_LINKS, FOOTER_SUPPORT_LINKS, NAV_PRIMARY } from '@/components/layout/nav-links';
import { ConfiguredNav } from '@/components/layout/site-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { SITE_SETTINGS_KEY, useSiteSettings } from '@/hooks/use-site-settings';
import { formatDate } from '@/lib/format';
import { mediaUrl } from '@/lib/media';
import { HomeDraftPreview } from '@/pages/home-page';
import { apiRequest } from '@/services/api-client';

const labels: Partial<Record<CmsKey, string>> = { home: 'Homepage Builder', navigation: 'Navigation', footer: 'Footer', branding: 'Website Branding', 'social-media': 'Social Media Settings', banners: 'Banners and Promotions', preferences: 'Website Defaults', ...STATIC_CMS_PAGES };
const top = ['home', 'banners', 'navigation', 'footer', 'branding', 'social-media', 'preferences'] as const;
const labelFor = (key: CmsKey) => labels[key] ?? key;
const cmsStateLabel = (state: CmsDocument['state']) => ({ review: 'In Review', changes_requested: 'Changes Requested' } as Partial<Record<CmsDocument['state'], string>>)[state] ?? humanize(state);
const overviewKey = ['admin', 'cms', 'overview'];
const cmsPath = (key: CmsKey) => `/api/v1/admin/cms/${key}`;
const control = 'rounded-lg border bg-card p-4';

export function CmsOverviewPage() {
  const { can, roleSlug } = useAdminPerms();
  const result = useQuery({ queryKey: overviewKey, queryFn: async () => (await apiRequest<CmsOverview>('/api/v1/admin/cms/overview')).data });
  const data = result.data;
  return <>
    <PageHeader title="Content management" description="Review publication status, recent edits and content performance." actions={<>
      {can('article:create') && <Button asChild><Link to="/admin/articles/new">Create article</Link></Button>}
      {can('ai:universal_import') && <Button variant="outline" asChild><Link to={importPath}>AI Universal Importer</Link></Button>}
      <Button variant="outline" asChild><Link to="/admin/articles">Manage articles</Link></Button>
    </>} />
    {roleSlug === 'super_admin' && <SocialSettingsNotice />}
    {can('setting:read') && <nav aria-label="CMS modules" className="mb-4 flex flex-wrap gap-2">
      {top.filter((key) => key !== 'social-media' || roleSlug === 'super_admin').map((key) => <Button key={key} variant="outline" asChild><Link to={`/admin/content/edit/${key}`}>{labelFor(key)}</Link></Button>)}
      <Button variant="outline" asChild><Link to="/admin/content/pages">Static pages</Link></Button>
    </nav>}
    <QueryContent query={result}>{data && <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {([
          ['Published articles', data.articles.published, 'published'], ['Draft articles', data.articles.draft, 'draft'],
          ['Scheduled articles', data.articles.scheduled, 'scheduled'], ['Pending article review', data.articles.waitingReview, 'review'],
          ['Archived articles', data.articles.archived, 'archived'],
        ] as const).map(([label, count, status]) => <Link key={label} to={`/admin/articles?status=${status}`} className={control}>
          <p className="text-sm text-muted-foreground">{label}</p><strong className="block text-2xl tabular-nums">{count.toLocaleString('en-IN')}</strong>
        </Link>)}
        {!!data.site && <>
          <Link to="/admin/content/edit/banners" className={control}><p className="text-sm text-muted-foreground">Active banners</p><strong className="block text-2xl">{data.site.activeBanners}</strong></Link>
          <Link to="/admin/content/edit/home" className={control}><p className="text-sm text-muted-foreground">Homepage sections</p><strong className="block text-2xl">{data.site.homepageSections}</strong></Link>
          <div className={control}><p className="text-sm text-muted-foreground">Site documents in review</p><strong className="block text-2xl">{data.site.awaitingReview}</strong></div>
        </>}
      </div>
      {!!data.site?.bannerPerformance.length && <Card className="space-y-2 p-4"><h2 className="font-semibold">Banner engagement</h2>
        <ul className="divide-y text-sm">{data.site.bannerPerformance.map((row) => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
          <span className="break-words">{row.title}</span><span>{row.impressions} impressions · {row.clicks} clicks · {row.landings ?? 0} campaign visits · {row.referrals ?? 0} referral visits</span>
        </li>)}</ul>
      </Card>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="min-w-0 space-y-3 p-4"><h2 className="font-semibold">Recent edits</h2>
          {data.recent.length || data.site?.edited.length ? <ul className="space-y-2 text-sm">
            {data.recent.map((row) => <li key={row.id}><Link to={`/admin/articles/${row.id}`} className="break-words underline">{row.title}</Link> · {formatDate(row.updatedAt)}</li>)}
            {data.site?.edited.filter((row) => row.key !== 'social-media' || roleSlug === 'super_admin').map((row) => <li key={row.key}><Link to={`/admin/content/edit/${row.key}`} className="break-words underline">{labelFor(row.key)}</Link> · {formatDate(row.at)}</li>)}
          </ul> : <p className="text-sm text-muted-foreground">No content yet.</p>}
        </Card>
        <Card className="space-y-3 p-4"><h2 className="font-semibold">Article opens in the last 30 days</h2>
          {data.performance.length ? <ul className="space-y-2 text-sm">{data.performance.map((row) => <li key={row.id} className="flex justify-between gap-2">
            <Link to={`/admin/articles/${row.id}`} className="min-w-0 break-words underline">{row.title}</Link><strong>{row.opens.toLocaleString('en-IN')}</strong>
          </li>)}</ul> : <p className="text-sm text-muted-foreground">No article opens recorded in this period.</p>}
        </Card>
        <Card className="space-y-3 p-4"><h2 className="font-semibold">Content checks</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt>Articles missing SEO title or description</dt><dd>{data.missingSeo}</dd></div>
            <div className="flex justify-between gap-2"><dt>Broken managed cover links</dt><dd>{data.brokenMedia}</dd></div>
            {data.site && <div className="flex justify-between gap-2"><dt>Unavailable managed page links</dt><dd>{data.site.brokenInternal?.length ?? 0}</dd></div>}
          </dl>
          {!!data.site?.brokenInternal?.length && <ul className="space-y-1 text-sm">{data.site.brokenInternal.map((url) => <li className="break-all" key={url}>{url}</li>)}</ul>}
          {can('setting:read') && <Link className="text-sm underline" to="/admin/seo?section=metadata">Open metadata report</Link>}
        </Card>
      </div>
    </div>}</QueryContent>
  </>;
}

export function StaticCmsIndex() {
  return <>
    <PageHeader title="Static pages" description="Manage the public information pages and publish site-owner-reviewed policies." />
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(STATIC_CMS_PAGES).map(([key, label]) =>
      <li key={key}><Link className="block rounded-lg border bg-card p-4 text-sm font-semibold hover:underline" to={`/admin/content/edit/${key}`}>{label}</Link></li>)}</ul>
  </>;
}

function initialValue(key: CmsKey, settings?: Record<string, unknown>): unknown {
  if (key === 'home') {
    const oldHero = siteHeroSchema.safeParse(settings?.['site.hero']).data;
    const sections = siteSectionsSchema.safeParse(settings?.['site.home_sections']).data ?? HOME_SECTIONS;
    return {
      hero: { title: oldHero?.title ?? '', description: oldHero?.description ?? '', searchPlaceholder: '', image: null, imageAlt: '', trust: '', primary: null, secondary: null, showStats: true },
      sections: sections.map((type) => newHomeSection(type, true)),
    };
  }
  if (key === 'navigation') {
    const visible = siteNavigationSchema.safeParse(settings?.['site.navigation']).data;
    return { items: NAV_PRIMARY.filter((item) => item.key !== 'home').map((item) => ({
      label: item.label, url: item.to, enabled: visible ? visible.includes(item.key as never) : true, device: 'all', children: [],
    })) };
  }
  if (key === 'footer') {
    const legacyText = (setting: string) => typeof settings?.[setting] === 'string' ? String(settings[setting]) : '';
    return { description: legacyText('site.footer_copy'), logo: null, supportEmail: null, copyright: '', newsletter: true,
      whatsapp: legacyText('community.whatsapp_url') || null, telegram: legacyText('community.telegram_url') || null, socials: [],
      groups: [
        { title: 'Jobs', links: FOOTER_JOB_LINKS }, { title: 'Companies and updates', links: FOOTER_COMPANY_LINKS },
        { title: 'Help and support', links: FOOTER_SUPPORT_LINKS }, { title: 'Legal', links: FOOTER_LEGAL_LINKS },
      ].map((group) => ({ title: group.title, links: group.links.map((item) => ({ label: item.label, url: item.to })) })),
    };
  }
  if (key === 'branding') return {
    name: BRAND.name, tagline: BRAND.tagline, description: BRAND.description, logo: null, darkLogo: null, mobileLogo: null, favicon: null, primary: null, secondary: null,
    contact: '', supportEmail: null, metaTitle: '', metaDescription: '', socialImage: null,
  };
  if (key === 'social-media') {
    const footer = footerCmsSchema.safeParse(settings?.['cms.footer']).data;
    return { floatingEnabled: true, position: 'right', defaultExpanded: true, desktop: true, mobile: true,
      links: (Object.keys(SOCIAL_PLATFORMS) as SocialPlatform[]).map((platform, order) => {
        const legacy = platform === 'whatsapp' || platform === 'telegram'
          ? footer?.[platform] || settings?.['community.' + platform + '_url'] : undefined;
        return { platform, name: SOCIAL_PLATFORMS[platform], url: cmsHttps.safeParse(legacy).data ?? null, enabled: false,
          order, tooltip: '', openInNewTab: true, desktop: true, mobile: true, footer: true, floating: true };
      }) };
  }
  if (key === 'banners') return { items: [] };
  if (key === 'preferences') return { timezone: 'Asia/Kolkata', pageSize: 20, defaultExpiryDays: null,
    features: { newsletter: true, promotions: true, websiteAnalytics: true } };
  return { title: STATIC_CMS_PAGES[key], description: '', content: '', metaTitle: '', metaDescription: '', ownerReviewed: false };
}

const schemas = { home: homeCmsSchema, navigation: navigationCmsSchema, footer: footerCmsSchema, branding: brandingCmsSchema, 'social-media': socialMediaCmsSchema, banners: bannerCmsSchema, preferences: preferencesCmsSchema };
type PreviewSize = 'desktop' | 'tablet' | 'mobile';
const sizeWidths: Record<PreviewSize, number> = { mobile: 390, tablet: 768, desktop: 1280 };

function Fields({ section, value, change }: { section: CmsKey; value: unknown; change: (value: unknown) => void }) {
  if (section === 'home') return <HomeFields value={value as ReturnType<typeof homeCmsSchema.parse>} onChange={change} />;
  if (section === 'navigation') return <NavigationFields value={value as ReturnType<typeof navigationCmsSchema.parse>} onChange={change} />;
  if (section === 'footer') return <FooterFields value={value as ReturnType<typeof footerCmsSchema.parse>} onChange={change} />;
  if (section === 'branding') return <BrandingFields value={value as ReturnType<typeof brandingCmsSchema.parse>} onChange={change} />;
  if (section === 'social-media') return <SocialMediaFields value={value as ReturnType<typeof socialMediaCmsSchema.parse>} onChange={change} />;
  if (section === 'banners') return <BannerFields value={value as ReturnType<typeof bannerCmsSchema.parse>} onChange={change} />;
  if (section === 'preferences') return <PreferencesFields value={value as ReturnType<typeof preferencesCmsSchema.parse>} onChange={change} />;
  return <StaticFields legal={LEGAL_CMS_PAGES.includes(section)} value={value as ReturnType<typeof staticPageCmsSchema.parse>} onChange={change} />;
}

function Preview({ section, value, size }: { section: CmsKey; value: unknown; size: PreviewSize }) {
  const result = (schemas[section as keyof typeof schemas] ?? staticPageCmsSchema).safeParse(value);
  if (!result.success) return <MutationFeedback error={new Error(result.error.issues[0]?.message || 'Check the draft fields.')} />;
  if (section === 'home') return <HomeDraftPreview config={homeCmsSchema.parse(result.data)} device={size} />;
  let body;
  if (section === 'navigation') body = <nav className={size === 'desktop' ? 'flex flex-wrap gap-1' : 'space-y-1'} aria-label="Draft navigation">
    <ConfiguredNav config={navigationCmsSchema.parse(result.data)} mobile={size !== 'desktop'} />
  </nav>;
  else if (section === 'banners') {
    const config = bannerCmsSchema.parse(result.data);
    body = <div className="space-y-4">{BANNER_PLACEMENTS.map((placement) => {
      const items = config.items.filter((item) => item.placement === placement && (item.device === 'all' || item.device === (size === 'desktop' ? 'desktop' : 'mobile')));
      return items.length ? <div className="space-y-2" key={placement}><p className="text-sm font-medium">{humanize(placement)}</p><CmsBannerSlot placement={placement} items={items} /></div> : null;
    })}</div>;
  } else if (section === 'branding') {
    const config = brandingCmsSchema.parse(result.data);
    const logo = size === 'mobile' ? config.mobileLogo || config.logo : config.logo;
    const dark = size !== 'mobile' || !config.mobileLogo ? config.darkLogo : null;
    body = <><div className="flex items-center gap-3">
      {logo && <img src={mediaUrl(logo)} alt="" className={dark ? 'size-10 object-contain dark:hidden' : 'size-10 object-contain'} />}
      {dark && <img src={mediaUrl(dark)} alt="" className="hidden size-10 object-contain dark:block" />}
      <h2 className="break-words text-lg font-semibold">{config.name || BRAND.name}</h2>
      </div><p>{config.tagline}</p><p>{config.description}</p>
      <div className="flex gap-2">{[config.primary, config.secondary].map((color, index) => color && <span key={index} className="size-7 rounded-md border" style={{ backgroundColor: color }} aria-label={color} />)}</div></>;
  } else if (section === 'social-media') {
    const config = socialMediaCmsSchema.parse(result.data);
    const device = size === 'mobile' ? 'mobile' : 'desktop';
    const visible = config.links.filter((link) => link.enabled && link.url && link[device]).sort((a, b) => a.order - b.order);
    const floating = config.floatingEnabled && config[device] ? visible.filter((link) => link.floating) : [];
    const footer = visible.filter((link) => link.footer);
    body = <><p>Floating sidebar: {floating.map((link) => link.name).join(', ') || 'No visible links'}</p>
      <p>Footer: {footer.map((link) => link.name).join(', ') || 'No visible links'}</p></>;
  } else if (section === 'footer') {
    const config = footerCmsSchema.parse(result.data);
    body = <><p>{config.description || BRAND.description}</p><div className="grid gap-3 sm:grid-cols-2">{config.groups.map((group, index) =>
      <div key={index}><h3 className="font-semibold">{group.title}</h3><ul className="text-sm">{group.links.map((link, i) => <li key={i}>{link.label}</li>)}</ul></div>)}</div>
      {config.newsletter && <p>Weekly jobs digest</p>}<p>{config.copyright}</p></>;
  } else {
    const page = staticPageCmsSchema.parse(result.data);
    body = <><h2 className="text-xl font-semibold">{page.title}</h2><p>{page.description}</p><CmsRichText source={page.content} /></>;
  }
  return <div className="mx-auto min-w-0 space-y-3 rounded-xl border bg-card p-4" style={{ maxWidth: sizeWidths[size] }}>{body}</div>;
}

export function CmsEditorPage() {
  const section = cmsKeySchema.safeParse(useParams().key).data;
  const { roleSlug, loading } = useAdminPerms();
  if (section === 'social-media' && loading) return <WaterWaveLoader size={40} label="Loading CMS permissions" />;
  if (section === 'social-media' && roleSlug !== 'super_admin') return <EmptyState title="Super Admin access required" />;
  return section ? <CmsEditor key={section} section={section} /> : <EmptyState title="CMS document not found" />;
}

function CmsEditor({ section }: { section: CmsKey }) {
  const key = ['admin', 'cms', section];
  const data = useQuery({ queryKey: key, queryFn: async () => (await apiRequest<CmsDocument>(cmsPath(section))).data });
  const publicSettings = useSiteSettings();
  const stored = data.data?.draft ?? data.data?.live;
  const defaults = initialValue(section, publicSettings.data);
  let initial = stored ?? defaults;
  if (section === 'social-media') {
    const saved = socialMediaCmsSchema.safeParse(stored).data;
    const fallback = socialMediaCmsSchema.parse(defaults);
    if (saved) initial = { ...saved, links: fallback.links.map((profile) =>
      saved.links.find((link) => link.platform === profile.platform) ?? profile) };
  }
  if (section === 'branding') initial = brandingCmsSchema.safeParse(initial).data ?? defaults;
  return <QueryContent query={data}>{data.data && <QueryContent query={publicSettings}><DocumentForm key={data.data.version} document={data.data}
    initial={initial} /></QueryContent>}</QueryContent>;
}

function DocumentForm({ document, initial }: { document: CmsDocument; initial: unknown }) {
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const [value, setValue] = useState(initial);
  const [preview, setPreview] = useState<PreviewSize | ''>(document.key === 'navigation' ? 'desktop' : '');
  const [confirmation, setConfirmation] = useState<CmsAction | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [scheduleLocal, setScheduleLocal] = useState(document.scheduledAt ? new Date(Date.parse(document.scheduledAt) + 19_800_000).toISOString().slice(0, 16) : '');
  const editable = can('setting:configure');
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);
  const { key, version, state } = document;
  const onSuccess = async (next: CmsDocument) => {
    qc.setQueryData(['admin', 'cms', key], next);
    await Promise.all([qc.invalidateQueries({ queryKey: overviewKey }), qc.invalidateQueries({ queryKey: SITE_SETTINGS_KEY })]);
  };
  const save = useMutation({ mutationFn: async () => (await apiRequest<CmsDocument>(`${cmsPath(key)}/draft`, { method: 'PUT', body: { version, draft: value } })).data, onSuccess });
  const act = useMutation({ mutationFn: async (body: CmsAction) => (await apiRequest<CmsDocument>(`${cmsPath(key)}/actions`, { method: 'POST', body })).data, onSuccess });
  const busy = save.isPending || act.isPending;
  const next: Partial<Record<CmsDocument['state'], CmsAction['action']>> = { draft: 'review', review: 'approve', approved: 'publish' };
  const labels: Record<CmsAction['action'], string> = { review: 'Submit for review', approve: 'Approve draft', reopen: 'Request changes', reject: 'Reject draft', publish: 'Publish changes', archive: 'Archive published version', restore: 'Restore as draft', schedule: 'Schedule publication', cancel_schedule: 'Cancel scheduled publication' };
  const action = next[state];
  const legal = LEGAL_CMS_PAGES.includes(key as StaticCmsKey);
  return <>
    <PageHeader title={labelFor(key)} description={Object.hasOwn(STATIC_CMS_PAGES, key) ? `Public page /${key}` : undefined} actions={
      <Button asChild variant="outline"><Link to={Object.hasOwn(STATIC_CMS_PAGES, key) ? '/admin/content/pages' : '/admin/content'}>CMS overview</Link></Button>} />
    {key === 'social-media' && <SocialSettingsNotice editor />}
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Badge variant="outline">{cmsStateLabel(state)}</Badge>
      {document.publishedAt && <span className="text-sm text-muted-foreground">Published version {document.publishedVersion ?? 'legacy'} · Live since {formatDate(document.publishedAt)}</span>}
      {document.editedAt && <span className="text-sm text-muted-foreground">Last edited {formatDate(document.editedAt)}{document.editedBy ? ` by ${document.editedBy.email}` : ''}</span>}
      {document.createdAt && <span className="text-sm text-muted-foreground">Created {formatDate(document.createdAt)}</span>}
      {document.updatedAt && <span className="text-sm text-muted-foreground">Updated {formatDate(document.updatedAt)}</span>}
      {document.scheduledAt && <span className="text-sm text-muted-foreground">Scheduled for {new Date(document.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</span>}
      {dirty && <span className="text-sm text-muted-foreground">Unsaved edits</span>}
    </div>
    {(state === 'changes_requested' || state === 'rejected') && document.reviewNote && <p className="mb-3 rounded-lg border border-amber-500/40 p-3 text-sm"><strong>{state === 'rejected' ? 'Rejection reason' : 'Requested changes'}:</strong> {document.reviewNote}</p>}
    {document.scheduleError && <p role="alert" className="mb-3 rounded-lg border border-destructive/40 p-3 text-sm">Scheduled publication failed: {document.scheduleError} {document.scheduledAt ? 'The worker will retry.' : 'Retries stopped. Correct the issue and schedule it again.'}</p>}
    {legal && <p className="mb-4 rounded-lg border p-3 text-sm">Owner review is required before publishing policy text. DharamAiTech’s existing copy stays live until you publish a revision.</p>}
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {key !== 'preferences' && <label className="flex items-center gap-2 text-sm">Preview<Select aria-label="Preview device" value={preview} className="w-auto" onChange={(event) => setPreview(event.target.value as PreviewSize | '')}>
        <option value="">Off</option><option value="desktop">Desktop</option><option value="tablet">Tablet</option><option value="mobile">Mobile</option>
      </Select></label>}
      {editable && <Button loading={save.isPending} disabled={busy || (!dirty && version > 0)} onClick={() => save.mutate()}>Save draft</Button>}
      {editable && action && action !== 'publish' && <Button variant="outline" loading={!confirmation && act.isPending && act.variables?.action === action}
        disabled={busy || dirty || version === 0} onClick={() => act.mutate({ version, action })}>{labels[action]}</Button>}
      {editable && action === 'publish' && !document.scheduledAt && <Button variant="outline" loading={!confirmation && act.isPending && act.variables?.action === action}
        disabled={busy || dirty} onClick={() => setConfirmation({ version, action })}>{labels[action]}</Button>}
      {editable && state === 'review' && <Button variant="ghost" disabled={busy || dirty} loading={act.isPending && act.variables?.action === 'reject'}
        onClick={() => setConfirmation({ version, action: 'reject' })}>Reject with reason</Button>}
      {editable && (state === 'review' || state === 'approved') && <Button variant="ghost" loading={act.isPending && act.variables?.action === 'reopen'}
        disabled={busy || dirty} onClick={() => setConfirmation({ version, action: 'reopen' })}>Request changes</Button>}
      {editable && state === 'approved' && !document.scheduledAt && <>
        <label className="grid gap-1 text-xs">Schedule date and time <Input aria-label="Schedule publication in Asia/Kolkata" type="datetime-local" value={scheduleLocal} onChange={(event) => setScheduleLocal(event.target.value)} className="w-auto" /></label>
        <span className="self-end pb-2 text-xs text-muted-foreground">Asia/Kolkata</span>
        <Button variant="outline" disabled={busy || dirty || !scheduleLocal || new Date(`${scheduleLocal}:00+05:30`) <= new Date()} loading={act.isPending && act.variables?.action === 'schedule'}
          onClick={() => act.mutate({ version, action: 'schedule', scheduledAt: new Date(`${scheduleLocal}:00+05:30`).toISOString() })}>Schedule publication</Button>
      </>}
      {editable && document.scheduledAt && <Button variant="outline" disabled={busy || dirty} loading={act.isPending && act.variables?.action === 'cancel_schedule'}
        onClick={() => act.mutate({ version, action: 'cancel_schedule' })}>Cancel scheduled publication</Button>}
      {editable && document.live !== null && <Button variant="ghost" disabled={busy || dirty} onClick={() => setConfirmation({ version, action: 'archive' })}>Archive live version</Button>}
    </div>
    {action === 'review' && (dirty || version === 0) && <p className="mb-3 text-sm text-muted-foreground">Save the draft before submitting it for review.</p>}
    {!editable && <p className="mb-3 text-sm text-muted-foreground">Your role can view this document but does not have setting:configure, which is required to edit, approve, restore or publish it.</p>}
    {confirmation && <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border p-3" role="group" aria-label="Confirm CMS action">
      {(confirmation.action === 'reopen' || confirmation.action === 'reject') && <label className="grid w-full gap-1 text-sm">{confirmation.action === 'reject' ? 'Reason for rejection' : 'What needs changing'}
        <Textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} rows={2} />
      </label>}
      <Button loading={act.isPending} disabled={busy || dirty || (['reopen', 'reject'].includes(confirmation.action) && reviewNote.trim().length < 5)}
        onClick={() => act.mutate(['reopen', 'reject'].includes(confirmation.action) ? { ...confirmation, note: reviewNote.trim() } : confirmation)}>
        Confirm {labels[confirmation.action].toLowerCase()}
      </Button>
      <Button disabled={busy} variant="ghost" onClick={() => { setConfirmation(null); setReviewNote(''); act.reset(); }}>Cancel</Button>
    </div>}
    <MutationFeedback error={save.error ?? act.error} />
    {can('audit_log:read') && <Link className="mb-4 inline-block text-sm underline" to="/admin/audit?resourceType=SystemSetting">View CMS audit history</Link>}
    {preview && <section className="my-4 space-y-2 rounded-xl border bg-muted/30 p-3" aria-label="Draft preview"
      onClickCapture={(event) => { if ((event.target as Element).closest('a')) { event.preventDefault(); event.stopPropagation(); } }}
      onSubmitCapture={(event) => { event.preventDefault(); event.stopPropagation(); }}>
      <h2 className="text-sm font-semibold">Draft preview · {humanize(preview)}</h2><Preview section={key} value={value} size={preview} />
    </section>}
    <fieldset disabled={!editable || busy} className="min-w-0"><Fields section={key} value={value} change={setValue} /></fieldset>
    {document.revisions.length > 0 && <Card className="mt-4 space-y-2 p-4"><h2 className="font-semibold">Published versions</h2>
      <ul className="space-y-2">{document.revisions.map((revision) => <li key={revision.id} className="rounded-lg border p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{revision.action === 'publish' ? 'Published' : 'Archived'} · {new Date(revision.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}{revision.editor ? ` · ${revision.editor.email}` : ''}</span>
          {editable && <Button size="sm" variant="outline" disabled={busy || dirty} onClick={() => setConfirmation({ version, action: 'restore', revisionId: revision.id })}>Restore as draft</Button>}
        </div>
        {!!revision.changedFields.length && <p className="mt-1 text-xs text-muted-foreground">Changed fields: {revision.changedFields.join(', ')}</p>}
        <details className="mt-2"><summary className="cursor-pointer">View this version</summary><div className="mt-2"><Preview section={key} value={revision.value} size="desktop" /></div></details>
      </li>)}</ul>
    </Card>}
  </>;
}
