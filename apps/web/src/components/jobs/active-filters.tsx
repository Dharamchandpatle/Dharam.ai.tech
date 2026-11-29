import { XIcon } from 'lucide-react';
import type { FilterChip } from '@/lib/filter-chips';
import { Button } from '@/components/ui/button';

/** Selected filters as removable chips. Each chip removes only its own value; "Clear all" resets the URL-owned filters. */
export function ActiveFilters({
  chips,
  onRemove,
  onClear,
}: {
  chips: FilterChip[];
  onRemove: (chip: FilterChip) => void;
  onClear: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Selected filters">
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          onClick={() => onRemove(chip)}
          aria-label={`Remove filter: ${chip.label}`}
          className="group inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-primary/30 bg-primary-soft px-3 text-sm font-medium text-primary outline-none transition-colors hover:border-primary hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring/40"
        >
          <span className="truncate">{chip.label}</span>
          <XIcon className="size-3.5 shrink-0 opacity-70 group-hover:opacity-100" aria-hidden />
        </button>
      ))}
      <Button variant="ghost" size="sm" onClick={onClear} className="h-8 text-muted-foreground">
        Clear all
      </Button>
    </div>
  );
}
