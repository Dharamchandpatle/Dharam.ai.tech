/**
 * Single source of truth for public URLs. Components build links through these helpers,
 * so a route change is made once here. `scripts/check-routes.mjs` verifies every link against router.tsx.
 */
const enc = encodeURIComponent;

export const ROUTES = {
  home: '/',
  jobs: '/jobs',
  freshers: '/jobs/freshers',
  internships: '/jobs/internships',
  experienced: '/jobs/experienced',
  remote: '/jobs/remote',
  government: '/jobs/government',
  closingSoon: '/jobs/closing-soon',
  latest: '/jobs/latest',
  highestPaying: '/jobs/highest-paying',
  companies: '/companies',
  hiringUpdates: '/hiring-updates',
  articles: '/articles',
  about: '/about',
  contact: '/contact',
  advertise: '/advertise',
  privacy: '/privacy-policy',
  terms: '/terms-of-service',
  disclaimer: '/disclaimer',
  faq: '/faq',
  reportJob: '/report-job',
  status: '/status',
  login: '/login',
  register: '/register',
  employerRegister: '/employer/register',
} as const;

export const paths = {
  job: (slug: string) => `/jobs/${enc(slug)}`,
  jobsByLocation: (slug: string) => `/jobs/location/${enc(slug)}`,
  jobsByState: (slug: string) => `/jobs/state/${enc(slug)}`,
  jobsByCategory: (slug: string) => `/jobs/category/${enc(slug)}`,
  jobsBySkill: (slug: string) => `/jobs/skill/${enc(slug)}`,
  jobsByCompany: (slug: string) => `/jobs/company/${enc(slug)}`,
  jobsByBatch: (year: number | string) => `/jobs/batch/${enc(String(year))}`,
  company: (slug: string) => `/companies/${enc(slug)}`,
  hiringUpdate: (slug: string) => `/hiring-updates/${enc(slug)}`,
  article: (slug: string) => `/articles/${enc(slug)}`,
  reportJobFor: (slug: string) => `/report-job?job=${enc(slug)}`,
  /** Keyword search result page. */
  search: (q: string) => `/jobs?q=${enc(q)}`,
} as const;

/** Batch years offered in menus: the previous, current and next graduating batch. */
export function batchYears(now = new Date()): number[] {
  const y = now.getFullYear();
  return [y - 1, y, y + 1];
}
