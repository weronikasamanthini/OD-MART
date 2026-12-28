import { exportFullBackup, importFullBackup, loadStoreSettings, getAuthoritativeNow } from './storage';
import { logSecurityEvent } from './security';

export interface AutoBackupRecord {
  id: string;
  dateSL: string; // YYYY-MM-DD in Sri Lanka time
  timestampSL: string; // YYYY-MM-DD HH:mm:ss
  timestampUtc: string; // ISO string
  itemsCount: number;
  billsCount: number;
  storeName: string;
  triggerType: 'scheduled_1900' | 'manual_test' | 'catchup_missed';
  dataJson: string;
}

const DAILY_AUTO_BACKUPS_KEY = 'sahanya_daily_auto_backups_history';
const LAST_AUTO_BACKUP_DATE_KEY = 'sahanya_last_auto_backup_date_sl';
const AUTO_BACKUP_SETTINGS_KEY = 'sahanya_auto_backup_config';

/**
 * Returns the current date and time components in Sri Lanka timezone (Asia/Colombo, UTC+5:30).
 */
export function getSriLankaDateTime(): {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm:ss
  hour: number;
  minute: number;
  second: number;
  fullFormatted: string;
} {
  const now = getAuthoritativeNow();
  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = dtf.formatToParts(now);
  const partMap: Record<string, string> = {};
  parts.forEach((p) => {
    partMap[p.type] = p.value;
  });

  const year = partMap.year || '2026';
  const month = partMap.month || '01';
  const day = partMap.day || '01';
  const hour = parseInt(partMap.hour || '0', 10);
  const minute = parseInt(partMap.minute || '0', 10);
  const second = parseInt(partMap.second || '0', 10);

  const dateStr = `${year}-${month}-${day}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  const fullFormatted = `${dateStr} ${timeStr}`;

  return { dateStr, timeStr, hour, minute, second, fullFormatted };
}

/**
 * Returns saved auto-backup records (up to last 30 days).
 */
export function getAutoBackupHistory(): AutoBackupRecord[] {
  try {
    const raw = localStorage.getItem(DAILY_AUTO_BACKUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Saves the auto-backup history, capping at 30 rolling daily backups to protect storage.
 */
function saveAutoBackupHistory(list: AutoBackupRecord[]): void {
  try {
    const trimmed = list.slice(0, 30);
    localStorage.setItem(DAILY_AUTO_BACKUPS_KEY, JSON.stringify(trimmed));
  } catch (e) {
    console.error('Failed to save auto backup history:', e);
  }
}

/**
 * Returns the date string (YYYY-MM-DD) of the last successful 19:00 backup in Sri Lanka time.
 */
export function getLastAutoBackupDateSL(): string | null {
  try {
    return localStorage.getItem(LAST_AUTO_BACKUP_DATE_KEY);
  } catch {
    return null;
  }
}

/**
 * Performs a full automated daily backup and stores it in rolling history.
 * Optionally triggers automatic file download.
 */
export function execute1900AutoBackup(
  triggerType: 'scheduled_1900' | 'manual_test' | 'catchup_missed' = 'scheduled_1900',
  autoDownloadFile: boolean = false
): { success: boolean; message: string; record?: AutoBackupRecord } {
  try {
    const slTime = getSriLankaDateTime();
    const backupJson = exportFullBackup();
    const parsed = JSON.parse(backupJson);
    const storeSettings = loadStoreSettings();

    const record: AutoBackupRecord = {
      id: `ab_${Date.now()}`,
      dateSL: slTime.dateStr,
      timestampSL: slTime.fullFormatted,
      timestampUtc: new Date().toISOString(),
      itemsCount: Array.isArray(parsed.items) ? parsed.items.length : 0,
      billsCount: Array.isArray(parsed.bills) ? parsed.bills.length : 0,
      storeName: storeSettings.storeNameSinhala || storeSettings.storeName || 'OD MART',
      triggerType,
      dataJson: backupJson,
    };

    const currentHistory = getAutoBackupHistory();
    // Add new record at the front
    const updatedHistory = [record, ...currentHistory.filter((r) => r.dateSL !== slTime.dateStr || triggerType === 'manual_test')];
    saveAutoBackupHistory(updatedHistory);

    // Record last backup date in Sri Lanka time
    localStorage.setItem(LAST_AUTO_BACKUP_DATE_KEY, slTime.dateStr);

    // Also download file if requested
    if (autoDownloadFile) {
      try {
        const blob = new Blob([backupJson], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `odmart_autobackup_${slTime.dateStr}_19-00-SL.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      } catch (err) {
        console.warn('Auto download prompt bypassed:', err);
      }
    }

    // Security audit log
    logSecurityEvent({
      action: 'AUTO_BACKUP_TAKEN',
      details: `ශ්‍රී ලංකා වේලාවෙන් 19:00 ස්වයංක්‍රීය Backup සුරැකිණි (${record.itemsCount} Items, ${record.billsCount} Bills)`,
      status: 'SUCCESS',
    });

    // Notify application via event
    window.dispatchEvent(
      new CustomEvent('sahanya_auto_backup_taken', {
        detail: {
          record,
          message: `ශ්‍රී ලංකා වේලාවෙන් 19:00 ස්වයංක්‍රීය උපස්ථය (Daily 19:00 Auto Backup) සාර්ථකව සුරැකිණි!`,
        },
      })
    );

    return {
      success: true,
      message: `ශ්‍රී ලංකා වේලාවෙන් 19:00 ස්වයංක්‍රීය Backup සාර්ථකව සම්පූර්ණ විය! (${record.itemsCount} භාණ්ඩ, ${record.billsCount} බිල්පත්)`,
      record,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      message: `ස්වයංක්‍රීය Backup අසාර්ථක විය: ${msg}`,
    };
  }
}

