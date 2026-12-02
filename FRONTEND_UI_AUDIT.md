# Frontend UI audit

Scope: the public web app (`apps/web`) and the shared design tokens. This file records what was tested, what was changed, and what is still open. Every "passed" result comes from a Playwright run against the dev server in this repository, on the date below.

Run date: 2026-11-29. Tool: Playwright 1.55 (Chromium, headless). The browser extension was not available, so Playwright was used instead.

Reference image: the brief describes the visual style, but no image was attached to the request. The design follows the written token values, not the screenshot.

---

## 1. Results at a glance

| Check | Result |
|---|---|
| Responsive suite: 15 routes × 10 widths (320 to 1920px), horizontal overflow and page errors | **150 / 150 passed** |
| Navigation: 7 primary links on desktop, logo home link, mobile drawer | **9 / 9 passed** |
| Theme: toggle cycles and persists across reload; dark applied before first paint | **2 / 2 passed** |
| Filters: opportunity filter writes the URL and "Clear all" resets it; mobile sheet has Clear and Show-results | **2 / 2 passed** |
| Total Playwright run | **163 passed, 0 failed** (final run, 5.9 minutes) |
| Typecheck (all workspaces) | Passed |
| ESLint (repository) | Passed, 0 errors, 0 warnings |
| Production web build | Passed |
| Web unit tests (Vitest) | 9 / 9 passed (not re-run after the final UI edits; no logic changed) |

What these results do **not** cover is listed in §6.

---

## 2. Design tokens and dark mode

**Changed:** `apps/web/src/index.css` now holds the brand palette from the specification, in both themes. Every component keeps using the same variable names, so the colours change everywhere at once.

| Token | Light | Dark |
|---|---|---|
| background | `#F7F8FA` | `#111827` |
| card | `#FFFFFF` | `#1B2432` |
| surface (inputs and panels) | `#F8F9FB` | `#222E3D` |
| input background | `#F8F9FB` | `#202B3A` |
| primary (coral) | `#EF6268` | `#F16A70` |
| primary hover | `#E6535B` | `#FA7A80` |
| foreground / secondary text | `#344255` / `#788494` | `#F3F4F6` / `#A6B0BE` |
| border | `#E7EAEE` | `#344052` |
| chart series (new) | coral, green, violet, orange | lifted variants |
| success / destructive | `#1F7A4D` / `#C53030` | `#4ADE80` / `#F87171` |

Derived, not in the specification: `primary-soft` (light `#FDEEEF`, dark `#3A2A30`) for selected and soft backgrounds, the soft status surfaces, and the chart series values.

**Dark mode fixes:**
- **Flash on load:** the theme class was applied after React mounted, so dark-mode visitors saw a light flash. An inline script in `index.html` now applies it before first paint. Covered by a test.
- **Hard-coded colours:** `text-white` on coral and red surfaces (notification badge, dashboard badge, settings button) now uses `primary-foreground`. Chart colours use tokens, not literals.
- **Theme colour** for the browser chrome changed from the old blue to coral.
- **Primary button hover** uses the defined hover token rather than a 90% opacity overlay.

**Intentionally left as they are:** Google's official sign-in logo colours; overlay scrims (`bg-black/50`); status badges in the dashboard (violet and amber with their own dark variants); and company logos on a white tile.

**Contrast, not met:** white text on the coral `#EF6268` measures **3.2:1**. That is below the 4.5:1 target for normal text (the target for bold text of 18.66px or larger is 3:1). The specified colour was kept rather than replaced silently. Options: a darker coral for text-bearing buttons, for example `#D9474F` (about 4.2:1), or larger button labels. This is a brand decision and is listed in §5.

---

## 3. Navbar and header

Audited at 768, 1024, 1180, 1280, 1366 and 1440px.

**Fixed:**
- **Overlap from 1280px up.** The primary navigation was 37 to 61px wider than its box, so items spilled into the search and account controls. Measured after the fix: no overflow at 1280, 1366 or 1440.
  - Removed the duplicate "Home" item from the desktop row. The logo already links home, and the mobile drawer already omitted it.
  - Reduced item padding from `px-2.5` to `px-2` on links and dropdown triggers.
