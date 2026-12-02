import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPlatformRuntime,
  getRegisteredPlatformState,
  getRuntimeCapabilities,
  registerPlatformAdapters,
  resetPlatformAdaptersForTests,
} from './runtime';

test('detectPlatformRuntime distinguishes browser web, installed PWA, and native Capacitor shells', () => {
  const web = detectPlatformRuntime({
    displayModeStandalone: false,
    navigatorStandalone: false,
    hasWorker: true,
    hasOffscreenCanvas: true,
    hasWebShareFiles: false,
    hasBeforeInstallPromptSupport: true,
  });
  assert.equal(web.runtime, 'web');
  assert.equal(web.isNative, false);
  assert.equal(web.isInstalledPwa, false);
  assert.equal(web.supportsPopupAuth, true);
  assert.equal(web.supportsPwaInstallPrompt, true);
  assert.equal(web.supportsExternalBrowserRedirect, true);

  const pwa = detectPlatformRuntime({
    displayModeStandalone: true,
    hasBeforeInstallPromptSupport: false,
  });
  assert.equal(pwa.runtime, 'pwa');
  assert.equal(pwa.isNative, false);
  assert.equal(pwa.isInstalledPwa, true);
  assert.equal(pwa.supportsPopupAuth, true);

  const android = detectPlatformRuntime({
    registeredRuntime: 'capacitor-android',
    displayModeStandalone: true,
    hasBeforeInstallPromptSupport: true,
    hasNativeAuthAdapter: true,
    hasNativeNavigationAdapter: false,
  });
  assert.equal(android.runtime, 'capacitor-android');
  assert.equal(android.isNative, true);
  assert.equal(android.isInstalledPwa, false);
  assert.equal(android.supportsPopupAuth, false);
  assert.equal(android.supportsPwaInstallPrompt, false);
  assert.equal(android.supportsExternalBrowserRedirect, false);

  const ios = detectPlatformRuntime({
    registeredRuntime: 'capacitor-ios',
    hasNativeNavigationAdapter: true,
  });
  assert.equal(ios.runtime, 'capacitor-ios');
  assert.equal(ios.isNative, true);
  assert.equal(ios.supportsPopupAuth, false);
  assert.equal(ios.supportsExternalBrowserRedirect, true);
});

test('registerPlatformAdapters updates partial overrides without clobbering others and resets cleanly', () => {
  resetPlatformAdaptersForTests();

  const authStub = { id: 'native-auth' };
  const exportStub = { id: 'native-export' };

  registerPlatformAdapters({ runtime: 'capacitor-android', auth: authStub });
  registerPlatformAdapters({ fileExport: exportStub });

  const state = getRegisteredPlatformState();
  assert.equal(state.runtime, 'capacitor-android');
  assert.equal(state.auth, authStub);
  assert.equal(state.fileExport, exportStub);
  assert.equal(state.navigation, null);

  resetPlatformAdaptersForTests();
  const cleared = getRegisteredPlatformState();
  assert.equal(cleared.runtime, null);
  assert.equal(cleared.auth, null);
  assert.equal(cleared.fileExport, null);
  assert.equal(cleared.navigation, null);
});

test('getRuntimeCapabilities detects onbeforeinstallprompt on window without relying on global BeforeInstallPromptEvent', () => {
  resetPlatformAdaptersForTests();
  const originalWindow = (globalThis as { window?: unknown }).window;

  try {
    (globalThis as { window?: unknown }).window = {
      onbeforeinstallprompt: null,
      matchMedia: () => ({ matches: false }),
    };

    const capsWithHandler = getRuntimeCapabilities();
    assert.equal(capsWithHandler.supportsPwaInstallPrompt, true);

    (globalThis as { window?: unknown }).window = {
      matchMedia: () => ({ matches: false }),
    };

    const capsWithoutHandler = getRuntimeCapabilities();
    assert.equal(capsWithoutHandler.supportsPwaInstallPrompt, false);
  } finally {
    resetPlatformAdaptersForTests();
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});
