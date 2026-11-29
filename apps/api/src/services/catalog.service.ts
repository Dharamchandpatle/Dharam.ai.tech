import type { CategoryDTO, LocationDTO, PlatformStatsDTO } from '@jobsetu/shared';
import { Company, Skill } from '../models';
import { jobRepository, publicJobFilter } from '../repositories/job.repository';
import { taxonomyRepository } from '../repositories/taxonomy.repository';
import { toCategory, toLocation } from './mappers';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Read-only catalog: categories, locations, companies and headline stats. */
export const catalogService = {
  async categories(): Promise<CategoryDTO[]> {
    const [categories, counts] = await Promise.all([
      taxonomyRepository.listActiveCategories(),
      jobRepository.countOpenBy('category'),
    ]);
    return categories.map((c) => toCategory(c, counts.get(String(c._id)) ?? 0));
  },

  async locations(): Promise<LocationDTO[]> {
    const [locations, counts] = await Promise.all([
      taxonomyRepository.listLocations(),
      jobRepository.countOpenBy('locations'),
    ]);
    return locations.map((l) => toLocation(l, counts.get(String(l._id)) ?? 0));
  },

  async skills() {
    const rows = await Skill.find({ isActive: true }).sort({ name: 1 }).select('slug name').lean();
    return rows.map((s) => ({ id: s._id.toString(), slug: s.slug, name: s.name }));
  },

  async stats(): Promise<PlatformStatsDTO> {
    const now = new Date();
    const open = publicJobFilter(now);
    const [openJobs, companies, newThisWeek, remoteJobs, internships, governmentJobs] =
      await Promise.all([
        jobRepository.count(open),
        Company.countDocuments().exec(),
        jobRepository.count({ ...open, postedAt: { $gte: new Date(now.getTime() - WEEK_MS) } }),
        jobRepository.count({ ...open, workMode: 'remote' }),
        jobRepository.count({ ...open, jobType: 'internship' }),
        jobRepository.count({ ...open, sector: { $in: ['government', 'psu'] } }),
      ]);
    return { openJobs, companies, newThisWeek, remoteJobs, internships, governmentJobs };
  },
};
