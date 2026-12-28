import { BANNER_PLACEMENTS, BANNER_TYPES, CMS_DEVICES, CMS_INTERNAL_LINKS, HOME_COMPONENTS, HOME_JOB_COMPONENTS, cmsHttps, type BannerCms,
  SOCIAL_PLATFORMS, type SocialMediaCms, type SocialMediaLink, type BrandingCms, type CmsBanner, type FooterCms, type HomeCms, type HomeCmsSection, type NavigationCms, type PreferencesCms, type StaticPageCms } from '@jobsetu/shared';
import { useId, useState, type ReactNode } from 'react';
import { humanize } from '@/components/admin/admin-data';
import { MediaPicker } from '@/components/admin/media-picker';
import { HOME_HEADINGS } from '@/components/home/cms-home-sections';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';

const label = 'grid min-w-0 gap-1.5 text-sm';
const grid = 'grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2';
export type Change<T> = (value: T) => void;
type LinkValue = { label: string; url: string };
const emptyLink = (): LinkValue => ({ label: '', url: '' });
const updateAt = <T,>(rows: T[], index: number, value: T) => rows.map((row, i) => i === index ? value : row);
const removeAt = <T,>(rows: T[], index: number) => rows.filter((_, i) => i !== index);
function move<T>(rows: T[], from: number, to: number) {
  if (from === to || from < 0 || from >= rows.length || to < 0 || to >= rows.length) return rows;
  const result = [...rows];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item!);
  return result;
}

export function TextField({ title, value, onChange, length = 120, multiline, type }: {
  title: string; value: string | null; onChange: Change<string>; length?: number; multiline?: boolean; type?: 'email' | 'url';
}) {
  return <label className={label}>{title}{multiline ? <Textarea rows={4} maxLength={length} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /> :
    <Input type={type} maxLength={length} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />}</label>;
}

export function MarkupField({ value, onChange, length = 28_000 }: { value: string; onChange: Change<string>; length?: number }) {
  return <div className="space-y-2">
    <label className={label}>Content <Textarea rows={12} maxLength={length} value={value} onChange={(e) => onChange(e.target.value)} /></label>
    <p className="break-words text-sm text-muted-foreground">Use Markdown for headings, bold text, lists, links, images, tables and code blocks.</p>
  </div>;
}

function Check({ title, value, onChange }: { title: string; value: boolean; onChange: Change<boolean> }) {
  return <label className="flex items-center gap-2 text-sm">
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> {title}
  </label>;
}

function Choice<T extends string>({ title, options, value, onChange }: { title: string; options: readonly T[]; value: T; onChange: Change<T> }) {
  return <label className={label}>{title}<Select value={value} onChange={(e) => onChange(e.target.value as T)}>
    {options.map((entry) => <option key={entry} value={entry}>{humanize(entry)}</option>)}
  </Select></label>;
}

export function ImageField({ title, value, onChange }: { title: string; value: string | null; onChange: Change<string | null> }) {
  const { can } = useAdminPerms();
  return <div>
    <TextField title={title} value={value} onChange={(url) => onChange(url || null)} length={500} />
    {['article:read', 'company:update', 'setting:configure'].some(can) && <MediaPicker onSelect={onChange} />}
  </div>;
}

function LinkFields({ title, value, onChange }: { title: string; value: LinkValue; onChange: Change<LinkValue> }) {
  const id = useId();
  return <div className={grid}>
    <TextField title={`${title} label`} value={value.label} onChange={(entry) => onChange({ ...value, label: entry })} length={40} />
    <label className={label}>{title} destination<Input value={value.url} list={id} maxLength={500} onChange={(e) => onChange({ ...value, url: e.target.value })} />
      <datalist id={id}>{CMS_INTERNAL_LINKS.map((entry) => <option value={entry} key={entry} />)}</datalist>
    </label>
  </div>;
}

