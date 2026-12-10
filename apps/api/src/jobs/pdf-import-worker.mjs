import { Buffer } from 'node:buffer';
import { parentPort, workerData } from 'node:worker_threads';
import { URL } from 'node:url';
import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';

const pageKeys = new Set(['Type', 'Parent', 'Resources', 'Contents', 'MediaBox', 'CropBox', 'BleedBox', 'TrimBox',
  'ArtBox', 'Rotate', 'UserUnit', 'Group']);
const key = PDFName.of;

function encryptedTrailer(bytes) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tail = data.subarray(-4096).toString('latin1');
  const offset = Number(/startxref[ \r\n]+(\d+)[ \r\n]+%%EOF\s*$/.exec(tail)?.[1]);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= data.length) return false;
  const crossref = data.subarray(offset, offset + 1024).toString('latin1');
  const trailer = /^xref\b/.test(crossref)
    ? /\btrailer\s*<<([\s\S]*?)startxref\b/.exec(tail)?.[1]
    : /\bobj\b\s*<<([\s\S]*?)\bstream[\r\n]/.exec(crossref)?.[1];
  return Boolean(trailer && /\/Encrypt\s+(?:\d+\s+\d+\s+R\b|<<)/.test(trailer));
}

function pageLinks(page, localPage) {
  const links = new Set();
  const annotations = page.node.lookupMaybe(key('Annots'), PDFArray);
  for (let index = 0; annotations && index < Math.min(annotations.size(), 100); index++) {
    const annotation = annotations.lookupMaybe(index, PDFDict);
    if (annotation?.get(key('Subtype')) !== key('Link')) continue;
    const action = annotation.lookupMaybe(key('A'), PDFDict);
    if (action?.get(key('S')) !== key('URI')) continue;
    const value = action.lookupMaybe(key('URI'), PDFString, PDFHexString);
    const address = value?.decodeText();
    if (!address || address.length > 500 || !/^https?:\/\/[^\s\\]+$/i.test(address) || !URL.canParse(address)) continue;
    const url = new URL(address);
    if (!url.username && !url.password) links.add(address);
  }
  return [...links].slice(0, 20).map((url) => ({ localPage, url }));
}

async function processPdf() {
  const { bytes, maxPages, requestedRange, split } = workerData;
  if (encryptedTrailer(bytes)) return { error: 'encrypted' };
  const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
  const pages = pdf.getPages();
  if (pages.length > maxPages) return { error: 'pages' };
  if (!pages.length) return { error: 'empty' };
  const range = { start: requestedRange?.start ?? 1, end: requestedRange?.end ?? pages.length };
  if (range.start < 1 || range.start > range.end || range.end > pages.length) return { error: 'range' };
  const info = { pages: pages.length, range };
  if (!split) return { info };
  const allLinks = pages.map((page, index) => {
    try {
      return pageLinks(page, index + 1);
    } catch {
      return [];
    } finally {
      // Build a fresh document from page content only. Drop page actions, annotations and their interactive objects.
      for (const name of page.node.keys()) if (!pageKeys.has(name.decodeText())) page.node.delete(name);
    }
  });
  const chunks = [];
  let totalBytes = 0;
  for (let start = range.start; start <= range.end;) {
    const end = Math.min(range.end, start + 9);
    const indices = Array.from({ length: end - start + 1 }, (_, index) => start - 1 + index);
    const chunk = { range: { start, end }, links: allLinks.slice(start - 1, end).flat()
      .map(({ localPage, url }) => ({ localPage: localPage - start + 1, url })).slice(0, 50) };
    try {
      const output = await PDFDocument.create({ updateMetadata: false });
      for (const page of await output.copyPages(pdf, indices)) output.addPage(page);
      const data = await output.save({ addDefaultPage: false });
      if (data.byteLength <= 14_000_000 && totalBytes + data.byteLength <= 36_000_000) {
        chunk.bytes = data;
        totalBytes += data.byteLength;
      }
    } catch {
      // A damaged range can still leave other pages usable.
    }
    chunks.push(chunk);
    if (end === range.end) break;
    start = end; // Keep one context page between adjacent ranges.
  }
  return { info, chunks };
}

try {
  const result = await processPdf();
  parentPort.postMessage(result, result.chunks?.flatMap(({ bytes }) => bytes ? [bytes.buffer] : []) ?? []);
} catch (error) {
  const encrypted = error instanceof EncryptedPDFError || (error instanceof Error && error.message.startsWith('Input document to `PDFDocument.load` is encrypted.'));
  parentPort.postMessage({ error: encrypted ? 'encrypted' : 'corrupt' });
}
