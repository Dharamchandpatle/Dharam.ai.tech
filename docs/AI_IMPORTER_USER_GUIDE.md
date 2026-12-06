# AI importer user guide

Use a staff account at `/admin/login`. Your navigation shows the importers you have permission to use. The options panel reports whether the feature and provider are ready.

## Jobs

Open **Job management → AI Smart Import** at `/admin/jobs/ai-import`, or use **AI Auto-Fill** on `/admin/jobs/new`.

1. Paste the hiring post. Confirm the source URL and existing company when you know them. Extracting creates a review packet.
2. Read the coverage, source evidence, ambiguous values and duplicate warnings. Pick catalog matches or fill fields manually. Creating a company, category, location or skill requires confirmation and the respective permission.
3. Review conflicts. The form keeps your edits unless you accept a replacement. Adjust individual values in the editor before saving. Supply the missing job title, company, description, employment type, work mode or experience level as indicated. Supply a valid application link or email before publishing.
4. Preview the result, save it as a draft, or use the permitted publication action. If required staff review is enabled, submit the draft for review and have it approved first. Scheduled jobs use India time and stay out of public listings before publication. Published jobs appear at `/jobs/:slug`.

The deadline date and optional time use India time. A date by itself represents the end of that day. Public job visibility follows the existing India-calendar-day policy.

## Companies

Open **Company management → AI Company Import** at `/admin/companies/ai-import`. **AI Auto-Fill** is also available at `/admin/companies/new` and `/admin/companies/:id`.

1. Paste attributable information you have permission to use. Add a source URL and request optional SEO suggestions if available.
2. Check source evidence and duplicate matches. Select a matching profile to edit it, or create a new one through review. The editor preserves existing values until you accept a change.
3. Fill empty fields from verified sources. Use the Media Library for a company logo. Short descriptions, products, and specializations appear as review evidence and can inform the existing description.
4. Preview and save the profile. The company lifecycle makes the saved profile public at `/companies/:slug`. Verification remains a separate staff decision. **Use in Job Importer** starts a job with the saved company preselected.

If the API reports a duplicate request, wait for the existing request or the short cooldown. If access or provider configuration is unavailable, continue editing manually or contact the account or API administrator as appropriate.

Staff with audit access can look up extraction outcomes at `/admin/audit` using the actions `ai.job_extract` and `ai.company_extract`.
