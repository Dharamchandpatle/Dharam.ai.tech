import { model, Schema } from 'mongoose';

export const SeoPage = model('SeoPage', new Schema({
  _id: { type: String, required: true },
  title: String, description: String, socialTitle: String, socialDescription: String,
  canonical: String, image: String, noindex: { type: Boolean, default: false },
}, { timestamps: true, versionKey: false }));
