# DharamAiTech website branding and social media

Sign in at `/admin/login` with your existing Super Admin account. Open **CMS overview** at `/admin/content`.

## Website Branding

Open **Website Branding** at `/admin/content/edit/branding`.

1. Enter the website name, tagline, description and contact information. The default name is **DharamAiTech**.
2. Use the media picker to select the primary, dark mode and mobile logos, favicon and social sharing image. The mobile logo takes priority below 768 px. The dark logo and primary logo provide the other variants.
3. Set the primary and secondary colours using six-digit hex values. Enter the default SEO title and description for the home page and sharing metadata. Individual public pages and their SEO overrides can supply their own metadata.
4. Use the preview and follow the publishing steps below. Refresh the public home page to check the browser title, favicon and branding.

The existing Media Library stores uploaded PNG, JPEG and WebP files up to 2 MB in MongoDB. Upload at `/admin/content/media`, then select the file in Website Branding. The same editor also accepts approved HTTPS image URLs. The configured database has no Branding document, and the repository and Media Library inspection found no official DharamAiTech logo. The available bridge mark belongs to JobSetu. Supply the official primary logo and any dark or mobile variant. The navbar displays configured marks in a fixed-size slot and falls back to another available variant or the wordmark if an image fails.

## Social Media Settings

Open **Social Media Settings** at `/admin/content/edit/social-media`. This editor requires the Super Admin role.

The configured database has no Social Media Settings document or legacy WhatsApp or Telegram URLs. The public settings response consequently has no `cms.social-media` entry. The sidebar requires an enabled, published profile with a valid URL and a matching placement and device. The Super Admin dashboard, CMS overview, and Social Media Settings explain the missing configuration.

1. Expand a platform. The supported platforms are X (Twitter), WhatsApp, Instagram, Discord, Telegram and LinkedIn.
2. Enter the official HTTPS URL and enable the platform. For each profile you can set the display name, tooltip, display order, new-tab preference and visibility per device and placement. Lower numbers appear first.
3. Set the floating sidebar's visibility and choose its left or right position. The expanded default applies to desktop. On mobile, readers open the compact button when they want the links.
4. Preview each device, then publish. The footer and floating controls use the same published profiles. The Home Builder's WhatsApp and Telegram sections also use those profiles.

Links with no valid URL stay hidden. Links open in a new tab by default and always use `rel="noopener noreferrer"`. Clearing **Open in new tab** opens that profile in the current tab. The floating controls are excluded from auth, Admin, CMS and private dashboard routes.

For the first social draft, older WhatsApp and Telegram URLs may prefill from website settings or Footer. Review those addresses and enable the platforms you want. Existing records stay available for reference. Manage current public profiles from Social Media Settings.

## Publishing

Use **Save draft**, **Submit for review**, **Approve draft**, then **Publish changes** and confirm. The last published version stays public during editing and review. **Archive live version** removes the live configuration. A restored revision becomes a draft that can be reviewed and published again.

Publication is stored in MongoDB and takes effect without a frontend redeployment. Public settings revalidate on a refresh or browser refocus.

## Floating controls and loading feedback

Desktop social controls reserve their own side gutter. The compact menu sits above the back-to-top button on smaller screens. The footer leaves space for both controls, and the mobile controls yield to focused form fields. The menu supports keyboard focus, Escape, and outside clicks.

The WaterWaveLoader uses the active primary theme color in 16, 24, 40 and 56 px sizes. It appears during startup, route loading, listings, search, admin and CMS loading, AI extraction, and common submissions. Listings and admin panels keep their skeletons. The two layers remain still when reduced motion is enabled.

### Files for this follow-up

- Settings, social links and logo under `apps/web/src` include `hooks/use-site-settings.ts`, `components/layout/floating-social-media.tsx`, `components/brand/logo.tsx`, `layouts/root-layout.tsx`, and `index.css`. The cache policy is in `apps/api/src/controllers/admin-catalog.controller.ts`.
- Loader foundation under `apps/web` includes `index.html`, `src/components/ui/water-wave-loader.css`, `src/components/ui/water-wave-loader.tsx`, `src/components/ui/button.tsx`, and `src/components/common/skeletons.tsx`.
- Admin integration under `apps/web/src` includes `components/admin/social-settings-notice.tsx`, `components/admin/admin-shell.tsx`, `components/admin/cms-fields.tsx`, `components/admin/ai-job-import-panel.tsx`, `components/admin/ai-company-import-panel.tsx`, `components/admin/company-form.tsx`, `components/admin/media-picker.tsx`, `pages/admin/dashboard-page.tsx`, `pages/admin/cms-page.tsx`, and `pages/admin/create-job-page.tsx`.
- Public and account loading under `apps/web/src` includes `components/search/global-search.tsx`, `pages/jobs-page.tsx`, `pages/companies-page.tsx`, `pages/alert-unsubscribe-page.tsx`, and `pages/auth/login-page.tsx`, `register-page.tsx`, `employer-register-page.tsx`, `forgot-password-page.tsx`, `reset-password-page.tsx` and `verify-email-page.tsx`.
- Browser coverage is in `apps/web/e2e/site-ui.spec.ts`. The configs `apps/web/playwright.ai-import.config.ts`, `apps/web/playwright.config.ts` and `apps/web/playwright.fixture.config.ts` keep the synthetic CMS writes on the isolated fixture API.

