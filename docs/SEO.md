# SEO, content publishing and search readiness

This document describes how JobSetu publishes pages to search engines and how editors publish articles. It is the reference for the SEO requirements in the stage 12 (hiring news) and stage 13 (SEO) checklist items.

Nothing here claims that Google has indexed or ranks any page. The admin SEO screen and the API report what JobSetu *publishes* (sitemaps, robots rules, meta tags, structured data). Whether a search engine has crawled or indexed a URL is only visible in Google Search Console.

---

## 1. Audit (state of the code at this pass)

Status key: **Completed** = implemented and covered by tests or verified by reading the code. **Partial** = exists with a gap. **Missing** = not present.

| # | Requirement | Status | Notes |
|---|---|---|---|
| 1 | Admin CMS (drafts, publish, archive, scheduling, categories, tags, author, featured image, SEO fields, preview, revisions) | **Partial** | Backend complete (`article.service.ts`, `/api/v1/admin/articles`). Admin screens were missing and are added in this pass (`/admin/articles`, `/admin/articles/:id`). Still missing: rich text editor, revision history, author display and management, shareable draft preview link. Bodies are plain text by design (see §4). |
| 2 | SEO-friendly URLs for jobs, companies, cities, skills, categories, job types, articles | **Completed** | Slugs are generated and unique. Routes exist in `apps/web/src/app/router.tsx`. Job-type pages are the collection routes (`/jobs/freshers`, `/jobs/internships`, `/jobs/remote`, and so on). |
| 3 | Dynamic metadata (title, description, canonical, Open Graph, Twitter, breadcrumbs) | **Completed** | `apps/web/src/hooks/use-seo.ts`, per-page on job, company, article, landing and collection pages. Breadcrumb JSON-LD on company and article pages. |
| 4 | JobPosting JSON-LD for eligible job pages | **Completed** | `apps/web/src/lib/structured-data.ts`. Only confirmed fields are emitted; no salary unless disclosed; no `validThrough` unless the employer gave a deadline. Expired jobs get no JobPosting markup and `noindex`. |
| 5 | Organization, Article, BreadcrumbList JSON-LD | **Completed** | Same file. Article JSON-LD publishes no author (none is shown publicly). |
| 6 | Dynamic XML sitemaps (jobs, companies, categories, locations, articles, static, skills, landings), lastmod, index file, production domain | **Completed in the API; not reachable on the web host yet** | `apps/api/src/services/seo/sitemap.ts`. Thin pages are excluded. Static list completed in this pass (`/contact`, `/jobs/experienced`, `/jobs/highest-paying`). **See §9: the web host does not route `/robots.txt` or `/sitemap.xml` to the API.** |
| 7 | robots.txt and indexing policy | **Completed in the API; same routing gap as 6** | `apps/api/src/services/seo/robots.ts`. Private areas, query variations and the whole site (when indexing is off) are disallowed. |
| 8 | 301 redirects on slug change, 404, 410 | **Partial** | 404 and 410 are implemented (`services/seo/redirects.ts`). Redirects are recorded for **company** slug changes only. Job slugs are not changed by any admin path today (`admin-jobs.service.ts` omits `slug` from updates), and article slugs are fixed at creation, so no other write path needs a redirect yet. |
| 9 | Internal linking (company↔jobs, related jobs, categories, locations, skills, articles) | **Partial** | Breadcrumbs and related-job components exist. Not re-audited per link type in this pass. Broken links are monitored for **application** URLs only (see §8). |
| 10 | Programmatic landing pages with thin-page rules | **Completed** | `services/seo/landing.ts`, `/api/v1/seo/landing`. Pages below the minimum live-job count are served with `noindex` and left out of the sitemap. |
| 11 | FAQ system and FAQ structured data | **Partial** | FAQ page exists (`/faq`). No FAQPage JSON-LD is emitted, deliberately: Google limits FAQ rich results to government and health sites, and the requirement forbids markup that does not fit. |
| 12 | Social sharing (WhatsApp, LinkedIn, Facebook, X) | **Completed** | `components/common/share-links.tsx`. Facebook added in this pass; Telegram was already present. |
| 13 | GA4 and Search Console, environment-based | **Completed in code; external setup needed** | `lib/analytics.ts`. GA4 loads only when `VITE_GA_MEASUREMENT_ID` is set. Search Console verification uses `VITE_GOOGLE_SITE_VERIFICATION`. Events added in this pass: `job_view`, `apply_click`, `article_view`, `company_view` (IDs and flags only, no personal data). No consent banner exists yet. |
| 14 | Admin SEO dashboard | **Partial** | API `/api/v1/admin/seo/overview` existed. Screen added in this pass (`/admin/seo`). Added in this pass: missing-description and duplicate-title detection for articles. Still missing: page-level SEO editing for jobs, companies and categories; a redirect management screen; structured-data validation status; an indexing on/off control in the UI (set through system settings, `seo.indexing_enabled`). |
| 15 | Expired job handling | **Completed** | Expired jobs stay viewable with an "expired" status, never offer apply actions, are `noindex`, get no JobPosting, and are excluded from job sitemaps. Deleted jobs return 410. |
| 16 | Mobile SEO and performance | **Not verified** | No Lighthouse or PageSpeed run was possible here (no deployed URL). Responsive layouts exist across pages; this has not been measured. |
| 17 | SEO documentation and validation | **Completed by this document** | §10 lists the validation procedure. |

