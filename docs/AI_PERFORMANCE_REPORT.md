# Universal AI Importer performance report

Measured on 10 December 2026 in the Windows workspace with isolated MongoDB. Durations are wall-clock intake-through-review timing and include the local workload. The scripted measurements grade synthetic expected fields. Provider token figures are usage reports, not billing statements.

## Controlled corpus and caching

- Six sources covered pasted text, screenshot, PDF, HTML JobPosting, CSV and XLSX. All six reached review. The grader matched 27 of 27 expected facts, preserved all 9 checked missing values, found one known duplicate with five negative controls, and rejected the injected invalid-output case. Three provider fixture attempts reported 1,664 synthetic tokens. End-to-end p50 was **872 ms**. Six samples provide insufficient data for the report's p95 threshold.
- Twenty text imports with reuse off made 20 provider fixture calls and recorded 4,440 synthetic tokens. End-to-end **p50 380 ms**, **p95 1,353 ms**.
- Twenty text imports with a primed cache recorded 20 hits, zero new provider calls and zero new tokens. End-to-end **p50 155 ms**, **p95 270 ms**. The avoided calls are directly measurable. Latency varies with the local workload.
- The current Fast instruction text has 326 characters. The earlier instruction baseline has 955. Provider tokenization and billing are outside this comparison.

## Live Gemini, first attempt per case

- Pasted text returned `AI_PROVIDER_UNAVAILABLE` after 4.34 s (0 of 5 graded facts).
- Single screenshot returned `AI_PROVIDER_UNAVAILABLE` after 3.73 s (0 of 3).
- Two complementary screenshots reached review in 20.19 s (4 of 4, 4,627 reported tokens).
- Digital PDF reached review in 23.68 s (8 of 8, 5,082 tokens).
- Scanned PDF reached review in 19.04 s (2 of 3, 3,858 tokens).
- XLSX with an unfamiliar heading reached review in 4.55 s (2 of 2, 144 tokens).

The first live evaluation used the existing configured API key, a 30-second deadline and zero retries per case. Four of six cases reached review, with 16 of 25 facts matching overall and 13,711 tokens reported across successful responses.

## Live repeat runs

- The default Fast and Smart models with two allowed retries and the 30-second deadline reached review on four of six sources. Text, single screenshot, combined screenshots and spreadsheet matched all 14 fields graded for those sources. Both PDFs hit the deadline. End-to-end times ranged from 5.08 to 39.55 seconds.
- At 60 seconds with the same models and retries, text, single screenshot and spreadsheet reached review and matched all 10 checked fields for those sources. Combined screenshots failed after three provider attempts in 46.29 seconds. Digital and scanned PDFs hit the deadline after 60.60 and 60.49 seconds respectively.
- With both modes configured to `gemini-3.5-flash-lite` and a 60-second provider deadline, all six sources reached review and matched **23 of 25** graded fields on the first attempt. Text took 7.80 s (5 of 5), single screenshot 1.91 s (3 of 3), combined screenshots 4.89 s (3 of 4), digital PDF 5.81 s (8 of 8), scanned PDF 4.86 s (2 of 3) and XLSX 1.03 s (2 of 2). The successful requests reported **8,337 tokens**. This is a staged configuration candidate that still requires representative document and OCR checks.
- A second run with that profile again reached review for all six sources and matched **24 of 25** fields. The combined screenshots matched all four facts on this run. The scanned PDF again matched two of three. End-to-end times ranged from 2.24 to 17.61 seconds and the successful responses reported **8,221 tokens**.

The production browser build emitted a 62.69 kB importer page chunk (19.05 kB gzip), a lazy PDF.js main chunk of 445.49 kB (131.74 kB gzip) and a 1,078.61 kB PDF worker asset before transport compression. Hosted throughput, concurrent upload memory use, credential-specific quotas, provider billing and production latency percentiles remain unmeasured.
