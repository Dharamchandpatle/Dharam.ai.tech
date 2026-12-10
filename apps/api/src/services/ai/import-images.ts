import {
  AI_IMPORT_IMAGE_BATCH_BYTES, AI_IMPORT_IMAGE_COUNT, AI_IMPORT_IMAGE_MIME_TYPES, ERROR_CODES,
} from '@jobsetu/shared';
import sharp from 'sharp';
import { ApiError } from '../../utils/api-error';
import { detectedImage } from '../../utils/image-content';

export interface IncomingImportImage { bytes: Buffer; mimeType?: string }
export type ImportImage = Required<IncomingImportImage>;

const maxDimension = 12_000;
const maxInputPixels = 32_000_000;
const maxModelPixels = 10_000_000;
const maxModelDimension = 4096;
const maxModelBytes = 2_500_000;
const sharpFormat = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' } as const;
let activeBatches = 0;

function isAnimatedPng(bytes: Buffer) {
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) return false;
    if (bytes.toString('ascii', offset + 4, offset + 8) === 'acTL') return true;
    offset += length + 12;
  }
  return false;
}

export function checkImageBatch(images: IncomingImportImage[], maxFileBytes: number) {
  if (!images.length || images.length > AI_IMPORT_IMAGE_COUNT) {
    throw ApiError.badRequest('Choose one to ' + AI_IMPORT_IMAGE_COUNT + ' screenshots or images.');
  }
  if (images.some(({ bytes }) => bytes.length > maxFileBytes)
    || images.reduce((total, { bytes }) => total + bytes.length, 0) > AI_IMPORT_IMAGE_BATCH_BYTES) {
    throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The image or image batch exceeds the upload size limit.');
  }
  images.forEach((image, index) => validateSignature(image, 'Image ' + (index + 1)));
}

function validateSignature({ bytes, mimeType }: IncomingImportImage, label: string) {
  const signature = detectedImage(bytes);
  if (!signature || !AI_IMPORT_IMAGE_MIME_TYPES.some((type) => type === signature.type)
    || (mimeType !== undefined && mimeType !== signature.type)) {
    throw ApiError.badRequest(label + ' must be a PNG, JPEG or WebP with a matching MIME type and signature.');
  }
  const { width, height } = signature;
  if (!width || !height || width > maxDimension || height > maxDimension || width * height > maxInputPixels) {
    throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, label + ' exceeds the allowed dimensions or pixel count.');
  }
  return signature;
}

async function normalizeImage(image: IncomingImportImage, label: string, signal?: AbortSignal): Promise<ImportImage> {
  signal?.throwIfAborted();
  const { bytes } = image;
  const { width, height, type } = validateSignature(image, label);
  try {
    const input = sharp(bytes, { failOn: 'warning', limitInputPixels: maxInputPixels, autoOrient: true });
    const metadata = await input.metadata();
    if (metadata.format !== sharpFormat[type] || metadata.width !== width || metadata.height !== height
      || (metadata.pages ?? 1) > 1 || (type === 'image/png' && isAnimatedPng(bytes))) {
      throw new Error('Invalid static image');
    }
    const scale = Math.min(1, maxModelDimension / Math.max(width, height), Math.sqrt(maxModelPixels / (width * height)));
    const oriented = (metadata.orientation ?? 1) >= 5 ? { width: height, height: width } : { width, height };
    const raster = scale === 1 ? input : input.resize({
      width: Math.max(1, Math.floor(oriented.width * scale)), height: Math.max(1, Math.floor(oriented.height * scale)),
      fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3',
    });
    // Full re-encoding validates pixels and strips EXIF/metadata. Prefer lossless edges and small text.
    const lossless = await raster.clone().webp({ lossless: true, effort: 2 }).timeout({ seconds: 10 }).toBuffer();
    signal?.throwIfAborted();
    const optimized = lossless.length <= maxModelBytes ? lossless
      : await raster.webp({ quality: 93, alphaQuality: 100, smartSubsample: true, effort: 3 }).timeout({ seconds: 10 }).toBuffer();
    if (optimized.length > maxModelBytes) {
      throw new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, label + ' is too detailed to optimize. Split it into readable screenshots.');
    }
    return { bytes: optimized, mimeType: 'image/webp' };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ApiError) throw error;
    throw ApiError.badRequest(label + ' is corrupt or uses an unsupported image encoding.');
  }
}

export async function normalizeImportImages(images: IncomingImportImage[], signal?: AbortSignal): Promise<ImportImage[]> {
  if (activeBatches >= 2) throw new ApiError(429, ERROR_CODES.RATE_LIMITED, 'Image processing is busy. Try again shortly.');
  activeBatches++;
  try {
    const result: ImportImage[] = [];
    for (const [index, image] of images.entries()) result.push(await normalizeImage(image, 'Image ' + (index + 1), signal));
    signal?.throwIfAborted();
    return result;
  } finally {
    activeBatches--;
  }
}
