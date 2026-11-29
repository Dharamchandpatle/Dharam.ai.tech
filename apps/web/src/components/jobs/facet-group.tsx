import type { FacetOption } from '@jobsetu/shared';
import { useId, useMemo, useState } from 'react';
import { Checkbox, Input } from '@/components/ui/form-controls';
import { formatCount } from '@/lib/format';
import { cn } from '@/lib/utils';

interface FacetGroupProps {
  title: string;
  options: FacetOption[];
  /** Selected values. Always shown, even when the list is collapsed or the option's count is zero. */
  selected: string[];
  onToggle: (value: string) => void;
  /** Shows a search box for long lists such as skills, companies and cities. */
  searchable?: boolean;
  /** Options visible before "Show all". */
  limit?: number;
  /** Label for a selected value that is not in `options` (for example, a value that currently matches nothing). */
  labelFor?: (value: string) => string;
  /** Shown when there are no options at all. */
  emptyText?: string;
}

/**
 * One filter group: checkboxes with live counts. Options that would match nothing under the current filters are
 * disabled rather than hidden, so people can see what exists and why it is unavailable.
 */
export function FacetGroup({ title, options, selected, onToggle, searchable = false, limit = 6, labelFor, emptyText }: FacetGroupProps) {
  const groupId = useId();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);

  // Keep selected values visible even when they have dropped out of the facet list.
  const rows = useMemo(() => {
    const present = new Set(options.map((o) => o.value));
    const missing: FacetOption[] = selected
      .filter((v) => !present.has(v))
      .map((v) => ({ value: v, label: labelFor?.(v) ?? v, count: 0 }));
    return [...options, ...missing];
  }, [options, selected, labelFor]);

  const needle = query.trim().toLowerCase();
  const filtered = needle ? rows.filter((o) => o.label.toLowerCase().includes(needle)) : rows;
  const collapsed = !expanded && !needle && filtered.length > limit;
  const visible = collapsed
    ? filtered.filter((o, i) => i < limit || selected.includes(o.value))
    : filtered;

  if (rows.length === 0) {
    return (
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">{title}</legend>
        <p className="text-sm text-muted-foreground">{emptyText ?? 'No options match the current filters.'}</p>
      </fieldset>
    );
  }

  return (
    <fieldset className="space-y-2.5">
      <legend className="mb-2 flex w-full items-center justify-between text-sm font-semibold">
        <span>{title}</span>
        {selected.length > 0 && <span className="text-xs font-medium text-primary">{selected.length} selected</span>}
      </legend>

      {searchable && (
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${title.toLowerCase()}`}
          aria-label={`Search ${title.toLowerCase()}`}
          className="h-9 text-sm"
        />
      )}

      {visible.length === 0 && <p className="text-sm text-muted-foreground">No matches for “{query}”.</p>}

      <ul className="space-y-1.5">
        {visible.map((o) => {
          const id = `${groupId}-${o.value}`;
          const checked = selected.includes(o.value);
          const unavailable = o.count === 0 && !checked;
          return (
            <li key={o.value}>
              <label
                htmlFor={id}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1 text-sm transition-colors hover:bg-secondary/60',
                  unavailable && 'cursor-not-allowed text-muted-foreground opacity-60 hover:bg-transparent',
                )}
              >
                <Checkbox id={id} checked={checked} disabled={unavailable} onChange={() => onToggle(o.value)} />
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-label={`${formatCount(o.count)} jobs`}>
                  {formatCount(o.count)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      {!needle && filtered.length > limit && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="text-sm font-medium text-primary hover:underline underline-offset-4"
        >
          {expanded ? 'Show fewer' : `Show all ${filtered.length}`}
        </button>
      )}
    </fieldset>
  );
}
