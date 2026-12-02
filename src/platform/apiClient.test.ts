import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiFetch,
  apiUrl,
  getApiConfig,
  initializeApiClient,
  resetApiClientForTests,
} from './apiClient';

test('initializeApiClient defaults to same-origin mode when VITE_API_BASE_URL is unset or blank', () => {
  resetApiClientForTests();
  const config = initializeApiClient('');
  assert.deepEqual(config, { mode: 'same-origin', baseUrl: null });
  assert.deepEqual(getApiConfig(), { mode: 'same-origin', baseUrl: null });
  assert.equal(apiUrl('/api/public/config'), '/api/public/config');
  assert.equal(apiUrl('/api/batches?limit=15'), '/api/batches?limit=15');
  resetApiClientForTests();
});

test('initializeApiClient configures external API base URL and throws on invalid configuration', () => {
  resetApiClientForTests();
  const config = initializeApiClient('https://api.frameflow.app/');
  assert.deepEqual(config, {
    mode: 'external',
    baseUrl: 'https://api.frameflow.app',
  });
  assert.equal(apiUrl('/api/me'), 'https://api.frameflow.app/api/me');

  assert.throws(() => initializeApiClient('http://api.frameflow.app'), /HTTPS/i);
  assert.throws(() => initializeApiClient('not-a-url'), /Invalid VITE_API_BASE_URL/i);
  resetApiClientForTests();
});

test('apiUrl prevents duplicated /api path segments when configured base URL already ends with /api', () => {
  resetApiClientForTests();
  initializeApiClient('https://gateway.frameflow.app/api/');
  assert.equal(
    apiUrl('/api/batches/check-quota'),
    'https://gateway.frameflow.app/api/batches/check-quota'
  );
  assert.equal(apiUrl('/api'), 'https://gateway.frameflow.app/api');

  initializeApiClient('https://gateway.frameflow.app/v2');
  assert.equal(
    apiUrl('/api/storage/presign-upload'),
    'https://gateway.frameflow.app/v2/api/storage/presign-upload'
  );
  resetApiClientForTests();
});

test('apiFetch preserves method, headers, credentials, body, FormData, and AbortSignal', async () => {
  resetApiClientForTests();
  initializeApiClient('https://api.frameflow.app/api');

  const originalFetch = globalThis.fetch;
  const capturedCalls: Array<{ input: unknown; init?: RequestInit }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedCalls.push({ input, init });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    const jsonRes = await apiFetch('/api/me/preferences?source=settings', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token-123',
      },
      credentials: 'include',
      body: JSON.stringify({ themePreference: 'light' }),
      signal: controller.signal,
    });

    assert.equal(jsonRes.status, 200);
    assert.equal(capturedCalls.length, 1);
    assert.equal(
      capturedCalls[0].input,
      'https://api.frameflow.app/api/me/preferences?source=settings'
    );
    assert.equal(capturedCalls[0].init?.method, 'PATCH');
    assert.deepEqual(capturedCalls[0].init?.headers, {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-token-123',
    });
    assert.equal(capturedCalls[0].init?.credentials, 'include');
    assert.equal(capturedCalls[0].init?.body, JSON.stringify({ themePreference: 'light' }));
    assert.equal(capturedCalls[0].init?.signal, controller.signal);

    // Multipart FormData preserves body and does not inject a Content-Type header
    const form = new FormData();
    form.append('title', 'Studio Pack');
    await apiFetch('/api/batches', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token-123' },
      body: form,
    });

    assert.equal(capturedCalls.length, 2);
    assert.equal(capturedCalls[1].input, 'https://api.frameflow.app/api/batches');
    assert.equal(capturedCalls[1].init?.body, form);
    assert.deepEqual(capturedCalls[1].init?.headers, {
      Authorization: 'Bearer test-token-123',
    });
  } finally {
    globalThis.fetch = originalFetch;
    resetApiClientForTests();
  }
});

test('resetApiClientForTests clears cached configuration so getApiConfig re-initializes cleanly', () => {
  resetApiClientForTests();
  initializeApiClient('https://api.frameflow.app');
  assert.equal(getApiConfig().mode, 'external');
  assert.equal(getApiConfig().baseUrl, 'https://api.frameflow.app');

  resetApiClientForTests();
  // Without an override, getApiConfig() lazily falls back to same-origin when VITE_API_BASE_URL is unset
  const fallbackConfig = getApiConfig();
  assert.deepEqual(fallbackConfig, { mode: 'same-origin', baseUrl: null });
  resetApiClientForTests();
});
