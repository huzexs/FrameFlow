import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExternalApiUrlPattern,
  detectInstallPlatform,
  evaluateServiceWorkerUpdatePrompt,
  isCacheableSampleAssetPath,
  isForbiddenCacheUrl,
} from './pwaPolicy';

test('detectInstallPlatform identifies standalone installed mode', () => {
  const res = detectInstallPlatform({
    userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    displayModeStandalone: true,
  });
  assert.equal(res.isInstalled, true);
  assert.equal(res.isIOS, false);
});

test('detectInstallPlatform identifies iOS Safari vs iOS Chrome and iPadOS desktop mode', () => {
  const iphoneSafari = detectInstallPlatform({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    displayModeStandalone: false,
  });
  assert.equal(iphoneSafari.isIOS, true);
  assert.equal(iphoneSafari.isIOSSafari, true);
  assert.equal(iphoneSafari.isInstalled, false);

  const ipadDesktop = detectInstallPlatform({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    displayModeStandalone: false,
    navigatorStandalone: true,
  });
  assert.equal(ipadDesktop.isIOS, true);
  assert.equal(ipadDesktop.isInstalled, true);

  const iphoneChrome = detectInstallPlatform({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.0.0 Mobile/15E148 Safari/604.1',
    displayModeStandalone: false,
  });
  assert.equal(iphoneChrome.isIOS, true);
  assert.equal(iphoneChrome.isIOSSafari, false);
});

test('evaluateServiceWorkerUpdatePrompt never auto-reloads and defers while batch is processing', () => {
  const active = evaluateServiceWorkerUpdatePrompt({
    needRefresh: true,
    isProcessingBatch: true,
    dismissedForSession: false,
  });
  assert.equal(active.shouldAutoReload, false);
  assert.equal(active.showPrompt, false);
  assert.equal(active.deferredReason, 'processing_active');

  const idle = evaluateServiceWorkerUpdatePrompt({
    needRefresh: true,
    isProcessingBatch: false,
    dismissedForSession: false,
  });
  assert.equal(idle.shouldAutoReload, false);
  assert.equal(idle.showPrompt, true);
  assert.equal(idle.deferredReason, null);
});

test('isForbiddenCacheUrl rejects API, auth, billing, and private cloud storage endpoints across same and external origins', () => {
  const origin = 'https://frameflow.app';
  const externalApiBase = 'https://api.frameflow.app';
  const prefixedApiBase = 'https://gateway.example.com/ff-backend';

  assert.equal(isForbiddenCacheUrl('/api/me', origin), true);
  assert.equal(isForbiddenCacheUrl('/api', origin), true);
  assert.equal(isForbiddenCacheUrl('/api/batches/check-quota', origin), true);
  assert.equal(isForbiddenCacheUrl('/api/billing/checkout', origin), true);
  assert.equal(isForbiddenCacheUrl('/api/account/export', origin), true);
  assert.equal(isForbiddenCacheUrl('/__/auth/handler', origin), true);
  assert.equal(isForbiddenCacheUrl('https://api.frameflow.app/api/me', origin), true);
  assert.equal(
    isForbiddenCacheUrl('https://api.frameflow.app/health', origin, externalApiBase),
    true
  );
  assert.equal(
    isForbiddenCacheUrl('https://gateway.example.com/ff-backend/v1/me', origin, prefixedApiBase),
    true
  );
  assert.equal(
    isForbiddenCacheUrl('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', origin),
    true
  );
  assert.equal(isForbiddenCacheUrl('https://securetoken.googleapis.com/v1/token', origin), true);
  assert.equal(isForbiddenCacheUrl('https://api.stripe.com/v1/checkout/sessions', origin), true);
  assert.equal(isForbiddenCacheUrl('https://api.paystack.co/transaction/initialize', origin), true);
  assert.equal(
    isForbiddenCacheUrl('https://bucket.s3.us-west-2.amazonaws.com/users/123/asset.jpg', origin),
    true
  );
  assert.equal(
    isForbiddenCacheUrl('https://acct.r2.cloudflarestorage.com/users/123/asset.jpg', origin),
    true
  );

  // Public local assets remain allowed even when external API base URL is configured
  assert.equal(isForbiddenCacheUrl('/manifest.webmanifest', origin, externalApiBase), false);
  assert.equal(
    isForbiddenCacheUrl('/src/assets/images/sample_product_watch_1796137905786.jpg', origin, externalApiBase),
    false
  );
  assert.equal(isForbiddenCacheUrl('/manifest.webmanifest', origin, origin), false);
  assert.equal(isCacheableSampleAssetPath('/src/assets/images/sample_product_watch_1796137905786.jpg'), true);
  assert.equal(isCacheableSampleAssetPath('/api/assets/123/download'), false);
});

test('buildExternalApiUrlPattern generates a Workbox-safe regex for external API origins without matching lookalike hosts', () => {
  assert.equal(buildExternalApiUrlPattern(''), null);
  assert.equal(buildExternalApiUrlPattern('https://frameflow.app', 'https://frameflow.app'), null);

  const rootPattern = buildExternalApiUrlPattern('https://api.frameflow.app', 'https://frameflow.app');
  assert.ok(rootPattern instanceof RegExp);
  assert.equal(rootPattern.test('https://api.frameflow.app/api/me'), true);
  assert.equal(rootPattern.test('https://api.frameflow.app/health'), true);
  assert.equal(rootPattern.test('https://api.frameflow.app.evil.com/api/me'), false);
  assert.equal(rootPattern.test('https://frameflow.app/src/assets/images/sample.jpg'), false);

  const prefixedPattern = buildExternalApiUrlPattern('https://gateway.example.com/v1/api/');
  assert.ok(prefixedPattern instanceof RegExp);
  assert.equal(prefixedPattern.test('https://gateway.example.com/v1/api/me'), true);
  assert.equal(prefixedPattern.test('https://gateway.example.com/v1/api-docs'), false);
  assert.equal(prefixedPattern.test('https://gateway.example.com/static/logo.png'), false);
});
