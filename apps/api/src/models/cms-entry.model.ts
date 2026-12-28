import { CMS_KEYS } from '@jobsetu/shared';
import { Schema, model } from 'mongoose';

const revision = new Schema({
  value: Schema.Types.Mixed,
  at: { type: Date, required: true },
  action: { type: String, enum: ['publish', 'archive'], required: true },
  editor: { id: Schema.Types.ObjectId, email: String },
  changedFields: { type: [String], default: [] },
});
const entry = new Schema({
  key: { type: String, enum: CMS_KEYS, required: true },
  state: { type: String, enum: ['draft', 'review', 'changes_requested', 'approved', 'rejected', 'published', 'archived'], required: true },
  version: { type: Number, required: true },
  draft: { type: Schema.Types.Mixed, default: null },
  live: { type: Schema.Types.Mixed, default: null },
  editedAt: Date,
  editedBy: { id: Schema.Types.ObjectId, email: String },
  publishedAt: Date,
  publishedVersion: Number,
  scheduledAt: Date,
  scheduleError: String,
  reviewNote: String,
  scheduleAttempts: { type: Number, default: 0 },
  revisions: { type: [revision], default: [] },
}, { versionKey: false, timestamps: true });
entry.index({ key: 1 }, { unique: true });
entry.index({ 'live.slug': 1 }, { unique: true, partialFilterExpression: { 'live.slug': { $type: 'string' } } });
export const CmsEntry = model('CmsEntry', entry);

const bannerMetric = new Schema({
  _id: { type: String, required: true },
  impressions: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  landings: { type: Number, default: 0 }, referrals: { type: Number, default: 0 },
}, { versionKey: false });
export const CmsBannerMetric = model('CmsBannerMetric', bannerMetric);
