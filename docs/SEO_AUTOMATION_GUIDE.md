# SEO and automation operations

## Sitemaps

The public sitemap index is `/api/v1/seo/sitemap.xml`; each XML URL set is under `/api/v1/seo/sitemaps/:kind`. The web host must forward those paths to the API. The index lists only nonempty URL sets. Job entries use the public live-job filter. Articles must be published, due, indexable, and have no external canonical. Category and skill routes must be active; category, skill, location, state, batch, job-type and location landing URLs must meet the configured `seo.landing_min_jobs` threshold. The setting defaults to three. The site does not fabricate taxonomy pages to fill an empty sitemap.

Admins with `setting:configure` can refresh the in-process sitemap cache from SEO. This returns actual counts and generation time and writes an audit event. The cache lasts one minute and crawler responses advertise a 60-second cache. SEO setting changes and page metadata saves clear the cache in the current API process. In a multi-replica deployment, another process may serve its cached copy for up to one minute; the current project has no shared cache or CDN purge integration.

## Search checks

The SEO overview reports published article and live job duplicate titles, missing article descriptions and company descriptions, broken internal CMS destinations, and application links marked broken by repeated checks. Open jobs with an application route receive JobPosting structured data through the public SEO document API. Closed jobs do not. New canonical settings are validated at write time; existing legacy data is not exhaustively crawled for invalid canonical URLs or redirect cycles. A full bounded external-link crawler with SSRF-safe destination validation is not configured. Application link checks use the safe outbound fetcher and treat authorization blocks, rate limits, server failures, DNS, TLS and timeout failures as inconclusive.

## Imports and automation

`JobSource` is only for explicitly authorized scheduled external CSV and JSON feeds. A source requires a terms URL, authorization basis and contact email. Manual text, screenshot, PDF, URL, CSV and Excel workflows do not appear as scheduled sources. An empty source list means no external feed has been configured; it is not evidence that the manual importer is unavailable.

Import runs are stored in `ImportRun`; source syncs use a MongoDB lease, bounded backoff and identifier-based staging so a retry does not create a duplicate staged record. Staff with `import:import` can retry a failed scheduled source run. If the source has reached its terminal backoff and was disabled, enable it first. Failed uploaded files cannot be replayed because raw uploads are deliberately not retained; upload the file again. Source row corrections have their own validation retry.

`SchedulerRun` stores the latest status per recurring worker task, including times, numeric result summary and a safe generic failure message. `ImportRun` stores detailed scheduled/manual source history. Expired job processing, scheduled publishing, archival, duplicate detection and application-link checks use the current MongoDB-backed scheduler/lease infrastructure; no Redis service is required. The API scheduler must be enabled and continuously running in production with a connected MongoDB deployment. Configure a production mail provider (`RESEND_API_KEY` and a verified `MAIL_FROM`) for delivery. Console/memory delivery is not production email delivery. Push delivery has no provider integration. Newsletter recipients are active accounts with verified email and explicit newsletter preference; marketing delivery additionally requires marketing consent. Unsubscribe tokens remain embedded in campaign and digest messages.

## Campaigns

Announcements can be drafts or scheduled; due campaigns expand to idempotent delivery rows. The admin UI does not send a test campaign to real users. Delivery retries are bounded by the existing queue. Newsletter management displays masked verified subscribers and permits removal; it does not bypass consent or unsubscribe behavior. Set and verify the email provider before expecting external delivery.
