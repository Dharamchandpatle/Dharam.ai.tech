import { createReadStream, type Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { BackupInventory } from '@jobsetu/shared';
import { ApiError } from '../utils/api-error';

const ARCHIVE = /^jobsetu-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.archive\.gz$/;
const MAX_VERIFY_COMPRESSED = 128 * 1024 * 1024;
const MAX_VERIFY_EXPANDED = 512 * 1024 * 1024;

export async function backupInventory(directory: string | undefined): Promise<BackupInventory> {
  const limits = { limit: 50, verifyMaxBytes: MAX_VERIFY_COMPRESSED };
  if (!directory || !isAbsolute(directory)) return { status: 'unconfigured' as const, archives: [], ...limits };
  let entries: Dirent[];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return { status: 'unavailable' as const, archives: [], ...limits };
  }
  const names = entries.filter((entry) => entry.isFile() && ARCHIVE.test(entry.name)).map((entry) => entry.name).sort().reverse();
  const rows = await Promise.all(names.slice(0, limits.limit).map(async (name) => {
    const stats = await lstat(join(directory, name)).catch(() => null);
    return stats?.isFile() && stats.size > 0 ? { name, bytes: stats.size, modifiedAt: stats.mtime.toISOString() } : null;
  }));
  return { status: 'ready' as const, archives: rows.filter((row) => row !== null), ...limits };
}

export async function verifyBackupArchive(directory: string | undefined, name: string) {
  if (!directory || !isAbsolute(directory) || !ARCHIVE.test(name)) throw ApiError.notFound('Backup archive');
  const path = join(directory, name);
  const stats = await lstat(path).catch(() => null);
  if (!stats?.isFile() || !stats.size) throw ApiError.notFound('Backup archive');
  if (stats.size > MAX_VERIFY_COMPRESSED) throw ApiError.badRequest('This archive exceeds the console verification limit.');
  let expanded = 0;
  try {
    await pipeline(createReadStream(path), createGunzip(), new Writable({
      write(chunk: Buffer, _encoding, callback) {
        expanded += chunk.length;
        callback(expanded <= MAX_VERIFY_EXPANDED ? null : new Error('Expanded size limit exceeded'));
      },
    }), { signal: AbortSignal.timeout(20_000) });
    return { valid: expanded > 0 };
  } catch {
    return { valid: false };
  }
}
