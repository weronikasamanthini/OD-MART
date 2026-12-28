/**
 * Detects whether the app is running as a 100% Offline Standalone build
 * (Electron Windows .exe or Capacitor Android .apk compiled with VITE_OFFLINE_ONLY=true).
 * In the normal online web/PWA build, this always returns false.
 */
export function isOfflineStandaloneMode(): boolean {
  try {
    if ((import.meta as any)?.env?.VITE_OFFLINE_ONLY === 'true') {
      return true;
    }
    if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
      return true;
    }
  } catch {}
  return false;
}

export const IS_OFFLINE_STANDALONE: boolean = isOfflineStandaloneMode();
