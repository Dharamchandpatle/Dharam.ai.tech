import type { Types } from 'mongoose';
import { JobEvent, type IJobEvent } from '../models';

export const jobEventRepository = {
  /** Records one measured action. Failures are the caller's to log; this never blocks a page load. */
  record(job: Types.ObjectId, type: IJobEvent['type'], source: IJobEvent['source']) {
    return JobEvent.create({ job, type, source, at: new Date() });
  },

  /** Counts per source for one job over the retention window. Used by the admin stats. */
  countBySource(job: Types.ObjectId, type: IJobEvent['type']) {
    return JobEvent.aggregate<{ _id: string; count: number }>([
      { $match: { job, type } },
      { $group: { _id: '$source', count: { $sum: 1 } } },
    ]).exec();
  },
};