function OptionalLink({ title, value, onChange }: { title: string; value: LinkValue | null; onChange: Change<LinkValue | null> }) {
  return <fieldset className="min-w-0 space-y-2 rounded-lg border p-3"><legend className="px-1 text-sm font-medium">{title}</legend>
    <Check title={`Show ${title.toLowerCase()}`} value={Boolean(value)} onChange={(checked) => onChange(checked ? emptyLink() : null)} />
    {value && <LinkFields title={title} value={value} onChange={onChange} />}
  </fieldset>;
}

function Actions({ up, down, remove }: { up?: () => void; down?: () => void; remove?: () => void }) {
  return <div className="flex flex-wrap gap-1.5">
    {up && <Button type="button" variant="outline" size="sm" onClick={up}>Move up</Button>}
    {down && <Button type="button" variant="outline" size="sm" onClick={down}>Move down</Button>}
    {remove && <Button type="button" variant="ghost" size="sm" onClick={remove}>Remove</Button>}
  </div>;
}

function LinkList({ title, value, onChange, limit = 12 }: { title: string; value: LinkValue[]; onChange: Change<LinkValue[]>; limit?: number }) {
  const [dragged, setDragged] = useState<number | null>(null);
  return <fieldset className="min-w-0 space-y-2 rounded-lg border p-3"><legend className="px-1 text-sm font-medium">{title}</legend>
    <p className="text-xs text-muted-foreground">Drag the handle to reorder, or use Move up and Move down.</p>
    {value.map((entry, index) => <div className="space-y-2 rounded-lg bg-muted/50 p-3" key={index} onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); if (dragged !== null && dragged !== index) onChange(move(value, dragged, index)); setDragged(null); }}>
      <button type="button" draggable aria-label={`Drag link ${index + 1} to reorder`} className="cursor-grab rounded border px-2 py-1 text-xs"
        onDragStart={(event) => { setDragged(index); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(index)); }} onDragEnd={() => setDragged(null)}>↕ Drag to reorder</button>
      <LinkFields title={`Link ${index + 1}`} value={entry} onChange={(updated) => onChange(updateAt(value, index, updated))} />
      <Actions up={index > 0 ? () => onChange(move(value, index, index - 1)) : undefined}
        down={index < value.length - 1 ? () => onChange(move(value, index, index + 1)) : undefined}
        remove={() => onChange(removeAt(value, index))} />
    </div>)}
    <Button type="button" variant="outline" size="sm" disabled={value.length >= limit} onClick={() => onChange([...value, emptyLink()])}>Add link</Button>
  </fieldset>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="min-w-0 space-y-3 p-4"><h3 className="font-semibold">{title}</h3>{children}</Card>;
}

export const newHomeSection = (type: HomeCmsSection['type'], enabled = false): HomeCmsSection => ({
  type, enabled, heading: '', description: '', layout: 'cards', limit: type === 'latest' ? 6 : 4, device: 'all', cta: null, source: 'automatic', items: [],
});

