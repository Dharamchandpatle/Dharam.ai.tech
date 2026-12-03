import { CMS_KEYS } from '@jobsetu/shared';
import { Schema, model } from 'mongoose';

const revision = new Schema({
  value: Schema.Types.Mixed,
  at: { type: Date, required: true },
  action: { type: String, enum: ['publish', 'archive'], required: true },
});
const entry = new Schema({
  key: { type: String, enum: CMS_KEYS, required: true },
  state: { type: String, enum: ['draft', 'review', 'approved', 'published', 'archived'], required: true },
  version: { type: Number, required: true },
  draft: { type: Schema.Types.Mixed, default: null },
  live: { type: Schema.Types.Mixed, default: null },
  editedAt: Date,
  publishedAt: Date,
  revisions: { type: [revision], default: [] },
}, { versionKey: false });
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
