import { Schema, model } from 'mongoose';

const discoveryEventSchema = new Schema({
  kind: { type: String, enum: ['skill_search', 'article_open'], required: true },
  target: { type: Schema.Types.ObjectId, required: true },
  at: { type: Date, default: Date.now, required: true },
}, { versionKey: false });

// Store catalog IDs and times only. No account, IP, or free-text search terms are recorded.
discoveryEventSchema.index({ kind: 1, at: 1 });
discoveryEventSchema.index({ at: 1 }, { expireAfterSeconds: 180 * 86_400 });

export const DiscoveryEvent = model('DiscoveryEvent', discoveryEventSchema);
