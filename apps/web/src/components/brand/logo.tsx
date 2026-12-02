import { BRAND, brandingCmsSchema } from '@jobsetu/shared';
import { Link } from 'react-router';
import logoMark from '@/assets/logo-mark.svg';
import { cn } from '@/lib/utils';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { mediaUrl } from '@/lib/media';

export function Logo({ className, image }: { className?: string; image?: string | null }) {
  const branding = brandingCmsSchema.safeParse(useSiteSettings().data?.['cms.branding']).data;
  const name = branding?.name || BRAND.name;
  const custom = image ?? branding?.logo;
  const dark = !image && branding?.darkLogo;
  return (
    <Link to="/" className={cn('flex min-w-0 items-center gap-2 font-bold tracking-tight', className)} aria-label={`${name} home`}>
      <img src={custom ? mediaUrl(custom) : logoMark} alt="" className={cn('size-8 shrink-0 object-contain', dark && 'dark:hidden')} width={32} height={32} />
      {dark && <img src={mediaUrl(dark)} alt="" className="hidden size-8 shrink-0 object-contain dark:block" width={32} height={32} />}
      <span className="max-w-32 truncate text-lg">{name === BRAND.name ? <>Job<span className="text-primary">Setu</span></> : name}</span>
    </Link>
  );
}
