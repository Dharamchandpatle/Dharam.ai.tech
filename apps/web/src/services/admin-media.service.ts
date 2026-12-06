import { MEDIA_MAX_BYTES, type MediaAssetDTO } from '@jobsetu/shared';
import { apiRequest } from './api-client';

export async function writeMedia(file: File, alt: string, id?: string) {
  if (!file.size || file.size > MEDIA_MAX_BYTES) throw new Error('Choose an image up to 2 MiB.');
  return (await apiRequest<MediaAssetDTO>(id ? `/api/v1/admin/media/${id}` : '/api/v1/admin/media', {
    method: id ? 'PUT' : 'POST', query: { name: file.name, alt }, file,
  })).data;
}
