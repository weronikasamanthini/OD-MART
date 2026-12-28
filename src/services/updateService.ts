// Client-Side Service Worker & Application Auto-Update Engine
// Uses vite-plugin-pwa (Workbox) for full offline precaching + safe update orchestration

import { registerSW } from 'virtual:pwa-register';
import { APP_VERSION, isNewerVersion } from '../version';

export interface UpdateState {
  isChecking: boolean;
  updateAvailable: boolean;
  updateReady: boolean;
  serverVersion: string;
  clientVersion: string;
  hasActiveTransaction: boolean;
}

type UpdateCallback = (state: UpdateState) => void;

let currentRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let isInitialized = false;

let updateState: UpdateState = {
  isChecking: false,
  updateAvailable: false,
  updateReady: false,
  serverVersion: APP_VERSION,
  clientVersion: APP_VERSION,
  hasActiveTransaction: false,
};

const listeners = new Set<UpdateCallback>();

function notifyListeners() {
  updateState.hasActiveTransaction = Boolean((window as unknown as { __hasActiveCart?: boolean }).__hasActiveCart);
  listeners.forEach((cb) => {
    try {
      cb({ ...updateState });
    } catch {}
  });
}

// Check if user is currently performing an active POS sale or has items in cart
export function isUserInActiveTransaction(): boolean {
  return Boolean((window as unknown as { __hasActiveCart?: boolean }).__hasActiveCart);
}

// Safely apply pending update without losing unsaved cart items
export function applyUpdateSafely(force: boolean = false): boolean {
  if (!force && isUserInActiveTransaction()) {
    return false;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine && !force) {
    return false;
  }

  if (updateSWFn) {
    updateSWFn(true).catch(() => {
      window.location.reload();
    });
    return true;
  }

  if (currentRegistration && currentRegistration.waiting) {
    try {
      currentRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    } catch {}
  }

  setTimeout(() => {
    window.location.reload();
  }, 200);
  return true;
}

// Check server for newer version (only when online)
export async function checkForServerUpdate(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  if (updateState.isChecking) return false;
  updateState.isChecking = true;
  notifyListeners();

  try {
    if (currentRegistration) {
      currentRegistration.update().catch(() => {});
    }

    const res = await fetch(`/api/version?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });

    if (res.ok) {
      const data = await res.json();
      const serverVer = data?.version;

      if (serverVer && isNewerVersion(serverVer, APP_VERSION)) {
        updateState.updateAvailable = true;
        updateState.serverVersion = serverVer;
        notifyListeners();

        if (currentRegistration && (currentRegistration.waiting || !navigator.serviceWorker.controller)) {
          updateState.updateReady = true;
          notifyListeners();
        }

        if (!isUserInActiveTransaction()) {
          setTimeout(() => {
            if (!isUserInActiveTransaction()) {
              applyUpdateSafely();
            }
          }, 1500);
        }

        return true;
      }
    }
  } catch {
    // Offline or network unreachable — skip silently
  } finally {
    updateState.isChecking = false;
    notifyListeners();
  }

  return false;
}

// Register Workbox/VitePWA Service Worker and set up listeners
export function initUpdateService(onStateChange?: UpdateCallback): () => void {
  if (onStateChange) {
    listeners.add(onStateChange);
    onStateChange({ ...updateState });
  }

  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  if (!isInitialized) {
    isInitialized = true;

    try {
      updateSWFn = registerSW({
        immediate: true,
        onNeedRefresh() {
          updateState.updateAvailable = true;
          updateState.updateReady = true;
          notifyListeners();
          if (!isUserInActiveTransaction() && navigator.onLine) {
            setTimeout(() => {
              if (!isUserInActiveTransaction() && navigator.onLine) {
                applyUpdateSafely();
              }
            }, 1200);
          }
        },
        onOfflineReady() {
          console.log('[UpdateService] Application precached and ready for offline use.');
        },
        onRegisteredSW(_swUrl, registration) {
          if (registration) {
            currentRegistration = registration;
          }
        },
      });
    } catch (err) {
      console.warn('[UpdateService] Service worker registration error:', err);
    }

    const handleFocus = () => checkForServerUpdate();
    const handleOnline = () => checkForServerUpdate();

    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);

    setInterval(checkForServerUpdate, 60000);
    setTimeout(checkForServerUpdate, 3000);
  }

  return () => {
    if (onStateChange) listeners.delete(onStateChange);
  };
}
