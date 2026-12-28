import React, { useState, useEffect } from 'react';
import { Bill, CreditSettlement, PaymentMethod } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { processCreditPayment, loadStoreSettings } from '../utils/storage';
import { saveSettlementInstantly } from '../utils/syncService';
import {
  Wallet,
  CheckCircle2,
  X,
  CreditCard,
  Banknote,
  Globe,
  QrCode,
  Hash,
  Receipt,
  AlertTriangle,
  Calendar,
  Phone,
  User,
  MapPin,
  Sparkles,
} from 'lucide-react';

interface CreditPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  bill?: Bill | null;
  totalDue: number;
  billsList?: Bill[];
  setBills?: React.Dispatch<React.SetStateAction<Bill[]>>;
  onPaymentSuccess: (settlement: CreditSettlement) => void;
}

export const CreditPaymentModal: React.FC<CreditPaymentModalProps> = ({
  isOpen,
  onClose,
  customerName,
  customerPhone,
  customerAddress,
  bill,
  totalDue,
  billsList,
  setBills,
  onPaymentSuccess,
}) => {
  const [amountStr, setAmountStr] = useState<string>(String(totalDue > 0 ? totalDue : ''));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState<string>('');
  const [paymentRef, setPaymentRef] = useState<string>('');
  const [onlinePhone, setOnlinePhone] = useState<string>('');
  const [storeQrUrl, setStoreQrUrl] = useState<string>('');
  const [cashierName, setCashierName] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setAmountStr(String(totalDue > 0 ? totalDue : ''));
      setPaymentMethod('cash');
      setNotes('');
      setPaymentRef('');
      setOnlinePhone(customerPhone || '');
      const settings = loadStoreSettings();
      setCashierName(settings.cashierName || 'Cashier 01');
      setStoreQrUrl(settings.paymentQrUrl || '');
    }
  }, [isOpen, totalDue, customerPhone]);

  if (!isOpen) return null;

  const enteredAmount = parseFloat(amountStr) || 0;
  const remainingBalance = Math.max(0, totalDue - enteredAmount);
  const changeToReturn = Math.max(0, enteredAmount - totalDue);
  const isFullSettlement = enteredAmount >= totalDue && totalDue > 0;
  const isPartialSettlement = enteredAmount > 0 && enteredAmount < totalDue;
  const isValidAmount = enteredAmount > 0;

  const handleConfirm = () => {
    if (!isValidAmount) return;

    const extraNotesParts = [
      paymentRef.trim() ? `Ref: ${paymentRef.trim()}` : '',
      paymentMethod === 'online' && onlinePhone.trim() ? `Phone: ${onlinePhone.trim()}` : '',
      notes.trim(),
    ].filter(Boolean);

    const { updatedBills, settlement } = processCreditPayment({
      customerName: customerName || 'පාරිභෝගිකයා',
      customerPhone: (paymentMethod === 'online' && onlinePhone.trim()) || customerPhone,
      customerAddress,
      billId: bill?.id,
      amountPaid: enteredAmount,
      paymentMethod,
      notes: extraNotesParts.join(' | ') || undefined,
      cashierName,
      billsList,
    });

    if (setBills) {
      setBills(updatedBills);
    }

    // Instantly push debt settlement & updated bills to server so all devices update in real-time
    saveSettlementInstantly(settlement, updatedBills).catch((err) => {
      console.warn('Failed to instantly push settlement to server:', err);
    });

    onPaymentSuccess(settlement);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3 overflow-y-auto animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-[420px] shadow-2xl overflow-hidden flex flex-col my-auto">
        {/* Modal Header */}
        <div className="px-3.5 py-2.5 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Wallet className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-white leading-tight">
                ණය පියවීම සටහන් කිරීම
              </h3>
              <p className="text-[10px] text-slate-400">
                ගෙවන මුදල සටහන් කර රිසිට්පතක් නිකුත් කරන්න
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-3 flex flex-col gap-2.5 max-h-[82vh] overflow-y-auto">
          {/* Customer & Bill Information Banner */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between flex-wrap gap-1.5">
              <div className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="font-bold text-slate-100 text-xs">{customerName}</span>
              </div>
              {customerPhone && (
                <div className="flex items-center gap-1 text-slate-300 text-[10px] font-mono bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                  <Phone className="w-2.5 h-2.5 text-slate-400" />
                  <span>{customerPhone}</span>
                </div>
              )}
            </div>

            {customerAddress && (
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <MapPin className="w-2.5 h-2.5 text-slate-500" />
                <span>{customerAddress}</span>
              </div>
            )}

            {bill && (
              <div className="pt-1 mt-0.5 border-t border-slate-800/80 flex items-center justify-between text-[10.5px] text-slate-400">
                <div className="flex items-center gap-1">
                  <Receipt className="w-3 h-3 text-cyan-400" />
                  <span>බිල් අංකය:</span>
                  <span className="font-mono text-cyan-300 font-semibold">{bill.invoiceNumber}</span>
                </div>
                <div className="flex items-center gap-1 text-[10px]">
                  <Calendar className="w-2.5 h-2.5 text-slate-500" />
                  <span>{bill.date}</span>
                </div>
              </div>
            )}
          </div>

          {/* Current Debt Highlight Box (In RED) */}
          <div className="bg-rose-950/40 border border-rose-500/50 rounded-lg p-2.5 flex items-center justify-between">
            <div>
              <span className="text-[10px] text-rose-300 font-bold block uppercase tracking-wide">
                {bill ? 'බිලේ ණය මුදල:' : 'අයවිය යුතු මුළු ණය:'}
              </span>
              <span className="text-lg font-black font-mono text-rose-400">
                Rs. {formatLKR(totalDue)}
              </span>
            </div>
            <div className="bg-rose-900/40 text-rose-200 text-[10px] font-bold px-2 py-0.5 rounded-md border border-rose-700/60 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-rose-400" />
              <span>නොගෙවූ ණය</span>
            </div>
          </div>

          {/* Enter Amount Paying */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-bold text-slate-200 flex items-center justify-between">
              <span>ගෙවන මුදල (Amount Paying):</span>
              <span className="text-[9.5px] text-slate-400">LKR</span>
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold font-mono text-xs">
                Rs.
              </span>
              <input
                type="number"
                min="0"
                step="any"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0.00"
                autoFocus
                className="w-full bg-slate-950 border border-amber-500/70 text-amber-300 text-base font-black font-mono pl-9 pr-3 py-1.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500/50"
              />
            </div>

            {/* Quick Amount Buttons */}
            <div className="flex flex-wrap gap-1 mt-0.5">
              <button
                type="button"
                onClick={() => setAmountStr(String(totalDue))}
                className="px-2 py-0.5 text-[10px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-md transition-colors cursor-pointer"
              >
                සම්පූර්ණ මුදල (Rs. {formatLKR(totalDue)})
              </button>
              {totalDue > 500 && (
                <button
                  type="button"
                  onClick={() => setAmountStr('500')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  Rs. 500
                </button>
              )}
              {totalDue > 1000 && (
                <button
                  type="button"
                  onClick={() => setAmountStr('1000')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  Rs. 1,000
                </button>
              )}
              {totalDue > 2000 && (
                <button
                  type="button"
                  onClick={() => setAmountStr('2000')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  Rs. 2,000
                </button>
              )}
              {totalDue > 5000 && (
                <button
                  type="button"
                  onClick={() => setAmountStr('5000')}
                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  Rs. 5,000
                </button>
              )}
            </div>
          </div>

          {/* Payment Method Selector */}
          <div className="flex flex-col gap-1">
            <label className="text-[10.5px] font-semibold text-slate-300">
              ගෙවීම් ක්‍රමය (Payment Method):
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1 text-[10.5px] font-bold transition-all cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'bg-emerald-600 border-emerald-400 text-white shadow-sm'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <Banknote className="w-3 h-3" />
                <span>මුදලින් (Cash)</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1 text-[10.5px] font-bold transition-all cursor-pointer ${
                  paymentMethod === 'card'
                    ? 'bg-indigo-600 border-indigo-400 text-white shadow-sm'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <QrCode className="w-3 h-3" />
                <span>LankaQR</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('online')}
                className={`py-1.5 px-2 rounded-lg border flex items-center justify-center gap-1 text-[10.5px] font-bold transition-all cursor-pointer ${
                  paymentMethod === 'online'
                    ? 'bg-purple-600 border-purple-400 text-white shadow-sm'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <Globe className="w-3 h-3" />
                <span>Online</span>
              </button>
            </div>

            {paymentMethod === 'card' && (
              <div className="mt-1.5 bg-slate-950 border border-indigo-500/40 rounded-lg p-2 flex items-center gap-2.5">
                {storeQrUrl ? (
                  <div className="w-16 h-16 bg-white rounded p-1 shrink-0 flex items-center justify-center">
                    <img src={storeQrUrl} alt="LankaQR" className="w-full h-full object-contain" />
                  </div>
                ) : (
                  <div className="w-16 h-16 bg-slate-900 border border-dashed border-indigo-500/40 rounded shrink-0 flex items-center justify-center">
                    <QrCode className="w-6 h-6 text-indigo-400/70" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <label className="text-[10px] text-slate-300 font-semibold block mb-0.5">Reference No.</label>
                  <div className="relative">
                    <Hash className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="QR යොමු අංකය"
                      className="w-full pl-6 pr-2 py-1 text-xs font-mono bg-slate-900 text-indigo-200 border border-indigo-500/40 rounded focus:outline-none focus:border-indigo-400"
                    />
                  </div>
                </div>
              </div>
            )}

            {paymentMethod === 'online' && (
              <div className="mt-1.5 bg-slate-950 border border-purple-500/40 rounded-lg p-2 grid grid-cols-2 gap-1.5">
                <div>
                  <label className="text-[10px] text-slate-300 font-semibold block mb-0.5">Reference No.</label>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="Slip / Ref No."
                    className="w-full px-2 py-1 text-xs font-mono bg-slate-900 text-purple-200 border border-purple-500/40 rounded focus:outline-none focus:border-purple-400"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-300 font-semibold block mb-0.5">දුරකථන අංකය</label>
                  <input
                    type="tel"
                    value={onlinePhone}
                    onChange={(e) => setOnlinePhone(e.target.value)}
                    placeholder="077XXXXXXX"
                    className="w-full px-2 py-1 text-xs bg-slate-900 text-slate-100 border border-purple-500/40 rounded focus:outline-none focus:border-purple-400"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Real-time Calculation Summary Box */}
          <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 flex flex-col gap-1.5 text-[10.5px]">
            <div className="flex justify-between items-center text-slate-400">
              <span>පෙර ණය ශේෂය:</span>
              <span className="font-mono text-rose-400 font-bold">
                Rs. {formatLKR(totalDue)}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-300 font-semibold">
              <span>දැන් ගෙවන මුදල:</span>
              <span className="font-mono text-emerald-400 font-bold text-xs">
                Rs. {formatLKR(enteredAmount)}
              </span>
            </div>
            <div className="pt-1.5 border-t border-slate-800 flex justify-between items-center">
              <span className="font-bold text-slate-200">ඉතිරි ණය ශේෂය:</span>
              <span
                className={`font-mono font-black text-sm ${
                  remainingBalance === 0 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                Rs. {formatLKR(remainingBalance)}
              </span>
            </div>

            {changeToReturn > 0 && (
              <div className="flex justify-between items-center text-amber-300 font-semibold text-[10px]">
                <span>පාරිභෝගිකයාට ඉතිරි මුදල (Change):</span>
                <span className="font-mono font-bold">Rs. {formatLKR(changeToReturn)}</span>
              </div>
            )}

            {/* Status notification */}
            <div className="mt-0.5">
              {isFullSettlement && (
                <div className="bg-emerald-950/80 border border-emerald-600/70 text-emerald-200 px-2 py-1 rounded-md flex items-center gap-1.5 text-[10px] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>සම්පූර්ණයෙන්ම පියවා ඇත (Full Settlement - Balance Rs. 0.00)</span>
                </div>
              )}
              {isPartialSettlement && (
                <div className="bg-amber-950/60 border border-amber-600/70 text-amber-200 px-2 py-1 rounded-md flex items-center gap-1.5 text-[10px] font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>කොටස් ගෙවීමකි: ඉතිරි ණය Rs. {formatLKR(remainingBalance)} වේ.</span>
                </div>
              )}
            </div>
          </div>

          {/* Remarks / Note (Optional) */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-slate-400">සටහනක් (Remarks - Optional):</label>
            <input
              type="text"
              placeholder="උදා: පළමු වාරිකය, කමල් අයියා දුන්නේ..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="bg-slate-950 border border-slate-800 text-slate-200 text-[10.5px] px-2.5 py-1.5 rounded-md focus:outline-none focus:border-slate-600"
            />
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="px-3.5 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-slate-300 bg-slate-800 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            අවලංගු කරන්න (Cancel)
          </button>

          <button
            type="button"
            disabled={!isValidAmount}
            onClick={handleConfirm}
            className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all shadow-md cursor-pointer ${
              isValidAmount
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/50'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>ණය පියවීම තහවුරු කරන්න</span>
          </button>
        </div>
      </div>
    </div>
  );
};
