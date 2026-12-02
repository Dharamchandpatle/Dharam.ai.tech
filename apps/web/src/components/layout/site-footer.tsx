import { BRAND, brandingCmsSchema, footerCmsSchema } from '@jobsetu/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Logo } from '@/components/brand/logo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useSiteSettings, useWebsitePreferences } from '@/hooks/use-site-settings';
import { SEED_DATA_NOTICE, SITE_CONTACT, SOCIAL_LINKS } from '@/lib/site';
import { FOOTER_COMPANY_LINKS, FOOTER_JOB_LINKS, FOOTER_LEGAL_LINKS, FOOTER_SUPPORT_LINKS } from './nav-links';
import { apiRequest } from '@/services/api-client';
import { CmsLink } from '@/components/common/cms-content';

type LinkItem = { label: string; to: string };

function FooterColumn({ title, links }: { title: string; links: readonly LinkItem[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2>
      <ul className="space-y-2.5">
        {links.map((l) => (
          <li key={`${l.to}:${l.label}`}>
            <CmsLink
              href={l.to}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline hover:underline-offset-4"
            >
              {l.label}
            </CmsLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Newsletter({ id = 'newsletter' }: { id?: string } = {}) {
  const visible = useWebsitePreferences()?.features.newsletter !== false;
  const { account, isLoading } = useAuth();
  const qc = useQueryClient();
  const path = '/api/v1/me/newsletter';
  const key = ['me', 'newsletter', account?.id];
  type Preference = { subscribed: boolean; verified: boolean };
  const preference = useQuery({ queryKey: key, queryFn: () => apiRequest<Preference>(path).then((response) => response.data), enabled: visible && account?.kind === 'User' });
  const change = useMutation({ mutationFn: (subscribed: boolean) => apiRequest<Preference>(path, { method: 'PATCH', body: { subscribed } }),
    onSuccess: (response) => { qc.setQueryData(key, response.data); } });
  if (!visible) return null;
  return (
    <div id={id} className="space-y-2 rounded-xl border bg-card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><MailIcon className="size-4 text-primary" aria-hidden /> Weekly jobs digest</h2>
      <p className="text-sm text-muted-foreground">Get recent openings by email once a week. Unsubscribe at any time.</p>
      {!isLoading && !account && <Button size="sm" variant="outline" asChild><Link to={`/login?next=/%23${id}`}>Sign in to subscribe</Link></Button>}
      {account?.kind === 'User' && preference.data && (preference.data.verified || preference.data.subscribed ? <Button type="button" size="sm" variant="outline" disabled={change.isPending}
        onClick={() => change.mutate(!preference.data?.subscribed)}>{preference.data.subscribed ? 'Unsubscribe' : 'Subscribe'}</Button>
        : <p className="text-sm text-muted-foreground">Verify your account email to subscribe.</p>)}
      {change.isSuccess && <p className="text-sm" role="status">{change.data.data.subscribed ? 'Subscribed to the weekly jobs digest.' : 'Unsubscribed.'}</p>}
      {change.isError && <p className="text-sm text-destructive" role="alert">{change.error.message}</p>}
      {preference.isError && account?.kind === 'User' && <Button size="sm" variant="ghost" onClick={() => { void preference.refetch(); }}>Retry loading subscription</Button>}
    </div>
  );
}

function SocialLinks() {
  const settings = useSiteSettings().data;
  const communityLinks = [{ label: 'WhatsApp', key: 'community.whatsapp_url' }, { label: 'Telegram', key: 'community.telegram_url' }].flatMap(({ label, key }) => {
    const value = settings?.[key];
    return typeof value === 'string' && /^https:\/\//i.test(value) ? [{ label, href: value }] : [];
  });
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Social media">
      {[...SOCIAL_LINKS, ...communityLinks].map((s) => (
        <li key={s.label}>
          {s.href ? (
            <a href={s.href} target="_blank" rel="noopener noreferrer" className="rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-secondary">
              {s.label}
            </a>
          ) : (
            <span
              aria-disabled="true"
              title={`${s.label} channel: coming soon`}
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-dashed px-3 py-1.5 text-xs font-medium text-muted-foreground"
            >
              {s.label}
              <span className="text-[10px] uppercase tracking-wide">soon</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SiteFooter() {
  const settings = useSiteSettings().data;
  const footer = settings?.['site.footer_copy'];
  const config = footerCmsSchema.safeParse(settings?.['cms.footer']).data;
  const branding = brandingCmsSchema.safeParse(settings?.['cms.branding']).data;
  const brand = branding?.name || BRAND.name;
  const description = config?.description || branding?.description || (typeof footer === 'string' && footer.trim() ? footer : BRAND.description);
  const support = config?.supportEmail || branding?.supportEmail || SITE_CONTACT.supportEmail;
  const community = [config?.whatsapp && { label: 'WhatsApp', url: config.whatsapp }, config?.telegram && { label: 'Telegram', url: config.telegram }]
    .filter((item) => Boolean(item));
  return (
    <footer className="mt-20 border-t border-border bg-surface">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.3fr_2fr]">
        <div className="space-y-5">
          <Logo image={config?.logo} />
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{description}</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {brand} never charges candidates. If a listing asks you for money, report it from the listing page.
          </p>
          {config?.newsletter !== false && <Newsletter />}
          {config ? <ul className="flex flex-wrap gap-2" aria-label="Social media">
            {[...config.socials, ...community].map((item) => item && <li key={`${item.label}:${item.url}`}><CmsLink href={item.url}
              className="inline-block rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-secondary">{item.label}</CmsLink></li>)}
          </ul> : <SocialLinks />}
        </div>

        <div className="grid gap-8 sm:grid-cols-3">
          {config ? config.groups.map((group, index) => <FooterColumn key={index} title={group.title}
            links={group.links.map((item) => ({ label: item.label, to: item.url }))} />) : <>
          <FooterColumn title="Jobs" links={FOOTER_JOB_LINKS} />
          <FooterColumn title="Companies & updates" links={FOOTER_COMPANY_LINKS} />
          </>}
          <div className="space-y-8">
            {!config && <><FooterColumn title="Help & support" links={FOOTER_SUPPORT_LINKS} />
            <FooterColumn title="Legal" links={FOOTER_LEGAL_LINKS} /></>}
            <div>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Contact</h2>
              <p className="text-sm text-muted-foreground">{branding?.contact || SITE_CONTACT.supportNote}</p>
              {support ? (
                <a href={`mailto:${support}`} className="mt-2 inline-block text-sm font-medium text-primary hover:underline">
                  {support}
                </a>
              ) : (
                <p className="mt-2 text-sm font-medium text-muted-foreground">Support email: coming soon</p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[1280px] flex-col items-center gap-2 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-6">
          <p>
            {config?.copyright || `© ${new Date().getFullYear()} ${brand}. Made in India.`}
          </p>
          {import.meta.env.DEV && (
            <Badge variant="accent" className="h-auto whitespace-normal py-1 text-center font-normal">
              {SEED_DATA_NOTICE}
            </Badge>
          )}
        </div>
      </div>
    </footer>
  );
}
