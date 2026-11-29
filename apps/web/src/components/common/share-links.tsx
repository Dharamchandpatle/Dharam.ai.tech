import { CheckIcon, Link2Icon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Share links built from the canonical address. Each opens the network's own share page in a new tab. Nothing is
 * sent to a third party until the reader clicks.
 */
export function ShareLinks({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const targets = [
    { label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { label: 'X', href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { label: 'WhatsApp', href: `https://wa.me/?text=${t}%20${u}` },
    { label: 'Telegram', href: `https://t.me/share/url?url=${u}&text=${t}` },
  ];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be refused; the address is still visible in the address bar.
    }
  };

  return (
    <nav aria-label="Share" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Share:</span>
      {targets.map((s) => (
        <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="rounded-md border px-2.5 py-1 hover:bg-muted">
          {s.label}
        </a>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={copy} aria-live="polite">
        {copied ? <CheckIcon className="size-4" aria-hidden /> : <Link2Icon className="size-4" aria-hidden />}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
    </nav>
  );
}
