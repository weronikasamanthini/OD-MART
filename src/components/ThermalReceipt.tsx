import React, { useRef, useState } from 'react';
import { Bill } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { useLanguage } from '../context/LanguageContext';
import {
  Printer,
  Share2,
  ArrowLeft,
  Bluetooth,
  Zap,
  MessageSquare,
  Copy,
  Check,
  Eye,
  Globe,
  Download,
  Loader2,
} from 'lucide-react';
import {
  generateBillReceiptJpg,
  ReceiptJpgResult,
  shareJpgViaWhatsApp,
  triggerJpgDownload,
} from '../utils/receiptImage';
import {
  BluetoothRasterMode,
  NativeBluetoothDevice,
  generateBillShareMessage,
  getBluetoothRasterMode,
  getLocalizedItemName,
  getNativePairedBluetoothPrinters,
  getSavedNativePrinterAddress,
  getSavedNativePrinterName,
  hasNativeBluetoothPermission,
  isNativeAndroidBluetoothAvailable,
  printViaWebBluetooth5805DD,
  printViaCachedBluetooth5805DDSilent,
  requestNativeBluetoothPermission,
  sanitizeToEnglish,
  setBluetoothRasterMode,
  toEscPosAscii,
} from '../utils/bluetoothPrinter';
import { QRCodeSVG } from 'qrcode.react';
import {
  printDirectAlreadyConnectedSilent,
  isWebSerialSupported,
  isWebUsbSupported,
} from '../utils/directUsbPrinter';
import { buildOnlineStoreQrUrl } from '../utils/onlineOrderUrl';
import { loadStoreSettings, loadCustomers } from '../utils/storage';

interface ThermalReceiptProps {
  bill: Bill;
  onClose?: () => void;
  onPrint?: (paperSize?: '80mm' | '58mm') => void;
  autoPrint?: boolean;
}

