import { zodResolver } from '@hookform/resolvers/zod';
import { APPLICATION_STATUS_LABELS, APPLICATION_STATUSES, type ApplicationDTO } from '@jobsetu/shared';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormAlert } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { fieldAria, FormField } from '@/components/ui/form-field';
import { applyServerErrors } from '@/lib/form-errors';

const today = () => new Date().toISOString().slice(0, 10);

/** Form-level schema (string inputs); the API re-validates with the shared schema. */
const schema = z.object({
  jobTitle: z.string().trim().min(2, 'Enter the job title').max(150),
  companyName: z.string().trim().min(1, 'Enter the company').max(120),
  location: z.string().trim().max(120),
  applicationUrl: z.string().trim().max(2048).refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Enter a full link starting with http:// or https://'),
  appliedAt: z.string().refine((v) => v === '' || v <= today(), 'Date cannot be in the future'),
  status: z.enum(APPLICATION_STATUSES),
  notes: z.string().max(5000),
});
export type ApplicationFormValues = z.infer<typeof schema>;
const FIELDS = ['jobTitle', 'companyName', 'location', 'applicationUrl', 'appliedAt', 'status', 'notes'] as const;

export function ApplicationForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: ApplicationDTO;
  onSubmit: (values: { jobTitle: string; companyName: string; location: string | null; applicationUrl: string | null; appliedAt: string | null; status: ApplicationFormValues['status']; notes: string | null }) => Promise<unknown>;
  onCancel: () => void;
}) {
  const form = useForm<ApplicationFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      jobTitle: initial?.jobTitle ?? '',
      companyName: initial?.companyName ?? '',
      location: initial?.location ?? '',
      applicationUrl: initial?.applicationUrl ?? '',
      appliedAt: initial?.appliedAt?.slice(0, 10) ?? '',
      status: initial?.status ?? 'applied',
      notes: initial?.notes ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    try {
      await onSubmit({
        jobTitle: v.jobTitle,
        companyName: v.companyName,
        location: v.location || null,
        applicationUrl: v.applicationUrl || null,
        appliedAt: v.appliedAt || null,
        status: v.status,
        notes: v.notes || null,
      });
    } catch (err) {
      applyServerErrors(err, form.setError, FIELDS);
    }
  });

  const e = (k: keyof ApplicationFormValues) => errors[k]?.message;
  return (
    <form onSubmit={submit} noValidate className="space-y-4 p-4">
      <FormAlert message={errors.root?.server?.message} />
      <FormField id="jobTitle" label="Job title" error={e('jobTitle')}>
        <Input {...form.register('jobTitle')} {...fieldAria('jobTitle', e('jobTitle'))} />
      </FormField>
      <FormField id="companyName" label="Company" error={e('companyName')}>
        <Input {...form.register('companyName')} {...fieldAria('companyName', e('companyName'))} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="status" label="Status" error={e('status')}>
          <Select {...form.register('status')} {...fieldAria('status', e('status'))}>
            {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_STATUS_LABELS[s]}</option>)}
          </Select>
        </FormField>
        <FormField id="appliedAt" label="Application date" error={e('appliedAt')}>
          <Input type="date" max={today()} {...form.register('appliedAt')} {...fieldAria('appliedAt', e('appliedAt'))} />
        </FormField>
      </div>
      <FormField id="location" label="Location (optional)" error={e('location')}>
        <Input {...form.register('location')} {...fieldAria('location', e('location'))} />
      </FormField>
      <FormField id="applicationUrl" label="Application link (optional)" error={e('applicationUrl')}>
        <Input type="url" inputMode="url" placeholder="https://" {...form.register('applicationUrl')} {...fieldAria('applicationUrl', e('applicationUrl'))} />
      </FormField>
      <FormField id="notes" label="Personal notes (optional)" error={e('notes')} hint="Only you can see these.">
        <Textarea maxLength={5000} {...form.register('notes')} {...fieldAria('notes', e('notes'), 'Only you can see these.')} />
      </FormField>
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : initial ? 'Save changes' : 'Add application'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
