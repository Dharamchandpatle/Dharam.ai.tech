# Database schema (MongoDB / Mongoose)

The source of truth is `apps/api/src/models/*.model.ts`. Enums live in `packages/shared/src/constants/enums.ts`.

## Conventions

- `timestamps: true` everywhere (`createdAt`, `updatedAt`). AuditLog has `createdAt` only.
- JSON output exposes `id` and hides `_id` and `__v`. Public responses are built by explicit mappers, never by `toJSON`.
- Account fields (User/Employer/Admin): `passwordHash`, `emailVerifiedAt`, `lastLoginAt`, `failedLoginAttempts` + `lockedUntil` (brute-force lock), `passwordReset` / `emailVerification` `{ tokenHash, expiresAt }`. Employer also stores `companyName` from sign-up.
- Secrets are `select: false`: `passwordHash`, `failedLoginAttempts`, `lockedUntil`, `passwordReset`, `emailVerification`, `ipHash`, `unsubscribeTokenHash`. Opaque tokens are stored only as SHA-256 hashes.
- Emails are trimmed, lowercased and format-validated. Slugs match `^[a-z0-9]+(-[a-z0-9]+)*$`. URLs must be http(s).
- **Soft delete** (`models/plugins/soft-delete.ts`) adds `isDeleted`, `deletedAt` and `deletedBy`. Find, count, update and aggregate exclude deleted docs automatically; opt out with `{ withDeleted: true }`. Unique keys use `partialFilterExpression: { isDeleted: false }` so a deleted slug or email can be reused.
- **Index migrations**: `npm run db:indexes` runs `syncIndexes()` for every model. Production runs with `MONGODB_AUTO_INDEX=false`, and the sync runs as Render's pre-deploy step.

## Job editor and company media

- A job has one required Company ObjectId, one optional Category ObjectId, and arrays of Location and Skill ObjectIds. The staff API accepts up to 20 locations and 30 skills. Company industry is a string on the company profile.
- Graduation batches are integer years from 2000 to 2100, with up to 30 selections in the staff API. Website Preferences can narrow the picker’s range. Previously saved and imported values remain available. Empty batches mean eligibility is unspecified. The data model has no separate unrestricted state.
- Experience level is one of `fresher`, `entry`, `mid`, `senior`, or `lead`. The separate experience fields store numeric years and allow a null maximum. The existing default minimum is zero.
- `lastDateToApply` is a nullable UTC MongoDB date. New staff and staged-import deadlines set `deadlineHasTime` and close at the stored instant. Existing documents with the flag absent or false keep calendar-day expiry in Asia/Kolkata. A blank time on a new dated deadline uses the end of the chosen day in India.
- Job SEO stores meta title, meta description and social image. The job slug supplies the default canonical URL. Page metadata overrides and indexing settings are managed separately.
- Company logos and covers each store independent `{ url, publicId }` values. The company detail DTO exposes them as `logoUrl` and `coverUrl`. Managed image references use the media API path.
- No backfill, index migration, or relationship migration is required. The deadline flag and the two preferences bounds are additive.

## Collections

