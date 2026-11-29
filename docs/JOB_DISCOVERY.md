# Job discovery engine

One query schema (`packages/shared/src/schemas/job.ts`) drives the API, the URL state and every discovery page.
`GET /api/v1/jobs` returns the page, the total and facet counts from the same filter, so counts always agree with results.

## Query parameters

| Param | Meaning |
|---|---|
| `q` | Keyword over title, company, description, skills, category, locations and tags (text index on `searchText`). |
| `category`, `industry`, `company`, `skill` | Slug lists. A job matches any value in the list. |
| `location`, `state` | City slugs, or state slugs (a state matches all its cities). |
| `jobType`, `workMode`, `experienceLevel`, `sector` | Enum lists. |
| `education` | Education levels. A listing that states no requirement matches every level. |
| `batch` | Graduation years. Matches listings that name one of those batches. |
| `expMin`, `expMax` | Years. A listing matches when its own range overlaps the requested range. Open-ended ranges (`10+`) overlap anything above their minimum. |
| `salaryMin`, `salaryMax` | Annual rupees (600000 = ₹6 LPA). Overlaps the listing's annualised pay (monthly × 12, hourly × 2080). |
| `stipendMin`, `stipendMax` | Monthly rupees, for listings whose pay period is `month`. |
| `includeUndisclosed` | Salary and stipend filters hide undisclosed pay unless this is `true`. |
| `postedWithin` | `1d`, `3d`, `7d`, `30d`. |
| `deadlineWithin` | `3d`, `7d`, `14d`, `30d`. Listings with no deadline are excluded from this filter. |
| `verified`, `featured`, `drive` | Boolean flags. |
| `sort` | `relevance`, `recent`, `deadline`, `salary_desc`, `views`, `updated`. |
| `page`, `limit` | Page number, and page size up to 50. |

Invalid combinations return 422 with the field in `error.details`: an inverted range (`expMin > expMax`), a bad enum value, or a batch year outside 2000–2100.

## Facet counts

`meta.facets.options.<group>` holds `{ value, label, count }` for each group. A group is counted with **its own filter removed**, so an unselected option shows how many jobs it would add. Derived groups (state, industry) count distinct jobs, so a listing in two Karnataka cities counts once. Boolean facets (`verified`, `featured`, `drive`) are plain counts.

Lists are capped (companies 50, skills 60, cities 60, categories 40) and keep the most-used values.

## Indexes and cost

Every public query matches `status: published` first, then one discovery dimension, then sorts. Compound indexes in `job.model.ts` cover each shape. Each request runs one grouped aggregation per facet group, so the cost grows with the number of matching listings. Cache the response at the edge or in Redis before the catalogue is large.

## Keyword suggestions

`GET /api/v1/search/suggestions?q=` returns up to four matches per group (jobs, companies, skills, categories, cities) from public records only. The web app debounces input by 250 ms and asks for at least two characters.

## Tests

- `apps/api/tests/discovery.test.ts`: filter invariants, salary and stipend overlap, undisclosed pay, sorting, pagination (disjoint pages, every job exactly once), facet counts equal to the matching filter, and edge cases.
- Keyword search matches on the words stored in `searchText`. Any writer that creates or edits a job must call `buildSearchText`, or keyword search will miss that job's skills, category and locations.
