import { ERROR_CODES } from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';

export type AiProviderName = 'gemini' | 'openai' | 'claude' | 'ollama';
export type AiJsonSchema = Readonly<Record<string, unknown>>;

export interface AiTokens {
  input?: number;
  output?: number;
  total?: number;
}

export interface AiProviderRequest {
  systemInstruction: string;
  input: string;
  jsonSchema: AiJsonSchema;
  maxOutputTokens: number;
  signal: AbortSignal;
}

export interface AiProviderResult {
  text?: string;
  tokens?: AiTokens;
}

/** One cancellable inference attempt, with no tools or storage dependencies. */
export interface AiProvider {
  readonly name: AiProviderName;
  readonly model: string;
  generate(request: AiProviderRequest): Promise<AiProviderResult>;
}

export const invalidOutput = () => new ApiError(502, ERROR_CODES.AI_INVALID_OUTPUT, 'AI returned an incomplete or invalid structured response.');
export const providerTimeout = () => new ApiError(504, ERROR_CODES.AI_TIMEOUT, 'The AI request timed out.');

/** Drop upstream messages and bodies before the error reaches the application logger or API. */
export function safeProviderError(error: unknown): ApiError {
  if (error instanceof ApiError && error.code === ERROR_CODES.AI_INVALID_OUTPUT) return invalidOutput();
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
