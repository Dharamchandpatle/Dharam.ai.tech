import { z } from 'zod';

export const WEBSITE_AREAS = {
  home: 'Homepage',
  jobs: 'Job discovery',
  companies: 'Companies',
  articles: 'Articles',
  hiring_updates: 'Hiring updates',
  information: 'Information pages',
} as const;

export const websitePageOpenSchema = z.strictObject({
  area: z.enum(Object.keys(WEBSITE_AREAS) as [WebsiteArea, ...WebsiteArea[]]),
});
export type WebsiteArea = keyof typeof WEBSITE_AREAS;
export interface WebsiteAnalytics {
  total: number;
  days: { date: string; pageOpens: number }[];
  areas: { area: WebsiteArea; pageOpens: number }[];
}

export const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MEDIA_MAX_BYTES = 2 * 1024 * 1024;
export const mediaPathSchema = z.string().regex(/^\/api\/v1\/media\/[0-9a-f]{24}$/, 'Choose a DharamAiTech media asset');
export const mediaLinkSchema = z.union([
  mediaPathSchema,
  z.string().trim().max(500).url('Enter a full URL').refine((value) => /^https?:\/\//i.test(value), 'Use an http or https URL'),
]);

export interface MediaAssetDTO {
  id: string;
  path: string;
  name: string;
  alt: string;
  type: (typeof MEDIA_TYPES)[number];
  bytes: number;
  createdAt: string;
  title?: string | null;
  tags?: string[];
  width?: number | null;
  height?: number | null;
}

export interface BackupInventory {
  status: 'ready' | 'unavailable' | 'unconfigured';
  archives: { name: string; bytes: number; modifiedAt: string }[];
  limit: number;
  verifyMaxBytes: number;
}

export interface AdminUserProfile {
  id: string;
  name: string;
  email: string;
  status: string;
  createdAt: string;
  emailVerifiedAt: string | null;
  savedJobs: number;
  jobAlerts: { frequency: string; active: boolean }[];
  consent: { marketingEmails: boolean; personalization: boolean; analytics: boolean };
  emailPreferences: { jobAlerts: boolean; deadlineReminders: boolean; productUpdates: boolean };
  activity: { id: string; type: string; at: string }[];
}
