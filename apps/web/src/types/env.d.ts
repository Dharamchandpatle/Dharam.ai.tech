/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API origin in production (e.g. https://api.jobsetu.in). Empty in dev → Vite proxy. */
  readonly VITE_API_URL?: string;
  /** Google Analytics 4 measurement ID (G-XXXXXXX). Empty disables analytics. */
  readonly VITE_GA_MEASUREMENT_ID?: string;
  /** Search Console HTML-tag verification token. Empty omits the tag. */
  readonly VITE_GOOGLE_SITE_VERIFICATION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
