import { ChevronDownIcon, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { cn } from '@/lib/utils';

/**
 * Disclosure-style menu for the navigation bar. Click or Enter/Space opens it; ArrowDown enters the list;
 * ArrowUp/ArrowDown move between links; Home/End jump to the ends; Escape or a click outside closes it
 * and returns focus to the trigger.
 */
export function NavDropdown({
  label,
  active,
  children,
  align = 'left',
  className,
  compact = false,
  icon: Icon,
  panelClassName,
}: {
  label: string;
  active: boolean;
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
  compact?: boolean;
  icon?: LucideIcon;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { pathname, search } = useLocation();

  // Close on route change, so a menu never stays open after a link is followed.
  useEffect(() => setOpen(false), [pathname, search]);

  useLayoutEffect(() => {
    const menu = panel.current;
    if (!open || !menu) return;
    let offset = 0;
    const fit = () => {
      const bounds = menu.getBoundingClientRect();
      const left = bounds.left - offset;
      const right = bounds.right - offset;
      const edge = 12;
      offset = Math.max(edge - left, Math.min(0, document.documentElement.clientWidth - edge - right));
      menu.style.translate = offset + 'px';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(menu);
    if (root.current) observer.observe(root.current);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const items = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), summary') ?? [])
    .filter((element) => element.getClientRects().length > 0);

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => items()[0]?.focus());
    }
  };

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[(index + 1) % list.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      list[(index - 1 + list.length) % list.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      list[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      list[list.length - 1]?.focus();
    }
  };

  return (
    <div ref={root} className={cn('relative', className)} onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button
        ref={trigger}
        type="button"
        aria-label={Icon ? label : undefined}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKey}
        className={cn(
          'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-2 text-sm font-medium outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40',
          active || open ? 'bg-primary-soft text-foreground' : 'text-muted-foreground',
          Icon && 'h-10 min-w-10 justify-center',
        )}
      >
        {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
        {compact || Icon ? <span className={cn("max-w-28 truncate", Icon && "hidden min-[1440px]:inline")}>{label}</span> : label}
        <ChevronDownIcon className={cn('size-4 shrink-0 transition-transform duration-200', open && 'rotate-180', Icon && 'hidden min-[1440px]:inline')} aria-hidden />
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          onKeyDown={onPanelKey}
          onClick={(e) => {
            // Let the navigation happen; the route-change effect above closes the menu.
            if ((e.target as HTMLElement).closest('a')) setOpen(false);
          }}
          className={cn(
            'absolute top-full z-50 mt-2 max-h-[min(70dvh,36rem)] animate-fade-up overflow-y-auto rounded-xl border border-border bg-popover p-4 shadow-pop',
            compact ? 'w-64 max-w-[calc(100vw-2rem)]' : 'w-[min(42rem,calc(100vw-2rem))]',
            align === 'right' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** Heading and link list used inside dropdown panels. */
export function MenuColumn({ title, children, listClassName }: { title: string; children: ReactNode; listClassName?: string }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
      <ul className={cn("space-y-0.5", listClassName)}>{children}</ul>
    </div>
  );
}

export const menuLinkClass =
  'flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm text-foreground outline-none hover:bg-secondary focus-visible:bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/40';
