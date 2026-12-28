import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LOCATION_TYPES } from '@jobsetu/shared';
import { useState } from 'react';
import { useParams } from 'react-router';
import { AdminPagination, AdminSearchField, AdminTable, MutationFeedback, QueryContent, StaffPermission, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { EmptyState } from '@/components/common/states';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { adminCatalogService, type CatalogEntity, type CatalogRow } from '@/services/admin-catalog.service';
import { downloadCsv } from '@/services/admin.service';

const entities = {
  categories: { label: 'Job categories', singular: 'category', description: 'Group listings by their main job function, such as Software Development or Teaching. Reuse the closest category before adding one.' },
  skills: { label: 'Skills', singular: 'skill', description: 'Use skills for capabilities and tools named in the listing, such as Excel or JavaScript. Add alternate spellings such as JS as aliases.' },
  locations: { label: 'Locations', singular: 'location', description: 'Describe where the role is based or where applicants can work. Examples include Pune, Maharashtra, and Pan India.' },
} as const;

export default function CatalogPage() {
  const entity = useParams().entity as CatalogEntity;
  if (!Object.hasOwn(entities, entity)) return <EmptyState title="Catalog not found" />;
  return <StaffPermission permission={`${entities[entity].singular}:read`}><Catalog key={entity} entity={entity} /></StaffPermission>;
}

function Catalog({ entity }: { entity: CatalogEntity }) {
  const { label, singular, description } = entities[entity];
  const { params, setFilter, page } = useAdminFilters();
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const q = params.get('q') ?? '';
  const deleted = params.get('deleted') === 'true';
  const type = entity === 'locations' ? params.get('type') ?? '' : '';
  const [edit, setEdit] = useState<CatalogRow | 'new' | null>(null);
  const [confirm, setConfirm] = useState<CatalogRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const exporting = useMutation({ mutationFn: () => downloadCsv(`/api/v1/admin/${entity}/export.csv`, { q, type, deleted: deleted ? 'true' : undefined }, `jobsetu-${entity}.csv`) });
  const key = ['admin', 'taxonomy', entity];
  const importing = useMutation({
    mutationFn: async (file: File) => {
      if (!file.size || file.size > 40_000) throw new Error('Choose a CSV file up to 40 KB.');
      return adminCatalogService.importCsv(entity, await file.text());
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: key }); },
  });
  const list = useQuery({ queryKey: [...key, page, q, deleted, type], queryFn: () => adminCatalogService.list(entity, { page, q, deleted, type, limit: 20 }) });
  const change = useMutation({
    mutationFn: async ({ row, restore }: { row: CatalogRow; restore: boolean }) => {
      if (restore) await adminCatalogService.restore(entity, row.id);
      else await adminCatalogService.remove(entity, row.id);
    },
    onSuccess: async (_, { row, restore }) => {
      await qc.invalidateQueries({ queryKey: key }); setConfirm(null); setNotice(`${row.name} ${restore ? 'restored' : 'removed'}.`);
    },
  });
  return <>
    <PageHeader title={label} description={description} actions={<>
      {can(`${singular}:export`) && <Button variant="outline" disabled={exporting.isPending} onClick={() => exporting.mutate()}>Export CSV</Button>}
      {can(`${singular}:create`) && <Button variant="outline" onClick={() => setImportOpen(true)}>Import CSV</Button>}
      {can(`${singular}:create`) && <Button onClick={() => setEdit('new')}>Add {singular}</Button>}
    </>} />
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <AdminSearchField label={`Search ${label.toLowerCase()}`} query={q} onChange={(value) => setFilter('q', value)} />
      <Select className="w-auto" aria-label="Record visibility" value={deleted ? 'true' : ''} onChange={(event) => setFilter('deleted', event.target.value)}>
        <option value="">Current records</option><option value="true">Removed records</option>
      </Select>
      {entity === 'locations' && <Select className="w-auto" aria-label="Location type" value={type} onChange={(event) => setFilter('type', event.target.value)}>
        <option value="">All location types</option>{LOCATION_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
      </Select>}
    </div>
    <MutationFeedback error={change.error ?? exporting.error} message={notice} />
    <QueryContent query={list}>{list.data && <>
      <AdminTable title={label} rows={list.data.items} columns={[
        { name: 'Name', render: (row) => <strong className="font-medium">{row.name}</strong> },
        { name: 'Slug', render: (row) => row.slug },
        { name: 'Referenced jobs', render: (row) => Number(row.usage ?? 0) },
        { name: 'Details', render: (row) => entity === 'locations' ? [row.state, row.country, row.type].filter(Boolean).join(' · ') : entity === 'skills' ? (Array.isArray(row.aliases) ? row.aliases.join(', ') : '') : String(row.description ?? '') },
        { name: 'Actions', render: (row) => row.isDeleted ? (can(`${singular}:update`) && <Button variant="outline" size="sm" disabled={change.isPending} onClick={() => change.mutate({ row, restore: true })}>Restore</Button>) : <div className="flex flex-wrap gap-2">
          {can(`${singular}:update`) && <Button size="sm" variant="outline" onClick={() => setEdit(row)}>Edit</Button>}
          {can(`${singular}:delete`) && <Button size="sm" variant="ghost" onClick={() => setConfirm(row)}>Remove</Button>}
        </div> },
      ]} />
      <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
    <Sheet open={Boolean(edit)} onOpenChange={(open) => { if (!open) setEdit(null); }}><SheetContent title={`${edit === 'new' ? 'Add' : 'Edit'} ${singular}`} side="right" className="admin-workspace text-foreground">
      {edit && <CatalogForm row={edit === 'new' ? undefined : edit} entity={entity} type={type} onSave={async () => {
        await qc.invalidateQueries({ queryKey: key }); setNotice(edit === 'new' ? 'Record added.' : 'Record saved.'); setEdit(null);
      }} />}
    </SheetContent></Sheet>
    <Sheet open={importOpen} onOpenChange={setImportOpen}><SheetContent title={`Import ${label.toLowerCase()}`} side="right" className="admin-workspace text-foreground">
      <div className="space-y-3 p-4">
        <p className="text-sm">Import up to 100 rows. Required CSV column: <code>name</code>.</p>
        <p className="text-sm text-muted-foreground">Optional columns: <code>{entity === 'categories' ? 'description,order' : entity === 'skills' ? 'aliases (separate with |)' : 'state,country,type,order'}</code>.</p>
        <form className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          const file = new FormData(event.currentTarget).get('csv');
          if (file instanceof File) importing.mutate(file);
        }}>
          <label className="grid gap-1 text-sm">Catalog CSV<Input name="csv" type="file" accept=".csv,text/csv" required /></label>
          <Button disabled={importing.isPending}>{importing.isPending ? 'Importing…' : 'Import records'}</Button>
        </form>
        <MutationFeedback error={importing.error} message={importing.data ? `${importing.data.created} records created.` : undefined} />
        {!!importing.data?.failures.length && <ul className="space-y-1 break-words text-sm">
          {importing.data.failures.map((failure) => <li key={failure.record}>Record {failure.record} · {failure.message}</li>)}
        </ul>}
      </div>
    </SheetContent></Sheet>
    <Sheet open={Boolean(confirm)} onOpenChange={(open) => { if (!open) setConfirm(null); }}><SheetContent title="Confirm removal" side="right" className="admin-workspace text-foreground">
      {confirm && <div className="space-y-3 p-4">
        <p>Remove {confirm.name} from the catalog?</p><MutationFeedback error={change.error} />
        <Button variant="destructive" disabled={change.isPending} onClick={() => change.mutate({ row: confirm, restore: false })}>Confirm removal</Button>
      </div>}
    </SheetContent></Sheet>
  </>;
}

