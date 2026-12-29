import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import mongoose from 'mongoose';
import { z } from 'zod';
import { durationToMs } from '../utils/duration';

// Source lives in src/config and the bundled config lives in dist. Both use the API package's .env.
const parent = new URL('../', import.meta.url);
const apiRoot = existsSync(new URL('package.json', parent)) ? parent : new URL('../', parent);
if (process.env.NODE_ENV !== 'production' && (process.env.NODE_ENV !== 'test' || process.env.RUN_AI_LIVE_TEST === '1')) {
  loadDotenv({ path: fileURLToPath(new URL('.env', apiRoot)), quiet: true });
} else if (process.env.NODE_ENV === 'test' && process.env.RUN_AI_IMPORT_EVAL_LIVE === '1' && !process.env.GEMINI_API_KEY) {
  const { parsed } = loadDotenv({ path: fileURLToPath(new URL('.env', apiRoot)), processEnv: {}, quiet: true });
  if (parsed?.GEMINI_API_KEY) process.env.GEMINI_API_KEY = parsed.GEMINI_API_KEY;
}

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
export const PRODUCTION_DATABASE = 'DharamAiTech';

export function isProductionAtlasUri(uri: string | undefined): boolean {
  if (!uri || uri.includes('#')) return false;

  try {
    const url = new URL(uri);
    if (decodeURIComponent(url.pathname) !== `/${PRODUCTION_DATABASE}`) return false;

    // The driver constructor validates the URI and its options without opening a connection.
    const options = new mongoose.mongo.MongoClient(uri).options;
    return Boolean(options.srvHost && /\.mongodb\.net\.?$/i.test(options.srvHost))
      && options.dbName === PRODUCTION_DATABASE
      && options.tls
      && options.rejectUnauthorized !== false
      && options.checkServerIdentity === undefined;
  } catch {
    // Driver errors can contain credential text. Report only the schema's fixed message.
    return false;
  }
}

const origin = z.string().trim().url().refine((value) => {
  const url = URL.canParse(value) ? new URL(value) : null;
  return url && ['http:', 'https:'].includes(url.protocol) && (value === url.origin || value === `${url.origin}/`);
}, 'Use a bare HTTP(S) origin').transform((value) => new URL(value).origin);
const jwtTtl = z.string().trim().regex(/^[1-9]\d*[smhd]?$/, 'Use a positive duration such as 900, 15m or 7d')
  .refine((value) => /^[1-9]\d*[smhd]?$/.test(value) && Number.isSafeInteger(durationToMs(value)), 'Duration is out of range');

