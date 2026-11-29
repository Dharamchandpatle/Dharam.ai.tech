import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { baseSchemaOptions } from './plugins/schema-helpers';

/**
 * Browser push subscriptions. A person subscribes only after the browser grants permission, and the subscription is
 * removed when they revoke it. Nothing is sent to a subscription unless push is configured on the server.
 */
const pushSubscriptionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    endpoint: { type: String, required: true, maxlength: 1000 },
    keys: {
      type: new Schema({ p256dh: { type: String, required: true, maxlength: 200 }, auth: { type: String, required: true, maxlength: 100 } }, { _id: false }),
      required: true,
    },
    userAgent: { type: String, maxlength: 300, default: null },
    revokedAt: { type: Date, default: null },
    lastUsedAt: { type: Date, default: null },
  },
  baseSchemaOptions,
);

pushSubscriptionSchema.index({ endpoint: 1 }, { unique: true });
pushSubscriptionSchema.index({ user: 1, revokedAt: 1 });

export type IPushSubscription = InferSchemaType<typeof pushSubscriptionSchema>;
export type PushSubscriptionDocument = HydratedDocument<IPushSubscription>;
export const PushSubscription = model<IPushSubscription, Model<IPushSubscription>>('PushSubscription', pushSubscriptionSchema);
