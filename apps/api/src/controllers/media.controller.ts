import { MEDIA_MAX_BYTES, MEDIA_TYPES, objectIdSchema, paginationQuerySchema, type MediaAssetDTO } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MediaAsset } from '../models';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { buildPagination, skipFor } from '../utils/pagination';
import { findMediaReferences } from '../services/media-references.service';
import { escapeRegex } from '../utils/strings';
import { recordAudit } from '../services/audit.service';

const uploadQuery = z.object({
  name: z.string().trim().min(1).max(120).refine((value) =>
    !value.includes('/') && !value.includes('\\') && Array.from(value).every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127),
  'Use a filename without a path'),
  alt: z.string().trim().max(200).default(''),
});
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const listQuery = paginationQuerySchema.extend({ q: z.string().trim().max(100).optional(), type: z.enum(MEDIA_TYPES).optional(), tag: z.string().trim().max(35).optional() });
const metadata = z.object({
  title: z.string().trim().max(120).nullable(), alt: z.string().trim().max(200),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(35)).max(12),
}).strict();
const extensions: Record<(typeof MEDIA_TYPES)[number], RegExp> = { 'image/png': /\.png$/i, 'image/jpeg': /\.jpe?g$/i, 'image/webp': /\.webp$/i };

function detectedImage(data: Buffer): { type: (typeof MEDIA_TYPES)[number]; width: number; height: number } | null {
  if (data.length >= 33 && data.subarray(0, 8).equals(pngSignature) &&
      data.readUInt32BE(8) === 13 && data.toString('ascii', 12, 16) === 'IHDR' &&
      data.toString('ascii', data.length - 8, data.length - 4) === 'IEND') return { type: 'image/png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.length >= 5 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff &&
      data.readUInt16BE(data.length - 2) === 0xffd9) {
    for (let cursor = 2; cursor + 4 < data.length && data[cursor] === 0xff;) {
      while (data[cursor] === 0xff) cursor++;
      const marker = data[cursor++]!;
      if (marker === 0xda || marker === 0xd9 || cursor + 2 > data.length) break;
      const size = data.readUInt16BE(cursor);
      if (size < 2 || cursor + size > data.length) break;
      if (size >= 8 && JPEG_FRAMES.has(marker)) return { type: 'image/jpeg', width: data.readUInt16BE(cursor + 5), height: data.readUInt16BE(cursor + 3) };
      cursor += size;
    }
  }
  if (data.length >= 20 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' &&
      data.readUInt32LE(4) === data.length - 8) {
    const type = 'image/webp';
    const chunk = data.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && data.length >= 30) return { type, width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
    if (chunk === 'VP8L' && data.length >= 25 && data[20] === 0x2f) {
      const packed = data.readUInt32LE(21);
      return { type, width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ' && data.length >= 30 && data.toString('hex', 23, 26) === '9d012a') {
      return { type, width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    }
  }
  return null;
}

function toAsset(row: { _id: unknown; name: string; alt: string; type: (typeof MEDIA_TYPES)[number]; bytes: number; createdAt: Date; title?: string | null; tags?: string[]; width?: number | null; height?: number | null }): MediaAssetDTO {
  const id = String(row._id);
  return { id, path: `/api/v1/media/${id}`, name: row.name, alt: row.alt, type: row.type, bytes: row.bytes, createdAt: row.createdAt.toISOString(),
    title: row.title ?? null, tags: row.tags ?? [], width: row.width ?? null, height: row.height ?? null };
}

function uploadData(req: Request) {
  const { name, alt } = uploadQuery.parse(req.query);
  const data: unknown = req.body;
  const image = Buffer.isBuffer(data) && data.length <= MEDIA_MAX_BYTES ? detectedImage(data) : null;
  if (!Buffer.isBuffer(data) || !image || !req.is(image.type) || !extensions[image.type].test(name)) {
    throw ApiError.badRequest('Choose a PNG, JPEG or WebP image with matching file content and extension.');
  }
  if (!image.width || !image.height || image.width > 12000 || image.height > 12000 || image.width * image.height > 40_000_000) {
    throw ApiError.badRequest('The image dimensions exceed the permitted size.');
  }
  return { ...image, name, alt, bytes: data.length, data };
}

async function auditMedia(req: Request, res: Response, id: string, action: string) {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  await recordAudit({ actor: { kind: 'Admin', id: staff.id, email: staff.email }, action, resource: { type: 'MediaAsset', id }, context: { requestId: String(req.id) } });
}

export const mediaController = {
  async storage(_req: Request, res: Response) {
    const [totals] = await MediaAsset.aggregate<{ count: number; bytes: number }>([
      { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: '$bytes' } } },
    ]);
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, { count: totals?.count ?? 0, bytes: totals?.bytes ?? 0 });
  },

  async list(req: Request, res: Response) {
    const { page, limit, q, type, tag } = listQuery.parse(req.query);
    const pattern = q ? new RegExp(escapeRegex(q), 'i') : null;
    const filter = { retiredAt: null, ...(type && { type }), ...(tag && { tags: tag.toLowerCase() }),
      ...(pattern && { $or: [{ name: pattern }, { title: pattern }, { alt: pattern }, { tags: pattern }] }) };
    const [rows, total] = await Promise.all([
      MediaAsset.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipFor(page, limit)).limit(limit).lean(),
      MediaAsset.countDocuments(filter),
    ]);
    res.set('Cache-Control', 'no-store');
    sendPaginated(res, rows.map(toAsset), buildPagination(page, limit, total));
  },

  async upload(req: Request, res: Response) {
    const asset = await MediaAsset.create(uploadData(req));
    await auditMedia(req, res, String(asset._id), 'media.upload');
    sendSuccess(res, toAsset(asset), 201);
  },

  async metadata(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    const value = metadata.parse(req.body);
    const asset = await MediaAsset.findOneAndUpdate({ _id: id, retiredAt: null }, { $set: { ...value, tags: [...new Set(value.tags)] } }, { new: true }).lean();
    if (!asset) throw ApiError.notFound('Media asset');
    await auditMedia(req, res, id, 'media.update_metadata');
    sendSuccess(res, toAsset(asset));
  },

  async references(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    if (!(await MediaAsset.exists({ _id: id, retiredAt: null }))) throw ApiError.notFound('Media asset');
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, await findMediaReferences(id));
  },

  async replace(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    const { data, name, type, bytes, width, height } = uploadData(req);
    const asset = await MediaAsset.findOneAndUpdate({ _id: id, retiredAt: null }, { $set: { data, name, type, bytes, width, height } }, { new: true }).lean();
    if (!asset) throw ApiError.notFound('Media asset');
    await auditMedia(req, res, id, 'media.replace');
    sendSuccess(res, toAsset(asset));
  },

  async retire(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    if ((await findMediaReferences(id)).length) throw ApiError.conflict('Remove references and retained revisions before deleting this media asset.');
    const updated = await MediaAsset.updateOne({ _id: id, retiredAt: null }, { $set: { retiredAt: new Date() } });
    if (!updated.matchedCount) throw ApiError.notFound('Media asset');
    await auditMedia(req, res, id, 'media.delete_unused');
    res.sendStatus(204);
  },

  async read(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    const asset = await MediaAsset.findById(id).select('+data');
    if (!asset || (asset.retiredAt && !(await findMediaReferences(id)).length)) throw ApiError.notFound('Media asset');
    res.set({
      'Content-Type': asset.type,
      'Cache-Control': 'public, max-age=60, must-revalidate',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(asset.data);
  },
};
