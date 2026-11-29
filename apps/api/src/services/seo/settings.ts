import { DEFAULT_LANDING_MIN_JOBS, SEO_SETTING_KEYS } from '@jobsetu/shared';
import { SystemSetting } from '../../models';

export interface SeoSettings {
  /** False tells every search engine to leave the whole site alone. Pages also say noindex. */
  indexingEnabled: boolean;
  /** Minimum live jobs before a city, category, skill or landing page is indexable. */
  landingMinJobs: number;
}

/** Reads SEO controls from the settings table. A missing row uses the safe default: indexing on, thin pages held back. */
export async function seoSettings(): Promise<SeoSettings> {
  const rows = await SystemSetting.find({ key: { $in: Object.values(SEO_SETTING_KEYS) } })
    .select('key value')
    .lean<{ key: string; value: unknown }[]>();
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const indexing = byKey.get(SEO_SETTING_KEYS.indexingEnabled);
  const min = byKey.get(SEO_SETTING_KEYS.landingMinJobs);
  return {
    indexingEnabled: typeof indexing === 'boolean' ? indexing : true,
    landingMinJobs: typeof min === 'number' && Number.isFinite(min) && min >= 1 ? Math.floor(min) : DEFAULT_LANDING_MIN_JOBS,
  };
}
