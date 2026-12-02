import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  GripVertical,
  ImagePlus,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PUBLISHING_PRESETS, getPresetById, type FitMode, type OutputFormat } from '../config/presets';
import {
  calculateCompressionSavings,
  formatBytes,
  validateBatchCandidate,
  type SupportedInputMime,
} from '../lib/imageValidation';
import { ImageProcessingPool, inspectImageFile, type ProcessedImageResult } from '../lib/imageEngine';
import { evaluateQuotaPreflight, resolveEffectiveBatchBounds } from '../lib/offlinePolicy';
import { buildPostBatchNotice } from '../lib/workspaceSaveStatus';
import { buildBatchZipArchive, triggerBlobDownload } from '../lib/zipExport';
import { getActivePlanForSession, useApp } from '../context/AppContext';
import { EN_COPY } from '../i18n/en';
import { apiFetch } from '../platform';

interface QueueItem {
  id: string;
  file: File;
  detectedMime: SupportedInputMime;
  previewUrl: string;
  originalWidth: number;
  originalHeight: number;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  error?: string;
  result?: ProcessedImageResult;
  storageKey?: string | null;
}

const STUDIO_SAMPLES = [
  {
    url: '/src/assets/images/sample_product_watch_1796137905786.jpg',
    filename: 'chronograph-product-shot.jpg',
  },
  {
    url: '/src/assets/images/sample_editorial_portrait_1796137906889.jpg',
    filename: 'editorial-window-portrait.jpg',
  },
  {
    url: '/src/assets/images/sample_botanical_ceramics_1796137907384.jpg',
    filename: 'stoneware-olive-still-life.jpg',
  },
];

const BACKGROUND_OPTIONS = [
  { label: 'Transparent', value: 'transparent' },
  { label: 'Pure White', value: '#ffffff' },
  { label: 'Obsidian', value: '#0b0c10' },
  { label: 'Warm Stone', value: '#e7e5df' },
];

