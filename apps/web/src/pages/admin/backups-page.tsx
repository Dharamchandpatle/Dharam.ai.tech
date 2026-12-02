import { useMutation, useQuery } from '@tanstack/react-query';
import type { BackupInventory } from '@jobsetu/shared';
import { AdminTable, MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { Button } from '@/components/ui/button';
import { workspaceService } from '@/services/admin-workspace.service';

export default function BackupsPage() {
  const inventory = useQuery({ queryKey: ['admin', 'backups'], queryFn: () => workspaceService.read<BackupInventory>('/system/backups') });
  const verify = useMutation({
    mutationFn: (name: string) => workspaceService.write<{ valid: boolean }>(`/system/backups/${encodeURIComponent(name)}/verify`, 'POST'),
  });
  const data = inventory.data;
  return <>
    <PageHeader title="Backup Management" description="Review database archives and check their gzip integrity." actions={
      <Button variant="outline" disabled={inventory.isFetching} onClick={() => { void inventory.refetch(); }}>Refresh</Button>
    } />
    <QueryContent query={inventory}>{data && <>
      {data.status !== 'ready' ? <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
        {data.status === 'unconfigured' ? 'Set BACKUP_DIR to an absolute server directory to list archives.' : 'The configured backup directory is unavailable.'}
      </p> : <>
        <AdminTable title="Database archives" empty="No completed archives found" rows={data.archives.map((row) => ({ ...row, id: row.name }))} columns={[
          { name: 'Archive', render: (row) => row.name },
          { name: 'Modified', render: (row) => new Date(row.modifiedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) },
          { name: 'Size', render: (row) => `${(row.bytes / 1024).toLocaleString('en-IN', { maximumFractionDigits: 1 })} KiB` },
          { name: 'Integrity check', render: (row) => row.bytes > data.verifyMaxBytes ? 'Use server tools for this archive' :
            <Button variant="outline" size="sm" disabled={verify.isPending} onClick={() => verify.mutate(row.name)}>{verify.isPending && verify.variables === row.name ? 'Checking…' : 'Check gzip'}</Button> },
        ]} />
        <div className="mt-3"><MutationFeedback error={verify.error} message={verify.data && verify.variables ? `${verify.variables} — ${verify.data.valid ? 'gzip check passed.' : 'gzip check did not pass or exceeded verification limits.'}` : undefined} /></div>
      </>}
      <p className="mt-4 text-sm text-muted-foreground">Run <code>npm run db:backup</code> on the backup host with access to the same directory.</p>
    </>}</QueryContent>
  </>;
}
