import type { FilterQuery, Types } from 'mongoose';
import { Company, type ICompany } from '../models';

const BASIC = 'name slug logo type isVerified isFeatured industry website';

export const companyRepository = {
  async findAdminPage(filter: FilterQuery<ICompany>, skip: number, limit: number) {
    const [rows, total] = await Promise.all([
      Company.find(filter).sort({ name: 1, _id: 1 }).skip(skip).limit(limit)
        .select(`${BASIC} description size headquarters foundedYear socialLinks isDeleted`).lean(),
      Company.countDocuments(filter),
    ]);
    return { rows, total };
  },
  /** Active companies matching a filter, unpaginated. The directory paginates after counting openJobs in memory. */
  findAllMatching(filter: FilterQuery<ICompany>) {
    return Company.find(filter).select(`${BASIC} description size headquarters foundedYear socialLinks`).lean().exec();
  },

  findBySlug(slug: string) {
    return Company.findOne({ slug }).lean().exec();
  },

  findById(id: string) {
    return Company.findById(id).exec();
  },

  findByIds(ids: Types.ObjectId[]) {
    return Company.find({ _id: { $in: ids } }).select(BASIC).lean().exec();
  },

  /** Companies whose name or website host might collide with a new one. Small enough to read whole. */
  findAllBasics() {
    return Company.find().select('name slug website isVerified').lean().exec();
  },

  create(data: Partial<ICompany>) {
    return Company.create(data);
  },
};
