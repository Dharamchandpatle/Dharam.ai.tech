import { bannerCmsSchema, bannerIsActive, preferencesCmsSchema, type BannerPlacement, type CmsBanner } from '@jobsetu/shared';
import { XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CmsLink } from '@/components/common/cms-content';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { mediaUrl } from '@/lib/media';
import { API_BASE } from '@/services/api-client';

const kinds: Record<CmsBanner['type'], string> = {
  promotion: 'Sponsored', important: 'Important information', new_feature: 'New feature', hiring_alert: 'Hiring alert',
  maintenance: 'Maintenance notice', community: 'Community announcement',
};
const hiddenKey = (item: CmsBanner) => `jobsetu-banner:${item.id}:${item.startsAt ?? ''}`;
function isDismissed(item: CmsBanner) {
  try { return sessionStorage.getItem(hiddenKey(item)) === '1'; } catch { return false; }
}

export function recordBannerEvent(id: string, event: 'impression' | 'click' | 'landing' | 'referral') {
  const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (privacy.globalPrivacyControl || privacy.doNotTrack === '1') return;
  void fetch(`${API_BASE}/api/v1/analytics/banner`, {
    method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, referrerPolicy: 'no-referrer',
    body: JSON.stringify({ id, event, ...(['landing', 'referral'].includes(event) ? { path: location.pathname } : {}) }), keepalive: true,
  }).catch(() => undefined);
}

function Banner({ item, preview, track }: { item: CmsBanner; preview: boolean; track: boolean }) {
  const [dismissed, setDismissed] = useState(() => !preview && isDismissed(item));
  const observed = useRef<HTMLElement>(null);
  const recorded = useRef(false);
  useEffect(() => {
    const element = observed.current;
    if (preview || !track || dismissed || !element || recorded.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !recorded.current) {
        recorded.current = true;
        recordBannerEvent(item.id, 'impression');
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [dismissed, item.id, preview, track]);
  if (dismissed) return null;
  let destination = item.cta?.url;
  const promoted = item.type === 'promotion' && item.entitySlug && item.promotionKind !== 'advertisement' && item.promotionKind;
  if (promoted) destination = '/' + (promoted === 'sponsored_job' ? 'jobs/' : 'companies/') + item.entitySlug;
  if (destination && item.type === 'promotion' && item.utmCampaign) {
    const url = new URL(destination, window.location.origin);
    url.searchParams.set('utm_source', 'jobsetu');
    url.searchParams.set('utm_medium', 'sponsored');
    url.searchParams.set('utm_campaign', item.utmCampaign);
    url.searchParams.set('utm_content', item.id);
    destination = destination.startsWith('/') ? url.pathname + url.search + url.hash : url.href;
  }
  const asset = item.image ?? item.mobileImage;
  const compact = item.placement === 'announcement_bar' || item.placement === 'sidebar';
  return <aside ref={observed} aria-label={kinds[item.type]}
    className={`min-w-0 rounded-xl border bg-card p-4 ${item.device === 'mobile' && !preview ? 'lg:hidden' : item.device === 'desktop' && !preview ? 'hidden lg:block' : ''}`}>
    {asset && <picture>
      {item.mobileImage && <source media="(max-width: 639px)" srcSet={mediaUrl(item.mobileImage)} />}
      <img src={mediaUrl(asset)} alt={item.imageAlt} loading="lazy" className={`mb-3 w-full rounded-md object-contain ${compact ? 'max-h-32' : 'max-h-64'}`} />
    </picture>}
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-medium text-muted-foreground">{kinds[item.type]}{item.type === 'promotion' && item.advertiser ? ' · ' + item.advertiser : ''}</p>
        <p className="break-words font-semibold">{item.title}</p>
        {item.description && <p className="break-words text-sm text-muted-foreground">{item.description}</p>}
      </div>
      {item.dismissible && !preview && <Button size="icon" variant="ghost" className="shrink-0" aria-label={`Dismiss ${item.title}`} onClick={() => {
        try { sessionStorage.setItem(hiddenKey(item), '1'); } catch { /* Dismiss for this render. */ }
        setDismissed(true);
      }}><XIcon /></Button>}
    </div>
    {destination && <Button size="sm" variant="outline" asChild className="mt-3">
      <CmsLink href={destination} rel={item.type === 'promotion' ? 'sponsored noopener noreferrer' : undefined}
        onClick={() => { if (!preview && track) recordBannerEvent(item.id, 'click'); }}>{item.cta?.label || (promoted === 'sponsored_job' ? 'View job' : 'View company')}</CmsLink>
    </Button>}
  </aside>;
}

export function CmsBannerSlot({ placement, items }: { placement: BannerPlacement; items?: CmsBanner[] }) {
  const settings = useSiteSettings().data;
  const prefs = preferencesCmsSchema.safeParse(settings?.['cms.preferences']).data;
  const { account, isLoading } = useAuth();
  const [now, setNow] = useState(Date.now);
  const config = items ?? (prefs?.features.promotions !== false ? bannerCmsSchema.safeParse(settings?.['cms.banners']).data?.items : undefined);
  useEffect(() => {
    if (!config?.some((item) => item.placement === placement && (item.startsAt || item.endsAt))) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [config, placement]);
  const banners = (config ?? []).filter((item) => item.placement === placement && (items || (bannerIsActive(item, now) && (
    item.audience === 'everyone' || (!isLoading && (item.audience === 'guests' ? !account :
      item.audience === 'job_seekers' ? account?.kind === 'User' : account?.kind === 'Employer'))
  )))).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  if (!banners.length) return null;
  return <div className="space-y-3">{banners.map((item) => <Banner key={item.id} item={item} preview={Boolean(items)} track={prefs?.features.websiteAnalytics !== false} />)}</div>;
}
