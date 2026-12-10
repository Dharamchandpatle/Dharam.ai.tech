import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';

export const pdfAccept = '.pdf,application/pdf';

export function asPdfFile(file: File) {
  if (file.type === 'application/pdf') return file;
  if ((file.type === '' || file.type === 'application/octet-stream') && /\.pdf$/i.test(file.name)) {
    return new File([file], file.name, { type: 'application/pdf', lastModified: file.lastModified });
  }
  return null;
}

export function ImportPdfPreview({ file, page, onPage, onPageCount }: {
  file: File; page: number; onPage: (page: number) => void; onPageCount: (count: number) => void;
}) {
  const [document, setDocument] = useState<PDFDocumentProxy>();
  const [error, setError] = useState('');
  const [rendering, setRendering] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stopped = false;
    let task: PDFDocumentLoadingTask | undefined;
    setDocument(undefined);
    setError('');
    onPageCount(0);
    void (async () => {
      const [pdfjs, buffer] = await Promise.all([import('pdfjs-dist'), file.arrayBuffer()]);
      if (stopped) return;
      pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
      task = pdfjs.getDocument({
        data: new Uint8Array(buffer), isEvalSupported: false, enableXfa: false, stopAtErrors: true,
        disableAutoFetch: true, disableRange: true, disableStream: true, maxImageSize: 36_000_000,
        canvasMaxAreaInBytes: 32_000_000,
      });
      const pdf = await task.promise;
      if (stopped) return;
      setDocument(pdf);
      onPageCount(pdf.numPages);
    })().catch((error: Error) => {
      if (!stopped) setError(error.name === 'PasswordException' ? 'This PDF is password-protected. Choose an unlocked copy.' : 'This PDF cannot be previewed.');
    });
    return () => {
      stopped = true;
      void task?.destroy().catch(() => undefined);
    };
  }, [file, onPageCount]);
  const current = document ? Math.min(document.numPages, Math.max(page, 1)) : 1;
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !document) return;
    let stopped = false;
    let task: RenderTask | undefined;
    setRendering(true);
    setError('');
    void (async () => {
      const source = await document.getPage(current);
      if (stopped) return;
      const base = source.getViewport({ scale: 1 });
      const viewport = source.getViewport({ scale: Math.min(1.8, 1200 / base.width, 1800 / base.height) });
      surface.width = Math.ceil(viewport.width);
      surface.height = Math.ceil(viewport.height);
      // Render pixels only. No link, attachment, form, or scripting layers are mounted.
      task = source.render({ canvas: surface, viewport, annotationMode: 0 });
      await task.promise;
    })().catch(() => { if (!stopped) setError('This page cannot be rendered.'); })
      .finally(() => { if (!stopped) setRendering(false); });
    return () => { stopped = true; task?.cancel(); };
  }, [document, current]);

  return <div className="min-w-0 space-y-2" aria-label="PDF preview">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!document && !error && <p role="status" className="text-sm text-muted-foreground">Reading PDF pages…</p>}
    {document && <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={current === 1} onClick={() => onPage(current - 1)}>Previous page</Button>
        <span className="text-sm" role="status">Page {current} of {document.numPages}</span>
        <Button type="button" size="sm" variant="outline" disabled={current === document.numPages} onClick={() => onPage(current + 1)}>Next page</Button>
        <label className="flex items-center gap-1 text-sm">Go to page
          <Input key={current} className="h-8 w-20" type="number" min={1} max={document.numPages} placeholder={String(current)}
            onBlur={(event) => { if (event.target.value) onPage(Math.min(document.numPages, Math.max(1, Number(event.target.value)))); }}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />
        </label>
      </div>
      <div aria-busy={rendering} className="max-h-[65vh] overflow-auto rounded border border-border bg-muted">
        <canvas ref={canvas} aria-label={'PDF page ' + current} className="mx-auto block h-auto w-full bg-white" />
      </div>
    </>}
  </div>;
}
