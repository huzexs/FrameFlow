export type PlatformRuntime =
  | 'web'
  | 'pwa'
  | 'capacitor-android'
  | 'capacitor-ios';

export interface RuntimeCapabilities {
  runtime: PlatformRuntime;
  isNative: boolean;
  isInstalledPwa: boolean;
  supportsWebWorker: boolean;
  supportsOffscreenCanvas: boolean;
  supportsWebShareFiles: boolean;
  supportsPwaInstallPrompt: boolean;
  supportsPopupAuth: boolean;
  supportsExternalBrowserRedirect: boolean;
}

export interface RuntimeDetectionInput {
  registeredRuntime?: PlatformRuntime | null;
  displayModeStandalone?: boolean;
  navigatorStandalone?: boolean;
  hasWorker?: boolean;
  hasOffscreenCanvas?: boolean;
  hasWebShareFiles?: boolean;
  hasBeforeInstallPromptSupport?: boolean;
  hasNativeAuthAdapter?: boolean;
  hasNativeNavigationAdapter?: boolean;
}

export function detectPlatformRuntime(input: RuntimeDetectionInput): RuntimeCapabilities {
  const isInstalledPwa =
    Boolean(input.displayModeStandalone) || input.navigatorStandalone === true;

  let runtime: PlatformRuntime = isInstalledPwa ? 'pwa' : 'web';
  if (
    input.registeredRuntime === 'capacitor-android' ||
    input.registeredRuntime === 'capacitor-ios' ||
    input.registeredRuntime === 'pwa' ||
    input.registeredRuntime === 'web'
  ) {
    runtime = input.registeredRuntime;
  }

  const isNative = runtime === 'capacitor-android' || runtime === 'capacitor-ios';

  return {
    runtime,
    isNative,
    isInstalledPwa: !isNative && (runtime === 'pwa' || isInstalledPwa),
    supportsWebWorker: Boolean(input.hasWorker),
    supportsOffscreenCanvas: Boolean(input.hasOffscreenCanvas),
    supportsWebShareFiles: Boolean(input.hasWebShareFiles),
    supportsPwaInstallPrompt: !isNative && Boolean(input.hasBeforeInstallPromptSupport),
    // WebView popup OAuth is unsupported on native wrappers; native runtimes require a registered native auth adapter
    supportsPopupAuth: !isNative,
    supportsExternalBrowserRedirect: !isNative || Boolean(input.hasNativeNavigationAdapter),
  };
}

export interface PlatformAdapterOverrides<
  TAuth = unknown,
  TFileExport = unknown,
  TNavigation = unknown,
> {
  runtime?: PlatformRuntime;
  auth?: TAuth;
  fileExport?: TFileExport;
  navigation?: TNavigation;
}

interface RegistryState {
  runtime: PlatformRuntime | null;
  auth: unknown | null;
  fileExport: unknown | null;
  navigation: unknown | null;
}

const registryState: RegistryState = {
  runtime: null,
  auth: null,
  fileExport: null,
  navigation: null,
};

export function registerPlatformAdapters(
  overrides: PlatformAdapterOverrides
): void {
  if (overrides.runtime !== undefined) {
    registryState.runtime = overrides.runtime;
  }
  if (overrides.auth !== undefined) {
    registryState.auth = overrides.auth;
  }
  if (overrides.fileExport !== undefined) {
    registryState.fileExport = overrides.fileExport;
  }
  if (overrides.navigation !== undefined) {
    registryState.navigation = overrides.navigation;
  }
}

export function getRegisteredPlatformState(): Readonly<RegistryState> {
  return registryState;
}

export function resetPlatformAdaptersForTests(): void {
  registryState.runtime = null;
  registryState.auth = null;
  registryState.fileExport = null;
  registryState.navigation = null;
}

export function getRuntimeCapabilities(): RuntimeCapabilities {
  const hasWindow = typeof window !== 'undefined';
  const hasNavigator = typeof navigator !== 'undefined';

  const displayModeStandalone =
    hasWindow &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;

  const navigatorStandalone =
    hasNavigator &&
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const hasWebShareFiles =
    hasNavigator &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  return detectPlatformRuntime({
    registeredRuntime: registryState.runtime,
    displayModeStandalone,
    navigatorStandalone,
    hasWorker: typeof Worker !== 'undefined',
    hasOffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    hasWebShareFiles,
    hasBeforeInstallPromptSupport: hasWindow && 'BeforeInstallPromptEvent' in window,
    hasNativeAuthAdapter: registryState.auth !== null,
    hasNativeNavigationAdapter: registryState.navigation !== null,
  });
}
