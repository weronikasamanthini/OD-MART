import React, { useState, useRef } from 'react';
import { Item, Bill, StoreSettings } from '../types';
import {
  exportFullBackup,
  importFullBackup,
  exportStockBackup,
  exportSalesBackup,
  exportStockExcelBuffer,
  exportSalesExcelBuffer,
  exportFullExcelBuffer,
  parseStockReportContent,
  parseSalesReportContent,
  parseStockWorkbookBuffer,
  parseSalesWorkbookBuffer,
  parseExcelBackupWorkbookBuffer,
  importParsedStockItems,
  importParsedSalesBills,
  getActiveStorePhone,
  detectCrossStoreBackup,
} from '../utils/storage';
import { saveAllItemsInstantly, pushLocalBillsToServer, syncWithServer } from '../utils/syncService';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  Download,
  Upload,
  Copy,
  Check,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  ArrowLeft,
  Boxes,
  Receipt,
} from 'lucide-react';

interface BackupRestoreModalProps {
  items: Item[];
  bills: Bill[];
  storeSettings: StoreSettings;
  onDataRestored: () => void;
  onClose: () => void;
  onBackToPos?: () => void;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  items,
  bills,
  storeSettings,
  onDataRestored,
  onClose,
  onBackToPos,
}) => {
  const [copied, setCopied] = useState(false);
  const [jsonTextInput, setJsonTextInput] = useState('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [pendingBackupData, setPendingBackupData] = useState<{
    itemsCount: number;
    billsCount: number;
    storeName?: string;
    exportedAt?: string;
    rawJson: string;
    isCrossStore?: boolean;
  } | null>(null);

  const [pendingStockUpload, setPendingStockUpload] = useState<{
    fileName: string;
    count: number;
    items: Item[];
    mode: 'merge' | 'replace';
    isCrossStore?: boolean;
    sourceStoreName?: string;
  } | null>(null);

  const [pendingSalesUpload, setPendingSalesUpload] = useState<{
    fileName: string;
    count: number;
    totalRevenue: number;
    bills: Bill[];
    mode: 'merge' | 'replace';
  } | null>(null);

  const [uploadingReport, setUploadingReport] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stockFileInputRef = useRef<HTMLInputElement>(null);
  const salesFileInputRef = useRef<HTMLInputElement>(null);

  const triggerBlobDownload = (content: BlobPart, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const isExcelFile = (fileName: string): boolean => /\.(xlsx|xls|xlsm|xlsb)$/i.test(fileName);

  // 1. Download Full JSON Backup
  const handleDownloadBackup = () => {
    try {
      const jsonStr = exportFullBackup();
      const dateStr = new Date().toISOString().split('T')[0];
      const timeStr = new Date().toTimeString().split(' ')[0].replace(/:/g, '-');
      triggerBlobDownload(jsonStr, `sahanya_pos_backup_${dateStr}_${timeStr}.json`, 'application/json');

      setStatusMessage({
        type: 'success',
        text: 'උපස්ථ ගොනුව (Backup File) සාර්ථකව පරිගණකයට / දුරකථනයට බාගත විය!',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStatusMessage({ type: 'error', text: `බාගත කිරීම අසාර්ථක විය: ${msg}` });
    }
  };

  // Download Full Excel (.xlsx) Workbook (Stock + Sales sheets)
  const handleDownloadFullExcel = () => {
    try {
      const buffer = exportFullExcelBuffer(getActiveStorePhone());
      const dateStr = new Date().toISOString().split('T')[0];
      triggerBlobDownload(
        buffer,
        `sahanya_pos_backup_${dateStr}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      setStatusMessage({
        type: 'success',
        text: 'සම්පූර්ණ Excel Backup ගොනුව (.xlsx) සාර්ථකව බාගත විය!',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStatusMessage({ type: 'error', text: `Excel බාගත කිරීම අසාර්ථක විය: ${msg}` });
    }
  };

  // Download Stock Backup (.json)
  const handleDownloadStockJson = () => {
    try {
      const jsonStr = exportStockBackup();
      const dateStr = new Date().toISOString().split('T')[0];
      triggerBlobDownload(jsonStr, `sahanya_stock_backup_${dateStr}.json`, 'application/json');
      setStatusMessage({
        type: 'success',
        text: `තොග උපස්ථ ගොනුව (${items.length} භාණ්ඩ) සාර්ථකව බාගත විය!`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStatusMessage({ type: 'error', text: `බාගත කිරීම අසාර්ථක විය: ${msg}` });
    }
  };

  // Download Stock Excel (.xlsx)
  const handleDownloadStockExcel = () => {
    if (items.length === 0) {
      setStatusMessage({ type: 'error', text: 'අපනයනය කිරීමට භාණ්ඩ නොමැත.' });
      return;
    }
    try {
      const buffer = exportStockExcelBuffer(items, getActiveStorePhone());
      const dateStr = new Date().toISOString().split('T')[0];
      triggerBlobDownload(
        buffer,
        `sahanya_inventory_stock_${dateStr}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      setStatusMessage({
        type: 'success',
        text: `තොග වාර්තාව (Excel .xlsx — ${items.length} භාණ්ඩ) සාර්ථකව බාගත විය!`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStatusMessage({ type: 'error', text: `Excel බාගත කිරීම අසාර්ථක විය: ${msg}` });
    }
  };

  // Download Sales Backup (.json)
  const handleDownloadSalesJson = () => {
    try {
      const jsonStr = exportSalesBackup();
      const dateStr = new Date().toISOString().split('T')[0];
      triggerBlobDownload(jsonStr, `sahanya_sales_backup_${dateStr}.json`, 'application/json');
      setStatusMessage({
        type: 'success',
        text: `විකුණුම් වාර්තා උපස්ථ ගොනුව (${bills.length} බිල්පත්) සාර්ථකව බාගත විය!`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStatusMessage({ type: 'error', text: `බාගත කිරීම අසාර්ථක විය: ${msg}` });
    }
  };

  // Download Sales Excel (.xlsx)
  const handleDownloadSalesExcel = () => {
    if (bills.length === 0) {
      setStatusMessage({ type: 'error', text: 'අපනයනය කිරීමට විකුණුම් බිල්පත් නොමැත.' });
      return;
    }
    try {
      const buffer = exportSalesExcelBuffer(bills, getActiveStorePhone());
      const dateStr = new Date().toISOString().split('T')[0];
      triggerBlobDownload(
        buffer,
        `sahanya_sales_invoices_${dateStr}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      setStatusMessage({
        type: 'success',
        text: `විකුණුම් බිල්පත් වාර්තාව (Excel .xlsx — ${bills.length} බිල්පත්) සාර්ථකව බාගත විය!`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStatusMessage({ type: 'error', text: `Excel බාගත කිරීම අසාර්ථක විය: ${msg}` });
    }
  };

  // 2. Copy Full Backup JSON to Clipboard
  const handleCopyBackup = () => {
    const jsonStr = exportFullBackup();
    navigator.clipboard.writeText(jsonStr);
    setCopied(true);
    setStatusMessage({
      type: 'success',
      text: 'සම්පූර්ණ උපස්ථ දත්ත පෙළ (Backup JSON Text) Clipboard එකට පිටපත් කරගන්නා ලදී!',
    });
    setTimeout(() => setCopied(false), 2500);
  };

  // Keyboard shortcut: Pressing F5 inside modal triggers immediate backup download
  React.useEffect(() => {
    const handleModalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F5') {
        if (e.ctrlKey || e.metaKey || e.altKey) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        handleDownloadBackup();
      }
    };
    window.addEventListener('keydown', handleModalKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleModalKeyDown, { capture: true });
  }, []);

  // 3. File Selected for Full Restore (.json, .xlsx, .xls, or .csv) -> Parse and Show Preview
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const phone = getActiveStorePhone();
    const reader = new FileReader();

    if (isExcelFile(file.name)) {
      reader.onload = (evt) => {
        const buffer = evt.target?.result as ArrayBuffer;
        const parsed = parseExcelBackupWorkbookBuffer(buffer, phone);
        if (!parsed.success) {
          setStatusMessage({
            type: 'error',
            text: parsed.error || 'Excel ගොනුවෙන් වලංගු POS දත්ත හමු නොවීය.',
          });
          return;
        }
        if (parsed.items.length > 0 && parsed.bills.length === 0) {
          setPendingBackupData(null);
          setPendingSalesUpload(null);
          setPendingStockUpload({
            fileName: file.name,
            count: parsed.items.length,
            items: parsed.items,
            mode: 'merge',
          });
          setStatusMessage({
            type: 'info',
            text: `Excel තොග වාර්තාව හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${parsed.items.length}). පහතින් තහවුරු කර Upload කරන්න.`,
          });
          return;
        }
        if (parsed.bills.length > 0 && parsed.items.length === 0) {
          const rev = parsed.bills.reduce((s, b) => s + (b.grandTotal || 0), 0);
          setPendingBackupData(null);
          setPendingStockUpload(null);
          setPendingSalesUpload({
            fileName: file.name,
            count: parsed.bills.length,
            totalRevenue: rev,
            bills: parsed.bills,
            mode: 'merge',
          });
          setStatusMessage({
            type: 'info',
            text: `Excel විකුණුම් වාර්තාව හඳුනාගැනිණි (${file.name} — බිල්පත් ${parsed.bills.length}). පහතින් තහවුරු කර Upload කරන්න.`,
          });
          return;
        }

        const syntheticJson = JSON.stringify({
          app: 'Lanka POS & Barcode Scale System',
          backupType: 'excel_backup',
          exportedAt: new Date().toISOString(),
          items: parsed.items,
          bills: parsed.bills,
        });
        setPendingStockUpload(null);
        setPendingSalesUpload(null);
        setPendingBackupData({
          itemsCount: parsed.items.length,
          billsCount: parsed.bills.length,
          storeName: storeSettings.storeNameSinhala || storeSettings.storeName,
          exportedAt: new Date().toISOString(),
          rawJson: syntheticJson,
        });
        setStatusMessage({
          type: 'info',
          text: `Excel උපස්ථ ගොනුව හඳුනාගන්නා ලදී (භාණ්ඩ: ${parsed.items.length}, බිල්පත්: ${parsed.bills.length}). තහවුරු කර Restore කරන්න.`,
        });
      };
      reader.readAsArrayBuffer(file);
      e.target.value = '';
      return;
    }

    reader.onload = (evt) => {
      const content = String(evt.target?.result || '');
      const trimmed = content.replace(/^\uFEFF/, '').trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          const rawItems = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.items)
            ? parsed.items
            : null;
          if (!rawItems && !Array.isArray(parsed?.bills)) {
            setStatusMessage({
              type: 'error',
              text: 'මෙම ගොනුවේ නිවැරදි POS තොග හෝ බිල්පත් දත්ත අඩංගු නොවේ (Invalid Backup File).',
            });
            return;
          }
          if (parsed?.backupType === 'stock_report' && Array.isArray(rawItems) && !Array.isArray(parsed?.bills)) {
            const parsedStock = parseStockReportContent(trimmed, phone);
            if (parsedStock.success) {
              setPendingBackupData(null);
              setPendingSalesUpload(null);
              setPendingStockUpload({
                fileName: file.name,
                count: parsedStock.items.length,
                items: parsedStock.items,
                mode: 'merge',
                isCrossStore: parsedStock.isCrossStore,
                sourceStoreName: parsedStock.sourceStoreName,
              });
              setStatusMessage({
                type: 'info',
                text: parsedStock.isCrossStore
                  ? `වෙනත් ආයතනයක තොග ලැයිස්තුවක් හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${parsedStock.items.length}). භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය වේ.`
                  : `තොග උපස්ථ ගොනුව හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${parsedStock.items.length}). පහතින් තහවුරු කර Upload කරන්න.`,
              });
              return;
            }
          }
          if (parsed?.backupType === 'sales_report' && Array.isArray(parsed?.bills) && !Array.isArray(parsed?.items)) {
            const parsedSales = parseSalesReportContent(trimmed, phone);
            if (parsedSales.success) {
              setPendingBackupData(null);
              setPendingStockUpload(null);
              setPendingSalesUpload({
                fileName: file.name,
                count: parsedSales.bills.length,
                totalRevenue: parsedSales.totalRevenue,
                bills: parsedSales.bills,
                mode: 'merge',
              });
              setStatusMessage({
                type: 'info',
                text: `විකුණුම් උපස්ථ ගොනුව හඳුනාගැනිණි (${file.name} — බිල්පත් ${parsedSales.bills.length}). පහතින් තහවුරු කර Upload කරන්න.`,
              });
              return;
            }
          }

          const isCrossStore = detectCrossStoreBackup(parsed, phone);
          setPendingStockUpload(null);
          setPendingSalesUpload(null);
          setPendingBackupData({
            itemsCount: Array.isArray(rawItems) ? rawItems.length : 0,
            billsCount: Array.isArray(parsed?.bills) ? parsed.bills.length : 0,
            storeName: parsed?.settings?.storeNameSinhala || parsed?.settings?.storeName,
            exportedAt: parsed?.exportedAt,
            rawJson: trimmed,
            isCrossStore,
          });
          setStatusMessage({
            type: 'info',
            text: isCrossStore
              ? `වෙනත් ආයතනයක උපස්ථ ගොනුවක් හඳුනාගැනිණි (භාණ්ඩ: ${
                  Array.isArray(rawItems) ? rawItems.length : 0
                }). භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය වේ — ආයතනික තොරතුරු ඇතුළත් නොවේ.`
              : `උපස්ථ ගොනුව හඳුනාගන්නා ලදී. තහවුරු කර Restore කරන්න (Items: ${
                  Array.isArray(rawItems) ? rawItems.length : 0
                }, Bills: ${Array.isArray(parsed?.bills) ? parsed.bills.length : 0})`,
          });
          return;
        } catch {
          // Fall through to CSV auto-detection
        }
      }

      // Auto-detect CSV (Stock CSV vs Sales CSV)
      const stockRes = parseStockReportContent(trimmed, phone);
      if (stockRes.success && stockRes.items.length > 0) {
        setPendingBackupData(null);
        setPendingSalesUpload(null);
        setPendingStockUpload({
          fileName: file.name,
          count: stockRes.items.length,
          items: stockRes.items,
          mode: 'merge',
          isCrossStore: stockRes.isCrossStore,
          sourceStoreName: stockRes.sourceStoreName,
        });
        setStatusMessage({
          type: 'info',
          text: stockRes.isCrossStore
            ? `වෙනත් ආයතනයක තොග වාර්තාවක් හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${stockRes.items.length}). භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය වේ.`
            : `CSV තොග වාර්තාව හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${stockRes.items.length}). පහතින් තහවුරු කර Upload කරන්න.`,
        });
        return;
      }

      const salesRes = parseSalesReportContent(trimmed, phone);
      if (salesRes.success && salesRes.bills.length > 0) {
        setPendingBackupData(null);
        setPendingStockUpload(null);
        setPendingSalesUpload({
          fileName: file.name,
          count: salesRes.bills.length,
          totalRevenue: salesRes.totalRevenue,
          bills: salesRes.bills,
          mode: 'merge',
        });
        setStatusMessage({
          type: 'info',
          text: `CSV විකුණුම් වාර්තාව හඳුනාගැනිණි (${file.name} — බිල්පත් ${salesRes.bills.length}). පහතින් තහවුරු කර Upload කරන්න.`,
        });
        return;
      }

      setStatusMessage({
        type: 'error',
        text: 'ගොනුව කියවීමේ දෝෂයකි. කරුණාකර වලංගු .json, .csv, හෝ .xlsx/.xls ගොනුවක් තෝරන්න.',
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // File Selected for Separate Stock Report Upload (.xlsx, .xls, .csv, or .json)
  const handleStockFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();

    if (isExcelFile(file.name)) {
      reader.onload = (evt) => {
        const buffer = evt.target?.result as ArrayBuffer;
        const parsed = parseStockWorkbookBuffer(buffer);
        if (!parsed.success) {
          setStatusMessage({
            type: 'error',
            text: parsed.error || 'Excel තොග වාර්තාව කියවීමේ දෝෂයකි (.xlsx / .xls).',
          });
          return;
        }
        setPendingBackupData(null);
        setPendingSalesUpload(null);
        setPendingStockUpload({
          fileName: file.name,
          count: parsed.items.length,
          items: parsed.items,
          mode: 'merge',
        });
        setStatusMessage({
          type: 'info',
          text: `Excel තොග වාර්තාව හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${parsed.items.length}). පහතින් තහවුරු කර Upload කරන්න.`,
        });
      };
      reader.readAsArrayBuffer(file);
      e.target.value = '';
      return;
    }

    reader.onload = (evt) => {
      const content = String(evt.target?.result || '');
      const activePhone = getActiveStorePhone();
      const parsed = parseStockReportContent(content, activePhone);
      if (!parsed.success) {
        setStatusMessage({
          type: 'error',
          text: parsed.error || 'තොග වාර්තාව කියවීමේ දෝෂයකි (.xlsx, .xls, .csv හෝ .json ගොනුවක් තෝරන්න).',
        });
        return;
      }
      setPendingBackupData(null);
      setPendingSalesUpload(null);
      setPendingStockUpload({
        fileName: file.name,
        count: parsed.items.length,
        items: parsed.items,
        mode: 'merge',
        isCrossStore: parsed.isCrossStore,
        sourceStoreName: parsed.sourceStoreName,
      });
      setStatusMessage({
        type: 'info',
        text: parsed.isCrossStore
          ? `වෙනත් ආයතනයක තොග ලැයිස්තුවක් හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${parsed.items.length}). භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය වේ — ආයතනික තොරතුරු ඇතුළත් නොවේ.`
          : `තොග වාර්තාව හඳුනාගැනිණි (${file.name} — භාණ්ඩ ${parsed.items.length}). පහතින් තහවුරු කර Upload කරන්න.`,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // File Selected for Separate Sales Report Upload (.xlsx, .xls, .csv, or .json)
  const handleSalesFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    const phone = getActiveStorePhone();

    if (isExcelFile(file.name)) {
      reader.onload = (evt) => {
        const buffer = evt.target?.result as ArrayBuffer;
        const parsed = parseSalesWorkbookBuffer(buffer, phone);
        if (!parsed.success) {
          setStatusMessage({
            type: 'error',
            text: parsed.error || 'Excel විකුණුම් වාර්තාව කියවීමේ දෝෂයකි (.xlsx / .xls).',
          });
          return;
        }
        setPendingBackupData(null);
        setPendingStockUpload(null);
        setPendingSalesUpload({
          fileName: file.name,
          count: parsed.bills.length,
          totalRevenue: parsed.totalRevenue,
          bills: parsed.bills,
          mode: 'merge',
        });
        setStatusMessage({
          type: 'info',
          text: `Excel විකුණුම් වාර්තාව හඳුනාගැනිණි (${file.name} — බිල්පත් ${parsed.bills.length}). පහතින් තහවුරු කර Upload කරන්න.`,
        });
      };
      reader.readAsArrayBuffer(file);
      e.target.value = '';
      return;
    }

    reader.onload = (evt) => {
      const content = String(evt.target?.result || '');
      const parsed = parseSalesReportContent(content, phone);
      if (!parsed.success) {
        setStatusMessage({
          type: 'error',
          text: parsed.error || 'විකුණුම් වාර්තාව කියවීමේ දෝෂයකි (.xlsx, .xls, .csv හෝ .json ගොනුවක් තෝරන්න).',
        });
        return;
      }
      setPendingBackupData(null);
      setPendingStockUpload(null);
      setPendingSalesUpload({
        fileName: file.name,
        count: parsed.bills.length,
        totalRevenue: parsed.totalRevenue,
        bills: parsed.bills,
        mode: 'merge',
      });
      setStatusMessage({
        type: 'info',
        text: `විකුණුම් වාර්තාව හඳුනාගැනිණි (${file.name} — බිල්පත් ${parsed.bills.length}). පහතින් තහවුරු කර Upload කරන්න.`,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Execute Separate Stock Upload
  const handleExecuteStockUpload = async () => {
    if (!pendingStockUpload || uploadingReport) return;
    setUploadingReport(true);
    try {
      const phone = getActiveStorePhone();
      const res = importParsedStockItems(pendingStockUpload.items, pendingStockUpload.mode, phone, {
        catalogOnly: Boolean(pendingStockUpload.isCrossStore),
      });
      if (res.success) {
        if (res.items) {
          await saveAllItemsInstantly(res.items, phone).catch(() => {});
        }
        await syncWithServer(phone).catch(() => {});
        setPendingStockUpload(null);
        setStatusMessage({ type: 'success', text: res.message });
        onDataRestored();
      } else {
        setStatusMessage({ type: 'error', text: res.message });
      }
    } finally {
      setUploadingReport(false);
    }
  };

  // Execute Separate Sales Upload
  const handleExecuteSalesUpload = async () => {
    if (!pendingSalesUpload || uploadingReport) return;
    setUploadingReport(true);
    try {
      const phone = getActiveStorePhone();
      const res = importParsedSalesBills(pendingSalesUpload.bills, pendingSalesUpload.mode, phone);
      if (res.success) {
        if (res.bills && res.bills.length > 0) {
          await pushLocalBillsToServer(res.bills, phone).catch(() => {});
        }
        await syncWithServer(phone).catch(() => {});
        setPendingSalesUpload(null);
        setStatusMessage({ type: 'success', text: res.message });
        onDataRestored();
      } else {
        setStatusMessage({ type: 'error', text: res.message });
      }
    } finally {
      setUploadingReport(false);
    }
  };

  // 4. Confirm and Execute Full Restore
  const handleExecuteRestore = () => {
    if (!pendingBackupData) return;
    const phone = getActiveStorePhone();
    const res = importFullBackup(pendingBackupData.rawJson, phone, {
      catalogOnly: Boolean(pendingBackupData.isCrossStore),
    });
    if (res.success) {
      syncWithServer(phone).catch(() => {});
      setStatusMessage({
        type: 'success',
        text: '✅ ' + res.message,
      });
      setPendingBackupData(null);
      setTimeout(() => {
        onDataRestored();
        onClose();
      }, 1200);
    } else {
      setStatusMessage({
        type: 'error',
        text: '❌ ' + res.message,
      });
    }
  };

  // 5. Restore from Text Input
  const handleRestoreFromText = () => {
    if (!jsonTextInput.trim()) {
      setStatusMessage({ type: 'error', text: 'කරුණාකර Backup JSON පෙළ ඇතුළත් කරන්න.' });
      return;
    }
    try {
      const parsed = JSON.parse(jsonTextInput.trim());
      if (!parsed.items || !Array.isArray(parsed.items)) {
        setStatusMessage({ type: 'error', text: 'වලංගු නොවන උපස්ථ JSON දත්තයකි.' });
        return;
      }
      const phone = getActiveStorePhone();
      const res = importFullBackup(jsonTextInput.trim(), phone);
      if (res.success) {
        syncWithServer(phone).catch(() => {});
        setStatusMessage({ type: 'success', text: '✅ ' + res.message });
        setJsonTextInput('');
        setTimeout(() => {
          onDataRestored();
          onClose();
        }, 1200);
      } else {
        setStatusMessage({ type: 'error', text: '❌ ' + res.message });
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'JSON Format දෝෂයකි. නිවැරදි JSON එකක් Paste කරන්න.' });
    }
  };

  // 6. Export Stock to Excel/CSV (Blob UTF-8)
  const handleExportStockCSV = () => {
    if (items.length === 0) {
      setStatusMessage({ type: 'error', text: 'අපනයනය කිරීමට භාණ්ඩ නොමැත.' });
      return;
    }

    const headers = [
      'Barcode',
      'Name Sinhala',
      'Name English',
      'Category',
      'Unit',
      'Is Weighed',
      'Buying Price (LKR)',
      'Selling Price (LKR)',
      'Current Stock',
      'Min Stock Alert',
      'Stock Valuation Cost',
      'Stock Valuation Selling',
    ];

    const rows = items.map((i) => [
      `"${(i.barcode || '').replace(/"/g, '""')}"`,
      `"${(i.nameSinhala || '').replace(/"/g, '""')}"`,
      `"${(i.nameEnglish || '').replace(/"/g, '""')}"`,
      `"${(i.category || '').replace(/"/g, '""')}"`,
      `"${(i.unit || 'pcs').replace(/"/g, '""')}"`,
      i.isWeighed ? 'Yes' : 'No',
      (Number(i.buyingPrice) || 0).toFixed(2),
      (Number(i.sellingPrice) || 0).toFixed(2),
      (Number(i.stockQuantity) || 0).toFixed(3),
      i.minStockAlert ?? 5,
      ((Number(i.stockQuantity) || 0) * (Number(i.buyingPrice) || 0)).toFixed(2),
      ((Number(i.stockQuantity) || 0) * (Number(i.sellingPrice) || 0)).toFixed(2),
    ]);

    const csvBody = '\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    triggerBlobDownload(
      csvBody,
      `sahanya_inventory_stock_${new Date().toISOString().split('T')[0]}.csv`,
      'text/csv;charset=utf-8;'
    );

    setStatusMessage({
      type: 'success',
      text: 'තොග වාර්තාව (Stock CSV/Excel) සාර්ථකව බාගත විය!',
    });
  };

  // 7. Export Sales to Excel/CSV (Blob UTF-8)
  const handleExportSalesCSV = () => {
    if (bills.length === 0) {
      setStatusMessage({ type: 'error', text: 'අපනයනය කිරීමට විකුණුම් බිල්පත් නොමැත.' });
      return;
    }

    const headers = [
      'Invoice Number',
      'Date',
      'Time',
      'Cashier',
      'Customer Name',
      'Customer Phone',
      'Items Count',
      'Subtotal',
      'Discount',
      'Tax',
      'Grand Total',
      'Profit',
      'Payment Method',
    ];

    const rows = bills.map((b) => [
      `"${(b.invoiceNumber || '').replace(/"/g, '""')}"`,
      `"${(b.date || '').replace(/"/g, '""')}"`,
      `"${(b.time || '').replace(/"/g, '""')}"`,
      `"${(b.cashierName || '').replace(/"/g, '""')}"`,
      `"${(b.customerName || '').replace(/"/g, '""')}"`,
      `"${(b.customerPhone || '').replace(/"/g, '""')}"`,
      b.items.length,
      (Number(b.subtotal) || 0).toFixed(2),
      (Number(b.discountTotal) || 0).toFixed(2),
      (Number(b.taxTotal) || 0).toFixed(2),
      (Number(b.grandTotal) || 0).toFixed(2),
      (Number(b.profit) || 0).toFixed(2),
      `"${(b.paymentMethod || 'cash').replace(/"/g, '""')}"`,
    ]);

    const csvBody = '\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    triggerBlobDownload(
      csvBody,
      `sahanya_sales_invoices_${new Date().toISOString().split('T')[0]}.csv`,
      'text/csv;charset=utf-8;'
    );

    setStatusMessage({
      type: 'success',
      text: 'විකුණුම් බිල්පත් වාර්තාව (Sales CSV/Excel) සාර්ථකව බාගත විය!',
    });
  };

  return (
    <div
      id="backup-restore-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl p-5 sm:p-6 shadow-2xl flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-950">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-100 text-base sm:text-lg">
                  දත්ත උපස්ථ කිරීම සහ ප්‍රතිසාධනය (Backup & Restore)
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-600/70 font-mono text-[10px] font-bold">
                  Shortcut: F5
                </span>
              </div>
              <p className="text-xs text-slate-400">
                සම්පූර්ණ Backup, තොග වාර්තා සහ විකුණුම් වාර්තා වෙන වෙනම බාගත / Upload කළ හැක
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="backup-back-to-pos-btn"
              onClick={onBackToPos || onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>ආපසු POS</span>
            </button>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white font-bold p-1 text-lg cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Status Notification Banner */}
        {statusMessage && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 animate-fadeIn ${
              statusMessage.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
                : statusMessage.type === 'error'
                ? 'bg-rose-950/80 border-rose-500/60 text-rose-300'
                : 'bg-indigo-950/80 border-indigo-500/60 text-indigo-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
            <button
              onClick={() => setStatusMessage(null)}
              className="text-slate-400 hover:text-white"
            >
              ✕
            </button>
          </div>
        )}

        {/* Current Database Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950 p-3.5 rounded-xl border border-slate-800 text-xs">
          <div>
            <span className="text-slate-500 block">ලියාපදිංචි භාණ්ඩ (SKUs):</span>
            <span className="text-base font-bold text-emerald-400 font-mono">
              {items.length} භාණ්ඩ
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">නිකුත් කළ බිල්පත්:</span>
            <span className="text-base font-bold text-indigo-400 font-mono">
              {bills.length} බිල්පත්
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">තොග වටිනාකම:</span>
            <span className="text-sm font-bold text-slate-200 font-mono">
              Rs.{' '}
              {formatLKR(
                items.reduce((acc, i) => acc + i.stockQuantity * i.sellingPrice, 0)
              )}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">ආයතනය:</span>
            <span className="text-xs font-bold text-amber-300 truncate block">
              {storeSettings.storeNameSinhala || storeSettings.storeName}
            </span>
          </div>
        </div>

        {/* Pending Full Backup Restore Preview */}
        {pendingBackupData && (
          <div className={`p-4 rounded-xl flex flex-col gap-3 border-2 ${pendingBackupData.isCrossStore ? 'bg-indigo-950/50 border-indigo-500/70' : 'bg-amber-950/40 border-amber-500/70'}`}>
            <div className={`flex items-center gap-2 font-bold text-sm ${pendingBackupData.isCrossStore ? 'text-indigo-200' : 'text-amber-300'}`}>
              <AlertTriangle className={`w-5 h-5 ${pendingBackupData.isCrossStore ? 'text-indigo-400' : 'text-amber-400'}`} />
              <span>
                {pendingBackupData.isCrossStore
                  ? 'වෙනත් ආයතනයක භාණ්ඩ ලැයිස්තුව ආනයනය කිරීම තහවුරු කරන්න'
                  : 'සම්පූර්ණ උපස්ථ ගොනුව ප්‍රතිසාධනය කිරීමේ තහවුරු කිරීම (Confirm Restore)'}
              </span>
            </div>
            {pendingBackupData.isCrossStore ? (
              <p className="text-xs text-slate-200 leading-relaxed">
                තෝරාගත් ගොනුවේ <strong>{pendingBackupData.itemsCount} භාණ්ඩ</strong> හඳුනාගැනිණි.
                <br />
                <span className="text-emerald-300 font-semibold">
                  ✓ භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය වේ.
                </span>{' '}
                <span className="text-amber-200">
                  එම ආයතනයේ නම, ලිපිනය, දුරකථන/බැංකු තොරතුරු, බිල්පත් හෝ ගනුදෙනුකරුවන් කිසිවක් ඔබගේ ආයතනයට ඇතුළත් කරන්නේ නැත.
                </span>
              </p>
            ) : (
              <p className="text-xs text-slate-300">
                තෝරාගත් ගොනුවේ <strong>{pendingBackupData.itemsCount} භාණ්ඩ</strong> සහ{' '}
                <strong>{pendingBackupData.billsCount} බිල්පත්</strong> අඩංගු වේ (ආයතනය:{' '}
                {pendingBackupData.storeName || 'N/A'}).
              </p>
            )}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleExecuteRestore}
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 shadow-lg shadow-emerald-950 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {pendingBackupData.isCrossStore
                    ? 'ඔව්, භාණ්ඩ නම් හා මිල ගණන් පමණක් එක් කරන්න'
                    : 'ඔව්, දත්ත නැවත Restore කරන්න (Confirm)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPendingBackupData(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium py-2 px-3 rounded-xl cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
            </div>
          </div>
        )}

        {/* Pending Separate Stock Report Upload Preview */}
        {pendingStockUpload && (
          <div className="bg-emerald-950/40 border-2 border-emerald-500/70 p-4 rounded-xl flex flex-col gap-3">
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
              <Boxes className="w-5 h-5 text-emerald-400" />
              <span>තොග වාර්තාව Upload කිරීම තහවුරු කරන්න (Confirm Stock Upload)</span>
            </div>
            <p className="text-xs text-slate-300">
              ගොනුව: <strong>{pendingStockUpload.fileName}</strong> · හඳුනාගත් භාණ්ඩ:{' '}
              <strong className="text-emerald-300">{pendingStockUpload.count}</strong>{' '}
              {pendingStockUpload.isCrossStore
                ? '(වෙනත් ආයතනයක ලැයිස්තුවකි — භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය වේ; ආයතනික තොරතුරු ඇතුළත් නොවේ)'
                : '(විකුණුම් බිල්පත් හෝ ආයතන තොරතුරු වෙනස් නොවේ)'}
            </p>
            {!pendingStockUpload.isCrossStore && (
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setPendingStockUpload((p) => (p ? { ...p, mode: 'merge' } : p))}
                  className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                    pendingStockUpload.mode === 'merge'
                      ? 'bg-emerald-600 text-white border-emerald-400'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  පවතින තොග සමඟ ඒකාබද්ධ කරන්න (Merge)
                </button>
                <button
                  type="button"
                  onClick={() => setPendingStockUpload((p) => (p ? { ...p, mode: 'replace' } : p))}
                  className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                    pendingStockUpload.mode === 'replace'
                      ? 'bg-rose-600 text-white border-rose-400'
                      : 'bg-slate-900 text-slate-300 border-slate-700'
                  }`}
                >
                  සම්පූර්ණයෙන් ප්‍රතිස්ථාපනය කරන්න (Replace)
                </button>
              </div>
            )}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                id="confirm-stock-upload-btn"
                disabled={uploadingReport}
                onClick={handleExecuteStockUpload}
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{uploadingReport ? 'Upload වෙමින්...' : 'ඔව්, තොග වාර්තාව Upload කරන්න'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingStockUpload(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium py-2 px-3 rounded-xl cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
            </div>
          </div>
        )}

        {/* Pending Separate Sales Report Upload Preview */}
        {pendingSalesUpload && (
          <div className="bg-blue-950/40 border-2 border-blue-500/70 p-4 rounded-xl flex flex-col gap-3">
            <div className="flex items-center gap-2 text-blue-300 font-bold text-sm">
              <Receipt className="w-5 h-5 text-blue-400" />
              <span>විකුණුම් වාර්තාව Upload කිරීම තහවුරු කරන්න (Confirm Sales Upload)</span>
            </div>
            <p className="text-xs text-slate-300">
              ගොනුව: <strong>{pendingSalesUpload.fileName}</strong> · හඳුනාගත් බිල්පත්:{' '}
              <strong className="text-blue-300">{pendingSalesUpload.count}</strong> · මුළු විකුණුම්:{' '}
              <strong className="font-mono text-emerald-300">Rs. {formatLKR(pendingSalesUpload.totalRevenue)}</strong> (තොග ප්‍රමාණ හෝ ආයතන තොරතුරු වෙනස් නොවේ)
            </p>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingSalesUpload((p) => (p ? { ...p, mode: 'merge' } : p))}
                className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                  pendingSalesUpload.mode === 'merge'
                    ? 'bg-blue-600 text-white border-blue-400'
                    : 'bg-slate-900 text-slate-300 border-slate-700'
                }`}
              >
                පවතින බිල්පත් සමඟ ඒකාබද්ධ කරන්න (Merge)
              </button>
              <button
                type="button"
                onClick={() => setPendingSalesUpload((p) => (p ? { ...p, mode: 'replace' } : p))}
                className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                  pendingSalesUpload.mode === 'replace'
                    ? 'bg-rose-600 text-white border-rose-400'
                    : 'bg-slate-900 text-slate-300 border-slate-700'
                }`}
              >
                සම්පූර්ණයෙන් ප්‍රතිස්ථාපනය කරන්න (Replace)
              </button>
            </div>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                id="confirm-sales-upload-btn"
                disabled={uploadingReport}
                onClick={handleExecuteSalesUpload}
                className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{uploadingReport ? 'Upload වෙමින්...' : 'ඔව්, විකුණුම් වාර්තාව Upload කරන්න'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingSalesUpload(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium py-2 px-3 rounded-xl cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
            </div>
          </div>
        )}

        {/* Section 1: Separate Stock & Sales Reports Backup & Upload */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Stock Report Card */}
          <div className="bg-slate-950 p-4 rounded-xl border border-emerald-500/30 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-emerald-300 text-sm flex items-center gap-2">
                <Boxes className="w-4 h-4 text-emerald-400" />
                <span>තොග වාර්තා (Stock Backup / Upload)</span>
              </h4>
            </div>
            <p className="text-xs text-slate-400">
              තොග දත්ත පමණක් වෙනම Backup (.json / .xlsx / .csv) කර බාගත කිරීම හෝ පෙර Backup කළ CSV / Excel / JSON තොග වාර්තාවක් Upload කිරීම.
            </p>
            <input
              type="file"
              ref={stockFileInputRef}
              accept=".json,.csv,.xlsx,.xls,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              onChange={handleStockFileSelected}
              className="hidden"
            />
            <div className="flex flex-col gap-2 pt-1">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  id="export-stock-json-btn"
                  type="button"
                  onClick={handleDownloadStockJson}
                  className="bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] font-semibold py-2 px-2 rounded-lg border border-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>JSON</span>
                </button>
                <button
                  id="export-stock-xlsx-btn"
                  type="button"
                  onClick={handleDownloadStockExcel}
                  className="bg-slate-800 hover:bg-slate-700 text-emerald-200 text-[11px] font-semibold py-2 px-2 rounded-lg border border-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Excel</span>
                </button>
                <button
                  id="export-stock-excel-csv-btn"
                  type="button"
                  onClick={handleExportStockCSV}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold py-2 px-2 rounded-lg border border-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>CSV</span>
                </button>
              </div>
              <button
                id="upload-stock-report-btn"
                type="button"
                onClick={() => stockFileInputRef.current?.click()}
                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 shadow-md cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>තොග වාර්තාව Upload (.xlsx / .csv / .json)</span>
              </button>
            </div>
          </div>

          {/* Sales Report Card */}
          <div className="bg-slate-950 p-4 rounded-xl border border-blue-500/30 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-blue-300 text-sm flex items-center gap-2">
                <Receipt className="w-4 h-4 text-blue-400" />
                <span>විකුණුම් වාර්තා (Sales Backup / Upload)</span>
              </h4>
            </div>
            <p className="text-xs text-slate-400">
              විකුණුම් බිල්පත් වාර්තා පමණක් වෙනම Backup (.json / .xlsx / .csv) කිරීම හෝ Backup කළ CSV / Excel / JSON විකුණුම් වාර්තාවක් Upload කිරීම.
            </p>
            <input
              type="file"
              ref={salesFileInputRef}
              accept=".json,.csv,.xlsx,.xls,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              onChange={handleSalesFileSelected}
              className="hidden"
            />
            <div className="flex flex-col gap-2 pt-1">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  id="export-sales-json-btn"
                  type="button"
                  onClick={handleDownloadSalesJson}
                  className="bg-slate-800 hover:bg-slate-700 text-blue-300 text-[11px] font-semibold py-2 px-2 rounded-lg border border-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>JSON</span>
                </button>
                <button
                  id="export-sales-xlsx-btn"
                  type="button"
                  onClick={handleDownloadSalesExcel}
                  className="bg-slate-800 hover:bg-slate-700 text-blue-200 text-[11px] font-semibold py-2 px-2 rounded-lg border border-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>Excel</span>
                </button>
                <button
                  id="export-sales-excel-csv-btn"
                  type="button"
                  onClick={handleExportSalesCSV}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold py-2 px-2 rounded-lg border border-slate-700 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>CSV</span>
                </button>
              </div>
              <button
                id="upload-sales-report-btn"
                type="button"
                onClick={() => salesFileInputRef.current?.click()}
                className="w-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 shadow-md cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>විකුණුම් වාර්තාව Upload (.xlsx / .csv / .json)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Section 2: Full System Backup Operations (Download / Copy) */}
        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-200 text-sm flex items-center gap-2">
              <Download className="w-4 h-4 text-emerald-400" />
              <span>සම්පූර්ණ පද්ධති Backup ගොනුව බාගත කිරීම (Full System Backup)</span>
            </h4>
            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold">
              ආරක්ෂිතයි
            </span>
          </div>
          <p className="text-xs text-slate-400">
            පද්ධතියේ ඇති සියලුම භාණ්ඩ, මිල ගණන්, තොග ප්‍රමාණ, විකුණුම් බිල්පත් සහ සැකසුම් `.json` හෝ Excel (`.xlsx`) ගොනුවක් ලෙස බාගත කරන්න.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              id="download-json-backup-btn"
              type="button"
              onClick={handleDownloadBackup}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 shadow-lg shadow-emerald-950 transition-all cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>සම්පූර්ණ Backup (.json)</span>
              <span className="bg-emerald-800/80 px-1.5 py-0.5 rounded text-[10px] font-mono">F5</span>
            </button>

            <button
              id="download-full-excel-backup-btn"
              type="button"
              onClick={handleDownloadFullExcel}
              className="bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 transition-all cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>සම්පූර්ණ Excel Backup (.xlsx)</span>
            </button>

            <button
              id="copy-json-backup-btn"
              type="button"
              onClick={handleCopyBackup}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold py-2.5 px-4 rounded-xl border border-slate-700 flex items-center gap-2 transition-all cursor-pointer"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4 text-slate-400" />
              )}
              <span>{copied ? 'පිටපත් විය (Copied!)' : 'Backup JSON Copy'}</span>
            </button>
          </div>
        </div>

        {/* Section 3: Full System Restore from File */}
        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-200 text-sm flex items-center gap-2">
              <Upload className="w-4 h-4 text-indigo-400" />
              <span>Backup ගොනුවක් තෝරා Upload / Restore කිරීම (Full & Excel / CSV)</span>
            </h4>
          </div>
          <p className="text-xs text-slate-400">
            පෙර බාගත කරගත් `.json`, `.csv`, හෝ Excel (`.xlsx` / `.xls`) උපස්ථ ගොනුවක් තෝරා දත්ත නැවත ලබාගන්න.
          </p>

          <input
            type="file"
            ref={fileInputRef}
            accept=".json,.csv,.xlsx,.xls,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={handleFileChange}
            className="hidden"
          />

          <div>
            <button
              id="select-backup-file-btn"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2.5 px-4 rounded-xl flex items-center gap-2 shadow-lg shadow-indigo-950 transition-all cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Backup File එක තෝරන්න (.json / .xlsx / .csv)</span>
            </button>
          </div>
        </div>

        {/* Section 4: Manual Paste JSON Restore */}
        <details className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 text-xs">
          <summary className="font-semibold text-slate-300 cursor-pointer hover:text-white">
            📝 අතින් JSON පෙළ Paste කර Restore කරන්න (Advanced Paste)
          </summary>
          <div className="flex flex-col gap-2 pt-3">
            <textarea
              rows={4}
              placeholder="Backup JSON දත්ත මෙතැනට Paste කරන්න..."
              value={jsonTextInput}
              onChange={(e) => setJsonTextInput(e.target.value)}
              className="w-full bg-slate-900 text-slate-200 font-mono text-[11px] p-2.5 rounded-lg border border-slate-700 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={handleRestoreFromText}
              className="self-start bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-3 py-1.5 rounded-lg border border-slate-700 transition-colors cursor-pointer"
            >
              Paste කළ දත්ත Restore කරන්න
            </button>
          </div>
        </details>
      </div>
    </div>
  );
};
