import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MediaAssetDTO } from '@jobsetu/shared';
import { AdminPagination, QueryContent } from '@/components/admin/admin-data';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/common/states';
import { mediaUrl } from '@/lib/media';
import { workspaceService } from '@/services/admin-workspace.service';

export function useMediaAssets(page: number, enabled = true, filters: { q?: string; type?: string; tag?: string } = {}) {
  return useQuery({
    queryKey: ['admin', 'media', page, filters],
    queryFn: () => workspaceService.list<MediaAssetDTO>('/media', { page, limit: 12, ...filters }),
    enabled,
  });
}

export function MediaPicker({ onSelect }: { onSelect: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const assets = useMediaAssets(page, open);

  return <div className="mt-2 space-y-2">
    <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Close Media Library' : 'Choose from Media Library'}
    </Button>
    {open && <QueryContent query={assets}>{assets.data && <>
      {assets.data.items.length ? <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {assets.data.items.map((asset) => <li key={asset.id} className="min-w-0">
          <button type="button" className="w-full rounded-md border border-border p-2 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { onSelect(asset.path); setOpen(false); }}>
            <img src={mediaUrl(asset.path)} alt={asset.alt} loading="lazy" className="mb-2 aspect-square w-full bg-muted object-contain" />
            <span className="block truncate">{asset.title || asset.name}</span>
          </button>
        </li>)}
      </ul> : <EmptyState title="No images uploaded" />}
      <AdminPagination data={assets.data.pagination} onChange={setPage} />
    </>}</QueryContent>}
  </div>;
}
