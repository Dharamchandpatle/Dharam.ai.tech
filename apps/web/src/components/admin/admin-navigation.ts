import {
  ActivityIcon, BarChart3Icon, BellIcon, BriefcaseIcon, Building2Icon, FolderTreeIcon,
  LayoutDashboardIcon, MegaphoneIcon, NewspaperIcon, SettingsIcon, ShieldIcon, UsersIcon,
  WorkflowIcon, type LucideIcon,
} from 'lucide-react';

export interface AdminLink {
  label: string;
  to: string;
  permission: string;
  alsoRequires?: string;
}

interface AdminGroup {
  label: string;
  icon: LucideIcon;
  links: AdminLink[];
}

const link = (label: string, to: string, permission: string): AdminLink => ({ label, to, permission });

export const ADMIN_GROUPS: AdminGroup[] = [
  { label: 'Overview', icon: LayoutDashboardIcon, links: [
    link('Dashboard', '/admin', 'analytics:read'), link('Activity feed', '/admin/audit', 'audit_log:read'),
    link('Notifications', '/admin/notifications', 'notification:read'),
  ] },
  { label: 'Job management', icon: BriefcaseIcon, links: [
    link('All jobs', '/admin/jobs', 'job:read'), link('Create job', '/admin/jobs/new', 'job:create'),
    { ...link('AI Smart Import', '/admin/jobs/ai-import', 'ai:extract_job'), alsoRequires: 'job:create' },
    link('Draft jobs', '/admin/jobs?status=draft', 'job:read'), link('Pending approval', '/admin/jobs?status=pending_review', 'job:read'),
    link('Approved jobs', '/admin/jobs?status=approved', 'job:read'),
    link('Published jobs', '/admin/jobs?status=published', 'job:read'), link('Scheduled jobs', '/admin/jobs?queue=scheduled', 'job:read'),
    link('Featured jobs', '/admin/jobs?featured=true', 'job:read'), link('Closing soon', '/admin/jobs?queue=closing_soon', 'job:read'),
    link('Expired jobs', '/admin/jobs?status=expired', 'job:read'), link('Rejected submissions', '/admin/review?status=rejected', 'submission:read'),
    link('Rejected jobs', '/admin/jobs?status=rejected', 'job:read'),
    link('Archived jobs', '/admin/jobs?status=archived', 'job:read'), link('Reported jobs', '/admin/review?tab=reports&targetType=Job', 'report:read'),
    link('Job imports', '/admin/imports?tab=upload', 'import:import'),
  ] },
  { label: 'Company management', icon: Building2Icon, links: [
    link('All companies', '/admin/companies', 'company:read'), link('Add company', '/admin/companies/new', 'company:manage'),
    { ...link('AI Company Import', '/admin/companies/ai-import', 'ai:extract_company'), alsoRequires: 'company:update' },
    link('Verified companies', '/admin/companies?verified=true', 'company:read'), link('Pending verification', '/admin/company-verifications', 'company:read'),
    link('Featured companies', '/admin/companies?featured=true', 'company:read'),
    link('Company reports', '/admin/review?tab=company-reports', 'report:read'),
  ] },
  { label: 'User management', icon: UsersIcon, links: [
    link('All users', '/admin/people', 'user:read'), link('Active users', '/admin/people?status=active', 'user:read'),
    link('Pending users', '/admin/people?status=pending', 'user:read'),
    link('Suspended users', '/admin/people?status=suspended', 'user:read'), link('Verified users', '/admin/people?verified=true', 'user:read'),
    link('User activity', '/admin/activity?kind=User', 'audit_log:read'),
  ] },
  { label: 'Employer management', icon: Building2Icon, links: [
    link('All employers', '/admin/employers', 'employer:read'), link('Employer applications', '/admin/employers?status=pending', 'employer:read'),
    link('Company verification', '/admin/company-verifications', 'company:read'), link('Employer job submissions', '/admin/review?tab=submissions&source=Employer', 'submission:read'),
    link('Employer activity', '/admin/activity?kind=Employer', 'audit_log:read'),
  ] },
  { label: 'Categories & Filters', icon: FolderTreeIcon, links: [
    link('Job categories', '/admin/taxonomy/categories', 'category:read'), link('Skills', '/admin/taxonomy/skills', 'skill:read'),
    link('Locations', '/admin/taxonomy/locations', 'location:read'),
    link('Countries', '/admin/taxonomy/locations?type=country', 'location:read'), link('States', '/admin/taxonomy/locations?type=state', 'location:read'),
    link('Cities', '/admin/taxonomy/locations?type=city', 'location:read'), link('Job and employment types', '/admin/taxonomy/reference/jobType', 'job:read'),
    link('Experience levels', '/admin/taxonomy/reference/experienceLevel', 'job:read'), link('Work modes', '/admin/taxonomy/reference/workMode', 'job:read'),
    link('Qualifications', '/admin/taxonomy/reference/qualifications', 'job:read'), link('Graduation batches', '/admin/taxonomy/reference/batches', 'job:read'),
    link('Industries', '/admin/taxonomy/reference/industries', 'company:read'),
  ] },
  { label: 'Content management', icon: NewspaperIcon, links: [
    link('AI Universal Importer', '/admin/content/ai-importer', 'ai:universal_import'),
    link('CMS overview', '/admin/content', 'article:read'), link('Homepage builder', '/admin/content/edit/home', 'setting:read'),
    link('FAQ management', '/admin/content/edit/faq', 'setting:read'), link('Footer', '/admin/content/edit/footer', 'setting:read'),
    link('Website Branding', '/admin/content/edit/branding', 'setting:read'),
    link('Navigation', '/admin/content/edit/navigation', 'setting:read'), link('Static pages', '/admin/content/pages', 'setting:read'),
    link('Articles', '/admin/articles', 'article:read'),
    link('Hiring updates', '/admin/articles?category=hiring_news', 'article:read'),
    link('Government job updates', '/admin/articles?category=government_notification', 'article:read'),
    link('Banners and promotions', '/admin/content/edit/banners', 'setting:read'), link('Announcements', '/admin/announcements', 'notification:read'),
    link('Media Library', '/admin/content/media', 'article:read'),
  ] },
  { label: 'Marketing and SEO', icon: MegaphoneIcon, links: [
    link('SEO dashboard', '/admin/seo', 'setting:read'), link('SEO settings', '/admin/settings?group=seo', 'setting:read'),
    link('URL redirects', '/admin/seo/redirects', 'setting:read'),
    link('Page metadata', '/admin/seo?section=metadata', 'setting:read'), link('Sitemaps', '/admin/seo?section=sitemaps', 'setting:read'),
    link('Community links', '/admin/settings?group=community', 'setting:read'), link('Campaigns', '/admin/announcements?category=marketing', 'notification:read'),
    link('Newsletter subscribers', '/admin/newsletter', 'notification:read'),
    link('Advertisements', '/admin/content/edit/banners', 'setting:read'),
  ] },
  { label: 'Automation', icon: WorkflowIcon, links: [
    link('Job import sources', '/admin/imports', 'import:read'), link('Import history', '/admin/imports?tab=history', 'import:read'),
    link('Duplicate detection', '/admin/imports?tab=duplicates', 'import:read'), link('Scheduled publishing', '/admin/jobs?queue=scheduled', 'job:read'),
    link('Expiry management', '/admin/jobs?status=expired', 'job:read'), link('Background tasks', '/admin/imports?tab=health', 'import:read'),
    link('Notification scheduler', '/admin/announcements?status=scheduled', 'notification:read'),
    link('Broken application links', '/admin/seo?section=links', 'setting:read'),
  ] },
  { label: 'Analytics', icon: BarChart3Icon, links: [
    link('Analytics overview', '/admin/analytics', 'analytics:read'), link('Website Analytics', '/admin/analytics/website', 'analytics:read'),
    link('Job analytics', '/admin/analytics?section=jobs', 'analytics:read'), link('Company analytics', '/admin/analytics?section=companies', 'analytics:read'),
    link('User analytics', '/admin/analytics?section=users', 'analytics:read'), link('Application click analytics', '/admin/analytics?section=applications', 'analytics:read'),
    link('Search analytics', '/admin/analytics?section=search', 'analytics:read'), link('Content analytics', '/admin/analytics?section=content', 'analytics:read'),
  ] },
  { label: 'Security', icon: ShieldIcon, links: [
    link('Staff and roles', '/admin/people?tab=staff', 'admin:read'), link('Roles and permissions', '/admin/people?tab=roles', 'role:read'),
    link('Login history', '/admin/activity?type=login', 'audit_log:read'), link('Active sessions', '/admin/sessions', 'admin:read'),
    link('Security events', '/admin/activity', 'audit_log:read'),
    link('Audit log', '/admin/audit?view=all', 'audit_log:read'),
  ] },
  { label: 'System', icon: SettingsIcon, links: [
    link('General settings', '/admin/settings', 'setting:read'), link('Website defaults and features', '/admin/content/edit/preferences', 'setting:read'),
    link('Maintenance mode', '/admin/settings?group=maintenance', 'setting:read'),
    link('Integrations', '/admin/integrations', 'setting:read'), link('Authentication settings', '/admin/integrations?section=auth', 'setting:read'),
    link('Email settings', '/admin/integrations?section=email', 'setting:read'), link('Email logs', '/admin/email-logs', 'audit_log:read'),
    link('System health', '/admin/health', 'setting:read'),
    link('Storage Settings', '/admin/storage', 'setting:read'), link('Backup Management', '/admin/backups', '*:manage'),
  ] },
];

