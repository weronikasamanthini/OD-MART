import React, { useState, useMemo, useEffect } from 'react';
import {
  Bill,
  CreditCustomer,
  CreditSettlement,
  PaymentMethod,
  Supplier,
  SupplierPaymentRecord,
} from '../types';
import {
  loadCustomers,
  loadSuppliers,
  loadSupplierPayments,
  processCreditPayment,
  processSupplierPayment,
  normalizePhone,
  getActiveStorePhone,
  getCurrentUser,
  saveBills,
  loadStoreSettings,
} from '../utils/storage';
import { saveSettlementInstantly, saveSuppliersInstantly } from '../utils/syncService';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  X,
  Search,
  UserCheck,
  Truck,
  Phone,
  Receipt,
  CheckCircle2,
  Banknote,
  CreditCard,
  Globe,
  QrCode,
  Hash,
  FileText,
  AlertCircle,
  ArrowRight,
  PenTool,
} from 'lucide-react';

interface PosDebtSupplierPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  billsList: Bill[];
  setBills?: React.Dispatch<React.SetStateAction<Bill[]>>;
  activeStorePhone?: string;
  cashierName?: string;
  onCreditPaymentSuccess: (settlement: CreditSettlement) => void;
  onSupplierPaymentSuccess: (payment: SupplierPaymentRecord) => void;
}

type PaymentModeTab = 'debtor' | 'supplier';

interface DebtorOption {
  kind: 'bill' | 'customer';
  id: string;
  bill?: Bill;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  invoiceNumber?: string;
  date?: string;
  dueAmount: number;
  unpaidCount?: number;
}

