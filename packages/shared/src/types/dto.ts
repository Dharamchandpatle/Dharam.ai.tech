import type {
  ActivityType,
  AlertFrequency,
  ApplicationStatus,
  ApplyMethod,
  CompanySize,
  CompanyType,
  ContentStatus,
  ExperienceLevel,
  JobSector,
  JobType,
  LocationType,
  NotificationType,
  SalaryPeriod,
  WorkMode,
} from '../constants/enums';
import type { EducationLevel, JobStatus } from '../constants/enums';
import type { ConsentSettings, NotificationPreferences } from '../schemas/me';

/** Public (unauthenticated) read models returned by the API. Dates are ISO strings. */

export interface CompanySummaryDTO {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  type: CompanyType;
  isVerified: boolean;
}

export interface CompanyDTO extends CompanySummaryDTO {
  isFeatured?: boolean;
  website: string | null;
  description: string | null;
  industry: string | null;
  size: CompanySize | null;
  headquarters: string | null;
  foundedYear: number | null;
  openJobs: number;
  careersUrl?: string | null;
  coverUrl?: string | null;
  officeLocations?: string[];
  seo?: { metaTitle: string | null; metaDescription: string | null } | null;
}

export interface CategoryDTO {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  openJobs: number;
}

export interface LocationDTO {
  id: string;
  name: string;
  slug: string;
  state: string | null;
  type: LocationType;
  isPopular: boolean;
  openJobs: number;
}

export interface SkillDTO {
  id: string;
  name: string;
  slug: string;
}

export interface SalaryDTO {
  min: number | null;
  max: number | null;
  currency: string;
  period: SalaryPeriod;
  isDisclosed: boolean;
}

export interface JobListItemDTO {
  id: string;
  slug: string;
  title: string;
  company: CompanySummaryDTO;
  category: Pick<CategoryDTO, 'id' | 'name' | 'slug'> | null;
  locations: (Pick<LocationDTO, 'id' | 'name' | 'slug'> & { country?: string; type?: LocationType })[];
  jobType: JobType;
  workMode: WorkMode;
  experienceLevel: ExperienceLevel;
  experience: { min: number; max: number | null };
  sector: JobSector;
  salary: SalaryDTO;
  skills: SkillDTO[];
  batches: number[];
  /** Education levels the listing asks for. Empty means none stated. */
  educationLevels: EducationLevel[];
  isFeatured: boolean;
  isUrgent: boolean;
  isRecruitmentDrive: boolean;
  postedAt: string;
  lastDateToApply: string | null;
}

export interface GovernmentDetailsDTO {
  department: string | null;
  advertisementNumber: string | null;
  totalVacancies: number | null;
  applicationFee: string | null;
  ageLimit: string | null;
  selectionProcess: string[];
  officialNotificationUrl: string | null;
}

export interface JobDetailDTO extends JobListItemDTO {
  deadlineHasTime?: boolean;
  description: string;
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  qualifications: string[];
  applyMethod: ApplyMethod;
  status: JobStatus;
  lifecycle: JobLifecycleDTO;
  /** Skills the employer lists as a plus. Empty when none are stated. */
  preferredSkills: SkillDTO[];
  /** Only present for `external`; email jobs expose `applyEmail`. */
  applyUrl: string | null;
  applyEmail: string | null;
  openings: number | null;
  government: GovernmentDetailsDTO | null;
  drive: { date: string | null; venue: string | null } | null;
  tags: string[];
  views: number;
  seo?: { metaTitle: string | null; metaDescription: string | null; socialImage?: string | null } | null;
  officialSourceUrl?: string | null;
  company: CompanyDTO;
}

export type AccountKind = 'User' | 'Employer' | 'Admin';

/** The signed-in account as returned by `/auth/*` endpoints. Never contains secrets. */
export interface AuthAccountDTO {
  id: string;
  kind: AccountKind;
  name: string;
  email: string;
  phone: string | null;
  emailVerified: boolean;
  status: 'pending' | 'active' | 'suspended';
  createdAt: string;
  /** Employer only. */
  companyName?: string | null;
  /** Admin only. */
  role?: { slug: string; name: string };
  permissions?: string[];
}

// ---------- Job seeker workspace ----------
type Ref = { slug: string; name: string };

export interface UserProfileDTO {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string | null;
  city: string | null;
  state: string | null;
  skills: Ref[];
  preferredLocations: Ref[];
  preferredCategories: Ref[];
  jobTypes: JobType[];
  workModes: WorkMode[];
  experienceLevel: ExperienceLevel | null;
  graduationYear: number | null;
  notificationPreferences: NotificationPreferences;
  consent: ConsentSettings & { updatedAt: string | null };
  hasPassword: boolean;
  googleLinked: boolean;
  createdAt: string;
}

/** Minimal job info kept on personal records so they survive the job expiring. */
export interface JobSnapshotDTO {
  slug: string;
  title: string;
  companyName: string;
}

export interface SavedJobDTO {
  id: string;
  savedAt: string;
  note: string | null;
  remindBeforeDeadline: boolean;
  /** Linked application-tracker status, or null when untracked. */
  status: ApplicationStatus | null;
  applicationId: string | null;
  snapshot: JobSnapshotDTO;
  /** Full live listing; null when the job has expired, closed or been removed. */
  job: JobListItemDTO | null;
}

export interface RecentlyViewedDTO {
  viewedAt: string;
  snapshot: JobSnapshotDTO;
  job: JobListItemDTO | null;
}

