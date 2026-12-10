import { Schema, model } from 'mongoose';

const schema = new Schema({
  _id: { type: String, required: true },
  deleteAfter: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ deleteAfter: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AiPdfRemoteFile = model('AiPdfRemoteFile', schema);
