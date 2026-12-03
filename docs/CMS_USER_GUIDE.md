# CMS user guide

Open `/admin/content` after staff sign-in. The CMS uses MongoDB-backed drafts and revisions; a change reaches the public site only after publication.

- `/admin/content/edit/:key`: edit homepage hero, sections, navigation, footer and other named site content. Save a draft, preview it, then publish. Check the matching public page after publication and again after a reload.
- `/admin/content/pages`: static page content. `/admin/content/site`: site copy and settings.
- `/admin/articles`: create and edit articles; open `/admin/articles/:id` to review and publish. Unpublished drafts are not returned by public article endpoints.
- `/admin/content/media`: upload supported media if storage is available. Inspect the references before retiring an asset. `/admin/storage` reports storage usage.
- `/admin/announcements`: compose and schedule site announcements. `/admin/seo`: title, description, indexing rules and page SEO. `/admin/seo/redirects`: slug redirects.

The public API routes are under `/api/v1/cms`, `/api/v1/articles` and `/api/v1/seo`; the exact methods are in `ADMIN_API_GUIDE.md` and `openapi.json`. Use the CMS preview and public site to check text, links, image alt text and mobile layout. Publishing and unpublishing are audited. If a published change is missing, confirm the action completed, inspect the relevant public API response, and check whether a browser cache is showing an old response.
