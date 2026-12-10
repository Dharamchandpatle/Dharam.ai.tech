import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { FileState, GoogleGenAI } from '@google/genai';
import { logger } from '../../config/logger';
import { AiPdfRemoteFile } from '../../models/ai-pdf-remote-file.model';
import { providerTimeout } from './provider';

type Files = GoogleGenAI['files'];
const generatedName = /^files\/jobsetu-pdf-[a-f0-9]{24}$/;

async function deleteFile(files: Files, name: string) {
  try {
    await files.delete({ name, config: { abortSignal: AbortSignal.timeout(3000), httpOptions: { timeout: 3000 } } });
  } catch (error) {
    if ((error as { status?: number }).status !== 404) {
      await AiPdfRemoteFile.updateOne({ _id: name }, { $set: { deleteAfter: new Date(Date.now() + 60_000) } });
      return;
    }
  }
  await AiPdfRemoteFile.deleteOne({ _id: name });
}

export async function withGeminiPdfFile<T>(files: Files, bytes: Buffer, signal: AbortSignal, generate: (uri: string) => Promise<T>) {
  // Pre-register the client-chosen resource name so cancellation or a worker crash can still be cleaned up.
  const name = 'files/jobsetu-pdf-' + randomBytes(12).toString('hex');
  const now = Date.now();
  await AiPdfRemoteFile.create({ _id: name, deleteAfter: new Date(now + 5 * 60_000), expiresAt: new Date(now + 49 * 60 * 60_000) });
  let uploaded = false;
  try {
    signal.throwIfAborted();
    let file = await files.upload({
      file: new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }),
      config: { name, mimeType: 'application/pdf' },
    });
    if (file.name !== name) throw { status: 502 };
    uploaded = true;
    signal.throwIfAborted();
    for (let poll = 0; file.state === FileState.PROCESSING && poll < 9; poll++) {
      await delay(Math.min(300 * (poll + 1), 1250), undefined, { signal });
      file = await files.get({ name, config: { abortSignal: signal, httpOptions: { timeout: 4000 } } });
    }
    if (file.state === FileState.PROCESSING) throw providerTimeout();
    if (file.state !== FileState.ACTIVE || !file.uri || !URL.canParse(file.uri)) throw { status: 400 };
    signal.throwIfAborted();
    const uri = new URL(file.uri);
    if (uri.origin !== 'https://generativelanguage.googleapis.com' || !uri.pathname.endsWith('/' + name)) throw { status: 502 };
    return await generate(uri.href);
  } finally {
    // An aborted upload may still finish remotely. Leave its reserved name for the delayed sweep.
    if (uploaded) await deleteFile(files, name).catch(() => logger.warn('Could not record Gemini PDF cleanup'));
  }
}

export async function sweepGeminiPdfFiles(apiKey: string) {
  const due = await AiPdfRemoteFile.find({ deleteAfter: { $lte: new Date() } }).select('_id').limit(5).lean();
  if (!due.length) return;
  const { files } = new GoogleGenAI({ apiKey, vertexai: false, httpOptions: { retryOptions: { attempts: 1 } } });
  await Promise.all(due.map(({ _id }) => generatedName.test(_id) ? deleteFile(files, _id) : undefined));
}
