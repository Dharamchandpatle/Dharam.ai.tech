import { createHash } from 'node:crypto';
import { adminJobCreateSchema, articleCreateSchema, companyCreateSchema, hasPermission, type AiImportSaveResult, type AiImportSession } from '@jobsetu/shared';
import { Types } from 'mongoose';
import { AiImportSessionModel, Article, Company, Job } from '../../models';
import { ApiError } from '../../utils/api-error';
import { createJobManually } from '../admin-job-create.service';
import type { RequestContextLite, StaffActor } from '../admin-jobs.service';
import { articleService } from '../article.service';
import { recordAudit } from '../audit.service';
import { companyService } from '../company.service';
import { withRequestLeases } from '../request-lease.service';
import { requireImportAccess, universalImports } from './universal-import.service';

const reviewStatuses: readonly AiImportSession['status'][] = ['review_required', 'partially_failed', 'completed'];
const leaseScope = 'admin.ai.import.records';

export async function refreshImportSaves(session: AiImportSession) {
  const target = session.options.target;
  const rows = Object.values(session.saves ?? {}).filter(({ id }) => id);
  const ids = rows.map(({ id }) => id);
  if (!ids.length) return session;
  const records = target === 'job' ? await Job.find({ _id: { $in: ids } }).select('slug status publishAt').lean()
    : target === 'hiring_update' ? await Article.find({ _id: { $in: ids } }).select('slug status publishedAt').lean()
      : await Company.find({ _id: { $in: ids } }).select('slug').lean();
  const current = new Map(records.map((record) => [String(record._id), record]));
  for (const row of rows) {
    const record = current.get(row.id!);
    row.status = record ? ('status' in record ? record.status : 'published') : 'removed';
    if (record) {
      row.slug = record.slug;
      row.publishAt = ('publishAt' in record ? record.publishAt : 'publishedAt' in record ? record.publishedAt : null)?.toISOString() ?? null;
    }
  }
  return session;
}

export async function saveImportRecord(id: string, index: number, input: unknown, actor: StaffActor, context: RequestContextLite) {
  return withRequestLeases(leaseScope, [id], async () => {
    const session = await universalImports.get(actor.id, id);
    requireImportAccess({ ...session.options, seo: false }, actor.perms);
    if (!reviewStatuses.includes(session.status) || !session.items?.[index]) throw ApiError.notFound('Import review item');
    if (!session.items[index].review?.reviewed) throw ApiError.conflict('Confirm the record review before saving.');
    const target = session.options.target;
    if (target === 'company' && !hasPermission(actor.perms, 'company:manage')) throw ApiError.forbidden();
    // A retry after a lost response can recover the created document from its stable identifier.
    const recordId = new Types.ObjectId(createHash('sha256').update(id + ':' + index).digest('hex').slice(0, 24));
    const path = 'saves.' + index;
    const write = (result: AiImportSaveResult) => AiImportSessionModel.updateOne({ _id: id, owner: actor.id }, { $set: { [path]: result } });
    const known = session.saves?.[index];
    if (known?.id) return (await refreshImportSaves(session)).saves![index]!;
    try {
      let result: AiImportSaveResult;
      if (target === 'job') {
        const existing = await Job.findById(recordId).select('slug status publishAt').lean();
        if (existing) result = { id: String(recordId), slug: existing.slug, status: existing.status, publishAt: existing.publishAt?.toISOString() };
        else {
          const payload = adminJobCreateSchema.parse(input);
          if (payload.publishNow || payload.publishAt) throw ApiError.badRequest('Save a draft before publishing or scheduling.');
          result = await createJobManually(payload, actor, context, { id: recordId, sessionId: id });
        }
      } else if (target === 'company') {
        if (typeof input !== 'object' || input === null || !('confirmPublication' in input) || input.confirmPublication !== true) {
          throw ApiError.badRequest('Explicitly confirm publication of the reviewed company.');
        }
        const existing = await Company.findById(recordId).select('slug').lean();
        const company = existing ?? await companyService.create(
          { ...companyCreateSchema.parse(input), isVerified: false, isFeatured: false },
          { kind: 'Admin', id: actor.id, email: actor.email }, context, recordId,
        );
        result = { id: String(recordId), slug: company.slug, status: 'published' };
      } else {
        const existing = await Article.findById(recordId).select('slug status publishedAt').lean();
        if (existing) result = { id: String(recordId), slug: existing.slug, status: existing.status, publishAt: existing.publishedAt?.toISOString() };
        else {
          const payload = articleCreateSchema.parse(input);
          if (payload.status !== 'draft' || payload.publishAt) throw ApiError.badRequest('Save a draft before publishing or scheduling.');
          const article = await articleService.create(payload, actor, context, recordId);
          result = { id: article.id, slug: article.slug, status: article.status, publishAt: article.publishAt };
        }
      }
      await write(result);
      return result;
    } catch (error) {
      await write({ error: error instanceof ApiError ? error.message : 'The record could not be saved. Check its fields and try again.' });
      throw error;
    }
  }, 'Another save or deletion is running for this import. Try again shortly.');
}

export async function deleteImport(id: string, actor: StaffActor, context: RequestContextLite) {
  return withRequestLeases(leaseScope, [id], async () => {
    const result = await AiImportSessionModel.deleteOne({ _id: id, owner: actor.id, status: { $in: [...reviewStatuses, 'failed', 'cancelled'] } });
    if (!result.deletedCount) throw ApiError.conflict('Only your finished imports can be deleted.');
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'ai.import.delete',
      resource: { type: 'AiImportSession', id }, context });
  }, 'Another save or deletion is running for this import. Try again shortly.');
}
