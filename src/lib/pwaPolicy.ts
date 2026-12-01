export interface InstallPlatformInput {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  displayModeStandalone: boolean;
  navigatorStandalone?: boolean;
}

export interface InstallPlatformState {
  isInstalled: boolean;
  isIOS: boolean;
  isIOSSafari: boolean;
}

export function detectInstallPlatform(input: InstallPlatformInput): InstallPlatformState {
  const isInstalled =
    Boolean(input.displayModeStandalone) || input.navigatorStandalone === true;

  const ua = (input.userAgent || '').toLowerCase();
  const isClassicIOS = /iphone|ipad|ipod/.test(ua);
  const isIPadOSDesktopMode =
    (input.platform || '') === 'MacIntel' && (input.maxTouchPoints ?? 0) > 1;
  const isIOS = isClassicIOS || isIPadOSDesktopMode;

  // Exclude non-Safari iOS wrappers (Chrome CriOS, Firefox FxiOS, Edge EdgiOS) for messaging accuracy
  const isIOSSafari =
    isIOS && !/crios|fxios|edgios|opios/.test(ua) && /safari/.test(ua);

  return {
    isInstalled,
    isIOS,
    isIOSSafari,
  };
}

export interface UpdatePromptDecisionInput {
  needRefresh: boolean;
  isProcessingBatch: boolean;
  dismissedForSession: boolean;
}

export interface UpdatePromptDecision {
  shouldAutoReload: false;
  showPrompt: boolean;
  deferredReason: 'processing_active' | 'dismissed' | null;
}

export function evaluateServiceWorkerUpdatePrompt(
  input: UpdatePromptDecisionInput
): UpdatePromptDecision {
  if (!input.needRefresh) {
    return {
      shouldAutoReload: false,
      showPrompt: false,
      deferredReason: null,
    };
  }
  if (input.isProcessingBatch) {
    return {
      shouldAutoReload: false,
      showPrompt: false,
      deferredReason: 'processing_active',
    };
  }
  if (input.dismissedForSession) {
    return {
      shouldAutoReload: false,
      showPrompt: false,
      deferredReason: 'dismissed',
    };
  }
  return {
    shouldAutoReload: false,
    showPrompt: true,
    deferredReason: null,
  };
}

const FORBIDDEN_HOST_PATTERNS = [
  /identitytoolkit\.googleapis\.com$/i,
  /securetoken\.googleapis\.com$/i,
  /firebaseinstallations\.googleapis\.com$/i,
  /firestore\.googleapis\.com$/i,
  /www\.googleapis\.com$/i,
  /accounts\.google\.com$/i,
  /\.firebaseapp\.com$/i,
  /(^|\.)stripe\.com$/i,
  /(^|\.)paystack\.co$/i,
  /\.r2\.cloudflarestorage\.com$/i,
  /\.amazonaws\.com$/i,
];

/**
 * Pure cache-security classifier used in unit tests and policy checks to verify
 * sensitive endpoints and private storage URLs are strictly excluded from caching.
 */
export function isForbiddenCacheUrl(rawUrl: string, currentOrigin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, currentOrigin);
  } catch {
    return true;
  }

  if (parsed.origin === currentOrigin) {
    if (parsed.pathname.startsWith('/api/') || parsed.pathname === '/api') {
      return true;
    }
    if (parsed.pathname.startsWith('/__/')) {
      return true;
    }
    return false;
  }

  return FORBIDDEN_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname));
}

export function isCacheableSampleAssetPath(pathname: string): boolean {
  return pathname.startsWith('/src/assets/images/');
}