- **Dropdown trigger** uses the same padding as links, so the row aligns.

**Checked and unchanged:** the mobile drawer (below 1280px) groups the sections, shows sign-in and register at the bottom, and closes on navigation. Screenshots confirmed the layout at 375px.

**Still open in the header:** the spec asks for a sticky header with consistent height. It is sticky and 65px tall at every width tested. The spec also asks for the drawer to be a bottom sheet on small screens; it is a side drawer.

---

## 4. Responsive layout and overflow

**Fixed:**
- **Home page, job cards overflowing a 375px viewport.** The card grid used a single auto-sized column, so a wide card forced the page wider. The grid now uses `minmax(0, 1fr)`. Measured: document width equals the viewport at every width tested.
- **Dev-only seed notice** overflowed the footer on narrow screens. It now wraps. The notice itself shows only in development builds and is absent from production.
- **Job cards:** the featured gradient was removed (the specification asks to avoid unnecessary gradients). The company name is now a link to the company profile.

**Verified:** 15 routes at 320, 360, 375, 390, 430, 768, 1024, 1280, 1440 and 1920px show no horizontal scroll and no uncaught errors or console errors (other than expected 401 and 404 responses).

**Routes covered by the responsive suite:** `/`, `/jobs`, `/jobs/freshers`, `/jobs/internships`, `/jobs/remote`, `/jobs/government`, `/companies`, `/articles`, `/hiring-updates`, `/login`, `/register`, `/forgot-password`, `/faq`, `/about`, `/contact`.

---

## 5. Interactions

| Area | Status | Evidence |
|---|---|---|
| Desktop navigation links (7) and logo | Tested, pass | `navigation.spec.ts` |
| Mobile drawer opens and navigates | Tested, pass | `navigation.spec.ts` |
| Theme toggle cycles and persists | Tested, pass | `navigation.spec.ts` |
| Opportunity filter updates URL and results; Clear all resets | Tested, pass | `filters.spec.ts` |
| Mobile filter sheet: Clear all and Show results | Tested, pass | `filters.spec.ts` |
| Job card save button | Not tested in the browser suite | — |
| Job detail page (apply, share, related jobs) | **Not tested** | — |
| Company profile page | **Not tested** | — |
| Login and registration forms | Rendered without errors (responsive suite); **submission not tested** | — |
| Dashboard, saved jobs, alerts, applications | **Not tested** (requires sign-in) | — |
| Admin console and employer portal | **Not tested** (requires sign-in) | — |

**Two observations recorded for follow-up:**
- The mobile filter sheet shows the heading "Filters" twice (in the sheet header and in the body). Cosmetic.
- An earlier attempt to tick a checkbox with `check()` failed. A direct click and a label click both work. The failure was a race with the list re-rendering after the first load, not a dead control, and the tests now click and then assert.

---

## 6. Components

**Existing and reviewed:** Button, Input, Select, Checkbox, Label, Textarea (`ui/form-controls`), Badge, Card, Sheet (drawer), Skeleton, Pagination, Breadcrumbs, PageHeader, EmptyState, ErrorState, JobCard, JobRow, CompanyCard, SaveJobButton, CompanyLogo, dropdown menus in the header.

**Requested in the specification but not present in the codebase:**

| Component | Status |
|---|---|
| IconButton | Not built as a shared component. Icon buttons use `Button size="icon"`. |
| SearchInput | Not built as a shared component. The hero and job search use their own inputs. |
| Dropdown, Popover, Tooltip | Not built. The header uses its own dropdown component. |
| Switch, Slider, RadioGroup | Not built. The salary and experience filters use native selects. |
| Tabs | Not built. |
| Modal / Dialog | Not built as a general component. The drawer (Sheet) is built on the Radix dialog primitive. |
| Toast | Not built. Errors and confirmations are shown inline. |
| Alert | Not built as a shared component. |
| ConfirmationDialog | Not built. |
| FormField | Exists in `ui/form-field.tsx`. |

Building these is a meaningful piece of work and was not started in this pass.

---

## 7. Accessibility and performance

