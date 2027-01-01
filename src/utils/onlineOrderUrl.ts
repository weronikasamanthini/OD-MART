import { cleanPhoneDigits } from './storage';
import { isOfflineStandaloneMode } from './offlineMode';

/**
 * Resolves the public shareable origin so QR codes printed on POS receipts
 * work directly from any customer phone camera without requiring login or dev access.
 */
export function getPublicAppOrigin(): string {
  if (typeof window === 'undefined') return '';
  const rawOrigin = window.location.origin.replace(/\/+$/, '');
  try {
    const mode = localStorage.getItem('sahanya_share_origin_mode_v2');
    if (mode === 'custom') {
      const saved = localStorage.getItem('sahanya_custom_share_url_v2');
      if (saved && saved.startsWith('http')) {
        return saved.replace(/\/+$/, '');
      }
    }
  } catch {}
  return rawOrigin.replace('://ais-dev-', '://ais-pre-');
}

/**
 * Builds the direct standalone Online Store URL encoded into POS receipt QR codes.
 * Scanning opens the Online Store directly with zero login, registration, or password prompts.
 */
export function buildOnlineStoreQrUrl(storePhone?: string): string {
  if (isOfflineStandaloneMode()) return '';
  const origin = getPublicAppOrigin();
  const cleanPhone = cleanPhoneDigits(storePhone);
  const storeParam = cleanPhone ? `&store=${encodeURIComponent(cleanPhone)}` : '';
  return `${origin}/?onlineStore=1${storeParam}`;
}
