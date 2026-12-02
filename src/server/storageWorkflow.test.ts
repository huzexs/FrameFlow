import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAssetExpiresAt,
  isAssetExpired,
  resolveRetentionDays,
} from '../config/plans';
import {
  getCapabilityFlags,
  getServerEnv,
  resetServerEnvForTests,
} from '../lib/env';
import {
  isValidStorageIdentifier,
  validateAndParseOwnedObjectKey,
} from './storage';
import {
  UPLOAD_INTENT_GRACE_PERIOD_MS,
  executeAbandonUploadIntents,
  executeAssetDownload,
  executeCronCleanup,
  executeDeleteAccount,
  executeDeleteAsset,
  executeDeleteBatch,
  executePresignUpload,
  verifyBatchAssetsBeforePersist,
  type WorkflowUser,
} from './storageWorkflow';
import type { DeleteObjectOutcome } from './storage';

const FREE_USER: WorkflowUser = {
  id: 1,
  uid: 'user_free_123',
  planTier: 'free',
  premiumUntil: null,
};

const PRO_USER: WorkflowUser = {
  id: 2,
  uid: 'user_pro_456',
  planTier: 'pro',
  premiumUntil: '2099-01-01T00:00:00.000Z',
};

function withRetentionEnv(
  value: string | undefined,
  fn: () => void | Promise<void>
): Promise<void> {
  const prev = process.env.STORAGE_RETENTION_DAYS;
  if (value === undefined) {
    delete process.env.STORAGE_RETENTION_DAYS;
  } else {
    process.env.STORAGE_RETENTION_DAYS = value;
  }
  resetServerEnvForTests();

  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prev === undefined) {
        delete process.env.STORAGE_RETENTION_DAYS;
      } else {
        process.env.STORAGE_RETENTION_DAYS = prev;
      }
      resetServerEnvForTests();
    });
}

