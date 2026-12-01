import {
  type ApiConfigState,
  resolveApiUrl,
  validateAndNormalizeApiBaseUrl,
} from './apiConfig';

let cachedApiConfig: ApiConfigState | null = null;

function readViteApiBaseUrl(): string | undefined {
  const meta = import.meta as unknown as {
    env?: Record<string, string | undefined>;
  };
  return meta?.env?.VITE_API_BASE_URL;
}

/**
 * Validates and initializes the centralized API configuration at startup.
 * Throws immediately if VITE_API_BASE_URL is malformed or non-HTTPS for a non-local endpoint.
 */
export function initializeApiClient(rawOverride?: string): ApiConfigState {
  const rawValue = rawOverride !== undefined ? rawOverride : readViteApiBaseUrl();
  cachedApiConfig = validateAndNormalizeApiBaseUrl(rawValue);
  return cachedApiConfig;
}

export function getApiConfig(): ApiConfigState {
  if (!cachedApiConfig) {
    return initializeApiClient();
  }
  return cachedApiConfig;
}

export function resetApiClientForTests(): void {
  cachedApiConfig = null;
}

export function apiUrl(endpoint: string): string {
  return resolveApiUrl(endpoint, getApiConfig());
}

/**
 * Centralized API fetch helper that preserves standard RequestInit semantics,
 * Authorization headers, HTTP methods, request bodies, and response/error handling.
 */
export function apiFetch(endpoint: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(endpoint), init);
}
