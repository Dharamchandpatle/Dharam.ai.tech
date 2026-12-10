import { AI_IMPORT_MODES, AI_IMPORT_SOURCE_KINDS, AI_IMPORT_STATUSES, AI_IMPORT_TARGETS } from '@jobsetu/shared';
import { Schema, model, type InferSchemaType, type Types } from 'mongoose';

const optionsSchema = new Schema({
  target: { type: String, enum: AI_IMPORT_TARGETS, required: true },
  mode: { type: String, enum: AI_IMPORT_MODES, required: true },
  multiple: { type: Boolean, required: true },
  seo: { type: Boolean, required: true },
  sourceUrl: String,
  companyId: String,
  retryOf: String,
}, { _id: false });
const pdfSourceSchema = new Schema({
  pages: { type: Number, required: true },
  range: { type: new Schema({ start: { type: Number, required: true }, end: { type: Number, required: true } }, { _id: false }), required: true },
}, { _id: false });

const schema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'Admin', required: true, select: false },
  idempotencyKey: { type: String, required: true, select: false },
  sourceHash: { type: String, required: true, select: false },
  requestHash: { type: String, select: false },
  sourceKind: { type: String, enum: AI_IMPORT_SOURCE_KINDS, required: true },
  filename: String,
  worksheet: Number,
  sourceValue: { type: String, select: false },
  sourceBytes: { type: Buffer, select: false },
  sourceImages: { type: [new Schema({ mimeType: { type: String, required: true }, bytes: { type: Buffer, required: true } }, { _id: false })], default: undefined, select: false },
  imageCount: Number,
  imageIssues: { type: [Schema.Types.Mixed], default: undefined },
  pdf: { type: pdfSourceSchema, default: undefined },
  url: Schema.Types.Mixed,
  pdfProgress: Schema.Types.Mixed,
  pdfNotes: { type: [Schema.Types.Mixed], default: undefined },
  pdfTables: { type: [Schema.Types.Mixed], default: undefined },
  options: { type: optionsSchema, required: true },
  status: { type: String, enum: AI_IMPORT_STATUSES, required: true },
  selectedModel: String,
  routing: Schema.Types.Mixed,
  validationFailures: Number,
  recoveries: { type: Number, default: 0 },
  duplicateSourceId: Schema.Types.ObjectId,
  items: { type: [Schema.Types.Mixed], default: undefined },
  warnings: { type: [String], default: undefined },
  failure: { type: new Schema({ code: String, message: String }, { _id: false }), default: undefined },
  processingEndedAt: Date,
  processingStatus: { type: String, enum: AI_IMPORT_STATUSES },
  processingStartedAt: Date,
  extractedCount: Number,
  duplicateCount: Number,
  extractionFailures: Number,
  saves: { type: Schema.Types.Mixed, default: undefined },
  privateDrafts: { type: [Number], default: undefined },
  lease: { type: String, select: false },
  leaseUntil: { type: Date, select: false },
  sourceDeadline: { type: Date, select: false },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });

schema.index({ owner: 1, idempotencyKey: 1 }, { unique: true });
schema.index({ owner: 1, createdAt: -1 });
schema.index({ owner: 1, sourceHash: 1, createdAt: -1 });
schema.index({ owner: 1, sourceKind: 1, 'url.finalUrl': 1, createdAt: -1 });
schema.index({ owner: 1, sourceKind: 1, 'items.fields.governmentAdvertisementNumber': 1 });
schema.index({ status: 1, createdAt: 1 });
schema.index({ status: 1, leaseUntil: 1 });
schema.index({ processingEndedAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AiImportSessionModel = model('AiImportSession', schema);
export type AiImportSessionRow = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
