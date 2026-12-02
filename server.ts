import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { getCapabilityFlags, getServerEnv } from './src/lib/env.ts';
import { PRICING_CONFIG, getEffectivePlanTier } from './src/config/plans.ts';
import { requireAuth, type AuthRequest } from './src/server/authMiddleware.ts';
import { createCorsMiddleware, parseAllowedOrigins } from './src/server/cors.ts';
import { createRateLimiter } from './src/server/rateLimit.ts';
import {
  SAFE_STORAGE_IDENTIFIER_REGEX,
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  headStoredObject,
  removeStoredObjectSafely,
  resolveStorageProvider,
} from './src/server/storage.ts';
import {
  executeAbandonUploadIntents,
  executeAssetDownload,
  executeCronCleanup,
  executeDeleteAccount,
  executeDeleteAsset,
  executeDeleteBatch,
  executePresignUpload,
  verifyBatchAssetsBeforePersist,
} from './src/server/storageWorkflow.ts';
import { executeListBatches } from './src/server/historyWorkflow.ts';
import {
  clearAssetStorageKeys,
  createBatchWithUsage,
  deleteOwnedAsset,
  deleteOwnedBatch,
  deleteUploadIntentsByIds,
  deleteUploadIntentsByStorageKeys,
  exportAllUserData,
  findExpiredStoredAssetsBatch,
  findStalePendingUploadIntentsBatch,
  getMonthlyUsageCount,
  getOwnedAsset,
  getOwnedBatchWithAssets,
  getTotalBatchCount,
  getTotalProcessedCount,
  listOwnedPendingUploadIntentsForBatch,
  listUserBatches,
  listUserBatchesPage,
  listUserPendingUploadIntentsBatch,
  listUserStoredAssetKeysBatch,
  recordPendingUploadIntent,
} from './src/db/batches.ts';
import {
  deleteUserAccountRecord,
  recordAuditLog,
  updateUserPreferences,
} from './src/db/users.ts';
import { getUserActiveSubscription } from './src/db/subscriptions.ts';
import {
  cancelActiveSubscription,
  createBillingPortalUrl,
  createProCheckoutSession,
  handlePaystackWebhookEvent,
  handleStripeWebhookEvent,
  verifyPaystackCheckoutReturn,
  verifyStripeCheckoutReturn,
} from './src/server/billing.ts';
import { checkMonthlyUsageAllowance, getUsagePeriodKey } from './src/lib/billingDomain.ts';
import { db } from './src/db/index.ts';
import { contactMessages } from './src/db/schema.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = getServerEnv();
const app = express();

app.set('trust proxy', 1);

// Security headers (no X-Frame-Options to preserve preview iframe embedding)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Raw body parsing strictly for payment webhook signature verification
app.post(
  '/api/webhooks/stripe',
  express.raw({ type: 'application/json', limit: '1mb' }),
  async (req, res) => {
    try {
      const signature = req.header('stripe-signature');
      const result = await handleStripeWebhookEvent(req.body as Buffer, signature);
      res.status(200).json({ received: true, ...result });
    } catch (error) {
      console.error('Stripe webhook error:', error);
      res.status(400).json({ error: 'Invalid Stripe webhook signature or payload.' });
    }
  }
);

app.post(
  '/api/webhooks/paystack',
  express.raw({ type: 'application/json', limit: '1mb' }),
  async (req, res) => {
    try {
      const signature = req.header('x-paystack-signature');
      const result = await handlePaystackWebhookEvent(req.body as Buffer, signature);
      res.status(200).json({ received: true, ...result });
    } catch (error) {
      console.error('Paystack webhook error:', error);
      res.status(400).json({ error: 'Invalid Paystack webhook signature or payload.' });
    }
  }
);

app.use(express.json({ limit: '2mb' }));

