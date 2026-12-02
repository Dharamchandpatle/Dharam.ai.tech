import { Article, CmsEntry, Company, Job, SystemSetting, User } from '../models';

export async function findMediaReferences(id: string) {
  const path = `/api/v1/media/${id}`;
  const pattern = new RegExp(`${path}(?![a-f0-9])`, 'i');
  const includesPath = (value: unknown): boolean => typeof value === 'string' ? pattern.test(value) :
    typeof value === 'object' && value !== null && Object.values(value).some(includesPath);
  const [articles, companies, jobs, accounts, site, legacy] = await Promise.all([
    Article.find({ $or: [{ 'coverImage.url': pattern }, { 'seo.socialImage': pattern }, { content: pattern }, { 'revisions.value.coverImage.url': pattern },
      { 'revisions.value.seo.socialImage': pattern }, { 'revisions.value.content': pattern }] })
      .setOptions({ withDeleted: true }).select('title').limit(20).lean(),
    Company.find({ $or: [{ 'logo.url': pattern }, { 'cover.url': pattern }] }).setOptions({ withDeleted: true }).select('name').limit(20).lean(),
    Job.find({ 'seo.socialImage': pattern }).setOptions({ withDeleted: true }).select('title').limit(20).lean(),
    User.exists({ 'avatar.url': pattern }).setOptions({ withDeleted: true }),
    CmsEntry.find().select('key live draft revisions.value').lean(),
    SystemSetting.find({ isPublic: true }).select('key value').lean(),
  ]);
  return [
    ...articles.map((row) => ({ type: 'Article', label: row.title })),
    ...companies.map((row) => ({ type: 'Company', label: row.name })),
    ...jobs.map((row) => ({ type: 'Job', label: row.title })),
    ...(accounts ? [{ type: 'Profile', label: 'Account avatar' }] : []),
    ...site.filter((row) => includesPath(row.draft) || includesPath(row.live) || includesPath(row.revisions)).map((row) => ({ type: 'CMS document', label: row.key })),
    ...legacy.filter((row) => includesPath(row.value)).map((row) => ({ type: 'Public setting', label: row.key })),
  ];
}