export interface JobAlertDTO {
  id: string;
  name: string;
  keywords: string | null;
  skills: Ref[];
  locations: Ref[];
  categories: Ref[];
  jobTypes: JobType[];
  workModes: WorkMode[];
  experienceLevels: ExperienceLevel[];
  sectors: JobSector[];
  salaryMin: number | null;
  salaryMax: number | null;
  frequency: AlertFrequency;
  isActive: boolean;
  lastSentAt: string | null;
  /** Open jobs matching right now. */
  matchCount: number;
  createdAt: string;
}

export interface ApplicationDTO {
  id: string;
  jobTitle: string;
  companyName: string;
  location: string | null;
  applicationUrl: string | null;
  appliedAt: string | null;
  status: ApplicationStatus;
  notes: string | null;
  /** Linked DharamAiTech listing, if any (may have expired). */
  jobSlug: string | null;
  statusHistory: { status: ApplicationStatus; changedAt: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  title: string;
  message: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** A signed-in device. The device label is derived from the user agent; IP addresses are never shown. */
export interface SessionDTO {
  id: string;
  device: string | null;
  createdAt: string;
  lastUsedAt: string;
  /** True for the device making this request. It is ended with sign-out, not with revoke. */
  isCurrent: boolean;
}

export interface ActivityDTO {
  id: string;
  type: ActivityType;
  /** Partially masked, e.g. "203.0.113.x". */
  ip: string | null;
  device: string | null;
  createdAt: string;
}

export interface DashboardSummaryDTO {
  counts: {
    savedJobs: number;
    activeAlerts: number;
    unreadNotifications: number;
    applications: number;
  };
  applicationsByStatus: Record<ApplicationStatus, number>;
  /** Saved jobs closing within 7 days, soonest first. */
  closingSoon: SavedJobDTO[];
  recentlyViewed: RecentlyViewedDTO[];
  recentNotifications: NotificationDTO[];
  /** Suggestions from profile preferences (only when personalisation consent is on). */
  recommended: JobListItemDTO[];
}

export interface PlatformStatsDTO {
  openJobs: number;
  companies: number;
  newThisWeek: number;
  remoteJobs: number;
  internships: number;
  governmentJobs: number;
}

// ---------- Job detail lifecycle, related jobs and company profiles ----------

/** Status flags for a listing. Each is derived from stored data, never guessed. */
export interface JobLifecycleDTO {
  /** Published within the last seven days. */
  isNew: boolean;
  /** Deadline falls within the next seven days (today included). */
  isClosingSoon: boolean;
  /** Past its last date to apply, or marked expired. */
  isExpired: boolean;
  /** Closed by the employer or by staff. */
  isClosed: boolean;
  /** The company is verified by DharamAiTech staff. */
  isCompanyVerified: boolean;
  /** Apply link is shown. False for expired and closed listings. */
  canApply: boolean;
}

export interface RelatedJobsDTO {
  sameCompany: JobListItemDTO[];
  sameCategory: JobListItemDTO[];
  sameLocation: JobListItemDTO[];
  similarSkills: JobListItemDTO[];
}

/** Hiring figures for a company. Derived from its open listings only. */
export interface CompanyHiringStatsDTO {
  openJobs: number;
  newThisWeek: number;
  closingSoon: number;
  walkInDrives: number;
  /** Listings that publish a salary, out of all open listings. Undisclosed pay is never averaged in. */
  salaryDisclosedCount: number;
  /** Lowest annual figure among disclosed listings, in rupees, or null when none disclose pay. */
  salaryMinAnnual: number | null;
  /** Highest annual figure among disclosed listings, in rupees, or null when none disclose pay. */
  salaryMaxAnnual: number | null;
}

export interface CompanyDetailDTO extends CompanyDTO {
  socialLinks: { linkedin: string | null; twitter: string | null; officialProfile?: string | null };
  stats: CompanyHiringStatsDTO;
  /** Each list is counted from this company's open listings. Empty means none stated. */
  locations: { value: string; label: string; count: number }[];
  categories: { value: string; label: string; count: number }[];
  jobTypes: { value: string; label: string; count: number }[];
  batches: { value: string; label: string; count: number }[];
}

export interface CompanyDuplicateCandidateDTO {
  id: string;
  name: string;
  slug: string;
  website: string | null;
  reason: 'same-name' | 'same-website';
}

/** Public article summary. Only published articles are ever returned to visitors. */
export interface ArticleSummaryDTO {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  category: string;
  tags: string[];
  coverImageUrl: string | null;
  publishedAt: string;
  readMinutes: number;
}

/** Full article: summary plus the plain-text body, split into paragraphs. */
export interface ArticleDetailDTO extends ArticleSummaryDTO {
  paragraphs: string[];
  markdown?: string | null;
  coverAlt?: string;
  authorName?: string | null;
  officialSourceUrl?: string | null;
  relatedJobs?: { title: string; slug: string }[];
  relatedCompanies?: { name: string; slug: string }[];
  views: number;
  seo: { metaTitle: string | null; metaDescription: string | null; noindex: boolean; canonicalUrl: string | null; socialImage?: string | null } | null;
}

/** Staff view of an article in any status. */
export interface AdminArticleDTO extends ArticleDetailDTO {
  status: ContentStatus;
  updatedAt: string;
  createdAt: string;
  publishAt?: string | null;
  revisions?: { id: string; at: string }[];
}
