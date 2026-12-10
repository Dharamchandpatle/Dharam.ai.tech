import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { z } from 'zod';
import { AiExtractionCache } from '../../models/ai-usage.model';
import { ApiError } from '../../utils/api-error';
import { withRequestLeases } from '../request-lease.service';
import type { AiSource } from './provider';

// Bump when grounding rules or source interpretation change. Request instructions and JSON schema are also hashed.
const extractionVersion = 2;
const busyMessage = 'An identical extraction is still processing.';
const hashBytes = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function normalizeImportText(text: string) {
  return text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\t ]+$/gm, '').trim();
}

export function extractionKey(owner: string, model: string, operation: string, source: AiSource, schema: unknown, instructions: string) {
  const input = source.kind === 'text' || source.kind === 'url' ? { ...source, text: normalizeImportText(source.text) }
    : source.kind === 'image_set' ? { kind: source.kind, images: source.images.map(({ bytes, mimeType }) => [mimeType, hashBytes(bytes)]) }
      : { ...source, bytes: hashBytes(source.bytes) };
  return createHash('sha256').update(JSON.stringify([extractionVersion, owner, model, operation, input, schema, instructions])).digest('hex');
}

export async function cachedExtraction<T, R extends { data: T }>({ owner, key, schema, eligible, refresh, signal, ttlMs, waitMs, run }: {
  owner: string; key: string; schema: z.ZodType<T>; eligible: (data: T) => boolean; refresh?: boolean;
  signal?: AbortSignal; ttlMs: number; waitMs: number; run: () => Promise<R>;
}) {
  const read = async () => {
    if (refresh) return;
    const row = await AiExtractionCache.findOne({ _id: key, owner, expiresAt: { $gt: new Date() } }).maxTimeMS(2000).lean();
    const parsed = row && schema.safeParse(row.payload);
    if (parsed && parsed.success && eligible(parsed.data)) return { data: parsed.data, cacheHit: true as const };
  };
  const waitUntil = Date.now() + waitMs;
  for (;;) {
    signal?.throwIfAborted();
    const hit = await read();
    if (hit) return hit;
    try {
      return await withRequestLeases('ai.import.extraction', [key], async () => {
        const concurrent = await read();
        if (concurrent) return concurrent;
        const output = await run();
        if (!signal?.aborted && eligible(output.data) && JSON.stringify(output.data).length <= 240_000) {
          await AiExtractionCache.updateOne({ _id: key, owner }, {
            $set: { payload: output.data, expiresAt: new Date(Date.now() + ttlMs) },
          }, { upsert: true, maxTimeMS: 2000 }).catch(() => undefined);
        }
        return { ...output, cacheHit: false as const };
      }, busyMessage);
    } catch (error) {
      if (!(error instanceof ApiError) || error.message !== busyMessage || Date.now() >= waitUntil) throw error;
      await delay(300 + Math.floor(Math.random() * 300), undefined, { signal });
    }
  }
}