const aiModel = z.string().trim().min(1).max(160).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/);
const aiKey = z.string().trim().max(1024).regex(/^\S+$/).optional();
const ollamaOrigin = z.string().trim().max(500).url().refine((value) => {
  const url = URL.canParse(value) ? new URL(value) : null;
  return Boolean(url && ['http:', 'https:'].includes(url.protocol) && url.pathname === '/'
    && !url.username && !url.password && !url.search && !url.hash);
}, 'Set a bare HTTP(S) origin, without credentials or a path');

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

    WEB_APP_URL: origin.default('http://localhost:5173'),
    PUBLIC_API_ORIGIN: origin.optional(),
    CORS_ORIGINS: csv.pipe(z.array(origin)),

    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_SECRET),
    JWT_REFRESH_SECRET: z.string().min(32).default(`${DEV_SECRET}-refresh`),
    JWT_ACCESS_TTL: jwtTtl.default('15m'),
    JWT_REFRESH_TTL: jwtTtl.default('7d'),
    COOKIE_DOMAIN: z.string().optional(),
    COOKIE_SECURE: bool(false),
    COOKIE_SAME_SITE: z.enum(['lax', 'none']).optional(),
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
    UPSTASH_REDIS_REST_URL: origin.refine((value) => value.startsWith('https://'), 'Use an HTTPS Upstash REST URL').optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().trim().min(1).optional(),
    AI_ENABLED: bool(false),
    AI_PROVIDER: z.enum(['gemini', 'openai', 'claude', 'ollama']).default('gemini'),
    GEMINI_API_KEY: aiKey,
    GEMINI_MODEL: aiModel.default('gemini-3.5-flash-lite'),
    OPENAI_API_KEY: aiKey,
    OPENAI_MODEL: aiModel.optional(),
    ANTHROPIC_API_KEY: aiKey,
    CLAUDE_MODEL: aiModel.optional(),
    OLLAMA_BASE_URL: ollamaOrigin.default('http://127.0.0.1:11434'),
    OLLAMA_MODEL: aiModel.optional(),
    AI_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(30_000),
    AI_MAX_INPUT_CHARS: z.coerce.number().int().min(1).max(100_000).default(30_000),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(64).max(16_384).default(4096),
    AI_MAX_RETRIES: z.coerce.number().int().min(0).max(4).default(2),
    AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(10),
    AI_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(1).max(100_000).default(200),
    AI_JOB_IMPORT_ENABLED: bool(false),
    AI_COMPANY_IMPORT_ENABLED: bool(false),
    AI_SEO_GENERATION_ENABLED: bool(false),
    AI_BULK_IMPORT_ENABLED: bool(false),
    AI_UNIVERSAL_IMPORT_ENABLED: bool(false),
    AI_IMPORT_FAST_MODEL: aiModel.default('gemini-3.5-flash-lite'),
    AI_IMPORT_SMART_MODEL: z.union([aiModel, z.literal('')]).default('gemini-3.6-flash'),
    AI_IMPORT_CACHE_HOURS: z.coerce.number().int().min(0).max(168).default(24),
    AI_IMPORT_MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(5_000_000).default(5_000_000),
    AI_IMPORT_MAX_PDF_BYTES: z.coerce.number().int().min(1024).max(12_000_000).default(12_000_000),
    AI_IMPORT_MAX_PDF_PAGES: z.coerce.number().int().min(1).max(80).default(60),
    AI_IMPORT_PDF_INLINE_BYTES: z.coerce.number().int().min(1024).max(8_000_000).default(4_000_000),
    AI_IMPORT_URL_CONTEXT_ORIGINS: csv.pipe(z.array(origin.refine((value) => value.startsWith('https://'), 'Use a trusted HTTPS origin')).max(20)),
    AI_IMPORT_URL_BLOCKED_DOMAINS: csv.pipe(z.array(z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i)).max(100))
      .transform((domains) => domains.map((domain) => domain.toLowerCase())),
    AI_IMPORT_SESSION_RETENTION_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    AI_IMPORT_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(6),
    AI_AUTO_PUBLISH: bool(false),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().default('DharamAiTech <no-reply@jobsetu.local>')
      .transform((sender) => sender.replace(/^JobSetu(?=\s*<)/i, 'DharamAiTech')),
    /** `console` logs emails (dev), `resend` sends them, `memory` captures them (tests). Auto-detected when unset. */
    MAIL_TRANSPORT: z.enum(['console', 'resend', 'memory']).optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.UPSTASH_REDIS_REST_URL) !== Boolean(env.UPSTASH_REDIS_REST_TOKEN)) {
      ctx.addIssue({ code: 'custom', path: ['UPSTASH_REDIS_REST_URL'], message: 'Set the Upstash REST URL and token together' });
    }
    if (env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SAME_SITE'], message: 'SameSite=None requires COOKIE_SECURE=true' });
    }
    const google = [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI];
    if (google.some(Boolean) && !google.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_ID'],
        message: 'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI together (or none)',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (!isProductionAtlasUri(env.MONGODB_URI)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: `Use a MongoDB Atlas mongodb+srv URI with /${PRODUCTION_DATABASE} before the query options and TLS verification enabled`,
      });
    }
    if (env.MONGODB_IN_MEMORY) {
      ctx.addIssue({ code: 'custom', path: ['MONGODB_IN_MEMORY'], message: 'Not allowed in production' });
    }
    for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
      if (env[key].startsWith(DEV_SECRET)) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Set a strong secret in production' });
      }
    }
    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['JWT_REFRESH_SECRET'], message: 'Use separate access and refresh signing secrets' });
    }
    for (const key of ['WEB_APP_URL', 'PUBLIC_API_ORIGIN'] as const) {
      if (!env[key]?.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Set the public HTTPS origin in production' });
      }
    }
    if (env.CORS_ORIGINS.some((value) => !value.startsWith('https://'))) {
      ctx.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: 'Use HTTPS origins in production' });
    }
    if (!env.RESEND_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'Required in production (verification and reset emails)' });
    }
    if (env.MAIL_FROM.endsWith('@jobsetu.local>')) {
      ctx.addIssue({ code: 'custom', path: ['MAIL_FROM'], message: 'Set a sender on your verified Resend domain' });
    }
    if (env.MAIL_TRANSPORT && env.MAIL_TRANSPORT !== 'resend') {
      ctx.addIssue({ code: 'custom', path: ['MAIL_TRANSPORT'], message: 'Production requires the Resend transport' });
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
  corsOrigins: [...new Set([data.WEB_APP_URL, ...data.CORS_ORIGINS])],
  cookieSameSite: data.COOKIE_SAME_SITE ?? (data.COOKIE_SECURE ? 'none' : 'lax'),
  usingDevSecrets: data.JWT_ACCESS_SECRET.startsWith(DEV_SECRET),
  googleEnabled: Boolean(data.GOOGLE_CLIENT_ID && data.GOOGLE_CLIENT_SECRET && data.GOOGLE_REDIRECT_URI),
  mailTransport:
    data.MAIL_TRANSPORT ?? (data.NODE_ENV === 'test' ? 'memory' : data.RESEND_API_KEY ? 'resend' : 'console'),
} as const;

export type Env = typeof env;
