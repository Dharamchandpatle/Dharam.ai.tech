import type { ApplicationStatus } from '@jobsetu/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth-context';
import { meService, type ApplicationsQuery, type SavedQuery } from '@/services/me.service';

/** All private data lives under ['me', ...] so sign-out can drop it in one call. */
export const meKeys = {
  all: ['me'] as const,
  dashboard: ['me', 'dashboard'] as const,
  profile: ['me', 'profile'] as const,
  saved: (q: SavedQuery) => ['me', 'saved', q] as const,
  savedSlugs: ['me', 'saved-slugs'] as const,
  recent: ['me', 'recent'] as const,
  alerts: ['me', 'alerts'] as const,
  alertMatches: (id: string) => ['me', 'alerts', id, 'matches'] as const,
  applications: (q: ApplicationsQuery) => ['me', 'applications', q] as const,
  applicationStats: ['me', 'applications', 'stats'] as const,
  notifications: (q: object) => ['me', 'notifications', q] as const,
  unread: ['me', 'notifications', 'unread'] as const,
  activity: (page: number) => ['me', 'activity', page] as const,
};

/** True when the signed-in account is a job seeker (the only kind with a personal workspace). */
export function useIsSeeker() {
  const { account } = useAuth();
  return account?.kind === 'User';
}

export const useDashboard = () => useQuery({ queryKey: meKeys.dashboard, queryFn: ({ signal }) => meService.dashboard(signal) });
export const useProfile = () => useQuery({ queryKey: meKeys.profile, queryFn: ({ signal }) => meService.profile(signal) });

export function useSavedJobs(q: SavedQuery) {
  return useQuery({ queryKey: meKeys.saved(q), queryFn: ({ signal }) => meService.savedJobs(q, signal), placeholderData: keepPreviousData });
}

export function useRecentlyViewed() {
  return useQuery({ queryKey: meKeys.recent, queryFn: ({ signal }) => meService.recentlyViewed(signal) });
}

export function useAlerts() {
  return useQuery({ queryKey: meKeys.alerts, queryFn: ({ signal }) => meService.alerts(signal) });
}

export function useApplications(q: ApplicationsQuery) {
  return useQuery({ queryKey: meKeys.applications(q), queryFn: ({ signal }) => meService.applications(q, signal), placeholderData: keepPreviousData });
}

export function useApplicationStats() {
  return useQuery({ queryKey: meKeys.applicationStats, queryFn: ({ signal }) => meService.applicationStats(signal) });
}

export function useNotifications(q: { unread?: boolean; page: number }) {
  return useQuery({ queryKey: meKeys.notifications(q), queryFn: ({ signal }) => meService.notifications({ ...q, limit: 20 }, signal), placeholderData: keepPreviousData });
}

/** Header bell: polls gently while the tab is open. */
export function useUnreadCount() {
  const isSeeker = useIsSeeker();
  return useQuery({
    queryKey: meKeys.unread,
    queryFn: ({ signal }) => meService.unreadCount(signal),
    enabled: isSeeker,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useActivity(page: number) {
  return useQuery({ queryKey: meKeys.activity(page), queryFn: ({ signal }) => meService.activity(page, signal), placeholderData: keepPreviousData });
}

/** Invalidate everything private after a mutation that can affect several views. */
export function useInvalidateMe() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: meKeys.all });
}

/** Saved-job bookmark state for job cards, with optimistic toggling. */
export function useSavedSlugs() {
  const isSeeker = useIsSeeker();
  return useQuery({
    queryKey: meKeys.savedSlugs,
    queryFn: ({ signal }) => meService.savedSlugs(signal),
    enabled: isSeeker,
    staleTime: 5 * 60_000,
    select: (slugs) => new Set(slugs),
  });
}

export function useToggleSave() {
  const qc = useQueryClient();
  return useMutation<void, Error, { slug: string; saved: boolean }, { previous?: string[] }>({
    mutationFn: async ({ slug, saved }) => {
      if (saved) await meService.unsaveJob(slug);
      else await meService.saveJob(slug);
    },
    onMutate: async ({ slug, saved }) => {
      await qc.cancelQueries({ queryKey: meKeys.savedSlugs });
      const previous = qc.getQueryData<string[]>(meKeys.savedSlugs);
      qc.setQueryData<string[]>(meKeys.savedSlugs, (old = []) => (saved ? old.filter((s) => s !== slug) : [...old, slug]));
      return { previous };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(meKeys.savedSlugs, ctx?.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: meKeys.all }),
  });
}

export function useUpdateSaved() {
  const invalidate = useInvalidateMe();
  return useMutation({
    mutationFn: ({ slug, ...input }: { slug: string; note?: string | null; remindBeforeDeadline?: boolean; status?: ApplicationStatus }) =>
      meService.updateSaved(slug, input),
    onSuccess: invalidate,
  });
}
