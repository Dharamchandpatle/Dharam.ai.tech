import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { NOTIFICATION_CHANNELS, NOTIFICATION_TYPES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

const NOTIFICATION_TTL_DAYS = 90;

/** In-app notification feed. Old entries are removed by a TTL index (no soft delete). */
const notificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, required: true, refPath: 'recipientModel' },
    recipientModel: { type: String, required: true, enum: ['User', 'Employer', 'Admin'] },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    channel: { type: String, enum: NOTIFICATION_CHANNELS, default: 'in_app' },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, trim: true, maxlength: 1000, default: null },
    /** Relative web path, e.g. `/jobs/frontend-developer-acme`. */
    link: { type: String, trim: true, maxlength: 500, default: null },
    data: { type: Schema.Types.Mixed, default: null },
    deliveryKey: { type: String },
    readAt: { type: Date, default: null },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + NOTIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  },
  baseSchemaOptions,
);

notificationSchema.index({ recipient: 1, recipientModel: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ deliveryKey: 1 }, { unique: true, sparse: true });
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type INotification = InferSchemaType<typeof notificationSchema>;
export type NotificationDocument = HydratedDocument<INotification>;
export const Notification = model<INotification>('Notification', notificationSchema);
