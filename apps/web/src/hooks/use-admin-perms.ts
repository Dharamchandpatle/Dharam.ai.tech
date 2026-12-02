import { useQuery } from '@tanstack/react-query';
import { adminService } from '@/services/admin.service';

/**
 * The staff member's permissions as the API reports them. Used only to decide which controls to show. Every action is
 * checked again by the API, so a stale or tampered value here cannot grant anything.
 */
export function useAdminPerms() {
  const me = useQuery({ queryKey: ['admin', 'me'], queryFn: () => adminService.me(), staleTime: 60_000 });
  const perms = me.data?.perms ?? [];
  const can = (permission: string) => {
    if (perms.includes('*:manage') || perms.includes(permission)) return true;
    return perms.includes(`${permission.split(':')[0]}:manage`);
  };
  return { perms, can, loading: me.isPending, error: me.isError, roleSlug: me.data?.roleSlug ?? null };
}
