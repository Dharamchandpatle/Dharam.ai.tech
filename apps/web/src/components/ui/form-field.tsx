import type { ReactNode } from 'react';
import { Label } from './form-controls';

/** Label + control + hint/error, wired for screen readers via `id`-derived aria ids. */
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** aria props to spread on the control inside a FormField. */
export const fieldAria = (id: string, error?: string, hint?: string) => ({
  id,
  'aria-invalid': Boolean(error) || undefined,
  'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
});
