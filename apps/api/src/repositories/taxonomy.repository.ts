import type { Model, Types } from 'mongoose';
import { Category, Company, Location, Skill } from '../models';
import { escapeRegex, slugify } from '../utils/strings';

type SlugModel = Model<{ slug: string }>;

/** Resolves public slugs (used in URLs/filters) to ObjectIds. Unknown slugs are dropped. */
async function idsForSlugs(model: SlugModel, slugs: string[]): Promise<Types.ObjectId[]> {
  if (!slugs.length) return [];
  const docs = await model
    .find({ slug: { $in: slugs } })
    .select('_id')
    .lean<{ _id: Types.ObjectId }[]>()
    .exec();
  return docs.map((d) => d._id);
}

export interface NamedRef {
  _id: Types.ObjectId;
  slug: string;
  name: string;
}

/** Ids of every document whose derived key (a slug of a free-text field) is in the requested list. */
async function idsWhereSlugOf<T extends { _id: Types.ObjectId }>(
  model: Model<T>,
  field: string,
  slugs: string[],
): Promise<Types.ObjectId[]> {
  if (!slugs.length) return [];
  const wanted = new Set(slugs);
  const docs = await model
    .find({ [field]: { $nin: [null, ''] } } as never)
    .select(`_id ${field}`)
    .lean<(T & Record<string, string>)[]>()
    .exec();
  return docs.filter((d) => wanted.has(slugify(String(d[field])))).map((d) => d._id);
}

export const taxonomyRepository = {
  categoryIds: (slugs: string[]) => idsForSlugs(Category as unknown as SlugModel, slugs),
  locationIds: (slugs: string[]) => idsForSlugs(Location as unknown as SlugModel, slugs),
  companyIds: (slugs: string[]) => idsForSlugs(Company as unknown as SlugModel, slugs),
  skillIds: (slugs: string[]) => idsForSlugs(Skill as unknown as SlugModel, slugs),

  /** Locations whose state name slugifies to one of the requested state slugs. */
  locationIdsByState(stateSlugs: string[]) {
    return idsWhereSlugOf(Location as unknown as Model<{ _id: Types.ObjectId }>, 'state', stateSlugs);
  },

  /** Companies whose industry name slugifies to one of the requested industry slugs. */
  companyIdsByIndustry(industrySlugs: string[]) {
    return idsWhereSlugOf(Company as unknown as Model<{ _id: Types.ObjectId }>, 'industry', industrySlugs);
  },

  verifiedCompanyIds() {
    return Company.find({ isVerified: true }).select('_id').lean<{ _id: Types.ObjectId }[]>().exec().then((rows) => rows.map((r) => r._id));
  },

  /** Name and slug for a set of ids, keyed by id string. Used to label facet options. */
  async namesById(kind: 'category' | 'skill' | 'location' | 'company', ids: Types.ObjectId[]) {
    if (!ids.length) return new Map<string, { name: string; slug: string; state?: string | null; industry?: string | null }>();
    const select = kind === 'location' ? 'name slug state' : kind === 'company' ? 'name slug industry' : 'name slug';
    const model = { category: Category, skill: Skill, location: Location, company: Company }[kind] as unknown as Model<{ name: string; slug: string }>;
    const rows = await model.find({ _id: { $in: ids } }).select(select).lean<Record<string, unknown>[]>().exec();
    return new Map(
      rows.map((r) => [
        String(r._id),
        { name: String(r.name), slug: String(r.slug), state: (r.state as string) ?? null, industry: (r.industry as string) ?? null },
      ]),
    );
  },

  /** Keyword suggestions: taxonomy names that contain the text. Case-insensitive, prefix-biased ordering. */
  async suggestNames(q: string, limit: number) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const [companies, skills, categories, locations] = await Promise.all([
      Company.find({ name: rx }).select('slug name').limit(limit).lean<{ slug: string; name: string }[]>().exec(),
      Skill.find({ name: rx }).select('slug name').limit(limit).lean<{ slug: string; name: string }[]>().exec(),
      Category.find({ name: rx, isActive: true }).select('slug name').limit(limit).lean<{ slug: string; name: string }[]>().exec(),
      Location.find({ name: rx }).select('slug name').limit(limit).lean<{ slug: string; name: string }[]>().exec(),
    ]);
    return { companies, skills, categories, locations };
  },

  listActiveCategories() {
    return Category.find({ isActive: true }).sort({ order: 1, name: 1 }).lean().exec();
  },

  listLocations() {
    return Location.find().sort({ isPopular: -1, order: 1, name: 1 }).lean().exec();
  },
};