const allowedCorsOrigins = parseAllowedOrigins(env.CORS_ALLOWED_ORIGINS);
const corsMiddleware = createCorsMiddleware({
  allowedOrigins: allowedCorsOrigins,
  appUrl: env.APP_URL,
});

const apiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120 });
const strictLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20 });
app.use('/api', corsMiddleware);
app.use('/api', apiLimiter);

// Public capability status (boolean flags only, never exposes credentials)
app.get('/api/public/config', (_req, res) => {
  const flags = getCapabilityFlags();
  res.json({
    capabilities: {
      storageEnabled: flags.storageEnabled,
      stripeEnabled: flags.stripeEnabled,
      paystackEnabled: flags.paystackEnabled,
      primaryBillingProvider: flags.primaryBillingProvider,
      retentionPolicy: flags.retentionPolicy,
    },
    pricing: {
      currency: PRICING_CONFIG.currency,
      proMonthlyMinor: PRICING_CONFIG.proMonthlyMinor,
      plans: PRICING_CONFIG.plans,
    },
  });
});

// Public contact form
const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  subject: z.string().trim().min(3).max(160),
  message: z.string().trim().min(10).max(4000),
});

app.post('/api/contact', strictLimiter, async (req, res) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide valid name, email, subject, and message.' });
  }
  try {
    await db.insert(contactMessages).values(parsed.data);
    return res.status(201).json({ ok: true, message: 'Message received. Our support team will respond by email.' });
  } catch (error) {
    console.error('Contact form save failed:', error);
    return res.status(500).json({ error: 'Unable to submit message right now.' });
  }
});

// Authenticated user profile, usage, and subscription summary
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const effectiveTier = getEffectivePlanTier(dbUser.planTier, dbUser.premiumUntil);
    const plan = PRICING_CONFIG.plans[effectiveTier];
    const periodKey = getUsagePeriodKey();
    const [monthlyUsed, totalProcessed, totalBatches, subscription, batches] = await Promise.all([
      getMonthlyUsageCount(dbUser.id, periodKey),
      getTotalProcessedCount(dbUser.id),
      getTotalBatchCount(dbUser.id),
      getUserActiveSubscription(dbUser.id),
      listUserBatches(dbUser.id, 6),
    ]);

    res.json({
      user: {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
        locale: dbUser.locale,
        currency: dbUser.currency,
        themePreference: dbUser.themePreference,
        defaultFormat: dbUser.defaultFormat,
        defaultQuality: dbUser.defaultQuality,
        onboardingCompleted: dbUser.onboardingCompleted,
        planTier: effectiveTier,
        premiumUntil: dbUser.premiumUntil,
        createdAt: dbUser.createdAt,
      },
      plan,
      usage: {
        periodKey,
        monthlyUsed,
        monthlyLimit: plan.monthlyImageLimit,
        remaining: Math.max(0, plan.monthlyImageLimit - monthlyUsed),
        totalProcessed,
        totalBatches,
      },
      subscription,
      batches,
    });
  } catch (error) {
    console.error('Failed to load /api/me:', error);
    res.status(500).json({ error: 'Unable to load account summary.' });
  }
});

const preferencesSchema = z.object({
  displayName: z.string().trim().max(120).nullable().optional(),
  locale: z.string().trim().min(2).max(20).optional(),
  currency: z.string().trim().length(3).optional(),
  themePreference: z.enum(['dark', 'light']).optional(),
  defaultFormat: z.enum(['jpeg', 'png', 'webp']).optional(),
  defaultQuality: z.number().int().min(30).max(100).optional(),
  onboardingCompleted: z.boolean().optional(),
});

app.patch('/api/me/preferences', requireAuth, async (req: AuthRequest, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid account preference values.' });
  }
  try {
    const updated = await updateUserPreferences(req.dbUser!.id, parsed.data);
    return res.json({ user: updated });
  } catch (error) {
    console.error('Failed to update preferences:', error);
    return res.status(500).json({ error: 'Unable to update preferences.' });
  }
});

