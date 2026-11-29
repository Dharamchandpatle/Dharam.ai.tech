import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_STATUSES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

/**
 * A message an administrator writes once and sends to an audience. Sending happens in the background: the announcement is
 * expanded into delivery rows, one per person, and those rows are sent (or suppressed) by the delivery queue.
 */
const announcementSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    category: { type: String, enum: ['announcements', 'marketing'], required: true },
    audience: { type: String, enum: ANNOUNCEMENT_AUDIENCES, required: true },
    channels: {
      type: new Schema({ email: { type: Boolean, default: true }, inApp: { type: Boolean, default: true } }, { _id: false }),
      default: () => ({}),
    },
    link: { type: String, trim: true, maxlength: 300, default: null },
    status: { type: String, enum: ANNOUNCEMENT_STATUSES, default: 'draft' },
    scheduledAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    /** Filled in when the announcement is expanded: people targeted, and how many rows were created. */
    stats: {
      type: new Schema({ targeted: { type: Number, default: 0 }, queued: { type: Number, default: 0 } }, { _id: false }),
      default: () => ({}),
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'Admin', required: true },
  },
  baseSchemaOptions,
);

announcementSchema.index({ status: 1, scheduledAt: 1 });
announcementSchema.index({ createdAt: -1 });

export type IAnnouncement = InferSchemaType<typeof announcementSchema>;
export type AnnouncementDocument = HydratedDocument<IAnnouncement>;
export const Announcement = model<IAnnouncement, Model<IAnnouncement>>('Announcement', announcementSchema);
