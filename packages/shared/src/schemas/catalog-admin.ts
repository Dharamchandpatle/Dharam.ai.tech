import { z } from 'zod';
import { LOCATION_TYPES, SETTING_VALUE_TYPES } from '../constants/enums';
import { objectIdSchema, paginationQuerySchema } from './common';

/** Admin list for categories, skills and locations. `deleted=true` shows soft-deleted rows, for restore. */
export const catalogAdminQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  deleted: z.enum(['true', 'false']).optional(),
  active: z.literal('true').optional(),
  type: z.enum(LOCATION_TYPES).optional(),
});
export type CatalogAdminQuery = z.output<typeof catalogAdminQuerySchema>;

const label = (min: number, max: number) => z.string().trim().min(min, `Use at least ${min} characters`).max(max);

export const categoryAdminSchema = z.object({
  name: label(2, 80),
  description: z.string().trim().max(500).nullable().optional(),
  icon: z.string().trim().max(50).nullable().optional(),
  parent: objectIdSchema.nullable().optional(),
  order: z.number().int().min(-1000).max(1000).default(0),
  isActive: z.boolean().default(true),
});
export type CategoryAdminInput = z.input<typeof categoryAdminSchema>;

export const skillAdminSchema = z.object({
  name: label(2, 60),
  aliases: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  isActive: z.boolean().default(true),
});
export type SkillAdminInput = z.input<typeof skillAdminSchema>;

export const locationAdminSchema = z.object({
  name: label(2, 80),
  state: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().min(2).max(60).default('India'),
  type: z.enum(LOCATION_TYPES).default('city'),
  isPopular: z.boolean().default(false),
  order: z.number().int().min(-1000).max(1000).default(0),
});
export type LocationAdminInput = z.input<typeof locationAdminSchema>;

/** Site settings. The value type must match the setting's declared `valueType`; the service checks that. */
export const settingUpdateSchema = z.object({
  value: z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.record(z.string(), z.unknown()), z.array(z.unknown())]),
});
export type SettingUpdateInput = z.input<typeof settingUpdateSchema>;

export const settingKeySchema = z.object({ key: z.string().regex(/^[a-z0-9_]+(\.[a-z0-9_]+)*$/).max(100) });
export { SETTING_VALUE_TYPES };
