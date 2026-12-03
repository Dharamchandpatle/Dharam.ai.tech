import { BRAND } from '@jobsetu/shared';
import type { MailMessage } from './mail.service';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td style="font-size:20px;font-weight:700;color:#1e40af;padding-bottom:16px">${BRAND.name}</td></tr>
<tr><td><h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>${bodyHtml}</td></tr>
<tr><td style="padding-top:24px;font-size:12px;color:#64748b">${BRAND.name} never asks candidates for money. If you didn't request this email, you can ignore it.</td></tr>
</table></td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="background:#1e40af;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${escapeHtml(label)}</a></p>
<p style="font-size:13px;color:#64748b">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(href)}</span></p>`;

export const mailTemplates = {
  verifyEmail(to: string, name: string, link: string, hours: number): MailMessage {
    return {
      to,
      tag: 'verify_email',
      subject: `Verify your email for ${BRAND.name}`,
      html: layout(
        `Welcome, ${name}!`,
        `<p>Confirm your email address to activate job alerts and saved jobs.</p>${button(link, 'Verify email')}<p style="font-size:13px;color:#64748b">This link expires in ${hours} hours.</p>`,
      ),
      text: `Welcome, ${name}!\n\nVerify your email for ${BRAND.name}: ${link}\n\nThis link expires in ${hours} hours.`,
    };
  },

  resetPassword(to: string, name: string, link: string, minutes: number): MailMessage {
    return {
      to,
      tag: 'reset_password',
      subject: `Reset your ${BRAND.name} password`,
      html: layout(
        'Reset your password',
        `<p>Hi ${escapeHtml(name)}, we received a request to reset your password.</p>${button(link, 'Choose a new password')}<p style="font-size:13px;color:#64748b">This link expires in ${minutes} minutes and can be used once.</p>`,
      ),
      text: `Hi ${name},\n\nReset your ${BRAND.name} password: ${link}\n\nThis link expires in ${minutes} minutes. If you didn't ask for this, ignore this email.`,
    };
  },

  passwordChanged(to: string, name: string): MailMessage {
    return {
      to,
      tag: 'password_changed',
      subject: `Your ${BRAND.name} password was changed`,
      html: layout(
        'Password changed',
        `<p>Hi ${escapeHtml(name)}, your password was just changed and you were signed out of all devices.</p><p>If this wasn't you, reset your password immediately.</p>`,
      ),
      text: `Hi ${name},\n\nYour ${BRAND.name} password was changed and all sessions were signed out. If this wasn't you, reset your password immediately.`,
    };
  },

  newSignIn(to: string, name: string, device: string, ip: string | null, settingsLink: string): MailMessage {
    const where = `${device}${ip ? ` (IP ${ip})` : ''}`;
    return {
      to,
      tag: 'new_sign_in',
      subject: `New sign-in to your ${BRAND.name} account`,
      html: layout(
        'New sign-in detected',
        `<p>Hi ${escapeHtml(name)}, your account was just signed in from a new device: <strong>${escapeHtml(where)}</strong>.</p><p>If this was you, no action is needed. If not, change your password and sign out of all devices.</p>${button(settingsLink, 'Review account security')}`,
      ),
      text: `Hi ${name},\n\nNew sign-in from ${where}. If this wasn't you, change your password and sign out of all devices: ${settingsLink}`,
    };
  },

  jobAlertDigest(
    to: string,
    name: string,
    alertName: string,
    jobs: { title: string; companyName: string; location: string; url: string }[],
    total: number,
    viewAllLink: string,
    unsubscribeLink: string,
  ): MailMessage {
    const rows = jobs
      .map(
        (j) =>
          `<tr><td style="padding:10px 0;border-bottom:1px solid #e2e8f0"><a href="${escapeHtml(j.url)}" style="color:#1e40af;font-weight:600;text-decoration:none">${escapeHtml(j.title)}</a><br><span style="font-size:13px;color:#64748b">${escapeHtml(j.companyName)} · ${escapeHtml(j.location)}</span></td></tr>`,
      )
      .join('');
    const more = total > jobs.length ? `<p style="font-size:13px">and ${total - jobs.length} more.</p>` : '';
    return {
      to,
      tag: 'job_alert',
      subject: `${total} new job${total === 1 ? '' : 's'} for “${alertName}”`,
      html: layout(
        `${total} new match${total === 1 ? '' : 'es'} for “${alertName}”`,
        `<p>Hi ${escapeHtml(name)}, here are the latest jobs matching your alert.</p><table role="presentation" width="100%">${rows}</table>${more}${button(viewAllLink, 'See all matching jobs')}<p style="font-size:12px;color:#64748b"><a href="${escapeHtml(unsubscribeLink)}" style="color:#64748b">Stop this alert</a></p>`,
      ),
      text: `Hi ${name},\n\n${total} new jobs for "${alertName}":\n\n${jobs.map((j) => `- ${j.title} — ${j.companyName}, ${j.location}\n  ${j.url}`).join('\n')}\n\nSee all: ${viewAllLink}\nStop this alert: ${unsubscribeLink}`,
    };
  },

  deadlineReminder(to: string, name: string, jobs: { title: string; companyName: string; deadline: string; url: string }[]): MailMessage {
    const items = jobs
      .map((j) => `<li style="margin-bottom:8px"><a href="${escapeHtml(j.url)}" style="color:#1e40af">${escapeHtml(j.title)}</a> — ${escapeHtml(j.companyName)}<br><span style="font-size:13px;color:#b91c1c">Last date: ${escapeHtml(j.deadline)}</span></li>`)
      .join('');
    return {
      to,
      tag: 'deadline_reminder',
      subject: `Closing soon: ${jobs.length} saved job${jobs.length === 1 ? '' : 's'}`,
      html: layout('Saved jobs closing soon', `<p>Hi ${escapeHtml(name)}, these saved jobs close within 2 days:</p><ul>${items}</ul>`),
      text: `Hi ${name},\n\nSaved jobs closing soon:\n${jobs.map((j) => `- ${j.title} — ${j.companyName} (last date ${j.deadline})\n  ${j.url}`).join('\n')}`,
    };
  },

  accountDeleted(to: string, name: string): MailMessage {
    return {
      to,
      tag: 'account_deleted',
      subject: `Your ${BRAND.name} account has been deleted`,
      html: layout('Account deleted', `<p>Hi ${escapeHtml(name)}, your account and personal data (saved jobs, alerts, applications and notifications) have been deleted. You can always browse jobs without an account.</p>`),
      text: `Hi ${name},\n\nYour ${BRAND.name} account and personal data have been deleted.`,
    };
  },

  /** Employer submission moved on: published, changes requested, or rejected. Wording never promises more than the status. */
  submissionDecision(to: string, name: string, title: string, event: 'published' | 'rejected' | 'changes_requested', note: string | null): MailMessage {
    const headline =
      event === 'published' ? 'Your job is live' : event === 'rejected' ? 'Your job was not approved' : 'Changes are needed before review';
    const detail =
      event === 'published'
        ? 'The listing is now visible on DharamAiTech. Candidates can apply through the link you gave.'
        : event === 'rejected'
          ? "The reviewer's reason is below. You can duplicate the listing, fix the issue and submit it again."
          : 'The reviewer asked for changes below. Edit the draft and submit it again to continue the review.';
    const noteHtml = note
      ? `<p style="background:#f1f5f9;border-radius:8px;padding:12px;font-size:14px"><strong>Note from the reviewer:</strong><br>${escapeHtml(note)}</p>`
      : '';
    return {
      to,
      tag: 'submission_decision',
      subject: `${headline}: ${title}`,
      html: layout(headline, `<p>Hello ${escapeHtml(name)},</p><p><strong>${escapeHtml(title)}</strong></p><p>${detail}</p>${noteHtml}`),
      text: `Hello ${name},\n\n${headline}: ${title}\n${detail}\n${note ? `\nNote from the reviewer: ${note}\n` : ''}`,
    };
  },

  /** Invitation to join a company team. The link carries a single-use token that expires. */
  companyInvite(to: string, inviterName: string, companyName: string, roleLabel: string, link: string): MailMessage {
    return {
      to,
      tag: 'company_invite',
      subject: `${inviterName} invited you to ${companyName} on ${BRAND.name}`,
      html: layout(
        `Join ${companyName}`,
        `<p>${escapeHtml(inviterName)} invited you to join <strong>${escapeHtml(companyName)}</strong> as ${escapeHtml(roleLabel)}.</p>${button(link, 'Accept the invitation')}<p style="font-size:13px;color:#64748b">The invitation expires in 7 days. Sign in with this email address to accept it.</p>`,
      ),
      text: `${inviterName} invited you to join ${companyName} as ${roleLabel}.\nAccept within 7 days: ${link}`,
    };
  },

  employerReceived(to: string, name: string, companyName: string): MailMessage {
    return {
      to,
      tag: 'employer_received',
      subject: `We received your ${BRAND.name} employer registration`,
      html: layout(
        `Thanks, ${name}`,
        `<p>Your employer account for <strong>${escapeHtml(companyName)}</strong> is pending verification by our team. We'll email you once it's approved.</p><p>Please also verify your email address using the separate message we sent.</p>`,
      ),
      text: `Thanks, ${name}.\n\nYour employer account for ${companyName} is pending verification. We'll email you once it's approved.`,
    };
  },
};
