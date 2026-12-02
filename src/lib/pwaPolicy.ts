import { validateAndNormalizeApiBaseUrl } from '../platform/apiConfig.ts';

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

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesExternalApiBaseUrl(
  parsedUrl: URL,
  currentOrigin: string,
  apiBaseUrl?: string | null
): boolean {
  const trimmed = (apiBaseUrl ?? '').trim();
  if (!trimmed) {
    return false;
  }

  let parsedBase: URL;
  try {
    const config = validateAndNormalizeApiBaseUrl(trimmed);
    if (config.mode !== 'external' || !config.baseUrl) {
      return false;
    }
    parsedBase = new URL(config.baseUrl);
  } catch {
    return false;
  }

  if (parsedUrl.origin !== parsedBase.origin) {
    return false;
  }

  const basePath = parsedBase.pathname.replace(/\/+$/, '');
  if (!basePath) {
    // Dedicated external API origin: exclude all endpoints on that origin from caching,
    // while avoiding blocking non-API static paths if apiBaseUrl equals currentOrigin.
    return parsedBase.origin !== currentOrigin;
  }

  return parsedUrl.pathname === basePath || parsedUrl.pathname.startsWith(`${basePath}/`);
}

/**
 * Builds a serializable RegExp for Workbox runtimeCaching so any separate
 * VITE_API_BASE_URL origin (and optional base path) is always NetworkOnly.
 */
export function buildExternalApiUrlPattern(
  apiBaseUrl?: string | null,
  currentOrigin?: string | null
): RegExp | null {
  const config = validateAndNormalizeApiBaseUrl(apiBaseUrl);
  if (config.mode !== 'external' || !config.baseUrl) {
    return null;
  }

  const parsedBase = new URL(config.baseUrl);
  const basePath = parsedBase.pathname.replace(/\/+$/, '');
  if (!basePath && currentOrigin) {
    try {
      if (parsedBase.origin === new URL(currentOrigin).origin) {
        return null;
      }
    } catch {
      // ignore invalid optional currentOrigin
    }
  }

  const escapedOrigin = escapeRegexLiteral(parsedBase.origin);
  const escapedPath = basePath ? escapeRegexLiteral(basePath) : '';

  return new RegExp(`^${escapedOrigin}${escapedPath}(?:/|\\?|#|$)`, 'i');
}

/**
 * Pure cache-security classifier used in unit tests and policy checks to verify
 * sensitive endpoints and private storage URLs are strictly excluded from caching.
 */
export function isForbiddenCacheUrl(
  rawUrl: string,
  currentOrigin: string,
  apiBaseUrl?: string | null
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, currentOrigin);
  } catch {
    return true;
  }

  if (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/')) {
    return true;
  }

  if (parsed.origin === currentOrigin && parsed.pathname.startsWith('/__/')) {
    return true;
  }

  if (matchesExternalApiBaseUrl(parsed, currentOrigin, apiBaseUrl)) {
    return true;
  }

  return FORBIDDEN_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname));
}

export function isCacheableSampleAssetPath(pathname: string): boolean {
  return pathname.startsWith('/src/assets/images/');
}
