import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { ERROR_CODES, type AiImportPdfRange, type AiImportPdfSource } from '@jobsetu/shared';
import { ApiError } from '../../utils/api-error';

export interface PdfChunk {
  range: AiImportPdfRange;
  links: { localPage: number; url: string }[];
  bytes?: Uint8Array;
}

type PdfResponse = { error: 'pages' | 'empty' | 'range' | 'encrypted' | 'corrupt' }
  | { info: AiImportPdfSource; chunks?: PdfChunk[] };
const builtWorker = new URL('./pdf-import-worker.js', import.meta.url);
const workerFile = existsSync(builtWorker) ? builtWorker : new URL('../../jobs/pdf-import-worker.mjs', import.meta.url);
let running = 0;

export function validatePdfSignature(bytes: Buffer) {
  if (!/^%PDF-[12]\.[0-9]/.test(bytes.toString('ascii', 0, 8))
    || !/%%EOF\s*$/.test(bytes.toString('latin1', Math.max(0, bytes.length - 1024)))) {
    throw ApiError.badRequest('The file is corrupt or does not have a valid PDF signature.');
  }
}

export async function inspectImportPdf(bytes: Buffer, maxPages: number, requestedRange?: Partial<AiImportPdfRange>,
  split = false, externalSignal?: AbortSignal) {
  validatePdfSignature(bytes);
  if (running >= 2) throw new ApiError(429, ERROR_CODES.RATE_LIMITED, 'PDF validation is busy. Try again shortly.');
  const signal = AbortSignal.any([AbortSignal.timeout(split ? 30_000 : 12_000), ...(externalSignal ? [externalSignal] : [])]);
  signal.throwIfAborted();
  running++;
  try {
    const copy = Uint8Array.from(bytes);
    const worker = new Worker(workerFile, {
      workerData: { bytes: copy, maxPages, split,
        requestedRange: requestedRange ? { start: requestedRange.start, end: requestedRange.end } : undefined },
      transferList: [copy.buffer], resourceLimits: { maxOldGenerationSizeMb: 160, maxYoungGenerationSizeMb: 24, stackSizeMb: 4 },
    });
    const cancel = () => { void worker.terminate(); };
    const result = await new Promise<PdfResponse>((resolve, reject) => {
      signal.addEventListener('abort', cancel, { once: true });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => reject(new Error('PDF worker exited with code ' + code)));
    }).finally(async () => {
      signal.removeEventListener('abort', cancel);
      await worker.terminate();
    });
    if ('info' in result) return result;
    if (result.error === 'pages') throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'PDF exceeds the ' + maxPages + '-page limit.');
    if (result.error === 'encrypted') throw ApiError.badRequest('This PDF is password-protected or encrypted. Upload an unlocked copy.');
    if (result.error === 'range') throw ApiError.badRequest('The selected page range is outside the PDF.');
    if (result.error === 'empty') throw ApiError.badRequest('The PDF has no pages.');
    throw ApiError.badRequest('The PDF is corrupt or could not be parsed.');
  } catch (error) {
    externalSignal?.throwIfAborted();
    if (error instanceof ApiError) throw error;
    if (signal.aborted) throw new ApiError(504, ERROR_CODES.AI_TIMEOUT, 'PDF validation or page splitting timed out.');
    throw ApiError.badRequest('The PDF is corrupt or could not be parsed within the processing limits.');
  } finally {
    running--;
  }
}