export const ThermalReceipt: React.FC<ThermalReceiptProps> = ({ bill, onClose, onPrint, autoPrint }) => {
  const { language, toggleLanguage } = useLanguage();
  const [paperSize, setPaperSize] = useState<'80mm' | '58mm'>('80mm');
  const [customerPhone, setCustomerPhone] = useState(bill.customerPhone || '');
  const [isPrinting, setIsPrinting] = useState(false);
  const [isBluetoothPrinting, setIsBluetoothPrinting] = useState(false);
  const [directSilentPrint, setDirectSilentPrint] = useState<boolean>(() => {
    return localStorage.getItem('pos_direct_silent_print') !== 'false';
  });
  const [bluetoothStatus, setBluetoothStatus] = useState<{
    text: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);
  const [btRasterMode, setBtRasterMode] = useState<BluetoothRasterMode>(() =>
    getBluetoothRasterMode()
  );
  const hasNativeBt = isNativeAndroidBluetoothAvailable();
  const [nativePrinters, setNativePrinters] = useState<NativeBluetoothDevice[]>([]);
  const [showNativePicker, setShowNativePicker] = useState(false);
  const [savedNativeName, setSavedNativeName] = useState<string>(() =>
    hasNativeBt ? getSavedNativePrinterName() : ''
  );

  const receiptRef = useRef<HTMLDivElement>(null);
  const languageRef = useRef(language);
  languageRef.current = language;

  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';

  const fallbackSettings = loadStoreSettings(bill.storePhone || bill.storeSettings?.phone);
  const store = {
    ...fallbackSettings,
    ...(bill.storeSettings || {}),
    logoUrl: bill.storeSettings?.logoUrl || fallbackSettings.logoUrl,
    paymentQrUrl: bill.storeSettings?.paymentQrUrl || fallbackSettings.paymentQrUrl,
  };
  const effectiveStorePhoneForCust = bill.storePhone || store.phone || store.displayPhone;
  const resolvedCustomerAddress = React.useMemo(() => {
    const directAddr = (bill.customerAddress || '').trim();
    if (directAddr) return directAddr;
    if (!bill.customerPhone && !bill.customerName) return '';
    try {
      const customers = loadCustomers(effectiveStorePhoneForCust);
      const cleanBillPhone = bill.customerPhone ? bill.customerPhone.replace(/[^0-9]/g, '') : '';
      const matched = customers.find((c) => {
        if (cleanBillPhone && c.phone) {
          const cClean = c.phone.replace(/[^0-9]/g, '');
          if (cClean === cleanBillPhone || cClean.endsWith(cleanBillPhone) || cleanBillPhone.endsWith(cClean)) {
            return Boolean(c.address?.trim());
          }
        }
        if (bill.customerName && c.name) {
          return c.name.trim().toLowerCase() === bill.customerName.trim().toLowerCase() && Boolean(c.address?.trim());
        }
        return false;
      });
      return matched?.address?.trim() || '';
    } catch {
      return '';
    }
  }, [bill.customerAddress, bill.customerPhone, bill.customerName, effectiveStorePhoneForCust]);
  const effectiveBill: Bill =
    resolvedCustomerAddress && !bill.customerAddress
      ? { ...bill, customerAddress: resolvedCustomerAddress }
      : bill;
  const storePhone = store.displayPhone || store.phone || '0761402409';
  const storeNameSinhala = store.storeNameSinhala || store.storeName || 'OD MART';
  const storeNameEnglish = sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART');
  const storeCityEnglish = store.city ? sanitizeToEnglish(store.city, '') : '';
  const storeCitySinhala = (store.city || '').trim();
  const onlineOrderQrUrl = buildOnlineStoreQrUrl(storePhone);

  const formatReceiptUnit = (unit: string) => {
    const raw = String(unit || '').trim();
    if (!isSi) return raw;
    const lower = raw.toLowerCase();
    if (lower === 'pcs' || lower === 'pc') return 'කෑලි';
    if (lower === 'packet' || lower === 'pkt') return 'පැකට්';
    if (lower === 'bottle' || lower === 'btl') return 'බෝතල්';
    if (lower === 'box') return 'පෙට්ටි';
    if (lower === 'tin') return 'ටින්';
    if (lower === 'bag') return 'බෑග්';
    if (lower === 'dozen') return 'දුසිම්';
    return raw;
  };

  const selectedFormat: '80mm' | '58mm' | 'auto' = (store.printerWidth || '80mm') as '80mm' | '58mm' | 'auto';
  const [showMessagePreview, setShowMessagePreview] = useState(false);
  const [messageCopied, setMessageCopied] = useState(false);
  const [isGeneratingJpg, setIsGeneratingJpg] = useState(false);
  const cachedJpgRef = useRef<{ key: string; result: ReceiptJpgResult } | null>(null);

  const jpgCacheKey = React.useMemo(
    () =>
      JSON.stringify([
        effectiveBill.id,
        effectiveBill.invoiceNumber,
        effectiveBill.grandTotal,
        effectiveBill.customerName || '',
        effectiveBill.customerPhone || '',
        effectiveBill.customerAddress || '',
        effectiveBill.items?.length || 0,
        effectiveBill.paymentReference || '',
        effectiveBill.notes || '',
        language,
        storeNameSinhala,
        storeNameEnglish,
        storePhone,
        storeCitySinhala,
        storeCityEnglish,
        onlineOrderQrUrl,
      ]),
    [
      effectiveBill.id,
      effectiveBill.invoiceNumber,
      effectiveBill.grandTotal,
      effectiveBill.customerName,
      effectiveBill.customerPhone,
      effectiveBill.customerAddress,
      effectiveBill.items?.length,
      effectiveBill.paymentReference,
      effectiveBill.notes,
      language,
      storeNameSinhala,
      storeNameEnglish,
      storePhone,
      storeCitySinhala,
      storeCityEnglish,
      onlineOrderQrUrl,
    ]
  );

  // Pre-generate JPG in background so mobile navigator.share({ files }) keeps user activation
  React.useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const qrSvg = receiptRef.current?.querySelector('svg') as SVGSVGElement | null;
        const result = await generateBillReceiptJpg(effectiveBill, store, language, qrSvg);
        if (!cancelled) {
          cachedJpgRef.current = { key: jpgCacheKey, result };
        }
      } catch {
        // Will retry on button click
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jpgCacheKey, effectiveBill, language]);

  // Handle immediate print with specific paper size (80mm, 58mm, or auto/A4)
  const handlePrintWithSize = (size: '80mm' | '58mm' | 'auto' = selectedFormat) => {
    if (isPrinting) return;
    setPaperSize(size === '58mm' ? '58mm' : '80mm');
    setIsPrinting(true);

    // Apply specific CSS class to body for print media queries
    document.body.classList.remove('paper-58mm', 'paper-80mm', 'paper-auto', 'paper-a4');
    if (size === '80mm') {
      document.body.classList.add('paper-80mm');
    } else if (size === '58mm') {
      document.body.classList.add('paper-58mm');
    } else {
      document.body.classList.add('paper-auto');
    }

    // Dynamically inject or update @page size rule in document head
    let styleEl = document.getElementById('pos-thermal-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'pos-thermal-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.innerHTML =
      size === 'auto'
        ? `@page { size: auto; margin: 5mm !important; }`
        : size === '58mm'
        ? `@page { size: 58mm auto; margin: 0mm !important; }`
        : `@page { size: 80mm auto; margin: 0mm !important; }`;

    const finishPrintMode = () => {
      setIsPrinting(false);
      document.body.classList.remove('paper-58mm', 'paper-80mm', 'paper-auto', 'paper-a4');
    };

    const handleAfterPrint = () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      finishPrintMode();
    };
    window.addEventListener('afterprint', handleAfterPrint, { once: true });

    setTimeout(() => {
      try {
        if (onPrint) {
          onPrint(size === 'auto' ? '80mm' : size);
        } else {
          window.print();
        }
      } catch (err) {
        console.error('Print execution error:', err);
      } finally {
        setTimeout(finishPrintMode, 1000);
      }
    }, 120);
  };

  // High-level unified print:
  // Checks already-connected USB/Serial (PC) or paired Bluetooth (Phone) printers silently,
  // and immediately falls back to system connected printer (window.print) without blocking popups.
  const handleUnifiedPrint = async (format: '80mm' | '58mm' | 'auto' = selectedFormat) => {
    const activeLang = languageRef.current;
    if (directSilentPrint) {
      if (isWebSerialSupported() || isWebUsbSupported()) {
        const res = await printDirectAlreadyConnectedSilent(
          effectiveBill,
          store,
          format === '58mm' ? '58mm' : '80mm',
          activeLang
        );
        if (res.success) {
          setBluetoothStatus({
            text:
              activeLang === 'si'
                ? '✓ සම්බන්ධ කර ඇති USB / Serial Printer එකෙන් සිංහල බිල්පත සහ QR කේතය මුද්‍රණය විය!'
                : '✓ Printed directly to the connected USB / Serial printer!',
            type: 'success',
          });
          return;
        }
      }

      const btOk = await printViaCachedBluetooth5805DDSilent(
        effectiveBill,
        store,
        activeLang,
        btRasterMode
      );
      if (btOk) {
        setBluetoothStatus({
          text:
            activeLang === 'si'
              ? '✓ සම්බන්ධ කර ඇති Bluetooth Printer එකෙන් සිංහල බිල්පත සහ QR කේතය මුද්‍රණය විය!'
              : '✓ Printed directly to the paired Bluetooth printer!',
          type: 'success',
        });
        return;
      }
    }
    handlePrintWithSize(format);
  };

  // Auto print bill immediately if autoPrint is requested
  React.useEffect(() => {
    if (autoPrint) {
      const timer = setTimeout(() => {
        handleUnifiedPrint(selectedFormat);
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [autoPrint]);

  // Handle direct Bluetooth print to 5805DD (supports Native Android Classic SPP & Web Bluetooth)
  const handleBluetoothPrint = async (nativeAddressOverride?: string) => {
    if (isBluetoothPrinting) return;
    const activeLang = languageRef.current;
    setIsBluetoothPrinting(true);
    setShowNativePicker(false);
    setBluetoothStatus({
      text:
        activeLang === 'si'
          ? `බ්ලූටූත් DD5805 (${btRasterMode === 'esc_star' ? 'ESC*' : 'GS v0'}) මඟින් බිල්පත සකසමින්...`
          : `Preparing bill for Bluetooth DD5805 (${btRasterMode === 'esc_star' ? 'ESC*' : 'GS v0'})...`,
      type: 'info',
    });

    try {
      const result = await printViaWebBluetooth5805DD(
        effectiveBill,
        store,
        activeLang,
        btRasterMode,
        nativeAddressOverride
      );
      if (result.success) {
        if (hasNativeBt) {
          setSavedNativeName(getSavedNativePrinterName());
        }
        setBluetoothStatus({ text: result.message, type: 'success' });
      } else {
        if (result.needsDeviceSelection && result.pairedDevices && result.pairedDevices.length > 0) {
          setNativePrinters(result.pairedDevices);
          setShowNativePicker(true);
        }
        setBluetoothStatus({ text: result.message, type: 'error' });
      }
    } catch (err: any) {
      setBluetoothStatus({
        text:
          activeLang === 'si'
            ? `දෝෂය: ${err?.message || 'බ්ලූටූත් සම්බන්ධතාව අසාර්ථක විය'}. කරුණාකර සාමාන්‍ය Print බොත්තම ඔබන්න.`
            : `Error: ${err?.message || 'Bluetooth connection failed'}. Please use standard Print.`,
        type: 'error',
      });
    } finally {
      setIsBluetoothPrinting(false);
    }
  };

  const handleOpenNativePrinterPicker = () => {
    if (!hasNativeBluetoothPermission()) {
      requestNativeBluetoothPermission();
      setBluetoothStatus({
        text:
          language === 'si'
            ? 'Bluetooth අවසරය ලබා දී නැවත Printer බොත්තම ඔබන්න.'
            : 'Please grant Bluetooth permission and tap again.',
        type: 'info',
      });
      return;
    }
    const list = getNativePairedBluetoothPrinters();
    setNativePrinters(list);
    setShowNativePicker(true);
    if (list.length === 0) {
      setBluetoothStatus({
        text:
          language === 'si'
            ? 'Pair කළ Bluetooth Printer එකක් හමු නොවීය. Phone Bluetooth Settings වල DD5805 Pair කරන්න.'
            : 'No paired Bluetooth devices found. Pair DD5805 in phone Bluetooth Settings.',
        type: 'error',
      });
    }
  };

  // Keyboard shortcut listener: F12 / Enter to Print directly, B for Bluetooth, Esc to close
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleBluetoothPrint();
      } else if (e.key === 'F12' || e.key === '8' || e.key === 'p' || e.key === 'P' || e.key === 'Enter') {
        e.preventDefault();
        handleUnifiedPrint(selectedFormat);
      } else if (e.key === 'Escape' && onClose) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPrinting, isBluetoothPrinting, onClose, selectedFormat, directSilentPrint, effectiveBill, language, btRasterMode]);

  // Compact receipt-style share message matching the selected language
  const getWhatsAppPreviewBody = () => {
    const raw = generateBillShareMessage(effectiveBill, store, 'whatsapp', language);
    return raw.replace(/^```\n/, '').replace(/\n```([\s\S]*)$/, '');
  };

  const getSmsMessageText = () => {
    return generateBillShareMessage(effectiveBill, store, 'sms', language);
  };

  const triggerExternalUri = (uri: string, openInNewTab: boolean) => {
    const link = document.createElement('a');
    link.href = uri;
    if (openInNewTab) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getOrCreateBillJpg = async (): Promise<ReceiptJpgResult> => {
    if (cachedJpgRef.current && cachedJpgRef.current.key === jpgCacheKey) {
      return cachedJpgRef.current.result;
    }
    const qrSvg = receiptRef.current?.querySelector('svg') as SVGSVGElement | null;
    const result = await generateBillReceiptJpg(effectiveBill, store, language, qrSvg);
    cachedJpgRef.current = { key: jpgCacheKey, result };
    return result;
  };

  const handleSendWhatsApp = async () => {
    if (isGeneratingJpg) return;
    setIsGeneratingJpg(true);
    try {
      const jpgResult = await getOrCreateBillJpg();
      const qrNote = onlineOrderQrUrl
        ? `\n${isSi ? 'Online ඇණවුම්:' : 'Online Order:'} ${onlineOrderQrUrl}`
        : '';
      const shortCaption = isSi
        ? `${storeNameSinhala} - බිල් අංකය: ${effectiveBill.invoiceNumber} (${cur} ${formatLKR(effectiveBill.grandTotal)})${qrNote}`
        : `${storeNameEnglish} - Invoice: ${effectiveBill.invoiceNumber} (${cur} ${formatLKR(effectiveBill.grandTotal)})${qrNote}`;

      const shareRes = await shareJpgViaWhatsApp({
        blob: jpgResult.blob,
        pngBlob: jpgResult.pngBlob,
        filename: jpgResult.filename,
        phone: customerPhone,
        title: shortCaption,
        caption: shortCaption,
      });

      setBluetoothStatus({
        text: isSi ? shareRes.messageSi : shareRes.messageEn,
        type: shareRes.mode === 'cancelled' ? 'info' : 'success',
      });
    } catch (err: any) {
      setBluetoothStatus({
        text: isSi
          ? `JPG බිල්පත සකස් කිරීමට නොහැකි විය: ${err?.message || 'නැවත උත්සාහ කරන්න'}`
          : `Failed to generate JPG bill: ${err?.message || 'Please try again'}`,
        type: 'error',
      });
    } finally {
      setIsGeneratingJpg(false);
    }
  };

  const handleDownloadBillJpg = async () => {
    if (isGeneratingJpg) return;
    setIsGeneratingJpg(true);
    try {
      const jpgResult = await getOrCreateBillJpg();
      triggerJpgDownload(jpgResult.blob, jpgResult.filename);
      setBluetoothStatus({
        text: isSi
          ? `✓ JPG බිල්පත (${jpgResult.filename}) සුරකින ලදී!`
          : `✓ JPG bill saved (${jpgResult.filename})!`,
        type: 'success',
      });
    } catch (err: any) {
      setBluetoothStatus({
        text: isSi
          ? `JPG බිල්පත සුරැකීම අසාර්ථක විය: ${err?.message || ''}`
          : `Failed to save JPG bill: ${err?.message || ''}`,
        type: 'error',
      });
    } finally {
      setIsGeneratingJpg(false);
    }
  };

  const handleSendSms = () => {
    const cleaned = customerPhone.trim().replace(/[^\d+]/g, '');
    const body = encodeURIComponent(getSmsMessageText());
    const smsUri = cleaned ? `sms:${cleaned}?body=${body}` : `sms:?body=${body}`;
    triggerExternalUri(smsUri, false);
  };

  const handleCopyBillMessage = async () => {
    try {
      await navigator.clipboard.writeText(getSmsMessageText());
      setMessageCopied(true);
      setTimeout(() => setMessageCopied(false), 2000);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  return (
    <div className="flex flex-col lg:flex-row gap-3 items-center lg:items-start justify-center w-full max-w-3xl mx-auto p-1.5 sm:p-2">
      {/* Receipt Action Controls — Compact layout so every option is visible without scrolling */}
      <div className="no-print w-full lg:w-80 bg-slate-900 border border-slate-800 rounded-2xl p-2.5 shadow-xl flex flex-col gap-1.5 shrink-0">
        <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-slate-800">
          <h3 className="font-bold text-slate-100 flex items-center gap-1.5 text-sm min-w-0 truncate">
            <Printer className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">{language === 'si' ? 'බිල්පත් මුද්‍රණය' : 'Bill Printing'}</span>
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              id="thermal-receipt-lang-toggle-btn"
              type="button"
              onClick={toggleLanguage}
              className="text-[11px] font-bold px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-emerald-500/50 text-emerald-300 flex items-center gap-1 cursor-pointer transition-colors"
              title={language === 'si' ? 'බිල්පත English බසට හරවන්න' : 'Switch receipt to Sinhala'}
            >
              <Globe className="w-3 h-3 text-emerald-400" />
              <span>{language === 'si' ? 'EN' : 'සිංහල'}</span>
            </button>
            {onClose && (
              <button
                id="thermal-receipt-back-btn"
                type="button"
                onClick={onClose}
                className="text-xs text-white bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-800 active:scale-95 border border-emerald-500 shadow-md px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer"
                title={language === 'si' ? 'නව බිලක් ආරම්භ කරන්න [Esc]' : 'Next Bill [Esc]'}
              >
                <span>{language === 'si' ? 'නව බිලක් [Esc]' : 'Next Bill [Esc]'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Notification for Bluetooth / Print */}
        {bluetoothStatus && (
          <div
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold leading-snug border ${
              bluetoothStatus.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200'
                : bluetoothStatus.type === 'error'
                ? 'bg-rose-950/80 border-rose-500/50 text-rose-200'
                : 'bg-cyan-950/80 border-cyan-500/50 text-cyan-200'
            }`}
          >
            {bluetoothStatus.text}
          </div>
        )}

        {/* Direct Silent Print Mode Toggle */}
        <div className="bg-slate-950/90 px-2.5 py-1.5 rounded-xl border border-emerald-500/50 flex items-center justify-between shadow-sm">
          <label htmlFor="direct-silent-print-checkbox" className="flex items-center gap-2 cursor-pointer select-none">
            <input
              id="direct-silent-print-checkbox"
              type="checkbox"
              checked={directSilentPrint}
              onChange={(e) => {
                setDirectSilentPrint(e.target.checked);
                localStorage.setItem('pos_direct_silent_print', e.target.checked ? 'true' : 'false');
              }}
              className="w-3.5 h-3.5 rounded text-emerald-500 bg-slate-900 border-slate-700 focus:ring-emerald-500 cursor-pointer shrink-0"
            />
            <span className="text-[11px] font-bold text-emerald-300 leading-tight">
              {language === 'si' ? '⚡ Preview නොපෙන්වා කෙලින්ම Print කරන්න' : '⚡ Direct Print (No PC Print Preview)'}
            </span>
          </label>
        </div>

        {/* Primary Action: Direct Instant Print (F12 / Enter) */}
        <button
          id="print-80mm-receipt-btn"
          onClick={() => handleUnifiedPrint(selectedFormat)}
          disabled={isPrinting}
          className="w-full bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 hover:from-emerald-500 hover:to-teal-400 active:scale-[0.98] text-white font-bold py-2 px-3 rounded-xl flex items-center justify-between shadow-lg shadow-emerald-950/60 transition-all cursor-pointer border-2 border-emerald-300/80 group ring-1 ring-emerald-400/30"
          title={language === 'si' ? 'Print Preview නොපෙන්වා කෙලින්ම Print කරන්න (F12 / Enter)' : 'Direct Print without PC Preview (F12 / Enter)'}
        >
          <div className="flex items-center gap-2 text-left min-w-0">
            <div className="p-1.5 bg-emerald-950/80 rounded-lg border border-emerald-400/40 shrink-0">
              <Zap className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black tracking-wide leading-tight text-white flex items-center gap-1.5">
                <span className="truncate">{language === 'si' ? '⚡ කෙලින්ම Print කරන්න' : '⚡ Direct Print'}</span>
                <span className="text-[9px] bg-amber-400 text-slate-950 px-1.5 py-0.2 rounded font-black shrink-0">
                  {language === 'si' ? 'Preview නැත' : 'No Preview'}
                </span>
              </div>
              <div className="text-[10px] text-emerald-100 font-medium truncate">
                {selectedFormat === '80mm'
                  ? isSi
                    ? 'XP-80T / 80mm • ක්ෂණික මුද්‍රණය'
                    : 'XP-80T / 80mm • Instant Print'
                  : selectedFormat === '58mm'
                  ? isSi
                    ? '58mm රෝල් කඩදාසි'
                    : '58mm Portable Roll'
                  : 'Standard / PDF'}
              </div>
            </div>
          </div>
          <span className="text-[10px] bg-emerald-950/90 text-emerald-200 px-1.5 py-0.5 rounded-md font-mono font-bold border border-emerald-400/50 shadow-sm shrink-0">
            F12 / Enter
          </span>
        </button>

        {/* Bluetooth Printer */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              id="bluetooth-5805dd-print-btn"
              onClick={() => handleBluetoothPrint()}
              disabled={isBluetoothPrinting}
              className="flex-1 py-2 px-3 rounded-xl bg-blue-900/60 hover:bg-blue-800/80 active:scale-[0.98] text-white text-xs font-bold flex items-center justify-between border border-blue-500/40 cursor-pointer shadow-sm transition-all min-w-0"
              title="Bluetooth DD5805 Direct Print (Key B)"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Bluetooth className="w-4 h-4 text-sky-300 shrink-0" />
                <span className="truncate">
                  {hasNativeBt && savedNativeName
                    ? `BT: ${savedNativeName}`
                    : language === 'si'
                    ? onlineOrderQrUrl
                      ? 'බ්ලූටූත් 5805 (සිංහල + QR)'
                      : 'බ්ලූටූත් DD5805 (සිංහල)'
                    : onlineOrderQrUrl
                    ? 'Bluetooth 5805 (EN + QR)'
                    : 'Bluetooth DD5805 (EN)'}
                </span>
              </div>
              <span className="text-[10px] bg-blue-950 px-1.5 py-0.5 rounded text-sky-300 font-mono shrink-0">B</span>
            </button>
            {hasNativeBt && (
              <button
                type="button"
                id="bluetooth-5805dd-pick-printer-btn"
                onClick={handleOpenNativePrinterPicker}
                className="px-2 py-2 rounded-xl bg-sky-950 hover:bg-sky-900 border border-sky-500/50 text-[10px] font-bold text-sky-200 shrink-0 cursor-pointer whitespace-nowrap"
                title={language === 'si' ? 'Pair කළ Bluetooth Printer එක තෝරන්න / වෙනස් කරන්න' : 'Choose / change paired Bluetooth printer'}
              >
                {language === 'si' ? 'තෝරන්න' : 'Pick'}
              </button>
            )}
            <button
              type="button"
              id="bluetooth-5805dd-mode-toggle-btn"
              onClick={() => {
                const nextMode: BluetoothRasterMode = btRasterMode === 'esc_star' ? 'gs_v0' : 'esc_star';
                setBtRasterMode(nextMode);
                setBluetoothRasterMode(nextMode);
                setBluetoothStatus({
                  text:
                    language === 'si'
                      ? `5805DD මුද්‍රණ මාදිලිය: ${nextMode === 'esc_star' ? 'ESC* (සියලුම 5805 සඳහා)' : 'GS v0 (වේගවත් රාස්ටර්)'}`
                      : `5805DD Mode: ${nextMode === 'esc_star' ? 'ESC* (Universal)' : 'GS v0 (Raster)'}`,
                  type: 'info',
                });
              }}
              className="px-2 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] font-mono font-bold text-sky-300 shrink-0 cursor-pointer whitespace-nowrap"
              title={
                language === 'si'
                  ? 'සිංහල මුද්‍රණය නොපෙනේ නම් ESC* සහ GS v0 අතර මාරු කරන්න'
                  : 'Switch between ESC* and GS v0 bitmap modes for 5805DD compatibility'
              }
            >
              {btRasterMode === 'esc_star' ? 'ESC*' : 'GS v0'}
            </button>
          </div>

          {hasNativeBt && showNativePicker && (
            <div className="bg-slate-950 border border-sky-500/50 rounded-xl p-2 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-sky-300 px-1">
                <span>
                  {language === 'si' ? 'Pair කළ Bluetooth Printer එක තෝරන්න:' : 'Select paired Bluetooth printer:'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowNativePicker(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
              {nativePrinters.length === 0 ? (
                <div className="text-[10.5px] text-amber-200 px-1 py-1">
                  {language === 'si'
                    ? 'Phone Bluetooth Settings වෙත ගොස් DD5805 Printer එක Pair කරන්න (PIN: 0000 හෝ 1234).'
                    : 'Open phone Bluetooth Settings and pair DD5805 (PIN: 0000 or 1234).'}
                </div>
              ) : (
                <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
                  {nativePrinters.map((dev) => {
                    const isSaved = dev.address.toUpperCase() === getSavedNativePrinterAddress().toUpperCase();
                    return (
                      <button
                        key={dev.address}
                        type="button"
                        onClick={() => handleBluetoothPrint(dev.address)}
                        className={`w-full text-left px-2.5 py-2 rounded-lg border text-[11px] font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                          isSaved
                            ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-200'
                            : dev.isPrinterLikely
                            ? 'bg-sky-950/70 border-sky-500/50 text-sky-100 hover:bg-sky-900/70'
                            : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{dev.name}</span>
                        <span className="text-[9.5px] font-mono text-slate-400 ml-2 shrink-0">{dev.address}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact SMS & WhatsApp Share Section */}
        <div className="bg-slate-950/80 p-2 rounded-xl border border-slate-800 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <label htmlFor="whatsapp-phone-input" className="text-[11px] text-slate-200 font-semibold flex items-center gap-1.5 min-w-0">
              <MessageSquare className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate">{language === 'si' ? 'SMS / WhatsApp බිල්පත:' : 'SMS / WhatsApp Bill:'}</span>
            </label>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                id="toggle-message-preview-btn"
                onClick={() => setShowMessagePreview((p) => !p)}
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer border border-slate-700"
                title={language === 'si' ? 'පණිවිඩ ආකෘතිය බලන්න' : 'Preview message'}
              >
                <Eye className="w-3 h-3" />
                <span>{showMessagePreview ? (isSi ? 'සඟවන්න' : 'Hide') : (isSi ? 'බලන්න' : 'Preview')}</span>
              </button>
              <button
                type="button"
                id="copy-bill-message-btn"
                onClick={handleCopyBillMessage}
                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer border border-slate-700"
                title={language === 'si' ? 'පණිවිඩය Copy කරන්න' : 'Copy message'}
              >
                {messageCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{messageCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <input
            id="whatsapp-phone-input"
            type="tel"
            placeholder="077XXXXXXX"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            className="w-full bg-slate-900 text-slate-100 text-[11px] font-mono border border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 font-semibold"
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              id="send-whatsapp-receipt-btn"
              onClick={handleSendWhatsApp}
              disabled={isGeneratingJpg}
              className="flex-1 bg-[#25D366] hover:bg-[#20bd5a] disabled:opacity-60 active:scale-[0.98] text-slate-950 font-bold py-1.5 px-2.5 rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap"
              title={isSi ? 'බිල්පත JPG රූපයක් ලෙස WhatsApp වෙත යවන්න' : 'Send bill as JPG image via WhatsApp'}
            >
              {isGeneratingJpg ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <Share2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>WhatsApp JPG</span>
            </button>
            <button
              type="button"
              id="download-jpg-receipt-btn"
              onClick={handleDownloadBillJpg}
              disabled={isGeneratingJpg}
              className="bg-emerald-800 hover:bg-emerald-700 disabled:opacity-60 active:scale-[0.98] text-emerald-100 font-bold py-1.5 px-2.5 rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
              title={isSi ? 'JPG රූපය Download කරන්න' : 'Download JPG image'}
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>JPG</span>
            </button>
            <button
              type="button"
              id="send-sms-receipt-btn"
              onClick={handleSendSms}
              className="bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white font-bold py-1.5 px-2.5 rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>SMS</span>
            </button>
          </div>

          {onlineOrderQrUrl && !showMessagePreview && (
            <div
              id="sms-whatsapp-online-qr-strip"
              className="mt-1 bg-white text-black rounded-lg border border-slate-300 px-2 py-1.5 flex items-center gap-2"
            >
              <div className="bg-white p-0.5 border border-black shrink-0 inline-flex">
                <QRCodeSVG
                  value={onlineOrderQrUrl}
                  size={52}
                  bgColor="#ffffff"
                  fgColor="#000000"
                  level="M"
                  includeMargin={false}
                />
              </div>
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-[10px] font-black text-black">
                  {isSi ? 'Online Order QR (WhatsApp / SMS)' : 'Online Order QR (WhatsApp / SMS)'}
                </div>
                <div className="text-[8.5px] font-mono text-slate-700 break-all mt-0.5">
                  {onlineOrderQrUrl}
                </div>
              </div>
            </div>
          )}

          {showMessagePreview && (
            <div
              id="bill-share-message-preview"
              className="mt-1 bg-white text-black rounded-lg border border-slate-300 overflow-x-auto max-h-64 p-2 space-y-1.5"
            >
              <pre
                className="font-mono text-[10px] leading-[1.2] whitespace-pre select-text"
                style={{
                  fontFamily: isSi
                    ? "'Noto Sans Sinhala', 'Courier New', monospace"
                    : "'Courier New', Courier, monospace",
                }}
              >
                {getWhatsAppPreviewBody()}
              </pre>
              {onlineOrderQrUrl && (
                <div className="pt-1.5 border-t border-dashed border-slate-400 flex flex-col items-center text-center gap-1">
                  <div className="text-[8.5px] font-bold text-black">
                    {isSi ? 'Online භාණ්ඩ ඇණවුම් කිරීමට QR Scan කරන්න' : 'Scan QR to Order Online'}
                  </div>
                  <QRCodeSVG
                    value={onlineOrderQrUrl}
                    size={76}
                    bgColor="#ffffff"
                    fgColor="#000000"
                    level="M"
                    includeMargin={false}
                  />
                  <div className="text-[7.5px] font-mono text-slate-700 break-all leading-tight">
                    {onlineOrderQrUrl}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Actual Thermal Receipt Container (Screen preview & @media print for 80mm) */}
      <div className="bg-slate-950 p-2.5 sm:p-3 rounded-2xl border border-slate-800 shadow-2xl flex flex-col items-center w-full lg:w-auto max-h-[88vh] overflow-y-auto">
        {/* Paper Size Preview Header */}
        <div className="no-print flex items-center gap-1.5 px-2.5 py-0.5 bg-slate-900 border border-slate-800 rounded-xl mb-1.5 text-[11px] font-semibold text-emerald-400">
          <span>
            {isSi
              ? `${paperSize === '58mm' ? '58mm' : '80mm'} POS තාප බිල්පත`
              : `${paperSize === '58mm' ? '58mm' : '80mm'} POS Thermal Receipt`}
          </span>
        </div>

        <div
          id="thermal-receipt"
          ref={receiptRef}
          className={`bg-white text-black p-3.5 font-mono select-none shadow-md ${
            isSi ? 'receipt-sinhala-text' : ''
          } ${
            paperSize === '80mm'
              ? 'w-[72mm] max-w-[72mm] text-[13.5px]'
              : 'w-[48mm] max-w-[48mm] text-[12px]'
          }`}
          style={{
            fontFamily: isSi
              ? "'Noto Sans Sinhala', 'Iskoola Pota', 'Courier New', monospace, system-ui"
              : "'Courier New', Courier, monospace",
            lineHeight: paperSize === '80mm' ? 1.32 : 1.25,
            color: '#000000',
            backgroundColor: '#ffffff',
            width: paperSize === '80mm' ? '72mm' : '48mm',
            maxWidth: paperSize === '80mm' ? '72mm' : '48mm',
            fontWeight: 800,
            WebkitTextStroke: '0.25px #000000',
          }}
        >
          {/* 1. Store Name, 2. Telephone, 3. City */}
          <div className="text-center pb-2 border-b-2 border-dashed border-black">
            <div className="flex flex-col items-center justify-center">
              {isSi ? (
                <div
                  className="receipt-sinhala-text font-black text-[17px] leading-tight text-black tracking-normal"
                  style={{
                    fontFamily: "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif",
                    fontWeight: 800,
                    color: '#000000',
                  }}
                >
                  {storeNameSinhala}
                </div>
              ) : (
                <div className="font-extrabold text-[16px] tracking-wider uppercase leading-tight text-black">
                  {storeNameEnglish}
                </div>
              )}
            </div>
            {/* 2. Telephone Number */}
            <div className={`text-[12.5px] font-black tracking-wide mt-1 text-black ${isSi ? 'receipt-sinhala-text' : ''}`}>
              {isSi ? `දුරකථන: ${storePhone}` : `TEL: ${storePhone}`}
            </div>
            {/* 3. City */}
            {(isSi ? storeCitySinhala : storeCityEnglish) && (
              <div className={`text-[12px] font-extrabold tracking-wider mt-0.5 text-black ${isSi ? 'receipt-sinhala-text' : 'uppercase'}`}>
                {isSi ? storeCitySinhala : storeCityEnglish}
              </div>
            )}
          </div>

          {/* 4. Date, Time, Invoice No: */}
          <div className={`py-2 border-b border-dashed border-black text-[11.5px] font-extrabold text-black flex flex-col gap-0.5 ${isSi ? 'receipt-sinhala-text' : ''}`}>
            <div className="flex justify-between">
              <span>{isSi ? `දිනය: ${bill.date}` : `DATE: ${bill.date}`}</span>
              <span>{isSi ? `වේලාව: ${bill.time}` : `TIME: ${bill.time}`}</span>
            </div>
            <div className="flex justify-between font-black text-[12.5px]">
              <span>{isSi ? 'බිල් අංකය:' : 'INVOICE NO:'}</span>
              <span>{bill.invoiceNumber}</span>
            </div>
            {(effectiveBill.customerName || effectiveBill.customerPhone || effectiveBill.customerAddress) && (
              <div className="mt-1.5 mb-0.5 border-2 border-black px-2 py-1.5 rounded-[2px] bg-white text-black flex flex-col gap-0.5">
                {effectiveBill.customerName && (
                  <div className="flex justify-between gap-2 font-extrabold">
                    <span>{isSi ? 'පාරිභෝගිකයා:' : 'CUSTOMER:'}</span>
                    <span className="text-right font-black">
                      {isSi ? effectiveBill.customerName : toEscPosAscii(effectiveBill.customerName, effectiveBill.customerName)}
                    </span>
                  </div>
                )}
                {effectiveBill.customerPhone && (
                  <div className="flex justify-between font-extrabold">
                    <span>{isSi ? 'දුරකථන:' : 'PHONE:'}</span>
                    <span className="font-black">{effectiveBill.customerPhone}</span>
                  </div>
                )}
                {effectiveBill.customerAddress && (
                  <div className={effectiveBill.customerName || effectiveBill.customerPhone ? 'pt-0.5 border-t border-dashed border-black' : ''}>
                    <div className="text-[10.5px] font-black uppercase tracking-wide text-black">
                      {isSi ? 'ලිපිනය:' : 'ADDRESS:'}
                    </div>
                    <div className="text-[12px] font-black leading-snug text-black break-words">
                      {isSi ? effectiveBill.customerAddress : toEscPosAscii(effectiveBill.customerAddress, effectiveBill.customerAddress)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 5. Column Headers */}
          <div className={`py-1.5 border-b-2 border-black text-[12px] font-black text-black ${isSi ? 'receipt-sinhala-text' : ''}`}>
            <div className="text-left font-black tracking-wide pb-0.5">
              {isSi ? 'භාණ්ඩය' : 'ITEM'}
            </div>
            <div className="flex justify-between items-center text-[11.5px] font-black pt-1 border-t border-dashed border-black">
              <span className="w-[28%] text-left pl-1.5 tracking-wider">{isSi ? 'ප්‍රමාණය' : 'QTY'}</span>
              <span className="w-[36%] text-right pr-4 tracking-wider">{isSi ? 'මිල' : 'RATE'}</span>
              <span className="w-[36%] text-right tracking-wider">{isSi ? 'මුළු මුදල' : 'TOTAL'}</span>
            </div>
          </div>

          {/* 6. Items Table */}
          <div className={`py-2 border-b border-dashed border-black flex flex-col gap-2.5 text-[12px] font-extrabold text-black ${isSi ? 'receipt-sinhala-text' : ''}`}>
            {bill.items.map((cartItem, idx) => {
              const item = cartItem.item;
              const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';
              const displayName = getLocalizedItemName(
                item,
                language,
                isSi ? `භාණ්ඩය #${item.itemNumber || idx + 1}` : `ITEM #${item.itemNumber || idx + 1}`
              );
              const needsSinhalaClass = isSi || /[\u0D80-\u0DFF]/.test(displayName);
              const qtyDisplay = item.isWeighed
                ? `${cartItem.quantity.toFixed(3)}kg`
                : `${cartItem.quantity} ${formatReceiptUnit(item.unit)}`;
              const rateDisplay = formatLKR(cartItem.unitPrice);

              return (
                <div key={idx} className="receipt-item-row flex flex-col leading-snug">
                  <div className={`font-black text-left text-[12.5px] ${isSi ? '' : 'uppercase'} text-black ${needsSinhalaClass ? 'receipt-sinhala-text' : ''}`}>
                    {idx + 1}. {displayName}{weightVol}
                  </div>
                  <div className="flex justify-between items-center text-[12px] text-black font-bold pt-0.5">
                    <span className="w-[28%] text-left pl-1.5 font-black text-black">
                      {qtyDisplay}
                    </span>
                    <span className="w-[36%] text-right pr-4 font-black text-black">
                      {rateDisplay}
                    </span>
                    <span className="w-[36%] text-right font-black text-black">
                      {formatLKR(cartItem.total)}
                    </span>
                  </div>
                  {cartItem.discount > 0 && (
                    <div className="text-[11px] text-right font-bold text-black pr-1 pt-0.5">
                      {isSi ? `වට්ටම: -${formatLKR(cartItem.discount)}` : `DISCOUNT: -${formatLKR(cartItem.discount)}`}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 7. Totals Summary */}
          <div className={`py-2 border-b-2 border-black flex flex-col gap-1 text-[12px] font-extrabold text-black ${isSi ? 'receipt-sinhala-text' : ''}`}>
            <div className="flex justify-between font-black">
              <span>{isSi ? 'එකතුව:' : 'SUBTOTAL:'}</span>
              <span>{cur} {formatLKR(bill.subtotal)}</span>
            </div>

            {bill.discountTotal > 0 && (
              <div className="flex justify-between font-black">
                <span>{isSi ? 'වට්ටම:' : 'DISCOUNT:'}</span>
                <span>-{cur} {formatLKR(bill.discountTotal)}</span>
              </div>
            )}

            {bill.taxTotal > 0 && (
              <div className="flex justify-between font-extrabold">
                <span>{isSi ? `බදු (${store.taxRate}%):` : `TAX (${store.taxRate}%):`}</span>
                <span>{cur} {formatLKR(bill.taxTotal)}</span>
              </div>
            )}

            <div className="flex justify-between text-[15px] font-black pt-1.5 mt-1 border-t-2 border-dashed border-black text-black">
              <span>{isSi ? 'ශුද්ධ එකතුව:' : 'NET TOTAL:'}</span>
              <span>{cur} {formatLKR(bill.grandTotal)}</span>
            </div>
          </div>

          {/* Payment Details */}
          <div className={`py-1.5 border-b border-dashed border-black text-[12px] font-extrabold text-black flex flex-col gap-1 ${isSi ? 'receipt-sinhala-text' : ''}`}>
            <div className="flex justify-between">
              <span>{isSi ? 'ගෙවීම් ක්‍රමය:' : 'PAYMENT METHOD:'}</span>
              <span className={`font-black ${isSi ? '' : 'uppercase'}`}>
                {isSi
                  ? bill.paymentMethod === 'cash'
                    ? 'මුදල්'
                    : bill.paymentMethod === 'credit'
                    ? 'ණය'
                    : bill.paymentMethod === 'card'
                    ? 'LankaQR'
                    : bill.paymentMethod === 'online'
                    ? 'Online'
                    : bill.paymentMethod === 'cheque'
                    ? 'චෙක්පත්'
                    : bill.paymentMethod
                  : bill.paymentMethod === 'credit'
                  ? 'CREDIT'
                  : bill.paymentMethod === 'online'
                  ? 'ONLINE'
                  : bill.paymentMethod === 'card'
                  ? 'LANKAQR'
                  : bill.paymentMethod === 'cheque'
                  ? 'CHEQUE'
                  : 'CASH'}
              </span>
            </div>
            {bill.paymentReference && (
              <div className="flex justify-between gap-2 text-[11px] font-bold">
                <span>{isSi ? 'යොමු අංකය:' : 'REF NO:'}</span>
                <span className="text-right font-mono break-all">{bill.paymentReference}</span>
              </div>
            )}
            {bill.notes && (
              <div className="flex justify-between gap-2 text-[11px] font-bold">
                <span>{isSi ? 'සටහන:' : 'REF / NOTE:'}</span>
                <span className="text-right break-all">{bill.notes}</span>
              </div>
            )}
            {bill.paymentMethod === 'cash' && (
              <>
                <div className="flex justify-between font-black">
                  <span>{isSi ? 'දුන් මුදල:' : 'CASH TENDERED:'}</span>
                  <span>{cur} {formatLKR(bill.cashTendered)}</span>
                </div>
                <div className="flex justify-between font-black text-[13px]">
                  <span>{isSi ? 'ඉතිරි මුදල:' : 'CHANGE DUE:'}</span>
                  <span>{cur} {formatLKR(bill.changeDue)}</span>
                </div>
              </>
            )}
            {bill.paymentMethod === 'credit' && (
              <>
                <div className="flex justify-between font-black px-1 py-0.5 rounded my-0.5 border border-black text-black">
                  <span>{isSi ? 'පෙර ණය:' : 'PREV CREDIT:'}</span>
                  <span>{cur} {formatLKR(bill.previousCreditBalance || 0)}</span>
                </div>
                <div className="flex justify-between font-black text-[13px]">
                  <span>{isSi ? 'මුළු ණය ශේෂය:' : 'TOTAL CREDIT DUE:'}</span>
                  <span>{cur} {formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between text-[11.5px] font-black pt-1 text-black">
              <span>{isSi ? 'මුළු භාණ්ඩ ගණන:' : 'TOTAL ITEMS:'}</span>
              <span>{bill.items.length}</span>
            </div>
          </div>

          {/* Thank You, Online Store QR Code & Bottom Credit */}
          <div className={`pt-2.5 text-center flex flex-col items-center gap-1 text-black ${isSi ? 'receipt-sinhala-text' : ''}`}>
            <div className="text-[12.5px] font-black tracking-wide text-black">
              {isSi ? 'ස්තූතියි, නැවත එන්න!' : 'THANK YOU COME AGAIN!'}
            </div>

            {onlineOrderQrUrl && (
              <div className="w-full pt-2 pb-1 mt-1 border-t border-dashed border-black flex flex-col items-center gap-1">
                <div className={`text-[10.5px] font-black tracking-tight text-black leading-tight ${isSi ? 'receipt-sinhala-text' : ''}`}>
                  {isSi ? 'Online භාණ්ඩ ඇණවුම් කිරීමට QR Scan කරන්න' : 'Scan QR to Order Online'}
                </div>
                <div className="bg-white p-1 border border-black inline-flex items-center justify-center">
                  <QRCodeSVG
                    value={onlineOrderQrUrl}
                    size={paperSize === '58mm' ? 74 : 88}
                    bgColor="#ffffff"
                    fgColor="#000000"
                    level="M"
                    includeMargin={false}
                  />
                </div>
                <div className={`text-[9px] font-black tracking-wider ${isSi ? 'receipt-sinhala-text' : 'uppercase'} text-black`}>
                  {isSi ? 'Online ඇණවුම් සඳහා QR Scan කරන්න' : 'SCAN FOR ONLINE SHOPPING'}
                </div>
              </div>
            )}
            
            {/* Bottom credit on every bill in compact smaller font */}
            <div
              className="pt-1.5 text-[8px] text-black font-semibold font-mono tracking-normal leading-tight"
              style={{ WebkitTextStroke: '0px', fontWeight: 600 }}
            >
              Software by Samantha  TP: 0761402409
            </div>
            <div className="text-[8px] text-black font-black tracking-widest">
              * * * * * * * * * * * * * *
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
