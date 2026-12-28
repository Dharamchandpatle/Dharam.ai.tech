import { type SeoPageInput } from '@jobsetu/shared';
import { SeoPage } from '../../models/seo-page.model';
import { ApiError } from '../../utils/api-error';
import { buildPagination, skipFor } from '../../utils/pagination';
import { searchDocument } from './document';
import { clearSitemapCache } from './sitemap';

export async function listPageSettings(page: number, limit: number) {
  const [rows, total] = await Promise.all([
    SeoPage.find().sort({ updatedAt: -1, _id: 1 }).skip(skipFor(page, limit)).limit(limit).lean(),
    SeoPage.countDocuments(),
  ]);
  return { items: rows.map(({ _id, ...fields }) => ({ path: _id, ...fields })), pagination: buildPagination(page, limit, total) };
}

export async function savePageSettings({ path, ...fields }: SeoPageInput) {
  const page = await searchDocument(path);
  if ('redirect' in page) throw ApiError.badRequest('Enter the destination of the redirect.');
  await SeoPage.updateOne({ _id: path }, { $set: fields }, { upsert: true });
  clearSitemapCache();
}
