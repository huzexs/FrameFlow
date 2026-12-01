import { isLocalDevelopmentHostname } from './apiConfig';
import { getRegisteredPlatformState } from './runtime';

export interface ExternalNavigationOptions {
  target?: 'same-tab' | 'external-browser';
}

export interface ExternalNavigationResult {
  opened: boolean;
  method: 'window-location' | 'native-browser';
  url: string;
}

export interface ExternalNavigationAdapter {
  readonly id: string;
  readonly isNativeAdapter: boolean;
  openExternalUrl: (
    url: string,
    options?: ExternalNavigationOptions
  ) => Promise<ExternalNavigationResult>;
}

/**
 * Validates that an external navigation URL uses HTTPS (or HTTP solely on localhost).
 * Blocks javascript:, data:, file:, and malformed URLs.
 */
export function validateExternalNavigationUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('External navigation URL cannot be empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid external navigation URL "${trimmed}".`);
  }

  if (parsed.protocol === 'https:') {
    return parsed.toString();
  }

  if (parsed.protocol === 'http:' && isLocalDevelopmentHostname(parsed.hostname)) {
    return parsed.toString();
  }

  throw new Error(
    `Unsafe external navigation protocol "${parsed.protocol}". External redirects require HTTPS.`
  );
}

export const webExternalNavigationAdapter: ExternalNavigationAdapter = {
  id: 'web-external-navigation',
  isNativeAdapter: false,

  async openExternalUrl(url, _options) {
    const safeUrl = validateExternalNavigationUrl(url);
    window.location.assign(safeUrl);
    return {
      opened: true,
      method: 'window-location',
      url: safeUrl,
    };
  },
};

export function getExternalNavigationAdapter(): ExternalNavigationAdapter {
  const registered = getRegisteredPlatformState().navigation as ExternalNavigationAdapter | null;
  return registered ?? webExternalNavigationAdapter;
}

export function openExternalPlatformUrl(
  url: string,
  options?: ExternalNavigationOptions
): Promise<ExternalNavigationResult> {
  return getExternalNavigationAdapter().openExternalUrl(url, options);
}
