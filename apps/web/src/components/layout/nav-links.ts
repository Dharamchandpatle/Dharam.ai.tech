import { ROUTES } from '@/lib/routes';

/**
 * Site navigation. Every destination is a real page or a real filtered query.
 * `NAV_PRIMARY` is the desktop bar order; dropdown content is rendered by the header.
 */
export const NAV_PRIMARY = [
  { key: 'home', label: 'Home', to: ROUTES.home },
  { key: 'all-jobs', label: 'All Jobs', to: ROUTES.jobs, menu: 'jobs' },
  { key: 'freshers', label: 'Freshers', to: ROUTES.freshers },
  { key: 'internships', label: 'Internships', to: ROUTES.internships },
  { key: 'experienced', label: 'Experienced', to: ROUTES.experienced },
  { key: 'remote', label: 'Remote', to: ROUTES.remote },
  { key: 'government', label: 'Government Jobs', to: ROUTES.government, menu: 'government' },
  { key: 'companies', label: 'Companies', to: ROUTES.companies },
  { key: 'hiring-updates', label: 'Hiring Updates', to: ROUTES.hiringUpdates },
  { key: 'articles', label: 'Articles', to: ROUTES.articles },
] as const;

/** Paths that have their own nav item. A job detail page is "All Jobs" because its slug matches none of these. */
export const NAV_OWN_JOB_PATHS = [ROUTES.freshers, ROUTES.internships, ROUTES.experienced, ROUTES.remote, ROUTES.government];

export const FOOTER_JOB_LINKS = [
  { label: 'All jobs', to: ROUTES.jobs },
  { label: 'Fresher jobs', to: ROUTES.freshers },
  { label: 'Internships', to: ROUTES.internships },
  { label: 'Experienced jobs', to: ROUTES.experienced },
  { label: 'Remote jobs', to: ROUTES.remote },
  { label: 'Government & PSU', to: ROUTES.government },
  { label: 'Latest jobs', to: ROUTES.latest },
  { label: 'Closing soon', to: ROUTES.closingSoon },
  { label: 'Highest paying', to: ROUTES.highestPaying },
] as const;

export const FOOTER_COMPANY_LINKS = [
  { label: 'Browse companies', to: ROUTES.companies },
  { label: 'Hiring updates', to: ROUTES.hiringUpdates },
  { label: 'Articles', to: ROUTES.articles },
  { label: 'Advertise with us', to: ROUTES.advertise },
  { label: 'Employers: post a job', to: ROUTES.employerRegister },
] as const;

export const FOOTER_SUPPORT_LINKS = [
  { label: 'About JobSetu', to: ROUTES.about },
  { label: 'FAQ', to: ROUTES.faq },
  { label: 'Contact', to: ROUTES.contact },
  { label: 'Report a job', to: ROUTES.reportJob },
  { label: 'System status', to: ROUTES.status },
] as const;

export const FOOTER_LEGAL_LINKS = [
  { label: 'Privacy policy', to: ROUTES.privacy },
  { label: 'Terms of service', to: ROUTES.terms },
  { label: 'Disclaimer', to: ROUTES.disclaimer },
] as const;
