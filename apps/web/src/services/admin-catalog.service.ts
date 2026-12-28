import type { PaginatedMeta } from '@jobsetu/shared';
import { apiRequest } from './api-client';

/** Admin client for catalog management and site settings. Permissions are enforced by the API. */

export type CatalogEntity = 'categories' | 'skills' | 'locations';

export interface CatalogRow {
  id: string;
  name: string;
  slug: string;
  isDeleted: boolean;
  [field: string]: unknown;
}

export interface SettingRow {
  key: string;
  value: string | number | boolean | Record<string, unknown> | unknown[];
  valueType: 'string' | 'number' | 'boolean' | 'json';
  group: string;
  description: string | null;
  isPublic: boolean;
  updatedAt: string | null;
}

const enc = encodeURIComponent;

export const adminCatalogService = {
  async importCsv(entity: CatalogEntity, csv: string) {
    return (await apiRequest<{ created: number; failures: { record: number; message: string }[] }>(`/api/v1/admin/${entity}/import`, { method: 'POST', body: { csv } })).data;
  },
  async list(entity: CatalogEntity, query: { q?: string; page: number; limit: number; deleted?: boolean; type?: string; active?: boolean }) {
    const q: Record<string, string> = { page: String(query.page), limit: String(query.limit) };
    if (query.q) q.q = query.q;
    if (query.deleted) q.deleted = 'true';
    if (query.active) q.active = 'true';
    if (query.type) q.type = query.type;
    const { data, meta } = await apiRequest<CatalogRow[], PaginatedMeta>(`/api/v1/admin/${entity}`, { query: q });
    return { items: data, pagination: meta!.pagination };
  },
  async create(entity: CatalogEntity, body: Record<string, unknown>) {
    return (await apiRequest<CatalogRow>(`/api/v1/admin/${entity}`, { method: 'POST', body })).data;
  },
  async update(entity: CatalogEntity, id: string, body: Record<string, unknown>) {
    return (await apiRequest<CatalogRow>(`/api/v1/admin/${entity}/${enc(id)}`, { method: 'PATCH', body })).data;
  },
  async remove(entity: CatalogEntity, id: string) {
    await apiRequest<void>(`/api/v1/admin/${entity}/${enc(id)}`, { method: 'DELETE' });
  },
  async restore(entity: CatalogEntity, id: string) {
    return (await apiRequest<CatalogRow>(`/api/v1/admin/${entity}/${enc(id)}/restore`, { method: 'POST', body: {} })).data;
  },
  async purge(entity: CatalogEntity, id: string) {
    await apiRequest<void>(`/api/v1/admin/${entity}/${enc(id)}/purge`, { method: 'DELETE' });
  },
};

export const adminSettingsService = {
  async list() {
    return (await apiRequest<SettingRow[]>('/api/v1/admin/settings')).data;
  },
  async update(key: string, value: SettingRow['value']) {
    return (await apiRequest<SettingRow>(`/api/v1/admin/settings/${enc(key)}`, { method: 'PATCH', body: { value } })).data;
  },
};
