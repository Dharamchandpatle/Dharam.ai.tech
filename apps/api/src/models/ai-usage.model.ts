import { Schema, model } from 'mongoose';

const quotaSchema = new Schema({
  _id: { type: String, required: true },
  requests: { type: Number, required: true },
  minutes: { type: Map, of: Number },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
quotaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const usageSchema = new Schema({
  at: { type: Date, required: true },
  provider: { type: String, required: true },
  model: { type: String, required: true },
  operation: { type: String, required: true },
  staffId: String,
  attempt: { type: Number, required: true },
  latencyMs: { type: Number, required: true },
  inputTokens: Number,
  outputTokens: Number,
  totalTokens: Number,
  status: { type: String, required: true },
}, { versionKey: false });
usageSchema.index({ at: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const AiQuota = model('AiQuota', quotaSchema);
export const AiUsage = model('AiUsage', usageSchema);
