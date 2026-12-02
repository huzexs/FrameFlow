import { z } from 'zod';
import { resolveRetentionDays } from '../config/plans.ts';

const LOCAL_STORAGE_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLocalStorageHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return LOCAL_STORAGE_HOSTS.has(normalized) || normalized.endsWith('.localhost');
}

export function validateAndNormalizeS3Endpoint(rawValue?: string | null): string | undefined {
  const trimmed = (rawValue ?? '').trim();
  if (!trimmed) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid S3_ENDPOINT "${trimmed}". Expected an absolute URL such as https://<account-id>.r2.cloudflarestorage.com or blank for default AWS S3.`
    );
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'https:' && protocol !== 'http:') {
    throw new Error(
      `Unsupported protocol "${parsed.protocol}" in S3_ENDPOINT. Only https: (or http: for local development) is permitted.`
    );
  }

  if (!parsed.host) {
    throw new Error(`Invalid S3_ENDPOINT "${trimmed}". Endpoint hostname is required.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('S3_ENDPOINT must not contain embedded credentials.');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('S3_ENDPOINT must not contain query strings or URL fragments.');
  }

  if (parsed.pathname && parsed.pathname !== '/') {
    throw new Error(
      `S3_ENDPOINT "${trimmed}" must not include a bucket path or trailing path ("${parsed.pathname}"). Configure the bucket name in S3_BUCKET instead.`
    );
  }

  if (protocol === 'http:' && !isLocalStorageHostname(parsed.hostname)) {
    throw new Error(
      `Insecure HTTP S3_ENDPOINT "${parsed.origin}" is only allowed for local development (localhost, 127.0.0.1, ::1). Use HTTPS.`
    );
  }

  return parsed.origin;
}

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.string().url().optional().or(z.literal('')),
  CORS_ALLOWED_ORIGINS: z.string().optional(),

  // Cloud SQL PostgreSQL (required in runtime with Cloud SQL)
  SQL_HOST: z.string().optional(),
  SQL_USER: z.string().optional(),
  SQL_PASSWORD: z.string().optional(),
  SQL_DB_NAME: z.string().optional(),

  // Object Storage (S3 / Cloudflare R2) - Optional
  S3_ENDPOINT: z
    .string()
    .optional()
    .transform((val, ctx) => {
      try {
        return validateAndNormalizeS3Endpoint(val);
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          message: error instanceof Error ? error.message : 'Invalid S3_ENDPOINT configuration.',
        });
        return z.NEVER;
      }
    }),
  S3_REGION: z
    .string()
    .optional()
    .transform((val) => val?.trim() || 'auto'),
  S3_BUCKET: z
    .string()
    .optional()
    .transform((val) => val?.trim() || undefined),
  S3_ACCESS_KEY_ID: z
    .string()
    .optional()
    .transform((val) => val?.trim() || undefined),
  S3_SECRET_ACCESS_KEY: z
    .string()
    .optional()
    .transform((val) => val?.trim() || undefined),
  STORAGE_RETENTION_DAYS: z
    .string()
    .optional()
    .transform((val, ctx) => {
      const trimmed = (val ?? '').trim();
      if (!trimmed) {
        return undefined;
      }
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'STORAGE_RETENTION_DAYS must be a positive integer when set.',
        });
        return z.NEVER;
      }
      return parsed;
    }),

  // Billing Providers (Test/Sandbox) - Optional
  APP_PRIMARY_BILLING_PROVIDER: z.enum(['stripe', 'paystack']).default('stripe'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRO_PRICE_ID: z.string().optional(),
  PAYSTACK_SECRET_KEY: z.string().optional(),
  PAYSTACK_PRO_PLAN_CODE: z.string().optional(),

  // Cron Security
  CRON_SECRET: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (!cachedEnv) {
    const parsed = serverEnvSchema.safeParse(process.env);
    if (!parsed.success) {
      console.error('Invalid server environment configuration:', parsed.error.flatten().fieldErrors);
      throw new Error('Server environment configuration validation failed.');
    }
    cachedEnv = parsed.data;
  }
  return cachedEnv;
}

export function resetServerEnvForTests(): void {
  cachedEnv = null;
}

export function getCapabilityFlags() {
  const env = getServerEnv();
  const storageEnabled = Boolean(
    env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
  );
  const stripeEnabled = Boolean(
    env.STRIPE_SECRET_KEY && env.STRIPE_PRO_PRICE_ID
  );
  const stripeWebhookEnabled = Boolean(
    env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET
  );
  const paystackEnabled = Boolean(
    env.PAYSTACK_SECRET_KEY && env.PAYSTACK_PRO_PLAN_CODE
  );
  const databaseEnabled = Boolean(
    env.SQL_HOST && env.SQL_USER && env.SQL_PASSWORD && env.SQL_DB_NAME
  );

  return {
    databaseEnabled,
    storageEnabled,
    stripeEnabled,
    stripeWebhookEnabled,
    paystackEnabled,
    primaryBillingProvider: env.APP_PRIMARY_BILLING_PROVIDER,
    minimumRetentionDays: env.STORAGE_RETENTION_DAYS ?? null,
    retentionPolicy: {
      freeDays: resolveRetentionDays('free', env.STORAGE_RETENTION_DAYS),
      proDays: resolveRetentionDays('pro', env.STORAGE_RETENTION_DAYS),
    },
  };
}
