import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';

const endOfDay = '23:59:59.999';

export function jobDeadlineInput(utc: string | null | undefined, exact = true) {
  const millis = utc ? Date.parse(utc) : NaN;
  if (!Number.isFinite(millis)) return { date: '', time: '' };
  const local = new Date(millis + 330 * 60_000).toISOString();
  const clock = local.slice(11, 23);
  const time = clock === endOfDay || (!exact && clock === '00:00:00.000')
    ? '' : clock.replace(/\.000$/, '').replace(/:00$/, '');
  return { date: local.slice(0, 10), time };
}

export function jobDeadlineUtc(date: string, time: string): string | null {
  if (!date) {
    if (time) throw new Error('Choose an application deadline date for the selected time.');
    return null;
  }
  const timestamp = Date.parse(date + 'T' + (time || endOfDay) + '+05:30');
  if (!Number.isFinite(timestamp)) throw new Error('Choose a valid application deadline date and time.');
  return new Date(timestamp).toISOString();
}

export function JobDeadlineFields({ initialDate = '', initialTime = '', onEdit, original, published }: {
  initialDate?: string; initialTime?: string;
  original?: { utc: string; exact: boolean };
  published?: boolean;
  onEdit?: (name: 'deadline' | 'deadlineTime', value: string) => void;
}) {
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [enabled, setEnabled] = useState(Boolean(initialDate || initialTime));
  const [touched, setTouched] = useState(false);
  let expired = false;
  if (enabled && date) {
    const boundary = original && !touched
      ? original.exact ? original.utc : jobDeadlineUtc(initialDate, '')
      : jobDeadlineUtc(date, time);
    expired = Boolean(boundary && Date.parse(boundary) <= Date.now());
  }

  function edit(name: 'deadline' | 'deadlineTime', value: string) {
    setTouched(true);
    if (name === 'deadline') setDate(value);
    else setTime(value);
    onEdit?.(name, value);
  }
  function clear() {
    edit('deadline', '');
    edit('deadlineTime', '');
    setEnabled(false);
  }

  return <fieldset className="min-w-0 space-y-2">
    <legend className="text-sm font-medium">Application deadline</legend>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!enabled} onChange={(event) => {
      if (event.target.checked) clear();
      else setEnabled(true);
    }} />No deadline</label>
    {enabled && <>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Application deadline date
          <Input name="deadline" type="date" required value={date} onChange={(event) => edit('deadline', event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">Application deadline time
          <Input name="deadlineTime" type="time" step="0.001" value={time} onChange={(event) => edit('deadlineTime', event.target.value)} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Asia/Kolkata (IST, UTC+05:30). Leave the time blank to close at the end of the day.</p>
      <Button type="button" size="sm" variant="outline" onClick={clear}>Clear deadline</Button>
    </>}
    {expired && <p role="status" className="text-sm text-destructive">
      {published ? 'This deadline has passed. The listing is unavailable to applicants after this deadline is saved.'
        : 'The deadline has passed. Set a future deadline or clear it before publishing. You can still save a draft.'}
    </p>}
  </fieldset>;
}
