import { XIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Checkbox, Input } from './form-controls';

export interface Option {
  value: string;
  label: string;
}

/**
 * Accessible searchable checklist (fieldset of checkboxes) with removable chips.
 * Works with long option lists like skills or locations without a popover library.
 */
export function MultiSelect({
  legend,
  options,
  value,
  onChange,
  placeholder = 'Search…',
  max,
  error,
}: {
  legend: string;
  options: Option[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  max?: number;
  error?: string;
}) {
  const id = useId();
  const [filter, setFilter] = useState('');
  const selected = new Set(value);
  const labelOf = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const visible = options.filter((o) => o.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const atMax = max !== undefined && value.length >= max;

  const toggle = (v: string) => onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <fieldset className="space-y-2" aria-describedby={error ? `${id}-err` : undefined}>
      <legend className="text-sm font-medium">{legend}</legend>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => toggle(v)}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/20"
              aria-label={`Remove ${labelOf.get(v) ?? v}`}
            >
              {labelOf.get(v) ?? v} <XIcon className="size-3" />
            </button>
          ))}
        </div>
      )}
      {options.length > 8 && (
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={placeholder} aria-label={`Filter ${legend}`} className="h-9" />
      )}
      <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
        {visible.length === 0 && <p className="px-1 py-2 text-sm text-muted-foreground">No matches</p>}
        {visible.map((o) => {
          const checked = selected.has(o.value);
          return (
            <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted">
              <Checkbox checked={checked} disabled={!checked && atMax} onChange={() => toggle(o.value)} />
              {o.label}
            </label>
          );
        })}
      </div>
      {error && <p id={`${id}-err`} role="alert" className="text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}