function CatalogForm({ row, entity, onSave, type }: { row?: CatalogRow; entity: CatalogEntity; onSave: () => Promise<void>; type: string }) {
  const save = useMutation({ mutationFn: async (data: FormData) => {
    const value = (name: string) => String(data.get(name) ?? '').trim();
    const body: Record<string, unknown> = { name: value('name') };
    if (entity === 'categories') Object.assign(body, { description: value('description') || null, icon: value('icon') || null, order: Number(value('order')), isActive: data.has('isActive') });
    if (entity === 'skills') Object.assign(body, { aliases: value('aliases').split(',').map((item) => item.trim()).filter(Boolean), isActive: data.has('isActive') });
    if (entity === 'locations') Object.assign(body, { state: value('state') || null, country: value('country'), type: value('type'), order: Number(value('order')), isPopular: data.has('isPopular') });
    return row ? adminCatalogService.update(entity, row.id, body) : adminCatalogService.create(entity, body);
  }, onSuccess: onSave });
  return <form className="space-y-4 p-4" onSubmit={(event) => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }}>
    <label className="grid gap-1.5 text-sm font-medium">Name<Input name="name" defaultValue={row?.name} required minLength={2} maxLength={entity === 'skills' ? 60 : 80} /></label>
    {entity === 'categories' && <>
      <label className="grid gap-1.5 text-sm font-medium">Description<Textarea name="description" defaultValue={String(row?.description ?? '')} maxLength={500} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Icon name<Input name="icon" defaultValue={String(row?.icon ?? '')} maxLength={50} /></label>
    </>}
    {entity === 'skills' && <label className="grid gap-1.5 text-sm font-medium">Aliases (comma separated)<Input name="aliases" defaultValue={Array.isArray(row?.aliases) ? row.aliases.join(', ') : ''} /></label>}
    {entity === 'locations' ? <>
      <label className="grid gap-1.5 text-sm font-medium">Location type<Select name="type" defaultValue={String(row?.type ?? (type || 'city'))}>{LOCATION_TYPES.map((kind) => <option key={kind}>{kind}</option>)}</Select></label>
      <label className="grid gap-1.5 text-sm font-medium">State<Input name="state" defaultValue={String(row?.state ?? '')} maxLength={80} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Country<Input name="country" defaultValue={String(row?.country ?? 'India')} required minLength={2} maxLength={60} /></label>
      <label className="flex items-center gap-2 text-sm"><input name="isPopular" type="checkbox" defaultChecked={row?.isPopular === true} /> Mark as popular</label>
    </> : <label className="flex items-center gap-2 text-sm"><input name="isActive" type="checkbox" defaultChecked={row?.isActive !== false} /> Active</label>}
    {entity !== 'skills' && <label className="grid gap-1.5 text-sm font-medium">Display order<Input name="order" type="number" min={-1000} max={1000} defaultValue={Number(row?.order ?? 0)} /></label>}
    <MutationFeedback error={save.error} /><Button disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save record'}</Button>
  </form>;
}
