import {
  PRICING_CONFIG,
  getEffectivePlanTier,
  isAssetExpired,
} from '../config/plans.ts';
import { checkMonthlyUsageAllowance } from '../lib/billingDomain.ts';
import {
  buildPrivateObjectKey,
  getExpectedMimeForFormat,
  getStorageExtensionForFormat,
  isValidStorageIdentifier,
  normalizeStoredContentType,
  validateAndParseOwnedObjectKey,
  type ConfiguredStorageProvider,
  type DeleteObjectOutcome,
  type HeadStoredObjectResult,
  type SupportedStorageFormat,
} from './storage.ts';

/**
 * Pending upload intents remain protected from scheduled orphan cleanup for 30 minutes
 * (6x the 5-minute presigned PUT URL TTL) so active multi-file batches never race with cleanup.
 */
export const UPLOAD_INTENT_GRACE_PERIOD_MINUTES = 30;
export const UPLOAD_INTENT_GRACE_PERIOD_MS = UPLOAD_INTENT_GRACE_PERIOD_MINUTES * 60 * 1000;
export const DEFAULT_CLEANUP_PAGE_SIZE = 100;

export interface WorkflowUser {
  id: number;
  uid: string;
  planTier: string;
  premiumUntil: Date | string | null;
}

export interface PresignUploadRequest {
  batchId: string;
  assetId: string;
  format: SupportedStorageFormat;
  contentLength: number;
}

export interface PresignUploadDeps {
  getMonthlyUsageCount: (userId: number) => Promise<number>;
  createPresignedUploadUrl: (params: {
    key: string;
    contentType: string;
    contentLength?: number;
  }) => Promise<
    | {
        enabled: true;
        url: string;
        expiresInSeconds: number;
        storageProvider: ConfiguredStorageProvider;
        contentType: string;
      }
    | { enabled: false }
  >;
  recordPendingUploadIntent: (params: {
    userId: number;
    batchId: string;
    assetId: string;
    storageKey: string;
    storageProvider: ConfiguredStorageProvider;
    cleanupEligibleAt: Date;
  }) => Promise<{ conflict: boolean }>;
  now?: () => Date;
}

async function runSafeObjectDelete(
  removeStoredObject: (key: string) => Promise<DeleteObjectOutcome>,
  key: string
): Promise<DeleteObjectOutcome> {
  try {
    return await removeStoredObject(key);
  } catch (error) {
    return {
      ok: false,
      code: 'failed',
      reason: error instanceof Error ? error.message : 'Object deletion failed.',
    };
  }
}

export async function executePresignUpload(
  user: WorkflowUser,
  input: PresignUploadRequest,
  deps: PresignUploadDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isValidStorageIdentifier(input.batchId) || !isValidStorageIdentifier(input.assetId)) {
    return {
      status: 400,
      body: { error: 'Invalid batch or asset identifier format.' },
    };
  }

  const effectiveTier = getEffectivePlanTier(user.planTier, user.premiumUntil);
  const plan = PRICING_CONFIG.plans[effectiveTier];

  if (input.contentLength <= 0 || input.contentLength > plan.maxFileSizeBytes) {
    return {
      status: 400,
      body: { error: 'Output exceeds plan file size limit.' },
    };
  }

  const usedThisMonth = await deps.getMonthlyUsageCount(user.id);
  const allowance = checkMonthlyUsageAllowance({
    planTier: effectiveTier,
    usedThisMonth,
    requestedCount: 1,
  });
  if (!allowance.allowed) {
    return {
      status: 403,
      body: { error: allowance.reason ?? 'Monthly usage allowance exceeded.' },
    };
  }

  const ext = getStorageExtensionForFormat(input.format);
  const contentType = getExpectedMimeForFormat(input.format);
  const key = buildPrivateObjectKey({
    userUid: user.uid,
    batchId: input.batchId,
    assetId: input.assetId,
    extension: ext,
  });

  const presigned = await deps.createPresignedUploadUrl({
    key,
    contentType,
    contentLength: input.contentLength,
  });

  if (!presigned.enabled) {
    return {
      status: 200,
      body: {
        enabled: false,
        storageKey: null,
        storageProvider: 'client_only',
      },
    };
  }

  const now = deps.now ? deps.now() : new Date();
  const cleanupEligibleAt = new Date(now.getTime() + UPLOAD_INTENT_GRACE_PERIOD_MS);
  const intentResult = await deps.recordPendingUploadIntent({
    userId: user.id,
    batchId: input.batchId,
    assetId: input.assetId,
    storageKey: key,
    storageProvider: presigned.storageProvider,
    cleanupEligibleAt,
  });

  if (intentResult.conflict) {
    return {
      status: 409,
      body: { error: 'This upload identifier has already been committed and cannot be overwritten.' },
    };
  }

  return {
    status: 200,
    body: {
      enabled: true,
      storageKey: key,
      storageProvider: presigned.storageProvider,
      contentType: presigned.contentType,
      uploadUrl: presigned.url,
      expiresInSeconds: presigned.expiresInSeconds,
    },
  };
}

