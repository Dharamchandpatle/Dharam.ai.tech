/**
 * Site-level facts the UI shows. Anything left `null` renders as an explicit
 * "Coming soon" control, never as a link to a made-up destination.
 */
export const SITE_CONTACT = {
  /** Set once the support mailbox exists. */
  supportEmail: null as string | null,
  /** Shown on the contact page and in the footer. */
  supportNote: 'Reach us about a listing, an account or a bug. We reply within two working days.',
};

/** Popular searches link to real keyword queries. */
export const POPULAR_SEARCHES = [
  'React developer',
  'Data analyst',
  'Customer support',
  'Java',
  'Accountant',
  'Python',
  'Sales executive',
  'Civil engineer',
] as const;

/** Development-only sample data notice. Seed listings are fictional. */
export const SEED_DATA_NOTICE = 'Development preview: listings, companies and salaries are fictional seed data.';
