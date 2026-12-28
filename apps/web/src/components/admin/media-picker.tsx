import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MEDIA_TYPES, type MediaAssetDTO } from '@jobsetu/shared';
import { AdminPagination, MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { EmptyState } from '@/components/common/states';
import { mediaUrl } from '@/lib/media';
import { writeMedia } from '@/services/admin-media.service';
import { workspaceService } from '@/services/admin-workspace.service';

export function useMediaAssets(page: number, enabled = true, filters: { q?: string; type?: string; tag?: string } = {}) {
  return useQuery({
    queryKey: ['admin', 'media', page, filters],
    queryFn: () => workspaceService.list<MediaAssetDTO>('/media', { page, limit: 12, ...filters }),
    enabled,
  });
}

export function MediaPicker({ onSelect, allowUpload = false, onUploadPending, uploadLabel = 'image', fileLabel = uploadLabel }: {
  onSelect: (path: string) => void;
  allowUpload?: boolean;
  onUploadPending?: (pending: boolean) => void;
  uploadLabel?: string;
  fileLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const qc = useQueryClient();
  const assets = useMediaAssets(page, open);
  const upload = useMutation({
    mutationFn: (image: File) => writeMedia(image, ''),
    onMutate: () => { onUploadPending?.(true); },
    onSuccess: (asset) => {
      void qc.invalidateQueries({ queryKey: ['admin', 'media'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'storage'] });
      setFile(null);
      onSelect(asset.path);
      setOpen(false);
    },
    onSettled: () => { onUploadPending?.(false); },
  });

  return <div className="mt-2 space-y-2">
    <Button type="button" variant="outline" size="sm" aria-expanded={open} disabled={upload.isPending} onClick={() => {
      if (open) { setFile(null); upload.reset(); }
      setOpen(!open);
    }}>
      {open ? 'Close Media Library' : 'Choose from Media Library'}
    </Button>
    {open && allowUpload && <div className="space-y-2 rounded-md border p-3">
      <Input type="file" aria-label={fileLabel} accept={MEDIA_TYPES.join(',')} disabled={upload.isPending}
        onChange={(event) => { upload.reset(); setFile(event.target.files?.[0] ?? null); }} />
      <Button type="button" size="sm" loading={upload.isPending} disabled={!file || upload.isPending} onClick={() => { if (file) upload.mutate(file); }}>
        {upload.isPending ? 'Uploading…' : 'Upload and select ' + uploadLabel}
      </Button>
      <MutationFeedback error={upload.error} />
    </div>}
    {open && <QueryContent query={assets}>{assets.data && <>
      {assets.data.items.length ? <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {assets.data.items.map((asset) => <li key={asset.id} className="min-w-0">
          <button type="button" className="w-full rounded-md border border-border p-2 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            disabled={upload.isPending} onClick={() => { setFile(null); onSelect(asset.path); setOpen(false); }}>
            <img src={mediaUrl(asset.path)} alt={asset.alt} loading="lazy" className="mb-2 aspect-square w-full bg-muted object-contain" />
            <span className="block truncate">{asset.title || asset.name}</span>
          </button>
        </li>)}
      </ul> : <EmptyState title="No images uploaded" />}
      <AdminPagination data={assets.data.pagination} onChange={setPage} />
    </>}</QueryContent>}
  </div>;
}
