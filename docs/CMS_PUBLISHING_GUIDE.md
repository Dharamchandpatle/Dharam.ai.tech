# CMS routes and publication workflow

This guide describes the CMS in the current application. Admin pages use the authenticated `/admin` routes. The API checks active staff status and permissions on every write. CMS draft editing, approval, restoration, and publication require `setting:configure`; public reads use the live snapshot only.

## Admin pages and APIs

| Admin page | Route | Data and API |
| --- | --- | --- |
| CMS overview | `/admin/content` | `GET /api/v1/admin/cms/overview` shows article and site-content status, recent edits, banner results and content checks. |
| Homepage builder | `/admin/content/edit/home` | `GET /api/v1/admin/cms/home`, `PUT /api/v1/admin/cms/home/draft`, `POST /api/v1/admin/cms/home/actions`. Stores homepage hero and section configuration in `CmsEntry`. |
| Navigation | `/admin/content/edit/navigation` | Same CMS document routes with key `navigation`. Ordered top-level items and one-level dropdown links are stored in the `items` arrays. |
| Footer, branding, social, banners and defaults | `/admin/content/edit/{footer,branding,social-media,banners,preferences}` | Same CMS document routes. Social settings are restricted to the Super Admin. |
| Static pages and FAQ | `/admin/content/pages`, `/admin/content/edit/{page-key}` | Same CMS document routes. The key list is in `STATIC_CMS_PAGES` in `packages/shared/src/schemas/cms.ts`; public paths are in `STATIC_CMS_PATHS`. The FAQ uses the `faq` CMS document. |
| Articles and hiring or government updates | `/admin/articles` and `/admin/articles/new` | Article APIs under `/api/v1/admin/articles`. Hiring and government updates are article categories and render through the public article and hiring-update routes. They are not `CmsEntry` documents. |
| Media library | `/admin/content/media` | `GET/POST /api/v1/admin/media`, `GET/PATCH/PUT/DELETE /api/v1/admin/media/:id`. Upload bytes are stored on `MediaAsset`, served at `/api/v1/media/:id`. Referenced media cannot be retired. |

CMS writes use optimistic `version` checks. `GET /api/v1/admin/cms/:key` returns the private draft, live snapshot, editor, publication time, version history and schedule state. `GET /api/v1/site-settings` returns public live values only. A save updates `draft`; the website continues rendering `live` until publication. The editor preview renders the local draft in the browser and does not call a write endpoint.

## Navigation

The admin navigation editor previews desktop and mobile layouts, including a dropdown’s parent and child links. Top-level items and dropdown links can be moved by drag and drop or by the keyboard-accessible Move up and Move down buttons. Saving preserves array order in MongoDB. The public header reads `cms.navigation` from the live site settings and renders the stored order. Duplicate destinations, unsupported destinations and invalid custom page links fail shared schema validation.

The existing schema supports one dropdown level (`children` link records). It does not store nested dropdowns inside dropdown links. Preview interaction is local; clicking a preview link is intercepted so it cannot navigate away from the editor.

## Review, publication and history

1. **Save draft** validates and writes the editable version.
2. **Submit for review** is available for a saved Draft or Changes Requested document. It is disabled for unsaved edits and for a document that has not yet been saved. The API independently checks the allowed current state and version.
3. **Approve draft** moves an In Review document to Approved. It does not replace the public version.
4. **Reject with reason** requires a written reason and leaves the existing live version intact. A reviewer may instead request changes with instructions.
5. **Publish changes** copies the approved draft into the live snapshot. This checks content-specific validation, such as managed media references, legal-page owner review, available homepage selections and available internal page links.
6. An approved draft may be scheduled for a future Asia/Kolkata date and time. The input is converted to an ISO UTC instant. Schedule cancellation returns the item to unscheduled Approved state. Saving edits clears the schedule and restarts review.

Published revisions keep their content snapshot, timestamp, editor and changed fields. Staff can view a previous rendered version or restore it as a new draft. A restore does not change the public snapshot. The audit log records save, review, approval, rejection, publication, restore, archive and schedule decisions. The model retains the latest 20 publication snapshots.

## Scheduled publishing deployment requirement

CMS scheduling uses the existing API scheduler, not a process-local timer per document. `startScheduler()` runs a one-minute scheduled-CMS pass. `runWhenDue()` claims the named `TaskLease` record in MongoDB, so multiple API workers share the lease. Each due publication also compares the saved state and version atomically before changing `live`, which prevents duplicate publication.

Deployments must run the API process with the scheduler enabled, maintain the MongoDB connection and permit writes to the existing `TaskLease` collection. The task runs on API startup and requires no separate CMS collection or index migration. Failed publication validation is recorded on the CMS document and retried on later passes up to five attempts; after that, the schedule is cleared and the failure stays visible for staff to fix and schedule again. The application does not guarantee scheduled publication when all API scheduler processes are stopped or cannot reach MongoDB.

## Other public CMS-backed content

Homepage rendering reads `cms.home`. The public header and footer read `cms.navigation` and `cms.footer`; the root layout and banner component read `cms.banners`. Branding and social settings are read through the site-settings hook. Public static pages load their matching `cms.<page-key>` values. Public site settings never expose the private draft. Articles have their own article model and review/schedule service. MongoDB media URLs are included only after publication validation finds the selected media asset.

No backfill or new MongoDB index is required. Existing `CmsEntry` documents continue to use their current `draft`, `live`, `state`, `version`, and `revisions` values; editor attribution, schedule metadata and revision detail are additive optional fields.