export function HomeFields({ value, onChange }: { value: HomeCms; onChange: Change<HomeCms> }) {
  const hero = value.hero;
  const sections = value.sections;
  const heroChange = (patch: Partial<HomeCms['hero']>) => onChange({ ...value, hero: { ...hero, ...patch } });
  const moveSection = (from: number, to: number) => onChange({ ...value, sections: move(sections, from, to) });
  const available = HOME_COMPONENTS.filter((type) => !sections.some((entry) => entry.type === type));
  return <div className="space-y-4">
    <Section title="Hero">
      <div className={grid}>
        <TextField title="Headline" value={hero.title} onChange={(title) => heroChange({ title })} />
        <TextField title="Search placeholder" value={hero.searchPlaceholder} onChange={(searchPlaceholder) => heroChange({ searchPlaceholder })} length={100} />
        <TextField title="Subtitle" value={hero.description} onChange={(description) => heroChange({ description })} length={360} multiline />
        <TextField title="Trust indicator" value={hero.trust} onChange={(trust) => heroChange({ trust })} />
        <ImageField title="Hero image URL" value={hero.image} onChange={(image) => heroChange({ image })} />
        <TextField title="Image alt text" value={hero.imageAlt} onChange={(imageAlt) => heroChange({ imageAlt })} length={200} />
      </div>
      <Check title="Display live homepage statistics" value={hero.showStats} onChange={(showStats) => heroChange({ showStats })} />
      <div className={grid}><OptionalLink title="Primary action" value={hero.primary} onChange={(primary) => heroChange({ primary })} />
        <OptionalLink title="Secondary action" value={hero.secondary} onChange={(secondary) => heroChange({ secondary })} /></div>
    </Section>
    <Section title="Homepage sections">
      {available.length > 0 && <label className={label}>Add section<Select value="" onChange={(e) => {
        const type = e.target.value as HomeCmsSection['type'];
        if (type) onChange({ ...value, sections: [...sections, newHomeSection(type, true)] });
      }}><option value="">Choose a component</option>
        {available.map((type) => <option key={type} value={type}>{HOME_HEADINGS[type]}</option>)}
      </Select></label>}
      <ol className="space-y-2">
        {sections.map((section, index) => {
          const change = (patch: Partial<HomeCmsSection>) => onChange({ ...value, sections: updateAt(sections, index, { ...section, ...patch }) });
          const manual = HOME_JOB_COMPONENTS.includes(section.type) || section.type === 'companies';
          return <li key={section.type} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
            event.preventDefault();
            const source = event.dataTransfer.getData('text/jobsetu-section');
            if (/^\d+$/.test(source)) moveSection(Number(source), index);
          }} className="rounded-xl border bg-card px-3 py-2">
            <details>
              <summary className="cursor-pointer break-words text-sm font-medium">{section.heading || HOME_HEADINGS[section.type]} · {section.enabled ? 'Visible' : 'Disabled'}</summary>
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span draggable onDragStart={(event) => event.dataTransfer.setData('text/jobsetu-section', String(index))} className="cursor-grab select-none text-xs text-muted-foreground">Drag to reorder</span>
                  <Actions up={index > 0 ? () => moveSection(index, index - 1) : undefined}
                    down={index < sections.length - 1 ? () => moveSection(index, index + 1) : undefined}
                    remove={() => onChange({ ...value, sections: removeAt(sections, index) })} />
                </div>
                <Check title="Place section on homepage" value={section.enabled} onChange={(enabled) => change({ enabled })} />
                <div className={grid}>
                  <TextField title="Heading" value={section.heading} onChange={(heading) => change({ heading })} length={100} />
                  <TextField title="Description" value={section.description} onChange={(description) => change({ description })} length={300} />
                  <Choice title="Layout" options={['cards', 'list']} value={section.layout} onChange={(layout) => change({ layout })} />
                  <Choice title="Device visibility" options={CMS_DEVICES} value={section.device} onChange={(device) => change({ device })} />
                  <label className={label}>Item limit<Input type="number" min={1} max={12} value={section.limit} onChange={(e) => change({ limit: Number(e.target.value) })} /></label>
                  {manual && <Choice title="Content source" options={['automatic', 'manual']} value={section.source} onChange={(source) => change({ source })} />}
                </div>
                {manual && section.source === 'manual' && <ManualSlugs value={section.items} onChange={(items) => change({ items })} />}
                <OptionalLink title="Section action" value={section.cta} onChange={(cta) => change({ cta })} />
              </div>
            </details>
          </li>;
        })}
      </ol>
    </Section>
  </div>;
}

function ManualSlugs({ value, onChange }: { value: string[]; onChange: Change<string[]> }) {
  return <label className={label}>Job or company URL slugs, in display order (one per line)
    <Textarea defaultValue={value.join('\n')} rows={4} onChange={(event) => onChange(event.target.value.split('\n').map((item) => item.trim()).filter(Boolean))} />
  </label>;
}

