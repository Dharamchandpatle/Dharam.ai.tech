import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MEDIA_MAX_BYTES, MEDIA_TYPES, type MediaAssetDTO } from '@jobsetu/shared';
import { Link } from 'react-router';
import { AdminPagination, AdminSearchField, MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { useAdminToast } from '@/components/admin/admin-toast';
import { useMediaAssets } from '@/components/admin/media-picker';
import { EmptyState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { mediaUrl } from '@/lib/media';
import { apiRequest } from '@/services/api-client';
import { workspaceService } from '@/services/admin-workspace.service';

const allowed = new Set<string>(MEDIA_TYPES);
async function optimizedImage(file: File, optimize: boolean) {
  if (!allowed.has(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
  if (!optimize) return file;
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image under 12 MiB for browser optimization.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= MEDIA_MAX_BYTES) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.84));
    return blob?.type === 'image/webp' ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' }) : file;
  } finally {
    bitmap.close();
  }
}

async function writeMedia(file: File, alt: string, id?: string) {
  if (!file.size || file.size > MEDIA_MAX_BYTES) throw new Error('Choose an image up to 2 MiB.');
  return (await apiRequest<MediaAssetDTO>(id ? `/api/v1/admin/media/${id}` : '/api/v1/admin/media', {
    method: id ? 'PUT' : 'POST', query: { name: file.name, alt }, file,
  })).data;
}

