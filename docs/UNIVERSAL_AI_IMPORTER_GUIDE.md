# Universal AI Importer

Sign in to the Admin CMS at `/admin/login`. Open **Content → AI Universal Importer** at `/admin/content/ai-importer`. Staff need `ai:universal_import` and the relevant target permission. `/admin/ai-imports` also opens the importer.

## CMS routes

- `/admin/content/ai-importer/text-to-job` accepts a pasted announcement and optional source attribution. Start the import, verify and edit the extracted fields, save a draft, then submit, approve and publish it using the job editorial controls.
- `/admin/content/ai-importer/screenshot-to-job` accepts up to four PNG, JPEG or WebP files. For complementary screenshots, upload them in reading order and keep multi-item extraction off. Review the evidence against each original before saving. Turn on multi-item extraction for distinct positions.
- `/admin/content/ai-importer/pdf-to-job` accepts digital and scanned PDFs. Select a page range if needed. For multiple positions, enable multi-item extraction, select each position from **Record to review**, inspect its page citations and tables, and confirm each record separately. Scan transcriptions and conflicting dates require verification against the original.
- `/admin/content/ai-importer/url-to-job` retrieves an accessible public page. Confirm the source URL, retrieval method, evidence and extracted role. Use pasted text or a permitted local file for pages that require authentication or JavaScript.
- `/admin/content/ai-importer/excel-to-jobs` previews XLSX worksheets, heading detection and sample data. Select one worksheet or include all. Inspect recognized or inferred mappings, correct incomplete records, then bulk-save reviewed drafts. A row with a validation error can remain unsaved while other confirmed drafts are saved.
- `/admin/content/ai-importer/csv-to-jobs` previews a UTF-8 CSV and its columns. Review and bulk-save records using the same controls as Excel. Rows with inconsistent column counts require correction in the source file.
- `/admin/content/ai-importer/company` extracts a profile from a company About page, pasted copy, or another supported source. Check for an existing company, review and save private edits, and explicitly confirm publication with the company management grant.
- `/admin/content/ai-importer/hiring-update` turns supported source content into an editable article. Save a draft and use the article editorial controls to submit, approve and publish it.
- `/admin/content/ai-importer/history` shows your imports, including unfinished reviews, failures and per-record save outcomes. Retry with the original source. Matching records can inherit earlier confirmed edits.
- `/admin/content/ai-importer/usage` reports request, token, latency, cache and import outcomes. `/admin/content/ai-importer/settings` shows server-side configuration and connection tests for staff with the additional permission.

## Review and publication

Pick **Automatic** for mixed sources, **Fast** for simple text, or **Smart** for complex layouts when its Gemini model is available. Recognized spreadsheet columns and suitable job structured data can be parsed locally. Optional SEO suggestions are generated separately and have their own access grant.

Use the quoted source, row, page or image references to verify each field. Fill missing values only when the source or an authorized editorial correction supports them. Use the proposed taxonomy matches to select the existing company, category, location and skills. Check duplicate candidates before creating new catalog records.

Jobs and articles enter editorial review as drafts, including bulk saves. To verify visibility, use the public record link in an anonymous browser after publication. A scheduled job becomes public after its publication time and the scheduler processes it. A company profile becomes public after explicit confirmation. Import history can expire while editorial records remain in their CMS collections.

See the [API guide](AI_API_GUIDE.md), [configuration](AI_CONFIGURATION.md), [security review](AI_SECURITY_GUIDE.md) and [verification report](AI_TEST_REPORT.md).
