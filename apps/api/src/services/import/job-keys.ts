import type { Types } from 'mongoose';
import { Location } from '../../models';
import { applicationUrlKey, cityKey, companyKey, titleKey } from './normalize';

/**
 * Computes the duplicate-detection keys for a job from its stored values. Used whenever a job is created or its title,
 * company, location or apply link changes, so the keys never fall out of step with the listing.
 */
export async function dedupeKeysForJob(job: {
  companyName: string;
  title: string;
  applyUrl?: string | null;
  locations?: Types.ObjectId[];
}): Promise<{ companyKey: string; titleKey: string; locationKey: string; urlKey: string | null }> {
  const firstLocation = job.locations?.[0] ? await Location.findById(job.locations[0]).select('name').lean<{ name: string } | null>() : null;
  return {
    companyKey: companyKey(job.companyName),
    titleKey: titleKey(job.title),
    locationKey: cityKey(firstLocation?.name ?? ''),
    urlKey: applicationUrlKey(job.applyUrl ?? null),
  };
}
