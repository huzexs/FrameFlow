import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useApp, type BatchRecord } from '../context/AppContext';
import {
  filterHistoryAssets,
  isHistoryAssetExpired,
  markAssetCloudExpiredInBatches,
  mergePaginatedBatches,
  removeAssetFromBatches,
  type HistoryFormatFilter,
} from '../lib/historyState';
import { formatBytes } from '../lib/imageValidation';
import { apiFetch } from '../platform';

const HISTORY_PAGE_SIZE = 20;

interface BatchesPageResponse {
  batches?: BatchRecord[];
  nextCursor?: string | null;
  hasMore?: boolean;
  error?: string;
}

export function HistoryPage() {
  const { firebaseUser, authLoading, getIdToken, refreshAccount, navigate, isOnline } = useApp();
  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<HistoryFormatFilter>('all');
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const userUid = firebaseUser?.uid ?? null;

  const fetchFirstPage = useCallback(async () => {
    if (!userUid || !isOnline) {
      return;
    }

    const requestId = ++requestSeqRef.current;
    setInitialLoading(true);
    setError(null);

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Authentication session unavailable. Please sign in again.');
      }

      const params = new URLSearchParams({ limit: String(HISTORY_PAGE_SIZE) });
      const res = await apiFetch(`/api/batches?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as BatchesPageResponse;
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load export history.');
      }

      if (requestSeqRef.current !== requestId) {
        return;
      }

      setBatches(Array.isArray(data.batches) ? data.batches : []);
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore && data.nextCursor));
      setHasLoadedOnce(true);
    } catch (err) {
      if (requestSeqRef.current !== requestId) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load export history.');
    } finally {
      if (requestSeqRef.current === requestId) {
        setInitialLoading(false);
      }
    }
  }, [getIdToken, isOnline, userUid]);

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!userUid) {
      requestSeqRef.current += 1;
      setBatches([]);
      setNextCursor(null);
      setHasMore(false);
      setHasLoadedOnce(false);
      setInitialLoading(false);
      setLoadingMore(false);
      setError(null);
      return;
    }

    if (isOnline) {
      void fetchFirstPage();
    }
  }, [authLoading, fetchFirstPage, isOnline, userUid]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore || initialLoading || !isOnline) {
      return;
    }

    const requestId = requestSeqRef.current;
    setLoadingMore(true);
    setError(null);

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Authentication session unavailable. Please sign in again.');
      }

      const params = new URLSearchParams({
        limit: String(HISTORY_PAGE_SIZE),
        cursor: nextCursor,
      });
      const res = await apiFetch(`/api/batches?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as BatchesPageResponse;
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load additional history pages.');
      }

      if (requestSeqRef.current !== requestId) {
        return;
      }

      const incoming = Array.isArray(data.batches) ? data.batches : [];
      setBatches((prev) => mergePaginatedBatches(prev, incoming));
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore && data.nextCursor));
    } catch (err) {
      if (requestSeqRef.current !== requestId) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load additional history pages.');
    } finally {
      if (requestSeqRef.current === requestId) {
        setLoadingMore(false);
      }
    }
  };

  const allAssets = useMemo(
    () => filterHistoryAssets(batches, { formatFilter, query }),
    [batches, formatFilter, query]
  );

  if (authLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-3 text-sm text-ink-secondary">
        <Loader2 className="w-4 h-4 animate-spin text-accent" />
        <span>Restoring your session...</span>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="rounded-xl border border-hairline bg-surface p-10 text-center space-y-4 max-w-lg mx-auto my-12">
        <h2 className="font-display text-xl font-bold text-ink">
          {isOnline ? 'Sign in to view export history' : 'Export history unavailable offline'}
        </h2>
        <p className="text-sm text-ink-secondary">
          {isOnline
            ? 'Your processed batch history and saved exports are stored securely per account.'
            : 'Synced account history and remote downloads require an internet connection. Local processing and ZIP export remain available in Workspace.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {isOnline && (
            <button
              type="button"
              onClick={() => navigate('/auth')}
              className="min-h-11 md:min-h-0 px-5 py-2.5 rounded-lg bg-accent text-accent-fg text-sm font-semibold cursor-pointer"
            >
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="min-h-11 md:min-h-0 px-5 py-2.5 rounded-lg border border-hairline bg-elevated text-sm font-medium text-ink cursor-pointer"
          >
            {isOnline ? 'Open Workspace' : 'Open Offline Workspace'}
          </button>
        </div>
      </div>
    );
  }

  const handleDownload = async (assetId: string) => {
    setBusyId(assetId);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch(`/api/assets/${assetId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        if (res.status === 410) {
          setBatches((prev) => markAssetCloudExpiredInBatches(prev, assetId));
        } else if (res.status === 404) {
          setBatches((prev) => removeAssetFromBatches(prev, assetId));
          void refreshAccount();
        }
        throw new Error(data.error || 'Cloud download unavailable for this file.');
      }
      const a = document.createElement('a');
      a.href = data.url;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download asset.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    setBusyId(assetId);
    setError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch(`/api/assets/${assetId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 404) {
          setBatches((prev) => removeAssetFromBatches(prev, assetId));
          void refreshAccount();
        }
        throw new Error(body.error || 'Unable to delete asset.');
      }
      setBatches((prev) => removeAssetFromBatches(prev, assetId));
      void refreshAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete asset.');
    } finally {
      setBusyId(null);
    }
  };

  const hasActiveFilter = formatFilter !== 'all' || query.trim().length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search filename or batch..."
            aria-label="Search export history"
            className="w-full min-h-11 md:min-h-0 pl-9 pr-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-surface text-base md:text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-1 sm:flex-none items-center gap-1 p-1 rounded-lg bg-surface border border-hairline">
            {(['all', 'webp', 'jpeg', 'png'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormatFilter(fmt)}
                className={`flex-1 sm:flex-none min-h-11 md:min-h-0 px-3 py-2 md:py-1.5 rounded-md text-xs font-semibold uppercase cursor-pointer ${
                  formatFilter === fmt
                    ? 'bg-accent text-accent-fg'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={initialLoading || loadingMore || !isOnline}
            onClick={() => void fetchFirstPage()}
            aria-label="Refresh export history"
            className="min-h-11 md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-hairline bg-surface text-xs font-medium text-ink-secondary hover:text-ink hover:border-accent disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${initialLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="rounded-xl border border-hairline bg-surface p-4 text-xs text-ink-secondary">
          You are currently offline. Saved export history will sync automatically once your connection returns.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-ink"
        >
          <span>{error}</span>
          {isOnline && (
            <button
              type="button"
              onClick={() => void (batches.length === 0 ? fetchFirstPage() : handleLoadMore())}
              className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-surface border border-hairline text-xs font-semibold text-ink hover:border-accent cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {initialLoading && batches.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-12 flex items-center justify-center gap-3 text-sm text-ink-secondary">
          <Loader2 className="w-4 h-4 animate-spin text-accent" />
          <span>Loading your export history...</span>
        </div>
      ) : batches.length === 0 && hasLoadedOnce && !error ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center space-y-3">
          <p className="text-sm font-medium text-ink">No saved export history yet</p>
          <p className="text-xs text-ink-secondary">
            Process images in the Workspace to populate your export history.
          </p>
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="px-4 py-2 rounded-lg bg-accent text-accent-fg text-xs font-semibold cursor-pointer"
          >
            Open Workspace
          </button>
        </div>
      ) : allAssets.length === 0 && batches.length > 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center space-y-3">
          <p className="text-sm font-medium text-ink">No matching image records in loaded batches</p>
          <p className="text-xs text-ink-secondary">
            {hasMore
              ? 'Try clearing filters or load older batches below to search earlier exports.'
              : 'Try adjusting your search term or format filter.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFormatFilter('all');
                }}
                className="px-4 py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink cursor-pointer"
              >
                Reset Filters
              </button>
            )}
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore || !isOnline}
                onClick={() => void handleLoadMore()}
                className="px-4 py-2 rounded-lg bg-accent text-accent-fg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {loadingMore ? 'Loading...' : 'Load Older Batches'}
              </button>
            )}
          </div>
        </div>
      ) : allAssets.length > 0 ? (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="md:hidden space-y-3">
            {allAssets.map((asset) => {
              const expired = isHistoryAssetExpired(asset);
              const canDownload = Boolean(asset.storageKey) && !expired;

              return (
                <article
                  key={asset.id}
                  className="rounded-xl border border-hairline bg-surface p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-ink break-words">
                        {asset.outputFilename}
                      </h3>
                      <p className="text-xs text-ink-secondary">
                        {asset.batchTitle} · {new Date(asset.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="shrink-0 px-2 py-1 rounded bg-elevated border border-hairline font-mono-tabular text-[11px] uppercase text-ink-secondary">
                      {asset.outputFormat}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-hairline">
                    <div>
                      <p className="text-ink-muted">Dimensions</p>
                      <p className="font-mono-tabular text-ink mt-0.5">
                        {asset.outputWidth}×{asset.outputHeight}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-muted">Size Change</p>
                      <p className="font-mono-tabular text-ink mt-0.5">
                        {formatBytes(asset.originalBytes)} → {formatBytes(asset.outputBytes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {canDownload ? (
                      <button
                        type="button"
                        disabled={busyId === asset.id}
                        onClick={() => void handleDownload(asset.id)}
                        aria-label={`Download ${asset.outputFilename}`}
                        className="flex-1 min-h-11 inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-elevated border border-hairline text-xs font-semibold text-accent hover:border-accent cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download</span>
                      </button>
                    ) : (
                      <span className="flex-1 min-h-11 inline-flex items-center justify-center px-3 py-2 rounded-lg border border-hairline bg-canvas text-xs text-ink-muted">
                        {expired ? 'Cloud file expired' : 'Local export only'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={busyId === asset.id}
                      onClick={() => void handleDeleteAsset(asset.id)}
                      aria-label={`Delete ${asset.outputFilename}`}
                      className="min-h-11 min-w-11 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-hairline text-xs font-medium text-ink-secondary hover:text-danger hover:border-danger/40 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop & Tablet Table (>= md) */}
          <div className="hidden md:block rounded-xl border border-hairline bg-surface overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-hairline text-xs text-ink-muted">
                  <th className="py-3 px-4 font-medium">Output File</th>
                  <th className="py-3 px-4 font-medium">Batch</th>
                  <th className="py-3 px-4 font-medium">Dimensions</th>
                  <th className="py-3 px-4 font-medium text-right">Size Change</th>
                  <th className="py-3 px-4 font-medium">Created</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-sm">
                {allAssets.map((asset) => {
                  const expired = isHistoryAssetExpired(asset);
                  const canDownload = Boolean(asset.storageKey) && !expired;

                  return (
                    <tr key={asset.id} className="hover:bg-elevated/40">
                      <td className="py-3 px-4 font-medium text-ink">{asset.outputFilename}</td>
                      <td className="py-3 px-4 text-xs text-ink-secondary">{asset.batchTitle}</td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-ink-secondary">
                        {asset.outputWidth}×{asset.outputHeight} · {asset.outputFormat.toUpperCase()}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-right text-ink-secondary">
                        {formatBytes(asset.originalBytes)} → {formatBytes(asset.outputBytes)}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-ink-muted">
                        {new Date(asset.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canDownload ? (
                            <button
                              type="button"
                              disabled={busyId === asset.id}
                              onClick={() => void handleDownload(asset.id)}
                              aria-label={`Download ${asset.outputFilename}`}
                              className="p-1.5 rounded text-accent hover:bg-elevated cursor-pointer"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-ink-muted px-1.5">
                              {expired ? 'Expired' : 'Local only'}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={busyId === asset.id}
                            onClick={() => void handleDeleteAsset(asset.id)}
                            aria-label={`Delete ${asset.outputFilename}`}
                            className="p-1.5 rounded text-ink-muted hover:text-danger hover:bg-elevated cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-xs text-ink-muted">
              Showing {allAssets.length} file{allAssets.length === 1 ? '' : 's'} across{' '}
              {batches.length} loaded batch{batches.length === 1 ? '' : 'es'}
              {hasMore ? ' (more available)' : ' (all loaded)'}
            </p>
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore || initialLoading || !isOnline}
                onClick={() => void handleLoadMore()}
                className="min-h-11 md:min-h-0 inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg border border-hairline bg-surface text-xs font-semibold text-ink hover:border-accent disabled:opacity-50 cursor-pointer"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />}
                <span>{loadingMore ? 'Loading More...' : 'Load More Batches'}</span>
              </button>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
