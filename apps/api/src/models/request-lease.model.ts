import { Schema, model } from 'mongoose';

const requestLeaseSchema = new Schema({
  _id: { type: String, required: true },
  owner: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
requestLeaseSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RequestLease = model('RequestLease', requestLeaseSchema);