export interface BatchAssetSubmission {
  id: string;
  outputFilename: string;
  outputFormat: SupportedStorageFormat;
  outputBytes: number;
  storageKey: string | null;
  storageProvider: 'r2' | 's3' | 'client_only';
  status: 'completed' | 'failed';
}

export interface VerifyBatchStorageDeps {
  storageEnabled: boolean;
  expectedStorageProvider: ConfiguredStorageProvider;
  headStoredObject: (key: string) => Promise<HeadStoredObjectResult>;
}

export async function verifyBatchAssetsBeforePersist(
  user: WorkflowUser,
  input: {
    batchId?: string | null;
    assets: BatchAssetSubmission[];
  },
  deps: VerifyBatchStorageDeps
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const effectiveTier = getEffectivePlanTier(user.planTier, user.premiumUntil);
  const plan = PRICING_CONFIG.plans[effectiveTier];

  if (input.assets.length > plan.maxBatchSize) {
    return {
      ok: false,
      status: 403,
      error: `Batch exceeds maximum size of ${plan.maxBatchSize} files on the ${plan.name} plan.`,
    };
  }

  if (input.batchId && !isValidStorageIdentifier(input.batchId)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid batch identifier format.',
    };
  }

  let expectedBatchId: string | null = input.batchId ?? null;

  for (const asset of input.assets) {
    if (!isValidStorageIdentifier(asset.id)) {
      return {
        ok: false,
        status: 400,
        error: 'Invalid asset identifier format.',
      };
    }

    if (!deps.storageEnabled) {
      if (asset.storageKey !== null || asset.storageProvider !== 'client_only') {
        return {
          ok: false,
          status: 400,
          error: 'Cloud object storage is not enabled on this server.',
        };
      }
      continue;
    }

    if (asset.storageKey === null) {
      if (asset.storageProvider !== 'client_only') {
        return {
          ok: false,
          status: 400,
          error: 'Missing storage key for cloud storage provider.',
        };
      }
      continue;
    }

    if (asset.status !== 'completed') {
      return {
        ok: false,
        status: 400,
        error: 'Failed assets cannot reference stored cloud objects.',
      };
    }

    if (asset.storageProvider !== deps.expectedStorageProvider) {
      return {
        ok: false,
        status: 400,
        error: 'Storage provider does not match active server configuration.',
      };
    }

    const keyCheck = validateAndParseOwnedObjectKey({
      storageKey: asset.storageKey,
      userUid: user.uid,
      assetId: asset.id,
      expectedFormat: asset.outputFormat,
      expectedBatchId,
    });
    if (keyCheck.ok === false) {
      return {
        ok: false,
        status: keyCheck.status,
        error: keyCheck.reason,
      };
    }

    if (!expectedBatchId) {
      expectedBatchId = keyCheck.batchId;
    }

    const head = await deps.headStoredObject(asset.storageKey);
    if (!head.enabled) {
      return {
        ok: false,
        status: 503,
        error: 'Object storage is not currently configured.',
      };
    }

    if (!head.exists) {
      return {
        ok: false,
        status: 400,
        error: `Uploaded object was not found in storage for ${asset.outputFilename}.`,
      };
    }

    if (
      typeof head.contentLength !== 'number' ||
      head.contentLength <= 0 ||
      head.contentLength > plan.maxFileSizeBytes
    ) {
      return {
        ok: false,
        status: 400,
        error: `Stored object size is missing or exceeds plan limits for ${asset.outputFilename}.`,
      };
    }

    if (head.contentLength !== asset.outputBytes) {
      return {
        ok: false,
        status: 400,
        error: `Stored object size mismatch for ${asset.outputFilename}.`,
      };
    }

    const actualMime = normalizeStoredContentType(head.contentType);
    const expectedMime = getExpectedMimeForFormat(asset.outputFormat);
    if (!actualMime || actualMime !== expectedMime) {
      return {
        ok: false,
        status: 400,
        error: `Stored object Content-Type mismatch for ${asset.outputFilename}.`,
      };
    }
  }

  return { ok: true };
}