export const ADMIN_ACTIONS: (AdminLink & { description: string })[] = [
  { ...link('Create job', '/admin/jobs/new', 'job:create'), description: 'Enter a new job listing.' },
  { ...link('Add company', '/admin/companies/new', 'company:manage'), description: 'Create a company profile.' },
  { ...link('AI Import', '/admin/jobs/ai-import', 'ai:extract_job'), alsoRequires: 'job:create', description: 'Extract job details into a draft for review.' },
  { ...link('Review submissions', '/admin/review?tab=submissions', 'submission:read'), description: 'Open the job submission review queue.' },
  { ...link('Create article', '/admin/articles/new', 'article:create'), description: 'Write an article or hiring update.' },
  { ...link('Create announcement', '/admin/announcements/new', 'notification:create'), description: 'Draft a message for site users.' },
  { ...link('Edit banners', '/admin/content/edit/banners', 'setting:configure'), alsoRequires: 'setting:read', description: 'Update banners and promotions.' },
  { ...link('Import jobs', '/admin/imports?tab=upload', 'import:import'), description: 'Preview a CSV or Excel upload.' },
  { ...link('Manage reports', '/admin/review?tab=reports', 'report:read'), description: 'Triage reports submitted by readers.' },
  { ...link('Invite staff', '/admin/staff/new', '*:manage'), description: 'Invite someone to the admin console.' },
];

export const ADMIN_HEADER_LINKS = {
  notifications: { ...link('Notifications', '/admin/notifications', 'notification:read'), icon: BellIcon },
  health: { ...link('System health', '/admin/health', 'setting:read'), icon: ActivityIcon },
};

export function matchAdminLink(item: AdminLink, pathname: string, search: string): number {
  const [path = item.to, query] = item.to.split('?');
  if (pathname !== path && (path === '/admin' || !pathname.startsWith(`${path}/`))) return -1;
  const current = new URLSearchParams(search);
  const criteria = [...new URLSearchParams(query)];
  if (criteria.some(([key, value]) => current.get(key) !== value)) return -1;
  return path.length + criteria.length * 1000;
}
