import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { DELIVERY_CHANNELS, DELIVERY_STATUSES, NOTIFICATION_CATEGORIES, SUPPRESSION_REASONS } from '@jobsetu/shared';

const RETENTION_DAYS = 180;

/**
 * One row per intended message. The unique key is what prevents repeats: the same job and alert, or the same announcement
 * and person, can only ever produce one row. The row records what happened (sent, failed after retries, or suppressed and
 * why), so every decision can be explained later. No email address is stored here: recipients are looked up at send time.
 */
const notificationDeliverySchema = new Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 300 },
    recipient: { type: Schema.Types.ObjectId, required: true, refPath: 'recipientModel' },
    recipientModel: { type: String, enum: ['User', 'Employer'], required: true },
    category: { type: String, enum: NOTIFICATION_CATEGORIES, required: true },
    channel: { type: String, enum: DELIVERY_CHANNELS, default: 'email' },
    status: { type: String, enum: DELIVERY_STATUSES, default: 'queued' },
    suppressedReason: { type: String, enum: [...SUPPRESSION_REASONS, null], default: null },
    /** Rendered message, kept until it is sent or abandoned, then removed by TTL. */
    message: {
      type: new Schema({ subject: { type: String, maxlength: 200 }, html: { type: String, maxlength: 100_000 }, text: { type: String, maxlength: 50_000 } }, { _id: false }),
      default: null,
    },
    /** Where a click on the message goes. Relative platform path or https URL on the platform origin. */
    link: { type: String, maxlength: 500, default: null },
    job: { type: Schema.Types.ObjectId, ref: 'Job', default: null },
    alert: { type: Schema.Types.ObjectId, ref: 'JobAlert', default: null },
    announcement: { type: Schema.Types.ObjectId, ref: 'Announcement', default: null },
    transactional: { type: Boolean, default: false },
    attempts: { type: Number, default: 0, min: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    lastError: { type: String, maxlength: 300, default: null },
    providerName: { type: String, maxlength: 40, default: null },
    sentAt: { type: Date, default: null },
    clicks: { type: Number, default: 0, min: 0 },
    firstClickAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);

notificationDeliverySchema.index({ key: 1 }, { unique: true });
notificationDeliverySchema.index({ status: 1, nextAttemptAt: 1 });
notificationDeliverySchema.index({ recipient: 1, category: 1, status: 1, sentAt: -1 });
notificationDeliverySchema.index({ status: 1, createdAt: -1 });
notificationDeliverySchema.index({ announcement: 1, status: 1 });
notificationDeliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 86_400 });

export type INotificationDelivery = InferSchemaType<typeof notificationDeliverySchema>;
export type NotificationDeliveryDocument = HydratedDocument<INotificationDelivery>;
export const NotificationDelivery = model<INotificationDelivery, Model<INotificationDelivery>>('NotificationDelivery', notificationDeliverySchema);
