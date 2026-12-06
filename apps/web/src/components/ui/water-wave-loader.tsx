import { cn } from '@/lib/utils';

export function WaterWaveLoader({
  size = 24, label = 'Loading', decorative = false, className,
}: {
  size?: 16 | 24 | 40 | 56;
  label?: string;
  decorative?: boolean;
  className?: string;
}) {
  return <span className={cn('water-wave-loader', className)} data-size={size}
    role={decorative ? undefined : 'status'} aria-hidden={decorative || undefined}
    aria-label={decorative ? undefined : label} />;
}
