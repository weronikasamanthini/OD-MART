import React, { useRef, useState } from 'react';
import { CreditSettlement } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { useLanguage } from '../context/LanguageContext';
import {
  Printer,
  Check,
  Bluetooth,
  X,
  MessageCircle,
  Copy,
  Receipt,
} from 'lucide-react';
import {
  NativeBluetoothDevice,
  printSettlementViaWebBluetooth5805DD,
  sanitizeToEnglish,
} from '../utils/bluetoothPrinter';
import {
  generateCreditSettlementJpg,
  shareJpgViaWhatsApp,
} from '../utils/receiptImage';

interface CreditSettlementReceiptProps {
  settlement: CreditSettlement;
  onClose?: () => void;
  onPrint?: (paperSize?: '80mm' | '58mm') => void;
}

export const CreditSettlementReceipt: React.FC<CreditSettlementReceiptProps> = ({
  settlement,
  onClose,
  onPrint,
}) => {
  const { language } = useLanguage();
  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';

  const [paperSize, setPaperSize] = useState<'80mm' | '58mm'>('80mm');
  const [copied, setCopied] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isBluetoothPrinting, setIsBluetoothPrinting] = useState(false);
  const [bluetoothStatus, setBluetoothStatus] = useState<{
    text: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);
  const [nativePrinters, setNativePrinters] = useState<NativeBluetoothDevice[]>([]);
  const [showNativePicker, setShowNativePicker] = useState(false);

  const receiptRef = useRef<HTMLDivElement>(null);

  const store = settlement.storeSettings;
  const storePhone = store.phone || '0761402409';
  const storeNameSinhala = store.storeNameSinhala || store.storeName || 'OD MART';
  const storeNameEnglish = sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART');
  const storeCityEnglish = store.city ? sanitizeToEnglish(store.city, '') : '';
  const storeCitySinhala = (store.city || '').trim();

  const isFullSettlement = settlement.remainingBalance <= 0;

  // Handle immediate print with specific paper size
  const handlePrintWithSize = (size: '80mm' | '58mm') => {
    if (isPrinting) return;
    setPaperSize(size);
    setIsPrinting(true);

    document.body.classList.remove('paper-58mm', 'paper-80mm');
    document.body.classList.add(size === '80mm' ? 'paper-80mm' : 'paper-58mm');

    let styleEl = document.getElementById('pos-thermal-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'pos-thermal-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.innerHTML = `@page { size: ${size} auto; margin: 0mm !important; }`;

    const exitPrintView = () => {
      setIsPrinting(false);
      document.body.classList.remove('paper-58mm', 'paper-80mm');
    };

    const handleAfterPrint = () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      exitPrintView();
    };
    window.addEventListener('afterprint', handleAfterPrint, { once: true });

    setTimeout(() => {
      if (onPrint) {
        onPrint(size);
      } else {
        window.print();
      }
      setTimeout(() => {
        window.removeEventListener('afterprint', handleAfterPrint);
        exitPrintView();
      }, 300);
    }, 60);
  };

  // Handle direct Bluetooth print to 5805DD
  const handleBluetoothPrint = async (nativeAddressOverride?: string) => {
    if (isBluetoothPrinting) return;
    setIsBluetoothPrinting(true);
    setShowNativePicker(false);
    setBluetoothStatus({
      text: isSi ? 'බ්ලූටූත් DD5805 මුද්‍රණ යන්ත්‍රය සොයමින් පවතී...' : 'Searching for Bluetooth DD5805 printer...',
      type: 'info',
    });

    try {
      const result = await printSettlementViaWebBluetooth5805DD(
        settlement,
        store,
        nativeAddressOverride
      );
      if (result.success) {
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
        text: isSi
          ? `දෝෂය: ${err?.message || 'බ්ලූටූත් සම්බන්ධතාව අසාර්ථක විය'}. කරුණාකර සාමාන්‍ය Print බොත්තම ඔබන්න.`
          : `Error: ${err?.message || 'Bluetooth connection failed'}. Please use standard Print.`,
        type: 'error',
      });
    } finally {
      setIsBluetoothPrinting(false);
    }
  };

  // WhatsApp JPG receipt share
  const handleShareWhatsApp = async () => {
    try {
      const jpgResult = await generateCreditSettlementJpg(settlement, store, language);
      const caption = isSi
        ? `${storeNameSinhala} - ණය පියවීමේ රිසිට්පත: ${settlement.receiptNumber} (රු. ${formatLKR(settlement.amountPaid)})`
        : `${storeNameEnglish} - Settlement: ${settlement.receiptNumber} (Rs. ${formatLKR(settlement.amountPaid)})`;
      const res = await shareJpgViaWhatsApp({
        blob: jpgResult.blob,
        pngBlob: jpgResult.pngBlob,
        filename: jpgResult.filename,
        phone: settlement.customerPhone || '',
        title: caption,
        caption,
      });
      setBluetoothStatus({
        text: isSi ? res.messageSi : res.messageEn,
        type: res.mode === 'cancelled' ? 'info' : 'success',
      });
    } catch (err: any) {
      setBluetoothStatus({
        text: isSi
          ? `JPG රිසිට්පත සකස් කිරීමට නොහැකි විය: ${err?.message || ''}`
          : `Failed to generate JPG receipt: ${err?.message || ''}`,
        type: 'error',
      });
    }
  };

  const handleCopyText = () => {
    const text = isSi
      ? `${storeNameSinhala}\nණය පියවීමේ රිසිට්පත: ${settlement.receiptNumber}\nදිනය: ${settlement.date} ${settlement.time}\nපාරිභෝගිකයා: ${settlement.customerName}\nපෙර ණය: රු. ${formatLKR(settlement.previousCreditBalance)}\nගෙවූ මුදල: රු. ${formatLKR(settlement.amountPaid)}\nඉතිරි ණය: රු. ${formatLKR(settlement.remainingBalance)}`
      : `${storeNameEnglish}\nCREDIT SETTLEMENT RECEIPT: ${settlement.receiptNumber}\nDate: ${settlement.date} ${settlement.time}\nCustomer: ${sanitizeToEnglish(settlement.customerName, settlement.customerName)}\nPrev Debt: Rs. ${formatLKR(settlement.previousCreditBalance)}\nPaid: Rs. ${formatLKR(settlement.amountPaid)}\nRemaining: Rs. ${formatLKR(settlement.remainingBalance)}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3 overflow-y-auto animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-[420px] shadow-2xl flex flex-col my-auto overflow-hidden">
        {/* Top Control Bar (Non-printed) */}
        <div className="px-3 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-1.5">
            <div className="w-6 h-6 rounded-md bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <Receipt className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-white leading-tight">
                {isSi ? 'ණය පියවීමේ රිසිට්පත' : 'Credit Settlement Receipt'}
              </h3>
              <p className="text-[9.5px] text-slate-400 font-mono">
                {settlement.receiptNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Paper Size Switcher */}
            <div className="flex bg-slate-800 p-0.5 rounded-md border border-slate-700 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setPaperSize('80mm')}
                className={`px-1.5 py-0.5 rounded transition-colors ${
                  paperSize === '80mm'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                80mm
              </button>
              <button
                type="button"
                onClick={() => setPaperSize('58mm')}
                className={`px-1.5 py-0.5 rounded transition-colors ${
                  paperSize === '58mm'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                58mm
              </button>
            </div>

            {onClose && (
              <button
                onClick={onClose}
                className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Action Buttons Toolbar (Non-printed) */}
        <div className="p-2 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-center gap-1.5 no-print">
          <button
            type="button"
            onClick={() => handlePrintWithSize('80mm')}
            className="flex-1 min-w-[95px] bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-bold px-2 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer"
          >
            <Printer className="w-3 h-3" />
            <span>{isSi ? '80mm මුද්‍රණය' : 'Print 80mm'}</span>
          </button>

          <button
            type="button"
            onClick={() => handlePrintWithSize('58mm')}
            className="flex-1 min-w-[95px] bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-bold px-2 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer"
          >
            <Printer className="w-3 h-3" />
            <span>{isSi ? '58mm මුද්‍රණය' : 'Print 58mm'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleBluetoothPrint()}
            disabled={isBluetoothPrinting}
            className="flex-1 min-w-[100px] bg-indigo-600 hover:bg-indigo-500 text-white text-[10.5px] font-bold px-2 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer"
          >
            <Bluetooth className="w-3 h-3" />
            <span>5805DD BT</span>
          </button>

          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="bg-emerald-800 hover:bg-emerald-700 text-emerald-100 text-[10.5px] font-bold px-2.5 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
            title={isSi ? 'රිසිට්පත JPG රූපයක් ලෙස WhatsApp මගින් යවන්න' : 'Share receipt as JPG image on WhatsApp'}
          >
            <MessageCircle className="w-3 h-3" />
            <span>WhatsApp JPG</span>
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10.5px] font-semibold p-1.5 rounded-lg transition-colors cursor-pointer"
            title={isSi ? 'පෙළ කොපි කරන්න' : 'Copy text'}
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>

        {/* Bluetooth Status Message */}
        {bluetoothStatus && (
          <div
            className={`px-2.5 py-1 text-[10.5px] font-medium text-center no-print ${
              bluetoothStatus.type === 'success'
                ? 'bg-emerald-950 text-emerald-300 border-b border-emerald-800'
                : bluetoothStatus.type === 'error'
                ? 'bg-rose-950 text-rose-300 border-b border-rose-800'
                : 'bg-blue-950 text-blue-300 border-b border-blue-800'
            }`}
          >
            {bluetoothStatus.text}
          </div>
        )}

        {showNativePicker && nativePrinters.length > 0 && (
          <div className="px-2.5 py-2 bg-slate-950 border-b border-sky-500/40 flex flex-col gap-1 no-print">
            <div className="flex items-center justify-between text-[10.5px] font-bold text-sky-300">
              <span>{isSi ? 'Pair කළ Printer එක තෝරන්න:' : 'Select paired printer:'}</span>
              <button
                type="button"
                onClick={() => setShowNativePicker(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            {nativePrinters.map((dev) => (
              <button
                key={dev.address}
                type="button"
                onClick={() => handleBluetoothPrint(dev.address)}
                className="w-full text-left px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-sky-950 border border-slate-700 hover:border-sky-500/50 text-[10.5px] text-slate-100 flex items-center justify-between cursor-pointer"
              >
                <span className="truncate font-semibold">{dev.name}</span>
                <span className="text-[9px] font-mono text-slate-400 ml-2 shrink-0">{dev.address}</span>
              </button>
            ))}
          </div>
        )}

        {/* Scrollable Receipt Preview Canvas */}
        <div className="p-2.5 sm:p-3 bg-slate-950/60 overflow-y-auto max-h-[60vh] flex items-center justify-center">
          {/* THERMAL RECEIPT CONTAINER */}
          <div
            ref={receiptRef}
            id="printable-settlement-receipt"
            className={`bg-white text-black font-mono shadow-lg transition-all select-text thermal-receipt-print ${
              isSi ? 'receipt-sinhala-text' : ''
            } ${
              paperSize === '80mm'
                ? 'w-[70mm] max-w-[70mm] p-[2.5mm] text-[10.5px]'
                : 'w-[48mm] max-w-[48mm] p-[1.5mm] text-[9.5px]'
            }`}
            style={{
              color: '#000000',
              backgroundColor: '#ffffff',
              boxSizing: 'border-box',
              fontFamily: isSi
                ? "'Noto Sans Sinhala', 'Iskoola Pota', 'Courier New', monospace, system-ui"
                : "'Courier New', Courier, monospace, system-ui",
            }}
          >
            {/* 1. Header: Store Name, Tel, City */}
            <div className="text-center pb-1.5 border-b border-dashed border-black">
              {isSi ? (
                <div
                  className="font-bold text-[12px] leading-tight text-black"
                  style={{
                    fontFamily: "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif",
                    fontWeight: 700,
                  }}
                >
                  {storeNameSinhala}
                </div>
              ) : (
                <div className="font-bold text-[11.5px] tracking-wider uppercase leading-tight text-black">
                  {storeNameEnglish}
                </div>
              )}
              <div className="text-[9.5px] font-bold tracking-wide mt-0.5">
                {isSi ? `දුරකථන: ${storePhone}` : `TEL: ${storePhone}`}
              </div>
              {(isSi ? storeCitySinhala : storeCityEnglish) && (
                <div className={`text-[9px] font-bold tracking-wider mt-0.5 ${isSi ? '' : 'uppercase'}`}>
                  {isSi ? storeCitySinhala : storeCityEnglish}
                </div>
              )}
            </div>

            {/* Title Banner */}
            <div className="py-1 text-center border-b border-black font-bold tracking-wider text-[9.5px]">
              {isSi ? 'ණය පියවීමේ රිසිට්පත' : 'CREDIT SETTLEMENT RECEIPT'}
            </div>

            {/* Receipt Meta */}
            <div className="py-1 border-b border-dashed border-black text-[9px] flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>{isSi ? `දිනය: ${settlement.date}` : `DATE: ${settlement.date}`}</span>
                <span>{isSi ? `වේලාව: ${settlement.time}` : `TIME: ${settlement.time}`}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>{isSi ? 'රිසිට් අංකය:' : 'RECEIPT NO:'}</span>
                <span>{settlement.receiptNumber}</span>
              </div>
              {settlement.invoiceNumber && (
                <div className="flex justify-between">
                  <span>{isSi ? 'බිල් අංකය:' : 'INVOICE REF:'}</span>
                  <span className="font-bold">{settlement.invoiceNumber}</span>
                </div>
              )}
              {settlement.cashierName && (
                <div className="flex justify-between">
                  <span>{isSi ? 'අයකැමි:' : 'CASHIER:'}</span>
                  <span>
                    {isSi
                      ? settlement.cashierName
                      : sanitizeToEnglish(settlement.cashierName, 'Cashier 01')}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-semibold pt-0.5 mt-0.5 border-t border-dotted border-gray-400">
                <span>{isSi ? 'පාරිභෝගිකයා:' : 'CUSTOMER:'}</span>
                <span>
                  {isSi
                    ? settlement.customerName
                    : sanitizeToEnglish(settlement.customerName, settlement.customerName)}
                </span>
              </div>
              {settlement.customerPhone && (
                <div className="flex justify-between">
                  <span>{isSi ? 'දුරකථන:' : 'PHONE:'}</span>
                  <span>{settlement.customerPhone}</span>
                </div>
              )}
              {settlement.customerAddress && (
                <div className="flex justify-between">
                  <span>{isSi ? 'ලිපිනය:' : 'ADDRESS:'}</span>
                  <span>
                    {isSi
                      ? settlement.customerAddress
                      : sanitizeToEnglish(settlement.customerAddress, settlement.customerAddress)}
                  </span>
                </div>
              )}
            </div>

            {/* FINANCIAL SETTLEMENT BREAKDOWN */}
            <div className="py-1.5 border-b border-dashed border-black flex flex-col gap-1 text-[9.5px]">
              {/* Previous Debt (IN RED) */}
              <div
                className="flex justify-between font-bold px-1 py-0.5 rounded border border-red-300"
                style={{ color: '#dc2626', backgroundColor: '#fef2f2' }}
              >
                <span style={{ color: '#dc2626' }}>{isSi ? 'පෙර ණය:' : 'PREVIOUS DEBT:'}</span>
                <span style={{ color: '#dc2626' }}>
                  {cur} {formatLKR(settlement.previousCreditBalance)}
                </span>
              </div>

              {/* Amount Paid Now (IN GREEN) */}
              <div
                className="flex justify-between font-bold px-1 py-0.5 rounded border border-emerald-300 mt-0.5"
                style={{ color: '#15803d', backgroundColor: '#f0fdf4' }}
              >
                <span style={{ color: '#15803d' }}>{isSi ? 'දැන් ගෙවූ මුදල:' : 'AMOUNT PAID:'}</span>
                <span style={{ color: '#15803d' }}>
                  {cur} {formatLKR(settlement.amountPaid)}
                </span>
              </div>

              {/* Remaining Balance */}
              <div className="flex justify-between font-bold pt-1 mt-0.5 border-t border-black text-[10.5px]">
                <span>{isSi ? 'ඉතිරි ණය:' : 'REMAINING DEBT:'}</span>
                <span className={settlement.remainingBalance > 0 ? 'text-red-700' : 'text-black'}>
                  {cur} {formatLKR(settlement.remainingBalance)}
                </span>
              </div>
            </div>

            {/* Payment info & status */}
            <div className="py-1 border-b border-dashed border-black text-[9px] flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>{isSi ? 'ගෙවීම් ක්‍රමය:' : 'PAYMENT METHOD:'}</span>
                <span className={`font-bold ${isSi ? '' : 'uppercase'}`}>
                  {isSi
                    ? settlement.paymentMethod === 'cash'
                      ? 'මුදල්'
                      : settlement.paymentMethod === 'card'
                      ? 'LankaQR'
                      : settlement.paymentMethod
                    : settlement.paymentMethod === 'card'
                    ? 'LANKAQR'
                    : settlement.paymentMethod.toUpperCase()}
                </span>
              </div>

              <div className="flex justify-between font-bold">
                <span>{isSi ? 'තත්ත්වය:' : 'STATUS:'}</span>
                <span>
                  {isSi
                    ? isFullSettlement
                      ? '✓ සම්පූර්ණයෙන් පියවා ඇත'
                      : 'කොටස් ගෙවීමකි'
                    : isFullSettlement
                    ? '✓ FULLY SETTLED'
                    : 'PARTIAL PAYMENT'}
                </span>
              </div>

              {settlement.notes && (
                <div className="flex justify-between text-[8.5px] pt-0.5">
                  <span>{isSi ? 'සටහන:' : 'REMARKS:'}</span>
                  <span>
                    {isSi
                      ? settlement.notes
                      : sanitizeToEnglish(settlement.notes, settlement.notes)}
                  </span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="pt-1.5 text-center text-[9px] flex flex-col gap-0.5">
              <div
                className="font-bold text-[10px]"
                style={{
                  fontFamily: isSi
                    ? "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif"
                    : "'Courier New', Courier, monospace",
                }}
              >
                {isSi ? 'ස්තූතියි, නැවත එන්න!' : 'THANK YOU, COME AGAIN!'}
              </div>

              {/* Barcode visual styling */}
              <div className="my-1 flex flex-col items-center justify-center">
                <div className="flex items-center justify-center gap-[1.5px] h-5">
                  {Array.from({ length: 30 }).map((_, i) => (
                    <div
                      key={i}
                      className="bg-black"
                      style={{
                        width: i % 3 === 0 ? '2px' : i % 5 === 0 ? '2.5px' : '1px',
                        height: '100%',
                      }}
                    />
                  ))}
                </div>
                <div className="text-[7.5px] tracking-widest mt-0.5 text-gray-700 font-mono">
                  *{settlement.receiptNumber}*
                </div>
              </div>

              <div className="text-[7.5px] text-gray-600 pt-0.5 border-t border-dotted border-gray-400">
                Software by Samantha TP: 0761402409
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Close Button */}
        <div className="p-2.5 px-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between no-print">
          <div className="text-[10.5px] text-slate-400">
            {isFullSettlement ? (
              <span className="text-emerald-400 font-bold">
                {isSi ? '✓ ණය පියවීම සාර්ථකයි!' : '✓ Credit fully settled!'}
              </span>
            ) : (
              <span className="text-amber-400 font-bold">
                {isSi
                  ? `ඉතිරි ණය: රු. ${formatLKR(settlement.remainingBalance)}`
                  : `Remaining: Rs. ${formatLKR(settlement.remainingBalance)}`}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-[10.5px] font-bold text-white bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            {isSi ? 'වසන්න' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