test('executePresignUpload enforces monthly quota, plan size limits, identifier allowlists, and durable intent persistence', async () => {
  const fixedNow = new Date('2026-12-01T12:00:00.000Z');
  const recordedIntents: Array<{
    userId: number;
    batchId: string;
    assetId: string;
    storageKey: string;
    storageProvider: string;
    cleanupEligibleAt: Date;
  }> = [];

  // Permits within Free monthly quota (49/50 used) and persists pending intent before returning URL
  const permitted = await executePresignUpload(
    FREE_USER,
    {
      batchId: 'batch-1234-abcd',
      assetId: 'asset-5678-efgh',
      format: 'webp',
      contentLength: 1024 * 1024,
    },
    {
      now: () => fixedNow,
      getMonthlyUsageCount: async () => 49,
      createPresignedUploadUrl: async ({ key, contentType }) => ({
        enabled: true,
        url: `https://acct.r2.cloudflarestorage.com/bucket/${key}`,
        expiresInSeconds: 300,
        storageProvider: 'r2',
        contentType,
      }),
      recordPendingUploadIntent: async (intent) => {
        recordedIntents.push(intent);
        return { conflict: false };
      },
    }
  );
  assert.equal(permitted.status, 200);
  assert.equal(permitted.body.enabled, true);
  assert.equal(
    permitted.body.storageKey,
    'users/user_free_123/batches/batch-1234-abcd/asset-5678-efgh.webp'
  );
  assert.equal(permitted.body.storageProvider, 'r2');
  assert.equal(recordedIntents.length, 1);
  assert.equal(
    recordedIntents[0].cleanupEligibleAt.getTime(),
    fixedNow.getTime() + UPLOAD_INTENT_GRACE_PERIOD_MS
  );

  // Rejects at monthly quota limit (50/50 used) without issuing URL or intent
  let signCalled = false;
  let intentCalled = false;
  const quotaBlocked = await executePresignUpload(
    FREE_USER,
    {
      batchId: 'batch-1234-abcd',
      assetId: 'asset-5678-efgh',
      format: 'webp',
      contentLength: 1024,
    },
    {
      getMonthlyUsageCount: async () => 50,
      createPresignedUploadUrl: async () => {
        signCalled = true;
        return { enabled: false };
      },
      recordPendingUploadIntent: async () => {
        intentCalled = true;
        return { conflict: false };
      },
    }
  );
  assert.equal(quotaBlocked.status, 403);
  assert.match(String(quotaBlocked.body.error), /allowance exceeded/i);
  assert.equal(signCalled, false);
  assert.equal(intentCalled, false);

  // Fails cleanly without returning URL when intent persistence throws
  await assert.rejects(
    () =>
      executePresignUpload(
        FREE_USER,
        {
          batchId: 'batch-1234-abcd',
          assetId: 'asset-5678-efgh',
          format: 'webp',
          contentLength: 1024,
        },
        {
          getMonthlyUsageCount: async () => 0,
          createPresignedUploadUrl: async ({ key, contentType }) => ({
            enabled: true,
            url: `https://acct.r2.cloudflarestorage.com/bucket/${key}`,
            expiresInSeconds: 300,
            storageProvider: 'r2',
            contentType,
          }),
          recordPendingUploadIntent: async () => {
            throw new Error('DB unavailable');
          },
        }
      ),
    /DB unavailable/
  );

  // Rejects oversized file on Free (> 15 MB) while permitting up to 50 MB on Pro
  const freeOversized = await executePresignUpload(
    FREE_USER,
    {
      batchId: 'batch-1234-abcd',
      assetId: 'asset-5678-efgh',
      format: 'jpeg',
      contentLength: 20 * 1024 * 1024,
    },
    {
      getMonthlyUsageCount: async () => 0,
      createPresignedUploadUrl: async () => ({ enabled: false }),
      recordPendingUploadIntent: async () => ({ conflict: false }),
    }
  );
  assert.equal(freeOversized.status, 400);

  const proAllowed = await executePresignUpload(
    PRO_USER,
    {
      batchId: 'batch-1234-abcd',
      assetId: 'asset-5678-efgh',
      format: 'jpeg',
      contentLength: 20 * 1024 * 1024,
    },
    {
      getMonthlyUsageCount: async () => 100,
      createPresignedUploadUrl: async ({ key, contentType }) => ({
        enabled: true,
        url: `https://s3.amazonaws.com/${key}`,
        expiresInSeconds: 300,
        storageProvider: 's3',
        contentType,
      }),
      recordPendingUploadIntent: async () => ({ conflict: false }),
    }
  );
  assert.equal(proAllowed.status, 200);
  assert.equal(proAllowed.body.storageProvider, 's3');

  // Rejects invalid identifiers
  const badId = await executePresignUpload(
    FREE_USER,
    {
      batchId: '../evil',
      assetId: 'asset-5678',
      format: 'png',
      contentLength: 500,
    },
    {
      getMonthlyUsageCount: async () => 0,
      createPresignedUploadUrl: async () => ({ enabled: false }),
      recordPendingUploadIntent: async () => ({ conflict: false }),
    }
  );
  assert.equal(badId.status, 400);
});

test('identifier allowlist and validateAndParseOwnedObjectKey reject traversal, wrong owner, and mismatched IDs/formats', () => {
  assert.equal(isValidStorageIdentifier('batch_01-ABCD'), true);
  assert.equal(isValidStorageIdentifier('abc'), false);
  assert.equal(isValidStorageIdentifier('bad/id'), false);
  assert.equal(isValidStorageIdentifier('bad..id'), false);

  const valid = validateAndParseOwnedObjectKey({
    storageKey: 'users/user_free_123/batches/batch-1001/asset-2002.jpg',
    userUid: 'user_free_123',
    assetId: 'asset-2002',
    expectedFormat: 'jpeg',
    expectedBatchId: 'batch-1001',
  });
  assert.deepEqual(valid, { ok: true, batchId: 'batch-1001', extension: 'jpg' });

  const wrongOwner = validateAndParseOwnedObjectKey({
    storageKey: 'users/other_user/batches/batch-1001/asset-2002.webp',
    userUid: 'user_free_123',
    assetId: 'asset-2002',
    expectedFormat: 'webp',
  });
  assert.equal(wrongOwner.ok, false);
  if (!wrongOwner.ok) assert.equal(wrongOwner.status, 403);

  const traversal = validateAndParseOwnedObjectKey({
    storageKey: 'users/user_free_123/batches/batch-1001/../secret/asset-2002.webp',
    userUid: 'user_free_123',
    assetId: 'asset-2002',
    expectedFormat: 'webp',
  });
  assert.equal(traversal.ok, false);
  if (!traversal.ok) assert.equal(traversal.status, 403);

  const wrongAsset = validateAndParseOwnedObjectKey({
    storageKey: 'users/user_free_123/batches/batch-1001/asset-other.webp',
    userUid: 'user_free_123',
    assetId: 'asset-2002',
    expectedFormat: 'webp',
  });
  assert.equal(wrongAsset.ok, false);
  if (!wrongAsset.ok) assert.equal(wrongAsset.status, 400);

  const wrongBatch = validateAndParseOwnedObjectKey({
    storageKey: 'users/user_free_123/batches/batch-other/asset-2002.webp',
    userUid: 'user_free_123',
    assetId: 'asset-2002',
    expectedFormat: 'webp',
    expectedBatchId: 'batch-1001',
  });
  assert.equal(wrongBatch.ok, false);
  if (!wrongBatch.ok) assert.equal(wrongBatch.status, 400);

  const wrongExt = validateAndParseOwnedObjectKey({
    storageKey: 'users/user_free_123/batches/batch-1001/asset-2002.png',
    userUid: 'user_free_123',
    assetId: 'asset-2002',
    expectedFormat: 'webp',
  });
  assert.equal(wrongExt.ok, false);
  if (!wrongExt.ok) assert.equal(wrongExt.status, 400);
});

