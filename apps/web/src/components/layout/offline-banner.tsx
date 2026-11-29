import { WifiOffIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOnline } from '@/hooks/use-browser';

/** Shown while the browser is offline. Live listings can't load, so say so instead of showing stale errors. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="border-b border-accent/50 bg-accent-soft">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3 px-4 py-2.5 text-sm sm:px-6">
        <WifiOffIcon className="size-4 shrink-0 text-accent-foreground" aria-hidden />
        <p className="flex-1 text-accent-foreground">You are offline. Live job listings will load again once you reconnect.</p>
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </div>
  );
}