// Presigned S3/R2 upload URL (when object storage is configured)
const presignUploadSchema = z.object({
  batchId: z.string().regex(SAFE_STORAGE_IDENTIFIER_REGEX),
  assetId: z.string().regex(SAFE_STORAGE_IDENTIFIER_REGEX),
  format: z.enum(['jpeg', 'png', 'webp']),
  contentLength: z.number().int().positive().max(55 * 1024 * 1024),
});

app.post('/api/storage/presign-upload', requireAuth, async (req: AuthRequest, res) => {
  const parsed = presignUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid upload request.' });
  }

  try {
    const result = await executePresignUpload(req.dbUser!, parsed.data, {
      getMonthlyUsageCount,
      createPresignedUploadUrl,
      recordPendingUploadIntent,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Presign upload error:', error);
    return res.status(500).json({ error: 'Unable to prepare cloud upload URL.' });
  }
});

const abandonUploadSchema = z.object({
  batchId: z.string().regex(SAFE_STORAGE_IDENTIFIER_REGEX),
  assetIds: z.array(z.string().regex(SAFE_STORAGE_IDENTIFIER_REGEX)).max(100).optional(),
});

app.post('/api/storage/abandon-upload', requireAuth, async (req: AuthRequest, res) => {
  const parsed = abandonUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid upload cleanup request.' });
  }

  try {
    const result = await executeAbandonUploadIntents(req.dbUser!.id, parsed.data, {
      listOwnedPendingUploadIntentsForBatch,
      removeStoredObject: removeStoredObjectSafely,
      deleteUploadIntentsByIds,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Abandon upload cleanup error:', error);
    return res.status(500).json({ error: 'Unable to clean up pending uploads right now.' });
  }
});

// Check quota before client starts large batch
app.post('/api/batches/check-quota', requireAuth, async (req: AuthRequest, res) => {
  const count = Number(req.body?.count ?? 0);
  if (!Number.isInteger(count) || count <= 0) {
    return res.status(400).json({ error: 'Batch count must be a positive integer.' });
  }
  const dbUser = req.dbUser!;
  const effectiveTier = getEffectivePlanTier(dbUser.planTier, dbUser.premiumUntil);
  const plan = PRICING_CONFIG.plans[effectiveTier];
  if (count > plan.maxBatchSize) {
    return res.status(400).json({
      allowed: false,
      reason: `Batch size (${count}) exceeds ${plan.name} plan limit of ${plan.maxBatchSize} files.`,
    });
  }
  const used = await getMonthlyUsageCount(dbUser.id);
  const check = checkMonthlyUsageAllowance({
    planTier: effectiveTier,
    usedThisMonth: used,
    requestedCount: count,
  });
  return res.json(check);
});

const batchRecordSchema = z.object({
  batchId: z.string().regex(SAFE_STORAGE_IDENTIFIER_REGEX).optional(),
  idempotencyKey: z.string().min(8).max(128),
  title: z.string().trim().min(1).max(120),
  presetId: z.string().trim().min(1).max(80),
  settings: z.object({
    presetId: z.string(),
    width: z.number().int().min(16).max(8192),
    height: z.number().int().min(16).max(8192),
    fitMode: z.enum(['cover', 'contain']),
    format: z.enum(['jpeg', 'png', 'webp']),
    quality: z.number().int().min(10).max(100),
    paddingPx: z.number().int().min(0).max(1000),
    backgroundColor: z.string().min(4).max(32),
    stripMetadata: z.boolean(),
  }),
  assets: z
    .array(
      z.object({
        id: z.string().regex(SAFE_STORAGE_IDENTIFIER_REGEX),
        originalFilename: z.string().min(1).max(255),
        outputFilename: z.string().min(1).max(255),
        originalMime: z.string().min(1).max(80),
        outputFormat: z.enum(['jpeg', 'png', 'webp']),
        originalWidth: z.number().int().min(0).max(40000),
        originalHeight: z.number().int().min(0).max(40000),
        outputWidth: z.number().int().min(0).max(8192),
        outputHeight: z.number().int().min(0).max(8192),
        originalBytes: z.number().int().min(0),
        outputBytes: z.number().int().min(0),
        storageKey: z.string().max(500).nullable(),
        storageProvider: z.enum(['r2', 's3', 'client_only']),
        status: z.enum(['completed', 'failed']),
        errorMessage: z.string().max(400).nullable().optional(),
      })
    )
    .min(1)
    .max(100),
});

app.post('/api/batches', requireAuth, async (req: AuthRequest, res) => {
  const parsed = batchRecordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid batch metadata payload.' });
  }
  const dbUser = req.dbUser!;
  const { batchId, ...batchPayload } = parsed.data;
  const flags = getCapabilityFlags();

  try {
    const verification = await verifyBatchAssetsBeforePersist(
      dbUser,
      { batchId, assets: batchPayload.assets },
      {
        storageEnabled: flags.storageEnabled,
        expectedStorageProvider: resolveStorageProvider(env.S3_ENDPOINT),
        headStoredObject,
      }
    );
    if (verification.ok === false) {
      return res.status(verification.status).json({ error: verification.error });
    }
  } catch (error) {
    console.error('Object verification failed:', error);
    return res.status(503).json({ error: 'Unable to verify stored cloud objects right now.' });
  }

  try {
    const result = await createBatchWithUsage({
      userId: dbUser.id,
      ...batchPayload,
    });
    if (!dbUser.onboardingCompleted) {
      await updateUserPreferences(dbUser.id, { onboardingCompleted: true }).catch(() => undefined);
    }
    return res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save batch.';
    const statusCode = message.includes('allowance') || message.includes('exceeds') ? 403 : 500;
    return res.status(statusCode).json({ error: message });
  }
});

app.get('/api/batches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await executeListBatches(
      req.dbUser!.id,
      {
        cursor: req.query.cursor,
        limit: req.query.limit,
      },
      { listUserBatchesPage }
    );
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('List batches failed:', error);
    return res.status(500).json({ error: 'Unable to load batch history.' });
  }
});

