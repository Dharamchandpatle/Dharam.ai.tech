# Notifications and engagement

## How a message is sent

1. A feature calls `enqueue()` in `apps/api/src/services/notifications/delivery.service.ts` with an **idempotency key**.
   A repeated key creates nothing (`status: duplicate`).
2. `enqueue()` applies the rules that can stop a message before it is queued:
   suspended account, email not verified (ordinary email only), category switched off, marketing without consent,
   daily email cap (ordinary email only), and quiet hours (the message is deferred, not dropped).
   A suppressed message is recorded with its reason.
3. A background tick (`jobs/scheduler.ts`, every 2 minutes) calls `processQueue()`. It claims rows atomically, looks up the
   recipient's address at send time, and sends through the mail provider. Failures retry after 5, 15, 60 and 240 minutes,
   then stop at `failed` for administrator review.
4. Once a message is sent, its body is cleared. The delivery row keeps the category, status, attempts, provider name,
   click count and a masked recipient, and expires after 180 days.

Job-alert digests, saved-job deadline reminders, employer submission updates, application follow-ups and announcements go
through the queue. Account and security email uses the existing direct mail path, and an authorized staff member can send a
single test email to their own address.

## Categories

| Category | Who can turn it off | Notes |
| --- | --- | --- |
| `account_security` | No | Transactional. Ignores quiet hours, the daily cap and verification. |
| `submission_updates` | No | Transactional. Employer listing decisions. |
| `job_alerts` | Yes | Digests, one per alert per run. Each email has a link that stops that alert only. |
| `deadline_reminders` | Yes | One message per group of saved jobs. |
| `application_reminders` | Yes | Follow-up dates set on an application. |
| `announcements` | Yes | Administrator announcements. |
| `marketing` | Yes, and requires `consent.marketingEmails` | Off unless the person has explicitly consented. |

## Preferences

`PUT /api/v1/me/notification-settings` sets quiet hours (IST, possibly overnight, off by default), the daily email cap
(default 3) and category choices. Messaging consent for WhatsApp and Telegram is recorded with a timestamp through
`PUT /api/v1/me/messaging-consent`.

## Job alerts

- Each alert has keywords, skills, categories, locations, job types, work modes, experience levels, sectors and a salary range.
- Frequency is instant, daily or weekly.
- A job is announced to an alert once. A marker row `alert-job:{alertId}:{jobId}` is written per job. The digest key
  depends on the set of jobs in it, so a later run with new jobs is never dropped.

## Links in email

- **Unsubscribe.** Signed tokens (HMAC, no personal data in the token). `GET` shows a confirmation page, and `POST` supports
  one-click unsubscribe from mail clients. Category tokens expire after one year.
- **Click tracking.** `GET /api/v1/notifications/click?t=…` counts the click and redirects to a path on this site only.
  Set `PUBLIC_API_ORIGIN` on split-host deployments so email action links reach the API.

## Administration

Requires the `notification` permission (`notification:read`, `notification:create`, `notification:update`).

- `GET /api/v1/admin/announcements`, `POST /api/v1/admin/announcements`, `POST /api/v1/admin/announcements/:id/cancel`.
  An announcement links only to a path on this site. Its audience is expanded when it runs, and each person gets it once.
- `GET /api/v1/admin/notifications/analytics?days=30`: sent, failed, suppressed and queued counts, clicks, suppression
  reasons, active alerts by frequency, and recent failures.
- `GET /api/v1/admin/notifications/failures`: failed deliveries, without recipient addresses.
- `POST /api/v1/admin/notifications/deliveries/:id/retry`: only for a failed delivery. Every retry is audited.

## Limits (honest status)

- **WhatsApp and Telegram.** Consent is recorded and community links are configurable (`community.whatsapp_url`,
  `community.telegram_url`). No automated message is sent through either service. Automated sending requires an
  official provider integration, which has not been built.
- **Browser push.** Subscriptions are stored and endpoints are protected from takeover. Nothing is sent, because
  `PUSH_CONFIGURED` is false. There is no VAPID configuration and no service worker yet.
- Users, employers and staff can read notifications for their own account. Announcements respect the recipient’s category and channel preferences. The email worker checks consent again before delivery.
- **Account and security email** is still sent directly, with an `EmailLog` entry, so that it is never delayed.
- Staff manage audiences, templates, announcements, delivery history, failures, retries and test email under **Admin → Communications**. A test email goes to the current staff account. Automated tests use the memory provider.

## Tests

`apps/api/tests/notifications-engine.test.ts` covers idempotency, job-alert deduplication, deadline reminder grouping,
delivery, retries with backoff, quiet hours, the daily cap, verification, consent for marketing, suspended accounts,
signed unsubscribe and click tokens, announcements (audience, consent, scheduling, cancel, link rules), push takeover
protection and suppression, messaging consent, follow-up reminders, and administrator permissions.
