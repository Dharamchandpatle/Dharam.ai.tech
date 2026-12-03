import { Schema, model } from 'mongoose';

const schedulerRunSchema = new Schema({
  task: { type: String, required: true, unique: true },
  status: { type: String, enum: ['succeeded', 'failed'], required: true },
  completedAt: { type: Date, required: true },
  lastSucceededAt: { type: Date, default: null },
  lastFailedAt: { type: Date, default: null },
  durationMs: { type: Number, required: true, min: 0 },
}, { versionKey: false });

export const SchedulerRun = model('SchedulerRun', schedulerRunSchema);