test('verifyBatchAssetsBeforePersist verifies existence, byte size, and Content-Type via HeadObject', async () => {
  const baseAsset = {
    id: 'asset-1111',
    outputFilename: 'photo-1080x1080.webp',
    outputFormat: 'webp' as const,
    outputBytes: 12345,
    storageKey: 'users/user_free_123/batches/batch-1111/asset-1111.webp',
    storageProvider: 'r2' as const,
    status: 'completed' as const,
  };

  // Valid uploaded object passes (with charset parameter normalized)
  const okResult = await verifyBatchAssetsBeforePersist(
    FREE_USER,
    { batchId: 'batch-1111', assets: [baseAsset] },
    {
      storageEnabled: true,
      expectedStorageProvider: 'r2',
      headStoredObject: async () => ({
        enabled: true,
        exists: true,
        contentLength: 12345,
        contentType: 'image/webp; charset=binary',
      }),
    }
  );
  assert.deepEqual(okResult, { ok: true });

  // Missing object in R2/S3 is rejected before persistence
  const missingResult = await verifyBatchAssetsBeforePersist(
    FREE_USER,
    { batchId: 'batch-1111', assets: [baseAsset] },
    {
      storageEnabled: true,
      expectedStorageProvider: 'r2',
      headStoredObject: async () => ({ enabled: true, exists: false }),
    }
  );
  assert.equal(missingResult.ok, false);
  if (!missingResult.ok) {
    assert.equal(missingResult.status, 400);
    assert.match(missingResult.error, /not found in storage/i);
  }

  // Size mismatch is rejected
  const sizeMismatch = await verifyBatchAssetsBeforePersist(
    FREE_USER,
    { batchId: 'batch-1111', assets: [baseAsset] },
    {
      storageEnabled: true,
      expectedStorageProvider: 'r2',
      headStoredObject: async () => ({
        enabled: true,
        exists: true,
        contentLength: 99999,
        contentType: 'image/webp',
      }),
    }
  );
  assert.equal(sizeMismatch.ok, false);
  if (!sizeMismatch.ok) assert.match(sizeMismatch.error, /size mismatch/i);

  // Content-Type mismatch (e.g. text/html) is rejected
  const mimeMismatch = await verifyBatchAssetsBeforePersist(
    FREE_USER,
    { batchId: 'batch-1111', assets: [baseAsset] },
    {
      storageEnabled: true,
      expectedStorageProvider: 'r2',
      headStoredObject: async () => ({
        enabled: true,
        exists: true,
        contentLength: 12345,
        contentType: 'text/html',
      }),
    }
  );
  assert.equal(mimeMismatch.ok, false);
  if (!mimeMismatch.ok) assert.match(mimeMismatch.error, /Content-Type mismatch/i);

  // Client-only assets still succeed when storage is disabled
  const clientOnlyOk = await verifyBatchAssetsBeforePersist(
    FREE_USER,
    {
      batchId: 'batch-1111',
      assets: [
        {
          ...baseAsset,
          storageKey: null,
          storageProvider: 'client_only',
        },
      ],
    },
    {
      storageEnabled: false,
      expectedStorageProvider: 's3',
      headStoredObject: async () => ({ enabled: false }),
    }
  );
  assert.deepEqual(clientOnlyOk, { ok: true });

  // Submitting a cloud storageKey when storage is disabled is rejected
  const spoofedKeyWhenDisabled = await verifyBatchAssetsBeforePersist(
    FREE_USER,
    { batchId: 'batch-1111', assets: [baseAsset] },
    {
      storageEnabled: false,
      expectedStorageProvider: 's3',
      headStoredObject: async () => ({ enabled: false }),
    }
  );
  assert.equal(spoofedKeyWhenDisabled.ok, false);
  if (!spoofedKeyWhenDisabled.ok) assert.equal(spoofedKeyWhenDisabled.status, 400);
});

