import { AI_IMPORT_IMAGE_MIME_TYPES } from '@jobsetu/shared';
import { ImagePlusIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export const imageAccept = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';

export function importImageFile(file: File) {
  if (AI_IMPORT_IMAGE_MIME_TYPES.some((mime) => mime === file.type)) return file;
  if (file.type && file.type !== 'application/octet-stream') return null;
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  const mimeType = extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp'
    : extension === 'jpeg' || extension === 'jpg' ? 'image/jpeg' : null;
  return mimeType ? new File([file], file.name, { type: mimeType, lastModified: file.lastModified }) : null;
}

export function LocalImportImage({ file, alt, className, width }: { file: File; alt: string; className?: string; width?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img src={url} alt={alt} className={className} style={width ? { width } : undefined} draggable={false} /> : null;
}

export function ImportImagePicker({ files, maxCount, maxBytes, maxBatchBytes, disabled, onFiles, onError }: {
  files: File[];
  maxCount: number;
  maxBytes: number;
  maxBatchBytes: number;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(0);
  const [zoom, setZoom] = useState('100');
  const [dragging, setDragging] = useState(false);
  const index = Math.min(focused, files.length - 1);
  function add(incoming: File[]) {
    if (disabled || !incoming.length) return;
    const newFiles = incoming.map(importImageFile);
    if (newFiles.some((file) => !file)) return onError('Choose PNG, JPEG or WebP images.');
    const next = [...files, ...(newFiles as File[])];
    if (next.length > maxCount) return onError('Choose up to ' + maxCount + ' images in one import.');
    if (next.some(({ size }) => !size || size > maxBytes) || next.reduce((total, { size }) => total + size, 0) > maxBatchBytes) {
      return onError('The image or combined upload exceeds the size limit.');
    }
    setFocused(files.length);
    setZoom('100');
    onFiles(next);
  }
  function move(from: number, to: number) {
    const next = [...files];
    [next[to], next[from]] = [next[from]!, next[to]!];
    setFocused(to);
    onFiles(next);
  }
  return <div className="space-y-3">
    <div role="region" tabIndex={0} aria-label="Screenshot upload and paste area"
      className={'grid place-items-center gap-2 rounded-lg border border-dashed p-5 text-center text-sm focus-visible:outline-2 focus-visible:outline-ring ' + (dragging ? 'bg-muted' : '')}
      onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        add(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const images = Array.from(event.clipboardData.items).flatMap((item) => {
          const file = item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() : null;
          return file ? [file] : [];
        });
        if (!images.length) images.push(...Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/')));
        if (!images.length) return;
        event.preventDefault();
        add(images);
      }}>
      <ImagePlusIcon className="size-5 text-muted-foreground" aria-hidden="true" />
      <p>Drop screenshots here or paste from your clipboard.</p>
      <p className="text-xs text-muted-foreground">PNG, JPEG or WebP · {maxCount} images · {maxBytes / 1_000_000} MB each</p>
      <input ref={input} className="sr-only" tabIndex={-1} aria-label="Choose screenshots" type="file" accept={imageAccept}
        multiple disabled={disabled} onChange={(event) => { event.stopPropagation(); add(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>Choose images</Button>
    </div>
    {!!files.length && <>
      <ul className="space-y-2" aria-label="Screenshots in upload order">{files.map((file, position) => <li key={position}
        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-2 py-1 text-xs">
        <button type="button" aria-pressed={position === index} className="min-w-0 break-all text-left font-medium hover:underline"
          onClick={() => { setFocused(position); setZoom('100'); }}>Image {position + 1} · {file.name || 'Clipboard screenshot'}</button>
        <div className="flex flex-wrap gap-1">
          <Button type="button" size="sm" variant="ghost" aria-label={'Move image ' + (position + 1) + ' earlier'} disabled={disabled || position === 0}
            onClick={() => move(position, position - 1)}>↑</Button>
          <Button type="button" size="sm" variant="ghost" aria-label={'Move image ' + (position + 1) + ' later'} disabled={disabled || position === files.length - 1}
            onClick={() => move(position, position + 1)}>↓</Button>
          <Button type="button" size="sm" variant="ghost" aria-label={'Remove image ' + (position + 1)} disabled={disabled}
            onClick={() => onFiles(files.filter((_, at) => position !== at))}>Remove</Button>
        </div>
      </li>)}</ul>
      {files[index] && <ImportImageViewer file={files[index]} index={index} zoom={zoom} onZoom={setZoom} />}
    </>}
  </div>;
}

export function ImportImageViewer({ file, index, zoom, onZoom }: { file: File; index: number; zoom: string; onZoom: (zoom: string) => void }) {
  return <div className="space-y-2">
    <label className="flex items-center justify-between gap-2 text-sm font-medium">Image {index + 1} zoom
      <select className="rounded-md border border-border bg-background p-1.5" value={zoom} onChange={(event) => onZoom(event.target.value)}>
        {['100', '150', '200', '300'].map((amount) => <option key={amount} value={amount}>{amount}%</option>)}
      </select>
    </label>
    <div className="max-h-[60vh] overflow-auto rounded-lg border border-border bg-muted">
      <LocalImportImage file={file} alt={'Source screenshot ' + (index + 1)} className="block max-w-none" width={zoom + '%'} />
    </div>
  </div>;
}
