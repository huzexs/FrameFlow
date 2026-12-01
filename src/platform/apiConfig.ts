export interface ApiConfigState {
  mode: 'same-origin' | 'external';
  baseUrl: string | null;
}

const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLocalDevelopmentHostname(hostname: string): boolean {
  return LOCAL_DEV_HOSTS.has(hostname.toLowerCase());
}

/**
 * Normalizes and validates an optional VITE_API_BASE_URL value.
 * - Blank/unset resolves to `{ mode: 'same-origin', baseUrl: null }`.
 * - Non-empty URLs must be valid http/https URLs without credentials, query strings, or hashes.
 * - HTTPS is required for all non-local hostnames.
 */
export function validateAndNormalizeApiBaseUrl(rawValue?: string | null): ApiConfigState {
  const trimmed = (rawValue ?? '').trim();
  if (!trimmed) {
    return {
      mode: 'same-origin',
      baseUrl: null,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid VITE_API_BASE_URL "${trimmed}". Expected an absolute URL such as https://api.frameflow.app or blank for same-origin.`
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(
      `Unsupported protocol "${parsed.protocol}" in VITE_API_BASE_URL. Only https: (or http: for localhost development) is permitted.`
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error('VITE_API_BASE_URL must not contain embedded credentials.');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('VITE_API_BASE_URL must not contain query parameters or URL fragments.');
  }

  if (parsed.protocol === 'http:' && !isLocalDevelopmentHostname(parsed.hostname)) {
    throw new Error(
      `Insecure HTTP endpoint "${parsed.origin}" is not allowed for non-local VITE_API_BASE_URL. Use HTTPS.`
    );
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  const normalizedBase = `${parsed.origin}${normalizedPath === '/' ? '' : normalizedPath}`;

  return {
    mode: 'external',
    baseUrl: normalizedBase,
  };
}

/**
 * Resolves an API endpoint path against the validated API base configuration.
 * Prevents double slashes and duplicated `/api` path segments when a base URL already includes `/api`.
 */
export function resolveApiUrl(endpoint: string, config: ApiConfigState): string {
  const cleanedEndpoint = endpoint.trim();
  if (!cleanedEndpoint) {
    throw new Error('API endpoint path cannot be empty.');
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanedEndpoint)) {
    throw new Error(
      `API client only accepts relative endpoint paths (received "${cleanedEndpoint}").`
    );
  }

  const normalizedPath = `/${cleanedEndpoint.replace(/^\/+/, '').replace(/\/{2,}/g, '/')}`;

  if (config.mode === 'same-origin' || !config.baseUrl) {
    return normalizedPath;
  }

  const parsedBase = new URL(config.baseUrl);
  const basePath = parsedBase.pathname.replace(/\/+$/, '');

  // Prevent accidental /api/api/... duplication if VITE_API_BASE_URL already ends with /api
  if (
    basePath.toLowerCase().endsWith('/api') &&
    (normalizedPath === '/api' || normalizedPath.startsWith('/api/'))
  ) {
    const suffix = normalizedPath.slice('/api'.length);
    return `${parsedBase.origin}${basePath}${suffix}`;
  }

  return `${parsedBase.origin}${basePath}${normalizedPath}`;
}
