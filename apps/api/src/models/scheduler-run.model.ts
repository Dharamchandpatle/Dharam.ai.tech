import { Schema, model } from 'mongoose';

const schedulerRunSchema = new Schema({
  task: { type: String, required: true, unique: true },
  status: { type: String, enum: ['succeeded', 'failed'], required: true },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, required: true },
  nextScheduledAt: { type: Date, default: null },
  summary: { type: Schema.Types.Mixed, default: null },
  lastError: { type: String, default: null, maxlength: 240 },
  lastSucceededAt: { type: Date, default: null },
  lastFailedAt: { type: Date, default: null },
  durationMs: { type: Number, required: true, min: 0 },
}, { versionKey: false });

export const SchedulerRun = model('SchedulerRun', schedulerRunSchema);
