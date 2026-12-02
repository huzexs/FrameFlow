export interface PostBatchNoticeParams {
  storageEnabled: boolean;
  allowHistorySync: boolean;
  offlineMode: boolean;
  isSignedIn: boolean;
  isOnline: boolean;
  cancelled: boolean;
  completedCount: number;
  uploadedCount: number;
  cloudUploadAttempted: boolean;
  saveSucceeded: boolean;
  saveErrorMessage?: string | null;
  offlineCapDetails?: string;
}

export interface WorkspaceBatchNotice {
  type: 'info' | 'error';
  text: string;
}

export function buildPostBatchNotice(
  params: PostBatchNoticeParams
): WorkspaceBatchNotice | null {
  if (params.cancelled) {
    return {
      type: 'info',
      text:
        params.uploadedCount > 0
          ? 'Batch processing cancelled. Uncommitted cloud uploads were queued for cleanup.'
          : 'Batch processing cancelled.',
    };
  }

  if (params.allowHistorySync) {
    if (params.saveSucceeded) {
      if (params.completedCount === 0) {
        return {
          type: 'error',
          text: 'All files failed during processing. Review item errors below.',
        };
      }

      if (!params.storageEnabled) {
        return {
          type: 'info',
          text: 'Batch processed and usage logged to your account. Download files or ZIP archive below.',
        };
      }

      if (params.uploadedCount === params.completedCount) {
        return {
          type: 'info',
          text: `Batch processed and saved ${params.uploadedCount} file(s) to your cloud history.`,
        };
      }

      if (params.uploadedCount > 0) {
        const failedCloudCount = params.completedCount - params.uploadedCount;
        return {
          type: 'error',
          text: `Saved ${params.uploadedCount} of ${params.completedCount} file(s) to cloud history; ${failedCloudCount} cloud upload(s) failed. All processed files remain available for local download or ZIP export below.`,
        };
      }

      return {
        type: 'error',
        text: params.cloudUploadAttempted
          ? 'Processed files are ready for local download or ZIP export below, but cloud file uploads failed so files were not saved to cloud storage.'
          : 'Batch processed locally and metadata logged, without cloud file storage. Download files or ZIP archive below.',
      };
    }

    return {
      type: 'error',
      text:
        params.saveErrorMessage ||
        'Processed images are ready for local download or ZIP export below, but cloud history save failed.',
    };
  }

  if (params.offlineMode && params.completedCount > 0) {
    return {
      type: 'info',
      text: `Processed ${params.completedCount} image(s) locally and ready for device download or ZIP export. Online quota verification, cloud uploads, and history sync are unavailable offline.${params.offlineCapDetails ?? ''}`,
    };
  }

  if (!params.isSignedIn && params.completedCount > 0) {
    return {
      type: 'info',
      text: params.isOnline
        ? 'Batch processed in local workspace. Sign in to save batch history and track monthly usage.'
        : 'Batch processed locally in offline guest mode. Download files or ZIP archive below.',
    };
  }

  return null;
}
