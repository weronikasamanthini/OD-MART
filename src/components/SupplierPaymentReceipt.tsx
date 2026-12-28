import React, { useRef, useState } from 'react';
import { SupplierPaymentRecord } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { sanitizeToEnglish } from '../utils/bluetoothPrinter';
import {
  generateSupplierPaymentJpg,
  shareJpgViaWhatsApp,
} from '../utils/receiptImage';
import { useLanguage } from '../context/LanguageContext';
import {
  Printer,
  Share2,
  Check,
  X,
  Copy,
  FileCheck2,
  PenTool,
} from 'lucide-react';

interface SupplierPaymentReceiptProps {
  payment: SupplierPaymentRecord;
  onClose?: () => void;
}

export const SupplierPaymentReceipt: React.FC<SupplierPaymentReceiptProps> = ({
  payment,
  onClose,
}) => {
  const { language } = useLanguage();
  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';

  const [paperSize, setPaperSize] = useState<'80mm' | '58mm'>('80mm');
  const [copied, setCopied] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const receiptRef = useRef<HTMLDivElement>(null);

  const store = payment.storeSettings;
  const storePhone = store.phone || '0761402409';
  const storeNameSinhala = store.storeNameSinhala || store.storeName || 'OD MART';
  const storeNameEnglish = sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART');
  const storeCityEnglish = store.city ? sanitizeToEnglish(store.city, '') : '';
  const storeCitySinhala = (store.city || '').trim();

  const handlePrintWithSize = (size: '80mm' | '58mm') => {
    if (isPrinting) return;
    setPaperSize(size);
    setIsPrinting(true);

    document.body.classList.remove('paper-58mm', 'paper-80mm', 'paper-auto', 'paper-a4');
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
      try {
        window.print();
      } finally {
        setTimeout(() => {
          window.removeEventListener('afterprint', handleAfterPrint);
          exitPrintView();
        }, 400);
      }
    }, 80);
  };

  const handleShareWhatsApp = async () => {
    try {
      const jpgResult = await generateSupplierPaymentJpg(payment, store, language);
      const caption = isSi
        ? `${storeNameSinhala} - සැපයුම්කරු වවුචරය: ${payment.voucherNumber} (රු. ${formatLKR(payment.amountPaid)})`
        : `${storeNameEnglish} - Voucher: ${payment.voucherNumber} (Rs. ${formatLKR(payment.amountPaid)})`;
      await shareJpgViaWhatsApp({
        blob: jpgResult.blob,
        pngBlob: jpgResult.pngBlob,
        filename: jpgResult.filename,
        phone: payment.supplierPhone || '',
        title: caption,
        caption,
      });
    } catch {
      // Fallback silently ignored if canvas fails
    }
  };

  const handleCopyText = () => {
    const text = isSi
      ? `${storeNameSinhala}\nසැපයුම්කරු ගෙවීමේ වවුචරය: ${payment.voucherNumber}\nදිනය: ${payment.date} ${payment.time}\nසැපයුම්කරු: ${payment.supplierName}${payment.billNumber ? `\nබිල් අංකය: ${payment.billNumber}` : ''}\nගෙවූ මුදල: රු. ${formatLKR(payment.amountPaid)}\nඉතිරි ශේෂය: රු. ${formatLKR(payment.remainingBalance)}`
      : `${storeNameEnglish}\nSUPPLIER PAYMENT VOUCHER: ${payment.voucherNumber}\nDate: ${payment.date} ${payment.time}\nSupplier: ${sanitizeToEnglish(payment.supplierName, payment.supplierName)}${payment.billNumber ? `\nBill No: ${payment.billNumber}` : ''}\nPaid: Rs. ${formatLKR(payment.amountPaid)}\nRemaining: Rs. ${formatLKR(payment.remainingBalance)}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-start sm:items-center justify-center p-2 sm:p-3 overflow-y-auto animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-[430px] shadow-2xl flex flex-col my-auto max-h-[95vh] overflow-hidden">
        {/* Top Control Bar */}
        <div className="px-3 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-1.5">
            <div className="w-6 h-6 rounded-md bg-sky-500/20 text-sky-400 flex items-center justify-center">
              <FileCheck2 className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-white leading-tight flex items-center gap-1.5">
                <span>{isSi ? 'සැපයුම්කරු ගෙවීමේ බිල්පත' : 'Supplier Payment Voucher'}</span>
                <span className="text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.2 rounded flex items-center gap-0.5">
                  <PenTool className="w-2.5 h-2.5" /> {isSi ? 'අත්සන් සහිතයි' : 'With Signatures'}
                </span>
              </h3>
              <p className="text-[9.5px] text-slate-400 font-mono">{payment.voucherNumber}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex bg-slate-800 p-0.5 rounded-md border border-slate-700 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setPaperSize('80mm')}
                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                  paperSize === '80mm'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                80mm
              </button>
              <button
                type="button"
                onClick={() => setPaperSize('58mm')}
                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                  paperSize === '58mm'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                58mm
              </button>
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Action Buttons Toolbar */}
        <div className="p-2 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-center gap-1.5 no-print shrink-0">
          <button
            type="button"
            onClick={() => handlePrintWithSize('80mm')}
            className="flex-1 min-w-[95px] bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isSi ? '80mm මුද්‍රණය' : 'Print 80mm'}</span>
          </button>

          <button
            type="button"
            onClick={() => handlePrintWithSize('58mm')}
            className="flex-1 min-w-[95px] bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isSi ? '58mm මුද්‍රණය' : 'Print 58mm'}</span>
          </button>

          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="bg-emerald-800 hover:bg-emerald-700 text-emerald-100 text-[11px] font-bold px-2.5 py-1.5 rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
            title={isSi ? 'වවුචරය JPG රූපයක් ලෙස WhatsApp මගින් යවන්න' : 'Share voucher as JPG image on WhatsApp'}
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp JPG</span>
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold p-1.5 rounded-lg transition-colors cursor-pointer"
            title={isSi ? 'පිටපත් කරන්න' : 'Copy text'}
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Scrollable Receipt Preview Canvas */}
        <div className="p-2.5 sm:p-3 bg-slate-950/60 overflow-y-auto flex-1 flex items-start justify-center">
          <div
            ref={receiptRef}
            id="printable-supplier-receipt"
            className={`bg-white text-black font-mono shadow-lg select-text thermal-receipt-print ${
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
            {/* Header */}
            <div className="text-center pb-1.5 border-b border-dashed border-black">
              {isSi ? (
                <div
                  className="font-bold text-[12px] leading-tight text-black"
                  style={{
                    fontFamily: "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif",
                    fontWeight: 800,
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

            {/* Banner */}
            <div className="py-1.5 text-center border-b-2 border-black font-bold tracking-wide text-[9.5px]">
              {isSi ? 'සැපයුම්කරු මුදල් ගෙවීමේ බිල්පත' : 'SUPPLIER PAYMENT VOUCHER'}
            </div>

            {/* Meta Details */}
            <div className="py-1.5 border-b border-dashed border-black text-[9.5px] flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>{isSi ? `දිනය: ${payment.date}` : `DATE: ${payment.date}`}</span>
                <span>{isSi ? `වේලාව: ${payment.time}` : `TIME: ${payment.time}`}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>{isSi ? 'වවුචර් අංකය:' : 'VOUCHER NO:'}</span>
                <span>{payment.voucherNumber}</span>
              </div>
              {payment.billNumber && (
                <div className="flex justify-between font-bold">
                  <span>{isSi ? 'සැපයුම් බිල:' : 'SUPP BILL NO:'}</span>
                  <span>{payment.billNumber}</span>
                </div>
              )}
              {payment.cashierName && (
                <div className="flex justify-between">
                  <span>{isSi ? 'ගෙවූ අය:' : 'PAID BY:'}</span>
                  <span>
                    {isSi
                      ? payment.cashierName
                      : sanitizeToEnglish(payment.cashierName, 'Cashier 01')}
                  </span>
                </div>
              )}
              <div className="pt-1 mt-0.5 border-t border-dotted border-black flex flex-col gap-0.5">
                <div className="flex justify-between font-bold">
                  <span>{isSi ? 'සැපයුම්කරු:' : 'SUPPLIER:'}</span>
                  <span
                    className="text-right font-bold"
                    style={{
                      fontFamily: isSi
                        ? "'Noto Sans Sinhala', 'Iskoola Pota', monospace"
                        : "'Courier New', Courier, monospace",
                    }}
                  >
                    {isSi
                      ? payment.supplierName
                      : sanitizeToEnglish(payment.supplierName, payment.supplierName)}
                  </span>
                </div>
                {payment.supplierPhone && (
                  <div className="flex justify-between">
                    <span>{isSi ? 'දුරකථන:' : 'PHONE:'}</span>
                    <span>{payment.supplierPhone}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Financial Details */}
            <div className="py-1.5 border-b border-dashed border-black flex flex-col gap-1 text-[10px]">
              {payment.previousBalance > 0 && (
                <div className="flex justify-between font-bold">
                  <span>{isSi ? 'පෙර ශේෂය:' : 'PREV DUE:'}</span>
                  <span>{cur} {formatLKR(payment.previousBalance)}</span>
                </div>
              )}

              <div className="flex justify-between font-black text-[11.5px] py-0.5 border-y border-black">
                <span>{isSi ? 'ගෙවූ මුදල:' : 'AMOUNT PAID:'}</span>
                <span>{cur} {formatLKR(payment.amountPaid)}</span>
              </div>

              {payment.previousBalance > 0 && (
                <div className="flex justify-between font-bold">
                  <span>{isSi ? 'ඉතිරි ශේෂය:' : 'BALANCE:'}</span>
                  <span>{cur} {formatLKR(payment.remainingBalance)}</span>
                </div>
              )}
            </div>

            {/* Method & Notes */}
            <div className="py-1 border-b border-dashed border-black text-[9px] flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>{isSi ? 'ගෙවීම් ක්‍රමය:' : 'PAYMENT METHOD:'}</span>
                <span className={`font-bold ${isSi ? '' : 'uppercase'}`}>
                  {isSi
                    ? payment.paymentMethod === 'cash'
                      ? 'මුදල්'
                      : payment.paymentMethod === 'card'
                      ? 'LankaQR'
                      : 'Online'
                    : payment.paymentMethod === 'card'
                    ? 'LANKAQR'
                    : payment.paymentMethod.toUpperCase()}
                </span>
              </div>
              {payment.notes && (
                <div className="flex justify-between gap-2 pt-0.5">
                  <span>{isSi ? 'සටහන:' : 'NOTES:'}</span>
                  <span className="text-right">
                    {isSi
                      ? payment.notes
                      : sanitizeToEnglish(payment.notes, payment.notes)}
                  </span>
                </div>
              )}
            </div>

            {/* SIGNATURES SECTION */}
            <div className="py-2.5 border-b border-dashed border-black flex flex-col gap-3.5 text-[9px] font-bold text-black">
              <div className="text-center text-[8.5px] tracking-wider font-black">
                {isSi ? '*** අත්සන් ***' : '*** AUTHORIZED SIGNATURES ***'}
              </div>

              {/* Signature 1: Supplier Signature */}
              <div className="pt-4">
                <div className="border-b border-dotted border-black w-full mb-1" />
                <div className="flex justify-between items-center text-[8.5px]">
                  <span
                    style={{
                      fontFamily: isSi
                        ? "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif"
                        : "'Courier New', Courier, monospace",
                      fontWeight: 700,
                    }}
                  >
                    {isSi ? 'සැපයුම්කරුගේ අත්සන' : 'Supplier Signature'}
                  </span>
                </div>
              </div>

              {/* Signature 2: Payer / Store Authorized Signature */}
              <div className="pt-4">
                <div className="border-b border-dotted border-black w-full mb-1" />
                <div className="flex justify-between items-center text-[8.5px]">
                  <span
                    style={{
                      fontFamily: isSi
                        ? "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif"
                        : "'Courier New', Courier, monospace",
                      fontWeight: 700,
                    }}
                  >
                    {isSi ? 'මුදල් ගෙවූ අයගේ අත්සන' : 'Authorized Signature'}
                  </span>
                </div>
              </div>

              <div className="flex justify-between items-center text-[8.5px] pt-1">
                <span>{isSi ? 'දිනය: ____/____/20____' : 'DATE: ____/____/20____'}</span>
                <span>{isSi ? 'හැ.අංකය: ______________' : 'NIC / ID: ______________'}</span>
              </div>
            </div>

            {/* Footer */}
            <div className="pt-1.5 text-center text-[8.5px] flex flex-col gap-0.5">
              <div className="my-1 flex flex-col items-center justify-center">
                <div className="flex items-center justify-center gap-[1.5px] h-4">
                  {Array.from({ length: 28 }).map((_, i) => (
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
                <div className="text-[7.5px] tracking-widest mt-0.5 font-mono">
                  *{payment.voucherNumber}*
                </div>
              </div>

              <div className="text-[7.5px] text-black pt-0.5 border-t border-dotted border-black font-bold">
                Software by Samantha TP: 0761402409
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Close Footer */}
        <div className="p-2.5 px-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between no-print shrink-0">
          <span className="text-[11px] text-emerald-400 font-bold">
            {isSi ? '✓ සැපයුම්කරු ගෙවීම සටහන් කරන ලදී' : '✓ Supplier payment recorded'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-bold text-white bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            {isSi ? 'වසන්න' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
