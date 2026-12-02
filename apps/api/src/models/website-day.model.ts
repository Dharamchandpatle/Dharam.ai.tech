import { WEBSITE_AREAS } from '@jobsetu/shared';
import { Schema, model } from 'mongoose';

const schema = new Schema({
  _id: { type: String, required: true },
  area: { type: String, enum: Object.keys(WEBSITE_AREAS), required: true },
  day: { type: Date, required: true },
  pageOpens: { type: Number, required: true },
}, { versionKey: false });

schema.index({ day: 1 }, { expireAfterSeconds: 180 * 86_400 });
export const WebsiteDay = model('WebsiteDay', schema);