export function MediaLibraryPage() {
  const [page, setPage] = useState(1);
  const qc = useQueryClient();
  const toast = useAdminToast();
  const { can } = useAdminPerms();
  const canUpload = ['article:create', 'article:update', 'company:update', 'company:manage', 'setting:configure'].some(can);
  const [files, setFiles] = useState<File[]>([]);
  const [edit, setEdit] = useState<MediaAssetDTO | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [tag, setTag] = useState('');
  const assets = useMediaAssets(page, true, { q, type, tag });
  const upload = useMutation({
    mutationFn: async ({ options, alt, optimize }: { options: File[]; alt: string; optimize: boolean }) => {
      const failed: { file: File; message: string }[] = [];
      let saved = 0;
      for (const file of options) {
        try { await writeMedia(await optimizedImage(file, optimize), options.length === 1 ? alt : ''); saved++; }
        catch (error) { failed.push({ file, message: error instanceof Error ? error.message : 'Upload failed.' }); }
      }
      return { saved, failed };
    },
    onSuccess: async ({ saved, failed }) => {
      setFiles(failed.map((item) => item.file));
      setPage(1);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin', 'media'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'storage'] }),
      ]);
      if (saved) toast(saved === 1 ? 'Image uploaded.' : `${saved} images uploaded.`);
    },
  });
  return <>
    <PageHeader title="Media Library" description="Manage public images for articles, companies, banners, and website branding." />
    {canUpload && <Card className="mb-6 p-4">
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        if (files.length) upload.mutate({ options: files, alt: String(fields.get('alt') ?? ''), optimize: fields.has('optimize') }, {
          onSuccess: ({ failed }) => { if (!failed.length) form.reset(); },
        });
      }}>
        <div className="rounded-lg border border-dashed p-3" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
          event.preventDefault(); if (!upload.isPending) setFiles(Array.from(event.dataTransfer.files).slice(0, 12));
        }}>
          <label className="grid min-w-0 gap-1.5 text-sm">Drop images here or select up to 12 (PNG, JPEG, WebP)
            <Input type="file" name="file" multiple disabled={upload.isPending} accept={MEDIA_TYPES.join(',')}
              onChange={(event) => setFiles(Array.from(event.target.files ?? []).slice(0, 12))} />
          </label>
          {!!files.length && <p className="mt-2 break-words text-sm text-muted-foreground">{files.map((file) => file.name).join(', ')}</p>}
        </div>
        {files.length === 1 && <label className="grid gap-1.5 text-sm">Image description<Input name="alt" maxLength={200} /></label>}
        <label className="flex gap-2 text-sm"><input name="optimize" type="checkbox" /> Optimize large images before upload</label>
        <Button disabled={upload.isPending || !files.length}>{upload.isPending ? 'Uploading…' : files.length > 1 ? 'Upload images' : 'Upload image'}</Button>
      </form>
      <MutationFeedback error={upload.error} />
      {!!upload.data?.failed.length && <ul className="mt-3 space-y-1 text-sm text-destructive" role="alert">
        {upload.data.failed.map(({ file, message }, index) => <li className="break-words" key={index}>{file.name} · {message}</li>)}
      </ul>}
    </Card>}
    <div className="mb-4 flex flex-wrap gap-2">
      <AdminSearchField label="Search images" query={q} onChange={(value) => { setQ(value); setPage(1); }} />
      <Select aria-label="File type" className="w-auto" value={type} onChange={(event) => { setType(event.target.value); setPage(1); }}>
        <option value="">All file types</option>{MEDIA_TYPES.map((mime) => <option value={mime} key={mime}>{mime.split('/')[1]?.toUpperCase()}</option>)}
      </Select>
      <AdminSearchField label="Filter by tag" query={tag} onChange={(value) => { setTag(value); setPage(1); }} />
    </div>
    <QueryContent query={assets}>{assets.data && <>
      {assets.data.items.length ? <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {assets.data.items.map((asset) => <li key={asset.id} className="min-w-0">
          <Card className="overflow-hidden">
            <a href={mediaUrl(asset.path)} target="_blank" rel="noreferrer" className="block focus-visible:ring-2 focus-visible:ring-ring">
              <img src={mediaUrl(asset.path)} alt={asset.alt} loading="lazy" className="aspect-[4/3] w-full bg-muted object-contain" />
              <span className="block break-words px-3 pt-3 text-sm font-medium">{asset.title || asset.name}<span className="sr-only"> (opens image in a new tab)</span></span>
            </a>
            <p className="px-3 py-1 text-xs text-muted-foreground">{asset.width && asset.height ? `${asset.width} × ${asset.height} · ` : ''}{Math.ceil(asset.bytes / 1024)} KiB</p>
            <div className="flex flex-wrap gap-1.5 p-3 pt-1">
              <Button type="button" variant="outline" size="sm" onClick={() => {
                void navigator.clipboard?.writeText(mediaUrl(asset.path)).then(() => toast('Media URL copied.')).catch(() => toast('Copy failed. Open the image to copy its address.'));
              }}>Copy media URL</Button>
              {can('setting:configure') && <Button type="button" variant="ghost" size="sm" onClick={() => setEdit(asset)}>Manage</Button>}
            </div>
          </Card>
        </li>)}
      </ul> : <EmptyState title="No images uploaded" />}
      <AdminPagination data={assets.data.pagination} onChange={setPage} />
    </>}</QueryContent>
    <Sheet open={Boolean(edit)} onOpenChange={(open) => { if (!open) setEdit(null); }}><SheetContent title="Manage media" side="right" className="admin-workspace overflow-y-auto text-foreground">
      {edit && <MediaDetails asset={edit} key={edit.id} onClose={() => setEdit(null)} />}
    </SheetContent></Sheet>
  </>;
}

