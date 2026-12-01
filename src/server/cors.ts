import type { NextFunction, Request, Response } from 'express';

const ALLOWED_METHODS = 'GET, POST, PATCH, PUT, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type';

/**
 * Normalizes an origin string preserving scheme + host + optional port.
 * Uses protocol + host instead of URL.origin so custom Capacitor schemes
 * such as `capacitor://localhost` do not collapse to `"null"`.
 */
export function normalizeOrigin(rawOrigin: string): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed === '*') {
    throw new Error('Wildcard or empty origin is not allowed in CORS configuration.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid CORS origin "${trimmed}".`);
  }

  if (!parsed.protocol || !parsed.host) {
    throw new Error(`CORS origin "${trimmed}" must include scheme and host.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error(`CORS origin "${trimmed}" must not contain credentials.`);
  }

  if (
    (parsed.pathname && parsed.pathname !== '/') ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      `CORS origin "${trimmed}" must not include path, query string, or fragment.`
    );
  }

  const protocol = parsed.protocol.toLowerCase();
  const host = parsed.host.toLowerCase();
  if (protocol !== 'https:' && protocol !== 'http:' && protocol !== 'capacitor:') {
    throw new Error(
      `Unsupported scheme "${protocol}" in CORS_ALLOWED_ORIGINS. Allowed schemes: https:, http:, capacitor:.`
    );
  }

  return `${protocol}//${host}`;
}

export function parseAllowedOrigins(rawValue?: string | null): string[] {
  const trimmed = (rawValue ?? '').trim();
  if (!trimmed) {
    return [];
  }

  const entries = trimmed
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const normalized = new Set<string>();
  for (const entry of entries) {
    normalized.add(normalizeOrigin(entry));
  }
  return Array.from(normalized);
}

export interface CorsEvaluationInput {
  requestOrigin?: string;
  requestProtocol?: string;
  requestHost?: string;
  appUrl?: string;
  allowedOrigins: string[];
}

export interface CorsEvaluationResult {
  action: 'no-origin' | 'same-origin' | 'allowed-external' | 'rejected';
  allowOriginHeader: string | null;
}

export function evaluateCorsOrigin(input: CorsEvaluationInput): CorsEvaluationResult {
  const rawOrigin = input.requestOrigin?.trim();
  if (!rawOrigin) {
    return {
      action: 'no-origin',
      allowOriginHeader: null,
    };
  }

  let normalizedRequestOrigin: string;
  try {
    normalizedRequestOrigin = normalizeOrigin(rawOrigin);
  } catch {
    return {
      action: 'rejected',
      allowOriginHeader: null,
    };
  }

  // Same-origin check against current request host/protocol and configured APP_URL
  const sameOriginCandidates = new Set<string>();
  if (input.requestProtocol && input.requestHost) {
    try {
      sameOriginCandidates.add(
        normalizeOrigin(`${input.requestProtocol}://${input.requestHost}`)
      );
    } catch {
      // ignore malformed host headers
    }
  }
  if (input.appUrl) {
    try {
      sameOriginCandidates.add(normalizeOrigin(input.appUrl));
    } catch {
      // ignore invalid optional APP_URL
    }
  }

  if (sameOriginCandidates.has(normalizedRequestOrigin)) {
    return {
      action: 'same-origin',
      allowOriginHeader: null,
    };
  }

  if (input.allowedOrigins.includes(normalizedRequestOrigin)) {
    return {
      action: 'allowed-external',
      allowOriginHeader: normalizedRequestOrigin,
    };
  }

  return {
    action: 'rejected',
    allowOriginHeader: null,
  };
}

export function createCorsMiddleware(options: {
  allowedOrigins: string[];
  appUrl?: string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.append('Vary', 'Origin');

    const forwardedProtoHeader = req.header('x-forwarded-proto');
    const firstForwardedProto = forwardedProtoHeader?.split(',')[0]?.trim();
    const requestProtocol = firstForwardedProto || req.protocol || 'http';
    const requestHost = req.header('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || undefined;

    const evaluation = evaluateCorsOrigin({
      requestOrigin: req.header('origin'),
      requestProtocol,
      requestHost,
      appUrl: options.appUrl,
      allowedOrigins: options.allowedOrigins,
    });

    if (evaluation.action === 'rejected') {
      return res.status(403).json({ error: 'Origin not permitted by CORS policy.' });
    }

    if (evaluation.action === 'allowed-external' && evaluation.allowOriginHeader) {
      res.setHeader('Access-Control-Allow-Origin', evaluation.allowOriginHeader);
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    return next();
  };
}
