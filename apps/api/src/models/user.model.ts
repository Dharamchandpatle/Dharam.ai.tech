import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  ACCOUNT_STATUSES,
  EXPERIENCE_LEVELS,
  JOB_TYPES,
  WORK_MODES,
} from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import {
  INDIAN_MOBILE_REGEX,
  accountFields,
  baseSchemaOptions,
  emailField,
  mediaSchema,
} from './plugins/schema-helpers';

/**
 * Job seeker account. Browsing never requires one; it unlocks saved jobs, alerts and the tracker.
 * Every profile field beyond name/email is optional — discovery never depends on completion.
 */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: emailField,
    phone: { type: String, trim: true, match: [INDIAN_MOBILE_REGEX, 'Invalid mobile number'], default: null },
    city: { type: String, trim: true, maxlength: 80, default: null },
    state: { type: String, trim: true, maxlength: 80, default: null },
    avatar: { type: mediaSchema, default: null },
    status: { type: String, enum: ACCOUNT_STATUSES, default: 'active' },
    credentialVersion: { type: Number, default: 0 },
    skills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
    preferences: {
      type: new Schema(
        {
          categories: [{ type: Schema.Types.ObjectId, ref: 'Category' }],
          locations: [{ type: Schema.Types.ObjectId, ref: 'Location' }],
          jobTypes: [{ type: String, enum: JOB_TYPES }],
          workModes: [{ type: String, enum: WORK_MODES }],
          experienceLevel: { type: String, enum: [...EXPERIENCE_LEVELS, null], default: null },
          graduationYear: { type: Number, min: 1980, max: 2100, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    notificationPreferences: {
      type: new Schema(
        {
          email: {
            type: new Schema(
              {
                jobAlerts: { type: Boolean, default: true },
                deadlineReminders: { type: Boolean, default: true },
                securityAlerts: { type: Boolean, default: true },
                productUpdates: { type: Boolean, default: false },
              },
              { _id: false },
            ),
            default: () => ({}),
          },
          inApp: {
            type: new Schema(
              {
                jobAlerts: { type: Boolean, default: true },
                deadlineReminders: { type: Boolean, default: true },
              },
              { _id: false },
            ),
            default: () => ({}),
          },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    /**
     * How and when notifications may reach this person. Read by the delivery queue at the moment each message is queued,
     * so a change takes effect for everything not yet sent. Defaults are the most protective ones.
     */
    notificationSettings: {
      type: new Schema(
        {
          quietHours: {
            type: new Schema({ enabled: { type: Boolean, default: false }, startHour: { type: Number, min: 0, max: 23, default: 22 }, endHour: { type: Number, min: 0, max: 23, default: 7 } }, { _id: false }),
            default: () => ({}),
          },
          dailyEmailCap: { type: Number, min: 0, max: 10, default: 3 },
          categories: {
            type: new Schema(
              {
                job_alerts: { type: Boolean, default: true },
                deadline_reminders: { type: Boolean, default: true },
                application_reminders: { type: Boolean, default: true },
                announcements: { type: Boolean, default: true },
                marketing: { type: Boolean, default: false },
                newsletter: { type: Boolean, default: false },
              },
              { _id: false },
            ),
            default: () => ({}),
          },
          lastNewsletterWeek: { type: String, default: null },
          messaging: {
            type: new Schema(
              {
                whatsapp: { type: new Schema({ optIn: { type: Boolean, default: false }, at: { type: Date, default: null } }, { _id: false }), default: () => ({}) },
                telegram: { type: new Schema({ optIn: { type: Boolean, default: false }, at: { type: Date, default: null } }, { _id: false }), default: () => ({}) },
              },
              { _id: false },
            ),
            default: () => ({}),
          },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    consent: {
      type: new Schema(
        {
          marketingEmails: { type: Boolean, default: false },
          personalization: { type: Boolean, default: true },
          analytics: { type: Boolean, default: false },
          updatedAt: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    /** Google account subject (`sub`) when signed up / linked via Google OAuth. */
    googleId: { type: String, default: null, select: false },
    ...accountFields,
    // Google-only accounts have no password until they set one via "forgot password".
    passwordHash: { type: String, select: false, default: null },
  },
  baseSchemaOptions,
);

userSchema.plugin(softDeletePlugin);
userSchema.index({ email: 1 }, { unique: true, ...ACTIVE_ONLY });
userSchema.index(
  { googleId: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false, googleId: { $type: 'string' } } },
);
userSchema.index({ status: 1, createdAt: -1 });
userSchema.index({ 'notificationSettings.categories.newsletter': 1, status: 1, _id: 1 });

export type IUser = InferSchemaType<typeof userSchema> & SoftDeleteFields;
export type UserDocument = HydratedDocument<IUser, SoftDeleteMethods>;
export const User = model<IUser, Model<IUser, object, SoftDeleteMethods>>('User', userSchema);
