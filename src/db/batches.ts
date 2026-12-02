import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  imageAssets,
  imageBatches,
  uploadIntents,
  usageEvents,
  users,
  type BatchSettingsSnapshot,
} from './schema.ts';
import {
  PRICING_CONFIG,
  computeAssetExpiresAt,
  getEffectivePlanTier,
} from '../config/plans.ts';
import { checkMonthlyUsageAllowance, getUsagePeriodKey } from '../lib/billingDomain.ts';
import { getServerEnv } from '../lib/env.ts';

export async function getMonthlyUsageCount(userId: number, periodKey = getUsagePeriodKey()): Promise<number> {
  try {
    const rows = await db
      .select({
        total: sql<number>`coalesce(sum(${usageEvents.imageCount}), 0)::int`,
      })
      .from(usageEvents)
      .where(and(eq(usageEvents.userId, userId), eq(usageEvents.periodKey, periodKey)));
    return Number(rows[0]?.total ?? 0);
  } catch (error) {
    console.error('Database error in getMonthlyUsageCount:', error);
    throw new Error('Unable to calculate monthly usage.', { cause: error });
  }
}

export async function getTotalProcessedCount(userId: number): Promise<number> {
  try {
    const rows = await db
      .select({
        total: sql<number>`coalesce(sum(${usageEvents.imageCount}), 0)::int`,
      })
      .from(usageEvents)
      .where(eq(usageEvents.userId, userId));
    return Number(rows[0]?.total ?? 0);
  } catch (error) {
    console.error('Database error in getTotalProcessedCount:', error);
    throw new Error('Unable to calculate lifetime usage.', { cause: error });
  }
}

export interface CreateBatchInput {
  userId: number;
  idempotencyKey: string;
  title: string;
  presetId: string;
  settings: BatchSettingsSnapshot;
  assets: Array<{
    id: string;
    originalFilename: string;
    outputFilename: string;
    originalMime: string;
    outputFormat: string;
    originalWidth: number;
    originalHeight: number;
    outputWidth: number;
    outputHeight: number;
    originalBytes: number;
    outputBytes: number;
    storageKey: string | null;
    storageProvider: 'r2' | 's3' | 'client_only';
    status: 'completed' | 'failed';
    errorMessage?: string | null;
  }>;
}

