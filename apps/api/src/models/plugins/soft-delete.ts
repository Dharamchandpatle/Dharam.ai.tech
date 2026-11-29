import { Schema, type Query, type Types } from 'mongoose';

/**
 * Soft-delete strategy
 * --------------------
 * - Adds `isDeleted`, `deletedAt`, `deletedBy` to the schema.
 * - All find/count/update queries and aggregations automatically exclude deleted docs.
 *   Opt out with `.setOptions({ withDeleted: true })` (queries) or `{ withDeleted: true }` (aggregate options).
 * - Unique indexes on soft-deletable models use `partialFilterExpression: { isDeleted: false }`,
 *   so a deleted record's slug/email can be reused without destroying history.
 */
export interface SoftDeleteFields {
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
}

export interface SoftDeleteMethods {
  softDelete(by?: Types.ObjectId | string | null): Promise<unknown>;
  restore(): Promise<unknown>;
}

const QUERY_HOOKS = [
  'countDocuments',
  'distinct',
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndReplace',
  'updateOne',
  'updateMany',
] as const;

/** Partial filter for unique indexes on soft-deletable collections. */
export const ACTIVE_ONLY = { partialFilterExpression: { isDeleted: false } } as const;

export function softDeletePlugin(schema: Schema): void {
  schema.add({
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
  });

  for (const hook of QUERY_HOOKS) {
    schema.pre(hook, function (this: Query<unknown, unknown>) {
      if (this.getOptions().withDeleted) return;
      if (!('isDeleted' in this.getFilter())) this.where({ isDeleted: false });
    });
  }

  schema.pre('aggregate', function () {
    if ((this.options as { withDeleted?: boolean }).withDeleted) return;
    const pipeline = this.pipeline();
    const first = pipeline[0] as Record<string, unknown> | undefined;
    // $geoNear / $search must stay first; $text lives inside the first $match.
    if (first && ('$geoNear' in first || '$search' in first)) {
      pipeline.splice(1, 0, { $match: { isDeleted: false } });
    } else if (first && '$match' in first) {
      first.$match = { ...(first.$match as object), isDeleted: false };
    } else {
      pipeline.unshift({ $match: { isDeleted: false } });
    }
  });

  schema.method('softDelete', function (by?: Types.ObjectId | string | null) {
    this.set({ isDeleted: true, deletedAt: new Date(), deletedBy: by ?? null });
    return this.save({ validateBeforeSave: false });
  });

  schema.method('restore', function () {
    this.set({ isDeleted: false, deletedAt: null, deletedBy: null });
    return this.save();
  });
}
