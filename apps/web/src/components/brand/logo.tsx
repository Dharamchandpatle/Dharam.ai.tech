import { BRAND } from '@jobsetu/shared';
import { Link } from 'react-router';
import logoMark from '@/assets/logo-mark.svg';
import { cn } from '@/lib/utils';

export function Logo({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn('flex items-center gap-2 font-bold tracking-tight', className)} aria-label={`${BRAND.name} home`}>
      <img src={logoMark} alt="" className="size-8" width={32} height={32} />
      <span className="text-lg">
        Job<span className="text-primary">Setu</span>
      </span>
    </Link>
  );
}