export function WorkspacePage() {
  const {
    account,
    firebaseUser,
    getIdToken,
    refreshAccount,
    capabilities,
    navigate,
    presetJumpId,
    setPresetJumpId,
    isOnline,
    setIsProcessingBatch,
  } = useApp();

  const activePlan = getActivePlanForSession(account);
  const poolRef = useRef<ImageProcessingPool | null>(null);
  const cancelRequestedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(() => presetJumpId || 'square-1080');
  const [targetWidth, setTargetWidth] = useState<number>(() => getPresetById(presetJumpId || 'square-1080').width);
  const [targetHeight, setTargetHeight] = useState<number>(() => getPresetById(presetJumpId || 'square-1080').height);
  const [fitMode, setFitMode] = useState<FitMode>(() => getPresetById(presetJumpId || 'square-1080').defaultFitMode);
  const [format, setFormat] = useState<OutputFormat>(() => getPresetById(presetJumpId || 'square-1080').recommendedFormat);
  const [quality, setQuality] = useState<number>(() => getPresetById(presetJumpId || 'square-1080').recommendedQuality);
  const [paddingPx, setPaddingPx] = useState<number>(0);
  const [backgroundColor, setBackgroundColor] = useState<string>('#0b0c10');
  const [stripMetadata, setStripMetadata] = useState<boolean>(true);
  const [batchTitle, setBatchTitle] = useState<string>('Studio Batch');
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processedProgress, setProcessedProgress] = useState({ done: 0, total: 0 });
  const [zipProgress, setZipProgress] = useState<number | null>(null);
  const [batchNotice, setBatchNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const [selectedCompareId, setSelectedCompareId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'side-by-side' | 'slider'>('side-by-side');
  const [compareSlider, setCompareSlider] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [samplesLoading, setSamplesLoading] = useState(false);

  const appliedAccountDefaultsRef = useRef(false);

  useEffect(() => {
    if (presetJumpId) {
      const p = getPresetById(presetJumpId);
      setSelectedPresetId(p.id);
      setTargetWidth(p.width);
      setTargetHeight(p.height);
      setFitMode(p.defaultFitMode);
      setFormat(p.recommendedFormat);
      setQuality(p.recommendedQuality);
      setPresetJumpId(null);
      appliedAccountDefaultsRef.current = true;
    }
  }, [presetJumpId, setPresetJumpId]);

  useEffect(() => {
    if (account?.user && !appliedAccountDefaultsRef.current && queue.length === 0) {
      setFormat(account.user.defaultFormat || 'webp');
      setQuality(account.user.defaultQuality || 85);
      appliedAccountDefaultsRef.current = true;
    }
  }, [account, queue.length]);

  useEffect(() => {
    poolRef.current = new ImageProcessingPool();
    return () => {
      poolRef.current?.terminate();
    };
  }, []);

  useEffect(() => {
    setIsProcessingBatch(isProcessing);
    return () => {
      setIsProcessingBatch(false);
    };
  }, [isProcessing, setIsProcessingBatch]);

  const handlePresetChange = (id: string) => {
    setSelectedPresetId(id);
    if (id !== 'custom') {
      const p = getPresetById(id);
      setTargetWidth(p.width);
      setTargetHeight(p.height);
      setFitMode(p.defaultFitMode);
      setFormat(p.recommendedFormat);
      setQuality(p.recommendedQuality);
    }
  };

  const ingestFiles = useCallback(
    async (files: File[]) => {
      const errors: string[] = [];
      const accepted: QueueItem[] = [];
      let projectedCount = queue.length;

      for (const file of files) {
        const limitCheck = validateBatchCandidate({
          fileSize: file.size,
          maxFileSizeBytes: activePlan.maxFileSizeBytes,
          currentCount: projectedCount,
          maxBatchSize: activePlan.maxBatchSize,
        });

        if (!limitCheck.ok) {
          errors.push(`${file.name}: ${limitCheck.error}`);
          continue;
        }

        try {
          const inspected = await inspectImageFile(file);
          accepted.push({
            id: crypto.randomUUID(),
            file,
            detectedMime: inspected.detectedMime,
            previewUrl: inspected.previewUrl,
            originalWidth: inspected.width,
            originalHeight: inspected.height,
            status: 'queued',
          });
          projectedCount += 1;
        } catch (err) {
          errors.push(
            `${file.name}: ${err instanceof Error ? err.message : 'Unable to validate image.'}`
          );
        }
      }

      setValidationErrors(errors);
      if (accepted.length > 0) {
        setQueue((prev) => [...prev, ...accepted]);
        setSelectedCompareId((current) => current ?? accepted[0].id);
        setBatchNotice(null);
      }
    },
    [activePlan.maxBatchSize, activePlan.maxFileSizeBytes, queue.length]
  );

  const loadSamplePack = async () => {
    setSamplesLoading(true);
    setValidationErrors([]);
    try {
      const loadedFiles: File[] = [];
      for (const sample of STUDIO_SAMPLES) {
        const res = await fetch(sample.url).catch(() => null);
        if (!res || !res.ok) continue;
        const blob = await res.blob();
        loadedFiles.push(new File([blob], sample.filename, { type: blob.type || 'image/jpeg' }));
      }
      if (loadedFiles.length === 0) {
        setValidationErrors([
          !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)
            ? 'Offline: studio sample images have not been cached on this device yet. Select local JPEG, PNG, or WebP files from your device.'
            : 'Could not load sample studio images. Please upload your own JPEG, PNG, or WebP files.',
        ]);
      } else {
        await ingestFiles(loadedFiles);
      }
    } catch {
      setValidationErrors([
        !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)
          ? 'Offline: studio sample images could not be loaded from cache. Select local images from your device to process offline.'
          : 'Failed to load studio sample pack.',
      ]);
    } finally {
      setSamplesLoading(false);
    }
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        if (target.result?.outputUrl) URL.revokeObjectURL(target.result.outputUrl);
      }
      const next = prev.filter((item) => item.id !== id);
      if (selectedCompareId === id) {
        setSelectedCompareId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const clearQueue = () => {
    for (const item of queue) {
      URL.revokeObjectURL(item.previewUrl);
      if (item.result?.outputUrl) URL.revokeObjectURL(item.result.outputUrl);
    }
    setQueue([]);
    setSelectedCompareId(null);
    setValidationErrors([]);
    setBatchNotice(null);
  };

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.max(5, Math.min(95, Math.round(rawPct)));
    setCompareSlider(clamped);
  }, []);

  const processBatch = async (onlyIds?: string[]) => {
    const requestedTargets = onlyIds
      ? queue.filter((q) => onlyIds.includes(q.id))
      : queue;

    if (requestedTargets.length === 0) return;

    setBatchNotice(null);
    cancelRequestedRef.current = false;

    const { decision, authToken } = await evaluateQuotaPreflight({
      isSignedIn: Boolean(firebaseUser),
      isOnline,
      getToken: getIdToken,
      fetchQuota: async (token) => {
        const quotaRes = await apiFetch('/api/batches/check-quota', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ count: requestedTargets.length }),
        });
        const quotaData = (await quotaRes.json().catch(() => ({}))) as {
          allowed?: boolean;
          reason?: string;
          error?: string;
        };
        return {
          ok: quotaRes.ok,
          status: quotaRes.status,
          data: quotaData,
        };
      },
    });

    if (!decision.canProcess) {
      setBatchNotice(decision.notice);
      return;
    }

    const bounds = resolveEffectiveBatchBounds({
      activePlan,
      enforceFreeLocalCap: decision.enforceFreeLocalCap,
      requestedWidth: targetWidth,
      requestedHeight: targetHeight,
      targetCount: requestedTargets.length,
    });

    const clampedWidth = bounds.effectiveWidth;
    const clampedHeight = bounds.effectiveHeight;
    setTargetWidth(clampedWidth);
    setTargetHeight(clampedHeight);

    const targets = bounds.truncatedByOfflineCap
      ? requestedTargets.slice(0, bounds.maxFilesToProcess)
      : requestedTargets;

    if (decision.notice) {
      setBatchNotice(decision.notice);
    }

    setIsProcessing(true);
    setProcessedProgress({ done: 0, total: targets.length });

    const pool = poolRef.current ?? new ImageProcessingPool();
    poolRef.current = pool;

    const batchIdClient = crypto.randomUUID();
    const idempotencyKey = `batch-${batchIdClient}`;
    const presignedAssetIds: string[] = [];
    const uploadedAssetIds: string[] = [];
    const failedPutAssetIds: string[] = [];
    let cloudUploadAttempted = false;

    const cleanupPendingBatchUploads = async (
      token: string,
      targetBatchId: string,
      assetIds?: string[]
    ) => {
      try {
        await apiFetch('/api/storage/abandon-upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(
            assetIds && assetIds.length > 0
              ? { batchId: targetBatchId, assetIds }
              : { batchId: targetBatchId }
          ),
          keepalive: true,
        });
      } catch (cleanupErr) {
        console.warn(
          'Best-effort pending upload cleanup deferred to scheduled recovery:',
          cleanupErr
        );
      }
    };

    const completedAssetsForServer: Array<{
      id: string;
      originalFilename: string;
      outputFilename: string;
      originalMime: string;
      outputFormat: OutputFormat;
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
    }> = [];

    let completedCount = 0;

    for (let i = 0; i < targets.length; i += 1) {
      if (cancelRequestedRef.current) {
        break;
      }

      const item = targets[i];
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'processing', error: undefined } : q))
      );

      try {
        const processed = await pool.processFile(
          item.file,
          item.detectedMime,
          {
            targetWidth: clampedWidth,
            targetHeight: clampedHeight,
            fitMode,
            format,
            quality,
            paddingPx,
            backgroundColor,
          },
          i
        );

        let storageKey: string | null = null;
        let storageProvider: 'r2' | 's3' | 'client_only' = 'client_only';

        if (decision.allowCloudUpload && authToken && capabilities.storageEnabled) {
          cloudUploadAttempted = true;
          let issuedPresign = false;
          try {
            const presignRes = await apiFetch('/api/storage/presign-upload', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authToken}`,
              },
              body: JSON.stringify({
                batchId: batchIdClient,
                assetId: item.id,
                format,
                contentLength: processed.outputBytes,
              }),
            });
            if (presignRes.ok) {
              const presignData = (await presignRes.json()) as {
                enabled: boolean;
                storageKey: string | null;
                storageProvider?: 'r2' | 's3' | 'client_only';
                contentType?: string;
                uploadUrl?: string;
              };
              if (presignData.enabled && presignData.uploadUrl && presignData.storageKey) {
                issuedPresign = true;
                presignedAssetIds.push(item.id);
                const uploadContentType = presignData.contentType || processed.outputMime;
                const putRes = await fetch(presignData.uploadUrl, {
                  method: 'PUT',
                  headers: { 'Content-Type': uploadContentType },
                  body: processed.outputBlob,
                });
                if (putRes.ok) {
                  storageKey = presignData.storageKey;
                  storageProvider =
                    presignData.storageProvider === 'r2' || presignData.storageProvider === 's3'
                      ? presignData.storageProvider
                      : 's3';
                  uploadedAssetIds.push(item.id);
                } else {
                  failedPutAssetIds.push(item.id);
                }
              }
            }
          } catch (uploadErr) {
            if (issuedPresign) {
              failedPutAssetIds.push(item.id);
            }
            console.warn('Optional cloud storage upload failed; keeping local export ready:', uploadErr);
          }
        }

        setQueue((prev) =>
          prev.map((q) => {
            if (q.id !== item.id) return q;
            if (q.result?.outputUrl) URL.revokeObjectURL(q.result.outputUrl);
            return {
              ...q,
              status: 'completed',
              result: processed,
              storageKey,
            };
          })
        );

        completedAssetsForServer.push({
          id: item.id,
          originalFilename: item.file.name,
          outputFilename: processed.outputFilename,
          originalMime: item.detectedMime,
          outputFormat: format,
          originalWidth: processed.originalWidth || item.originalWidth,
          originalHeight: processed.originalHeight || item.originalHeight,
          outputWidth: processed.outputWidth,
          outputHeight: processed.outputHeight,
          originalBytes: processed.originalBytes,
          outputBytes: processed.outputBytes,
          storageKey,
          storageProvider,
          status: 'completed',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to process image.';
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'failed', error: message } : q))
        );
        completedAssetsForServer.push({
          id: item.id,
          originalFilename: item.file.name,
          outputFilename: item.file.name,
          originalMime: item.detectedMime,
          outputFormat: format,
          originalWidth: item.originalWidth,
          originalHeight: item.originalHeight,
          outputWidth: clampedWidth,
          outputHeight: clampedHeight,
          originalBytes: item.file.size,
          outputBytes: 0,
          storageKey: null,
          storageProvider: 'client_only',
          status: 'failed',
          errorMessage: message,
        });
      }

      completedCount += 1;
      setProcessedProgress({ done: completedCount, total: targets.length });
    }

    const succeededLocallyCount = completedAssetsForServer.filter(
      (a) => a.status === 'completed'
    ).length;

    if (cancelRequestedRef.current) {
      if (presignedAssetIds.length > 0 && authToken) {
        await cleanupPendingBatchUploads(authToken, batchIdClient);
      }
      setBatchNotice(
        buildPostBatchNotice({
          storageEnabled: capabilities.storageEnabled,
          allowHistorySync: decision.allowHistorySync,
          offlineMode: decision.mode === 'offline_unverified',
          isSignedIn: Boolean(firebaseUser),
          isOnline,
          cancelled: true,
          completedCount: succeededLocallyCount,
          uploadedCount: uploadedAssetIds.length,
          cloudUploadAttempted,
          saveSucceeded: false,
        })
      );
    } else if (
      decision.allowHistorySync &&
      authToken &&
      completedAssetsForServer.length > 0
    ) {
      try {
        const saveRes = await apiFetch('/api/batches', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            batchId: batchIdClient,
            idempotencyKey,
            title: batchTitle.trim() || `${getPresetById(selectedPresetId).name} Batch`,
            presetId: selectedPresetId,
            settings: {
              presetId: selectedPresetId,
              width: clampedWidth,
              height: clampedHeight,
              fitMode,
              format,
              quality,
              paddingPx,
              backgroundColor,
              stripMetadata,
            },
            assets: completedAssetsForServer,
          }),
        });
        if (saveRes.ok) {
          if (failedPutAssetIds.length > 0) {
            void cleanupPendingBatchUploads(authToken, batchIdClient, failedPutAssetIds);
          }
          await refreshAccount();
          setBatchNotice(
            buildPostBatchNotice({
              storageEnabled: capabilities.storageEnabled,
              allowHistorySync: true,
              offlineMode: false,
              isSignedIn: Boolean(firebaseUser),
              isOnline,
              cancelled: false,
              completedCount: succeededLocallyCount,
              uploadedCount: uploadedAssetIds.length,
              cloudUploadAttempted,
              saveSucceeded: true,
            })
          );
        } else {
          if (presignedAssetIds.length > 0) {
            await cleanupPendingBatchUploads(authToken, batchIdClient);
          }
          const errData = await saveRes.json().catch(() => ({}));
          setBatchNotice(
            buildPostBatchNotice({
              storageEnabled: capabilities.storageEnabled,
              allowHistorySync: true,
              offlineMode: false,
              isSignedIn: Boolean(firebaseUser),
              isOnline,
              cancelled: false,
              completedCount: succeededLocallyCount,
              uploadedCount: uploadedAssetIds.length,
              cloudUploadAttempted,
              saveSucceeded: false,
              saveErrorMessage:
                errData.error ||
                'Processed images are ready for local download below, but account history sync failed.',
            })
          );
        }
      } catch {
        if (presignedAssetIds.length > 0) {
          await cleanupPendingBatchUploads(authToken, batchIdClient);
        }
        setBatchNotice(
          buildPostBatchNotice({
            storageEnabled: capabilities.storageEnabled,
            allowHistorySync: true,
            offlineMode: false,
            isSignedIn: Boolean(firebaseUser),
            isOnline,
            cancelled: false,
            completedCount: succeededLocallyCount,
            uploadedCount: uploadedAssetIds.length,
            cloudUploadAttempted,
            saveSucceeded: false,
            saveErrorMessage:
              'Processed images are ready for local download or ZIP export below, but account history sync failed due to network error.',
          })
        );
      }
    } else {
      const capDetails =
        bounds.truncatedByOfflineCap || bounds.clampedDimensionsByOfflineCap
          ? ` Processed within offline standard bounds (up to ${bounds.maxFilesToProcess} images, ${clampedWidth}×${clampedHeight} px); Pro quota and cloud limits require online verification.`
          : '';
      const notice = buildPostBatchNotice({
        storageEnabled: capabilities.storageEnabled,
        allowHistorySync: false,
        offlineMode: decision.mode === 'offline_unverified',
        isSignedIn: Boolean(firebaseUser),
        isOnline,
        cancelled: false,
        completedCount: succeededLocallyCount,
        uploadedCount: uploadedAssetIds.length,
        cloudUploadAttempted,
        saveSucceeded: false,
        offlineCapDetails: capDetails,
      });
      if (notice) {
        setBatchNotice(notice);
      }
    }

    setIsProcessing(false);
  };

  const completedItems = useMemo(
    () => queue.filter((q) => q.status === 'completed' && q.result),
    [queue]
  );

  const selectedCompareItem = useMemo(
    () => queue.find((q) => q.id === selectedCompareId) ?? queue[0] ?? null,
    [queue, selectedCompareId]
  );

  const totalInputBytes = useMemo(
    () => completedItems.reduce((sum, item) => sum + (item.result?.originalBytes ?? 0), 0),
    [completedItems]
  );
  const totalOutputBytes = useMemo(
    () => completedItems.reduce((sum, item) => sum + (item.result?.outputBytes ?? 0), 0),
    [completedItems]
  );
  const totalSavings = useMemo(
    () => calculateCompressionSavings(totalInputBytes, totalOutputBytes),
    [totalInputBytes, totalOutputBytes]
  );

  const handleDownloadZip = async () => {
    if (completedItems.length === 0) return;
    setZipProgress(0);
    try {
      const entries = completedItems.map((item) => ({
        outputFilename: item.result!.outputFilename,
        blob: item.result!.outputBlob,
        originalFilename: item.file.name,
        originalWidth: item.result!.originalWidth,
        originalHeight: item.result!.originalHeight,
        outputWidth: item.result!.outputWidth,
        outputHeight: item.result!.outputHeight,
        originalBytes: item.result!.originalBytes,
        outputBytes: item.result!.outputBytes,
      }));
      const { blob, filename } = await buildBatchZipArchive(batchTitle, entries, (pct) =>
        setZipProgress(pct)
      );
      triggerBlobDownload(blob, filename);
    } finally {
      setTimeout(() => setZipProgress(null), 800);
    }
  };

  const currentPreset = getPresetById(selectedPresetId);

  return (
    <div className="space-y-6">
      {/* Top Workspace Summary & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h2 className="font-display text-2xl font-bold text-ink">{EN_COPY.workspace.title}</h2>
          <p className="text-sm text-ink-secondary mt-0.5">
            Max {activePlan.maxBatchSize} files per batch · Max{' '}
            {Math.round(activePlan.maxFileSizeBytes / (1024 * 1024))} MB per file · Up to{' '}
            {activePlan.maxOutputDimension.toLocaleString()} px
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={samplesLoading || isProcessing}
            onClick={() => void loadSamplePack()}
            className="inline-flex items-center justify-center gap-2 min-h-11 lg:min-h-0 px-4 py-2.5 lg:py-2 rounded-lg border border-hairline bg-surface text-xs font-semibold text-ink hover:bg-elevated disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {samplesLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImagePlus className="w-3.5 h-3.5 text-accent" />
            )}
            <span>{EN_COPY.workspace.loadSamples}</span>
          </button>

          {!firebaseUser && (
            <button
              type="button"
              onClick={() => navigate('/auth')}
              className="inline-flex items-center justify-center min-h-11 lg:min-h-0 px-4 py-2.5 lg:py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink hover:border-accent whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in to save history
            </button>
          )}
        </div>
      </div>

      {/* Sticky Mobile Action Bar when queue has files */}
      {queue.length > 0 && (
        <div className="lg:hidden sticky top-[calc(4rem+env(safe-area-inset-top))] z-10 -mx-4 px-4 py-2.5 bg-canvas/95 backdrop-blur-md border-b border-hairline flex items-center gap-2">
          {!isProcessing ? (
            <button
              type="button"
              onClick={() => void processBatch()}
              className="flex-1 min-h-11 px-4 py-2.5 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              {EN_COPY.workspace.processBatch} ({queue.length})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                cancelRequestedRef.current = true;
              }}
              className="flex-1 min-h-11 px-4 py-2.5 rounded-lg border border-danger text-danger text-sm font-semibold hover:bg-danger/10 transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancel ({processedProgress.done}/{processedProgress.total})
            </button>
          )}

          {completedItems.length > 0 && (
            <button
              type="button"
              disabled={zipProgress !== null}
              onClick={() => void handleDownloadZip()}
              aria-label="Export all processed images as ZIP"
              className="min-h-11 px-3.5 py-2.5 rounded-lg border border-hairline bg-elevated text-ink text-xs font-semibold hover:border-accent inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="w-4 h-4 text-accent" />
              <span>{zipProgress !== null ? `${zipProgress}%` : `ZIP (${completedItems.length})`}</span>
            </button>
          )}
        </div>
      )}

      {batchNotice && (
        <div
          role="status"
          className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm ${
            batchNotice.type === 'error'
              ? 'border-danger/40 bg-danger/10 text-ink'
              : 'border-hairline bg-surface text-ink'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5">
            {batchNotice.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5 sm:mt-0" />
            )}
            <span>{batchNotice.text}</span>
          </div>
          {batchNotice.type === 'error' && batchNotice.text.toLowerCase().includes('upgrade') && (
            <button
              type="button"
              onClick={() => navigate('/billing')}
              className="min-h-11 sm:min-h-0 px-4 py-2 sm:px-3 sm:py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Plans
            </button>
          )}
        </div>
      )}

      {/* Main Split: Desktop 12-col (Left Controls, Right Dropzone/Comparison/Queue).
          Mobile vertical workflow: Dropzone (1) -> Queue (2) -> Essential Output Config & Collapsible Advanced (3) -> Results & Visual Comparison (4) */}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
        {/* Controls Column */}
        <section
          aria-label="Output configuration"
          className="order-3 lg:order-1 lg:col-span-4 w-full rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-accent" />
              <h3 className="font-display text-base font-semibold text-ink">Output Specification</h3>
            </div>
            <span className="font-mono-tabular text-xs text-ink-muted">
              {targetWidth} × {targetHeight}
            </span>
          </div>

          {/* Essential Setting 1: Publishing Preset */}
          <div className="space-y-1.5">
            <label htmlFor="preset-select" className="block text-xs font-medium text-ink-secondary">
              Publishing Preset
            </label>
            <select
              id="preset-select"
              value={selectedPresetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              {PUBLISHING_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name} ({preset.width}×{preset.height} · {preset.aspectRatioLabel})
                </option>
              ))}
            </select>
            <p className="text-xs text-ink-muted">
              {currentPreset.note} Verified {currentPreset.lastVerified}.
            </p>
          </div>

          {/* Essential Setting 2: Fit vs Crop */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-ink-secondary">Framing Mode</span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-canvas border border-hairline">
              <button
                type="button"
                onClick={() => setFitMode('cover')}
                className={`min-h-11 lg:min-h-0 py-2.5 lg:py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  fitMode === 'cover'
                    ? 'bg-accent text-accent-fg'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                Crop to Fill
              </button>
              <button
                type="button"
                onClick={() => setFitMode('contain')}
                className={`min-h-11 lg:min-h-0 py-2.5 lg:py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  fitMode === 'contain'
                    ? 'bg-accent text-accent-fg'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                Fit with Padding
              </button>
            </div>
          </div>

          {/* Essential Setting 3: Output Format */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-ink-secondary">Output Format</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-canvas border border-hairline">
              {(['webp', 'jpeg', 'png'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`min-h-11 lg:min-h-0 py-2.5 lg:py-2 px-2 rounded-md text-xs font-semibold uppercase transition-colors cursor-pointer ${
                    format === fmt
                      ? 'bg-accent text-accent-fg'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {/* Mobile Collapsible Toggle for Secondary / Advanced Options */}
          <button
            type="button"
            aria-expanded={advancedOpen}
            aria-controls="workspace-advanced-settings"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="lg:hidden w-full min-h-11 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas flex items-center justify-between gap-2 text-xs font-semibold text-ink hover:border-accent cursor-pointer"
          >
            <span>
              Advanced Settings ({targetWidth}×{targetHeight}
              {format !== 'png' ? ` · ${quality}%` : ''} · Pad {paddingPx}px)
            </span>
            {advancedOpen ? (
              <ChevronUp className="w-4 h-4 text-ink-secondary shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-ink-secondary shrink-0" />
            )}
          </button>

          {/* Advanced Settings (collapsible on mobile, always expanded on desktop) */}
          <div
            id="workspace-advanced-settings"
            className={`${advancedOpen ? 'block' : 'hidden'} lg:block space-y-5 pt-1 lg:pt-0`}
          >
            <div className="space-y-1.5">
              <label htmlFor="batch-title" className="block text-xs font-medium text-ink-secondary">
                Batch Label
              </label>
              <input
                id="batch-title"
                type="text"
                value={batchTitle}
                onChange={(e) => setBatchTitle(e.target.value)}
                maxLength={80}
                className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
              />
            </div>

            {/* Custom Dimensions */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="width-input" className="block text-xs font-medium text-ink-secondary">
                  Width (px)
                </label>
                <input
                  id="width-input"
                  type="number"
                  min={16}
                  max={activePlan.maxOutputDimension}
                  value={targetWidth}
                  onChange={(e) => {
                    setSelectedPresetId('custom');
                    setTargetWidth(Number(e.target.value));
                  }}
                  className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm font-mono-tabular text-ink focus-visible:outline-2 focus-visible:outline-accent"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="height-input" className="block text-xs font-medium text-ink-secondary">
                  Height (px)
                </label>
                <input
                  id="height-input"
                  type="number"
                  min={16}
                  max={activePlan.maxOutputDimension}
                  value={targetHeight}
                  onChange={(e) => {
                    setSelectedPresetId('custom');
                    setTargetHeight(Number(e.target.value));
                  }}
                  className="w-full min-h-11 md:min-h-0 px-3 py-2.5 md:py-2 rounded-lg border border-hairline bg-canvas text-base md:text-sm font-mono-tabular text-ink focus-visible:outline-2 focus-visible:outline-accent"
                />
              </div>
            </div>

            {/* Padding */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="padding-slider" className="text-xs font-medium text-ink-secondary">
                  Canvas Margin Padding
                </label>
                <span className="font-mono-tabular text-xs text-ink">{paddingPx} px</span>
              </div>
              <input
                id="padding-slider"
                type="range"
                min={0}
                max={200}
                step={4}
                value={paddingPx}
                onChange={(e) => setPaddingPx(Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Background */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-ink-secondary">
                Canvas Background {format === 'jpeg' && backgroundColor === 'transparent' ? '(JPEG uses white)' : ''}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {BACKGROUND_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBackgroundColor(opt.value)}
                    className={`min-h-11 lg:min-h-0 px-3 py-2.5 lg:px-2.5 lg:py-1.5 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                      backgroundColor === opt.value
                        ? 'border-accent bg-elevated text-ink'
                        : 'border-hairline bg-canvas text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <label className="inline-flex items-center gap-2 min-h-11 lg:min-h-0 px-3 py-2 lg:px-2 lg:py-1 rounded-md border border-hairline bg-canvas text-xs text-ink-secondary cursor-pointer">
                  <span>Custom</span>
                  <input
                    type="color"
                    aria-label="Custom background color"
                    value={backgroundColor === 'transparent' ? '#181b23' : backgroundColor}
                    onChange={(e) => setBackgroundColor(e.target.value)}
                    className="w-6 h-6 lg:w-5 lg:h-5 border-0 bg-transparent p-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {format !== 'png' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="quality-slider" className="text-xs font-medium text-ink-secondary">
                    Compression Quality
                  </label>
                  <span className="font-mono-tabular text-xs text-ink">{quality}%</span>
                </div>
                <input
                  id="quality-slider"
                  type="range"
                  min={30}
                  max={100}
                  step={1}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>
            )}

            <label className="flex items-center justify-between gap-3 pt-2 min-h-11 lg:min-h-0 border-t border-hairline cursor-pointer">
              <span className="text-xs text-ink-secondary">
                Strip EXIF & GPS location metadata on export
              </span>
              <input
                type="checkbox"
                checked={stripMetadata}
                onChange={(e) => setStripMetadata(e.target.checked)}
                className="w-5 h-5 lg:w-4 lg:h-4 accent-amber-500 shrink-0"
              />
            </label>
          </div>

          {/* Primary Batch Action */}
          <div className="pt-2 space-y-2">
            {!isProcessing ? (
              <button
                type="button"
                disabled={queue.length === 0}
                onClick={() => void processBatch()}
                className="w-full min-h-11 py-3 px-4 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {EN_COPY.workspace.processBatch} ({queue.length})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  cancelRequestedRef.current = true;
                }}
                className="w-full min-h-11 py-3 px-4 rounded-lg border border-danger text-danger text-sm font-semibold hover:bg-danger/10 transition-colors cursor-pointer"
              >
                Cancel Processing ({processedProgress.done}/{processedProgress.total})
              </button>
            )}

            {completedItems.length > 0 && (
              <button
                type="button"
                disabled={zipProgress !== null}
                onClick={() => void handleDownloadZip()}
                className="w-full min-h-11 py-2.5 px-4 rounded-lg border border-hairline bg-elevated text-ink text-xs font-semibold hover:border-accent flex items-center justify-center gap-2 cursor-pointer"
              >
                <Archive className="w-4 h-4 text-accent" />
                <span>
                  {zipProgress !== null
                    ? `Packaging ZIP (${zipProgress}%)...`
                    : `${EN_COPY.workspace.downloadZip} (${completedItems.length})`}
                </span>
              </button>
            )}
          </div>
        </section>

        {/* Right Column on Desktop; participates in top-level flex order on Mobile via `contents lg:block` */}
        <div className="contents lg:block lg:order-2 lg:col-span-8 lg:space-y-6">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = Array.from(e.dataTransfer.files);
              void ingestFiles(dropped);
            }}
            className={`order-1 lg:order-none rounded-xl border-2 border-dashed text-center transition-colors ${
              queue.length > 0 ? 'p-4' : 'p-6 sm:p-8'
            } ${
              isDragging
                ? 'border-accent bg-accent/10'
                : 'border-hairline bg-surface hover:border-ink-muted'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                if (picked.length > 0) void ingestFiles(picked);
                e.target.value = '';
              }}
              className="sr-only"
              id="workspace-file-input"
            />
            <Upload className="w-7 h-7 mx-auto text-accent mb-3" />
            <p className="font-display text-base font-semibold text-ink">
              {EN_COPY.workspace.dropHeading}
            </p>
            <p className="text-xs text-ink-secondary mt-1">{EN_COPY.workspace.dropSubheading}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <label
                htmlFor="workspace-file-input"
                className="inline-flex items-center justify-center min-h-11 lg:min-h-0 px-4 py-2.5 lg:py-2 rounded-lg bg-elevated border border-hairline text-xs font-semibold text-ink hover:border-accent cursor-pointer"
              >
                Select Images
              </label>
              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={clearQueue}
                  className="inline-flex items-center justify-center min-h-11 lg:min-h-0 px-4 py-2.5 lg:py-2 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                >
                  {EN_COPY.workspace.clearQueue}
                </button>
              )}
            </div>
          </div>

          {/* Validation Errors */}
          {validationErrors.length > 0 && (
            <div
              role="alert"
              className="order-1 lg:order-none rounded-xl border border-danger/40 bg-danger/10 p-4 space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-danger">
                  Some files were skipped during binary validation
                </p>
                <button
                  type="button"
                  onClick={() => setValidationErrors([])}
                  aria-label="Dismiss validation errors"
                  className="w-11 h-11 lg:w-auto lg:h-auto inline-flex items-center justify-center text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ul className="text-xs text-ink-secondary space-y-1 list-disc list-inside">
                {validationErrors.map((err, idx) => (
                  <li key={`${err}-${idx}`}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Processing Progress Bar */}
          {isProcessing && (
            <div className="order-1 lg:order-none rounded-xl border border-hairline bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink">Processing batch in Web Worker...</span>
                <span className="font-mono-tabular text-ink-secondary">
                  {processedProgress.done} / {processedProgress.total}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-elevated overflow-hidden">
                <div
                  className="h-full bg-accent transition-all"
                  style={{
                    width: `${Math.round(
                      (processedProgress.done / Math.max(1, processedProgress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Batch Savings Summary Bar */}
          {completedItems.length > 0 && (
            <div className="order-4 lg:order-none rounded-xl border border-hairline bg-surface p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-ink-muted">Completed</p>
                <p className="font-mono-tabular text-base font-semibold text-ink mt-0.5">
                  {completedItems.length} / {queue.length}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Original Total</p>
                <p className="font-mono-tabular text-base font-semibold text-ink mt-0.5">
                  {formatBytes(totalInputBytes)}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Prepared Total</p>
                <p className="font-mono-tabular text-base font-semibold text-ink mt-0.5">
                  {formatBytes(totalOutputBytes)}
                </p>
              </div>
              <div>
                <p className="text-xs text-ink-muted">Net Change</p>
                <p
                  className={`font-mono-tabular text-base font-semibold mt-0.5 ${
                    totalSavings.increased ? 'text-warning' : 'text-success'
                  }`}
                >
                  {totalSavings.increased
                    ? `+${Math.abs(totalSavings.savingsPercent)}%`
                    : `-${totalSavings.savingsPercent}%`}
                </p>
              </div>
            </div>
          )}

          {/* Interactive Before / After Comparison Inspector */}
          {selectedCompareItem && selectedCompareItem.result && (
            <section
              aria-label="Before and after comparison"
              className="order-4 lg:order-none rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold text-ink truncate">
                    Visual Comparison · {selectedCompareItem.file.name}
                  </h3>
                  <p className="font-mono-tabular text-xs text-ink-secondary mt-0.5">
                    Original {selectedCompareItem.result.originalWidth}×
                    {selectedCompareItem.result.originalHeight} (
                    {formatBytes(selectedCompareItem.result.originalBytes)}) → Output{' '}
                    {selectedCompareItem.result.outputWidth}×
                    {selectedCompareItem.result.outputHeight} (
                    {formatBytes(selectedCompareItem.result.outputBytes)})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-canvas border border-hairline">
                    <button
                      type="button"
                      onClick={() => setCompareMode('side-by-side')}
                      className={`min-h-11 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap ${
                        compareMode === 'side-by-side'
                          ? 'bg-accent text-accent-fg'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      Side-by-Side
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareMode('slider')}
                      className={`min-h-11 sm:min-h-0 px-3 py-2 sm:px-2.5 sm:py-1 rounded text-xs font-medium cursor-pointer whitespace-nowrap ${
                        compareMode === 'slider'
                          ? 'bg-accent text-accent-fg'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      Split Slider
                    </button>
                  </div>

                  {compareMode === 'slider' && (
                    <div className="flex items-center gap-2 min-h-11 sm:min-h-0">
                      <label htmlFor="compare-split" className="font-mono-tabular text-xs text-ink-muted whitespace-nowrap">
                        {compareSlider}%
                      </label>
                      <input
                        id="compare-split"
                        type="range"
                        min={5}
                        max={95}
                        value={compareSlider}
                        onChange={(e) => setCompareSlider(Number(e.target.value))}
                        className="w-32 sm:w-28 accent-amber-500 cursor-pointer"
                      />
                    </div>
                  )}
                </div>
              </div>

              {compareMode === 'side-by-side' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>Original</span>
                      <span className="font-mono-tabular">
                        {selectedCompareItem.result.originalWidth}×
                        {selectedCompareItem.result.originalHeight} ·{' '}
                        {formatBytes(selectedCompareItem.result.originalBytes)}
                      </span>
                    </div>
                    <div className="h-60 rounded-lg overflow-hidden border border-hairline bg-canvas flex items-center justify-center p-2">
                      <img
                        src={selectedCompareItem.previewUrl}
                        alt={`Original ${selectedCompareItem.file.name}`}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>Prepared Output</span>
                      <span className="font-mono-tabular text-accent">
                        {selectedCompareItem.result.outputWidth}×
                        {selectedCompareItem.result.outputHeight} ·{' '}
                        {formatBytes(selectedCompareItem.result.outputBytes)}
                      </span>
                    </div>
                    <div
                      className={`h-60 rounded-lg overflow-hidden border border-hairline flex items-center justify-center p-2 ${
                        backgroundColor === 'transparent' ? 'checkerboard-bg' : 'bg-canvas'
                      }`}
                    >
                      <img
                        src={selectedCompareItem.result.outputUrl}
                        alt={`Processed ${selectedCompareItem.result.outputFilename}`}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  ref={splitContainerRef}
                  data-testid="split-comparison-surface"
                  onPointerDown={(e) => {
                    setIsDraggingSplit(true);
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateSplitFromClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (!isDraggingSplit) return;
                    updateSplitFromClientX(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    setIsDraggingSplit(false);
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  onPointerCancel={() => setIsDraggingSplit(false)}
                  className="relative h-72 sm:h-80 rounded-lg overflow-hidden border border-hairline bg-canvas select-none touch-none cursor-ew-resize"
                >
                  <img
                    src={selectedCompareItem.result.outputUrl}
                    alt={`Processed ${selectedCompareItem.result.outputFilename}`}
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - compareSlider}% 0 0)` }}
                  >
                    <img
                      src={selectedCompareItem.previewUrl}
                      alt={`Original ${selectedCompareItem.file.name}`}
                      draggable={false}
                      className="w-full h-full object-contain bg-canvas"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-accent pointer-events-none"
                    style={{ left: `${compareSlider}%` }}
                  >
                    <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-10 h-10 rounded-full bg-surface/95 border-2 border-accent shadow-md flex items-center justify-center text-accent">
                      <GripVertical className="w-4 h-4" />
                    </div>
                  </div>
                  <span className="absolute top-3 left-3 px-2 py-1 rounded bg-black/75 text-white text-xs font-medium pointer-events-none">
                    Original
                  </span>
                  <span className="absolute top-3 right-3 px-2 py-1 rounded bg-black/75 text-white text-xs font-medium pointer-events-none">
                    Prepared
                  </span>
                  <span className="sr-only">Drag horizontally on the preview to adjust split comparison</span>
                </div>
              )}
            </section>
          )}

          {/* Queue & Export List */}
          {queue.length === 0 ? (
            <div className="hidden lg:block rounded-xl border border-hairline bg-surface p-10 text-center space-y-3">
              <p className="font-display text-base font-semibold text-ink">
                No images in your batch queue yet
              </p>
              <p className="text-sm text-ink-secondary max-w-md mx-auto">
                Drag photos above, browse your device, or load the 3-photo Studio Sample Pack to test presets and ZIP export right away.
              </p>
            </div>
          ) : (
            <div className="order-2 lg:order-none rounded-xl border border-hairline bg-surface divide-y divide-hairline">
              {queue.map((item) => {
                const savings = item.result
                  ? calculateCompressionSavings(
                      item.result.originalBytes,
                      item.result.outputBytes
                    )
                  : null;
                const isSelected = selectedCompareItem?.id === item.id;

                return (
                  <div
                    key={item.id}
                    className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                      isSelected ? 'bg-elevated/50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedCompareId(item.id)}
                        aria-label={`Inspect ${item.file.name}`}
                        className="w-14 h-14 rounded-lg overflow-hidden border border-hairline bg-canvas shrink-0 cursor-pointer"
                      >
                        <img
                          src={item.result?.outputUrl ?? item.previewUrl}
                          alt={item.file.name}
                          className="w-full h-full object-cover"
                        />
                      </button>

                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-ink truncate">
                          {item.result?.outputFilename ?? item.file.name}
                        </p>
                        <p className="font-mono-tabular text-xs text-ink-secondary">
                          {item.originalWidth}×{item.originalHeight} ({formatBytes(item.file.size)})
                          {item.result && (
                            <>
                              {' '}
                              → {item.result.outputWidth}×{item.result.outputHeight} (
                              {formatBytes(item.result.outputBytes)} ·{' '}
                              <span
                                className={
                                  savings?.increased ? 'text-warning' : 'text-success'
                                }
                              >
                                {savings?.increased
                                  ? `+${Math.abs(savings.savingsPercent)}%`
                                  : `-${savings?.savingsPercent}%`}
                              </span>
                              )
                            </>
                          )}
                        </p>
                        {item.status === 'failed' && item.error && (
                          <p className="text-xs text-danger">{item.error}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {item.status === 'processing' && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-accent px-2 min-h-11 lg:min-h-0">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Processing</span>
                        </span>
                      )}

                      {item.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => void processBatch([item.id])}
                          className="inline-flex items-center justify-center gap-1.5 min-h-11 lg:min-h-0 px-3.5 py-2 lg:px-3 lg:py-1.5 rounded-lg border border-hairline text-xs font-medium text-ink hover:border-accent cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      )}

                      {item.status === 'completed' && item.result && (
                        <>
                          <button
                            type="button"
                            onClick={() => setSelectedCompareId(item.id)}
                            className="inline-flex items-center justify-center min-h-11 lg:min-h-0 px-3.5 py-2 lg:px-3 lg:py-1.5 rounded-lg border border-hairline text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                          >
                            Compare
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerBlobDownload(
                                item.result!.outputBlob,
                                item.result!.outputFilename
                              )
                            }
                            aria-label={`Download ${item.result.outputFilename}`}
                            className="inline-flex items-center justify-center gap-1.5 min-h-11 lg:min-h-0 px-3.5 py-2 lg:px-3 lg:py-1.5 rounded-lg bg-elevated border border-hairline text-xs font-semibold text-ink hover:border-accent cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => removeQueueItem(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                        className="w-11 h-11 lg:w-auto lg:h-auto inline-flex items-center justify-center p-2 rounded-lg text-ink-muted hover:text-danger hover:bg-elevated cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
