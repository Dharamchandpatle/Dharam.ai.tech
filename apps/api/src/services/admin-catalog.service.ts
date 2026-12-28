import type { CatalogAdminQuery, CategoryAdminInput, LocationAdminInput, SkillAdminInput } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { Category, Job, Location, Skill } from '../models';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { escapeRegex, slugify } from '../utils/strings';
import { recordAudit } from './audit.service';
import type { RequestContextLite, StaffActor } from './admin-jobs.service';
import { withRequestLeases } from './request-lease.service';

/**
 * Catalog management for categories, skills and locations. One lifecycle for all three:
 *   create → edit → soft delete (hidden everywhere, recoverable) → restore, or permanent delete (super admins only).
 * A record that active jobs still use cannot be deleted. The reason is given with the count, so nothing is hidden silently.
 */

type Entity = 'category' | 'skill' | 'location';

interface Doc {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  isDeleted?: boolean;
  [field: string]: unknown;
}

const MODELS: Record<Entity, typeof Category> = {
  category: Category,
  skill: Skill as unknown as typeof Category,
  location: Location as unknown as typeof Category,
} as const;

/** The job filter that finds jobs referring to one record. Used for the in-use checks. */
function usedByJobs(entity: Entity, id: Types.ObjectId): Record<string, unknown> {
  if (entity === 'category') return { category: id };
  if (entity === 'skill') return { $or: [{ skills: id }, { preferredSkills: id }] };
  return { locations: id };
}

function dtoOf(entity: Entity, d: Doc) {
  const base = {
    id: String(d._id),
    name: d.name,
    slug: d.slug,
    isDeleted: Boolean(d.isDeleted),
  };
  if (entity === 'category') return { ...base, description: (d.description as string | null) ?? null, icon: (d.icon as string | null) ?? null, parent: d.parent ? String(d.parent) : null, order: (d.order as number) ?? 0, isActive: Boolean(d.isActive) };
  if (entity === 'skill') return { ...base, aliases: (d.aliases as string[]) ?? [], isActive: Boolean(d.isActive) };
  return { ...base, state: (d.state as string | null) ?? null, country: (d.country as string) ?? 'India', type: d.type as string, isPopular: Boolean(d.isPopular), order: (d.order as number) ?? 0 };
}

async function uniqueSlug(entity: Entity, name: string, ignoreId?: string): Promise<string> {
  const slug = slugify(name);
  if (!slug) throw ApiError.badRequest('The name needs at least one letter or number.');
  const clash = await MODELS[entity].findOne({ slug, ...(ignoreId ? { _id: { $ne: ignoreId } } : {}) }).select('_id').lean();
  if (clash) throw ApiError.conflict(`A ${entity} named “${name}” already exists. Use the existing one instead of creating a duplicate.`);
  return slug;
}

async function assertParentCategory(parent: string | null | undefined, selfId?: string) {
  if (!parent) return;
  if (selfId && parent === selfId) throw ApiError.badRequest('A category cannot be its own parent.');
  const category = await Category.findById(parent).select('parent').lean();
  if (!category) throw ApiError.badRequest('The parent category does not exist.');
  if (category.parent || (selfId && await Category.exists({ parent: selfId }))) {
    throw ApiError.conflict('Categories support one level of nesting. Choose a top-level parent and move any child categories first.');
  }
}

function skillKeys(name: string, aliases: string[]) {
  return [...new Set([name, ...aliases].map((value) => value.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean))];
}

async function assertSkillNames(keys: string[], ignoreId?: string) {
  const patterns = keys.map((key) => new RegExp('^' + escapeRegex(key).replace(/ /g, '\\s+') + '$', 'i'));
  const clash = await Skill.findOne({
    ...(ignoreId && { _id: { $ne: ignoreId } }), $or: [{ name: { $in: patterns } }, { aliases: { $in: patterns } }],
  }).select('name').lean();
  if (clash) throw ApiError.conflict('A name or alias already belongs to ' + clash.name + '. Use the existing skill.');
}

