import { useState } from 'react';
import { mediaUrl } from '@/lib/media';

export function CompanyCover({ url }: { url?: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = url ? mediaUrl(url) : null;
  return <div className="relative aspect-[3/1] w-full overflow-hidden rounded-xl border border-border bg-gradient-to-r from-primary/10 to-muted sm:aspect-[4/1]">
    {src && src !== failedUrl && <img className="absolute inset-0 size-full object-cover" src={src} alt=""
      decoding="async" referrerPolicy="no-referrer" onError={() => setFailedUrl(src)} />}
  </div>;
}
