import { seoPageSchema, type SeoPageInput } from '@jobsetu/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminPagination, MutationFeedback, QueryContent } from './admin-data';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { workspaceService } from '@/services/admin-workspace.service';

const endpoint = '/seo/pages';
const fields = [
  ['title', 'Page title', 70], ['description', 'Meta description', 170], ['canonical', 'Canonical HTTPS URL', 500],
  ['socialTitle', 'Social title', 100], ['socialDescription', 'Social description', 200], ['image', 'Social image URL', 500],
] as const;

export function SeoPageSettings() {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<SeoPageInput | null>(null);
  const [removing, setRemoving] = useState('');
  const { can } = useAdminPerms();
  const configure = can('setting:configure');
  const qc = useQueryClient();
  const rows = useQuery({ queryKey: ['admin','seo','pages',page], queryFn: () => workspaceService.list<SeoPageInput>(endpoint,{ page }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin','seo'] });
  const save = useMutation({ mutationFn: (form: FormData) => {
    const input = seoPageSchema.safeParse({ ...Object.fromEntries(form), canonical: form.get('canonical') || null,
      image: form.get('image') || null, noindex: form.has('noindex') });
    if (!input.success) throw new Error(input.error.issues[0]?.message);
    return workspaceService.write(endpoint,'POST', input.data);
  }, onSuccess: refresh });
  const remove = useMutation({ mutationFn: (path: string) => workspaceService.write(endpoint + '?path=' + encodeURIComponent(path),'DELETE'),
    onSuccess: async () => { setRemoving(''); setEditing(null); setPage(1); await refresh(); } });
  return <Card className="mt-6 space-y-4 p-4" id="seo-metadata">
    <h2 className="text-lg font-semibold">Page metadata</h2>
    {configure && <form key={editing?.path ?? 'new'} className="grid gap-3 md:grid-cols-2" onSubmit={event => {
      event.preventDefault(); save.mutate(new FormData(event.currentTarget));
    }}>
      <label className="grid gap-1 text-sm">Public page path<Input name="path" required maxLength={500} placeholder="/jobs" defaultValue={editing?.path} readOnly={!!editing} /></label>
      {fields.map(([name,label,max]) => <label key={name} className="grid gap-1 text-sm">{label}<Input name={name} maxLength={max} defaultValue={editing?.[name] || ''} /></label>)}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="noindex" defaultChecked={editing?.noindex} />Exclude this page from search</label>
      <div className="flex flex-wrap gap-2"><Button disabled={save.isPending}>Save page metadata</Button>
        {editing && <Button type="button" variant="outline" onClick={() => setEditing(null)}>New page</Button>}</div>
      <MutationFeedback error={save.error} message={save.isSuccess ? 'Page metadata saved.' : null} />
    </form>}
    <QueryContent query={rows}>{rows.data && <>
      {!rows.data.items.length && <p className="text-sm text-muted-foreground">Pages use their published content for metadata. No overrides have been saved.</p>}
      {rows.data.items.map(row => <div key={row.path} className="flex flex-wrap items-center gap-3 border-t pt-2 text-sm">
        <span className="break-all">{row.path}</span>{row.noindex && <span>Excluded from search</span>}
        {configure && <><Button size="sm" variant="outline" onClick={() => { setEditing(row); save.reset(); }}>Edit</Button>
          <Button size="sm" variant="outline" onClick={() => setRemoving(row.path)}>Remove</Button></>}
      </div>)}
      <AdminPagination data={rows.data.pagination} onChange={setPage} />
    </>}</QueryContent>
    {removing && <div className="space-y-2 text-sm"><p>Restore the published content’s metadata for {removing}?</p>
      <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(removing)}>Confirm removal</Button>{' '}
      <Button size="sm" variant="outline" onClick={() => setRemoving('')}>Cancel</Button><MutationFeedback error={remove.error} /></div>}
  </Card>;
}