### Defects found and fixed in this pass

- `apps/api/tests/seo.test.ts` did not typecheck (`_id` missing from inferred Mongoose return types). Fixed with a typed helper.
- `packages/shared` declared `AdminArticleDTO.status` as `string`. Now `ContentStatus`, matching what the API returns.
- Static sitemap omitted three public pages. Added.
- Share links lacked Facebook. Added.
- `company-detail-page.tsx` imported an unused helper. Removed.

### Defects found and not fixed here

- **`apps/web/vercel.json` sends every path to `index.html`**, including `/robots.txt` and `/sitemap.xml`. Search engines therefore receive HTML instead of robots rules and sitemaps. This is the most important SEO fix outstanding. It needs the production API origin, which is environment-specific, so it is listed as an external step in §9.
- `apps/api/tests/admin-console.test.ts` times out in its `beforeAll` hook on this machine (MongoDB memory server, 120 s). Unrelated to SEO; the rest of the API suite passes.

---

## 2. Architecture

- **API** (`apps/api`): owns all SEO data. Public endpoints under `/api/v1/seo/*`, staff endpoints under `/api/v1/admin/seo/*` and `/api/v1/admin/articles/*`.
- **Web** (`apps/web`): a Vite single-page app. Metadata and JSON-LD are written into `<head>` by `useSeo` on each navigation. The web app does **not** prerender, so crawlers that do not run JavaScript see the empty shell. Google executes JavaScript, but other crawlers may not; see §11.
- **Shared** (`packages/shared`): route constants, SEO vocabulary (`SITEMAP_KINDS`, `PRIVATE_PATH_PREFIXES`, `SEO_SETTING_KEYS`) and Zod schemas used by both sides.

Key files:

| Concern | File |
|---|---|
| Live-job rules | `apps/api/src/services/seo/shared.ts` |
| Sitemaps | `apps/api/src/services/seo/sitemap.ts` |
| robots.txt | `apps/api/src/services/seo/robots.ts` |
| Slug redirects and 410 | `apps/api/src/services/seo/redirects.ts` |
| Landing pages | `apps/api/src/services/seo/landing.ts` |
| SEO switches | `apps/api/src/services/seo/settings.ts` |
| Admin overview | `apps/api/src/services/seo/overview.ts` |
| Articles | `apps/api/src/services/article.service.ts`, `models/article.model.ts` |
| Head management | `apps/web/src/hooks/use-seo.ts` |
| JSON-LD builders | `apps/web/src/lib/structured-data.ts` |
| Analytics | `apps/web/src/lib/analytics.ts` |
| Article admin screens | `apps/web/src/pages/admin/articles-page.tsx` |
| SEO admin screen | `apps/web/src/pages/admin/seo-page.tsx` |

---

## 3. Indexing policy

| Area | Policy | Mechanism |
|---|---|---|
| Public jobs, companies, articles, collections, info pages | Indexable | `robots: index` from `useSeo`; listed in sitemaps |
| Expired or closed jobs | Page kept, `noindex`, not in sitemaps | `useSeo` `robots: noindex`; `liveJobFilter` |
| Landing pages below threshold | `noindex`, not in sitemaps | `landing.ts` `indexable`; `sitemap.ts` threshold |
| Articles marked noindex or with a canonical URL elsewhere | `noindex` or canonical; not in sitemaps | `article.seo` fields |
| Admin, dashboard, employer portal, account, auth pages | Disallowed in robots, `noindex` in page | `PRIVATE_PATH_PREFIXES` |
| Query-string variations (filters, sort, search, tracking) | Disallowed in robots (`Disallow: /*?`); each listing sets its own canonical | `robots.ts` |
| Whole site | Switch off with `seo.indexing_enabled = false`: robots disallows everything, sitemaps are empty, pages are `noindex` | `settings.ts` |

The robots file disallows private paths. A crawler that is blocked cannot read a `noindex` tag on them, but those paths are not meant to be found anyway, so the combination is intentional.

---

## 4. Content publishing (CMS)

