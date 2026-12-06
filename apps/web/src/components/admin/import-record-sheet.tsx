import { useMutation, useQueryClient } from '@tanstack/react-query';
import { COMPANY_TYPES, LOCATION_TYPES, companyCreateSchema, locationAdminSchema, type CompanyDTO } from '@jobsetu/shared';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { ApiRequestError } from '@/services/api-client';
import { adminCatalogService } from '@/services/admin-catalog.service';
import { workspaceService as api } from '@/services/admin-workspace.service';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { MutationFeedback, humanize } from './admin-data';
import type { JobCatalog, JobCatalogChoice } from './job-catalog-picker';

export const recordKinds = {
  companies: { label: 'company', permission: 'company:manage', maxName: 120 },
  categories: { label: 'category', permission: 'category:create', maxName: 80 },
  skills: { label: 'skill', permission: 'skill:create', maxName: 60 },
  locations: { label: 'location', permission: 'location:create', maxName: 80 },
};

export interface ImportRecord {
  entity: JobCatalog;
  name: string;
  state?: string | null;
  country?: string | null;
}

export function ImportRecordSheet({ record, onClose, onCreated }: {
  record: ImportRecord;
  onClose: () => void;
  onCreated: (choice: JobCatalogChoice) => void;
}) {
  const { entity } = record;
  const kind = recordKinds[entity];
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: async (data: FormData): Promise<JobCatalogChoice> => {
      if (!can(kind.permission) || !data.has('confirmed')) throw new Error('Confirm the record before creating it.');
      const value = (name: string) => String(data.get(name) ?? '').trim();
      const body = { name: value('name') };
      if (entity === 'companies') {
        return api.write<CompanyDTO>('/companies', 'POST', companyCreateSchema.parse({
          ...body, type: value('type'), ...(data.has('confirmNotDuplicate') && { confirmNotDuplicate: true }),
        }));
      }
      if (entity === 'locations') {
        const location = locationAdminSchema.parse({ ...body, country: value('country'), state: value('state') || null, type: value('type') });
        return adminCatalogService.create(entity, location);
      }
      return adminCatalogService.create(entity, body);
    },
    onSuccess: (choice) => {
      onCreated(choice);
      void qc.invalidateQueries({ queryKey: ['admin', 'job-picker', entity] });
      void qc.invalidateQueries({ queryKey: entity === 'companies' ? ['admin', 'company-directory'] : ['admin', 'taxonomy', entity] });
    },
  });
  return <Sheet open onOpenChange={(open) => { if (!open && !create.isPending) onClose(); }}>
    <SheetContent side="right" title={'Create ' + kind.label} className="admin-workspace text-foreground">
      {can(kind.permission) && <form className="space-y-4 p-4" onSubmit={(event) => {
        event.preventDefault();
        if (!create.isPending) create.mutate(new FormData(event.currentTarget));
      }}>
        <p className="text-sm text-muted-foreground">Review the suggested details. This saves a reusable record in the catalog.</p>
        <label className="grid gap-1.5 text-sm font-medium">Name<Input name="name" defaultValue={record.name} minLength={2} maxLength={kind.maxName} required /></label>
        {entity === 'companies' && <label className="grid gap-1.5 text-sm font-medium">Company type
          <Select name="type" defaultValue="private">{COMPANY_TYPES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</Select>
        </label>}
        {entity === 'locations' && <>
          <label className="grid gap-1.5 text-sm font-medium">Location type
            <Select name="type" defaultValue="city">{LOCATION_TYPES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</Select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">State<Input name="state" defaultValue={record.state ?? ''} maxLength={80} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Country<Input name="country" defaultValue={record.country ?? 'India'} minLength={2} maxLength={60} required /></label>
        </>}
        <label className="flex items-start gap-2 text-sm"><input name="confirmed" type="checkbox" required />Confirm creation of this catalog record</label>
        {entity === 'companies' && create.error instanceof ApiRequestError && create.error.status === 409 &&
          <label className="flex items-start gap-2 text-sm"><input name="confirmNotDuplicate" type="checkbox" />I checked the matches and this is a different company</label>}
        <MutationFeedback error={create.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Create and select'}</Button>
          <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
        </div>
      </form>}
    </SheetContent>
  </Sheet>;
}
