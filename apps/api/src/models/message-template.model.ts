import { model, Schema } from 'mongoose';

export const MessageTemplate = model('MessageTemplate', new Schema({
  name: { type: String, required: true, unique: true, maxlength: 80 },
  title: { type: String, required: true, maxlength: 140 },
  body: { type: String, required: true, maxlength: 4000 },
}, { timestamps: true }));
