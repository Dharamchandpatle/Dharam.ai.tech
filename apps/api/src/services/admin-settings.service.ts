import { SEO_SETTING_KEYS, SITE_CONTENT_SETTINGS, type SettingUpdateInput } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { SystemSetting } from '../models';
import { ApiError } from '../utils/api-error';
import { invalidateMaintenanceMode } from '../middleware/maintenance';
import { recordAudit } from './audit.service';
import type { RequestContextLite, StaffActor } from './admin-jobs.service';
import { clearSitemapCache } from './seo/sitemap';

interface SettingRow {
  _id: Types.ObjectId;
  key: string;
  value: unknown;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  group: string;
  description: string | null;
  isPublic: boolean;
  updatedAt: Date;
}

/** Checks a value against the setting's declared type. Mixed fields cannot do this on their own. */
export function valueMatchesType(valueType: SettingRow['valueType'], value: unknown): boolean {
  switch (valueType) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'json':
      return typeof value === 'object' && value !== null;
  }
}

const toDto = (s: SettingRow) => ({
  key: s.key,
  value: s.value,
  valueType: s.valueType,
  group: s.group,
  description: s.description,
  isPublic: s.isPublic,
  updatedAt: new Date(s.updatedAt).toISOString(),
});

export const adminSettingsService = {
  async list() {
    const rows = await SystemSetting.find({}).sort({ group: 1, key: 1 }).lean<SettingRow[]>();
    const keys = new Set(rows.map((r) => r.key));
    return [...rows.map(toDto), ...SITE_CONTENT_SETTINGS.filter((s) => !keys.has(s.key)).map((s) => ({
      key: s.key, value: s.value, valueType: s.valueType, group: 'content', description: s.description, isPublic: true, updatedAt: null,
    }))];
  },

  async update(key: string, input: SettingUpdateInput, actor: StaffActor, context?: RequestContextLite) {
    const definition = SITE_CONTENT_SETTINGS.find((setting) => setting.key === key);
    const publicLink = z.union([z.literal(''), z.string().url().refine((link) => /^https:\/\//i.test(link), 'Use an HTTPS URL.')]);
    const value = definition ? definition.schema.parse(input.value) : key.startsWith('community.') ? publicLink.parse(input.value) : input.value;
    let doc = await SystemSetting.findOne({ key });
    if (!doc && definition) {
      doc = await SystemSetting.findOneAndUpdate({ key }, { $setOnInsert: {
        key, value: definition.value, valueType: definition.valueType, group: 'content', description: definition.description, isPublic: true,
      } }, { upsert: true, new: true });
    }
    if (!doc) throw ApiError.notFound('Setting');
    if (!valueMatchesType(doc.valueType as SettingRow['valueType'], value)) {
      throw ApiError.badRequest(`This setting takes a ${doc.valueType} value.`);
    }
    const before = doc.value;
    doc.value = value;
    doc.updatedBy = actor.id as unknown as Types.ObjectId;
    await doc.save();
    if (key === 'site.maintenance') invalidateMaintenanceMode();
    if (Object.values(SEO_SETTING_KEYS).includes(key as typeof SEO_SETTING_KEYS[keyof typeof SEO_SETTING_KEYS])) clearSitemapCache();
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'setting.update',
      resource: { type: 'SystemSetting', id: doc._id },
      changes: { before: { [key]: before }, after: { [key]: value } },
      context: context ?? undefined,
    });
    return toDto(doc.toObject() as unknown as SettingRow);
  },

  /** Only settings marked public. Safe to show to every visitor. */
  async publicValues(): Promise<Record<string, unknown>> {
    const rows = await SystemSetting.find({ isPublic: true }).select('key value').lean<{ key: string; value: unknown }[]>();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },
};
