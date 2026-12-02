import test from 'node:test';
import assert from 'node:assert/strict';
import type { AccountSummary, BatchRecord } from '../context/AppContext';
import {
  buildDashboardStats,
  filterHistoryAssets,
  isHistoryAssetExpired,
  markAssetCloudExpiredInBatches,
  mergePaginatedBatches,
  removeAssetFromBatches,
} from './historyState';

function makeBatch(index: number, opts?: { expiresAt?: string | null; format?: string }): BatchRecord {
  const id = `batch_${String(index).padStart(3, '0')}`;
  const format = opts?.format ?? (index % 2 === 0 ? 'webp' : 'jpeg');
  return {
    id,
    title: `Batch ${index}`,
    status: 'completed',
    presetId: 'ig-square',
    settingsJson: {
      presetId: 'ig-square',
      width: 1080,
      height: 1080,
      fitMode: 'cover',
      format: format as 'webp' | 'jpeg' | 'png',
      quality: 85,
      paddingPx: 0,
      backgroundColor: '#ffffff',
      stripMetadata: true,
    },
    totalFiles: 1,
    succeededFiles: 1,
    failedFiles: 0,
    totalInputBytes: 200_000,
    totalOutputBytes: 50_000,
    createdAt: new Date(Date.UTC(2026, 10, 30, 12, 0, 0) - index * 60_000).toISOString(),
    assets: [
      {
        id: `asset_${String(index).padStart(3, '0')}`,
        batchId: id,
        originalFilename: `photo_${index}.jpg`,
        outputFilename: `photo_${index}.${format}`,
        originalMime: 'image/jpeg',
        outputFormat: format,
        originalWidth: 2000,
        originalHeight: 2000,
        outputWidth: 1080,
        outputHeight: 1080,
        originalBytes: 200_000,
        outputBytes: 50_000,
        storageKey: `users/u1/batches/${id}/asset_${index}.${format}`,
        storageProvider: 'r2',
        status: 'completed',
        errorMessage: null,
        expiresAt: opts?.expiresAt ?? null,
        createdAt: new Date(Date.UTC(2026, 10, 30, 12, 0, 0) - index * 60_000).toISOString(),
      },
    ],
  };
}

test('mergePaginatedBatches appends subsequent pages beyond 15 batches without duplicates', () => {
  const page1 = Array.from({ length: 20 }, (_, i) => makeBatch(i));
  // Overlap batch_018 and batch_019 to simulate concurrent insert shifting cursor window
  const page2 = Array.from({ length: 12 }, (_, i) => makeBatch(18 + i));

  const merged = mergePaginatedBatches(page1, page2);
  assert.equal(merged.length, 30);
  const ids = merged.map((b) => b.id);
  assert.equal(new Set(ids).size, 30);
  assert.equal(ids[0], 'batch_000');
  assert.equal(ids[29], 'batch_029');
});

test('filterHistoryAssets filters by format and search query across loaded pages', () => {
  const batches = [makeBatch(1, { format: 'webp' }), makeBatch(2, { format: 'jpeg' })];

  const webpOnly = filterHistoryAssets(batches, { formatFilter: 'webp', query: '' });
  assert.equal(webpOnly.length, 1);
  assert.equal(webpOnly[0].outputFilename, 'photo_1.webp');

  const queryMatch = filterHistoryAssets(batches, { formatFilter: 'all', query: 'Batch 2' });
  assert.equal(queryMatch.length, 1);
  assert.equal(queryMatch[0].id, 'asset_002');
});

test('isHistoryAssetExpired, markAssetCloudExpiredInBatches, and removeAssetFromBatches handle expired and deleted assets cleanly', () => {
  const past = new Date(Date.UTC(2025, 0, 1)).toISOString();
  const future = new Date(Date.UTC(2030, 0, 1)).toISOString();
  const now = new Date(Date.UTC(2026, 10, 1));

  assert.equal(isHistoryAssetExpired({ storageKey: 'k1', expiresAt: past }, now), true);
  assert.equal(isHistoryAssetExpired({ storageKey: 'k2', expiresAt: future }, now), false);
  assert.equal(isHistoryAssetExpired({ storageKey: null, expiresAt: null }, now), false);

  const batches = [makeBatch(1, { expiresAt: future }), makeBatch(2, { expiresAt: future })];
  const afterExpire = markAssetCloudExpiredInBatches(batches, 'asset_001');
  assert.equal(afterExpire[0].assets[0].storageKey, null);
  assert.equal(isHistoryAssetExpired(afterExpire[0].assets[0], now), true);

  const afterDelete = removeAssetFromBatches(afterExpire, 'asset_002');
  assert.equal(afterDelete[1].assets.length, 0);
});

test('buildDashboardStats uses authoritative server totalBatches even when recent batches list is capped at 6', () => {
  const recentSix = Array.from({ length: 6 }, (_, i) => makeBatch(i));
  const account: AccountSummary = {
    user: {
      id: 1,
      uid: 'uid_1',
      email: 'creator@example.com',
      displayName: 'Creator',
      locale: 'en-US',
      currency: 'USD',
      themePreference: 'dark',
      defaultFormat: 'webp',
      defaultQuality: 85,
      onboardingCompleted: false,
      planTier: 'pro',
      premiumUntil: null,
      createdAt: new Date().toISOString(),
    },
    plan: {
      id: 'pro',
      name: 'Pro',
      audience: 'Creators',
      priceMonthlyMinor: 999,
      currency: 'USD',
      monthlyImageLimit: 2500,
      maxBatchSize: 100,
      maxFileSizeBytes: 50 * 1024 * 1024,
      maxOutputDimension: 8192,
      retentionDays: 90,
      savedHistoryLimit: 1000,
      features: [],
    },
    usage: {
      periodKey: '2026-11',
      monthlyUsed: 140,
      monthlyLimit: 2500,
      remaining: 2360,
      totalProcessed: 420,
      totalBatches: 28,
    },
    subscription: null,
    batches: recentSix,
  };

  const stats = buildDashboardStats(account);
  assert.equal(stats.totalBatches, 28);
  assert.equal(stats.recentBatches.length, 6);
  assert.equal(stats.totalProcessed, 420);
  assert.equal(stats.monthlyUsed, 140);
  assert.equal(stats.remaining, 2360);
  assert.equal(stats.isNewEmptyAccount, false);

  const emptyStats = buildDashboardStats({
    ...account,
    usage: { ...account.usage, totalBatches: 0, totalProcessed: 0, monthlyUsed: 0 },
    batches: [],
  });
  assert.equal(emptyStats.totalBatches, 0);
  assert.equal(emptyStats.isNewEmptyAccount, true);
});