**Model**: `Article` with `title`, `slug`, `excerpt`, `content` (plain text, paragraphs separated by blank lines), `category` (`ARTICLE_CATEGORIES`), `tags`, `coverImage`, `status` (`draft`, `published`, `archived`), `publishedAt`, `author`, `seo` (`metaTitle`, `metaDescription`, `noindex`, `canonicalUrl`), soft delete.

**Plain text by design.** The API rejects control characters and the web app renders bodies as text nodes, never as HTML. This is the XSS control. A rich text editor would need a sanitiser on both sides and is not yet built.

**Scheduling.** Set `publishAt` (or the publish date field). Public reads filter on `publishedAt <= now`, so a scheduled article becomes visible at its time without a background job. The sitemap uses the same filter.

**Statuses.**
- *Draft*: visible to staff only.
- *Published*: visible when its publish date has passed.
- *Unpublish* returns an article to draft. *Archive* removes it from the site and keeps it in the admin list. *Delete* is a soft delete and is audited.
- Publishing requires `article:publish`. Editors without that permission get a 403 with a message to save a draft.

**Admin screens**: `/admin/articles` (filter by status, category, text; paginated) and `/admin/articles/:id` (`new` creates). The editor shows a preview of the body as readers see it, and a search-result preview using the SEO title and description.

**Not yet built**: revision history (the audit log records changes, but there is no version view or restore); author management (the author is stored as the creating staff member but not shown publicly); a shareable preview link for drafts (use the admin preview instead).

---

## 5. Structured data

- **JobPosting** (job pages, eligible only): `title`, `description`, `datePosted`, `validThrough` (only when a deadline exists), `employmentType`, `hiringOrganization`, `jobLocation` (listed cities only), `baseSalary` (only when disclosed), `identifier`, `url`. Expired jobs: none.
- **Organization** (company pages): name, URL, logo, description, address, founding year, same-as links, all only when published.
- **Article** (article pages): headline, description, image, dates, publisher. No author.
- **BreadcrumbList**: company and article pages.

Validate with the Schema Markup Validator and the Rich Results Test (§10). Do not treat a passing test as proof of indexing.

---

## 6. Sitemaps

- Index: `GET /api/v1/seo/sitemap.xml` lists one entry per file.
- Files: `GET /api/v1/seo/sitemaps/{kind}?page=N`, 50,000 URLs per file.
- Kinds: `static`, `jobs`, `companies`, `categories`, `locations`, `skills`, `articles`, `landings`.
- `lastmod` comes from the record's `updatedAt`. Static pages have none.
- Thin categories, locations and skills need `seo.landing_min_jobs` live jobs (default 3). Companies need a live job or a published description.
- Responses are cached for 10 minutes in memory per process. Restarting the API clears the cache. Crawlers may cache the output for 1 hour.
- URLs use `WEB_APP_URL`. Set it to the production web origin.

---

## 7. Redirects, 404 and 410

`GET /api/v1/seo/resolve?type=job|company|article&slug=…` returns `ok`, `redirect` (with the current path), `gone` (answers 410) or `not_found` (404).

- A slug that is still in use resolves to its record.
- A slug recorded in the redirect table forwards to the new slug. If the new target is not visible, the answer is `gone`.
- A deleted record answers `gone`.
- Expired jobs still resolve (they keep their page).

Only company slug changes write redirects today (§1, row 8).

---

## 8. Admin SEO dashboard

`/admin/seo` shows indexing state, expired listings kept out of the index, noindex articles, slug redirects on record, sitemap URL and file counts, missing article descriptions, duplicate article titles, and broken application links. Figures come from live database queries on each load. Requires `setting:read`.

Warnings appear at the top when indexing is off, titles are duplicated, descriptions are missing, or application links are broken.

**Broken-link monitoring** covers application links only (`attribution.applicationUrlStatus`). Checking links inside articles is not built.

---

## 9. External configuration (you must do these)

### 9.1 Route robots.txt and sitemaps to the API (required)

Edit `apps/web/vercel.json` and add these rewrites **before** the catch-all rule. Replace `<API_HOST>` with the API host, for example `api.jobsetu.in`, without a scheme:

```json
{ "source": "/robots.txt", "destination": "https://<API_HOST>/api/v1/seo/robots.txt" },
{ "source": "/sitemap.xml", "destination": "https://<API_HOST>/api/v1/seo/sitemap.xml" },
{ "source": "/api/v1/seo/:path*", "destination": "https://<API_HOST>/api/v1/seo/:path*" }
```

The third rule is needed because the sitemap index points each file at the web origin under `/api/v1/seo/sitemaps/…`. Without these rules, Google receives the SPA HTML for `robots.txt` and `sitemap.xml`. After deploying, check `https://<web-domain>/robots.txt` returns text starting `User-agent:`.