test('executeAssetDownload rejects expired assets with 410 and signs non-expired owned assets', async () => {
  const now = new Date('2026-12-15T00:00:00.000Z');
  let signCalled = false;

  const expired = await executeAssetDownload(1, 'asset-expired', {
    now: () => now,
    getOwnedAsset: async () => ({
      id: 'asset-expired',
      storageKey: 'users/u1/batches/b1/asset-expired.webp',
      outputFilename: 'expired.webp',
      expiresAt: new Date('2026-12-14T23:59:59.000Z'),
    }),
    createPresignedDownloadUrl: async () => {
      signCalled = true;
      return { enabled: true, url: 'https://example.com/get', expiresInSeconds: 180 };
    },
  });
  assert.equal(expired.status, 410);
  assert.match(String(expired.body.error), /expired/i);
  assert.equal(signCalled, false);

  const active = await executeAssetDownload(1, 'asset-active', {
    now: () => now,
    getOwnedAsset: async () => ({
      id: 'asset-active',
      storageKey: 'users/u1/batches/b1/asset-active.webp',
      outputFilename: 'active.webp',
      expiresAt: new Date('2026-12-20T00:00:00.000Z'),
    }),
    createPresignedDownloadUrl: async () => ({
      enabled: true,
      url: 'https://acct.r2.cloudflarestorage.com/b/key?sig=1',
      expiresInSeconds: 180,
    }),
  });
  assert.equal(active.status, 200);
  assert.equal(active.body.expiresInSeconds, 180);

  const missingOwner = await executeAssetDownload(999, 'asset-active', {
    now: () => now,
    getOwnedAsset: async () => null,
    createPresignedDownloadUrl: async () => ({ enabled: false }),
  });
  assert.equal(missingOwner.status, 404);
});

test('retention policy preserves Free 7d / Pro 90d entitlements and treats STORAGE_RETENTION_DAYS as a non-shortening floor', async () => {
  const baseDate = new Date('2026-12-01T00:00:00.000Z');

  // Default (unset): Free = 7 days, Pro = 90 days
  assert.equal(resolveRetentionDays('free', undefined), 7);
  assert.equal(resolveRetentionDays('pro', undefined), 90);
  assert.equal(
    computeAssetExpiresAt({ planTier: 'free', minimumRetentionDays: undefined, now: baseDate }).toISOString(),
    '2026-12-08T00:00:00.000Z'
  );
  assert.equal(
    computeAssetExpiresAt({ planTier: 'pro', minimumRetentionDays: undefined, now: baseDate }).toISOString(),
    '2027-03-01T00:00:00.000Z'
  );

  // Small override (e.g. 3) never shortens Free (7) or Pro (90)
  assert.equal(resolveRetentionDays('free', 3), 7);
  assert.equal(resolveRetentionDays('pro', 3), 90);

  // Environment-based floor behavior aligns with getCapabilityFlags().retentionPolicy
  await withRetentionEnv(undefined, () => {
    const flags = getCapabilityFlags();
    assert.equal(flags.minimumRetentionDays, null);
    assert.deepEqual(flags.retentionPolicy, { freeDays: 7, proDays: 90 });
  });

  await withRetentionEnv('30', () => {
    const flags = getCapabilityFlags();
    assert.equal(flags.minimumRetentionDays, 30);
    assert.deepEqual(flags.retentionPolicy, { freeDays: 30, proDays: 90 });
  });

  await withRetentionEnv('120', () => {
    const flags = getCapabilityFlags();
    assert.equal(flags.minimumRetentionDays, 120);
    assert.deepEqual(flags.retentionPolicy, { freeDays: 120, proDays: 120 });
  });

  await withRetentionEnv('0', () => {
    assert.throws(() => getServerEnv(), /Server environment configuration validation failed/i);
  });

  assert.equal(isAssetExpired(new Date('2026-12-01T00:00:00.000Z'), baseDate), true);
  assert.equal(isAssetExpired(new Date('2026-12-01T00:00:01.000Z'), baseDate), false);
  assert.equal(isAssetExpired(null, baseDate), false);
});

