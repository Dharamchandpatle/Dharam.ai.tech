import type { AiImportCompanyDraft, AiImportItem, AiImportSession } from '@jobsetu/shared';
import { useState, type ReactNode } from 'react';
import { CompanyForm } from '@/components/admin/company-form';
import type { ManagedCompany } from '@/components/admin/company-form-fields';
import { imageCompanyProposal, imageJobProposal } from '@/components/admin/image-import-fields';
import { imageAccept, importImageFile, ImportImageViewer } from '@/components/admin/import-image-picker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import CreateJobPage, { type SavedJob } from '@/pages/admin/create-job-page';

export function ImageImportReview({ session, files, onFiles, renderEvidence, saveCompanyDraft, sourcePanel, renderArticle }: {
  session: AiImportSession;
  files: File[];
  onFiles: (files: File[]) => void;
  renderEvidence: (item: AiImportItem, index: number, selectImage: (imageIndex: number) => void) => ReactNode;
  saveCompanyDraft: (index: number, draft: AiImportCompanyDraft) => Promise<void>;
  sourcePanel?: ReactNode;
  renderArticle?: (item: AiImportItem, index: number) => ReactNode;
}) {
  const { can } = useAdminPerms();
  const [selected, setSelected] = useState(0);
  const [imageIndex, setImageIndex] = useState(0);
  const [zoom, setZoom] = useState('100');
  const [fileError, setFileError] = useState('');
  const [savedJobs, setSavedJobs] = useState<Record<number, SavedJob>>({});
  const [savedCompanies, setSavedCompanies] = useState<Record<number, Pick<ManagedCompany, 'id' | 'slug'>>>({});
  const item = session.items?.[selected];
  function chooseImage(position: number) {
    setImageIndex(position - 1);
    setZoom('100');
  }
  return <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)]">
    <Card className="min-w-0 space-y-3 p-4 lg:sticky lg:top-3">
      {sourcePanel ?? <>
      <h2 className="font-semibold">Source screenshots</h2>
      {files.length ? <>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose source image">
          {files.map((_, position) => <Button key={position} type="button" size="sm" variant={imageIndex === position ? 'default' : 'outline'}
            aria-pressed={imageIndex === position} onClick={() => chooseImage(position + 1)}>Image {position + 1}</Button>)}
        </div>
        {files[imageIndex] && <ImportImageViewer file={files[imageIndex]} index={imageIndex} zoom={zoom} onZoom={setZoom} />}
      </> : <>
        <p className="text-sm text-muted-foreground">Select the {session.imageCount === 1 ? 'original image' : 'original images in upload order'} to view locally.</p>
        <Input type="file" accept={imageAccept} multiple aria-label="Restore source screenshot previews" onChange={(event) => {
          const images = Array.from(event.target.files ?? []).map(importImageFile);
          if (images.length !== session.imageCount || images.some((file) => !file)) {
            setFileError('Select ' + session.imageCount + ' original PNG, JPEG or WebP images.');
            return;
          }
          setFileError('');
          onFiles(images as File[]);
        }} />
        {fileError && <p className="text-sm text-destructive" role="alert">{fileError}</p>}
      </>}
      </>}
    </Card>
    <div className="min-w-0 space-y-4">
      {item && <>
        <Card className="min-w-0 space-y-3 p-4">
          {session.items && session.items.length > 1 && <label className="grid gap-1 text-sm font-medium">Item to review
            <Select value={String(selected)} onChange={(event) => {
              const index = Number(event.target.value);
              setSelected(index);
              chooseImage(session.items?.[index]?.evidence[0]?.imageIndex ?? 1);
            }}>
              {session.items.map((entry, index) => <option key={index} value={index}>
                {String(entry.fields.title ?? entry.fields.name ?? 'Item ' + (index + 1))}
              </option>)}
            </Select>
          </label>}
          {renderEvidence(item, selected, chooseImage)}
        </Card>
        {session.options.target === 'job' && can('job:create') && <CreateJobPage key={'job-' + selected} imageReview={{
          proposal: imageJobProposal(item), saved: savedJobs[selected],
          onSaved: (job) => setSavedJobs((current) => ({ ...current, [selected]: job })),
        }} />}
        {session.options.target === 'company' && can('company:manage') && <CompanyForm key={'company-' + selected} imageReview={{
          proposal: imageCompanyProposal(item), saved: savedCompanies[selected],
          saveDraft: (draft) => saveCompanyDraft(selected, draft),
          onSaved: (company) => setSavedCompanies((current) => ({ ...current, [selected]: company })),
        }} />}
        {session.options.target === 'hiring_update' && can('article:create') && renderArticle?.(item, selected)}
      </>}
    </div>
  </div>;
}
