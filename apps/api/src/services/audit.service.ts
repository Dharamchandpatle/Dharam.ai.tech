import type { ActorModel } from '@jobsetu/shared';
import type { ClientSession, Types } from 'mongoose';
import { logger } from '../config/logger';
import { Admin, AuditLog } from '../models';

export interface AuditEntry {
  actor: { kind: ActorModel; id?: Types.ObjectId | string | null; email?: string | null; role?: string | null };
  /** `noun.verb`, e.g. `auth.login`, `job.publish`. */
  action: string;
  resource: { type: string; id?: Types.ObjectId | string | null };
  changes?: { before?: unknown; after?: unknown };
  metadata?: Record<string, unknown>;
  result?: 'success' | 'failure';
  reason?: string;
  context?: { ip?: string | null; userAgent?: string | null; requestId?: string | null };
}

const SENSITIVE_KEY = /password|token|secret|hash|otp|cookie|authorization|email|phone|address|dateOfBirth|dob|ipAddress/i;
const MAX_TEXT = 500;
const MAX_DEPTH = 4;

/**
 * Makes a change set safe to store. Credential-like keys are replaced with "[redacted]", long text is cut short, and
 * ids become strings. Audit records explain what changed without becoming a second copy of sensitive data.
 */
export function sanitizeForAudit(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as { toHexString?: unknown }).toHexString === 'function') {
    return (value as { toHexString: () => string }).toHexString();
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeForAudit(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      SENSITIVE_KEY.test(k) ? '[redacted]' : sanitizeForAudit(v, depth + 1),
    ]),
  );
}

/** Transactional callers commit the audit entry with the decision. Other callers retain best-effort logging. */
export async function recordAudit(entry: AuditEntry, session?: ClientSession): Promise<void> {
  try {
    let role = entry.actor.role ?? null;
    if (!role && entry.actor.kind === 'Admin' && entry.actor.id) {
      const staff = await Admin.findById(entry.actor.id).session(session ?? null).select('role').populate<{ role: { slug: string } }>('role', 'slug').lean();
      role = staff?.role?.slug ?? null;
    }
    await new AuditLog({
      actor: { ...entry.actor, role },
      action: entry.action,
      resource: entry.resource,
      changes: entry.changes ? (sanitizeForAudit(entry.changes) as AuditEntry['changes']) : null,
      metadata: entry.metadata ? (sanitizeForAudit(entry.metadata) as Record<string, unknown>) : null,
      result: entry.result ?? 'success',
      reason: entry.reason?.slice(0, 200) ?? null,
      ip: entry.context?.ip ?? null,
      userAgent: entry.context?.userAgent?.slice(0, 500) ?? null,
      requestId: entry.context?.requestId ?? null,
    }).save({ session });
  } catch (err) {
    logger.error({ errorType: err instanceof Error ? err.name : 'UnknownError', action: entry.action }, 'Failed to write audit log');
    if (session) throw err;
  }
}