async function audit(actor: StaffActor, action: string, entity: Entity, id: Types.ObjectId | string, changes: { before?: unknown; after?: unknown } | null, context?: RequestContextLite) {
  await recordAudit({
    actor: { kind: 'Admin', id: actor.id, email: actor.email },
    action,
    resource: { type: entity === 'category' ? 'Category' : entity === 'skill' ? 'Skill' : 'Location', id },
    changes: changes ?? undefined,
    context: context ?? undefined,
  });
}

export const adminCatalogService = {
  async list(entity: Entity, query: CatalogAdminQuery) {
    const filter: Record<string, unknown> = {};
    if (entity === 'location' && query.type) filter.type = query.type;
    if (query.deleted === 'true') filter.isDeleted = true;
    if (query.active && entity !== 'location') filter.isActive = true;
    if (query.q) {
      const re = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ name: re }, { slug: re }];
      if (entity === 'skill') (filter.$or as object[]).push({ aliases: re });
      if (entity === 'location') (filter.$or as object[]).push({ state: re }, { country: re });
    }
    // Soft-deleted rows are hidden by the model unless the deleted view is requested.
    const options = { withDeleted: query.deleted === 'true' };
    const Model = MODELS[entity];
    const [rows, total] = await Promise.all([
      Model.find(filter).setOptions(options).sort({ name: 1, _id: 1 }).skip(skipFor(query.page, query.limit)).limit(query.limit).lean<Doc[]>(),
      Model.countDocuments(filter).setOptions(options),
    ]);
    const ids = rows.map((r) => r._id);
    const field = { category: '$category', skill: '$skills', location: '$locations' }[entity];
    const references = entity === 'skill' ? { $setUnion: [{ $ifNull: ['$skills', []] }, { $ifNull: ['$preferredSkills', []] }] } : field;
    const usage = rows.length && !query.active ? await Job.aggregate<{ _id: Types.ObjectId; total: number }>([
      { $match: entity === 'skill' ? { $or: [{ skills: { $in: ids } }, { preferredSkills: { $in: ids } }] } : { [field.slice(1)]: { $in: ids } } },
      { $project: { references } },
      { $unwind: '$references' },
      { $match: { references: { $in: ids } } },
      { $group: { _id: '$references', total: { $sum: 1 } } },
    ]) : [];
    const counts = new Map(usage.map((row) => [String(row._id), row.total]));
    return { items: rows.map((r) => ({ ...dtoOf(entity, r), usage: counts.get(String(r._id)) ?? 0 })), pagination: buildPagination(query.page, query.limit, total) };
  },

  async get(entity: Entity, id: string, includeDeleted = false) {
    const Model = MODELS[entity];
    const doc = await Model.findOne({ _id: id }).setOptions({ withDeleted: includeDeleted }).lean<Doc>();
    if (!doc) throw ApiError.notFound(entity);
    return dtoOf(entity, doc);
  },

  async create(entity: Entity, input: CategoryAdminInput | SkillAdminInput | LocationAdminInput, actor: StaffActor, context?: RequestContextLite) {
    const skill = entity === 'skill' ? input as SkillAdminInput : null;
    const keys = skill ? skillKeys(skill.name, skill.aliases ?? []) : [];
    return withRequestLeases('catalog.write', entity === 'category' ? ['category-tree'] : keys, async () => {
      const slug = await uniqueSlug(entity, input.name);
      if (entity === 'category') await assertParentCategory((input as CategoryAdminInput).parent ?? null);
      if (skill) await assertSkillNames(keys);
      const doc = await MODELS[entity].create({ ...input, slug });
      await audit(actor, `${entity}.create`, entity, doc._id, { after: { name: doc.name, slug } }, context);
      return this.get(entity, String(doc._id));
    }, 'A matching catalog change is in progress. Try again shortly.');
  },

  async update(entity: Entity, id: string, input: Partial<CategoryAdminInput & SkillAdminInput & LocationAdminInput>, actor: StaffActor, context?: RequestContextLite) {
    const Model = MODELS[entity];
    const doc = await Model.findById(id);
    if (!doc) throw ApiError.notFound(entity);
    if (input.isActive === false && await Job.exists(usedByJobs(entity, doc._id))) {
      throw ApiError.conflict(`Jobs still use this ${entity}. Move those jobs before deactivating it.`);
    }
    if (input.name !== undefined && input.name !== doc.name) {
      const slug = await uniqueSlug(entity, input.name, id);
      doc.set('slug', slug);
    }
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      const current = (doc as unknown as Record<string, unknown>)[key];
      if (JSON.stringify(current ?? null) === JSON.stringify(value ?? null)) continue;
      before[key] = current ?? null;
      after[key] = value ?? null;
      doc.set(key, value);
    }
    if (Object.keys(after).length === 0) return this.get(entity, id);
    const keys = entity === 'skill' && ('name' in after || 'aliases' in after)
      ? skillKeys(doc.name, doc.get('aliases') ?? []) : [];
    await withRequestLeases('catalog.write', entity === 'category' && 'parent' in after ? ['category-tree'] : keys, async () => {
      if (entity === 'category' && 'parent' in after) await assertParentCategory(input.parent, id);
      if (keys.length) await assertSkillNames(keys, id);
      await doc.save();
    }, 'A matching catalog change is in progress. Try again shortly.');
    await audit(actor, `${entity}.update`, entity, doc._id, { before, after }, context);
    return this.get(entity, id);
  },

  /** Hides the record everywhere. Blocked while active jobs still use it, so jobs never lose a category or skill silently. */
  async softDelete(entity: Entity, id: string, actor: StaffActor, context?: RequestContextLite) {
    const Model = MODELS[entity];
    const doc = await Model.findById(id);
    if (!doc) throw ApiError.notFound(entity);
    const inUse = await Job.countDocuments(usedByJobs(entity, doc._id));
    if (inUse > 0) throw ApiError.conflict(`${inUse} job${inUse === 1 ? ' still uses' : 's still use'} this ${entity}. Move those jobs to another ${entity} first.`);
    if (entity === 'category') {
      const children = await Category.countDocuments({ parent: doc._id });
      if (children > 0) throw ApiError.conflict(`${children} categor${children === 1 ? 'y is' : 'ies are'} nested under this one. Move or delete them first.`);
    }
    await doc.softDelete(actor.id);
    await audit(actor, `${entity}.delete`, entity, doc._id, { before: { name: doc.name } }, context);
  },

  async restore(entity: Entity, id: string, actor: StaffActor, context?: RequestContextLite) {
    const Model = MODELS[entity];
    const doc = await Model.findOne({ _id: id, isDeleted: true }).setOptions({ withDeleted: true });
    if (!doc) throw ApiError.notFound(entity);
    // The slug may have been reused by a new record since deletion. Restoring must not create a duplicate.
    const clash = await Model.findOne({ slug: doc.slug }).select('_id').lean();
    if (clash) throw ApiError.conflict(`Cannot restore: another active ${entity} now uses the slug “${doc.slug}”. Rename one of them first.`);
    const keys = entity === 'skill' ? skillKeys(doc.name, doc.get('aliases') ?? []) : [];
    await withRequestLeases('catalog.write', keys, async () => {
      if (keys.length) await assertSkillNames(keys, id);
      await doc.restore();
    }, 'A matching catalog change is in progress. Try again shortly.');
    await audit(actor, `${entity}.restore`, entity, doc._id, { after: { name: doc.name } }, context);
    return this.get(entity, id);
  },

  /** Permanent removal. The caller is checked for the super admin role. The record must already be soft deleted and unused. */
  async purge(entity: Entity, id: string, actor: StaffActor, context?: RequestContextLite) {
    const Model = MODELS[entity];
    const doc = await Model.findOne({ _id: id, isDeleted: true }).setOptions({ withDeleted: true });
    if (!doc) throw ApiError.conflict('Only a deleted record can be permanently removed. Delete it first.');
    const usage = await Job.countDocuments(usedByJobs(entity, doc._id));
    if (usage > 0) throw ApiError.conflict(`Permanent deletion refused: ${usage} job record${usage === 1 ? ' refers' : 's refer'} to this ${entity}, including archived and closed ones.`);
    await Model.deleteOne({ _id: doc._id }).setOptions({ withDeleted: true });
    await audit(actor, `${entity}.purge`, entity, doc._id, { before: { name: doc.name, slug: doc.slug } }, context);
  },
};