**Checked:**
- A visible focus style is defined (a 2px ring from the `:focus-visible` rule). Keyboard navigation was not tested in the browser.
- Reduced motion: an existing rule removes animations and smooth scrolling under `prefers-reduced-motion`.
- The header nav is a labelled `nav` element; the mobile drawer is a dialog.
- Dark mode renders readable text on the jobs page at desktop and mobile widths. Other pages were not checked in dark mode.

**Not measured:** Lighthouse scores, Core Web Vitals, and axe-core accessibility results. Playwright was used for behaviour and layout, not for performance or automated accessibility scanning.

**Known:**
- The entry JavaScript chunk is 391 kB raw, 120 kB gzipped (unchanged in this pass).
- The home hero still has a light pink gradient wash. It is subtle, but it is a gradient the specification asked to avoid.
- Google Fonts is loaded from a third-party host. Behaviour when that host is blocked was not tested.

---

## 8. Files changed

**Design and layout**
- `apps/web/src/index.css`: palette and dark-mode tokens, chart tokens, removed the body overflow mask.
- `apps/web/index.html`: inline theme script before first paint; theme colour.
- `apps/web/src/components/layout/site-header.tsx`: removed duplicate Home from the desktop row; padding.
- `apps/web/src/components/layout/nav-dropdown.tsx`: trigger padding.
- `apps/web/src/components/layout/site-footer.tsx`: seed notice wraps.
- `apps/web/src/components/home/discovery-sections.tsx`: card grid track.
- `apps/web/src/components/jobs/job-card.tsx`: removed gradient; company name links to profile.
- `apps/web/src/components/ui/button.tsx`: primary hover token.
- `apps/web/src/components/ui/form-controls.tsx`: input background token.
- `apps/web/src/components/admin/series-chart.tsx`: chart tokens via inline style.
- `apps/web/src/components/layout/notification-bell.tsx`, `components/dashboard/dashboard-layout.tsx`, `pages/dashboard/settings-page.tsx`: primary-foreground text.

**Tests and tooling**
- `apps/web/playwright.config.ts` (new): Playwright configuration; starts the API and web dev server if they are not running.
- `apps/web/e2e/helpers.ts`, `responsive.spec.ts`, `navigation.spec.ts`, `filters.spec.ts` (new).
- `apps/web/package.json`: `@playwright/test` dev dependency; `e2e` script.
- `.gitignore`: Playwright output folders.

**Documentation**
- `FRONTEND_UI_AUDIT.md` (this file).

---

## 9. Commands

```bash
npm run dev                       # API on :4000 and web on :5173
npm run dev -w @jobsetu/web       # web only (start the API separately)
npm run e2e -w @jobsetu/web       # Playwright suite (starts servers if needed)
npm run typecheck && npm run lint && npm run build -w @jobsetu/web
```

After installing or upgrading dependencies, restart the Vite dev server. A stale dependency cache returns 504 "Outdated Optimize Dep" and leaves every page blank. Use `npx vite --force` to rebuild it.

The suite needs the API started with higher rate limits, or the 150-page responsive run exhausts the global limit and pages show "Too many requests":

```bash
RATE_LIMIT_MAX=100000 AUTH_RATE_LIMIT_MAX=100000 SEARCH_RATE_LIMIT_MAX=100000 npm run dev:api
```

These variables are for local testing only. Production keeps the defaults in `docs/DEPLOYMENT_GUIDE.md`.

---

## 10. Remaining issues

1. **Contrast of white text on coral** (3.2:1). Needs a brand decision (§2).
2. **Pages not browser-tested:** job detail, company profile, login and registration submission, dashboards, admin console, employer portal, articles and hiring updates detail pages. Each needs a test in `apps/web/e2e`.
3. **Shared components missing** from the specification (§6).
4. **Specification items not done:** the hero gradient; the bottom-sheet filter on mobile (a side sheet is used); the share button on job cards (available on the detail page only); the duplicate "Filters" heading.
5. **Not measured:** Lighthouse, Core Web Vitals, automated accessibility scanning, and the bundle-size reduction.
6. **No browser test** for light and dark mode across every page. Two pages were checked visually.