export function NavigationFields({ value, onChange }: { value: NavigationCms; onChange: Change<NavigationCms> }) {
  const items = value.items;
  const [dragged, setDragged] = useState<number | null>(null);
  return <Section title="Primary navigation">
    <p className="text-sm text-muted-foreground">Drag an item to reorder it. Move up and Move down also work with a keyboard. Dropdown links can be reordered inside each item.</p>
    {items.map((item, index) => {
      const change = (patch: Partial<typeof item>) => onChange({ items: updateAt(items, index, { ...item, ...patch }) });
      return <details className="rounded-xl border p-3" key={`${item.url}-${index}`} onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); if (dragged !== null && dragged !== index) onChange({ items: move(items, dragged, index) }); setDragged(null); }}>
        <summary className="cursor-pointer text-sm font-semibold">{item.label || `Navigation item ${index + 1}`}</summary>
        <button type="button" draggable aria-label={`Drag ${item.label || `navigation item ${index + 1}`} to reorder`} className="cursor-grab rounded border px-2 py-1 text-xs"
          onDragStart={(event) => { setDragged(index); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(index)); }} onDragEnd={() => setDragged(null)}>↕ Drag to reorder</button>
        <div className="mt-3 space-y-3">
          <LinkFields title="Navigation item" value={item} onChange={change} />
          <Choice title="Visibility" options={CMS_DEVICES} value={item.device} onChange={(device) => change({ device })} />
          <Check title="Enabled" value={item.enabled} onChange={(enabled) => change({ enabled })} />
          <LinkList title="Dropdown links" value={item.children} onChange={(children) => change({ children })} limit={8} />
          <Actions up={index ? () => onChange({ items: move(items, index, index - 1) }) : undefined}
            down={index < items.length - 1 ? () => onChange({ items: move(items, index, index + 1) }) : undefined}
            remove={() => onChange({ items: removeAt(items, index) })} />
        </div>
      </details>;
    })}
    <Button type="button" variant="outline" disabled={items.length >= 12} onClick={() => onChange({ items: [...items, { ...emptyLink(), enabled: true, device: 'all', children: [] }] })}>Add navigation item</Button>
  </Section>;
}

export function FooterFields({ value, onChange }: { value: FooterCms; onChange: Change<FooterCms> }) {
  const change = (patch: Partial<FooterCms>) => onChange({ ...value, ...patch });
  return <Section title="Footer content">
    <div className={grid}>
      <TextField title="Website description" value={value.description} onChange={(description) => change({ description })} length={360} multiline />
      <ImageField title="Footer logo URL" value={value.logo} onChange={(logo) => change({ logo })} />
      <TextField title="Support email" type="email" value={value.supportEmail} onChange={(supportEmail) => change({ supportEmail: supportEmail || null })} length={254} />
      <TextField title="Copyright line" value={value.copyright} onChange={(copyright) => change({ copyright })} length={140} />
    </div>
    <Check title="Show the newsletter signup" value={value.newsletter} onChange={(newsletter) => change({ newsletter })} />
    <p className="text-sm text-muted-foreground">Manage community profiles and footer social links in Social Media Settings.</p>
    <h4 className="font-medium">Footer link groups</h4>
    {value.groups.map((group, index) => <details key={index} className="space-y-2 rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-semibold">{group.title || `Link group ${index + 1}`}</summary>
      <TextField title="Group title" value={group.title} onChange={(title) => change({ groups: updateAt(value.groups, index, { ...group, title }) })} length={40} />
      <LinkList title="Links" value={group.links} onChange={(links) => change({ groups: updateAt(value.groups, index, { ...group, links }) })} />
      <Actions up={index ? () => change({ groups: move(value.groups, index, index - 1) }) : undefined}
        down={index < value.groups.length - 1 ? () => change({ groups: move(value.groups, index, index + 1) }) : undefined}
        remove={() => change({ groups: removeAt(value.groups, index) })} />
    </details>)}
    <Button type="button" variant="outline" disabled={value.groups.length >= 6} onClick={() => change({ groups: [...value.groups, { title: '', links: [] }] })}>Add link group</Button>
  </Section>;
}

function dateTime(value: string | null) {
  return value ? new Date(Date.parse(value) + 19_800_000).toISOString().slice(0, 16) : '';
}
function newBanner(): CmsBanner {
  return {
    id: `banner-${crypto.randomUUID()}`, type: 'promotion', title: 'New banner', description: '', image: null, mobileImage: null, imageAlt: '',
    cta: null, placement: 'home_top', priority: 0, startsAt: null, endsAt: null, active: false, audience: 'everyone', device: 'all', dismissible: false,
  };
}