test('executeDeleteAsset deletes remote object first, handles missing objects idempotently, and preserves DB on failure', async () => {
  const events: string[] = [];

  // Remote failure preserves DB record and returns retryable 502
  let dbDeleted = false;
  const failedRemote = await executeDeleteAsset(1, 'asset-1', {
    getOwnedAsset: async () => ({
      id: 'asset-1',
      storageKey: 'users/u1/batches/b1/asset-1.webp',
    }),
    removeStoredObject: async () => ({
      ok: false,
      code: 'failed',
      reason: 'S3 timeout',
    }),
    deleteOwnedAsset: async () => {
      dbDeleted = true;
      return null;
    },
  });
  assert.equal(failedRemote.status, 502);
  assert.equal(failedRemote.body.retryable, true);
  assert.equal(dbDeleted, false);

  // Already-missing remote object is handled idempotently and removes DB record after storage check
  const missingObjectOk = await executeDeleteAsset(1, 'asset-1', {
    getOwnedAsset: async () => ({
      id: 'asset-1',
      storageKey: 'users/u1/batches/b1/asset-1.webp',
    }),
    removeStoredObject: async (key) => {
      events.push(`s3:${key}`);
      return { ok: true, status: 'not_found' };
    },
    deleteOwnedAsset: async (_userId, assetId) => {
      events.push(`db:${assetId}`);
      return { id: assetId };
    },
  });
  assert.equal(missingObjectOk.status, 200);
  assert.deepEqual(events, [
    's3:users/u1/batches/b1/asset-1.webp',
    'db:asset-1',
  ]);
});

test('executeDeleteBatch processes all stored assets and preserves batch record when any remote deletion fails', async () => {
  const deletedBatchIds: string[] = [];
  const clearedIds: string[] = [];
  const remoteDeletes: string[] = [];

  // Partial failure: asset-1 deleted remotely, asset-2 fails -> batch preserved, only asset-1 key cleared
  const partialFail = await executeDeleteBatch(1, 'batch-1', {
    getOwnedBatchWithAssets: async () => ({
      batch: { id: 'batch-1' },
      assets: [
        { id: 'asset-1', storageKey: 'users/u1/batches/batch-1/asset-1.webp' },
        { id: 'asset-2', storageKey: 'users/u1/batches/batch-1/asset-2.webp' },
        { id: 'asset-3', storageKey: null },
      ],
    }),
    removeStoredObject: async (key) => {
      remoteDeletes.push(key);
      if (key.includes('asset-2')) {
        return { ok: false, code: 'failed', reason: '500 Internal Error' };
      }
      return { ok: true, status: 'deleted' };
    },
    clearAssetStorageKeys: async (ids) => {
      clearedIds.push(...ids);
    },
    deleteOwnedBatch: async (_userId, batchId) => {
      deletedBatchIds.push(batchId);
    },
  });

  assert.equal(partialFail.status, 502);
  assert.equal(partialFail.body.retryable, true);
  assert.equal(partialFail.body.failedCount, 1);
  assert.equal(remoteDeletes.length, 2);
  assert.deepEqual(clearedIds, ['asset-1']);
  assert.deepEqual(deletedBatchIds, []);

  // Retry succeeds when remaining asset-2 is deleted (or not_found)
  const retryDeletedBatchIds: string[] = [];
  const retrySuccess = await executeDeleteBatch(1, 'batch-1', {
    getOwnedBatchWithAssets: async () => ({
      batch: { id: 'batch-1' },
      assets: [
        { id: 'asset-1', storageKey: null },
        { id: 'asset-2', storageKey: 'users/u1/batches/batch-1/asset-2.webp' },
      ],
    }),
    removeStoredObject: async () => ({ ok: true, status: 'not_found' }),
    deleteOwnedBatch: async (_userId, batchId) => {
      retryDeletedBatchIds.push(batchId);
    },
  });
  assert.equal(retrySuccess.status, 200);
  assert.deepEqual(retryDeletedBatchIds, ['batch-1']);
});

