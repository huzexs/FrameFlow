import { triggerBlobDownload } from '../lib/zipExport';
import { validateExternalNavigationUrl } from './navigationAdapter';
import { getRegisteredPlatformState } from './runtime';

export interface ExportFileRequest {
  blob: Blob;
  filename: string;
  mimeType?: string;
  shareTitle?: string;
  shareText?: string;
  fallbackToDownload?: boolean;
}

export interface ExportFileResult {
  ok: boolean;
  method: 'browser-download' | 'native-filesystem';
  filename: string;
  mimeType: string;
  bytes: number;
}

export interface ShareFileResult {
  ok: boolean;
  method: 'web-share' | 'native-share' | 'browser-download-fallback' | 'unsupported' | 'cancelled';
  filename: string;
  reason?: string;
}

export interface FileExportAdapter {
  readonly id: string;
  readonly isNativeAdapter: boolean;
  canShareFiles: (sampleMime?: string) => boolean;
  saveFile: (request: ExportFileRequest) => Promise<ExportFileResult>;
  shareFile: (request: ExportFileRequest) => Promise<ShareFileResult>;
  downloadRemoteUrl: (url: string, filename?: string) => Promise<void>;
}

export interface WebShareCapabilityInput {
  hasShare: boolean;
  canShare?: (data: { files?: File[] }) => boolean;
  FileConstructor?: typeof File;
  sampleMime?: string;
}

/**
 * Pure capability check verifying whether the current environment supports
 * sharing File payloads via Web Share API Level 2.
 */
export function canBrowserShareFiles(input: WebShareCapabilityInput): boolean {
  if (!input.hasShare || typeof input.canShare !== 'function') {
    return false;
  }
  if (typeof input.FileConstructor !== 'function') {
    return false;
  }
  try {
    const probe = new input.FileConstructor(['frameflow'], 'probe.jpg', {
      type: input.sampleMime || 'image/jpeg',
    });
    return Boolean(input.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

export function normalizeExportBlob(blob: Blob, mimeType?: string): { blob: Blob; mimeType: string } {
  const resolvedMime = mimeType || blob.type || 'application/octet-stream';
  if (blob.type === resolvedMime) {
    return { blob, mimeType: resolvedMime };
  }
  return {
    blob: new Blob([blob], { type: resolvedMime }),
    mimeType: resolvedMime,
  };
}

export const webFileExportAdapter: FileExportAdapter = {
  id: 'web-file-export',
  isNativeAdapter: false,

  canShareFiles(sampleMime = 'image/jpeg') {
    if (typeof navigator === 'undefined' || typeof File === 'undefined') {
      return false;
    }
    return canBrowserShareFiles({
      hasShare: typeof navigator.share === 'function',
      canShare:
        typeof navigator.canShare === 'function'
          ? (data) => navigator.canShare(data)
          : undefined,
      FileConstructor: File,
      sampleMime,
    });
  },

  async saveFile(request) {
    const { blob, mimeType } = normalizeExportBlob(request.blob, request.mimeType);
    triggerBlobDownload(blob, request.filename);
    return {
      ok: true,
      method: 'browser-download',
      filename: request.filename,
      mimeType,
      bytes: blob.size,
    };
  },

  async shareFile(request) {
    const { blob, mimeType } = normalizeExportBlob(request.blob, request.mimeType);
    const canShare = this.canShareFiles(mimeType);

    if (!canShare || typeof navigator === 'undefined' || typeof File === 'undefined') {
      if (request.fallbackToDownload) {
        triggerBlobDownload(blob, request.filename);
        return {
          ok: true,
          method: 'browser-download-fallback',
          filename: request.filename,
          reason: 'File sharing is unavailable in this browser; downloaded file instead.',
        };
      }
      return {
        ok: false,
        method: 'unsupported',
        filename: request.filename,
        reason: 'File sharing via Web Share API is not supported in this browser.',
      };
    }

    const file = new File([blob], request.filename, { type: mimeType });
    if (!navigator.canShare({ files: [file] })) {
      if (request.fallbackToDownload) {
        triggerBlobDownload(blob, request.filename);
        return {
          ok: true,
          method: 'browser-download-fallback',
          filename: request.filename,
          reason: 'Browser declined sharing this file type; downloaded file instead.',
        };
      }
      return {
        ok: false,
        method: 'unsupported',
        filename: request.filename,
        reason: 'This browser does not support sharing this file format.',
      };
    }

    try {
      await navigator.share({
        title: request.shareTitle ?? request.filename,
        text: request.shareText,
        files: [file],
      });
      return {
        ok: true,
        method: 'web-share',
        filename: request.filename,
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return {
          ok: false,
          method: 'cancelled',
          filename: request.filename,
          reason: 'Sharing cancelled by user.',
        };
      }
      if (request.fallbackToDownload) {
        triggerBlobDownload(blob, request.filename);
        return {
          ok: true,
          method: 'browser-download-fallback',
          filename: request.filename,
          reason: 'Sharing failed; downloaded file instead.',
        };
      }
      return {
        ok: false,
        method: 'unsupported',
        filename: request.filename,
        reason: error instanceof Error ? error.message : 'Unable to share file.',
      };
    }
  },

  async downloadRemoteUrl(url, filename) {
    const safeUrl = validateExternalNavigationUrl(url);
    const link = document.createElement('a');
    link.href = safeUrl;
    if (filename) {
      link.download = filename;
    }
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },
};

export function getFileExportAdapter(): FileExportAdapter {
  const registered = getRegisteredPlatformState().fileExport as FileExportAdapter | null;
  return registered ?? webFileExportAdapter;
}

export function savePlatformFile(request: ExportFileRequest): Promise<ExportFileResult> {
  return getFileExportAdapter().saveFile(request);
}

export function sharePlatformFile(request: ExportFileRequest): Promise<ShareFileResult> {
  return getFileExportAdapter().shareFile(request);
}

export function downloadRemotePlatformUrl(url: string, filename?: string): Promise<void> {
  return getFileExportAdapter().downloadRemoteUrl(url, filename);
}