export const PosDebtSupplierPaymentModal: React.FC<PosDebtSupplierPaymentModalProps> = ({
  isOpen,
  onClose,
  billsList,
  setBills,
  activeStorePhone,
  cashierName,
  onCreditPaymentSuccess,
  onSupplierPaymentSuccess,
}) => {
  const effectivePhone = activeStorePhone || getActiveStorePhone();
  const [activeTab, setActiveTab] = useState<PaymentModeTab>('debtor');
  const [lookupQuery, setLookupQuery] = useState('');

  // Shared payment fields
  const [amountPaid, setAmountPaid] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Selected Debtor state
  const [selectedDebtor, setSelectedDebtor] = useState<DebtorOption | null>(null);

  // Selected or Manual Supplier state
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [manualSupplierName, setManualSupplierName] = useState('');
  const [manualSupplierPhone, setManualSupplierPhone] = useState('');
  const [supplierBillNumber, setSupplierBillNumber] = useState('');
  const [supplierPrevBalance, setSupplierPrevBalance] = useState('');

  const [suppliersList, setSuppliersList] = useState<Supplier[]>([]);
  const [customersList, setCustomersList] = useState<CreditCustomer[]>([]);
  const [supplierPaymentsHistory, setSupplierPaymentsHistory] = useState<SupplierPaymentRecord[]>([]);
  const [paymentRef, setPaymentRef] = useState('');
  const [onlinePhone, setOnlinePhone] = useState('');
  const [storeQrUrl, setStoreQrUrl] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSuppliersList(loadSuppliers(effectivePhone));
    setCustomersList(loadCustomers(effectivePhone));
    setSupplierPaymentsHistory(loadSupplierPayments(effectivePhone));
    setStoreQrUrl(loadStoreSettings(effectivePhone).paymentQrUrl || '');
    setPaymentRef('');
    setOnlinePhone('');
    setErrorMsg(null);
  }, [isOpen, effectivePhone]);

  // Reset form when switching tabs
  const handleSwitchTab = (tab: PaymentModeTab) => {
    setActiveTab(tab);
    setLookupQuery('');
    setAmountPaid('');
    setNotes('');
    setErrorMsg(null);
    setSelectedDebtor(null);
    setSelectedSupplier(null);
    setManualSupplierName('');
    setManualSupplierPhone('');
    setSupplierBillNumber('');
    setSupplierPrevBalance('');
  };

  // Unique Debtors lookup (matches Phone Number, Bill/Invoice No, or Name — never duplicates the same debtor)
  const debtorMatches = useMemo<DebtorOption[]>(() => {
    const unpaidBills = billsList.filter((b) => b.paymentMethod === 'credit' && !b.isCreditSettled);
    const q = lookupQuery.trim().toLowerCase();
    const qDigits = normalizePhone(q);

    // Build per-customer aggregated unpaid debt map (deduplicated by phone or normalized name)
    const customerDebtMap = new Map<
      string,
      { name: string; phone: string; address?: string; totalDue: number; count: number; invoices: string[] }
    >();

    unpaidBills.forEach((b) => {
      const pNorm = normalizePhone(b.customerPhone || '');
      const nameClean = (b.customerName || 'පාරිභෝගිකයා').trim();
      const key = pNorm || `name:${nameClean.toLowerCase()}`;
      const inv = (b.invoiceNumber || '').toLowerCase();
      const prev = customerDebtMap.get(key);
      if (prev) {
        prev.totalDue += b.grandTotal || 0;
        prev.count += 1;
        if (inv) prev.invoices.push(inv);
        if (!prev.name && nameClean) prev.name = nameClean;
        if (!prev.phone && b.customerPhone) prev.phone = b.customerPhone;
      } else {
        customerDebtMap.set(key, {
          name: nameClean || 'පාරිභෝගිකයා',
          phone: b.customerPhone || '',
          address: b.customerAddress,
          totalDue: b.grandTotal || 0,
          count: 1,
          invoices: inv ? [inv] : [],
        });
      }
    });

    // Also include registered customers when searching by name/phone even if balance is 0
    customersList.forEach((c) => {
      const pNorm = normalizePhone(c.phone || '');
      const key = pNorm || `name:${(c.name || '').trim().toLowerCase()}`;
      if (!key || key === 'name:') return;
      if (!customerDebtMap.has(key)) {
        customerDebtMap.set(key, {
          name: c.name,
          phone: c.phone,
          address: c.address,
          totalDue: 0,
          count: 0,
          invoices: [],
        });
      }
    });

    return Array.from(customerDebtMap.entries())
      .filter(([, c]) => {
        if (!q) return c.totalDue > 0;
        const nameMatch = c.name.toLowerCase().includes(q);
        const phoneMatch =
          c.phone.toLowerCase().includes(q) ||
          (qDigits.length >= 3 && normalizePhone(c.phone).includes(qDigits));
        const invMatch = c.invoices.some((inv) => inv.includes(q));
        return (nameMatch || phoneMatch || invMatch) && (c.totalDue > 0 || q.length >= 3);
      })
      .map(([key, c]) => ({
        kind: 'customer' as const,
        id: `cust-${key}`,
        customerName: c.name,
        customerPhone: c.phone,
        customerAddress: c.address,
        dueAmount: c.totalDue,
        unpaidCount: c.count,
      }))
      .slice(0, 15);
  }, [billsList, customersList, lookupQuery]);

  // Suppliers lookup (matches Phone Number, Supplier Name, or Past Bill No)
  const supplierMatches = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    const qDigits = normalizePhone(q);

    return suppliersList
      .filter((s) => {
        if (!q) return true;
        const nameMatch = s.name.toLowerCase().includes(q);
        const contactMatch = (s.contactPerson || '').toLowerCase().includes(q);
        const phoneMatch =
          (s.phone || '').toLowerCase().includes(q) ||
          (qDigits.length >= 3 && normalizePhone(s.phone || '').includes(qDigits));
        const pastBillMatch = supplierPaymentsHistory.some(
          (p) =>
            (p.supplierId === s.id || normalizePhone(p.supplierPhone || '') === normalizePhone(s.phone || '')) &&
            (p.billNumber || '').toLowerCase().includes(q)
        );
        return nameMatch || contactMatch || phoneMatch || pastBillMatch;
      })
      .slice(0, 10);
  }, [suppliersList, supplierPaymentsHistory, lookupQuery]);

  const handleSelectDebtor = (opt: DebtorOption) => {
    setSelectedDebtor(opt);
    setAmountPaid(opt.dueAmount > 0 ? opt.dueAmount.toFixed(2) : '');
    setErrorMsg(null);
  };

  const handleSelectSupplier = (sup: Supplier) => {
    setSelectedSupplier(sup);
    setManualSupplierName(sup.name);
    setManualSupplierPhone(sup.phone);
    const bal = Number(sup.outstandingBalance) || 0;
    setSupplierPrevBalance(bal > 0 ? bal.toFixed(2) : '');
    if (bal > 0) setAmountPaid(bal.toFixed(2));
    setErrorMsg(null);
  };

  // If user types a bill number or phone directly in lookup when in Supplier tab, convenience prefill
  const handleLookupChange = (val: string) => {
    setLookupQuery(val);
    setErrorMsg(null);
    if (activeTab === 'supplier' && !selectedSupplier) {
      const digitsOnly = val.replace(/\D/g, '');
      if (digitsOnly.length >= 9) {
        setManualSupplierPhone(val.trim());
      } else if (val.trim() && !/^\d+$/.test(val.trim())) {
        // Could be bill no or name — leave to user inputs
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const amt = parseFloat(amountPaid);
    if (isNaN(amt) || amt <= 0) {
      setErrorMsg('කරුණාකර වලංගු ගෙවන මුදලක් ඇතුළත් කරන්න (Rs. 0 ට වැඩි)');
      return;
    }

    const activeCashier = cashierName || getCurrentUser().name || 'Cashier 01';

    if (activeTab === 'debtor') {
      if (!selectedDebtor) {
        setErrorMsg('කරුණාකර පළමුව ණයහිමියා හෝ බිල්පත තෝරන්න');
        return;
      }

      setIsSubmitting(true);
      try {
        const extraNote = [
          paymentRef.trim() ? `Ref: ${paymentRef.trim()}` : '',
          paymentMethod === 'online' && onlinePhone.trim() ? `Phone: ${onlinePhone.trim()}` : '',
          notes.trim(),
        ].filter(Boolean).join(' | ');

        const { updatedBills, settlement } = processCreditPayment({
          customerName: selectedDebtor.customerName,
          customerPhone: (paymentMethod === 'online' && onlinePhone.trim()) || selectedDebtor.customerPhone,
          customerAddress: selectedDebtor.customerAddress,
          billId: selectedDebtor.bill?.id,
          amountPaid: amt,
          paymentMethod,
          notes: extraNote || undefined,
          cashierName: activeCashier,
          billsList,
        });

        saveBills(updatedBills, effectivePhone);
        if (setBills) {
          setBills(updatedBills);
        }
        window.dispatchEvent(
          new CustomEvent('sahanya_bills_updated', {
            detail: { bills: updatedBills, phone: effectivePhone },
          })
        );

        saveSettlementInstantly(settlement, updatedBills, effectivePhone).catch((err) => {
          console.warn('Background settlement sync error:', err);
        });

        onClose();
        onCreditPaymentSuccess(settlement);
      } catch (err: any) {
        setErrorMsg(err?.message || 'ණය ගෙවීම සටහන් කිරීමට නොහැකි විය');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Supplier Payment Submission
    const supName = (selectedSupplier?.name || manualSupplierName).trim();
    const supPhone = (selectedSupplier?.phone || manualSupplierPhone).trim();
    if (!supName && !supPhone) {
      setErrorMsg('කරුණාකර සැපයුම්කරුගේ නම හෝ දුරකථන අංකය ඇතුළත් කරන්න / තෝරන්න');
      return;
    }

    const prevBalNum = parseFloat(supplierPrevBalance);
    const effectivePrevBalance = !isNaN(prevBalNum) && prevBalNum >= 0
      ? prevBalNum
      : Number(selectedSupplier?.outstandingBalance) || 0;

    setIsSubmitting(true);
    try {
      const { payment, updatedSuppliers } = processSupplierPayment(
        {
          supplierId: selectedSupplier?.id,
          supplierName: supName || supPhone,
          supplierPhone: supPhone,
          supplierAddress: selectedSupplier?.address,
          billNumber: supplierBillNumber.trim() || undefined,
          previousBalance: effectivePrevBalance,
          amountPaid: amt,
          paymentMethod,
          notes: [
            paymentRef.trim() ? `Ref: ${paymentRef.trim()}` : '',
            paymentMethod === 'online' && onlinePhone.trim() ? `Phone: ${onlinePhone.trim()}` : '',
            notes.trim(),
          ].filter(Boolean).join(' | ') || undefined,
          cashierName: activeCashier,
        },
        effectivePhone
      );

      if (selectedSupplier) {
        saveSuppliersInstantly(updatedSuppliers, effectivePhone).catch((err) => {
          console.warn('Background supplier sync error:', err);
        });
      }

      onClose();
      onSupplierPaymentSuccess(payment);
    } catch (err: any) {
      setErrorMsg(err?.message || 'සැපයුම්කරු ගෙවීම සටහන් කිරීමට නොහැකි විය');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-2 sm:p-3 overflow-y-auto animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-xl shadow-2xl flex flex-col my-auto max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <Banknote className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white leading-tight">
                ණයහිමියන් හා සැපයුම්කරුවන්ගේ මුදල් ගෙවීම්
              </h3>
              <p className="text-[11px] text-slate-400">
                දුරකථන අංකය හෝ බිල් අංකය ඇතුළත් කර ගෙවීම් සටහන් කර බිල්පතක් නිකුත් කරන්න
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-4 pt-3 pb-2 bg-slate-900 border-b border-slate-800 grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleSwitchTab('debtor')}
            className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer ${
              activeTab === 'debtor'
                ? 'bg-emerald-600 text-white border-emerald-400 shadow-lg shadow-emerald-950/60'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800/70'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            <span>ණයහිමියන් (Debtors)</span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchTab('supplier')}
            className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer ${
              activeTab === 'supplier'
                ? 'bg-sky-600 text-white border-sky-400 shadow-lg shadow-sky-950/60'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800/70'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>සැපයුම්කරුවන් (Suppliers)</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="p-4 overflow-y-auto flex-1 space-y-3.5">
          {/* Universal Search by Phone Number or Bill Number */}
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">
              {activeTab === 'debtor'
                ? '🔍 දුරකථන අංකය, බිල් අංකය (INV-...) හෝ නම ඇතුළත් කරන්න'
                : '🔍 සැපයුම්කරුගේ දුරකථන අංකය, නම හෝ බිල් අංකය ඇතුළත් කරන්න'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={lookupQuery}
                onChange={(e) => handleLookupChange(e.target.value)}
                placeholder={
                  activeTab === 'debtor'
                    ? 'උදා: 077XXXXXXX හෝ INV-2026... හෝ නම'
                    : 'උදා: 077XXXXXXX හෝ ආයතනයේ නම හෝ බිල් අංකය'
                }
                className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-xl pl-9 pr-8 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none font-medium"
              />
              {lookupQuery && (
                <button
                  type="button"
                  onClick={() => setLookupQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* DEBTORS VIEW */}
          {activeTab === 'debtor' && (
            <>
              {/* Matching Debtors Only */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 space-y-1.5 max-h-44 overflow-y-auto">
                <div className="text-[11px] font-bold text-slate-400 px-1 flex items-center justify-between">
                  <span>ණයහිමියන් ({debtorMatches.length})</span>
                  {selectedDebtor && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDebtor(null);
                        setAmountPaid('');
                      }}
                      className="text-[10px] text-amber-400 hover:underline cursor-pointer"
                    >
                      වෙනස් කරන්න
                    </button>
                  )}
                </div>

                {debtorMatches.length === 0 ? (
                  <div className="text-center py-4 text-xs text-slate-500">
                    ගැලපෙන ණයහිමියන් හමු නොවීය
                  </div>
                ) : (
                  debtorMatches.map((opt) => {
                    const isSelected = selectedDebtor?.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectDebtor(opt)}
                        className={`w-full text-left px-3 py-2 rounded-lg border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-950/70 border-emerald-500 text-white shadow'
                            : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 text-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-xs truncate text-white">{opt.customerName}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2 mt-0.5">
                            {opt.customerPhone && <span>📞 {opt.customerPhone}</span>}
                            {(opt.unpaidCount || 0) > 0 && (
                              <span className="text-sky-300 font-sans">
                                ({opt.unpaidCount} නොපියවූ බිල්)
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs font-black font-mono text-rose-400">
                            Rs. {formatLKR(opt.dueAmount)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {isSelected ? '✓ තෝරාගෙන ඇත' : 'තෝරන්න'}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {selectedDebtor && (
                <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-emerald-200 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{selectedDebtor.customerName}</span>
                        {selectedDebtor.invoiceNumber && (
                          <span className="font-mono text-[11px] text-amber-300">
                            ({selectedDebtor.invoiceNumber})
                          </span>
                        )}
                      </div>
                      {selectedDebtor.customerPhone && (
                        <div className="text-[11px] text-slate-400 font-mono">
                          📞 {selectedDebtor.customerPhone}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 block">ගෙවිය යුතු මුදල</span>
                      <span className="text-sm font-black font-mono text-rose-400">
                        Rs. {formatLKR(selectedDebtor.dueAmount)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* SUPPLIERS VIEW */}
          {activeTab === 'supplier' && (
            <>
              {/* Matching Registered Suppliers */}
              {supplierMatches.length > 0 && (
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2 space-y-1.5 max-h-36 overflow-y-auto">
                  <div className="text-[11px] font-bold text-slate-400 px-1 flex items-center justify-between">
                    <span>සැපයුම්කරුවන් ({supplierMatches.length})</span>
                    {selectedSupplier && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSupplier(null);
                          setManualSupplierName('');
                          setManualSupplierPhone('');
                          setSupplierPrevBalance('');
                          setAmountPaid('');
                        }}
                        className="text-[10px] text-amber-400 hover:underline cursor-pointer"
                      >
                        වෙනත් / අතින් ඇතුළත් කරන්න
                      </button>
                    )}
                  </div>
                  {supplierMatches.map((sup) => {
                    const isSelected = selectedSupplier?.id === sup.id;
                    const bal = Number(sup.outstandingBalance) || 0;
                    return (
                      <button
                        key={sup.id}
                        type="button"
                        onClick={() => handleSelectSupplier(sup)}
                        className={`w-full text-left px-3 py-2 rounded-lg border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'bg-sky-950/70 border-sky-500 text-white shadow'
                            : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 text-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-xs truncate">{sup.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2">
                            <span>📞 {sup.phone}</span>
                            {sup.contactPerson && <span className="font-sans">({sup.contactPerson})</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-xs font-black font-mono ${bal > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                            {bal > 0 ? `Rs. ${formatLKR(bal)}` : 'ශේෂය Rs. 0'}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {isSelected ? '✓ තෝරා ඇත' : 'තෝරන්න'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Supplier Details & Bill Number Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    සැපයුම්කරුගේ නම *
                  </label>
                  <input
                    type="text"
                    value={manualSupplierName}
                    onChange={(e) => {
                      setManualSupplierName(e.target.value);
                      if (selectedSupplier && e.target.value !== selectedSupplier.name) {
                        setSelectedSupplier(null);
                      }
                    }}
                    placeholder="ආයතනයේ / සැපයුම්කරුගේ නම"
                    className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    දුරකථන අංකය (Phone)
                  </label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={manualSupplierPhone}
                      onChange={(e) => setManualSupplierPhone(e.target.value)}
                      placeholder="07XXXXXXXX"
                      className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg pl-8 pr-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-amber-300 mb-1">
                    බිල්පත් අංකය (Supplier Bill No)
                  </label>
                  <div className="relative">
                    <Receipt className="w-3.5 h-3.5 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={supplierBillNumber}
                      onChange={(e) => setSupplierBillNumber(e.target.value)}
                      placeholder="උදා: B-10452"
                      className="w-full bg-slate-900 border border-amber-500/40 focus:border-amber-400 rounded-lg pl-8 pr-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    පෙර ගෙවීමට ඇති මුදල (Rs.)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={supplierPrevBalance}
                    onChange={(e) => setSupplierPrevBalance(e.target.value)}
                    placeholder="0.00 (විකල්ප)"
                    className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}

          {/* Amount Paid Input + Payment Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-emerald-300">
                  ගෙවන මුදල (Rs.) *
                </label>
                {activeTab === 'debtor' && selectedDebtor && selectedDebtor.dueAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountPaid(selectedDebtor.dueAmount.toFixed(2))}
                    className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 cursor-pointer"
                  >
                    සම්පූර්ණ මුදල
                  </button>
                )}
                {activeTab === 'supplier' && parseFloat(supplierPrevBalance) > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountPaid(parseFloat(supplierPrevBalance).toFixed(2))}
                    className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 border border-sky-500/40 cursor-pointer"
                  >
                    සම්පූර්ණ ශේෂය
                  </button>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amountPaid}
                onChange={(e) => {
                  setAmountPaid(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="0.00"
                className="w-full bg-slate-950 border-2 border-emerald-500/50 focus:border-emerald-400 rounded-xl px-3 py-2 text-base font-black font-mono text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                ගෙවීම් ක්‍රමය (Method)
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cash')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all ${
                    paymentMethod === 'cash'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>මුදලින්</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('card')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all ${
                    paymentMethod === 'card'
                      ? 'bg-indigo-600 text-white border-indigo-400 shadow'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>LankaQR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('online')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all ${
                    paymentMethod === 'online'
                      ? 'bg-violet-600 text-white border-violet-400 shadow'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Online</span>
                </button>
              </div>
            </div>
          </div>

          {paymentMethod === 'card' && (
            <div className="bg-slate-950 border border-indigo-500/40 rounded-xl p-2.5 flex items-center gap-2.5">
              {storeQrUrl ? (
                <div className="w-16 h-16 bg-white rounded-lg p-1 shrink-0 flex items-center justify-center">
                  <img src={storeQrUrl} alt="LankaQR" className="w-full h-full object-contain" />
                </div>
              ) : (
                <div className="w-16 h-16 bg-slate-900 border border-dashed border-indigo-500/40 rounded-lg shrink-0 flex items-center justify-center">
                  <QrCode className="w-6 h-6 text-indigo-400/70" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <label className="text-[10px] font-bold text-slate-300 block mb-0.5">Reference No. (යොමු අංකය)</label>
                <div className="relative">
                  <Hash className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="QR යොමු අංකය"
                    className="w-full pl-6 pr-2 py-1.5 text-xs font-mono bg-slate-900 text-indigo-200 border border-indigo-500/40 rounded-lg focus:outline-none focus:border-indigo-400"
                  />
                </div>
              </div>
            </div>
          )}

          {paymentMethod === 'online' && (
            <div className="bg-slate-950 border border-violet-500/40 rounded-xl p-2.5 grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold text-slate-300 block mb-0.5">Reference No.</label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Slip / Ref No."
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-900 text-violet-200 border border-violet-500/40 rounded-lg focus:outline-none focus:border-violet-400"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-300 block mb-0.5">දුරකථන අංකය</label>
                <input
                  type="tel"
                  value={onlinePhone}
                  onChange={(e) => setOnlinePhone(e.target.value)}
                  placeholder="077XXXXXXX"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-900 text-slate-100 border border-violet-500/40 rounded-lg focus:outline-none focus:border-violet-400"
                />
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-[11px] font-bold text-slate-400 mb-1 flex items-center gap-1">
              <FileText className="w-3 h-3" />
              <span>විශේෂ සටහන් (විකල්ප)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="උදා: අර්ධ ගෙවීම / චෙක්පත් අංකය ආදිය..."
              className="w-full bg-slate-950 border border-slate-800 focus:border-slate-600 rounded-xl px-3 py-1.5 text-xs text-slate-200 focus:outline-none"
            />
          </div>

          {activeTab === 'supplier' && (
            <div className="flex items-center gap-2 bg-amber-950/40 border border-amber-500/40 rounded-xl px-3 py-2 text-[11px] text-amber-200">
              <PenTool className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                සැපයුම්කරුට ලබාදෙන බිල්පතේ <strong>සැපයුම්කරුගේ අත්සන</strong> හා{' '}
                <strong>මුදල් ගෙවූ අයගේ අත්සන</strong> යෙදීමට වෙනම කොටස් මුද්‍රණය වේ.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 bg-rose-950/70 border border-rose-500/50 rounded-xl px-3 py-2 text-xs text-rose-200 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Submit Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              අවලංගු කරන්න
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`px-5 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-lg transition-all cursor-pointer active:scale-95 ${
                activeTab === 'debtor'
                  ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-950'
                  : 'bg-sky-600 hover:bg-sky-500 shadow-sky-950'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? 'සුරකිමින්...'
                  : activeTab === 'debtor'
                  ? 'ගෙවීම සටහන් කර බිල නිකුත් කරන්න'
                  : 'ගෙවීම සටහන් කර අත්සන් බිල නිකුත් කරන්න'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