export interface AssetDownloadRecord {
  id: string;
  storageKey: string | null;
  outputFilename: string;
  expiresAt: Date | string | null;
}

export interface AssetDownloadDeps {
  getOwnedAsset: (userId: number, assetId: string) => Promise<AssetDownloadRecord | null>;
  createPresignedDownloadUrl: (params: {
    key: string;
    downloadFilename: string;
  }) => Promise<{ enabled: true; url: string; expiresInSeconds: number } | { enabled: false }>;
  now?: () => Date;
}

export async function executeAssetDownload(
  userId: number,
  assetId: string,
  deps: AssetDownloadDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  const asset = await deps.getOwnedAsset(userId, assetId);
  if (!asset) {
    return { status: 404, body: { error: 'Export asset not found.' } };
  }

  if (!asset.storageKey) {
    return {
      status: 404,
      body: {
        error:
          'Cloud object storage was not enabled for this export. Re-process in the workspace to download.',
      },
    };
  }

  const now = deps.now ? deps.now() : new Date();
  if (isAssetExpired(asset.expiresAt, now)) {
    return {
      status: 410,
      body: {
        error: 'This cloud export has expired and is no longer available for download.',
      },
    };
  }

  const presigned = await deps.createPresignedDownloadUrl({
    key: asset.storageKey,
    downloadFilename: asset.outputFilename,
  });
  if (!presigned.enabled) {
    return { status: 503, body: { error: 'Object storage is not currently configured.' } };
  }

  return {
    status: 200,
    body: {
      url: presigned.url,
      expiresInSeconds: presigned.expiresInSeconds,
    },
  };
}

export interface DeleteAssetDeps {
  getOwnedAsset: (
    userId: number,
    assetId: string
  ) => Promise<{ id: string; storageKey: string | null } | null>;
  removeStoredObject: (key: string) => Promise<DeleteObjectOutcome>;
  deleteOwnedAsset: (userId: number, assetId: string) => Promise<unknown>;
  deleteUploadIntentsByStorageKeys?: (userId: number, storageKeys: string[]) => Promise<void>;
  recordAuditLog?: (
    userId: number,
    action: string,
    metadata?: Record<string, unknown>
  ) => Promise<void>;
}

export async function executeDeleteAsset(
  userId: number,
  assetId: string,
  deps: DeleteAssetDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  const asset = await deps.getOwnedAsset(userId, assetId);
  if (!asset) {
    return { status: 404, body: { error: 'Image asset not found.' } };
  }

  if (asset.storageKey) {
    const outcome = await runSafeObjectDelete(deps.removeStoredObject, asset.storageKey);
    if (outcome.ok === false) {
      return {
        status: outcome.code === 'disabled' ? 503 : 502,
        body: {
          error:
            'Unable to delete the cloud file from storage right now. The database record was preserved so you can retry.',
          retryable: true,
        },
      };
    }
  }

  await deps.deleteOwnedAsset(userId, assetId);
  if (asset.storageKey && deps.deleteUploadIntentsByStorageKeys) {
    await deps.deleteUploadIntentsByStorageKeys(userId, [asset.storageKey]).catch(() => undefined);
  }
  if (deps.recordAuditLog) {
    await deps.recordAuditLog(userId, 'asset.deleted', { assetId }).catch(() => undefined);
  }
  return { status: 200, body: { ok: true } };
}