### Follow-up verification

The three Edge scenarios passed against isolated MongoDB. They covered CMS publication and settings persistence at 390, 768 and 1440 px, light and dark branding with test assets, and real pending application, route, job, company, search, CMS, admin, form and extraction requests. The loader test also checked reduced motion. Run the suite with `node node_modules/@playwright/test/cli.js test -c apps/web/playwright.ai-import.config.ts site-ui.spec.ts`.

`rtk npm run verify` passed TypeScript, ESLint, both production builds and internal route checks. Vitest passed 623 API and nine web tests. The optional live AI provider test was skipped.

## Technical reference

- `GET /api/v1/admin/cms/branding` and `GET /api/v1/admin/cms/social-media` read the managed documents.
- `PUT /api/v1/admin/cms/:key/draft` validates and saves a versioned draft. `POST /api/v1/admin/cms/:key/actions` runs the publication workflow. Branding uses the existing settings permissions. Social media requires those permissions plus the live Super Admin role.
- `GET /api/v1/site-settings` returns live branding and the enabled, valid social profiles in display order. `GET /api/v1/seo/document` includes the live site name, sharing image and favicon for the public document where configured.
- The existing `CmsEntry` model stores `branding` and `social-media` documents using the current revision system. The optional `mobileLogo` field works with older branding documents. The old default brand name resolves to DharamAiTech when read.
- The default navigation uses a drawer below 1024 px, groups Companies, Hiring Updates and Articles in **More** from 1024 px through 1439 px, and shows the full row from 1440 px. A published Navigation document can change the available links.
- Central, state, banking, railway and defence recruitment categories appear when matching categories are present in the catalogue. Government and PSU listings, government internships, apprenticeships and state-location filtering use existing listing filters. Off-campus, campus and trainee links use the current keyword search.

## Files changed for this upgrade

- Web entry points and styles under `apps/web` include `package.json`, `index.html`, `public/favicon.svg`, `server/public-document.ts`, `src/index.css`, `src/app/providers.tsx`, and `src/layouts/root-layout.tsx`.
- Web navigation, search and branding under `apps/web/src` include `components/brand/logo.tsx`, `components/layout/cms-branding.tsx`, `components/layout/floating-social-media.tsx`, `components/layout/nav-dropdown.tsx`, `components/layout/nav-links.ts`, `components/layout/site-footer.tsx`, `components/layout/site-header.tsx`, `components/search/global-search.tsx`, `hooks/use-site-settings.ts`, `lib/search-head.ts`, and `lib/site.ts`.
- Web CMS and shared page components under `apps/web/src` include `components/admin/admin-shell.tsx`, `components/admin/cms-fields.tsx`, `components/common/skeletons.tsx`, `components/companies/company-card.tsx`, `components/companies/company-filters.tsx`, `components/employer/employer-shell.tsx`, `components/home/cms-home-sections.tsx`, `components/home/discovery-sections.tsx`, `components/job-detail/apply-panel.tsx`, and `components/job-detail/detail-sections.tsx`.
- Page changes under `apps/web/src/pages` include `admin/cms-page.tsx`, `admin/communications-page.tsx`, `admin/imports-page.tsx`, `admin/seo-page.tsx`, `admin/settings-page.tsx`, `auth/employer-register-page.tsx`, `auth/login-page.tsx`, `dashboard/applications-page.tsx`, `dashboard/settings-page.tsx`, `employer/portal-pages.tsx`, `public/hiring-updates.tsx`, `public/info-pages.tsx`, `public/job-collections.tsx`, `public/job-landing-page.tsx`, `companies-page.tsx`, `company-detail-page.tsx`, `job-detail-page.tsx`, and `not-found-page.tsx`.
- API changes under `apps/api` include `.env.example`, `src/config/env.ts`, `src/db/seed.ts`, `src/models/application.model.ts`, `src/routes/cms.routes.ts`, `src/services/auth.service.ts`, `src/services/cms.service.ts`, `src/services/import/staging.service.ts`, `src/services/job.service.ts`, `src/services/mail/templates.ts`, `src/services/notifications/newsletter.service.ts`, `src/services/seo/document.ts`, and `src/services/seo/redirects.ts`.
- Shared defaults and schemas under `packages/shared/src` include `constants/brand.ts`, `schemas/cms.ts`, `schemas/me.ts`, `schemas/platform-operations.ts`, `structured-data.ts`, and `types/dto.ts`.
- The upgrade also updates `package-lock.json`, `apps/api/tests/cms-publication.test.ts`, and `apps/web/e2e/navigation.spec.ts`, and adds this guide.

## Verification

TypeScript, ESLint, both production builds, 590 automated tests and 172 Playwright tests in Edge passed. The navbar was checked at 320, 375, 390, 425, 768, 1024, 1280, 1366, 1440 and 1920 px, and at native Edge browser zoom of 80%, 100%, 125% and 150%. Browser checks covered real search results, both themes, the mobile drawer, social controls, media upload, and both CMS publishing workflows.

Super Admin login and MongoDB writes were verified in an isolated instance using a test account. The production database and credentials were outside the verification scope. The frontend build reports a chunk-size warning above 500 kB.
