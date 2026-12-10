import type { AiImportItem, AiImportPdfNote, AiImportPdfTable, AiImportSession } from '@jobsetu/shared';
import { useState, type ReactNode } from 'react';
import { imageJobProposal } from '@/components/admin/image-import-fields';
import { asPdfFile, ImportPdfPreview, pdfAccept } from '@/components/admin/import-pdf-preview';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import CreateJobPage, { type SavedJob } from '@/pages/admin/create-job-page';

export function PdfReviewDetails({ notes = [], tables = [], onPage }: {
  notes?: AiImportPdfNote[]; tables?: AiImportPdfTable[]; onPage: (page: number) => void;
}) {
  return <div className="min-w-0 space-y-3 text-sm">
    {notes.length > 0 && <details className="rounded-md border border-border p-3">
      <summary className="cursor-pointer font-medium">Additional source details ({notes.length})</summary>
      <ul className="mt-2 space-y-3">{notes.map((note, index) => <li key={index} className="break-words">
        <strong>{note.label}</strong> · <button className="text-primary underline" type="button" onClick={() => onPage(note.page)}>Page {note.page}</button>
        <p className="whitespace-pre-wrap">{note.value}</p>
        {note.quote !== note.value && <blockquote className="text-muted-foreground">{note.quote}</blockquote>}
      </li>)}</ul>
    </details>}
    {tables.map((table, index) => <details key={index} className="min-w-0 rounded-md border border-border p-3">
      <summary className="cursor-pointer break-words font-medium">{table.title} ({table.rows.length} rows)</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="min-w-full border-collapse text-left">
          <thead><tr className="border-b border-border">
            {table.columns.map((column, at) => <th key={at} className="px-2 py-1.5" scope="col">{column}</th>)}
            <th className="px-2 py-1.5" scope="col">Source</th>
          </tr></thead>
          <tbody>{table.rows.map((row, at) => <tr key={at} className="border-b border-border">
            {row.cells.map((cell, cellIndex) => <td key={cellIndex} className="whitespace-pre-wrap px-2 py-1.5">{cell}</td>)}
            <td className="min-w-20 px-2 py-1.5">
              <button className="text-primary underline" type="button" onClick={() => onPage(row.page)}>Page {row.page}</button>
              <details><summary className="cursor-pointer text-xs">Quote</summary><p className="min-w-28">{row.quote}</p></details>
            </td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>)}
  </div>;
}

export function PdfImportReview({ session, file, onFile, renderEvidence }: {
  session: AiImportSession; file?: File; onFile: (file: File) => void;
  renderEvidence: (item: AiImportItem, index: number, selectPage: (page: number) => void) => ReactNode;
}) {
  const { can } = useAdminPerms();
  const [page, setPage] = useState(session.pdf?.range.start ?? 1);
  const [pageCount, setPageCount] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [active, setActive] = useState<number>();
  const [saved, setSaved] = useState<Record<number, SavedJob>>({});
  const [fileError, setFileError] = useState('');
  const items = session.items ?? [];
  const index = active !== undefined && selected.includes(active) ? active : selected[0];
  const item = index === undefined ? undefined : items[index];
  const reviewJobs = session.options.target === 'job' && can('job:create');

  function changeActive(index: number) {
    setActive(index);
    const firstEvidence = items[index]?.evidence.find((entry) => entry.page);
    if (firstEvidence?.page) setPage(firstEvidence.page);
  }
  return <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)]">
    <Card className="min-w-0 space-y-3 p-4 lg:sticky lg:top-3">
      <h2 className="font-semibold">Source PDF</h2>
      {session.pdf && <p className="text-sm text-muted-foreground">{session.pdf.pages} pages · Selected {session.pdf.range.start}–{session.pdf.range.end}</p>}
      {file ? <ImportPdfPreview file={file} page={page} onPage={setPage} onPageCount={setPageCount} /> : <>
        <p className="text-sm text-muted-foreground">Select the original PDF to reopen the local preview.</p>
        <Input type="file" accept={pdfAccept} aria-label="Restore PDF preview" onChange={(event) => {
          const original = event.target.files?.[0];
          if (!original) return;
          const pdf = asPdfFile(original);
          setFileError(pdf ? '' : 'Choose a PDF file.');
          if (pdf) onFile(pdf);
        }} />
      </>}
      {fileError && <p className="text-sm text-destructive" role="alert">{fileError}</p>}
      {pageCount > 0 && session.pdf && pageCount !== session.pdf.pages && <p role="alert" className="text-sm text-destructive">
        The selected PDF has a different page count from the imported document.
      </p>}
    </Card>
    <div className="min-w-0 space-y-4">
      {(session.pdfNotes?.length || session.pdfTables?.length) ? <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Document details to review for applicability</h2>
        <PdfReviewDetails notes={session.pdfNotes} tables={session.pdfTables} onPage={setPage} />
      </Card> : null}
      {reviewJobs && items.length > 0 && <>
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Select jobs to import ({items.length})</h2>
            <Button type="button" size="sm" variant="outline" onClick={() => setSelected(selected.length === items.length ? [] : items.map((_, index) => index))}>
              {selected.length === items.length ? 'Clear selection' : 'Select all jobs'}
            </Button>
          </div>
          <ul className="space-y-2">{items.map((entry, position) => <li key={position} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={selected.includes(position)} onChange={(event) => {
                setSelected(event.target.checked ? [...selected, position] : selected.filter((entry) => entry !== position));
                if (event.target.checked) changeActive(position);
              }} />
              <span>
                {String(entry.fields.title ?? 'Job ' + (position + 1))}
                {entry.fields.referenceNumber && ' · ' + entry.fields.referenceNumber}
                <span className="block text-xs text-muted-foreground">
                  {saved[position] ? 'Saved job' : [
                    entry.missingRequiredFields?.length ? entry.missingRequiredFields.length + ' required fields missing' : '',
                    entry.ambiguousFields.length ? entry.ambiguousFields.length + ' ambiguous' : '',
                    entry.duplicateWarnings.length ? entry.duplicateWarnings.length + ' duplicate warnings' : '',
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
            </label>
            {selected.includes(position) && <Button type="button" size="sm" variant={index === position ? 'default' : 'outline'}
              onClick={() => changeActive(position)}>Review job {position + 1}</Button>}
          </li>)}</ul>
        </Card>
        {item && index !== undefined && <>
          <Card className="min-w-0 space-y-3 p-4">
            {renderEvidence(item, index, setPage)}
            <PdfReviewDetails notes={item.pdfNotes} tables={item.pdfTables} onPage={setPage} />
          </Card>
          <CreateJobPage key={index} imageReview={{
            proposal: imageJobProposal(item, true), recruitment: true, saved: saved[index],
            onSaved: (job) => setSaved((current) => ({ ...current, [index]: job })),
          }} />
        </>}
      </>}
      {!reviewJobs && items.map((item, index) => <Card key={index} className="min-w-0 space-y-3 p-4">
        {renderEvidence(item, index, setPage)}
        <PdfReviewDetails notes={item.pdfNotes} tables={item.pdfTables} onPage={setPage} />
      </Card>)}
    </div>
  </div>;
}