export interface DeleteBatchDeps {
  getOwnedBatchWithAssets: (
    userId: number,
    batchId: string
  ) => Promise<{
    batch: { id: string };
    assets: Array<{ id: string; storageKey: string | null }>;
  } | null>;
  removeStoredObject: (key: string) => Promise<DeleteObjectOutcome>;
  clearAssetStorageKeys?: (assetIds: string[]) => Promise<void>;
  deleteOwnedBatch: (userId: number, batchId: string) => Promise<unknown>;
  deleteUploadIntentsByStorageKeys?: (userId: number, storageKeys: string[]) => Promise<void>;
  recordAuditLog?: (
    userId: number,
    action: string,
    metadata?: Record<string, unknown>
  ) => Promise<void>;
}

export async function executeDeleteBatch(
  userId: number,
  batchId: string,
  deps: DeleteBatchDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  const owned = await deps.getOwnedBatchWithAssets(userId, batchId);
  if (!owned) {
    return { status: 404, body: { error: 'Batch not found.' } };
  }

  const deletedAssetIds: string[] = [];
  const deletedKeys: string[] = [];
  const failures: Array<{ assetId: string; code: 'disabled' | 'failed' }> = [];

  for (const asset of owned.assets) {
    if (!asset.storageKey) continue;
    const outcome = await runSafeObjectDelete(deps.removeStoredObject, asset.storageKey);
    if (outcome.ok) {
      deletedAssetIds.push(asset.id);
      deletedKeys.push(asset.storageKey);
    } else {
      failures.push({ assetId: asset.id, code: outcome.code });
    }
  }

  if (failures.length > 0) {
    if (deletedAssetIds.length > 0 && deps.clearAssetStorageKeys) {
      await deps.clearAssetStorageKeys(deletedAssetIds).catch(() => undefined);
    }
    if (deletedKeys.length > 0 && deps.deleteUploadIntentsByStorageKeys) {
      await deps.deleteUploadIntentsByStorageKeys(userId, deletedKeys).catch(() => undefined);
    }
    const allDisabled = failures.every((f) => f.code === 'disabled');
    return {
      status: allDisabled ? 503 : 502,
      body: {
        error: `Unable to delete ${failures.length} cloud file(s) for this batch. The batch record was preserved so you can retry.`,
        retryable: true,
        failedCount: failures.length,
      },
    };
  }

  await deps.deleteOwnedBatch(userId, batchId);
  if (deletedKeys.length > 0 && deps.deleteUploadIntentsByStorageKeys) {
    await deps.deleteUploadIntentsByStorageKeys(userId, deletedKeys).catch(() => undefined);
  }
  if (deps.recordAuditLog) {
    await deps.recordAuditLog(userId, 'batch.deleted', { batchId }).catch(() => undefined);
  }
  return { status: 200, body: { ok: true } };
}

export interface DeleteAccountDeps {
  listUserStoredAssetKeysBatch: (
    userId: number,
    afterId: string | null,
    limit: number
  ) => Promise<Array<{ id: string; storageKey: string | null }>>;
  listUserPendingUploadIntentsBatch: (
    userId: number,
    afterId: string | null,
    limit: number
  ) => Promise<Array<{ id: string; storageKey: string }>>;
  removeStoredObject: (key: string) => Promise<DeleteObjectOutcome>;
  clearAssetStorageKeys: (assetIds: string[]) => Promise<void>;
  deleteUploadIntentsByIds: (intentIds: string[]) => Promise<void>;
  recordAuditLog: (
    userId: number,
    action: string,
    metadata?: Record<string, unknown>
  ) => Promise<void>;
  deleteUserAccountRecord: (userId: number) => Promise<void>;
  pageSize?: number;
}

