import React, { useMemo, useState } from 'react';
import { Download, Search, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatBytes } from '../lib/imageValidation';

export function HistoryPage() {
  const { firebaseUser, account, getIdToken, refreshAccount, navigate, isOnline } = useApp();
  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | 'webp' | 'jpeg' | 'png'>('all');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const batches = account?.batches ?? [];

  const allAssets = useMemo(() => {
    const list = batches.flatMap((batch) =>
      batch.assets.map((asset) => ({
        ...asset,
        batchTitle: batch.title,
      }))
    );
    return list.filter((item) => {
      const matchesFormat = formatFilter === 'all' || item.outputFormat === formatFilter;
      const q = query.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.outputFilename.toLowerCase().includes(q) ||
        item.originalFilename.toLowerCase().includes(q) ||
        item.batchTitle.toLowerCase().includes(q);
      return matchesFormat && matchesQuery;
    });
  }, [batches, formatFilter, query]);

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
      const res = await fetch(`/api/assets/${assetId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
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
      const res = await fetch(`/api/assets/${assetId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Unable to delete asset.');
      }
      await refreshAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete asset.');
    } finally {
      setBusyId(null);
    }
  };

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

        <div className="flex items-center gap-1 p-1 rounded-lg bg-surface border border-hairline">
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
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs text-ink">
          {error}
        </div>
      )}

      {allAssets.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface p-10 text-center space-y-2">
          <p className="text-sm font-medium text-ink">No matching image records</p>
          <p className="text-xs text-ink-secondary">
            Process images in the Workspace to populate your export history.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Stacked Cards (< md) */}
          <div className="md:hidden space-y-3">
            {allAssets.map((asset) => (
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
                  {asset.storageKey && (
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
                  )}
                  <button
                    type="button"
                    disabled={busyId === asset.id}
                    onClick={() => void handleDeleteAsset(asset.id)}
                    aria-label={`Delete ${asset.outputFilename}`}
                    className={`min-h-11 min-w-11 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-hairline text-xs font-medium text-ink-secondary hover:text-danger hover:border-danger/40 cursor-pointer ${
                      asset.storageKey ? '' : 'flex-1'
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete</span>
                  </button>
                </div>
              </article>
            ))}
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
                {allAssets.map((asset) => (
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
                        {asset.storageKey && (
                          <button
                            type="button"
                            disabled={busyId === asset.id}
                            onClick={() => void handleDownload(asset.id)}
                            aria-label={`Download ${asset.outputFilename}`}
                            className="p-1.5 rounded text-accent hover:bg-elevated cursor-pointer"
                          >
                            <Download className="w-4 h-4" />
                          </button>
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
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
