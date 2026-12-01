import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  PlusSquare,
  RefreshCw,
  Share,
  WifiOff,
  X,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useApp } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { evaluateServiceWorkerUpdatePrompt } from '../lib/pwaPolicy';

const SAMPLE_PREFETCH_URLS = [
  '/src/assets/images/sample_product_watch_1796137905786.jpg',
  '/src/assets/images/sample_editorial_portrait_1796137906889.jpg',
  '/src/assets/images/sample_botanical_ceramics_1796137907384.jpg',
];

export function OfflineIndicator() {
  const { isOnline, justReconnected, dismissReconnected } = useApp();

  if (isOnline && !justReconnected) {
    return null;
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        data-testid="offline-indicator"
        className="border-b border-warning/40 bg-warning/10 px-4 sm:px-6 py-2 text-xs text-ink"
      >
        <div className="mx-auto max-w-[1280px] flex items-center gap-2.5">
          <WifiOff className="w-3.5 h-3.5 text-warning shrink-0" />
          <span>
            Offline mode — Local image processing, cached sample pack, and ZIP exports work offline. Account sync, sign-in, and cloud actions pause until reconnected.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      data-testid="online-restored-indicator"
      className="border-b border-success/40 bg-success/10 px-4 sm:px-6 py-2 text-xs text-ink"
    >
      <div className="mx-auto max-w-[1280px] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
          <span>Back online — Account sync, quota checks, and cloud features are available.</span>
        </div>
        <button
          type="button"
          onClick={dismissReconnected}
          aria-label="Dismiss connection restored notice"
          className="p-1 rounded text-ink-secondary hover:text-ink cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'mobile-menu';
  onAction?: () => void;
}

export function PWAInstallButton({
  variant = 'header',
  onAction,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isIOSSafari, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onAction?.();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const buttonClass =
    variant === 'sidebar'
      ? 'w-full min-h-11 py-2.5 px-3 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink hover:border-accent inline-flex items-center justify-center gap-2 cursor-pointer transition-colors'
      : variant === 'mobile-menu'
        ? 'w-full min-h-11 py-2.5 px-4 rounded-lg border border-hairline bg-elevated text-sm font-semibold text-ink hover:border-accent inline-flex items-center justify-center gap-2 cursor-pointer transition-colors'
        : 'min-h-11 md:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink hover:border-accent whitespace-nowrap shrink-0 cursor-pointer transition-colors';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label={isIOS ? 'Install FrameFlow on iOS' : 'Install FrameFlow app'}
        className={buttonClass}
      >
        <Download className="w-3.5 h-3.5 text-accent shrink-0" />
        <span>{isIOS ? 'Add to Home Screen' : 'Install App'}</span>
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-hairline bg-surface p-6 shadow-2xl space-y-4 text-left">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="ios-install-title" className="font-display text-lg font-bold text-ink">
                  Install FrameFlow on iOS
                </h2>
                <p className="text-xs text-ink-secondary mt-1">
                  iOS does not show an automatic browser install button. Install via Safari&apos;s Share sheet:
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowIOSGuide(false);
                  onAction?.();
                }}
                aria-label="Close installation instructions"
                className="w-11 h-11 -mt-2 -mr-2 inline-flex items-center justify-center rounded-lg text-ink-secondary hover:text-ink hover:bg-elevated cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isIOSSafari && (
              <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-ink">
                Open this page in <strong>Safari</strong> to add FrameFlow as a standalone Home Screen app.
              </p>
            )}

            <ol className="space-y-3 text-xs text-ink">
              <li className="flex items-start gap-2.5">
                <Share className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                <span>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <PlusSquare className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then confirm <strong>Add</strong>.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => {
                setShowIOSGuide(false);
                onAction?.();
              }}
              className="w-full min-h-11 py-2.5 px-4 rounded-lg bg-accent text-accent-fg text-xs font-semibold hover:bg-accent-hover cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function ServiceWorkerManager() {
  const { isOnline, isProcessingBatch } = useApp();
  const [dismissedUpdate, setDismissedUpdate] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      // Safe periodic update check without forcing reload during active batches
      const checkForUpdate = () => {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          void registration.update().catch(() => undefined);
        }
      };

      const intervalId = window.setInterval(checkForUpdate, 60 * 60 * 1000);
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);

      // Clean up listeners if registration updates or page unloads
      window.addEventListener(
        'beforeunload',
        () => {
          window.clearInterval(intervalId);
          document.removeEventListener('visibilitychange', handleVisibility);
        },
        { once: true }
      );
    },
    onRegisterError(error) {
      console.warn('Service worker registration error:', error);
    },
  });

  // Reset dismissal when a fresh update arrives
  useEffect(() => {
    if (needRefresh) {
      setDismissedUpdate(false);
    }
  }, [needRefresh]);

  // Pre-warm local sample images into SW CacheStorage when online so offline Sample Pack works even before visiting landing page
  useEffect(() => {
    if (!isOnline || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    let cancelled = false;
    navigator.serviceWorker.ready
      .then(() => {
        if (cancelled) return;
        for (const url of SAMPLE_PREFETCH_URLS) {
          void fetch(url, { credentials: 'same-origin' }).catch(() => undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  const updateDecision = evaluateServiceWorkerUpdatePrompt({
    needRefresh,
    isProcessingBatch,
    dismissedForSession: dismissedUpdate,
  });

  if (!updateDecision.showPrompt) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="sw-update-banner"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 sm:right-auto sm:left-4 z-40 sm:max-w-md rounded-xl border border-accent/40 bg-surface/95 backdrop-blur-md p-3.5 shadow-xl"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <p className="text-xs font-semibold text-ink">App update ready</p>
          <p className="text-xs text-ink-secondary">
            Reload when ready to apply the latest offline & workspace improvements.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void updateServiceWorker(true)}
            className="min-h-11 sm:min-h-9 px-3.5 py-2 sm:py-1.5 rounded-lg bg-accent text-accent-fg text-xs font-semibold hover:bg-accent-hover inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Update Now</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDismissedUpdate(true);
              setNeedRefresh(false);
            }}
            className="min-h-11 sm:min-h-9 px-3 py-2 sm:py-1.5 rounded-lg border border-hairline text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
}
