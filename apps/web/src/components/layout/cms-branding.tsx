import { brandingCmsSchema } from '@jobsetu/shared';
import { useEffect, type CSSProperties } from 'react';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { mediaUrl } from '@/lib/media';

function readableOn(hex: string) {
  const srgb = [0, 1, 2].map((channel) => Number.parseInt(hex.slice(1 + channel * 2, 3 + channel * 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = srgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

export function useCmsBranding(): CSSProperties {
  const brand = brandingCmsSchema.safeParse(useSiteSettings().data?.['cms.branding']).data;
  const favicon = brand?.favicon;
  useEffect(() => {
    if (!favicon) return;
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = mediaUrl(favicon);
    document.head.appendChild(icon);
    return () => icon.remove();
  }, [favicon]);
  return {
    ...(brand?.primary && {
      '--primary': brand.primary, '--ring': brand.primary, '--primary-foreground': readableOn(brand.primary),
      '--primary-hover': brand.primary, '--primary-soft': `color-mix(in srgb, ${brand.primary} 12%, var(--background))`,
    }),
    ...(brand?.secondary && { '--secondary': brand.secondary, '--secondary-foreground': readableOn(brand.secondary) }),
  } as CSSProperties;
}