/**
 * Restores a specific historical automated backup.
 */
export function restoreHistoricalAutoBackup(recordId: string): { success: boolean; message: string } {
  try {
    const history = getAutoBackupHistory();
    const target = history.find((r) => r.id === recordId);
    if (!target || !target.dataJson) {
      return { success: false, message: 'තෝරාගත් උපස්ථ දත්තය සොයාගත නොහැක.' };
    }

    const res = importFullBackup(target.dataJson);
    if (res.success) {
      logSecurityEvent({
        action: 'BACKUP_RESTORED',
        details: `ස්වයංක්‍රීය උපස්ථයක් (${target.timestampSL}) ප්‍රතිසාධනය කරන ලදී.`,
        status: 'SUCCESS',
      });
    }
    return res;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : 'Unknown error';
    return { success: false, message: `Restore අසාර්ථක විය: ${msg}` };
  }
}

/**
 * Downloads a specific historical automated backup as .json file.
 */
export function downloadHistoricalAutoBackup(recordId: string): boolean {
  try {
    const history = getAutoBackupHistory();
    const target = history.find((r) => r.id === recordId);
    if (!target || !target.dataJson) return false;

    const blob = new Blob([target.dataJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sahanya_autobackup_${target.dateSL}_SL.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if the 19:00 Sri Lanka auto backup should trigger right now.
 * Target hour is 19 (7:00 PM in Sri Lanka).
 */
export function checkAndTriggerSriLankaAutoBackup(): boolean {
  try {
    const sl = getSriLankaDateTime();
    const lastDate = getLastAutoBackupDateSL();

    // If Sri Lanka time is 19:00 or later (hour >= 19), and today's backup has not yet run
    if (sl.hour >= 19 && lastDate !== sl.dateStr) {
      console.log(`[AutoBackup] Sri Lanka time is ${sl.timeStr} (Hour: ${sl.hour}). Triggering daily 19:00 backup for date: ${sl.dateStr}`);
      const triggerType = sl.hour === 19 ? 'scheduled_1900' : 'catchup_missed';
      const result = execute1900AutoBackup(triggerType, false);
      return result.success;
    }
    return false;
  } catch (e) {
    console.error('[AutoBackup] Error in checkAndTriggerSriLankaAutoBackup:', e);
    return false;
  }
}

/**
 * Starts the global background heartbeat check (every 30 seconds).
 */
let autoBackupInterval: any = null;

export function startAutoBackupScheduler(): () => void {
  if (autoBackupInterval) {
    clearInterval(autoBackupInterval);
  }

  // Initial check on boot
  checkAndTriggerSriLankaAutoBackup();

  // Periodic heartbeat every 30 seconds
  autoBackupInterval = setInterval(() => {
    checkAndTriggerSriLankaAutoBackup();
  }, 30000);

  return () => {
    if (autoBackupInterval) {
      clearInterval(autoBackupInterval);
      autoBackupInterval = null;
    }
  };
}
