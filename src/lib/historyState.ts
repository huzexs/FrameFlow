import { isAssetExpired } from '../config/plans';
import type { AccountSummary, BatchAssetRecord, BatchRecord } from '../context/AppContext';

export interface HistoryAssetRow extends BatchAssetRecord {
  batchTitle: string;
  batchCreatedAt: string;
}

export type HistoryFormatFilter = 'all' | 'webp' | 'jpeg' | 'png';

/**
 * Merges an incoming page of batches into already-loaded pages without duplicating
 * batch IDs, preserving the existing page order while refreshing any matching batch
 * and appending newly seen batches in server order.
 */
export function mergePaginatedBatches(
  existing: BatchRecord[],
  incoming: BatchRecord[]
): BatchRecord[] {
  if (incoming.length === 0) {
    return existing;
  }

  const incomingById = new Map<string, BatchRecord>();
  for (const batch of incoming) {
    incomingById.set(batch.id, batch);
  }

  const seenIds = new Set<string>();
  const merged: BatchRecord[] = [];

  for (const batch of existing) {
    if (seenIds.has(batch.id)) continue;
    seenIds.add(batch.id);
    merged.push(incomingById.get(batch.id) ?? batch);
  }

  for (const batch of incoming) {
    if (seenIds.has(batch.id)) continue;
    seenIds.add(batch.id);
    merged.push(batch);
  }

  return merged;
}

export function removeAssetFromBatches(batches: BatchRecord[], assetId: string): BatchRecord[] {
  return batches.map((batch) => {
    if (!batch.assets.some((asset) => asset.id === assetId)) {
      return batch;
    }
    return {
      ...batch,
      assets: batch.assets.filter((asset) => asset.id !== assetId),
    };
  });
}

export function markAssetCloudExpiredInBatches(
  batches: BatchRecord[],
  assetId: string
): BatchRecord[] {
  return batches.map((batch) => {
    if (!batch.assets.some((asset) => asset.id === assetId)) {
      return batch;
    }
    return {
      ...batch,
      assets: batch.assets.map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              storageKey: null,
              storageProvider: 'client_only',
              expiresAt: new Date(0).toISOString(),
            }
          : asset
      ),
    };
  });
}

export function isHistoryAssetExpired(
  asset: Pick<BatchAssetRecord, 'storageKey' | 'expiresAt'>,
  now: Date = new Date()
): boolean {
  if (!asset.expiresAt) {
    return false;
  }
  return isAssetExpired(asset.expiresAt, now);
}

export function filterHistoryAssets(
  batches: BatchRecord[],
  options: { formatFilter: HistoryFormatFilter; query: string }
): HistoryAssetRow[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  return batches.flatMap((batch) =>
    batch.assets
      .filter((asset) => {
        const matchesFormat =
          options.formatFilter === 'all' || asset.outputFormat === options.formatFilter;
        if (!matchesFormat) {
          return false;
        }
        if (!normalizedQuery) {
          return true;
        }
        return (
          asset.outputFilename.toLowerCase().includes(normalizedQuery) ||
          asset.originalFilename.toLowerCase().includes(normalizedQuery) ||
          batch.title.toLowerCase().includes(normalizedQuery)
        );
      })
      .map((asset) => ({
        ...asset,
        batchTitle: batch.title,
        batchCreatedAt: batch.createdAt,
      }))
  );
}

export interface DashboardStatsSummary {
  totalProcessed: number;
  monthlyUsed: number;
  monthlyLimit: number;
  remaining: number;
  periodKey: string | undefined;
  totalBatches: number;
  recentBatches: BatchRecord[];
  isNewEmptyAccount: boolean;
}

export function buildDashboardStats(account: AccountSummary | null): DashboardStatsSummary {
  const recentBatches = (account?.batches ?? []).slice(0, 6);
  const totalBatches = account?.usage.totalBatches ?? recentBatches.length;

  return {
    totalProcessed: account?.usage.totalProcessed ?? 0,
    monthlyUsed: account?.usage.monthlyUsed ?? 0,
    monthlyLimit: account?.usage.monthlyLimit ?? 50,
    remaining: account?.usage.remaining ?? 50,
    periodKey: account?.usage.periodKey,
    totalBatches,
    recentBatches,
    isNewEmptyAccount: Boolean(
      account && !account.user.onboardingCompleted && totalBatches === 0
    ),
  };
}
