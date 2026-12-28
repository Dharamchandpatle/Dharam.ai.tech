import type { ApiFailure, ApiSuccess, ErrorCode } from '@jobsetu/shared';

/** Empty in development (Vite proxies `/api`), the API origin in production. */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR';
  readonly requestId?: string;
  readonly details?: ApiFailure['error']['details'];

  constructor(status: number, code: ApiRequestError['code'], message: string, requestId?: string, details?: ApiFailure['error']['details']) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }

  get isNotFound() {
    return this.status === 404;
  }
}

type QueryValue = string | number | boolean | string[] | number[] | null | undefined;

export function toSearchParams(params: Record<string, QueryValue>): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) sp.set(key, value.join(','));
    } else {
      sp.set(key, String(value));
    }
  }
  return sp;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  query?: Record<string, QueryValue>;
  body?: unknown;
  file?: File;
  contentType?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  keepalive?: boolean;
  cache?: RequestCache;
}

// ---------- Silent session refresh ----------
// Access tokens live 15 minutes. On a 401 we rotate the refresh cookie once (shared across
// concurrent requests) and retry; if that fails, listeners (AuthProvider) clear the session.
let refreshing: Promise<boolean> | null = null;
const sessionExpiredListeners = new Set<() => void>();

export function onSessionExpired(listener: () => void) {
  sessionExpiredListeners.add(listener);
  return () => void sessionExpiredListeners.delete(listener);
}

export async function retrySessionConflict<T extends { status: number }>(request: () => Promise<T>): Promise<T> {
  const result = await request();
  if (result.status !== 409) return result;
  await new Promise((resolve) => setTimeout(resolve, 200));
  return request();
}

function refreshSession(): Promise<boolean> {
  refreshing ??= retrySessionConflict(() => fetch(`${API_BASE}/api/v1/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  }))
    .then((res) => {
      if (res.status === 401 || res.status === 403) sessionExpiredListeners.forEach((l) => l());
      return res.ok;
    }).catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** File responses bypass JSON parsing but still use the shared session refresh. */
export async function apiDownload(path: string, query: Record<string, QueryValue>): Promise<Response> {
  const params = toSearchParams(query).toString();
  const url = `${API_BASE}${path}${params ? `?${params}` : ''}`;
  const request = () => fetch(url, { credentials: 'include' });
  const response = await request();
  if (response.status === 401 && await refreshSession()) return request();
  return response;
}

interface MultipartOptions {
  idempotencyKey: string;
  signal: AbortSignal;
  onProgress: (percent: number) => void;
}

/** XMLHttpRequest exposes real upload progress while sharing the API's session refresh policy. */
export async function uploadMultipart<T>(path: string, form: FormData, options: MultipartOptions, retried = false): Promise<T> {
  const { signal, idempotencyKey, onProgress } = options;
  signal.throwIfAborted();
  const response = await new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open('POST', API_BASE + path);
    xhr.withCredentials = true;
    xhr.timeout = 90_000;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Idempotency-Key', idempotencyKey);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.upload.onload = () => onProgress(100);
    xhr.responseType = 'json';
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.response });
    xhr.onerror = () => reject(new ApiRequestError(0, 'NETWORK_ERROR', 'Unable to upload the screenshots. Check your connection.'));
    xhr.ontimeout = () => reject(new ApiRequestError(0, 'NETWORK_ERROR', 'The image upload timed out.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    xhr.send(form);
  });
  if (response.status === 401 && !retried && await refreshSession()) {
    onProgress(0);
    return uploadMultipart<T>(path, form, options, true);
  }
  const payload = response.body as ApiSuccess<T> | ApiFailure | null;
  if (!payload || typeof payload.success !== 'boolean') {
    throw new ApiRequestError(response.status, 'INTERNAL_ERROR', 'Unexpected response (HTTP ' + response.status + ')');
  }
  if (!payload.success) throw new ApiRequestError(response.status, payload.error.code, payload.error.message, payload.requestId, payload.error.details);
  return payload.data;
}

/** Fetch wrapper that unwraps the standard `{ success, data, meta }` envelope or throws `ApiRequestError`. */
export async function apiRequest<T, M = undefined>(
  path: string,
  options: RequestOptions = {},
  retried = false,
): Promise<{ data: T; meta?: M; requestId: string }> {
  const { method = 'GET', query, body, file, contentType, idempotencyKey, signal, keepalive, cache } = options;
  const qs = query ? toSearchParams(query).toString() : '';
  const url = `${API_BASE}${path}${qs ? `?${qs}` : ''}`;

  let res: Response;
  try {
    const request = () => fetch(url, {
      method,
      signal,
      keepalive,
      cache,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...((file || body !== undefined) && { 'Content-Type': contentType ?? file?.type ?? 'application/json' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      },
      body: file ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    res = path === '/api/v1/auth/session' ? await retrySessionConflict(request) : await request();
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Unable to reach the server. Check your connection.');
  }

  // Auth endpoints report their own 401s (wrong password etc.); everything else may just need a refresh.
  if (res.status === 401 && !retried && !path.startsWith('/api/v1/auth/')) {
    if (await refreshSession()) return apiRequest<T, M>(path, options, true);
  }

  // 204 No Content is a success with no body (used by deletes). Without this branch the body parse fails and the
  // client would report a successful delete as an error.
  if (res.status === 204) return { data: undefined as T, requestId: res.headers.get('x-request-id') ?? '' };

  const payload = (await res.json().catch(() => null)) as ApiSuccess<T, M> | ApiFailure | null;

  if (!payload) {
    throw new ApiRequestError(res.status, 'INTERNAL_ERROR', `Unexpected response (HTTP ${res.status})`);
  }
  if (!payload.success) {
    throw new ApiRequestError(res.status, payload.error.code, payload.error.message, payload.requestId, payload.error.details);
  }
  return { data: payload.data, meta: payload.meta, requestId: payload.requestId };
}