export function BannerFields({ value, onChange }: { value: BannerCms; onChange: Change<BannerCms> }) {
  return <Section title="Banners and announcements">
    {value.items.map((item, index) => {
      const change = (patch: Partial<CmsBanner>) => onChange({ items: updateAt(value.items, index, { ...item, ...patch }) });
      return <details key={item.id} className="rounded-xl border p-3">
        <summary className="cursor-pointer text-sm font-semibold">{item.title || 'Untitled banner'} · {humanize(item.placement)}</summary>
        <div className="mt-3 space-y-3">
          <div className={grid}>
            <TextField title="Banner title" value={item.title} onChange={(title) => change({ title })} />
            <TextField title="Description" value={item.description} onChange={(description) => change({ description })} length={350} multiline />
            <ImageField title="Image URL" value={item.image} onChange={(image) => change({ image })} />
            <ImageField title="Mobile image URL" value={item.mobileImage} onChange={(mobileImage) => change({ mobileImage })} />
            <TextField title="Image alt text" value={item.imageAlt} onChange={(imageAlt) => change({ imageAlt })} length={200} />
            <Choice title="Type" options={BANNER_TYPES} value={item.type} onChange={(type) => change({ type })} />
            {item.type === 'promotion' && <>
              <TextField title="Campaign name" value={item.campaign ?? ''} onChange={campaign => change({ campaign })} />
              <TextField title="Advertiser" value={item.advertiser ?? ''} onChange={advertiser => change({ advertiser })} />
              <p className="break-all text-sm">Referral link · {window.location.origin}/?ref={item.id}</p>
              <TextField title="UTM campaign" value={item.utmCampaign ?? ''} onChange={utmCampaign => change({ utmCampaign })} />
              <Choice title="Promoted content" options={['advertisement', 'sponsored_job', 'featured_company']} value={item.promotionKind ?? 'advertisement'} onChange={promotionKind => change({ promotionKind })} />
              {item.promotionKind && item.promotionKind !== 'advertisement' && <TextField title="Published job or company slug" value={item.entitySlug ?? ''} onChange={entitySlug => change({ entitySlug: entitySlug || undefined })} />}
            </>}
            <Choice title="Placement" options={BANNER_PLACEMENTS} value={item.placement} onChange={(placement) => change({ placement })} />
            <Choice title="Audience" options={['everyone', 'guests', 'job_seekers', 'employers']} value={item.audience} onChange={(audience) => change({ audience })} />
            <Choice title="Devices" options={CMS_DEVICES} value={item.device} onChange={(device) => change({ device })} />
            <label className={label}>Priority<Input type="number" min={0} max={1000} value={item.priority} onChange={(e) => change({ priority: Number(e.target.value) })} /></label>
            <label className={label}>Start time (IST)<Input type="datetime-local" value={dateTime(item.startsAt)} onChange={(e) => change({ startsAt: e.target.value ? `${e.target.value}:00+05:30` : null })} /></label>
            <label className={label}>End time (IST)<Input type="datetime-local" value={dateTime(item.endsAt)} onChange={(e) => change({ endsAt: e.target.value ? `${e.target.value}:00+05:30` : null })} /></label>
          </div>
          <OptionalLink title="Banner action" value={item.cta} onChange={(cta) => change({ cta })} />
          <Check title="Active" value={item.active} onChange={(active) => change({ active })} />
          <Check title="Visitors can dismiss" value={item.dismissible} onChange={(dismissible) => change({ dismissible })} />
          <Actions remove={() => onChange({ items: removeAt(value.items, index) })} />
        </div>
      </details>;
    })}
    <Button type="button" variant="outline" disabled={value.items.length >= 25} onClick={() => onChange({ items: [...value.items, newBanner()] })}>Add banner</Button>
  </Section>;
}

