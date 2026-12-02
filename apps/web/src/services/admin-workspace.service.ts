import type { PaginatedMeta } from '@jobsetu/shared';
import { apiRequest } from './api-client';

type Query = Record<string, string | number | boolean | undefined>;
const base = '/api/v1/admin';

export const workspaceService = {
  async list<T>(path: string, query?: Query) {
    const { data, meta } = await apiRequest<T[], PaginatedMeta>(`${base}${path}`, { query });
    return { items: data, pagination: meta!.pagination };
  },
  async read<T>(path: string) {
    return (await apiRequest<T>(`${base}${path}`)).data;
  },
  async write<T = unknown>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
    return (await apiRequest<T>(`${base}${path}`, { method, body })).data;
  },
};