export async function createBatchWithUsage(input: CreateBatchInput) {
  try {
    const userRows = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
    const user = userRows[0];
    if (!user) {
      throw new Error('User record not found.');
    }

    const effectiveTier = getEffectivePlanTier(user.planTier, user.premiumUntil);
    const plan = PRICING_CONFIG.plans[effectiveTier];
    const periodKey = getUsagePeriodKey();
    const succeededAssets = input.assets.filter((a) => a.status === 'completed');
    const failedAssets = input.assets.filter((a) => a.status === 'failed');

    if (input.assets.length > plan.maxBatchSize) {
      throw new Error(`Batch exceeds maximum size of ${plan.maxBatchSize} files on the ${plan.name} plan.`);
    }

    return await db.transaction(async (tx) => {
      // Idempotency check to prevent duplicate usage charges on retries
      const existingEvent = await tx
        .select()
        .from(usageEvents)
        .where(eq(usageEvents.idempotencyKey, input.idempotencyKey))
        .limit(1);

      const storedKeys = input.assets
        .map((a) => a.storageKey)
        .filter((key): key is string => Boolean(key));

      if (existingEvent[0]?.batchId) {
        const existingBatch = await tx
          .select()
          .from(imageBatches)
          .where(and(eq(imageBatches.id, existingEvent[0].batchId), eq(imageBatches.userId, input.userId)))
          .limit(1);
        if (existingBatch[0]) {
          if (storedKeys.length > 0) {
            await tx
              .update(uploadIntents)
              .set({ status: 'committed', committedAt: new Date() })
              .where(
                and(
                  eq(uploadIntents.userId, input.userId),
                  inArray(uploadIntents.storageKey, storedKeys)
                )
              );
          }
          return { batch: existingBatch[0], duplicate: true };
        }
      }

      const usageRows = await tx
        .select({
          total: sql<number>`coalesce(sum(${usageEvents.imageCount}), 0)::int`,
        })
        .from(usageEvents)
        .where(and(eq(usageEvents.userId, input.userId), eq(usageEvents.periodKey, periodKey)));

      const usedThisMonth = Number(usageRows[0]?.total ?? 0);

      if (succeededAssets.length > 0) {
        const allowance = checkMonthlyUsageAllowance({
          planTier: effectiveTier,
          usedThisMonth,
          requestedCount: succeededAssets.length,
        });
        if (!allowance.allowed) {
          throw new Error(allowance.reason ?? 'Monthly usage allowance exceeded.');
        }
      }

      const batchId = crypto.randomUUID();
      const totalInputBytes = input.assets.reduce((sum, a) => sum + a.originalBytes, 0);
      const totalOutputBytes = succeededAssets.reduce((sum, a) => sum + a.outputBytes, 0);

      const status =
        failedAssets.length === 0
          ? 'completed'
          : succeededAssets.length === 0
            ? 'failed'
            : 'partial';

      const [createdBatch] = await tx
        .insert(imageBatches)
        .values({
          id: batchId,
          userId: input.userId,
          title: input.title,
          status,
          presetId: input.presetId,
          settingsJson: input.settings,
          totalFiles: input.assets.length,
          succeededFiles: succeededAssets.length,
          failedFiles: failedAssets.length,
          totalInputBytes,
          totalOutputBytes,
        })
        .returning();

      const expiresAt = computeAssetExpiresAt({
        planTier: effectiveTier,
        minimumRetentionDays: getServerEnv().STORAGE_RETENTION_DAYS,
      });

      if (input.assets.length > 0) {
        await tx.insert(imageAssets).values(
          input.assets.map((asset) => ({
            id: asset.id,
            batchId,
            userId: input.userId,
            originalFilename: asset.originalFilename,
            outputFilename: asset.outputFilename,
            originalMime: asset.originalMime,
            outputFormat: asset.outputFormat,
            originalWidth: asset.originalWidth,
            originalHeight: asset.originalHeight,
            outputWidth: asset.outputWidth,
            outputHeight: asset.outputHeight,
            originalBytes: asset.originalBytes,
            outputBytes: asset.outputBytes,
            storageKey: asset.storageKey,
            storageProvider: asset.storageProvider,
            status: asset.status,
            errorMessage: asset.errorMessage ?? null,
            expiresAt: asset.storageKey ? expiresAt : null,
          }))
        );
      }

      if (succeededAssets.length > 0) {
        await tx.insert(usageEvents).values({
          id: crypto.randomUUID(),
          userId: input.userId,
          batchId,
          idempotencyKey: input.idempotencyKey,
          eventType: 'image_processed',
          imageCount: succeededAssets.length,
          periodKey,
        });
      }

      if (storedKeys.length > 0) {
        await tx
          .update(uploadIntents)
          .set({ status: 'committed', committedAt: new Date() })
          .where(
            and(
              eq(uploadIntents.userId, input.userId),
              inArray(uploadIntents.storageKey, storedKeys)
            )
          );
      }

      return { batch: createdBatch, duplicate: false };
    });
  } catch (error) {
    console.error('Database error in createBatchWithUsage:', error);
    if (error instanceof Error && (error.message.includes('allowance') || error.message.includes('Batch exceeds'))) {
      throw error;
    }
    throw new Error('Unable to record batch results.', { cause: error });
  }
}

async function attachAssetsToBatches(
  userId: number,
  batches: Array<typeof imageBatches.$inferSelect>
) {
  const batchIds = batches.map((b) => b.id);
  const assets =
    batchIds.length > 0
      ? await db
          .select()
          .from(imageAssets)
          .where(and(eq(imageAssets.userId, userId), inArray(imageAssets.batchId, batchIds)))
          .orderBy(desc(imageAssets.createdAt), desc(imageAssets.id))
      : [];

  const assetsByBatch = new Map<string, typeof assets>();
  for (const asset of assets) {
    const list = assetsByBatch.get(asset.batchId) ?? [];
    list.push(asset);
    assetsByBatch.set(asset.batchId, list);
  }

  return batches.map((batch) => ({
    ...batch,
    assets: assetsByBatch.get(batch.id) ?? [],
  }));
}

