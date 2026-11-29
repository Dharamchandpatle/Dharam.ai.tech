import type {
  ActivityDTO,
  ApplicationCreateInput,
  ApplicationDTO,
  ApplicationStatus,
  ApplicationUpdateInput,
  ConsentSettings,
  DashboardSummaryDTO,
  JobAlertDTO,
  JobAlertInput,
  JobListItemDTO,
  NotificationDTO,
  NotificationPreferences,
  PaginationMeta,
  ProfileUpdateInput,
  RecentlyViewedDTO,
  SavedJobDTO,
  UserProfileDTO,
} from '@jobsetu/shared';
import { apiRequest } from './api-client';

const base = '/api/v1/me';
const get = async <T>(path: string, query?: Record<string, string | number | boolean | undefined>, signal?: AbortSignal) =>
  (await apiRequest<T>(`${base}${path}`, { query, signal })).data;
const send = async <T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
  (await apiRequest<T>(`${base}${path}`, { method, body })).data;
async function list<T, M = { pagination: PaginationMeta }>(path: string, query: object, signal?: AbortSignal) {
  const { data, meta } = await apiRequest<T[], M>(`${base}${path}`, { query: query as Record<string, string>, signal });
  return { items: data, meta: meta! };
}

export interface SavedQuery { q?: string; status?: ApplicationStatus | 'untracked'; availability?: 'open' | 'closed'; sort?: 'recent' | 'deadline'; page?: number; limit?: number }
/** Dates travel as `YYYY-MM-DD` strings; the API coerces and validates them. */
export type ApplicationPayload = Omit<ApplicationCreateInput, 'appliedAt'> & { appliedAt?: string | null };
export type ApplicationPatch = Omit<ApplicationUpdateInput, 'appliedAt'> & { appliedAt?: string | null };

export interface ApplicationsQuery { q?: string; status?: ApplicationStatus; sort?: 'updated' | 'applied'; page?: number; limit?: number }

export const meService = {
  dashboard: (signal?: AbortSignal) => get<DashboardSummaryDTO>('/dashboard', undefined, signal),

  profile: (signal?: AbortSignal) => get<UserProfileDTO>('/profile', undefined, signal),
  updateProfile: (input: ProfileUpdateInput) => send<UserProfileDTO>('PATCH', '/profile', input),
  updateNotificationPreferences: (input: NotificationPreferences) => send<UserProfileDTO>('PUT', '/notification-preferences', input),
  updateConsent: (input: ConsentSettings) => send<UserProfileDTO>('PUT', '/consent', input),

  savedJobs: (q: SavedQuery, signal?: AbortSignal) => list<SavedJobDTO>('/saved-jobs', q, signal),
  savedSlugs: (signal?: AbortSignal) => get<string[]>('/saved-jobs/slugs', undefined, signal),
  saveJob: (slug: string) => send<SavedJobDTO>('PUT', `/saved-jobs/${encodeURIComponent(slug)}`),
  unsaveJob: (slug: string) => send<void>('DELETE', `/saved-jobs/${encodeURIComponent(slug)}`),
  updateSaved: (slug: string, input: { note?: string | null; remindBeforeDeadline?: boolean; status?: ApplicationStatus }) =>
    send<SavedJobDTO>('PATCH', `/saved-jobs/${encodeURIComponent(slug)}`, input),

  recentlyViewed: (signal?: AbortSignal) => get<RecentlyViewedDTO[]>('/recently-viewed', undefined, signal),
  clearRecentlyViewed: () => send<{ cleared: number }>('DELETE', '/recently-viewed'),

  alerts: (signal?: AbortSignal) => get<JobAlertDTO[]>('/alerts', undefined, signal),
  createAlert: (input: JobAlertInput) => send<JobAlertDTO>('POST', '/alerts', input),
  updateAlert: (id: string, input: JobAlertInput) => send<JobAlertDTO>('PUT', `/alerts/${id}`, input),
  toggleAlert: (id: string, isActive: boolean) => send<JobAlertDTO>('PATCH', `/alerts/${id}`, { isActive }),
  deleteAlert: (id: string) => send<void>('DELETE', `/alerts/${id}`),
  alertMatches: (id: string, signal?: AbortSignal) => get<JobListItemDTO[]>(`/alerts/${id}/matches`, undefined, signal),

  applications: (q: ApplicationsQuery, signal?: AbortSignal) => list<ApplicationDTO>('/applications', q, signal),
  applicationStats: (signal?: AbortSignal) => get<Record<ApplicationStatus, number>>('/applications/stats', undefined, signal),
  createApplication: (input: ApplicationPayload) => send<ApplicationDTO>('POST', '/applications', input),
  updateApplication: (id: string, input: ApplicationPatch) => send<ApplicationDTO>('PATCH', `/applications/${id}`, input),
  deleteApplication: (id: string) => send<void>('DELETE', `/applications/${id}`),

  notifications: (q: { unread?: boolean; page?: number; limit?: number }, signal?: AbortSignal) =>
    list<NotificationDTO, { pagination: PaginationMeta; unreadCount: number }>('/notifications', { ...q, unread: q.unread ? 'true' : undefined }, signal),
  unreadCount: async (signal?: AbortSignal) => (await get<{ count: number }>('/notifications/unread-count', undefined, signal)).count,
  readNotification: (id: string) => send<NotificationDTO>('PATCH', `/notifications/${id}/read`),
  readAllNotifications: () => send<{ updated: number }>('POST', '/notifications/read-all'),
  deleteNotification: (id: string) => send<void>('DELETE', `/notifications/${id}`),

  activity: (page: number, signal?: AbortSignal) => list<ActivityDTO>('/activity', { page, limit: 20 }, signal),
  exportData: () => get<Record<string, unknown>>('/export'),
  deleteAccount: (input: { confirmEmail: string; password?: string }) => send<{ deleted: boolean }>('DELETE', '', input),

  /** Public: one-click alert unsubscribe from an email link. */
  unsubscribeAlert: async (token: string) =>
    (await apiRequest<{ name: string }>('/api/v1/alerts/unsubscribe', { method: 'POST', body: { token } })).data,
};
