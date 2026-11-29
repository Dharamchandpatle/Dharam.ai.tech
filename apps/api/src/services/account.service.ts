import { BRAND, type deleteAccountSchema } from '@jobsetu/shared';
import type { z } from 'zod';
import {
  AccountActivity,
  Application,
  JobAlert,
  JobView,
  Notification,
  SavedJob,
  Session,
  User,
} from '../models';
import { ApiError } from '../utils/api-error';
import { verifyPassword } from '../utils/password';
import { activityService, type ActivityContext } from './activity.service';
import { alertService } from './alert.service';
import { toApplicationDTO } from './application.service';
import { recordAudit } from './audit.service';
import { sendMail } from './mail/mail.service';
import { mailTemplates } from './mail/templates';
import { toNotificationDTO } from './notification.service';
import { profileService } from './profile.service';
import { historyService, hydrateSaved } from './saved-job.service';

export const accountService = {
  /**
   * Machine-readable copy of all personal data we hold (right of access / portability).
   * Generated on demand and streamed as a JSON download; nothing is stored server-side.
   */
  async exportData(userId: string, ctx: ActivityContext) {
    const [profile, savedRows, applications, alerts, notifications, activity, recentlyViewed] = await Promise.all([
      profileService.get(userId),
      SavedJob.find({ user: userId }).sort({ createdAt: -1 }).lean(),
      Application.find({ user: userId }).sort({ updatedAt: -1 }).lean(),
      alertService.list(userId),
      Notification.find({ recipient: userId, recipientModel: 'User' }).sort({ createdAt: -1 }).lean(),
      activityService.list('User', userId, 1, 500),
      historyService.list(userId, 100),
    ]);
    await activityService.record('User', userId, 'data_export', ctx);
    return {
      exportedAt: new Date().toISOString(),
      service: BRAND.name,
      profile,
      savedJobs: await hydrateSaved(userId, savedRows as never),
      applications: applications.map((a) => toApplicationDTO(a as never)),
      jobAlerts: alerts,
      notifications: notifications.map((n) => toNotificationDTO(n as never)),
      recentlyViewed,
      activity: activity.items,
    };
  },

  /**
   * Permanently deletes personal data and anonymises the account row (kept soft-deleted only so
   * references in immutable logs stay valid). The email becomes free to register again.
   */
  async deleteAccount(userId: string, input: z.output<typeof deleteAccountSchema>, ctx: ActivityContext & { requestId?: string | null }) {
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) throw ApiError.unauthorized('Account no longer exists');
    if (input.confirmEmail !== user.email) {
      throw ApiError.validation([{ path: 'confirmEmail', message: 'This does not match your account email' }]);
    }
    if (user.passwordHash) {
      if (!input.password || !(await verifyPassword(input.password, user.passwordHash))) {
        throw ApiError.validation([{ path: 'password', message: 'Password is incorrect' }]);
      }
    }

    const { email, name } = user;
    await Promise.all([
      SavedJob.deleteMany({ user: userId }),
      Application.deleteMany({ user: userId }),
      JobAlert.deleteMany({ user: userId }).setOptions({ withDeleted: true }),
      JobView.deleteMany({ user: userId }),
      Notification.deleteMany({ recipient: userId, recipientModel: 'User' }),
      AccountActivity.deleteMany({ account: userId, accountModel: 'User' }),
      Session.deleteMany({ account: userId, accountModel: 'User' }),
    ]);
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          name: 'Deleted user',
          email: `deleted+${userId}@deleted.invalid`,
          phone: null,
          city: null,
          state: null,
          avatar: null,
          skills: [],
          preferences: {},
          googleId: null,
          passwordHash: null,
          emailVerification: null,
          passwordReset: null,
          status: 'suspended',
          isDeleted: true,
          deletedAt: new Date(),
          deletedBy: userId,
        },
      },
    );
    await recordAudit({
      actor: { kind: 'User', id: userId },
      action: 'account.delete',
      resource: { type: 'User', id: userId },
      context: { requestId: ctx.requestId ?? null },
    });
    await sendMail(mailTemplates.accountDeleted(email, name));
  },
};
