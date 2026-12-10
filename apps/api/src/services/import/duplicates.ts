import type { Types } from 'mongoose';
import { Job } from '../../models';
import type { Candidate } from './validate';

export type DuplicateReason = 'already_imported' | 'same_application_url' | 'same_company_title_location';

export interface DuplicateMatch {
  job: Types.ObjectId;
  reason: DuplicateReason;
}

/**
 * Finds existing jobs a candidate may duplicate. Three signals, strongest first:
 *   1. The same source record was imported before (certain, same source and identifier).
 *   2. The same normalised application link (very strong: two listings do not share one official apply page by accident).
 *   3. The same normalised company, title and city (uncertain: sent to review, never merged automatically).
 * Matches are reported, never acted on here. A person decides.
 */
export async function findDuplicates(candidate: Candidate, sourceId: Types.ObjectId | null): Promise<DuplicateMatch[]> {
  const matches: DuplicateMatch[] = [];
  const live = { status: { $nin: ['archived'] as const } };

  if (sourceId && candidate.sourceIdentifier) {
    const same = await Job.findOne({ ...live, 'attribution.sourceId': sourceId, 'attribution.sourceIdentifier': candidate.sourceIdentifier })
      .select('_id')
      .lean<{ _id: Types.ObjectId }>();
    if (same) matches.push({ job: same._id, reason: 'already_imported' });
  }

  if (candidate.urlKey) {
    const byUrl = await Job.find({ ...live, 'dedupe.urlKey': candidate.urlKey }).select('_id').limit(5).lean<{ _id: Types.ObjectId }[]>();
    for (const j of byUrl) if (!matches.some((m) => String(m.job) === String(j._id))) matches.push({ job: j._id, reason: 'same_application_url' });
  }

  const byKeys = await Job.find({
    ...live,
    'dedupe.companyKey': candidate.companyKey,
    'dedupe.titleKey': candidate.titleKey,
    'dedupe.locationKey': candidate.cityKey,
  })
    .select('_id')
    .limit(5)
    .lean<{ _id: Types.ObjectId }[]>();
  for (const j of byKeys) if (!matches.some((m) => String(m.job) === String(j._id))) matches.push({ job: j._id, reason: 'same_company_title_location' });

  return matches;
}

/** The normalised keys stored on a job, so duplicate checks stay fast and consistent. */
export function dedupeKeysOf(c: { companyKey: string; titleKey: string; cityKey: string; urlKey: string | null }) {
  return { companyKey: c.companyKey, titleKey: c.titleKey, locationKey: c.cityKey, urlKey: c.urlKey };
}
