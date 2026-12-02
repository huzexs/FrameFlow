import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCorsMiddleware,
  evaluateCorsOrigin,
  normalizeOrigin,
  parseAllowedOrigins,
} from './cors';

test('normalizeOrigin preserves https, http, and capacitor schemes while rejecting wildcards and unsafe values', () => {
  assert.equal(normalizeOrigin('https://app.frameflow.app'), 'https://app.frameflow.app');
  assert.equal(normalizeOrigin('HTTP://localhost:3000'), 'http://localhost:3000');
  assert.equal(normalizeOrigin('capacitor://localhost'), 'capacitor://localhost');

  assert.throws(() => normalizeOrigin('*'), /Wildcard/i);
  assert.throws(() => normalizeOrigin('  '), /Wildcard or empty/i);
  assert.throws(() => normalizeOrigin('https://app.frameflow.app/path'), /must not include path/i);
  assert.throws(() => normalizeOrigin('https://app.frameflow.app?a=1'), /query string/i);
  assert.throws(() => normalizeOrigin('https://user:pass@app.frameflow.app'), /credentials/i);
  assert.throws(() => normalizeOrigin('ftp://app.frameflow.app'), /Unsupported scheme/i);
});

test('parseAllowedOrigins trims, deduplicates, and ignores empty strings', () => {
  assert.deepEqual(parseAllowedOrigins(undefined), []);
  assert.deepEqual(parseAllowedOrigins('   '), []);
  assert.deepEqual(
    parseAllowedOrigins(' https://localhost , capacitor://localhost, HTTPS://LOCALHOST '),
    ['https://localhost', 'capacitor://localhost']
  );
});

test('evaluateCorsOrigin classifies no-origin, same-origin, allowed-external, and rejected origins', () => {
  const allowedOrigins = ['https://localhost', 'capacitor://localhost'];

  assert.deepEqual(
    evaluateCorsOrigin({
      requestOrigin: undefined,
      requestProtocol: 'https',
      requestHost: 'api.frameflow.app',
      allowedOrigins,
    }),
    { action: 'no-origin', allowOriginHeader: null }
  );

  assert.deepEqual(
    evaluateCorsOrigin({
      requestOrigin: 'https://frameflow.app',
      requestProtocol: 'https',
      requestHost: 'frameflow.app',
      allowedOrigins,
    }),
    { action: 'same-origin', allowOriginHeader: null }
  );

  assert.deepEqual(
    evaluateCorsOrigin({
      requestOrigin: 'https://frameflow.app',
      requestProtocol: 'http',
      requestHost: '127.0.0.1:3000',
      appUrl: 'https://frameflow.app',
      allowedOrigins,
    }),
    { action: 'same-origin', allowOriginHeader: null }
  );

  assert.deepEqual(
    evaluateCorsOrigin({
      requestOrigin: 'capacitor://localhost',
      requestProtocol: 'https',
      requestHost: 'api.frameflow.app',
      allowedOrigins,
    }),
    { action: 'allowed-external', allowOriginHeader: 'capacitor://localhost' }
  );

  assert.deepEqual(
    evaluateCorsOrigin({
      requestOrigin: 'https://untrusted.example.com',
      requestProtocol: 'https',
      requestHost: 'api.frameflow.app',
      allowedOrigins,
    }),
    { action: 'rejected', allowOriginHeader: null }
  );
});

test('createCorsMiddleware enforces CORS headers, OPTIONS preflight, and 403 rejection', () => {
  const middleware = createCorsMiddleware({
    allowedOrigins: ['capacitor://localhost'],
    appUrl: 'https://frameflow.app',
  });

  function invoke(opts: {
    method: string;
    headers?: Record<string, string>;
    protocol?: string;
    host?: string;
  }) {
    const resHeaders: Record<string, string> = {};
    const varyValues: string[] = [];
    let statusCode = 200;
    let ended = false;
    let jsonBody: unknown = null;
    let nextCalled = false;

    const lowerHeaders = Object.fromEntries(
      Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
    );

    const req = {
      method: opts.method,
      protocol: opts.protocol ?? 'https',
      header(name: string) {
        return lowerHeaders[name.toLowerCase()];
      },
      get(name: string) {
        if (name.toLowerCase() === 'host') return opts.host ?? 'api.frameflow.app';
        return lowerHeaders[name.toLowerCase()];
      },
    };

    const res = {
      append(field: string, value: string) {
        if (field.toLowerCase() === 'vary') varyValues.push(value);
      },
      setHeader(name: string, value: string) {
        resHeaders[name] = value;
      },
      status(code: number) {
        statusCode = code;
        return {
          json(body: unknown) {
            jsonBody = body;
          },
          end() {
            ended = true;
          },
        };
      },
    };

    middleware(req as never, res as never, () => {
      nextCalled = true;
    });

    return { resHeaders, varyValues, statusCode, ended, jsonBody, nextCalled };
  }

  const allowedPreflight = invoke({
    method: 'OPTIONS',
    headers: { origin: 'capacitor://localhost' },
  });
  assert.equal(allowedPreflight.statusCode, 204);
  assert.equal(allowedPreflight.ended, true);
  assert.equal(allowedPreflight.nextCalled, false);
  assert.equal(allowedPreflight.resHeaders['Access-Control-Allow-Origin'], 'capacitor://localhost');
  assert.equal(allowedPreflight.varyValues.includes('Origin'), true);

  const rejected = invoke({
    method: 'GET',
    headers: { origin: 'https://evil.example' },
  });
  assert.equal(rejected.statusCode, 403);
  assert.equal(rejected.nextCalled, false);
  assert.equal(rejected.resHeaders['Access-Control-Allow-Origin'], undefined);

  const sameOrigin = invoke({
    method: 'GET',
    headers: { origin: 'https://frameflow.app' },
    host: 'frameflow.app',
  });
  assert.equal(sameOrigin.nextCalled, true);
  assert.equal(sameOrigin.resHeaders['Access-Control-Allow-Origin'], undefined);
});
