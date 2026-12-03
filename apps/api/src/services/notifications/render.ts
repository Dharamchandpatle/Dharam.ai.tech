import { BRAND } from '@jobsetu/shared';
import { env } from '../../config/env';

/**
 * Responsive HTML for notification emails. Every value is escaped. Job links go to the official application page when one
 * exists, and the platform listing otherwise. Every message ends with an unsubscribe link and the reason it was sent.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface RenderItem {
  title: string;
  company: string;
  location?: string;
  deadline?: string | null;
  /** The official application link, when the listing has one. */
  applyUrl?: string | null;
  /** The platform listing page. */
  listingUrl: string;
}

export interface RenderInput {
  heading: string;
  intro: string;
  items?: RenderItem[];
  cta?: { label: string; url: string } | null;
  unsubscribeUrl: string | null;
  /** Why this was sent, shown in the footer, for example "because you set up an alert for “Data analyst”". */
  reason: string;
}

export function renderNotificationEmail(input: RenderInput): { subject: string; html: string; text: string } {
  const items = input.items ?? [];
  const rows = items
    .map(
      (j) => `
      <tr><td style="padding:14px 0;border-bottom:1px solid #e2e8f0">
        <div style="font-size:16px;font-weight:600;color:#0f172a">${esc(j.title)}</div>
        <div style="font-size:14px;color:#475569">${esc(j.company)}${j.location ? ` · ${esc(j.location)}` : ''}</div>
        ${j.deadline ? `<div style="font-size:13px;color:#b45309">Apply by ${esc(j.deadline)}</div>` : '<div style="font-size:13px;color:#64748b">No deadline published</div>'}
        <div style="margin-top:8px">
          ${j.applyUrl ? `<a href="${esc(j.applyUrl)}" style="color:#1e40af;font-weight:600">Official application page</a> · ` : ''}<a href="${esc(j.listingUrl)}" style="color:#475569">Details on ${esc(BRAND.name)}</a>
        </div>
      </td></tr>`,
    )
    .join('');
  const cta = input.cta
    ? `<p style="margin:24px 0"><a href="${esc(input.cta.url)}" style="background:#1e40af;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(input.cta.label)}</a></p>`
    : '';
  const unsub = input.unsubscribeUrl
    ? `<a href="${esc(input.unsubscribeUrl)}" style="color:#64748b">Unsubscribe from this type of email</a>`
    : '<span style="color:#64748b">This is a required account message.</span>';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f4f6fb;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px">
<tr><td style="font-size:20px;font-weight:700;color:#1e40af;padding-bottom:12px">${esc(BRAND.name)}</td></tr>
<tr><td><h1 style="font-size:20px;margin:0 0 12px">${esc(input.heading)}</h1><p style="font-size:15px;line-height:1.5;margin:0 0 8px">${esc(input.intro)}</p></td></tr>
${rows ? `<tr><td><table role="presentation" width="100%">${rows}</table></td></tr>` : ''}
<tr><td>${cta}</td></tr>
<tr><td style="padding-top:20px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.6">
<p style="margin:0 0 8px">${esc(input.reason)}</p>
<p style="margin:0 0 8px">${esc(BRAND.name)} never asks candidates for money or bank details. Apply only through the official page.</p>
<p style="margin:0">${unsub}</p>
</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    input.heading,
    '',
    input.intro,
    '',
    ...items.flatMap((j) => [
      `- ${j.title} — ${j.company}${j.location ? `, ${j.location}` : ''}`,
      `  Deadline: ${j.deadline ?? 'not published'}`,
      j.applyUrl ? `  Official application page: ${j.applyUrl}` : `  Details: ${j.listingUrl}`,
    ]),
    '',
    input.cta ? `${input.cta.label}: ${input.cta.url}` : '',
    input.reason,
    input.unsubscribeUrl ? `Unsubscribe: ${input.unsubscribeUrl}` : '',
  ]
    .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
    .join('\n');

  return { subject: input.heading, html, text };
}

/** Where a one-click unsubscribe for a category goes. Served by the API, so it works without the web app. */
export const unsubscribeUrlFor = (token: string) => `${(env.PUBLIC_API_ORIGIN || env.WEB_APP_URL).replace(/\/$/, '')}/api/v1/notifications/unsubscribe?token=${encodeURIComponent(token)}`;
