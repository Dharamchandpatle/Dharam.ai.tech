import { mediaPathSchema } from '@jobsetu/shared';
import { API_BASE } from '../services/api-client';

export function mediaUrl(value: string): string {
  if (!mediaPathSchema.safeParse(value).success) return value;
  const origin = API_BASE || (typeof window === 'undefined' ? '' : window.location.origin);
  return `${origin}${value}`;
}
