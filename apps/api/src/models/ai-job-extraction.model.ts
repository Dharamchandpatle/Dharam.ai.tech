import { Schema, model } from 'mongoose';

const schema = new Schema({
  at: { type: Date, required: true },
  staffId: { type: Schema.Types.ObjectId, ref: 'Admin', required: true },
  companyId: { type: Schema.Types.ObjectId, ref: 'Company' },
  existingJobId: { type: Schema.Types.ObjectId, ref: 'Job' },
  sourceChars: { type: Number, required: true },
  hasSourceUrl: { type: Boolean, required: true },
  provider: String,
  model: String,
  status: { type: String, required: true },
  warningCodes: [String],
  completenessPercent: Number,
  duplicateCount: Number,
}, { versionKey: false });
schema.index({ at: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });
export const AiJobExtraction = model('AiJobExtraction', schema);
