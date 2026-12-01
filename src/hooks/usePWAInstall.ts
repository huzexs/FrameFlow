import { useCallback, useEffect, useState } from 'react';
import { detectInstallPlatform } from '../lib/pwaPolicy';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [platformState, setPlatformState] = useState(() => {
    if (typeof window === 'undefined') {
      return { isInstalled: false, isIOS: false, isIOSSafari: false };
    }
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    return detectInstallPlatform({
      userAgent: window.navigator.userAgent,
      platform: window.navigator.platform,
      maxTouchPoints: window.navigator.maxTouchPoints,
      displayModeStandalone: standalone,
      navigatorStandalone: (window.navigator as unknown as { standalone?: boolean }).standalone,
    });
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia('(display-mode: standalone)');

    const syncPlatformState = () => {
      const next = detectInstallPlatform({
        userAgent: window.navigator.userAgent,
        platform: window.navigator.platform,
        maxTouchPoints: window.navigator.maxTouchPoints,
        displayModeStandalone: mediaQuery.matches,
        navigatorStandalone: (window.navigator as unknown as { standalone?: boolean }).standalone,
      });
      setPlatformState(next);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setPlatformState((prev) => ({ ...prev, isInstalled: true }));
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener?.('change', syncPlatformState);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener?.('change', syncPlatformState);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (outcome === 'accepted') {
      setPlatformState((prev) => ({ ...prev, isInstalled: true }));
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled: platformState.isInstalled,
    isIOS: platformState.isIOS,
    isIOSSafari: platformState.isIOSSafari,
    install,
  };
}
