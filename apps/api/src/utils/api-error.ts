import { ERROR_CODES, type ApiErrorDetail, type ErrorCode } from '@jobsetu/shared';

/** Operational error that maps 1:1 onto the standard error response envelope. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details?: ApiErrorDetail[];
  readonly expose: boolean;

  constructor(statusCode: number, code: ErrorCode, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.expose = statusCode < 500;
  }

  static badRequest(message = 'Bad request', details?: ApiErrorDetail[]) {
    return new ApiError(400, ERROR_CODES.BAD_REQUEST, message, details);
  }
  static validation(details: ApiErrorDetail[], message = 'Request validation failed') {
    return new ApiError(422, ERROR_CODES.VALIDATION_ERROR, message, details);
  }
  static unauthorized(message = 'Authentication required') {
    return new ApiError(401, ERROR_CODES.UNAUTHORIZED, message);
  }
  static forbidden(message = 'You do not have permission to perform this action') {
    return new ApiError(403, ERROR_CODES.FORBIDDEN, message);
  }
  static notFound(resource = 'Resource') {
    return new ApiError(404, ERROR_CODES.NOT_FOUND, `${resource} not found`);
  }
  static conflict(message: string) {
    return new ApiError(409, ERROR_CODES.CONFLICT, message);
  }
  static unavailable(message = 'Service temporarily unavailable') {
    return new ApiError(503, ERROR_CODES.SERVICE_UNAVAILABLE, message);
  }
}