app.get('/api/assets/:id/download', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await executeAssetDownload(req.dbUser!.id, req.params.id, {
      getOwnedAsset,
      createPresignedDownloadUrl,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Presign download failed:', error);
    return res.status(500).json({ error: 'Unable to generate download link.' });
  }
});

app.delete('/api/assets/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await executeDeleteAsset(req.dbUser!.id, req.params.id, {
      getOwnedAsset,
      removeStoredObject: removeStoredObjectSafely,
      deleteOwnedAsset,
      deleteUploadIntentsByStorageKeys,
      recordAuditLog,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Delete asset failed:', error);
    return res.status(500).json({ error: 'Unable to delete asset.' });
  }
});

app.delete('/api/batches/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await executeDeleteBatch(req.dbUser!.id, req.params.id, {
      getOwnedBatchWithAssets,
      removeStoredObject: removeStoredObjectSafely,
      clearAssetStorageKeys,
      deleteOwnedBatch,
      deleteUploadIntentsByStorageKeys,
      recordAuditLog,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Delete batch failed:', error);
    return res.status(500).json({ error: 'Unable to delete batch.' });
  }
});

// Billing endpoints (modular Stripe & Paystack)
app.post('/api/billing/checkout', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  const provider = req.body?.provider === 'paystack' ? 'paystack' : 'stripe';
  const dbUser = req.dbUser!;
  const appBaseUrl =
    env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;

  try {
    const result = await createProCheckoutSession({
      userId: dbUser.id,
      userUid: dbUser.uid,
      email: dbUser.email,
      provider,
      appBaseUrl,
    });
    return res.json(result);
  } catch (error) {
    console.error('Checkout creation error:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to start checkout session.',
    });
  }
});