test('executeDeleteAccount enumerates beyond 200 records via pagination, includes pending intents, and aborts on deletion failure', async () => {
  // Build 250 stored assets (> 200 old limit) + 3 pending upload intents
  const storedAssets = Array.from({ length: 250 }, (_, idx) => ({
    id: `asset-${String(idx).padStart(4, '0')}`,
    storageKey: `users/u1/batches/b1/asset-${String(idx).padStart(4, '0')}.webp` as string | null,
  }));
  const pendingIntents = [
    { id: 'intent-1', storageKey: 'users/u1/batches/b2/orphan-1.webp' },
    { id: 'intent-2', storageKey: 'users/u1/batches/b2/orphan-2.webp' },
    { id: 'intent-3', storageKey: 'users/u1/batches/b2/orphan-3.webp' },
  ];

  const deletedRemoteKeys: string[] = [];
  let accountDeleted = false;
  let failKey: string | null = 'users/u1/batches/b1/asset-0225.webp';

  const makeDeps = () => ({
    pageSize: 100,
    listUserStoredAssetKeysBatch: async (
      _userId: number,
      afterId: string | null,
      limit: number
    ) =>
      storedAssets
        .filter((a) => a.storageKey !== null && (!afterId || a.id > afterId))
        .slice(0, limit),
    listUserPendingUploadIntentsBatch: async (
      _userId: number,
      afterId: string | null,
      limit: number
    ) => pendingIntents.filter((i) => !afterId || i.id > afterId).slice(0, limit),
    removeStoredObject: async (key: string): Promise<DeleteObjectOutcome> => {
      if (key === failKey) {
        return { ok: false, code: 'failed', reason: 'Transient storage failure' };
      }
      deletedRemoteKeys.push(key);
      return { ok: true, status: 'deleted' };
    },
    clearAssetStorageKeys: async (ids: string[]) => {
      for (const id of ids) {
        const match = storedAssets.find((a) => a.id === id);
        if (match) match.storageKey = null;
      }
    },
    deleteUploadIntentsByIds: async (ids: string[]) => {
      for (const id of ids) {
        const idx = pendingIntents.findIndex((i) => i.id === id);
        if (idx >= 0) pendingIntents.splice(idx, 1);
      }
    },
    recordAuditLog: async () => undefined,
    deleteUserAccountRecord: async () => {
      accountDeleted = true;
    },
  });

  // First attempt fails on item #225 (> 200) -> account is NOT deleted
  const firstAttempt = await executeDeleteAccount({ id: 1, uid: 'u1' }, makeDeps());
  assert.equal(firstAttempt.status, 502);
  assert.equal(firstAttempt.body.failedCount, 1);
  assert.equal(accountDeleted, false);
  assert.equal(storedAssets.filter((a) => a.storageKey !== null).length, 1);
  assert.equal(pendingIntents.length, 0);
  assert.equal(deletedRemoteKeys.length, 252);

  // Retry succeeds for remaining #225 and deletes account record
  failKey = null;
  const retryAttempt = await executeDeleteAccount({ id: 1, uid: 'u1' }, makeDeps());
  assert.equal(retryAttempt.status, 200);
  assert.equal(accountDeleted, true);
  assert.equal(storedAssets.filter((a) => a.storageKey !== null).length, 0);
});

