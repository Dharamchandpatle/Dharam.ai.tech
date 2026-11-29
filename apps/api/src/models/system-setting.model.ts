import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { SETTING_VALUE_TYPES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

/** Runtime-tunable configuration (feature flags, limits, banner text). `isPublic` ones are exposed to the web app. */
const systemSettingSchema = new Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 100, match: /^[a-z0-9_]+(\.[a-z0-9_]+)*$/ },
    value: { type: Schema.Types.Mixed, required: true },
    valueType: { type: String, enum: SETTING_VALUE_TYPES, required: true },
    group: { type: String, trim: true, maxlength: 50, default: 'general' },
    description: { type: String, trim: true, maxlength: 300, default: null },
    isPublic: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
  },
  baseSchemaOptions,
);

systemSettingSchema.pre('validate', function (this: SystemSettingDocument) {
  const actual = Array.isArray(this.value) || this.value === null ? 'json' : typeof this.value;
  const expected = this.valueType === 'json' ? ['object', 'json'] : [this.valueType];
  if (!expected.includes(actual)) {
    this.invalidate('value', `value must be of type ${this.valueType}`);
  }
});

systemSettingSchema.index({ key: 1 }, { unique: true });
systemSettingSchema.index({ group: 1, key: 1 });
systemSettingSchema.index({ isPublic: 1 });

export type ISystemSetting = InferSchemaType<typeof systemSettingSchema>;
export type SystemSettingDocument = HydratedDocument<ISystemSetting>;
export const SystemSetting = model<ISystemSetting>('SystemSetting', systemSettingSchema);
