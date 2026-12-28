import { useState, useEffect, useCallback } from 'react';
import { isOfflineStandaloneMode } from '../utils/offlineMode';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPromptGlobal: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPromptGlobal = e as BeforeInstallPromptEvent;
    promptListeners.forEach((cb) => cb());
  });

  window.addEventListener('appinstalled', () => {
    deferredPromptGlobal = null;
    promptListeners.forEach((cb) => cb());
  });
}

export function usePWAInstall() {
  const [canInstallPrompt, setCanInstallPrompt] = useState<boolean>(() => Boolean(deferredPromptGlobal));
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      isOfflineStandaloneMode() ||
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });

  const isIOS =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as unknown as { MSStream?: unknown }).MSStream;

  useEffect(() => {
    const syncPrompt = () => {
      setCanInstallPrompt(Boolean(deferredPromptGlobal));
      const standaloneNow =
        isOfflineStandaloneMode() ||
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      setIsInstalled(standaloneNow);
    };

    promptListeners.add(syncPrompt);
    window.addEventListener('appinstalled', syncPrompt);
    const mq = window.matchMedia('(display-mode: standalone)');
    const handleMq = () => syncPrompt();
    if (mq.addEventListener) mq.addEventListener('change', handleMq);

    return () => {
      promptListeners.delete(syncPrompt);
      window.removeEventListener('appinstalled', syncPrompt);
      if (mq.removeEventListener) mq.removeEventListener('change', handleMq);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPromptGlobal) return 'unavailable';
    try {
      await deferredPromptGlobal.prompt();
      const { outcome } = await deferredPromptGlobal.userChoice;
      if (outcome === 'accepted') {
        deferredPromptGlobal = null;
        setCanInstallPrompt(false);
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, []);

  return {
    canInstall: canInstallPrompt,
    isInstalled,
    isIOS,
    promptInstall,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
