import { cmsHttps, socialMediaCmsSchema, type SocialMediaCms, type SocialMediaLink } from '@jobsetu/shared';
import { ChevronDownIcon, Share2Icon } from 'lucide-react';
import { siDiscord, siInstagram, siLinkedin, siTelegram, siWhatsapp, siX } from 'simple-icons';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { cn } from '@/lib/utils';

const brands = {
  x: [siX, '#000000'],
  whatsapp: [siWhatsapp, '#25D366'],
  instagram: [siInstagram, '#E1306C'],
  discord: [siDiscord, '#5865F2'],
  telegram: [siTelegram, '#229ED9'],
  linkedin: [siLinkedin, '#0A66C2'],
} as const;

export function useSocialMedia() {
  const data = useSiteSettings().data;
  return socialMediaCmsSchema.safeParse(data?.['cms.social-media']).data;
}

export function visibleSocialLinks(config: SocialMediaCms | undefined, placement: 'floating' | 'footer', device?: 'desktop' | 'mobile') {
  if (!config || (placement === 'floating' && (!config.floatingEnabled || (device && !config[device])))) return [];
  return config.links.filter((link) => link.enabled && cmsHttps.safeParse(link.url).success && link[placement]
    && (device ? link[device] : link.desktop || link.mobile)).sort((a, b) => a.order - b.order);
}

export function SocialProfileLink({ link, iconOnly = false }: { link: SocialMediaLink; iconOnly?: boolean }) {
  const tooltipId = useId();
  const [icon, color] = brands[link.platform];
  if (!link.enabled || !link.url) return null;
  return (
    <a href={link.url} target={link.openInNewTab ? '_blank' : undefined} rel="noopener noreferrer"
      aria-label={link.name} aria-describedby={iconOnly ? tooltipId : undefined}
      className={cn('social-profile', iconOnly && 'social-profile-icon')}
      style={{ '--social-color': color } as CSSProperties}>
      <svg viewBox="0 0 24 24" fill="currentColor" className="size-[17px] shrink-0" aria-hidden="true">
        <path d={icon.path} />
      </svg>
      {iconOnly
        ? <span id={tooltipId} role="tooltip" className="social-tooltip">{link.tooltip || link.name}</span>
        : <span className="min-w-0 break-words text-foreground">{link.name}</span>}
    </a>
  );
}

export function SocialFooterLinks() {
  const links = visibleSocialLinks(useSocialMedia(), 'footer');
  if (!links.length) return null;
  return <ul className="flex flex-wrap gap-2 empty:hidden" aria-label="Social media">
    {links.map((link) => <li key={link.platform} className={cn(
      !link.mobile && 'hidden min-[1024px]:block',
      !link.desktop && 'min-[1024px]:hidden',
    )}><SocialProfileLink link={link} /></li>)}
  </ul>;
}

function SocialPanel({ config, device }: { config: SocialMediaCms; device: 'desktop' | 'mobile' }) {
  const desktop = device === 'desktop';
  const [open, setOpen] = useState(desktop && config.defaultExpanded);
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const links = visibleSocialLinks(config, 'floating', device);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (!desktop && !panel.current?.getClientRects().length)) return;
      const hasFocus = panel.current?.contains(document.activeElement);
      if (desktop && !hasFocus) return;
      if (hasFocus) trigger.current?.focus();
      setOpen(false);
    };
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', close);
    if (!desktop) document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', close);
      if (!desktop) document.removeEventListener('pointerdown', outside);
    };
  }, [desktop, open]);

  if (!links.length) return null;
  return <aside ref={panel} aria-label="Follow us" data-position={config.position}
    className={cn('social-panel', desktop ? 'social-panel-desktop' : 'social-panel-mobile')}>
    <button ref={trigger} type="button" className="social-panel-toggle" aria-controls={id} aria-expanded={open}
      aria-label={open ? 'Collapse social links' : 'Show social links'} onClick={() => setOpen(!open)}>
      {open ? <ChevronDownIcon className="size-4" aria-hidden /> : <Share2Icon className="size-4" aria-hidden />}
    </button>
    <ul id={id} hidden={!open} className={cn('social-panel-links', !desktop && 'shadow-pop')}
      onClick={desktop ? undefined : () => setOpen(false)}>
      {links.map((link) => <li key={link.platform}><SocialProfileLink link={link} iconOnly={desktop} /></li>)}
    </ul>
  </aside>;
}

export function FloatingSocialMedia({ config }: { config?: SocialMediaCms }) {
  if (!config?.floatingEnabled) return null;
  return <>
    <SocialPanel key={String(config.defaultExpanded)} config={config} device="desktop" />
    <SocialPanel config={config} device="mobile" />
  </>;
}
