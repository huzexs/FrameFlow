import test from 'node:test';
import assert from 'node:assert/strict';
import {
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

test('isForbiddenCacheUrl rejects API, auth, billing, and private cloud storage endpoints', () => {
  const origin = 'https://frameflow.app';
  assert.equal(isForbiddenCacheUrl('/api/me', origin), true);
  assert.equal(isForbiddenCacheUrl('/api/batches/check-quota', origin), true);
  assert.equal(isForbiddenCacheUrl('/api/billing/checkout', origin), true);
  assert.equal(isForbiddenCacheUrl('/api/account/export', origin), true);
  assert.equal(isForbiddenCacheUrl('/__/auth/handler', origin), true);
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

  // Public local assets remain allowed
  assert.equal(isForbiddenCacheUrl('/manifest.webmanifest', origin), false);
  assert.equal(isForbiddenCacheUrl('/src/assets/images/sample_product_watch_1796137905786.jpg', origin), false);
  assert.equal(isCacheableSampleAssetPath('/src/assets/images/sample_product_watch_1796137905786.jpg'), true);
  assert.equal(isCacheableSampleAssetPath('/api/assets/123/download'), false);
});
