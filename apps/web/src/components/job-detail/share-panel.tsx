import type { JobEventSource } from '@jobsetu/shared';
import { CheckIcon, CopyIcon, FlagIcon, Share2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { SaveJobButton } from '@/components/jobs/save-job-button';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/routes';

/** Canonical address of a listing, without tracking parameters, so the copied link is the one search engines index. */
function canonicalUrl(slug: string): string {
  return `${window.location.origin}${paths.job(slug)}`;
}

/**
 * Save, share, copy link and report. Share and copy are recorded as counts so the team can see which sources send
 * people onward. A failed clipboard write is reported as a failure, not as a copy.
 */
export function SharePanel({ slug, title, source, onRecord }: { slug: string; title: string; source: JobEventSource; onRecord: (type: 'share' | 'copy_link') => void }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(canonicalUrl(slug));
      setState('copied');
      onRecord('copy_link');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 2200);
  };

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url: canonicalUrl(slug) });
        onRecord('share');
      } catch {
        // The visitor cancelled the share sheet. Nothing to record.
      }
      return;
    }
    await copy();
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-source={source}>
      <SaveJobButton slug={slug} title={title} variant="full" />
      <Button variant="outline" size="lg" onClick={share}>
        <Share2Icon /> Share
      </Button>
      <Button variant="outline" size="lg" onClick={copy} aria-live="polite">
        {state === 'copied' ? <CheckIcon /> : <CopyIcon />}
        {state === 'copied' ? 'Link copied' : state === 'failed' ? 'Copy failed' : 'Copy link'}
      </Button>
      <Button asChild variant="ghost" size="lg" className="text-muted-foreground">
        <Link to={paths.reportJobFor(slug)}>
          <FlagIcon /> Report
        </Link>
      </Button>
    </div>
  );
}