export async function getTotalBatchCount(userId: number): Promise<number> {
  try {
    const rows = await db
      .select({
        total: sql<number>`count(*)::int`,
      })
      .from(imageBatches)
      .where(eq(imageBatches.userId, userId));
    return Number(rows[0]?.total ?? 0);
  } catch (error) {
    console.error('Database error in getTotalBatchCount:', error);
    throw new Error('Unable to count user batches.', { cause: error });
  }
}

export async function listUserBatches(userId: number, limit = 25) {
  try {
    const createdAtMs = sql`date_trunc('milliseconds', ${imageBatches.createdAt})`;
    const batches = await db
      .select()
      .from(imageBatches)
      .where(eq(imageBatches.userId, userId))
      .orderBy(desc(createdAtMs), desc(imageBatches.id))
      .limit(limit);

    return await attachAssetsToBatches(userId, batches);
  } catch (error) {
    console.error('Database error in listUserBatches:', error);
    throw new Error('Unable to fetch batch history.', { cause: error });
  }
}

export async function listUserBatchesPage(
  userId: number,
  cursor: { createdAt: Date; id: string } | null = null,
  limit = 20
) {
  try {
    const createdAtMs = sql`date_trunc('milliseconds', ${imageBatches.createdAt})`;
    const conditions = [eq(imageBatches.userId, userId)];

    if (cursor) {
      const cursorClause = or(
        lt(createdAtMs, cursor.createdAt),
        and(eq(createdAtMs, cursor.createdAt), lt(imageBatches.id, cursor.id))
      );
      if (cursorClause) {
        conditions.push(cursorClause);
      }
    }

    const rows = await db
      .select()
      .from(imageBatches)
      .where(and(...conditions))
      .orderBy(desc(createdAtMs), desc(imageBatches.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const batches = await attachAssetsToBatches(userId, pageRows);

    return { batches, hasMore };
  } catch (error) {
    console.error('Database error in listUserBatchesPage:', error);
    throw new Error('Unable to fetch paginated batch history.', { cause: error });
  }
}

export async function getOwnedAsset(userId: number, assetId: string) {
  try {
    const rows = await db
      .select()
      .from(imageAssets)
      .where(and(eq(imageAssets.id, assetId), eq(imageAssets.userId, userId)))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database error in getOwnedAsset:', error);
    throw new Error('Unable to retrieve image asset.', { cause: error });
  }
}

export async function getOwnedBatchWithAssets(userId: number, batchId: string) {
  try {
    const batchRows = await db
      .select()
      .from(imageBatches)
      .where(and(eq(imageBatches.id, batchId), eq(imageBatches.userId, userId)))
      .limit(1);
    const batch = batchRows[0];
    if (!batch) {
      return null;
    }

    const assets = await db
      .select()
      .from(imageAssets)
      .where(and(eq(imageAssets.batchId, batchId), eq(imageAssets.userId, userId)));

    return { batch, assets };
  } catch (error) {
    console.error('Database error in getOwnedBatchWithAssets:', error);
    throw new Error('Unable to retrieve batch.', { cause: error });
  }
}

export async function deleteOwnedAsset(userId: number, assetId: string) {
  try {
    const deleted = await db
      .delete(imageAssets)
      .where(and(eq(imageAssets.id, assetId), eq(imageAssets.userId, userId)))
      .returning();
    return deleted[0] ?? null;
  } catch (error) {
    console.error('Database error in deleteOwnedAsset:', error);
    throw new Error('Unable to delete image asset.', { cause: error });
  }
}

export async function deleteOwnedBatch(userId: number, batchId: string) {
  try {
    const assets = await db
      .select()
      .from(imageAssets)
      .where(and(eq(imageAssets.batchId, batchId), eq(imageAssets.userId, userId)));

    const deleted = await db
      .delete(imageBatches)
      .where(and(eq(imageBatches.id, batchId), eq(imageBatches.userId, userId)))
      .returning();

    return { batch: deleted[0] ?? null, assets };
  } catch (error) {
    console.error('Database error in deleteOwnedBatch:', error);
    throw new Error('Unable to delete batch.', { cause: error });
  }
}

export async function recordPendingUploadIntent(params: {
  userId: number;
  batchId: string;
  assetId: string;
  storageKey: string;
  storageProvider: 'r2' | 's3';
  cleanupEligibleAt: Date;
}): Promise<{ conflict: boolean }> {
  try {
    const existingRows = await db
      .select()
      .from(uploadIntents)
      .where(eq(uploadIntents.storageKey, params.storageKey))
      .limit(1);
    const existing = existingRows[0];

    if (existing) {
      if (existing.userId !== params.userId || existing.status === 'committed') {
        return { conflict: true };
      }
      await db
        .update(uploadIntents)
        .set({
          storageProvider: params.storageProvider,
          cleanupEligibleAt: params.cleanupEligibleAt,
        })
        .where(eq(uploadIntents.id, existing.id));
      return { conflict: false };
    }

    await db.insert(uploadIntents).values({
      id: crypto.randomUUID(),
      userId: params.userId,
      batchId: params.batchId,
      assetId: params.assetId,
      storageKey: params.storageKey,
      storageProvider: params.storageProvider,
      status: 'pending',
      cleanupEligibleAt: params.cleanupEligibleAt,
    });
    return { conflict: false };
  } catch (error) {
    console.error('Database error in recordPendingUploadIntent:', error);
    throw new Error('Unable to persist pending upload intent.', { cause: error });
  }
}

export async function listOwnedPendingUploadIntentsForBatch(
  userId: number,
  batchId: string,
  assetIds?: string[]
) {
  try {
    const conditions = [
      eq(uploadIntents.userId, userId),
      eq(uploadIntents.batchId, batchId),
      eq(uploadIntents.status, 'pending'),
    ];
    if (assetIds && assetIds.length > 0) {
      conditions.push(inArray(uploadIntents.assetId, assetIds));
    }
    return await db
      .select({
        id: uploadIntents.id,
        batchId: uploadIntents.batchId,
        assetId: uploadIntents.assetId,
        storageKey: uploadIntents.storageKey,
      })
      .from(uploadIntents)
      .where(and(...conditions));
  } catch (error) {
    console.error('Database error in listOwnedPendingUploadIntentsForBatch:', error);
    throw new Error('Unable to query pending upload intents.', { cause: error });
  }
}

export async function listUserStoredAssetKeysBatch(
  userId: number,
  afterId: string | null = null,
  limit = 100
) {
  try {
    const conditions = [eq(imageAssets.userId, userId), isNotNull(imageAssets.storageKey)];
    if (afterId) {
      conditions.push(gt(imageAssets.id, afterId));
    }
    return await db
      .select({
        id: imageAssets.id,
        storageKey: imageAssets.storageKey,
      })
      .from(imageAssets)
      .where(and(...conditions))
      .orderBy(asc(imageAssets.id))
      .limit(limit);
  } catch (error) {
    console.error('Database error in listUserStoredAssetKeysBatch:', error);
    throw new Error('Unable to enumerate account stored assets.', { cause: error });
  }
}

export async function listUserPendingUploadIntentsBatch(
  userId: number,
  afterId: string | null = null,
  limit = 100
) {
  try {
    const conditions = [eq(uploadIntents.userId, userId), eq(uploadIntents.status, 'pending')];
    if (afterId) {
      conditions.push(gt(uploadIntents.id, afterId));
    }
    return await db
      .select({
        id: uploadIntents.id,
        storageKey: uploadIntents.storageKey,
      })
      .from(uploadIntents)
      .where(and(...conditions))
      .orderBy(asc(uploadIntents.id))
      .limit(limit);
  } catch (error) {
    console.error('Database error in listUserPendingUploadIntentsBatch:', error);
    throw new Error('Unable to enumerate account pending upload intents.', { cause: error });
  }
}

export async function deleteUploadIntentsByIds(intentIds: string[]) {
  if (intentIds.length === 0) return;
  try {
    await db.delete(uploadIntents).where(inArray(uploadIntents.id, intentIds));
  } catch (error) {
    console.error('Database error in deleteUploadIntentsByIds:', error);
    throw new Error('Unable to remove upload intents.', { cause: error });
  }
}

export async function deleteUploadIntentsByStorageKeys(userId: number, storageKeys: string[]) {
  if (storageKeys.length === 0) return;
  try {
    await db
      .delete(uploadIntents)
      .where(and(eq(uploadIntents.userId, userId), inArray(uploadIntents.storageKey, storageKeys)));
  } catch (error) {
    console.error('Database error in deleteUploadIntentsByStorageKeys:', error);
  }
}

export async function exportAllUserData(userId: number) {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    const batches = await db.select().from(imageBatches).where(eq(imageBatches.userId, userId));
    const assets = await db.select().from(imageAssets).where(eq(imageAssets.userId, userId));
    const events = await db.select().from(usageEvents).where(eq(usageEvents.userId, userId));
    return {
      exportedAt: new Date().toISOString(),
      account: user ?? null,
      batches,
      assets,
      usageEvents: events,
    };
  } catch (error) {
    console.error('Database error in exportAllUserData:', error);
    throw new Error('Unable to export account data.', { cause: error });
  }
}

export async function findExpiredStoredAssets(now: Date = new Date()) {
  try {
    return await db
      .select()
      .from(imageAssets)
      .where(and(isNotNull(imageAssets.storageKey), lt(imageAssets.expiresAt, now)))
      .limit(200);
  } catch (error) {
    console.error('Database error in findExpiredStoredAssets:', error);
    throw new Error('Unable to query expired assets.', { cause: error });
  }
}

export async function findExpiredStoredAssetsBatch(
  now: Date = new Date(),
  afterId: string | null = null,
  limit = 100
) {
  try {
    const conditions = [isNotNull(imageAssets.storageKey), lt(imageAssets.expiresAt, now)];
    if (afterId) {
      conditions.push(gt(imageAssets.id, afterId));
    }
    return await db
      .select({
        id: imageAssets.id,
        storageKey: imageAssets.storageKey,
      })
      .from(imageAssets)
      .where(and(...conditions))
      .orderBy(asc(imageAssets.id))
      .limit(limit);
  } catch (error) {
    console.error('Database error in findExpiredStoredAssetsBatch:', error);
    throw new Error('Unable to query expired assets.', { cause: error });
  }
}

export async function findStalePendingUploadIntentsBatch(
  now: Date = new Date(),
  afterId: string | null = null,
  limit = 100
) {
  try {
    const conditions = [eq(uploadIntents.status, 'pending'), lt(uploadIntents.cleanupEligibleAt, now)];
    if (afterId) {
      conditions.push(gt(uploadIntents.id, afterId));
    }
    return await db
      .select({
        id: uploadIntents.id,
        storageKey: uploadIntents.storageKey,
      })
      .from(uploadIntents)
      .where(and(...conditions))
      .orderBy(asc(uploadIntents.id))
      .limit(limit);
  } catch (error) {
    console.error('Database error in findStalePendingUploadIntentsBatch:', error);
    throw new Error('Unable to query stale upload intents.', { cause: error });
  }
}

export async function clearAssetStorageKeys(assetIds: string[]) {
  if (assetIds.length === 0) return;
  try {
    await db
      .update(imageAssets)
      .set({ storageKey: null, storageProvider: 'client_only', expiresAt: null })
      .where(inArray(imageAssets.id, assetIds));
  } catch (error) {
    console.error('Database error in clearAssetStorageKeys:', error);
    throw new Error('Unable to clear expired asset keys.', { cause: error });
  }
}
