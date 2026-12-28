import { ChevronDownIcon, XIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { cn } from '@/lib/utils';

export interface PickerOption { id: string; name: string }

export function SearchablePicker({ label, name, options, selected, onSelect, search, onSearch, multiple, required,
  loading, feedback, footer, hint, limit, open, setOpen }: {
  label: string; name?: string; options: PickerOption[]; selected: PickerOption[];
  onSelect: (id: string) => void; search: string; onSearch: (search: string) => void;
  multiple?: boolean; required?: boolean; loading?: boolean; feedback?: ReactNode; footer?: ReactNode;
  hint?: string; limit?: number; open: boolean; setOpen: (open: boolean) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(-1);
  const [invalid, setInvalid] = useState(false);
  const atLimit = limit !== undefined && selected.length >= limit;
  const selectedIds = new Set(selected.map((row) => row.id));
  const activeIndex = active >= 0 && active < options.length ? active : -1;
  const companyLabel = name === 'companyId' ? selected[0]?.name : undefined;
  useEffect(() => {
    if (name === 'companyId') root.current?.dispatchEvent(new Event('job-catalog-change', { bubbles: true }));
  }, [companyLabel, name]);
  useEffect(() => { if (open) searchInput.current?.focus(); }, [open]);
  useEffect(() => {
    if (open && activeIndex >= 0) document.getElementById(id + '-' + activeIndex)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, id, open]);

  function close() {
    setOpen(false);
    setActive(-1);
    trigger.current?.focus();
  }

  function choose(option: PickerOption) {
    if (atLimit && !selectedIds.has(option.id)) return;
    onSelect(option.id);
    setInvalid(false);
    if (!multiple) close();
  }

  return <div ref={root} className="relative min-w-0 space-y-1.5" onBlur={(event) => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
      setActive(-1);
    }
  }} onKeyDown={(event) => {
    if (open && event.key === 'Escape') { event.stopPropagation(); close(); }
  }}>
    <span id={id + '-label'} className="text-sm font-medium">{label}{required && <span aria-hidden="true"> *</span>}</span>
    {name && selected.map((option) => <input key={option.id} type="hidden" name={name} value={option.id} data-option-label={option.name} />)}
    {required && <input className="sr-only" aria-hidden="true" tabIndex={-1} required value={selected[0]?.id ?? ''}
      onChange={() => undefined} onInvalid={(event) => { event.preventDefault(); setInvalid(true); trigger.current?.focus(); }} />}
    <Button ref={trigger} type="button" variant="outline" className="w-full justify-between" aria-labelledby={id + '-label'}
      aria-expanded={open} aria-controls={open ? id + '-panel' : undefined} aria-invalid={invalid || undefined}
      aria-describedby={invalid || hint ? id + '-hint' : undefined} onClick={() => { if (open) close(); else setOpen(true); }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true); }
      }}>
      <span className="truncate">{selected.length ? 'Change selection' : 'Choose ' + label.toLowerCase()}</span><ChevronDownIcon />
    </Button>
    {selected.length > 0 && <ul aria-label={'Selected ' + label.toLowerCase()} className="flex flex-wrap gap-1.5">
      {selected.map((option) => <li key={option.id} className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
        <span className="break-all">{option.name}</span><button type="button" className="shrink-0 rounded p-0.5 hover:bg-background"
          aria-label={'Remove ' + option.name} onClick={() => { onSelect(option.id); trigger.current?.focus(); }}><XIcon className="size-3.5" /></button>
      </li>)}
    </ul>}
    {(invalid || hint) && <p id={id + '-hint'} role={invalid ? 'alert' : undefined} className={cn('text-xs', invalid ? 'text-destructive' : 'text-muted-foreground')}>
      {invalid ? 'Choose a value for ' + label.toLowerCase() + '.' : hint}
    </p>}
    {open && <div id={id + '-panel'} className="absolute inset-x-0 z-20 space-y-2 rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-lg">
      <Input ref={searchInput} type="search" role="combobox" aria-label={'Search ' + label.toLowerCase()} aria-autocomplete="list"
        aria-expanded="true" aria-required={required} aria-controls={id + '-options'} aria-activedescendant={activeIndex >= 0 ? id + '-' + activeIndex : undefined}
        value={search} maxLength={80} placeholder="Search…" onChange={(event) => { onSearch(event.target.value); setActive(-1); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (options.length) setActive(activeIndex < 0 ? (event.key === 'ArrowDown' ? 0 : options.length - 1)
              : (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            const option = options[activeIndex];
            if (option) choose(option);
          }
        }} />
      <ul id={id + '-options'} role="listbox" aria-labelledby={id + '-label'} aria-multiselectable={multiple || undefined} aria-busy={loading}
        className="max-h-52 overflow-y-auto">
        {options.map((option, index) => <li key={option.id} id={id + '-' + index} role="option" aria-selected={selectedIds.has(option.id)}
          aria-disabled={atLimit && !selectedIds.has(option.id) || undefined}
          className={cn('cursor-pointer rounded px-2 py-1.5 text-sm', activeIndex === index && 'bg-accent text-accent-foreground',
            selectedIds.has(option.id) && 'font-semibold', atLimit && !selectedIds.has(option.id) && 'opacity-50')}
          onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(option)}>{option.name}{selectedIds.has(option.id) && <span aria-hidden="true"> ✓</span>}</li>)}
      </ul>
      {loading && <p role="status" className="px-2 text-sm text-muted-foreground">Loading options…</p>}
      {!loading && !feedback && !options.length && <p role="status" className="px-2 text-sm text-muted-foreground">No matching options.</p>}
      {atLimit && <p role="status" className="px-2 text-xs text-muted-foreground">You can select up to {limit}.</p>}
      {feedback}{footer}
    </div>}
  </div>;
}
