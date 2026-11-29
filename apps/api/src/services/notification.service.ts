import type { AccountKind, NotificationDTO, NotificationType } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { logger } from '../config/logger';
import { Notification } from '../models';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';

export interface NewNotification {
  type: NotificationType;
  title: string;
  message?: string | null;
  /** Relative web path. */
  link?: string | null;
  data?: Record<string, unknown> | null;
}

type Lean = {
  _id: Types.ObjectId;
  type: NotificationType;
  title: string;
  message?: string | null;
  link?: string | null;
  readAt?: Date | null;
  createdAt: Date;
};

export const toNotificationDTO = (n: Lean): NotificationDTO => ({
  id: n._id.toString(),
  type: n.type,
  title: n.title,
  message: n.message ?? null,
  link: n.link ?? null,
  readAt: n.readAt ? n.readAt.toISOString() : null,
  createdAt: new Date(n.createdAt).toISOString(),
});

/** All reads/writes are scoped to the recipient, so one user can never touch another's feed. */
export const notificationService = {
  async create(kind: AccountKind, recipient: Types.ObjectId | string, input: NewNotification) {
    try {
      await Notification.create({ recipient, recipientModel: kind, channel: 'in_app', ...input });
    } catch (err) {
      logger.error({ err, type: input.type }, 'Failed to create notification');
    }
  },

  async list(kind: AccountKind, recipient: string, opts: { page: number; limit: number; unread?: boolean }) {
    const filter = { recipient, recipientModel: kind, ...(opts.unread && { readAt: null }) };
    const [rows, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(skipFor(opts.page, opts.limit)).limit(opts.limit).lean<Lean[]>(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipient, recipientModel: kind, readAt: null }),
    ]);
    return { items: rows.map(toNotificationDTO), pagination: buildPagination(opts.page, opts.limit, total), unreadCount };
  },

  unreadCount: (kind: AccountKind, recipient: string) =>
    Notification.countDocuments({ recipient, recipientModel: kind, readAt: null }),

  async markRead(kind: AccountKind, recipient: string, id: string) {
    const n = await Notification.findOneAndUpdate(
      { _id: id, recipient, recipientModel: kind },
      { $set: { readAt: new Date() } },
      { new: true },
    ).lean<Lean>();
    if (!n) throw ApiError.notFound('Notification');
    return toNotificationDTO(n);
  },

  async markAllRead(kind: AccountKind, recipient: string) {
    const res = await Notification.updateMany(
      { recipient, recipientModel: kind, readAt: null },
      { $set: { readAt: new Date() } },
    );
    return res.modifiedCount;
  },

  async remove(kind: AccountKind, recipient: string, id: string) {
    const res = await Notification.deleteOne({ _id: id, recipient, recipientModel: kind });
    if (!res.deletedCount) throw ApiError.notFound('Notification');
  },
};