export function BrandingFields({ value, onChange }: { value: BrandingCms; onChange: Change<BrandingCms> }) {
  return <Section title="Website identity">
    {!value.logo && !value.darkLogo && !value.mobileLogo && <p className="text-sm text-muted-foreground">
      Add the official DharamAiTech logo to display it beside the site name.
    </p>}
    <div className={grid}>
      {([
        ['name', 'Website name', 40], ['tagline', 'Tagline', 140], ['description', 'Website description', 360],
        ['contact', 'Contact information', 200], ['metaTitle', 'Default SEO title', 70], ['metaDescription', 'Default SEO description', 170],
      ] as const).map(([key, title, length]) => <TextField key={key} title={title} length={length} value={value[key]} onChange={(entry) => onChange({ ...value, [key]: entry })} />)}
      <TextField title="Support email" type="email" value={value.supportEmail} onChange={(supportEmail) => onChange({ ...value, supportEmail: supportEmail || null })} length={254} />
      {([['logo', 'Logo URL'], ['darkLogo', 'Dark mode logo'], ['mobileLogo', 'Mobile logo'], ['favicon', 'Favicon URL'], ['socialImage', 'Default social sharing image URL']] as const)
        .map(([key, title]) => <ImageField key={key} title={title} value={value[key] ?? null} onChange={(entry) => onChange({ ...value, [key]: entry })} />)}
      <TextField title="Google Search Console verification token" value={value.googleVerification ?? ''} onChange={(googleVerification) => onChange({ ...value, googleVerification })} />
      <TextField title="Bing verification token" value={value.bingVerification ?? ''} onChange={(bingVerification) => onChange({ ...value, bingVerification })} />
      <TextField title="Home breadcrumb label" value={value.homeBreadcrumb ?? ''} onChange={(homeBreadcrumb) => onChange({ ...value, homeBreadcrumb })} />
      <TextField title="Additional robots.txt exclusions (one path per line)" multiline length={4000} value={(value.disallowPaths ?? []).join('\n')} onChange={(s) => onChange({ ...value, disallowPaths: s ? s.split('\n') : [] })} />
      {([['primary', 'Primary color'], ['secondary', 'Secondary color']] as const).map(([key, title]) =>
        <TextField key={key} title={`${title} (hex)`} value={value[key]} length={7} onChange={(entry) => onChange({ ...value, [key]: entry || null })} />)}
    </div>
  </Section>;
}

export function StaticFields({ value, onChange, legal }: { value: StaticPageCms; onChange: Change<StaticPageCms>; legal: boolean }) {
  return <Section title="Page content">
    <div className={grid}>
      <TextField title="Page title" value={value.title} onChange={(title) => onChange({ ...value, title })} />
      <TextField title="Optional URL alias under /pages/" value={value.slug ?? ''} length={160} onChange={(slug) => onChange({ ...value, slug: slug || undefined })} />
      <TextField title="Description" value={value.description} onChange={(description) => onChange({ ...value, description })} length={350} />
      <TextField title="SEO title" value={value.metaTitle} onChange={(metaTitle) => onChange({ ...value, metaTitle })} length={70} />
      <TextField title="SEO description" value={value.metaDescription} onChange={(metaDescription) => onChange({ ...value, metaDescription })} length={170} />
    </div>
    <MarkupField value={value.content} onChange={(content) => onChange({ ...value, content })} />
    {legal && <Check title="The site owner reviewed and approved this policy text" value={value.ownerReviewed} onChange={(ownerReviewed) => onChange({ ...value, ownerReviewed })} />}
  </Section>;
}

