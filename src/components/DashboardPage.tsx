import React, { useState } from 'react';
import { ArrowRight, Download, Loader2, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatBytes } from '../lib/imageValidation';
import { buildDashboardStats, isHistoryAssetExpired } from '../lib/historyState';
import { formatMinorCurrency } from '../config/plans';
import { apiFetch } from '../platform';

export function DashboardPage() {
  const {
    firebaseUser,
    authLoading,
    account,
    accountLoading,
    accountError,
    refreshAccount,
    getIdToken,
    navigate,
    setPresetJumpId,
    isOnline,
  } = useApp();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (authLoading || accountLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-3 text-sm text-ink-secondary">
        <Loader2 className="w-4 h-4 animate-spin text-accent" />
        <span>Loading your dashboard...</span>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="rounded-2xl border border-hairline bg-surface p-10 text-center space-y-4 max-w-lg mx-auto my-12">
        <h2 className="font-display text-2xl font-bold text-ink">
          {isOnline ? 'Sign in to view your dashboard' : 'Dashboard unavailable offline'}
        </h2>
        <p className="text-sm text-ink-secondary">
          {isOnline
            ? 'Track monthly image processing usage, revisit recent batches, and manage your subscription.'
            : 'Account metrics and cloud batch sync require an internet connection. Local image processing and ZIP export remain ready in the Workspace.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {isOnline && (
            <button
              type="button"
              onClick={() => navigate('/auth')}
              className="min-h-11 sm:min-h-0 px-5 py-2.5 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover cursor-pointer"
            >
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="min-h-11 sm:min-h-0 px-5 py-2.5 rounded-lg border border-hairline bg-elevated text-sm font-medium text-ink cursor-pointer"
          >
            {isOnline ? 'Try Workspace' : 'Open Offline Workspace'}
          </button>
        </div>
      </div>
    );
  }

  if (accountError) {
    return (
      <div className="rounded-xl border border-danger/40 bg-danger/10 p-6 space-y-3">
        <p className="text-sm font-semibold text-danger">Unable to load account summary</p>
        <p className="text-xs text-ink-secondary">{accountError}</p>
        <button
          type="button"
          onClick={() => void refreshAccount()}
          className="px-4 py-2 rounded-lg bg-surface border border-hairline text-xs font-semibold text-ink cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const stats = buildDashboardStats(account);
  const plan = account?.plan;
  const batches = stats.recentBatches;

  const handleDownloadCloudAsset = async (assetId: string) => {
    setBusyId(assetId);
    setActionError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch(`/api/assets/${assetId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        if (res.status === 410 || res.status === 404) {
          void refreshAccount();
        }
        throw new Error(data.error || 'Download link unavailable.');
      }
      const a = document.createElement('a');
      a.href = data.url;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to download asset.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    setBusyId(batchId);
    setActionError(null);
    try {
      const token = await getIdToken();
      const res = await apiFetch(`/api/batches/${batchId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Unable to delete batch.');
      }
      await refreshAccount();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete batch.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Quick-start onboarding banner for new accounts */}
      {stats.isNewEmptyAccount && (
        <div className="rounded-xl border border-accent/40 bg-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-ink">
              Prepare your first image batch in under two minutes
            </h2>
            <p className="text-sm text-ink-secondary">
              Open the workspace, load the 3-photo Studio Sample Pack or drop your own images, and export a sized ZIP archive.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Open Workspace</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Meaningful 4-metric overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs text-ink-muted">Total Images Processed</p>
          <p className="font-mono-tabular text-2xl font-bold text-ink">
            {stats.totalProcessed.toLocaleString()}
          </p>
          <p className="text-xs text-ink-secondary">All-time verified outputs</p>
        </div>

        <div className="rounded-xl border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs text-ink-muted">Monthly Usage ({stats.periodKey})</p>
          <p className="font-mono-tabular text-2xl font-bold text-ink">
            {stats.monthlyUsed} / {stats.monthlyLimit}
          </p>
          <p className="text-xs text-ink-secondary">{stats.remaining} remaining this month</p>
        </div>

        <div className="rounded-xl border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs text-ink-muted">Saved Batches</p>
          <p className="font-mono-tabular text-2xl font-bold text-ink">
            {stats.totalBatches.toLocaleString()}
          </p>
          <p className="text-xs text-ink-secondary">
            {batches.length > 0
              ? `Showing ${batches.length} most recent`
              : 'Persisted in PostgreSQL'}
          </p>
        </div>

        <div className="rounded-xl border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs text-ink-muted">Subscription Status</p>
          <p className="font-display text-2xl font-bold text-ink">{plan?.name ?? 'Free'}</p>
          <p className="text-xs text-ink-secondary">
            {plan && plan.priceMonthlyMinor > 0
              ? `${formatMinorCurrency(plan.priceMonthlyMinor)}/mo`
              : 'Free acquisition tier'}
          </p>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs text-ink">
          {actionError}
        </div>
      )}

      {/* Recent Image Batches */}
      <section className="rounded-xl border border-hairline bg-surface overflow-hidden">
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-ink">Recent Image Batches</h2>
          <button
            type="button"
            onClick={() => navigate('/history')}
            className="text-xs font-semibold text-accent hover:underline cursor-pointer"
          >
            View All History
          </button>
        </div>

        {batches.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-ink">No saved batches yet</p>
            <p className="text-xs text-ink-secondary">
              Processed batches appear here with output dimensions, byte savings, and cloud export links.
            </p>
            <button
              type="button"
              onClick={() => navigate('/workspace')}
              className="px-4 py-2 rounded-lg bg-accent text-accent-fg text-xs font-semibold cursor-pointer"
            >
              Start First Batch
            </button>
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {batches.slice(0, 6).map((batch) => (
              <div key={batch.id} className="p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-ink">
                        {batch.title}
                      </h3>
                      <span className="text-xs text-ink-muted">·</span>
                      <span className="font-mono-tabular text-xs text-ink-secondary">
                        {batch.succeededFiles}/{batch.totalFiles} files
                      </span>
                      <span className="text-xs text-ink-muted">·</span>
                      <span className="font-mono-tabular text-xs text-ink-secondary">
                        {formatBytes(batch.totalInputBytes)} → {formatBytes(batch.totalOutputBytes)}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted">
                      {new Date(batch.createdAt).toLocaleString()} · {batch.settingsJson.width}×
                      {batch.settingsJson.height} · {batch.settingsJson.format.toUpperCase()} ·{' '}
                      {batch.settingsJson.fitMode}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPresetJumpId(batch.presetId);
                        navigate('/workspace');
                      }}
                      className="min-h-11 sm:min-h-0 px-3.5 py-2 sm:px-3 sm:py-1.5 rounded-lg border border-hairline text-xs font-medium text-ink hover:border-accent cursor-pointer"
                    >
                      Reuse Preset
                    </button>
                    <button
                      type="button"
                      disabled={busyId === batch.id}
                      onClick={() => void handleDeleteBatch(batch.id)}
                      aria-label={`Delete batch ${batch.title}`}
                      className="w-11 h-11 sm:w-auto sm:h-auto inline-flex items-center justify-center p-2 rounded-lg text-ink-muted hover:text-danger hover:bg-elevated cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {batch.assets.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
                    {batch.assets.map((asset) => {
                      const expired = isHistoryAssetExpired(asset);
                      return (
                        <div
                          key={asset.id}
                          className="px-3 py-2 rounded-lg bg-canvas border border-hairline flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-ink truncate">
                              {asset.outputFilename}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-ink-muted">
                              {asset.outputWidth}×{asset.outputHeight} · {formatBytes(asset.outputBytes)}
                            </p>
                          </div>
                          {asset.storageKey && !expired ? (
                            <button
                              type="button"
                              disabled={busyId === asset.id}
                              onClick={() => void handleDownloadCloudAsset(asset.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline shrink-0 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Retrieve</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-ink-muted shrink-0">
                              {expired ? 'Expired' : 'Local export'}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
