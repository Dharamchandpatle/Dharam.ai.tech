import { useState } from 'react';
import { Link } from 'react-router';
import { useBranding } from '@/hooks/use-site-settings';
import { mediaUrl } from '@/lib/media';
import { cn } from '@/lib/utils';

export function Logo({ className, image, responsive = false }: { className?: string; image?: string | null; responsive?: boolean }) {
  const brand = useBranding();
  const [failed, setFailed] = useState<string[]>([]);
  const usable = (url?: string | null) => url && !failed.includes(url) ? url : null;
  const dark = image ? null : usable(brand.darkLogo);
  const mobile = responsive ? usable(brand.mobileLogo) : null;
  const primary = usable(image) || usable(brand.logo) || dark || mobile;
  const slot = 'size-8 shrink-0 object-contain';
  const onFailure = (url: string) => setFailed((urls) => urls.includes(url) ? urls : [...urls, url]);
  return <Link to="/" className={cn('flex w-fit max-w-full items-center gap-2 font-bold tracking-tight focus-visible:ring-2 focus-visible:ring-ring', className)}
    aria-label={brand.name + ' home'}>
    {mobile && <img src={mediaUrl(mobile)} alt="" width={32} height={32} onError={() => onFailure(mobile)}
      className={cn(slot, 'min-[768px]:hidden')} />}
    {primary && <img src={mediaUrl(primary)} alt="" width={32} height={32} onError={() => onFailure(primary)}
      className={cn(slot, dark && dark !== primary && 'dark:hidden', mobile && 'hidden min-[768px]:block')} />}
    {dark && dark !== primary && <img src={mediaUrl(dark)} alt="" width={32} height={32} onError={() => onFailure(dark)}
      className={cn(slot, 'hidden', mobile ? 'min-[768px]:dark:block' : 'dark:block')} />}
    <span className="min-w-0 break-words text-[1.125rem] leading-tight">{brand.name}</span>
  </Link>;
}
