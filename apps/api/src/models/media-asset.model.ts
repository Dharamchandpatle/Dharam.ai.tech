import { MEDIA_MAX_BYTES, MEDIA_TYPES } from '@jobsetu/shared';
import { Schema, model } from 'mongoose';

const schema = new Schema({
  name: { type: String, required: true, maxlength: 120 },
  title: { type: String, maxlength: 120, default: null },
  tags: [{ type: String, maxlength: 35 }],
  alt: { type: String, default: '', maxlength: 200 },
  type: { type: String, enum: MEDIA_TYPES, required: true },
  bytes: { type: Number, required: true, min: 1, max: MEDIA_MAX_BYTES },
  data: { type: Buffer, required: true, select: false },
  width: { type: Number, default: null },
  height: { type: Number, default: null },
  retiredAt: { type: Date, default: null },
  createdAt: { type: Date, required: true, default: Date.now },
}, { versionKey: false });

schema.index({ createdAt: -1, _id: -1 });
export const MediaAsset = model('MediaAsset', schema);
