declare const __OFFLINE_STANDALONE__: boolean;

/**
 * Detects whether the app is running as a 100% Offline Standalone build
 * (Electron Windows .exe or Capacitor Android .apk compiled with vite.config.offline.ts).
 * In the normal online web/PWA build, this always returns false.
 *
 * IMPORTANT: Do NOT wrap `import.meta.env.VITE_OFFLINE_ONLY` or `__OFFLINE_STANDALONE__`
 * in optional chaining (`?.`), otherwise Vite's static `define` replacement skips them.
 */
export function isOfflineStandaloneMode(): boolean {
  try {
    if (typeof __OFFLINE_STANDALONE__ !== 'undefined' && __OFFLINE_STANDALONE__ === true) {
      return true;
    }
  } catch {}

  try {
    if (import.meta.env.VITE_OFFLINE_ONLY === 'true') {
      return true;
    }
  } catch {}

  try {
    if (typeof window !== 'undefined') {
      if (window.location?.protocol === 'file:') {
        return true;
      }
      const w = window as any;
      if (
        w.__OFFLINE_DESKTOP__?.isElectron === true ||
        (typeof w.ODMartOfflinePatch?.isAvailable === 'function' && w.ODMartOfflinePatch.isAvailable()) ||
        Boolean(w.ODMartNativeBluetooth) ||
        (typeof w.Capacitor?.isNativePlatform === 'function' && w.Capacitor.isNativePlatform())
      ) {
        return true;
      }
    }
  } catch {}

  return false;
}

export const IS_OFFLINE_STANDALONE: boolean = isOfflineStandaloneMode();
