import { z } from 'zod';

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
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  STORAGE_RETENTION_DAYS: z.coerce.number().int().positive().default(30),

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
    retentionDays: env.STORAGE_RETENTION_DAYS,
  };
}
