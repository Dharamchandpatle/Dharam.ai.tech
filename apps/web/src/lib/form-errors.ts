import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiRequestError } from '@/services/api-client';

/**
 * Maps an API error onto a React Hook Form: field-level `details` go to their inputs,
 * anything else becomes a form-level `root.server` message.
 */
export function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>, fields: readonly Path<T>[]) {
  if (error instanceof ApiRequestError && error.details?.length) {
    let unmatched = false;
    for (const d of error.details) {
      if ((fields as readonly string[]).includes(d.path)) setError(d.path as Path<T>, { message: d.message });
      else unmatched = true;
    }
    if (!unmatched) return;
  }
  const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
  setError('root.server' as Path<T>, { message });
}
