import { useState } from 'react';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import { mediaUrl } from '@/lib/media';

/**
 * Brand-consistent monogram used whenever a company has no logo, or its image fails to load.
 * Four restrained tones, chosen by a stable hash of the name, so the same company always gets the same tile.
 */
const TONES = [
  'bg-primary-soft text-primary',
  'bg-accent-soft text-accent-foreground',
  'bg-success-soft text-success',
  'bg-secondary text-secondary-foreground',
] as const;

function toneFor(name: string) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length];
}

const SIZES = {
  sm: 'size-9 rounded-md text-xs',
  md: 'size-11 rounded-lg text-sm',
  lg: 'size-16 rounded-xl text-xl',
} as const;

export function CompanyLogo({
  name,
  logoUrl,
  size = 'md',
  className,
}: {
  name: string;
  logoUrl: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const dims = SIZES[size];

  if (logoUrl && !failed) {
    return (
      <img
        src={mediaUrl(logoUrl)}
        alt={`${name} logo`}
        width={64}
        height={64}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn(dims, 'shrink-0 border bg-white object-contain p-1.5', className)}
      />
    );
  }

  return (
    <div
      aria-hidden
      className={cn(dims, toneFor(name), 'flex shrink-0 items-center justify-center border border-transparent font-semibold', className)}
    >
      {initials(name)}
    </div>
  );
}
