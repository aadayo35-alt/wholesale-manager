/**
 * Environment configuration.
 *
 * All secrets and environment-specific values live in the process environment
 * and are validated once at boot. The application refuses to start with an
 * invalid configuration rather than failing later at runtime.
 */
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { assertTestDatabaseUrl } from '../lib/test-database.cjs';
import { loadEnvironmentFiles, readEnvFile } from './environment-files.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Walks upwards from this file until it finds the repository root (the folder
 * holding the workspace `package.json`). This keeps the lookup correct both
 * when running from `src/` (tsx development) and from `dist/` (production).
 */
function findRepoRoot(start: string): string {
  let current = start;
  for (let depth = 0; depth < 6; depth += 1) {
    const marker = path.join(current, 'package.json');
    if (existsSync(marker)) {
      try {
        const content = JSON.parse(readFileSync(marker, 'utf8')) as { name?: string };
        if (content.name === 'wholesale-manager') return current;
      } catch {
        // Ignore unreadable package.json files and keep walking upwards.
      }
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return start;
}

const repoRoot = findRepoRoot(__dirname);
const serverRoot = path.resolve(repoRoot, 'apps', 'server');

// In test mode the values of the environment are protected: the test
// bootstrap puts the URL of the test database into the environment, and the
// `.env` of the shop cannot take it away again. In every other mode the
// `.env` of the server wins, the way it always did.
//
// The mode is read from the environment and from the `.env` files, so a
// project that sets `NODE_ENV=test` in its `.env` is protected as well.
const fileNodeEnv =
  readEnvFile(path.join(serverRoot, '.env')).NODE_ENV ??
  readEnvFile(path.join(repoRoot, '.env')).NODE_ENV;
const isTestMode = process.env.NODE_ENV === 'test' || fileNodeEnv === 'test';

loadEnvironmentFiles({
  repoRoot,
  serverRoot,
  protect: isTestMode ? ['DATABASE_URL', 'NODE_ENV'] : [],
});

// In test mode the server may only talk to a test database. The guard stops
// the boot before a single query is sent to the database of the shop.
if (process.env.NODE_ENV === 'test' && process.env.DATABASE_URL) {
  try {
    assertTestDatabaseUrl(process.env.DATABASE_URL);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => (typeof value === 'boolean' ? value : value === 'true'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(12),
  CORS_ORIGINS: z.string().default('*'),
  TRUST_PROXY: booleanFromEnv.default(false),
  COOKIE_SECURE: booleanFromEnv.default(false),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ENABLE_SWAGGER: booleanFromEnv.default(false),
  /// When this is on, the health endpoint tells which database the server is
  /// connected to. The browser verification scripts use it to make sure they
  /// never write into the database of the shop.
  EXPOSE_DATABASE_NAME: booleanFromEnv.default(false),
  SSL_KEY_PATH: z.string().optional(),
  SSL_CERT_PATH: z.string().optional(),
  SEED_ADMIN_EMAIL: z.string().default('admin@muzamilwholesale.local'),
  SEED_ADMIN_PASSWORD: z.string().default('ChangeMe123!'),
  SEED_ADMIN_NAME: z.string().default('Muzamil Shaikh'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues.join('\n')}`);
  process.exit(1);
}

const raw = parsed.data;

export const env = {
  ...raw,
  isProduction: raw.NODE_ENV === 'production',
  isDevelopment: raw.NODE_ENV === 'development',
  /**
   * HTTPS is enabled when both a key and a certificate are configured. This is
   * how the local PWA installation gets a secure context without touching the
   * public internet.
   */
  useHttps: Boolean(raw.SSL_KEY_PATH && raw.SSL_CERT_PATH),
  /** Origins allowed to call the API. `*` disables the check (local LAN default). */
  corsOrigins:
    raw.CORS_ORIGINS === '*'
      ? '*'
      : raw.CORS_ORIGINS.split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
  repoRoot,
  serverRoot,
} as const;

export type Env = typeof env;
