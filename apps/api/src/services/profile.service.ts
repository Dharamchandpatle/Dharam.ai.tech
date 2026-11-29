import type {
  ConsentSettings,
  NotificationPreferences,
  profileUpdateSchema,
  UserProfileDTO,
} from '@jobsetu/shared';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import { User } from '../models';
import { taxonomyRepository } from '../repositories/taxonomy.repository';
import { ApiError } from '../utils/api-error';
import { activityService, type ActivityContext } from './activity.service';

type Ref = { _id: Types.ObjectId; slug: string; name: string };
const refs = (list: unknown) => ((list as Ref[] | undefined) ?? []).map((r) => ({ slug: r.slug, name: r.name }));

async function loadUser(id: string) {
  const user = await User.findById(id)
    .select('+googleId +passwordHash')
    .populate([
      { path: 'skills', select: 'slug name' },
      { path: 'preferences.categories', select: 'slug name' },
      { path: 'preferences.locations', select: 'slug name' },
    ])
    .lean();
  if (!user) throw ApiError.unauthorized('Account no longer exists');
  return user;
}

function toProfileDTO(u: Awaited<ReturnType<typeof loadUser>>): UserProfileDTO {
  const n = u.notificationPreferences;
  const c = u.consent;
  return {
    id: u._id.toString(),
    name: u.name,
    email: u.email,
    emailVerified: Boolean(u.emailVerifiedAt),
    phone: u.phone ?? null,
    city: u.city ?? null,
    state: u.state ?? null,
    skills: refs(u.skills),
    preferredLocations: refs(u.preferences?.locations),
    preferredCategories: refs(u.preferences?.categories),
    jobTypes: u.preferences?.jobTypes ?? [],
    workModes: u.preferences?.workModes ?? [],
    experienceLevel: u.preferences?.experienceLevel ?? null,
    graduationYear: u.preferences?.graduationYear ?? null,
    notificationPreferences: {
      email: {
        jobAlerts: n?.email?.jobAlerts ?? true,
        deadlineReminders: n?.email?.deadlineReminders ?? true,
        securityAlerts: n?.email?.securityAlerts ?? true,
        productUpdates: n?.email?.productUpdates ?? false,
      },
      inApp: { jobAlerts: n?.inApp?.jobAlerts ?? true, deadlineReminders: n?.inApp?.deadlineReminders ?? true },
    },
    consent: {
      marketingEmails: c?.marketingEmails ?? false,
      personalization: c?.personalization ?? true,
      analytics: c?.analytics ?? false,
      updatedAt: c?.updatedAt ? new Date(c.updatedAt).toISOString() : null,
    },
    hasPassword: Boolean(u.passwordHash),
    googleLinked: Boolean(u.googleId),
    createdAt: new Date(u.createdAt).toISOString(),
  };
}

export const profileService = {
  get: async (userId: string) => toProfileDTO(await loadUser(userId)),

  async update(userId: string, input: z.output<typeof profileUpdateSchema>, ctx: ActivityContext) {
    const set: Record<string, unknown> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.phone !== undefined) set.phone = input.phone || null;
    if (input.city !== undefined) set.city = input.city;
    if (input.state !== undefined) set.state = input.state;
    if (input.jobTypes !== undefined) set['preferences.jobTypes'] = input.jobTypes;
    if (input.workModes !== undefined) set['preferences.workModes'] = input.workModes;
    if (input.experienceLevel !== undefined) set['preferences.experienceLevel'] = input.experienceLevel;
    if (input.graduationYear !== undefined) set['preferences.graduationYear'] = input.graduationYear;
    // Unknown slugs are dropped silently (taxonomy can change between page load and submit).
    if (input.skills !== undefined) set.skills = await taxonomyRepository.skillIds(input.skills);
    if (input.preferredLocations !== undefined) set['preferences.locations'] = await taxonomyRepository.locationIds(input.preferredLocations);
    if (input.preferredCategories !== undefined) set['preferences.categories'] = await taxonomyRepository.categoryIds(input.preferredCategories);

    if (Object.keys(set).length) {
      await User.updateOne({ _id: userId }, { $set: set }, { runValidators: true });
      await activityService.record('User', userId, 'profile_update', ctx, { fields: Object.keys(set) });
    }
    return this.get(userId);
  },

  async updateNotificationPreferences(userId: string, prefs: NotificationPreferences, ctx: ActivityContext) {
    await User.updateOne({ _id: userId }, { $set: { notificationPreferences: prefs } });
    await activityService.record('User', userId, 'preferences_update', ctx);
    return this.get(userId);
  },

  async updateConsent(userId: string, consent: ConsentSettings, ctx: ActivityContext) {
    await User.updateOne({ _id: userId }, { $set: { consent: { ...consent, updatedAt: new Date() } } });
    await activityService.record('User', userId, 'consent_update', ctx, { ...consent });
    return this.get(userId);
  },
};
