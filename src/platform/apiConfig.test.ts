import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLocalDevelopmentHostname,
  resolveApiUrl,
  validateAndNormalizeApiBaseUrl,
} from './apiConfig';

test('validateAndNormalizeApiBaseUrl resolves blank or unset values to same-origin mode', () => {
  assert.deepEqual(validateAndNormalizeApiBaseUrl(undefined), {
    mode: 'same-origin',
    baseUrl: null,
  });
  assert.deepEqual(validateAndNormalizeApiBaseUrl('   '), {
    mode: 'same-origin',
    baseUrl: null,
  });
});

test('validateAndNormalizeApiBaseUrl normalizes trailing slashes and preserves base path prefixes', () => {
  assert.deepEqual(validateAndNormalizeApiBaseUrl('https://api.frameflow.app/'), {
    mode: 'external',
    baseUrl: 'https://api.frameflow.app',
  });
  assert.deepEqual(validateAndNormalizeApiBaseUrl('https://api.frameflow.app/v2/'), {
    mode: 'external',
    baseUrl: 'https://api.frameflow.app/v2',
  });
  assert.deepEqual(validateAndNormalizeApiBaseUrl('http://localhost:3000/'), {
    mode: 'external',
    baseUrl: 'http://localhost:3000',
  });
  assert.deepEqual(validateAndNormalizeApiBaseUrl('http://127.0.0.1:4000/api/'), {
    mode: 'external',
    baseUrl: 'http://127.0.0.1:4000/api',
  });
});

test('validateAndNormalizeApiBaseUrl rejects insecure remote HTTP, credentials, fragments, queries, and invalid URLs', () => {
  assert.throws(() => validateAndNormalizeApiBaseUrl('http://api.frameflow.app'), /HTTPS/i);
  assert.throws(() => validateAndNormalizeApiBaseUrl('ftp://api.frameflow.app'), /Unsupported protocol/i);
  assert.throws(
    () => validateAndNormalizeApiBaseUrl('https://user:pass@api.frameflow.app'),
    /credentials/i
  );
  assert.throws(
    () => validateAndNormalizeApiBaseUrl('https://api.frameflow.app?foo=bar'),
    /query parameters/i
  );
  assert.throws(
    () => validateAndNormalizeApiBaseUrl('https://api.frameflow.app#hash'),
    /fragments/i
  );
  assert.throws(() => validateAndNormalizeApiBaseUrl('/relative-only'), /Invalid VITE_API_BASE_URL/i);
});

test('isLocalDevelopmentHostname identifies localhost and loopback addresses', () => {
  assert.equal(isLocalDevelopmentHostname('localhost'), true);
  assert.equal(isLocalDevelopmentHostname('LOCALHOST'), true);
  assert.equal(isLocalDevelopmentHostname('127.0.0.1'), true);
  assert.equal(isLocalDevelopmentHostname('::1'), true);
  assert.equal(isLocalDevelopmentHostname('[::1]'), true);
  assert.equal(isLocalDevelopmentHostname('api.frameflow.app'), false);
});

test('resolveApiUrl resolves same-origin and external base URLs without double slashes or duplicated /api', () => {
  const sameOrigin = validateAndNormalizeApiBaseUrl('');
  assert.equal(resolveApiUrl('/api/me', sameOrigin), '/api/me');
  assert.equal(resolveApiUrl('api//batches', sameOrigin), '/api/batches');

  const rootExternal = validateAndNormalizeApiBaseUrl('https://api.frameflow.app');
  assert.equal(resolveApiUrl('/api/me', rootExternal), 'https://api.frameflow.app/api/me');

  const apiPrefixedExternal = validateAndNormalizeApiBaseUrl('https://gateway.frameflow.app/api');
  assert.equal(
    resolveApiUrl('/api/batches/check-quota', apiPrefixedExternal),
    'https://gateway.frameflow.app/api/batches/check-quota'
  );
  assert.equal(resolveApiUrl('/api', apiPrefixedExternal), 'https://gateway.frameflow.app/api');

  const versionedExternal = validateAndNormalizeApiBaseUrl('https://api.frameflow.app/v1');
  assert.equal(
    resolveApiUrl('/api/public/config', versionedExternal),
    'https://api.frameflow.app/v1/api/public/config'
  );
});

test('resolveApiUrl rejects empty or absolute endpoint arguments', () => {
  const sameOrigin = validateAndNormalizeApiBaseUrl('');
  assert.throws(() => resolveApiUrl('   ', sameOrigin), /cannot be empty/i);
  assert.throws(
    () => resolveApiUrl('https://evil.example/api/me', sameOrigin),
    /relative endpoint paths/i
  );
});
