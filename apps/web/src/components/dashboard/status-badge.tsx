import { APPLICATION_STATUS_LABELS, APPLICATION_STATUSES, type ApplicationStatus } from '@jobsetu/shared';
import { Select } from '@/components/ui/form-controls';
import { cn } from '@/lib/utils';

const STYLES: Record<ApplicationStatus, string> = {
  interested: 'bg-secondary text-secondary-foreground',
  applied: 'bg-primary/12 text-primary',
  assessment: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  interview: 'bg-amber-500/18 text-amber-800 dark:text-amber-300',
  offer: 'bg-success/15 text-success',
  rejected: 'bg-destructive/12 text-destructive',
  withdrawn: 'bg-muted text-muted-foreground',
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', STYLES[status])}>
      {APPLICATION_STATUS_LABELS[status]}
    </span>
  );
}

/** Inline status changer used by saved jobs and the tracker. */
export function StatusSelect({
  value,
  onChange,
  disabled,
  includeUntracked,
  label,
}: {
  value: ApplicationStatus | null;
  onChange: (s: ApplicationStatus) => void;
  disabled?: boolean;
  includeUntracked?: boolean;
  label: string;
}) {
  return (
    <Select
      aria-label={label}
      className="h-8 w-auto py-1 text-xs"
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => e.target.value && onChange(e.target.value as ApplicationStatus)}
    >
      {includeUntracked && <option value="">Not tracked</option>}
      {APPLICATION_STATUSES.map((s) => (
        <option key={s} value={s}>
          {APPLICATION_STATUS_LABELS[s]}
        </option>
      ))}
    </Select>
  );
}
