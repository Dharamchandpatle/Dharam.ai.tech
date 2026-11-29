# JobSetu design system

Source of truth: `apps/web/src/index.css` (tokens), `apps/web/src/components/**` (components).
Light is the default theme. Dark stays available from the header toggle.

## Colour (OKLCH)

| Token | Light | Use |
|---|---|---|
| `--background` | white | Page |
| `--surface` | cool neutral 98.5% | Footer, employer band |
| `--muted` | 96.5% | Inline chips, skeletons |
| `--primary` | setu blue, 47% | CTAs, links, focus accents |
| `--primary-soft` | blue tint | Active nav, icon tiles, hero dot grid |
| `--accent` | marigold, 84% | Featured only, used sparingly |
| `--success` / `--destructive` | green / red | Hiring drives / deadlines |
| `--border` | 92% | Cards, dividers |

Gradients are limited to one soft radial glow in the hero and a faint tint on featured cards.

## Typography

Inter (400, 500, 600, 700) with the system stack as fallback.
Scale: body 14–15px, card title 15px, section title 26px (mobile 24px), hero 36px mobile / 48px desktop. Hero is capped at `text-5xl` by design.

## Spacing, radii, elevation

- Spacing: Tailwind 4px scale. Sections are separated by `gap-20` (sm: `py-20`).
- Radii: `rounded-md` controls, `rounded-lg` logos and tiles, `rounded-xl` cards, `rounded-2xl` search panel, `rounded-full` chips.
- Elevation: `shadow-xs` at rest, `shadow-card` on tiles, `shadow-lift` on card hover, `shadow-pop` on the hero search.

## Breakpoints

Standard Tailwind: `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536.
The full desktop nav needs `xl` (about 1240px). Below that the links move into the sheet.

## Motion

- Entrances: `animate-fade-up` (500ms ease-out). Staggered with `[animation-delay]`.
- Loops: `animate-float-slow` (glow), `animate-pulse-dot` (live indicator). Both are CSS.
- Framer Motion runs under `MotionConfig reducedMotion="user"`.
- `prefers-reduced-motion: reduce` collapses all CSS animation and transition durations.

## Components

| Component | File | Notes |
|---|---|---|
| `JobCard` / `JobCardSkeleton` | `components/jobs/job-card.tsx` | Logo, title, company, badges, meta, skills, deadline, posted date, bookmark |
| `JobRow` / `JobRowSkeleton` | `components/jobs/job-row.tsx` | Dense ranked list item |
| `CompanyLogo` | `components/jobs/company-logo.tsx` | Image, with monogram fallback on missing or failed load |
| `SaveJobButton` | `components/jobs/save-job-button.tsx` | Toggle, signed-out users go to sign-in |
| `SectionHeader`, `Section` | `components/common/section-header.tsx` | Eyebrow, title, description, action |
| `ErrorState`, `EmptyState` | `components/common/states.tsx` | Alert role, request reference shown |
| `HeroSearch` | `components/home/hero-search.tsx` | Keyword, location, category, skill, company |
| `QuickChips` | `components/home/quick-chips.tsx` | Live counts from `limit=1` requests |
| `SiteHeader`, `SiteFooter` | `components/layout/` | Nav model in `nav-links.ts` |

Shared primitives (`Button`, `Badge`, `Card`, form controls, `Sheet`, `Skeleton`) live in `components/ui`.

## Icons

Lucide React, one size per context: 16px inline, 20px controls, 14px in badges. Icons are decorative (`aria-hidden`) unless they carry the only label, in which case the control has an `aria-label`.

## Accessibility

- Skip link, focus moved to `<main>` on route change, visible focus ring (`--ring`).
- Stretched links keep one tab stop per card. Bookmark sits above the link (`z-10`).
- Search fields have labels. Skill and company inputs are checked against the API lists on submit, with an error message if unmatched.
- Current nav item uses `aria-current="page"`.

## Honesty rules

- Every visible link goes to a real query or a page that says it is not built yet.
- Newsletter, social channels and the support mailbox render as disabled "Coming soon" controls until they exist (`lib/site.ts`).
- Development builds show a seed-data notice in the footer. Seed listings and companies are fictional.

## Logos

No third-party logos are shipped. Companies use their `logoUrl` from the API when present. Otherwise a monogram tile is used, with a tone chosen from a stable hash of the name.
