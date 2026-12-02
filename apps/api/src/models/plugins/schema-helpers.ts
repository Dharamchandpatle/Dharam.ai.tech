import { Schema, type SchemaOptions } from 'mongoose';
import { mediaPathSchema } from '@jobsetu/shared';

/** Defaults for every collection: timestamps, `id` virtual, no `__v` in JSON. */
export const baseSchemaOptions = {
  timestamps: true,
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: (_doc: unknown, ret: Record<string, unknown>) => {
      delete ret._id;
      return ret;
    },
  },
} satisfies SchemaOptions;

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const HTTP_URL_REGEX = /^https?:\/\/[^\s]+$/i;
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Indian mobile numbers, stored without +91. */
export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

export const slugField = {
  type: String,
  required: true,
  trim: true,
  lowercase: true,
  maxlength: 160,
  match: [SLUG_REGEX, 'Invalid slug'],
} as const;

export const emailField = {
  type: String,
  required: true,
  trim: true,
  lowercase: true,
  maxlength: 254,
  match: [EMAIL_REGEX, 'Invalid email address'],
} as const;

export const urlField = (required = false) =>
  ({
    type: String,
    trim: true,
    maxlength: 2048,
    match: [HTTP_URL_REGEX, 'Must be an http(s) URL'],
    ...(required ? { required: true } : { default: null }),
  }) as const;

/** Managed or external image reference. */
export const mediaSchema = new Schema(
  {
    url: { type: String, required: true, validate: (value: string) => HTTP_URL_REGEX.test(value) || mediaPathSchema.safeParse(value).success },
    publicId: { type: String, required: true },
  },
  { _id: false },
);

/** Fields for a password-based account (User, Employer, Admin). */
export const accountFields = {
  passwordHash: { type: String, required: true, select: false },
  emailVerifiedAt: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null },
  /** Brute-force protection: consecutive failures and temporary lock. */
  failedLoginAttempts: { type: Number, default: 0, select: false },
  lockedUntil: { type: Date, default: null, select: false },
  passwordReset: {
    type: new Schema({ tokenHash: String, expiresAt: Date }, { _id: false }),
    default: null,
    select: false,
  },
  emailVerification: {
    type: new Schema({ tokenHash: String, expiresAt: Date }, { _id: false }),
    default: null,
    select: false,
  },
} as const;