app.post('/api/billing/portal', requireAuth, async (req: AuthRequest, res) => {
  const appBaseUrl =
    env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
  try {
    const result = await createBillingPortalUrl({
      userId: req.dbUser!.id,
      appBaseUrl,
    });
    return res.json(result);
  } catch (error) {
    console.error('Billing portal error:', error);
    return res.status(500).json({ error: 'Unable to open billing management portal.' });
  }
});

app.post('/api/billing/verify', requireAuth, async (req: AuthRequest, res) => {
  const provider = req.body?.provider === 'paystack' ? 'paystack' : 'stripe';
  const reference = String(req.body?.reference || req.body?.sessionId || '').trim();
  if (!reference) {
    return res.status(400).json({ verified: false, message: 'Missing checkout reference.' });
  }
  try {
    if (provider === 'stripe') {
      const result = await verifyStripeCheckoutReturn({
        userId: req.dbUser!.id,
        sessionId: reference,
      });
      return res.json(result);
    }
    const result = await verifyPaystackCheckoutReturn({
      userId: req.dbUser!.id,
      reference,
    });
    return res.json(result);
  } catch (error) {
    console.error('Checkout verification error:', error);
    return res.status(500).json({ verified: false, message: 'Unable to verify checkout status.' });
  }
});

app.post('/api/billing/cancel', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  try {
    const result = await cancelActiveSubscription({ userId: req.dbUser!.id });
    return res.json(result);
  } catch (error) {
    console.error('Subscription cancellation error:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to cancel subscription.',
    });
  }
});

// Privacy & Account Data Export / Deletion
app.get('/api/account/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await exportAllUserData(req.dbUser!.id);
    await recordAuditLog(req.dbUser!.id, 'account.data_exported');
    res.setHeader('Content-Disposition', 'attachment; filename="frameflow-account-export.json"');
    res.json(data);
  } catch (error) {
    console.error('Account data export failed:', error);
    res.status(500).json({ error: 'Unable to export account data.' });
  }
});

app.delete('/api/account', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  try {
    const result = await executeDeleteAccount(
      { id: req.dbUser!.id, uid: req.dbUser!.uid },
      {
        listUserStoredAssetKeysBatch,
        listUserPendingUploadIntentsBatch,
        removeStoredObject: removeStoredObjectSafely,
        clearAssetStorageKeys,
        deleteUploadIntentsByIds,
        recordAuditLog,
        deleteUserAccountRecord,
      }
    );
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Account deletion failed:', error);
    return res.status(500).json({ error: 'Unable to delete account.' });
  }
});

// Fail-closed scheduled retention & orphaned-upload cleanup endpoint
app.post('/api/cron/cleanup', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.header('authorization') ?? '';
  if (!secret || secret.length < 16) {
    return res.status(503).json({ error: 'Cron secret not configured.' });
  }

  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  const provided = Buffer.from(authHeader, 'utf8');
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    return res.status(401).json({ error: 'Unauthorized cron caller.' });
  }

  try {
    const result = await executeCronCleanup({
      findExpiredStoredAssetsBatch,
      findStalePendingUploadIntentsBatch,
      removeStoredObject: removeStoredObjectSafely,
      clearAssetStorageKeys,
      deleteUploadIntentsByIds,
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Cron cleanup failed:', error);
    return res.status(500).json({ error: 'Retention cleanup failed.' });
  }
});

async function startServer() {
  if (env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) return next();
        const code = transformed.code.replace(
          'const createWebSocketModuleRunnerTransport = (options) => {',
          'const createWebSocketModuleRunnerTransport = () => ({ async connect() {}, async disconnect() {}, send() {} }); const _disabledWsTransport = (options) => {'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        return res.status(200).send(code);
      } catch {
        return next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith(`${path.sep}manifest.webmanifest`)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found.' });
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`FrameFlow server listening on http://0.0.0.0:${env.PORT}`);
  });
}

startServer();
