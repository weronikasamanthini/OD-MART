/**
 * Device & POS Terminal Identification Utility.
 * Ensures that multiple devices logged into the same phone number
 * generate uniquely identified invoice numbers (e.g. INV-20261017-D1-0001, INV-20261017-D2-0001),
 * preventing bill number conflicts and enabling transparent multi-device POS operations.
 */

const DEVICE_ID_KEY = 'sahanya_pos_device_id';
const SESSION_INSTANCE_KEY = 'sahanya_pos_session_instance_id';
const TERMINAL_CODE_KEY = 'sahanya_pos_terminal_code';
const DEVICE_NAME_KEY = 'sahanya_pos_device_name';

let fallbackSessionInstanceId = '';

/**
 * Returns a persistent unique device ID for this browser / physical device.
 */
export function getDeviceId(): string {
  try {
    if (typeof localStorage === 'undefined') return 'dev-default';
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'dev-default';
  }
}

/**
 * Returns a unique session ID per browser tab/window (persisted in sessionStorage across reloads).
 */
export function getSessionInstanceId(): string {
  try {
    if (typeof sessionStorage !== 'undefined') {
      let sid = sessionStorage.getItem(SESSION_INSTANCE_KEY);
      if (!sid) {
        sid = 'sess-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 7);
        sessionStorage.setItem(SESSION_INSTANCE_KEY, sid);
      }
      return sid;
    }
  } catch {}
  if (!fallbackSessionInstanceId) {
    fallbackSessionInstanceId = 'sess-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 7);
  }
  return fallbackSessionInstanceId;
}

/**
 * Returns the short terminal code for this device (e.g. D1, D2, D3, POS1).
 */
export function getDeviceTerminalCode(): string {
  try {
    if (typeof localStorage === 'undefined') return 'D1';
    let code = localStorage.getItem(TERMINAL_CODE_KEY);
    if (!code) {
      // Auto-assign D1 for the primary terminal or derive from device
      code = 'D1';
      localStorage.setItem(TERMINAL_CODE_KEY, code);
    }
    return code.trim().toUpperCase();
  } catch {
    return 'D1';
  }
}

/**
 * Updates the terminal code for this device (e.g. D1, D2, D3).
 */
export function setDeviceTerminalCode(code: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = (code || 'D1').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    localStorage.setItem(TERMINAL_CODE_KEY, clean || 'D1');
    window.dispatchEvent(new CustomEvent('sahanya_device_code_changed', { detail: { code: clean || 'D1' } }));
  } catch {}
}

/**
 * Returns friendly device display name (e.g. "කවුන්ටරය D1 / Terminal D1").
 */
export function getDeviceDisplayName(): string {
  try {
    if (typeof localStorage === 'undefined') return 'කවුන්ටරය D1';
    const savedName = localStorage.getItem(DEVICE_NAME_KEY);
    if (savedName) return savedName;
    const code = getDeviceTerminalCode();
    return `කවුන්ටරය ${code}`;
  } catch {
    return 'කවුන්ටරය D1';
  }
}

/**
 * Sets friendly device name.
 */
export function setDeviceDisplayName(name: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DEVICE_NAME_KEY, name.trim());
  } catch {}
}