| Model | Purpose | Key fields / refs | Indexes | Delete |
|---|---|---|---|---|
| **User** | Job seeker | name, email, phone (Indian mobile), avatar, status, preferences{categories→Category, locations→Location, jobTypes, workModes, experienceLevel, graduationYear}, account fields | email unique*, status+createdAt | soft |
| **Employer** | Recruiter | email, phone, designation, company→Company, status (starts `pending`), verifiedBy→Admin | email unique*, company, status+createdAt | soft |
| **Admin** | Staff | email, role→Role, status | email unique*, role | soft |
| **Role** | RBAC role | name, slug, permissions[]→Permission, isSystem | slug unique* | soft |
| **Permission** | Capability `resource:action` | key (derived), resource (+`*`), action | key unique | hard |
| **Company** | Employer profile | name, slug, logo{url,publicId}, cover{url,publicId}, website, type, size, industry, HQ, foundedYear, socialLinks, isVerified | slug unique*, name, type+name | soft |
| **Category** | Job function | name, slug, icon, parent→Category, order, isActive | slug unique*, isActive+order, parent | soft |
| **Skill** | Skill tag | name, slug, aliases[] | slug unique*, aliases | soft |
| **Location** | City/state/remote | name, slug, state, type, isPopular, order | slug unique*, isPopular+order+name, state | soft |
| **Job** | Listing | title, slug, company→Company, companyName (denormalised), category, skills[], locations[], jobType, workMode, experienceLevel, experience{min,max}, sector, salary{min,max,currency,period,isDisclosed,annualMin,annualMax}, description and bullet lists, batches[], openings, applyMethod/applyUrl/applyEmail, status, postedAt, lastDateToApply, isFeatured, isUrgent, isRecruitmentDrive, drive{}, government{department, advertisementNumber, totalVacancies, fee, ageLimit, selectionProcess, officialNotificationUrl}, tags, source, createdBy{kind,id}, submission→JobSubmission, stats{views,applyClicks,saves}, seo | slug unique*; status+postedAt; status+{category, locations, company, sector, jobType, isFeatured}+postedAt; status+lastDateToApply; status+salary.annualMax; createdBy; weighted text index (title 10, companyName 6, tags 4, description 1) | soft |
| **SavedJob** | Bookmark | user→User, job→Job, note, remindBeforeDeadline | user+job unique, user+createdAt, job | hard |
| **JobAlert** | Saved search | user, name, criteria{keywords, categories, locations, jobTypes, workModes, experienceLevels, sectors, batch}, frequency, isActive, lastSentAt | user+createdAt, isActive+frequency+lastSentAt | soft |
| **Notification** | In-app feed | recipient (refPath recipientModel), type, channel, title, message, link, data, readAt, expiresAt | recipient+model+readAt+createdAt; **TTL** on expiresAt (90 days) | TTL |
| **Article** | Hiring news (no learning content) | title, slug, excerpt, content, coverImage, category, tags, status, publishedAt, author→Admin, relatedJobs[], relatedCompanies[], views, seo | slug unique*, status+publishedAt, status+category+publishedAt, text | soft |
| **JobSubmission** | Moderation queue | submittedBy{kind,id}, contact{name,email,phone}, company, payload{title…lastDateToApply}, status, reviewedBy→Admin, reviewNotes, job→Job | status+createdAt, submittedBy, contact.email | soft |
| **Report** | Trust and safety flag | targetType + target (refPath: Job/Company/Article), reason, details, reporter{kind,id,email}, status, resolvedBy | status+createdAt, targetType+target+status | kept |
| **AuditLog** | Privileged action trail | actor{kind,id,email,role}, action `noun.verb`, resource{type,id}, result, reason, changes{before,after}, metadata, ip, userAgent, requestId | resource, actor, action, result, createdAt (each with createdAt) | **immutable** (update/delete hooks throw) |
| **Session** | Refresh-token rotation | account (refPath accountModel), tokenHash (SHA-256 of jti), family, expiresAt, revokedAt, revokedReason (rotated/logout/logout_all/reuse_detected/password_changed), lastUsedAt, userAgent, ipHash | tokenHash unique, account+model+revokedAt, family, **TTL** on expiresAt | TTL |
| **SystemSetting** | Runtime config | key (dotted), value (type-checked against valueType), group, isPublic, updatedBy | key unique, group+key, isPublic | hard |

`SchedulerRun` stores the most recent status, completion time and duration for each background task. `/api/v1/admin/system/health` reads this collection and returns task names and status without raw error messages.

\* partial unique index (`isDeleted: false`).

## Cross-field validation (pre-validate hooks)

- Job: `applyUrl` is required when `applyMethod=external` and `applyEmail` when `email`. `experience.max ≥ min`, `salary.max ≥ min`. `annualMin`/`annualMax` are derived from the pay period (month ×12, hour ×2080). `postedAt` is set on publish.
- JobSubmission: needs either an apply URL or an apply email.
- Article: `publishedAt` is set on publish.
- SystemSetting: `value` must match `valueType`.
