import { useQuery } from '@tanstack/react-query';
import type { CompanyDTO } from '@jobsetu/shared';
import { useState } from 'react';
import { useDebounced } from '@/hooks/use-browser';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { adminCatalogService, type CatalogEntity } from '@/services/admin-catalog.service';
import { workspaceService as api } from '@/services/admin-workspace.service';
import { MutationFeedback } from './admin-data';
import { recordKinds, type ImportRecord } from './import-record-sheet';
import { SearchablePicker } from './searchable-picker';

export type JobCatalog = CatalogEntity | 'companies';
export interface JobCatalogChoice {
  id: string;
  name: string;
  state?: string | null;
  country?: string | null;
}
export const catalogFields = { companies: 'companyId', categories: 'categoryId', locations: 'locationIds', skills: 'skillIds' } as const;
export const catalogGrants = { companies: 'company:read', categories: 'category:read', locations: 'location:read', skills: 'skill:read' };

export function JobCatalogPicker({ entity, label, name, initial, multiple, lookup = true, suggestions = [], required, onSelect, onCreate, hint }: {
  entity: JobCatalog; label: string; name?: string; initial?: string | string[]; multiple?: boolean; lookup?: boolean;
  suggestions?: JobCatalogChoice[]; required?: boolean; onSelect?: (values: string[], records: JobCatalogChoice[]) => void;
  onCreate?: (record: ImportRecord) => void; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => [...new Set(Array.isArray(initial) ? initial : initial ? [initial] : [])]);
  const [retained, setRetained] = useState<JobCatalogChoice[]>([]);
  const q = useDebounced(search.trim(), 250);
  const pendingSearch = q !== search.trim();
  const query = useQuery({
    queryKey: ['admin', 'job-picker', entity, q, page],
    enabled: lookup && open && !pendingSearch,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[3] === q ? previous : undefined,
    queryFn: async () => {
      if (entity === 'companies') return api.list<CompanyDTO>('/companies', { q, page, limit: 25 });
      const result = await adminCatalogService.list(entity, { q, page, limit: 25, active: true });
      return { ...result, items: result.items.filter((row) => row.isActive !== false).map((row) => ({
        id: row.id, name: row.name, state: typeof row.state === 'string' ? row.state : null,
        country: typeof row.country === 'string' ? row.country : null,
      })) };
    },
  });
  const companyId = selected[0];
  const selectedCompany = useQuery({
    queryKey: ['admin', 'company-detail', companyId],
    queryFn: () => api.read<CompanyDTO>('/companies/' + companyId),
    enabled: Boolean(lookup && entity === 'companies' && companyId && /^[a-f\d]{24}$/i.test(companyId)
      && ![...(query.data?.items ?? []), ...retained, ...suggestions].some((option) => option.id === companyId)),
  });
  const matches = suggestions.filter((row) => [row.name, row.state, row.country]
    .some((part) => part?.toLowerCase().includes(search.trim().toLowerCase())));
  const rows = new Map([...matches, ...(pendingSearch || query.isPlaceholderData ? [] : query.data?.items ?? [])].map((row) => [row.id, row]));
  const known = new Map([...suggestions, ...retained, ...rows.values(), ...(entity === 'companies' && selectedCompany.data ? [selectedCompany.data] : [])]
    .map((row) => [row.id, row]));
  const describe = (row: JobCatalogChoice) => ({ id: row.id, name: [row.name, row.state, row.country].filter(Boolean).join(' · ') });
  const choose = (id: string) => {
    const next = selected.includes(id) ? selected.filter((value) => value !== id) : multiple ? [...selected, id] : [id];
    setSelected(next);
    const records = next.flatMap((value) => known.get(value) ?? []);
    setRetained(records);
    onSelect?.(next, records);
  };
  const pagination = query.data?.pagination;
  const limit = entity === 'skills' ? 30 : entity === 'locations' ? 20 : undefined;
  const canAdd = onCreate && (limit === undefined || selected.length < limit);
  if (!lookup && entity === 'companies' && !suggestions.length) return <div>
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label} ID
      <Input name={name} aria-label={label} required={required} pattern="[a-fA-F0-9]{24}" placeholder="Company ID"
        value={companyId ?? ''} onChange={(event) => {
          const id = event.target.value;
          setSelected(id ? [id] : []);
          onSelect?.(id ? [id] : [], []);
        }} />
    </label>
    {onCreate && <Button type="button" size="sm" variant="outline" onClick={() => onCreate({ entity, name: '' })}>Add company</Button>}
  </div>;
  return <SearchablePicker label={label} name={name} multiple={multiple} required={required} hint={hint}
    options={[...rows.values()].map(describe)} selected={selected.map((id) => describe(known.get(id) ?? { id, name: 'Selected record · ' + id }))}
    onSelect={choose} search={search} onSearch={(value) => { setSearch(value); setPage(1); }}
    open={open} setOpen={setOpen} limit={limit}
    loading={lookup && (pendingSearch || query.isFetching)}
    feedback={query.isError && <MutationFeedback error={query.error} />}
    footer={<div className="flex flex-wrap gap-1">
      {pagination && pagination.totalPages > 1 && <>
        <Button type="button" size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button type="button" size="sm" variant="ghost" disabled={page >= pagination.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
      </>}
      {canAdd && <Button type="button" size="sm" variant="outline" onClick={() => {
        setOpen(false);
        onCreate({ entity, name: search.trim() });
      }}>Add {recordKinds[entity].label}</Button>}
    </div>} />;
}

export function selectedCatalogLabels(form: HTMLFormElement | null, name: string) {
  return Array.from(form?.querySelectorAll<HTMLInputElement>('input[name="' + name + '"][data-option-label]') ?? [])
    .map((input) => input.dataset.optionLabel ?? '');
}