export async function executeDeleteAccount(
  user: { id: number; uid: string },
  deps: DeleteAccountDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  const pageSize = deps.pageSize ?? DEFAULT_CLEANUP_PAGE_SIZE;
  let failedCount = 0;
  let hasRemoteFailure = false;

  let assetCursor: string | null = null;
  while (true) {
    const page = await deps.listUserStoredAssetKeysBatch(user.id, assetCursor, pageSize);
    if (page.length === 0) break;
    assetCursor = page[page.length - 1].id;

    const clearedIds: string[] = [];
    for (const row of page) {
      if (!row.storageKey) continue;
      const outcome = await runSafeObjectDelete(deps.removeStoredObject, row.storageKey);
      if (outcome.ok) {
        clearedIds.push(row.id);
      } else {
        failedCount += 1;
        if (outcome.code === 'failed') hasRemoteFailure = true;
      }
    }

    if (clearedIds.length > 0) {
      await deps.clearAssetStorageKeys(clearedIds);
    }
    if (page.length < pageSize) break;
  }

  let intentCursor: string | null = null;
  while (true) {
    const page = await deps.listUserPendingUploadIntentsBatch(user.id, intentCursor, pageSize);
    if (page.length === 0) break;
    intentCursor = page[page.length - 1].id;

    const clearedIntentIds: string[] = [];
    for (const intent of page) {
      const outcome = await runSafeObjectDelete(deps.removeStoredObject, intent.storageKey);
      if (outcome.ok) {
        clearedIntentIds.push(intent.id);
      } else {
        failedCount += 1;
        if (outcome.code === 'failed') hasRemoteFailure = true;
      }
    }

    if (clearedIntentIds.length > 0) {
      await deps.deleteUploadIntentsByIds(clearedIntentIds);
    }
    if (page.length < pageSize) break;
  }

  if (failedCount > 0) {
    return {
      status: hasRemoteFailure ? 502 : 503,
      body: {
        error: `Unable to delete ${failedCount} cloud storage file(s) for your account right now. Your account was preserved so you can retry deletion safely.`,
        retryable: true,
        failedCount,
      },
    };
  }

  await deps.recordAuditLog(user.id, 'account.deleted', { uid: user.uid });
  await deps.deleteUserAccountRecord(user.id);
  return { status: 200, body: { ok: true } };
}

export interface AbandonUploadIntentsDeps {
  listOwnedPendingUploadIntentsForBatch: (
    userId: number,
    batchId: string,
    assetIds?: string[]
  ) => Promise<Array<{ id: string; batchId: string; assetId: string; storageKey: string }>>;
  removeStoredObject: (key: string) => Promise<DeleteObjectOutcome>;
  deleteUploadIntentsByIds: (intentIds: string[]) => Promise<void>;
}

export async function executeAbandonUploadIntents(
  userId: number,
  input: { batchId: string; assetIds?: string[] },
  deps: AbandonUploadIntentsDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isValidStorageIdentifier(input.batchId)) {
    return { status: 400, body: { error: 'Invalid batch identifier format.' } };
  }
  if (input.assetIds && input.assetIds.some((id) => !isValidStorageIdentifier(id))) {
    return { status: 400, body: { error: 'Invalid asset identifier format.' } };
  }

  const pendingIntents = await deps.listOwnedPendingUploadIntentsForBatch(
    userId,
    input.batchId,
    input.assetIds
  );

  const succeededIds: string[] = [];
  let failedCount = 0;

  for (const intent of pendingIntents) {
    const outcome = await runSafeObjectDelete(deps.removeStoredObject, intent.storageKey);
    if (outcome.ok) {
      succeededIds.push(intent.id);
    } else {
      failedCount += 1;
    }
  }

  if (succeededIds.length > 0) {
    await deps.deleteUploadIntentsByIds(succeededIds);
  }

  return {
    status: 200,
    body: {
      ok: failedCount === 0,
      cleanedCount: succeededIds.length,
      failedCount,
    },
  };
}

