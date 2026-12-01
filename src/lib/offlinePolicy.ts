import { PRICING_CONFIG, type PlanDefinition } from '../config/plans';

export type QuotaPreflightMode =
  | 'guest_local'
  | 'online_verified'
  | 'online_rejected'
  | 'online_auth_error'
  | 'offline_unverified';

export interface QuotaCheckHttpResult {
  ok: boolean;
  status: number;
  data?: {
    allowed?: boolean;
    reason?: string;
    error?: string;
  };
}

export interface QuotaPreflightDecision {
  mode: QuotaPreflightMode;
  canProcess: boolean;
  allowCloudUpload: boolean;
  allowHistorySync: boolean;
  enforceFreeLocalCap: boolean;
  notice: { type: 'info' | 'error'; text: string } | null;
}

export interface OfflineBoundsResult {
  effectiveWidth: number;
  effectiveHeight: number;
  maxFilesToProcess: number;
  truncatedByOfflineCap: boolean;
  clampedDimensionsByOfflineCap: boolean;
}

export function clampDimensionsToPlan(
  requestedWidth: number,
  requestedHeight: number,
  maxDimension: number
): { width: number; height: number } {
  const safeMax = Math.max(16, maxDimension);
  const width = Math.max(16, Math.min(safeMax, Math.round(requestedWidth || 1080)));
  const height = Math.max(16, Math.min(safeMax, Math.round(requestedHeight || 1080)));
  return { width, height };
}

export async function evaluateQuotaPreflight(params: {
  isSignedIn: boolean;
  isOnline: boolean;
  getToken: () => Promise<string | null>;
  fetchQuota: (token: string) => Promise<QuotaCheckHttpResult>;
}): Promise<{ decision: QuotaPreflightDecision; authToken: string | null }> {
  if (!params.isSignedIn) {
    return {
      authToken: null,
      decision: {
        mode: 'guest_local',
        canProcess: true,
        allowCloudUpload: false,
        allowHistorySync: false,
        enforceFreeLocalCap: true,
        notice: null,
      },
    };
  }

  if (!params.isOnline) {
    return {
      authToken: null,
      decision: {
        mode: 'offline_unverified',
        canProcess: true,
        allowCloudUpload: false,
        allowHistorySync: false,
        enforceFreeLocalCap: true,
        notice: {
          type: 'info',
          text: 'Offline mode: quota verification, cloud uploads, and account history sync are unavailable. Images are processed locally on your device.',
        },
      },
    };
  }

  let token: string | null = null;
  try {
    token = await params.getToken();
  } catch {
    return {
      authToken: null,
      decision: {
        mode: 'offline_unverified',
        canProcess: true,
        allowCloudUpload: false,
        allowHistorySync: false,
        enforceFreeLocalCap: true,
        notice: {
          type: 'info',
          text: 'Unable to reach authentication service. Quota verification, cloud uploads, and history sync are paused; images will process locally.',
        },
      },
    };
  }

  if (!token) {
    return {
      authToken: null,
      decision: {
        mode: 'offline_unverified',
        canProcess: true,
        allowCloudUpload: false,
        allowHistorySync: false,
        enforceFreeLocalCap: true,
        notice: {
          type: 'info',
          text: 'Account session could not be verified. Cloud uploads and history sync are paused; images will process locally.',
        },
      },
    };
  }

  try {
    const res = await params.fetchQuota(token);

    if (res.status === 401) {
      return {
        authToken: null,
        decision: {
          mode: 'online_auth_error',
          canProcess: false,
          allowCloudUpload: false,
          allowHistorySync: false,
          enforceFreeLocalCap: true,
          notice: {
            type: 'error',
            text:
              res.data?.error ||
              'Your sign-in session expired. Please sign in again to verify your monthly quota.',
          },
        },
      };
    }

    if (res.status >= 500) {
      return {
        authToken: null,
        decision: {
          mode: 'offline_unverified',
          canProcess: true,
          allowCloudUpload: false,
          allowHistorySync: false,
          enforceFreeLocalCap: true,
          notice: {
            type: 'info',
            text: 'Quota server temporarily unreachable. Cloud uploads and history sync are unavailable; images will process locally within standard limits.',
          },
        },
      };
    }

    if (!res.ok || !res.data?.allowed) {
      return {
        authToken: token,
        decision: {
          mode: 'online_rejected',
          canProcess: false,
          allowCloudUpload: false,
          allowHistorySync: false,
          enforceFreeLocalCap: false,
          notice: {
            type: 'error',
            text:
              res.data?.reason ||
              res.data?.error ||
              'Monthly image allowance reached. Upgrade to Pro for higher limits.',
          },
        },
      };
    }

    return {
      authToken: token,
      decision: {
        mode: 'online_verified',
        canProcess: true,
        allowCloudUpload: true,
        allowHistorySync: true,
        enforceFreeLocalCap: false,
        notice: null,
      },
    };
  } catch {
    return {
      authToken: null,
      decision: {
        mode: 'offline_unverified',
        canProcess: true,
        allowCloudUpload: false,
        allowHistorySync: false,
        enforceFreeLocalCap: true,
        notice: {
          type: 'info',
          text: 'Network unreachable: monthly quota check, cloud uploads, and history sync are unavailable. Processing locally on your device.',
        },
      },
    };
  }
}

export function resolveEffectiveBatchBounds(params: {
  activePlan: PlanDefinition;
  enforceFreeLocalCap: boolean;
  requestedWidth: number;
  requestedHeight: number;
  targetCount: number;
}): OfflineBoundsResult {
  const freePlan = PRICING_CONFIG.plans.free;
  const maxDimension = params.enforceFreeLocalCap
    ? Math.min(params.activePlan.maxOutputDimension, freePlan.maxOutputDimension)
    : params.activePlan.maxOutputDimension;

  const maxBatch = params.enforceFreeLocalCap
    ? Math.min(params.activePlan.maxBatchSize, freePlan.maxBatchSize)
    : params.activePlan.maxBatchSize;

  const clamped = clampDimensionsToPlan(
    params.requestedWidth,
    params.requestedHeight,
    maxDimension
  );

  const clampedFromPlan = clampDimensionsToPlan(
    params.requestedWidth,
    params.requestedHeight,
    params.activePlan.maxOutputDimension
  );

  return {
    effectiveWidth: clamped.width,
    effectiveHeight: clamped.height,
    maxFilesToProcess: Math.min(params.targetCount, maxBatch),
    truncatedByOfflineCap: params.targetCount > maxBatch,
    clampedDimensionsByOfflineCap:
      params.enforceFreeLocalCap &&
      (clamped.width < clampedFromPlan.width || clamped.height < clampedFromPlan.height),
  };
}
