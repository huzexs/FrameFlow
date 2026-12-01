export {
  detectPlatformRuntime,
  getRegisteredPlatformState,
  getRuntimeCapabilities,
  registerPlatformAdapters,
  resetPlatformAdaptersForTests,
  type PlatformAdapterOverrides,
  type PlatformRuntime,
  type RuntimeCapabilities,
  type RuntimeDetectionInput,
} from './runtime';

export {
  isLocalDevelopmentHostname,
  resolveApiUrl,
  validateAndNormalizeApiBaseUrl,
  type ApiConfigState,
} from './apiConfig';

export {
  apiFetch,
  apiUrl,
  getApiConfig,
  initializeApiClient,
  resetApiClientForTests,
} from './apiClient';

export {
  firebaseWebAuthAdapter,
  getAuthAdapter,
  type AuthAdapter,
  type AuthSessionUser,
} from './authAdapter';

export {
  canBrowserShareFiles,
  downloadRemotePlatformUrl,
  getFileExportAdapter,
  normalizeExportBlob,
  savePlatformFile,
  sharePlatformFile,
  webFileExportAdapter,
  type ExportFileRequest,
  type ExportFileResult,
  type FileExportAdapter,
  type ShareFileResult,
  type WebShareCapabilityInput,
} from './fileExportAdapter';

export {
  getExternalNavigationAdapter,
  openExternalPlatformUrl,
  validateExternalNavigationUrl,
  webExternalNavigationAdapter,
  type ExternalNavigationAdapter,
  type ExternalNavigationOptions,
  type ExternalNavigationResult,
} from './navigationAdapter';
