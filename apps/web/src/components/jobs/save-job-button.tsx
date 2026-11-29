import { BookmarkCheckIcon, BookmarkIcon } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useSavedSlugs, useToggleSave } from '@/hooks/use-me';
import { cn } from '@/lib/utils';

/**
 * Bookmark toggle. Anonymous visitors are sent to sign in and brought back afterwards;
 * employers/staff don't see it (saved jobs are a job-seeker feature).
 */
export function SaveJobButton({ slug, title, variant = 'icon', className }: { slug: string; title: string; variant?: 'icon' | 'full'; className?: string }) {
  const { account } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: saved } = useSavedSlugs();
  const toggle = useToggleSave();

  if (account && account.kind !== 'User') return null;
  const isSaved = Boolean(saved?.has(slug));
  const label = isSaved ? `Remove ${title} from saved jobs` : `Save ${title}`;

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!account) {
      navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    toggle.mutate({ slug, saved: isSaved });
  };

  const Icon = isSaved ? BookmarkCheckIcon : BookmarkIcon;
  if (variant === 'full') {
    return (
      <Button variant="outline" size="lg" onClick={onClick} aria-pressed={isSaved} disabled={toggle.isPending} className={className}>
        <Icon className={cn(isSaved && 'fill-primary/20 text-primary')} /> {isSaved ? 'Saved' : 'Save job'}
      </Button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isSaved}
      aria-label={label}
      title={isSaved ? 'Saved' : 'Save job'}
      disabled={toggle.isPending}
      className={cn('relative z-10 rounded-md p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-primary', isSaved && 'text-primary', className)}
    >
      <Icon className={cn('size-5', isSaved && 'fill-primary/20')} />
    </button>
  );
}
