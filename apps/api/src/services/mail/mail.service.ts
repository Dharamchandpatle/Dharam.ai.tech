import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { EmailLog } from '../../models';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Short machine tag for logs/tests, e.g. `verify_email`. */
  tag: string;
}

/** Every delivery backend implements this one method. Callers never see which backend is active. */
export interface MailProvider {
  readonly name: 'memory' | 'console' | 'resend' | 'custom';
  send(msg: MailMessage): Promise<void>;
}

/** Captured messages when the memory provider is active (tests). */
export const mailOutbox: MailMessage[] = [];

const memoryProvider: MailProvider = {
  name: 'memory',
  async send(msg) {
    mailOutbox.push(msg);
  },
};

const consoleProvider: MailProvider = {
  name: 'console',
  async send(msg) {
    logger.info({ to: msg.to, subject: msg.subject, tag: msg.tag }, `[mail:console]\n${msg.text}`);
  },
};

const resendProvider: MailProvider = {
  name: 'resend',
  async send(msg) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [msg.to],
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        tags: [{ name: 'category', value: msg.tag }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
  },
};

/** Tests can replace the provider to simulate a failing or different backend. `null` restores the configured one. */
let override: MailProvider | null = null;
export function setMailProviderForTests(provider: MailProvider | null) {
  override = provider;
}

function activeProvider(): MailProvider {
  if (override) return override;
  switch (env.mailTransport) {
    case 'memory':
      return memoryProvider;
    case 'console':
      return consoleProvider;
    case 'resend':
      return resendProvider;
  }
}

/** Masks the local part of an address for logs: "worried.candidate@example.com" becomes "w***@example.com". */
export function maskRecipient(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email.charAt(0)}***${email.slice(at)}`;
}

/**
 * Sends a transactional email and records the attempt in the delivery log. Never throws: a failed delivery is logged, so
 * user-facing flows (register, forgot password) neither fail nor reveal whether an account exists.
 * Returns whether the provider accepted the message.
 */
export interface DeliveryOutcome {
  ok: boolean;
  error: string | null;
  provider: string;
}

/**
 * Hands one message to the active provider and records the attempt. Returns the outcome, including the provider's error,
 * so a caller that retries (the notification queue) can decide what to do next. Never throws.
 */
export async function deliverMessage(msg: MailMessage): Promise<DeliveryOutcome> {
  const provider = activeProvider();
  let ok = true;
  let error: string | null = null;
  try {
    await provider.send(msg);
  } catch (err) {
    ok = false;
    error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    logger.error({ err, tag: msg.tag }, 'Failed to send email');
  }
  try {
    await EmailLog.create({
      provider: provider.name,
      tag: msg.tag,
      to: maskRecipient(msg.to),
      subject: msg.subject.slice(0, 200),
      status: ok ? 'sent' : 'failed',
      error,
    });
  } catch (err) {
    logger.error({ err, tag: msg.tag }, 'Failed to write the email delivery log');
  }
  return { ok, error, provider: provider.name };
}

/**
 * Sends a transactional email and records the attempt in the delivery log. Never throws: a failed delivery is logged, so
 * user-facing flows (register, forgot password) neither fail nor reveal whether an account exists.
 * Returns whether the provider accepted the message.
 */
export async function sendMail(msg: MailMessage): Promise<boolean> {
  return (await deliverMessage(msg)).ok;
}
