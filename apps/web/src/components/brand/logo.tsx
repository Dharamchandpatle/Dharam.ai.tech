import { Link } from 'react-router';
import { useBranding } from '@/hooks/use-site-settings';
import { mediaUrl } from '@/lib/media';
import { cn } from '@/lib/utils';

export function Logo({ className, image, responsive = false }: { className?: string; image?: string | null; responsive?: boolean }) {
  const brand = useBranding();
  const primary = image ?? brand.logo;
  const dark = image ? null : brand.darkLogo;
  const mobile = responsive ? brand.mobileLogo : null;
  const slot = 'size-8 shrink-0 object-contain';
  return <Link to="/" className={cn('flex w-fit max-w-full items-center gap-2 font-bold tracking-tight focus-visible:ring-2 focus-visible:ring-ring', className)}
    aria-label={brand.name + ' home'}>
    {mobile && <img src={mediaUrl(mobile)} alt="" width={32} height={32} className={cn(slot, 'min-[768px]:hidden')} />}
    {primary && <img src={mediaUrl(primary)} alt="" width={32} height={32} className={cn(slot, dark && 'dark:hidden',
      mobile && 'hidden min-[768px]:block')} />}
    {dark && <img src={mediaUrl(dark)} alt="" width={32} height={32} className={cn(slot, 'hidden',
      mobile ? 'min-[768px]:dark:block' : 'dark:block')} />}
    <span className="min-w-0 break-words text-[1.125rem] leading-tight">{brand.name}</span>
  </Link>;
}
