# Search and SEO

JobSetu builds public search documents from published API data. The Vite development server and the Vercel web function put a page heading, visible content, links, metadata and structured data into the first HTML response. React then handles navigation. The API exposes the same source at `GET /api/v1/seo/document?path=/jobs`.

## Public routes and status

The renderer covers the home page, job directory and job details, companies, articles, hiring updates, city, state, category, skill, job type and graduation batch collections, and public information pages. A moved slug answers 301. An unpublished page answers 404. A removed page answers 410. An expired job remains readable with `noindex` and without JobPosting structured data. Private account and staff routes have search exclusion headers and robots rules.

The API generates an XML sitemap index at `/api/v1/seo/sitemap.xml`, files under `/api/v1/seo/sitemaps/{kind}?page=N`, and `/api/v1/seo/robots.txt`. The web host exposes `/sitemap.xml` and `/robots.txt`. Entries include eligible published records and exclude expired jobs, thin collection pages and published pages marked `noindex` or given a different canonical URL. Each sitemap kind is cached for ten minutes. The filter for page exclusions is read on every request.

Live job pages use JobPosting. Company profiles use Organization, articles use Article, and applicable pages use BreadcrumbList. The structured data contains published fields only. Salaries appear only when the listing discloses them. Media paths resolve against the configured public API origin on split-host deployments.

## Admin controls

`/admin/seo` reports sitemap coverage, expired jobs excluded from search, redirects, broken application links, unavailable managed CMS destinations, missing descriptions on articles and eligible company pages, and duplicate published article and live job titles. The figures describe JobSetu data. Search engine indexing and rankings require Search Console.

The Page metadata editor accepts a public path and optional title, description, canonical HTTPS URL, social title, social description, image and `noindex` setting. A blank field inherits the published content. Existing job and article editors retain their entity-level SEO fields. The branding editor holds global metadata, search engine verification tokens, home breadcrumb and validated extra robots exclusions. The settings screen controls global indexing and the minimum number of live jobs for a collection page. Redirect management accepts an existing public destination. Reading these settings requires `setting:read` and changing them requires `setting:configure`.

## Deployment

Set `WEB_APP_URL` on the API to the canonical web origin. Set `VITE_API_URL` on the web deployment to the API origin. The web function accepts optional `SEO_API_ORIGIN` when public document fetches need a different API origin. Set `PUBLIC_API_ORIGIN` on the API for public media URLs and email action links when API and web use different hosts. Deploy with the checked-in `apps/web/vercel.json`, which includes the public HTML function and crawler route rewrites. Plain static hosting needs an equivalent server handler to provide crawlable HTML.

During development, Vite uses `VITE_DEV_API_PROXY` for the API. Build with `npm run build`; run `npm run routes:check` and `npm test` before release. After deployment, inspect a live job, expired job, old slug, draft path, sitemap file and robots.txt on the web origin with JavaScript disabled. Confirm canonical and social image hosts. Search Console verification, crawl results and Core Web Vitals require the deployed origin.

The broken-link reports check job application URLs and internal destinations managed by published navigation, footer and banners. Links written inside article text do not have an automated reachability checker.
