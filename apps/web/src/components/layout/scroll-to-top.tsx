import { ArrowUpIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { prefersReducedMotion, useScrolledPast } from '@/hooks/use-browser';

/** Floating control that appears after scrolling. After it scrolls, focus moves to the page heading for keyboard users. */
export function ScrollToTop() {
  const visible = useScrolledPast(600);
  if (!visible) return null;
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label="Scroll to top of page"
      title="Back to top"
      className="fixed bottom-5 right-5 z-30 size-11 rounded-full bg-card shadow-card"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        document.getElementById('page-title')?.focus({ preventScroll: true });
      }}
    >
      <ArrowUpIcon />
    </Button>
  );
}