test('executeCronCleanup paginates beyond 200 assets, cleans stale intents, preserves failed records, and supports safe retries', async () => {
  const expiredAssets = Array.from({ length: 230 }, (_, idx) => ({
    id: `exp-${String(idx).padStart(4, '0')}`,
    storageKey: `users/u1/batches/old/exp-${String(idx).padStart(4, '0')}.webp` as string | null,
  }));
  const staleIntents = [
    { id: 'stale-1', storageKey: 'users/u1/batches/abandoned/stale-1.webp' },
    { id: 'stale-2', storageKey: 'users/u1/batches/abandoned/stale-2.webp' },
  ];

  let failStorageKey: string | null = 'users/u1/batches/old/exp-0210.webp';
  let throwDbClearOnce = false;
  const alreadyDeletedOnRemote = new Set<string>();

  const deps = {
    pageSize: 100,
    findExpiredStoredAssetsBatch: async (_now: Date, afterId: string | null, limit: number) =>
      expiredAssets
        .filter((a) => a.storageKey !== null && (!afterId || a.id > afterId))
        .slice(0, limit),
    findStalePendingUploadIntentsBatch: async (
      _now: Date,
      afterId: string | null,
      limit: number
    ) => staleIntents.filter((i) => !afterId || i.id > afterId).slice(0, limit),
    removeStoredObject: async (key: string): Promise<DeleteObjectOutcome> => {
      if (key === failStorageKey) {
        return { ok: false, code: 'failed', reason: 'S3 503' };
      }
      if (alreadyDeletedOnRemote.has(key)) {
        return { ok: true, status: 'not_found' };
      }
      alreadyDeletedOnRemote.add(key);
      return { ok: true, status: 'deleted' };
    },
    clearAssetStorageKeys: async (ids: string[]) => {
      if (throwDbClearOnce && ids.includes('exp-0210')) {
        throwDbClearOnce = false;
        throw new Error('DB commit hiccup');
      }
      for (const id of ids) {
        const match = expiredAssets.find((a) => a.id === id);
        if (match) match.storageKey = null;
      }
    },
    deleteUploadIntentsByIds: async (ids: string[]) => {
      for (const id of ids) {
        const idx = staleIntents.findIndex((i) => i.id === id);
        if (idx >= 0) staleIntents.splice(idx, 1);
      }
    },
  };

  // Run 1: exp-0210 fails remote delete, remaining 229 expired assets + 2 stale intents clean up cleanly
  const run1 = await executeCronCleanup(deps);
  assert.equal(run1.status, 200);
  assert.equal(run1.body.ok, false);
  assert.equal(run1.body.cleanedCount, 231);
  assert.equal(run1.body.failedCount, 1);
  assert.equal(expiredAssets.filter((a) => a.storageKey !== null).length, 1);
  assert.equal(staleIntents.length, 0);

  // Run 2: remote delete succeeds for exp-0210, but DB update fails after object deletion
  failStorageKey = null;
  throwDbClearOnce = true;
  const run2 = await executeCronCleanup(deps);
  assert.equal(run2.body.ok, false);
  assert.equal(run2.body.failedCount, 1);
  assert.equal(expiredAssets.filter((a) => a.storageKey !== null).length, 1);

  // Run 3: safe idempotent retry sees not_found on remote and clears final DB storageKey
  const run3 = await executeCronCleanup(deps);
  assert.equal(run3.body.ok, true);
  assert.equal(run3.body.cleanedCount, 1);
  assert.equal(run3.body.failedCount, 0);
  assert.equal(expiredAssets.filter((a) => a.storageKey !== null).length, 0);
});

test('executeAbandonUploadIntents derives targets strictly from owner-scoped pending intents and preserves failed deletes', async () => {
  const pendingRows = [
    {
      id: 'intent-a',
      batchId: 'batch-cancel-1',
      assetId: 'asset-a111',
      storageKey: 'users/u1/batches/batch-cancel-1/asset-a111.webp',
    },
    {
      id: 'intent-b',
      batchId: 'batch-cancel-1',
      assetId: 'asset-b222',
      storageKey: 'users/u1/batches/batch-cancel-1/asset-b222.webp',
    },
  ];
  const deletedFromS3: string[] = [];

  const result = await executeAbandonUploadIntents(
    1,
    { batchId: 'batch-cancel-1' },
    {
      listOwnedPendingUploadIntentsForBatch: async () => pendingRows,
      removeStoredObject: async (key) => {
        deletedFromS3.push(key);
        if (key.includes('asset-b222')) {
          return { ok: false, code: 'failed', reason: 'Network drop' };
        }
        return { ok: true, status: 'deleted' };
      },
      deleteUploadIntentsByIds: async (ids) => {
        for (const id of ids) {
          const idx = pendingRows.findIndex((r) => r.id === id);
          if (idx >= 0) pendingRows.splice(idx, 1);
        }
      },
    }
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, false);
  assert.equal(result.body.cleanedCount, 1);
  assert.equal(result.body.failedCount, 1);
  assert.deepEqual(deletedFromS3, [
    'users/u1/batches/batch-cancel-1/asset-a111.webp',
    'users/u1/batches/batch-cancel-1/asset-b222.webp',
  ]);
  // Failed intent-b remains in DB for scheduled cron recovery
  assert.equal(pendingRows.length, 1);
  assert.equal(pendingRows[0].id, 'intent-b');

  // Rejects unsafe identifiers
  const invalid = await executeAbandonUploadIntents(
    1,
    { batchId: '../bad' },
    {
      listOwnedPendingUploadIntentsForBatch: async () => [],
      removeStoredObject: async () => ({ ok: true, status: 'deleted' }),
      deleteUploadIntentsByIds: async () => undefined,
    }
  );
  assert.equal(invalid.status, 400);
});
