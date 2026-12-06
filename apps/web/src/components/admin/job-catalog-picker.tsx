import { useQuery } from '@tanstack/react-query';
import type { CompanyDTO } from '@jobsetu/shared';
import { useState } from 'react';
import { useDebounced } from '@/hooks/use-browser';
import { Input, Select } from '@/components/ui/form-controls';
import { adminCatalogService, type CatalogEntity } from '@/services/admin-catalog.service';
import { workspaceService as api } from '@/services/admin-workspace.service';
import { MutationFeedback } from './admin-data';

export type JobCatalog = CatalogEntity | 'companies';
export interface JobCatalogChoice {
  id: string;
  name: string;
  state?: string | null;
  country?: string | null;
}

export function JobCatalogPicker({ entity, label, name, initial, multiple, lookup = true, suggestions = [], required, onSelect }: {
  entity: JobCatalog;
  label: string;
  name?: string;
  initial?: string | string[];
  multiple?: boolean;
  lookup?: boolean;
  suggestions?: JobCatalogChoice[];
  required?: boolean;
  onSelect?: (values: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => Array.isArray(initial) ? initial : initial ? [initial] : []);
  const [retained, setRetained] = useState<JobCatalogChoice[]>([]);
  const q = useDebounced(search.trim(), 250);
  const query = useQuery({
    queryKey: ['admin', 'job-picker', entity, q],
    enabled: lookup,
    queryFn: async (): Promise<JobCatalogChoice[]> => {
      if (entity === 'companies') return (await api.list<CompanyDTO>('/companies', { q, limit: 50 })).items;
      const result = await adminCatalogService.list(entity, { q, page: 1, limit: 50 });
      return result.items.filter((row) => row.isActive !== false).map((row) => ({
        id: row.id, name: row.name, state: typeof row.state === 'string' ? row.state : null,
        country: typeof row.country === 'string' ? row.country : null,
      }));
    },
  });
  const companyId = selected[0];
  const selectedCompany = useQuery({
    queryKey: ['admin', 'company-detail', companyId],
    queryFn: () => api.read<CompanyDTO>('/companies/' + companyId),
    enabled: Boolean(lookup && entity === 'companies' && companyId && /^[a-f\d]{24}$/i.test(companyId)
      && ![...(query.data ?? []), ...retained, ...suggestions].some((option) => option.id === companyId)),
  });
  const choices = new Map<string, JobCatalogChoice>([...(query.data ?? []), ...(entity === 'companies' && selectedCompany.data ? [selectedCompany.data] : []),
    ...retained.filter((row) => selected.includes(row.id)), ...suggestions].map((row) => [row.id, row]));
  for (const id of selected) if (!choices.has(id)) choices.set(id, { id, name: 'Selected record · ' + id });
  if (!lookup && entity === 'companies') {
    return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}
      <Input name={name} aria-label={label} required={required} pattern="[a-fA-F0-9]{24}" placeholder="Company ID"
        value={selected[0] ?? ''} onChange={(event) => {
          const id = event.target.value;
          setSelected(id ? [id] : []);
          onSelect?.(id ? [id] : []);
        }} />
    </label>;
  }
  return <div className="min-w-0 space-y-1.5">
    {lookup && <Input type="search" maxLength={80} aria-label={'Filter ' + label.toLowerCase()} placeholder={'Find ' + label.toLowerCase()}
      value={search} onChange={(event) => setSearch(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} />}
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}
      <Select name={name} aria-label={label} multiple={multiple} required={required}
        className={multiple ? 'h-28' : undefined} value={multiple ? selected : selected[0] ?? ''}
        onChange={(event) => {
          const ids = Array.from(event.currentTarget.selectedOptions, (option) => option.value).filter(Boolean);
          setRetained(ids.flatMap((id) => choices.get(id) ?? []));
          setSelected(ids);
          onSelect?.(ids);
        }}>
        {!multiple && <option value="">{required ? 'Choose a company' : 'None selected'}</option>}
        {[...choices.values()].map((row) => <option key={row.id} value={row.id}>
          {[row.name, row.state, row.country].filter(Boolean).join(' · ')}
        </option>)}
      </Select>
    </label>
    {lookup && query.isPending && <p role="status" className="text-xs text-muted-foreground">Loading options…</p>}
    {query.isError && <MutationFeedback error={query.error} />}
  </div>;
}
