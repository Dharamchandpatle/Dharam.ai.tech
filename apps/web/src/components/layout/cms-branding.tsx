import { brandingCmsSchema } from '@jobsetu/shared';
import { useEffect, useRef } from 'react';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { mediaUrl } from '@/lib/media';
import { hasSearchHead, syncSearchHead } from '@/lib/search-head';

function readableOn(hex: string) {
  const srgb = [0, 1, 2].map((channel) => Number.parseInt(hex.slice(1 + channel * 2, 3 + channel * 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = srgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

export function CmsBranding() {
  const { data } = useSiteSettings();
  const brand = brandingCmsSchema.safeParse(data?.['cms.branding']).data;
  const favicon = brand?.favicon;
  const publishedAt = data?.['cms.branding.publishedAt'];
  const lastVersion = useRef<unknown>(undefined);
  useEffect(() => {
    if (!data) return;
    const version = publishedAt ?? null;
    if (lastVersion.current !== undefined && lastVersion.current !== version && hasSearchHead()) void syncSearchHead(true);
    lastVersion.current = version;
  }, [data, publishedAt]);
  useEffect(() => {
    if (!data) return;
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) return;
    icon.href = favicon ? mediaUrl(favicon) : '/favicon.svg';
  }, [data, favicon]);
  const primary = brand?.primary;
  const secondary = brand?.secondary;
  useEffect(() => {
    const colors = {
      ...(primary && {
        '--primary': primary, '--ring': primary, '--primary-foreground': readableOn(primary),
        '--primary-hover': primary, '--primary-soft': `color-mix(in srgb, ${primary} 12%, var(--background))`,
      }),
      ...(secondary && { '--secondary': secondary, '--secondary-foreground': readableOn(secondary) }),
    };
    const style = document.documentElement.style;
    Object.entries(colors).forEach(([name, value]) => style.setProperty(name, value));
    return () => { Object.keys(colors).forEach((name) => style.removeProperty(name)); };
  }, [primary, secondary]);
  return null;
}