function MediaDetails({ asset, onClose }: { asset: MediaAssetDTO; onClose: () => void }) {
  const [current, setCurrent] = useState(asset);
  const [confirm, setConfirm] = useState(false);
  const [preview, setPreview] = useState(Date.now);
  const qc = useQueryClient();
  const toast = useAdminToast();
  const refs = useQuery({ queryKey: ['admin', 'media-references', asset.id], queryFn: () => workspaceService.read<{ type: string; label: string }[]>(`/media/${asset.id}/references`) });
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['admin', 'media'] }); };
  const metadata = useMutation({ mutationFn: (value: { title: string | null; alt: string; tags: string[] }) =>
    workspaceService.write<MediaAssetDTO>(`/media/${asset.id}`, 'PATCH', value), onSuccess: async (value) => { setCurrent(value); await refresh(); toast('Media metadata saved.'); } });
  const replace = useMutation({
    mutationFn: (file: File) => writeMedia(file, current.alt, asset.id),
    onSuccess: async (value) => { setCurrent(value); setPreview(Date.now()); await refresh(); toast('Image replaced at the same address.'); },
  });
  const retire = useMutation({ mutationFn: () => workspaceService.write(`/media/${asset.id}`, 'DELETE'), onSuccess: async () => { await refresh(); toast('Unused media deleted.'); onClose(); } });
  useEffect(() => () => { void qc.invalidateQueries({ queryKey: ['admin', 'storage'] }); }, [qc]);
  return <div className="space-y-4 p-4">
    <img src={`${mediaUrl(asset.path)}?preview=${preview}`} alt={current.alt} className="max-h-56 w-full rounded-md bg-muted object-contain" />
    <form className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      metadata.mutate({ title: String(fields.get('title') ?? '').trim() || null, alt: String(fields.get('alt') ?? ''),
        tags: String(fields.get('tags') ?? '').split(',').map((tag) => tag.trim()).filter(Boolean) });
    }}>
      <label className="grid gap-1 text-sm">Display title<Input name="title" maxLength={120} defaultValue={current.title ?? ''} placeholder={current.name} /></label>
      <label className="grid gap-1 text-sm">Alt text<Input name="alt" maxLength={200} defaultValue={current.alt} /></label>
      <label className="grid gap-1 text-sm">Tags (comma separated)<Input name="tags" maxLength={430} defaultValue={current.tags?.join(', ')} /></label>
      <Button disabled={metadata.isPending}>Save details</Button>
    </form>
    <form className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      const file = new FormData(event.currentTarget).get('replacement');
      if (file instanceof File) replace.mutate(file);
    }}>
      <label className="grid gap-1 text-sm">Replace image (same URL)<Input name="replacement" type="file" required accept={MEDIA_TYPES.join(',')} /></label>
      <Button variant="outline" disabled={replace.isPending}>Replace image</Button>
    </form>
    <section className="space-y-2">
      <h3 className="font-semibold">Media references</h3>
      <QueryContent query={refs}>{refs.data && (refs.data.length ? <ul className="space-y-1 text-sm">
        {refs.data.map(({ type, label }, index) => <li key={index} className="break-words">{type} · {label}</li>)}
      </ul> : <p className="text-sm text-muted-foreground">No saved references found.</p>)}</QueryContent>
      {refs.data?.length === 0 && (!confirm ? <Button size="sm" variant="outline" onClick={() => setConfirm(true)}>Delete unused media</Button> :
        <div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={retire.isPending} onClick={() => retire.mutate()}>Confirm deletion</Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button></div>)}
    </section>
    <MutationFeedback error={metadata.error ?? replace.error ?? retire.error} />
  </div>;
}

export function StorageSettingsPage() {
  const { can } = useAdminPerms();
  const storage = useQuery({ queryKey: ['admin', 'storage'], queryFn: () => workspaceService.read<{ count: number; bytes: number }>('/system/storage') });
  return <>
    <PageHeader title="Storage Settings" actions={can('article:read') && <Button variant="outline" asChild><Link to="/admin/content/media">Media Library</Link></Button>} />
    <QueryContent query={storage}>{storage.data && <Card className="max-w-2xl p-4">
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Provider</dt><dd className="font-medium">MongoDB</dd></div>
        <div><dt className="text-muted-foreground">Uploaded images</dt><dd className="font-medium">{storage.data.count.toLocaleString('en-IN')}</dd></div>
        <div><dt className="text-muted-foreground">Image payloads</dt><dd className="font-medium">{(storage.data.bytes / 1024 / 1024).toLocaleString('en-IN', { maximumFractionDigits: 2 })} MiB</dd></div>
        <div><dt className="text-muted-foreground">Maximum upload size</dt><dd className="font-medium">2 MiB</dd></div>
      </dl>
    </Card>}</QueryContent>
  </>;
}