### 9.2 API environment

| Variable | Purpose |
|---|---|
| `WEB_APP_URL` | Production web origin. Used in sitemap URLs and the robots `Sitemap:` line. Must be `https://` in production. |
| `CORS_ORIGINS` | Allowed web origins for the API. |

System settings (set through the API or database, no UI yet):

| Key | Default | Meaning |
|---|---|---|
| `seo.indexing_enabled` | `true` | `false` closes the whole site to search engines. |
| `seo.landing_min_jobs` | `3` | Live jobs needed before a city, category, skill or landing page is indexable. |

### 9.3 Web environment (Vercel)

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | API origin for the SPA. |
| `VITE_GA_MEASUREMENT_ID` | GA4 ID (`G-…`). Leave empty to keep analytics off. |
| `VITE_GOOGLE_SITE_VERIFICATION` | Search Console HTML tag token. |

Set these in the Vercel project. They are build-time values in a Vite app, so **redeploy after changing them**. Do not put private keys in any `VITE_` variable: they are visible to every visitor.

### 9.4 Search Console and analytics

1. Add the production property (domain property preferred) in Search Console. Verify with the HTML tag using `VITE_GOOGLE_SITE_VERIFICATION`, or with DNS.
2. Submit `https://<web-domain>/sitemap.xml` under Sitemaps once §9.1 is live.
3. Create a GA4 property and set `VITE_GA_MEASUREMENT_ID`. Mark `apply_click` as a key event if you want it in reports.
4. Publish a privacy policy that covers analytics before enabling GA4. The app has no consent banner yet.

---

## 10. Validation procedure

Run these after deployment. Record the date and the result. Do not record a result you did not observe.

| Check | Tool | Pass condition |
|---|---|---|
| robots.txt | Browser at `/robots.txt` | Plain text with `User-agent:` and `Sitemap:` lines |
| Sitemap index | Browser at `/sitemap.xml` | XML `sitemapindex`, entries under the web origin |
| Sitemap file | Browser at `/api/v1/seo/sitemaps/jobs?page=1` | XML `urlset`, each `loc` returns 200 |
| Canonical and robots | View source or Rich Results Test | One canonical, correct `robots` meta on each page type |
| JobPosting | Rich Results Test on a live job | No errors; warnings reviewed |
| Other JSON-LD | Schema Markup Validator | No errors |
| Search Console sitemap | Sitemaps report | Status "Success"; discovered count matches the admin screen |
| URL Inspection | Search Console | Live test shows the page and its canonical; indexing status is Google's, not ours |
| Mobile | Lighthouse (mobile) and the Search Console mobile usability report | Viewport present, no horizontal scroll (Google retired the standalone Mobile-Friendly Test) |
| Performance | PageSpeed Insights | Record LCP, CLS, INP for home, a job page and an article |
| 410 | `curl -I` on a deleted job slug | 410 from the API `resolve` endpoint, page shows not found |
| 301 | Resolve a changed company slug | `redirect` with the new path |

Common errors and fixes:

- **Sitemap is HTML.** §9.1 is missing or the rewrite order is wrong.
- **Sitemap has no URLs.** Indexing is off, or no job, category or article meets the thresholds. Check `/admin/seo`.
- **Duplicate title warnings.** Change the SEO title on one of the articles.
- **Missing description warnings.** Add a summary or meta description.
- **JobPosting error about `validThrough`.** A deadline in the past was submitted; the page should not carry JobPosting for expired jobs.
- **Page shows a title from the previous page.** Client-side navigation; crawlers see the first render. Consider prerendering (§11).

---

## 11. Remaining work

Ordered by impact on organic search:

1. **Route `robots.txt` and `sitemap.xml` (§9.1).** Blocks all sitemap discovery.
2. **Prerendering or server rendering for public pages.** The SPA sets metadata after JavaScript runs. Google renders JavaScript, but other crawlers and link previews may not see the metadata. Options: a prerender step for the public pages, or moving public pages to a server-rendered framework. This is an architecture change and was not made here.
3. **Job and company slug redirects on rename.** Needed as soon as an admin path can change a slug.
4. **Rich text editor and revision history for articles.** Requires a sanitiser on the API and a renderer on the web that accepts only allowed tags.
5. **Admin screens for redirects, structured-data status, and page-level SEO for jobs, companies and categories.**
6. **Internal link monitoring** for article and page links, not only application links.
7. **Consent flow** before analytics is enabled in production.
8. **Measured Core Web Vitals.** Needs a deployed site to test.

Google indexing and ranking results are not something this codebase can guarantee. Check them in Search Console after the external steps are done.