export interface CronCleanupDeps {
  findExpiredStoredAssetsBatch: (
    now: Date,
    afterId: string | null,
    limit: number
  ) => Promise<Array<{ id: string; storageKey: string | null }>>;
  findStalePendingUploadIntentsBatch: (
    now: Date,
    afterId: string | null,
    limit: number
  ) => Promise<Array<{ id: string; storageKey: string }>>;
  removeStoredObject: (key: string) => Promise<DeleteObjectOutcome>;
  clearAssetStorageKeys: (assetIds: string[]) => Promise<void>;
  deleteUploadIntentsByIds: (intentIds: string[]) => Promise<void>;
  now?: () => Date;
  pageSize?: number;
}

export async function executeCronCleanup(
  deps: CronCleanupDeps
): Promise<{ status: number; body: Record<string, unknown> }> {
  const now = deps.now ? deps.now() : new Date();
  const pageSize = deps.pageSize ?? DEFAULT_CLEANUP_PAGE_SIZE;

  let assetsScanned = 0;
  let assetsCleaned = 0;
  let assetsFailed = 0;
  let assetCursor: string | null = null;

  while (true) {
    const page = await deps.findExpiredStoredAssetsBatch(now, assetCursor, pageSize);
    if (page.length === 0) break;
    assetCursor = page[page.length - 1].id;

    const pageSucceededIds: string[] = [];
    for (const asset of page) {
      if (!asset.storageKey) continue;
      assetsScanned += 1;
      const outcome = await runSafeObjectDelete(deps.removeStoredObject, asset.storageKey);
      if (outcome.ok) {
        pageSucceededIds.push(asset.id);
      } else {
        assetsFailed += 1;
      }
    }

    if (pageSucceededIds.length > 0) {
      try {
        await deps.clearAssetStorageKeys(pageSucceededIds);
        assetsCleaned += pageSucceededIds.length;
      } catch (dbErr) {
        console.error('Cron cleanup failed to clear asset storage keys:', dbErr);
        assetsFailed += pageSucceededIds.length;
      }
    }

    if (page.length < pageSize) break;
  }

  let intentsScanned = 0;
  let intentsCleaned = 0;
  let intentsFailed = 0;
  let intentCursor: string | null = null;

  while (true) {
    const page = await deps.findStalePendingUploadIntentsBatch(now, intentCursor, pageSize);
    if (page.length === 0) break;
    intentCursor = page[page.length - 1].id;

    const pageSucceededIds: string[] = [];
    for (const intent of page) {
      intentsScanned += 1;
      const outcome = await runSafeObjectDelete(deps.removeStoredObject, intent.storageKey);
      if (outcome.ok) {
        pageSucceededIds.push(intent.id);
      } else {
        intentsFailed += 1;
      }
    }

    if (pageSucceededIds.length > 0) {
      try {
        await deps.deleteUploadIntentsByIds(pageSucceededIds);
        intentsCleaned += pageSucceededIds.length;
      } catch (dbErr) {
        console.error('Cron cleanup failed to delete stale upload intents:', dbErr);
        intentsFailed += pageSucceededIds.length;
      }
    }

    if (page.length < pageSize) break;
  }

  const totalCleaned = assetsCleaned + intentsCleaned;
  const totalFailed = assetsFailed + intentsFailed;

  return {
    status: 200,
    body: {
      ok: totalFailed === 0,
      cleanedCount: totalCleaned,
      failedCount: totalFailed,
      expiredAssets: {
        scannedCount: assetsScanned,
        cleanedCount: assetsCleaned,
        failedCount: assetsFailed,
      },
      staleUploadIntents: {
        scannedCount: intentsScanned,
        cleanedCount: intentsCleaned,
        failedCount: intentsFailed,
      },
    },
  };
}
