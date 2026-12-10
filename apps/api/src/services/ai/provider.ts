import { ERROR_CODES } from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';

export type AiProviderName = 'gemini' | 'openai' | 'claude' | 'ollama';
export type AiJsonSchema = Readonly<Record<string, unknown>>;

export type AiSource =
  | { kind: 'text'; text: string }
  | { kind: 'url'; url: string; text: string }
  | { kind: 'image'; mimeType: string; bytes: Buffer }
  | { kind: 'image_set'; images: { mimeType: string; bytes: Buffer }[] }
  | { kind: 'pdf'; mimeType: 'application/pdf'; bytes: Buffer; useFilesApi?: boolean; links?: { localPage: number; url: string }[] };

export interface AiTokens {
  input?: number;
  output?: number;
  total?: number;
}

export interface AiProviderRequest {
  systemInstruction: string;
  input: string;
  source?: AiSource;
  urlContext?: { address: string; retrieveOnly?: boolean };
  jsonSchema: AiJsonSchema;
  maxOutputTokens: number;
  signal: AbortSignal;
}

export interface AiProviderResult {
  text?: string;
  tokens?: AiTokens;
  urlRetrieval?: 'success' | 'failed' | 'restricted';
}

/** One cancellable inference attempt, with no tools or storage dependencies. */
export interface AiProvider {
  readonly name: AiProviderName;
  readonly model: string;
  readonly capabilities?: { structuredOutput: boolean; inputs: readonly AiSource['kind'][]; pdfFiles?: boolean; urlContext?: boolean; urlContextStructured?: boolean };
  generate(request: AiProviderRequest): Promise<AiProviderResult>;
}

export const invalidOutput = () => new ApiError(502, ERROR_CODES.AI_INVALID_OUTPUT, 'AI returned an incomplete or invalid structured response.');
export const providerTimeout = () => new ApiError(504, ERROR_CODES.AI_TIMEOUT, 'The AI request timed out.');
export const urlRetrievalFailure = (restricted = false) => new ApiError(restricted ? 403 : 502, ERROR_CODES.AI_URL_RETRIEVAL_FAILED,
  restricted ? 'Gemini reports that this page is restricted or unsafe.' : 'Gemini could not verify retrieval of the requested URL.');

export function retryAfterMs(headers: Headers, now = Date.now()) {
  const value = headers.get('retry-after')?.trim();
  if (!value) return;
  const duration = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  if (Number.isSafeInteger(duration) && duration <= 7 * 86_400_000) return Math.max(0, duration);
}

/** Drop upstream messages and bodies before the error reaches the application logger or API. */
export function safeProviderError(error: unknown): ApiError {
  if (error instanceof ApiError && error.code === ERROR_CODES.AI_INVALID_OUTPUT) return invalidOutput();
  if (error instanceof ApiError && error.code === ERROR_CODES.AI_TIMEOUT) return providerTimeout();
  if (error instanceof ApiError && error.code === ERROR_CODES.AI_URL_RETRIEVAL_FAILED) return urlRetrievalFailure(error.statusCode === 403);
  const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
  if (status === 401 || status === 403) {
    return new ApiError(503, ERROR_CODES.AI_PROVIDER_AUTH_FAILED, 'The AI provider rejected its credentials or access to the configured model.');
  }
  if (status === 429) {
    return new ApiError(429, ERROR_CODES.AI_PROVIDER_QUOTA_EXCEEDED, 'The AI provider rate limit or quota has been reached.');
  }
  if (status === 408 || status === 504) return providerTimeout();
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new ApiError(502, ERROR_CODES.AI_PROVIDER_REJECTED, 'The AI provider rejected the request. Check the configured model and provider settings.');
  }
  return new ApiError(503, ERROR_CODES.AI_PROVIDER_UNAVAILABLE, 'The AI provider is temporarily unavailable.');
}
