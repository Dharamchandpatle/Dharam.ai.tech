import { useState } from 'react';
import { useWebsitePreferences } from '@/hooks/use-site-settings';
import { SearchablePicker } from './searchable-picker';

export function GraduationBatchPicker({ initial = [], onEdit }: {
  initial?: number[]; onEdit?: (years: string[]) => void;
}) {
  const [years, setYears] = useState(() => [...new Set(initial.map(String))]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const preferences = useWebsitePreferences();
  const firstYear = preferences?.firstGraduationYear ?? 2000;
  const lastYear = preferences?.lastGraduationYear ?? 2100;
  const options = [...new Set([...Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index), ...initial])]
    .sort((a, b) => b - a).map(String)
    .filter((year) => year.includes(search.trim())).map((year) => ({ id: year, name: year }));
  return <SearchablePicker label="Graduation batches" name="batches" multiple limit={30}
    hint="Choose years listed by the employer. Leave blank when batch eligibility is unspecified."
    options={options} selected={years.map((year) => ({ id: year, name: year }))} search={search} onSearch={setSearch}
    open={open} setOpen={setOpen} onSelect={(year) => {
      const next = years.includes(year) ? years.filter((value) => value !== year) : [...years, year];
      setYears(next);
      onEdit?.(next);
    }} />;
}
