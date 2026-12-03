import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// Source lives in src/config and the bundled config lives in dist. Both use the API package's .env.
const parent = new URL('../', import.meta.url);
const apiRoot = existsSync(new URL('package.json', parent)) ? parent : new URL('../', parent);
loadDotenv({ path: fileURLToPath(new URL('.env', apiRoot)), quiet: true });

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? fallback : v === 'true' || v === '1'));

const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

const DEV_SECRET = 'dev-only-insecure-secret-change-me-0123456789';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    SERVICE_NAME: z.string().default('jobsetu-api'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

    MONGODB_URI: z.string().optional(),
    /** Development convenience: run an ephemeral MongoDB in-process (auto-seeded). Never in production. */
    MONGODB_IN_MEMORY: bool(false),
    MONGODB_AUTO_INDEX: bool(true),
    BACKUP_DIR: z.string().optional(),

    WEB_APP_URL: z.string().url().default('http://localhost:5173'),
    PUBLIC_API_ORIGIN: z.string().url().optional(),
    CORS_ORIGINS: csv,

    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_SECRET),
    JWT_REFRESH_SECRET: z.string().min(32).default(`${DEV_SECRET}-refresh`),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL: z.string().default('7d'),
    COOKIE_DOMAIN: z.string().optional(),
    COOKIE_SECURE: bool(false),
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
    ALLOW_USER_REGISTRATION: bool(true),
    ALLOW_EMPLOYER_REGISTRATION: bool(true),
    REQUIRE_VERIFIED_JOBSEEKER_WORKSPACE: bool(false),
    REQUIRE_STAFF_JOB_REVIEW: bool(false),
    REQUIRE_APPROVED_EMPLOYER_SUBMISSIONS: bool(false),

    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    /** Requests per minute per client for search and job listing endpoints. */
    SEARCH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),

    JOB_EXPIRY_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
    /** Minutes between job-alert / deadline-reminder sweeps. 0 disables. */
    ALERT_DISPATCH_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(15),

    /** Google OAuth is enabled only when all three are set. */
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    /** Must exactly match the redirect URI registered in Google Cloud Console. */
    GOOGLE_REDIRECT_URI: z.string().url().optional(),

    // Integrations — wired in later stages; validated here so misconfiguration fails fast.
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    REDIS_URL: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().default('DharamAiTech <no-reply@jobsetu.local>')
      .transform((sender) => sender.replace(/^JobSetu(?=\s*<)/i, 'DharamAiTech')),
    /** `console` logs emails (dev), `resend` sends them, `memory` captures them (tests). Auto-detected when unset. */
    MAIL_TRANSPORT: z.enum(['console', 'resend', 'memory']).optional(),
  })
  .superRefine((env, ctx) => {
    const google = [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI];
    if (google.some(Boolean) && !google.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_ID'],
        message: 'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI together (or none)',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (!env.MONGODB_URI) {
      ctx.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'Required in production' });
    }
    if (env.MONGODB_IN_MEMORY) {
      ctx.addIssue({ code: 'custom', path: ['MONGODB_IN_MEMORY'], message: 'Not allowed in production' });
    }
    for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
      if (env[key].startsWith(DEV_SECRET)) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Set a strong secret in production' });
      }
    }
    if (!env.RESEND_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'Required in production (verification and reset emails)' });
    }
    if (!env.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'Must be true in production' });
    }
  });

// Treat `KEY=` (empty) as unset so defaults apply, matching how .env.example is written.
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.safeParse(raw);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // Logger depends on env, so print directly and exit.
  console.error(`\n[env] Invalid environment configuration:\n${issues}\n`);
  process.exit(1);
}

const data = parsed.data;

export const env = {
  ...data,
  isProduction: data.NODE_ENV === 'production',
  isTest: data.NODE_ENV === 'test',
  isDevelopment: data.NODE_ENV === 'development',
  corsOrigins: data.CORS_ORIGINS.length ? data.CORS_ORIGINS : [data.WEB_APP_URL],
  usingDevSecrets: data.JWT_ACCESS_SECRET.startsWith(DEV_SECRET),
  googleEnabled: Boolean(data.GOOGLE_CLIENT_ID && data.GOOGLE_CLIENT_SECRET && data.GOOGLE_REDIRECT_URI),
  mailTransport:
    data.MAIL_TRANSPORT ?? (data.NODE_ENV === 'test' ? 'memory' : data.RESEND_API_KEY ? 'resend' : 'console'),
} as const;

export type Env = typeof env;