export function PreferencesFields({ value, onChange }: { value: PreferencesCms; onChange: Change<PreferencesCms> }) {
  return <Section title="Public defaults and features">
    <div className={grid}>
      <TextField title="Default editorial time zone" value={value.timezone} length={80} onChange={(timezone) => onChange({ ...value, timezone })} />
      <label className={label}>Default jobs per page<Select value={value.pageSize} onChange={(event) => onChange({ ...value, pageSize: Number(event.target.value) as PreferencesCms['pageSize'] })}>
        {[10, 20, 50].map((count) => <option key={count} value={count}>{count}</option>)}
      </Select></label>
      <label className={label}>Suggested job expiry (days)<Input type="number" min={1} max={365} value={value.defaultExpiryDays ?? ''}
        onChange={(event) => onChange({ ...value, defaultExpiryDays: event.target.value ? Number(event.target.value) : null })} /></label>
      <label className={label}>First year in graduation batch picker<Input type="number" min={2000} max={2100}
        placeholder="2000" value={value.firstGraduationYear ?? ''} onChange={(event) => onChange({
          ...value, firstGraduationYear: event.target.value ? Number(event.target.value) : undefined,
        })} /></label>
      <label className={label}>Last year in graduation batch picker<Input type="number" min={2000} max={2100}
        placeholder="2100" value={value.lastGraduationYear ?? ''} onChange={(event) => onChange({
          ...value, lastGraduationYear: event.target.value ? Number(event.target.value) : undefined,
        })} /></label>
      <label className={label}>Catalog currency<Input value="INR" readOnly /></label>
    </div>
    <Check title="Show newsletter signup" value={value.features.newsletter} onChange={(newsletter) => onChange({ ...value, features: { ...value.features, newsletter } })} />
    <Check title="Show website promotions and announcements" value={value.features.promotions} onChange={(promotions) => onChange({ ...value, features: { ...value.features, promotions } })} />
    <Check title="Record public website page opens and banner engagement" value={value.features.websiteAnalytics}
      onChange={(websiteAnalytics) => onChange({ ...value, features: { ...value.features, websiteAnalytics } })} />
  </Section>;
}

export function SocialMediaFields({ value, onChange }: { value: SocialMediaCms; onChange: Change<SocialMediaCms> }) {
  const change = (patch: Partial<SocialMediaCms>) => onChange({ ...value, ...patch });
  return <div className="space-y-4">
    <Section title="Floating sidebar">
      <div className={grid}>
        <Choice title="Sidebar position" options={['right', 'left'] as const} value={value.position} onChange={(position) => change({ position })} />
        <Check title="Enable floating social sidebar" value={value.floatingEnabled} onChange={(floatingEnabled) => change({ floatingEnabled })} />
        <Check title="Default to expanded on desktop" value={value.defaultExpanded} onChange={(defaultExpanded) => change({ defaultExpanded })} />
        <Check title="Show sidebar on desktop" value={value.desktop} onChange={(desktop) => change({ desktop })} />
        <Check title="Show social button on mobile" value={value.mobile} onChange={(mobile) => change({ mobile })} />
      </div>
    </Section>
    <Section title="Social profiles">
      <p className="text-sm text-muted-foreground">Use the HTTPS address of each profile. Enable it and publish to make it visible.</p>
      {value.links.map((link, index) => {
        const update = (patch: Partial<SocialMediaLink>) => change({ links: updateAt(value.links, index, { ...link, ...patch }) });
        return <details key={link.platform} className="space-y-3 rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">{SOCIAL_PLATFORMS[link.platform]}</summary>
          {link.enabled && !cmsHttps.safeParse(link.url).success && <p className="text-sm text-destructive" role="status">
            Enter a valid HTTPS URL before publishing this enabled profile.
          </p>}
          <div className={grid}>
            <TextField title="Platform name" value={link.name} onChange={(name) => update({ name })} length={40} />
            <TextField title="Social media URL" type="url" value={link.url} onChange={(url) => update({ url: url || null })} length={500} />
            <TextField title="Tooltip text" value={link.tooltip} onChange={(tooltip) => update({ tooltip })} length={80} />
            <label className="space-y-1 text-sm font-medium">Display order<Input type="number" min={0} max={999} value={link.order} onChange={(event) => update({ order: Number(event.target.value) })} /></label>
            <Check title="Enable platform" value={link.enabled} onChange={(enabled) => update({ enabled })} />
            <Check title="Open in new tab" value={link.openInNewTab} onChange={(openInNewTab) => update({ openInNewTab })} />
            <Check title="Show on desktop" value={link.desktop} onChange={(desktop) => update({ desktop })} />
            <Check title="Show on mobile" value={link.mobile} onChange={(mobile) => update({ mobile })} />
            <Check title="Show in footer" value={link.footer} onChange={(footer) => update({ footer })} />
            <Check title="Show in floating sidebar" value={link.floating} onChange={(floating) => update({ floating })} />
          </div>
        </details>;
      })}
    </Section>
  </div>;
}
