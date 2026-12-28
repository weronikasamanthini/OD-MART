import React, { useState, useMemo } from 'react';
import { Bill, CreditSettlement } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { settleBillCredit, loadStoreSettings, loadCreditSettlements } from '../utils/storage';
import { pushLocalBillsToServer } from '../utils/syncService';
import { CreditPaymentModal } from './CreditPaymentModal';
import { CreditSettlementReceipt } from './CreditSettlementReceipt';
import { useLanguage } from '../context/LanguageContext';
import { getLocalizedItemName } from '../utils/bluetoothPrinter';
import {
  Users,
  Phone,
  MapPin,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  X,
  ArrowUpDown,
  Receipt,
  Wallet,
  Search,
  MessageCircle,
  ExternalLink,
  ChevronDown,
  ShoppingBag,
  ArrowLeft,
  Check,
  Printer,
  RotateCcw,
} from 'lucide-react';

export interface CustomerCreditSummary {
  key: string;
  name: string;
  phone: string;
  address: string;
  totalCreditBilled: number;
  unpaidBalance: number;
  settledTotal: number;
  billsCount: number;
  unpaidBillsCount: number;
  lastBillDate: string;
  lastBillTime: string;
  bills: Bill[];
}

interface CreditCustomerCardsProps {
  bills: Bill[];
  setBills?: React.Dispatch<React.SetStateAction<Bill[]>>;
  onViewBill: (bill: Bill) => void;
  onWhatsAppReminder: (bill: Bill) => void;
}

export const CreditCustomerCards: React.FC<CreditCustomerCardsProps> = ({
  bills,
  setBills,
  onViewBill,
  onWhatsAppReminder,
}) => {
  const { language } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'unpaid' | 'settled'>('all');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerCreditSummary | null>(null);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc'); // Chronological: asc = oldest to newest
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Settlement Prompt Modal and Receipt state
  const [paymentModalTarget, setPaymentModalTarget] = useState<{
    customerName: string;
    customerPhone?: string;
    customerAddress?: string;
    bill?: Bill | null;
    totalDue: number;
  } | null>(null);

  const [activeSettlementReceipt, setActiveSettlementReceipt] = useState<CreditSettlement | null>(null);

  // Group credit bills by customer
  const customerSummaries = useMemo(() => {
    const creditBills = bills.filter((b) => b.paymentMethod === 'credit');
    const map = new Map<string, CustomerCreditSummary>();

    creditBills.forEach((bill) => {
      const rawPhone = (bill.customerPhone || '').replace(/\D/g, '');
      const rawName = (bill.customerName || '').trim();
      const key = rawPhone || rawName.toLowerCase() || 'unknown';

      if (!map.has(key)) {
        map.set(key, {
          key,
          name: bill.customerName || 'නමක් නැත (Unnamed)',
          phone: bill.customerPhone || '',
          address: bill.customerAddress || '',
          totalCreditBilled: 0,
          unpaidBalance: 0,
          settledTotal: 0,
          billsCount: 0,
          unpaidBillsCount: 0,
          lastBillDate: bill.date,
          lastBillTime: bill.time,
          bills: [],
        });
      }

      const summary = map.get(key)!;
      summary.bills.push(bill);
      summary.totalCreditBilled += bill.grandTotal;
      summary.billsCount += 1;

      if (bill.isCreditSettled) {
        summary.settledTotal += bill.grandTotal;
      } else {
        summary.unpaidBalance += bill.grandTotal;
        summary.unpaidBillsCount += 1;
      }

      // Update name or address if missing earlier
      if (!summary.phone && bill.customerPhone) summary.phone = bill.customerPhone;
      if (summary.name === 'නමක් නැත (Unnamed)' && bill.customerName) summary.name = bill.customerName;
      if (!summary.address && bill.customerAddress) summary.address = bill.customerAddress;

      // Track latest date
      if (bill.date > summary.lastBillDate || (bill.date === summary.lastBillDate && bill.time > summary.lastBillTime)) {
        summary.lastBillDate = bill.date;
        summary.lastBillTime = bill.time;
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      // Prioritize customers with pending debt, then by largest debt
      if (b.unpaidBalance !== a.unpaidBalance) {
        return b.unpaidBalance - a.unpaidBalance;
      }
      return b.lastBillDate.localeCompare(a.lastBillDate);
    });
  }, [bills]);

  // Filtered customer list
  const filteredCustomers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return customerSummaries.filter((c) => {
      if (filterStatus === 'unpaid' && c.unpaidBalance <= 0) return false;
      if (filterStatus === 'settled' && c.unpaidBalance > 0) return false;

      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [customerSummaries, searchQuery, filterStatus]);

  // Keep selectedCustomer in sync with latest bills
  const currentActiveCustomer = useMemo(() => {
    if (!selectedCustomer) return null;
    return customerSummaries.find((c) => c.key === selectedCustomer.key) || selectedCustomer;
  }, [customerSummaries, selectedCustomer]);

  // Chronological bills for selected customer
  const customerChronologicalBills = useMemo(() => {
    if (!currentActiveCustomer) return [];
    const sorted = [...currentActiveCustomer.bills].sort((a, b) => {
      const dateA = `${a.date} ${a.time}`;
      const dateB = `${b.date} ${b.time}`;
      return sortOrder === 'asc' ? dateA.localeCompare(dateB) : dateB.localeCompare(dateA);
    });
    return sorted;
  }, [currentActiveCustomer, sortOrder]);

  // Toggle credit settlement for a bill
  const handleToggleSettled = (bill: Bill, isSettled: boolean) => {
    const updated = settleBillCredit(bill.id, isSettled);
    if (setBills) {
      setBills(updated);
    }
    const modifiedBill = updated.find((b) => b.id === bill.id);
    if (modifiedBill) {
      pushLocalBillsToServer([modifiedBill]).catch(() => {});
    }
    setActionNotice(
      isSettled
        ? `✓ බිල්පත් අංක ${bill.invoiceNumber} හි ණය (Rs. ${formatLKR(bill.grandTotal)}) පියවූ බව සටහන් කරන ලදී!`
        : `බිල්පත් අංක ${bill.invoiceNumber} නැවත නොගෙවූ ණය ලෙස සටහන් කරන ලදී!`
    );
    setTimeout(() => setActionNotice(null), 3500);
  };

  // Open payment prompt for a specific bill or whole customer
  const handleOpenPaymentPrompt = (
    cust: { name: string; phone?: string; address?: string; unpaidBalance?: number },
    bill?: Bill | null
  ) => {
    setPaymentModalTarget({
      customerName: cust.name,
      customerPhone: cust.phone,
      customerAddress: cust.address,
      bill: bill || null,
      totalDue: bill ? bill.grandTotal : (cust.unpaidBalance || 0),
    });
  };

  // View existing settlement receipt for an already settled bill
  const handleViewBillSettlementReceipt = (bill: Bill) => {
    if (bill.settlementReceiptNumber) {
      const allSettlements = loadCreditSettlements();
      const found = allSettlements.find(
        (s) => s.receiptNumber === bill.settlementReceiptNumber || s.billId === bill.id
      );
      if (found) {
        setActiveSettlementReceipt(found);
        return;
      }
    }
    // Synthesize settlement receipt from bill data if not found in separate list
    const storeSettings = loadStoreSettings();
    const synthSettlement: CreditSettlement = {
      id: 'settle-view-' + bill.id,
      receiptNumber: bill.settlementReceiptNumber || `RCP-${bill.invoiceNumber.replace('INV-', '')}`,
      date: bill.settledAt ? bill.settledAt.split('T')[0] : bill.date,
      time: bill.settledAt ? new Date(bill.settledAt).toTimeString().split(' ')[0] : bill.time,
      customerName: bill.customerName || 'පාරිභෝගිකයා',
      customerPhone: bill.customerPhone,
      customerAddress: bill.customerAddress,
      billId: bill.id,
      invoiceNumber: bill.invoiceNumber,
      previousCreditBalance: bill.previousCreditBalance || bill.grandTotal,
      amountPaid: bill.settledAmount || bill.grandTotal,
      remainingBalance: 0,
      paymentMethod: bill.settlementMethod || 'cash',
      cashierName: bill.cashierName || 'Cashier 01',
      storeSettings: bill.storeSettings || storeSettings,
    };
    setActiveSettlementReceipt(synthSettlement);
  };

  // WhatsApp summary message for the whole customer balance
  const handleWhatsAppFullStatement = (cust: CustomerCreditSummary) => {
    const rawPhone = (cust.phone || '').replace(/\D/g, '');
    const phone = rawPhone.startsWith('0') ? '94' + rawPhone.substring(1) : rawPhone;
    const storeSettings = loadStoreSettings();
    const store = storeSettings?.storeNameSinhala || storeSettings?.storeName || 'OD MART';
    const storePhone = storeSettings?.displayPhone || storeSettings?.phone || '0761402409';

    const text = `හෙලෝ ${cust.name}, ${store} වෙතින්.\nඔබගේ මුළු ණය වාර්තාව:\n• නොගෙවා ඇති මුළු ණය ශේෂය: Rs. ${formatLKR(cust.unpaidBalance)}\n• නොගෙවූ බිල්පත් ගණන: ${cust.unpaidBillsCount}\n• අවසන් බිල්පත් දිනය: ${cust.lastBillDate}\nකරුණාකර හැකි ඉක්මනින් ණය මුදල පියවීමට කටයුතු කරන්න. ස්තූතියි!\n(${store} - ${storePhone})`;

    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Top Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 p-2 bg-slate-900 border border-slate-800 rounded-xl">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="ණයකරුවාගේ නම, දුරකථන අංකය හෝ ලිපිනය සොයන්න..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs pl-9 pr-8 py-2 rounded-lg border border-slate-700 focus:outline-none focus:border-amber-500"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Badges */}
        <div className="flex items-center gap-1.5 text-xs">
          <button
            onClick={() => setFilterStatus('all')}
            className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              filterStatus === 'all'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            සියලු ණයකරුවන් ({customerSummaries.length})
          </button>
          <button
            onClick={() => setFilterStatus('unpaid')}
            className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              filterStatus === 'unpaid'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-slate-800 text-rose-300 hover:text-white'
            }`}
          >
            නොගෙවූ ණය ඇති ({customerSummaries.filter((c) => c.unpaidBalance > 0).length})
          </button>
          <button
            onClick={() => setFilterStatus('settled')}
            className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              filterStatus === 'settled'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-800 text-emerald-300 hover:text-white'
            }`}
          >
            පියවා ඇති ({customerSummaries.filter((c) => c.unpaidBalance === 0).length})
          </button>
        </div>
      </div>

      {/* Action notification toast */}
      {actionNotice && (
        <div className="p-2.5 rounded-lg bg-emerald-950/90 border border-emerald-500/60 text-emerald-300 text-xs font-semibold flex items-center justify-between animate-fadeIn shadow-lg">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400" />
            <span>{actionNotice}</span>
          </div>
          <button onClick={() => setActionNotice(null)} className="text-slate-400 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* CUSTOMER CARDS GRID */}
      {filteredCustomers.length === 0 ? (
        <div className="p-10 text-center bg-slate-900 border border-slate-800 rounded-2xl">
          <Users className="w-10 h-10 text-slate-600 mx-auto mb-2" />
          <h4 className="text-sm font-bold text-slate-300">ණයකරුවන් හමුවූයේ නැත</h4>
          <p className="text-xs text-slate-500 mt-1">
            {searchQuery
              ? 'ඔබ සෙවූ නම හෝ දුරකථන අංකයට ගැලපෙන ණයකරුවෙකු නොමැත.'
              : 'තවමත් ණය බිල්පත් නිකුත් කර නොමැත.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredCustomers.map((cust) => {
            const hasUnpaid = cust.unpaidBalance > 0;
            const initials = cust.name
              .split(' ')
              .map((w) => w[0])
              .filter(Boolean)
              .slice(0, 2)
              .join('')
              .toUpperCase() || 'C';

            return (
              <div
                key={cust.key}
                onClick={() => setSelectedCustomer(cust)}
                className={`relative bg-slate-900 rounded-2xl p-4 border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl cursor-pointer flex flex-col justify-between ${
                  hasUnpaid
                    ? 'border-rose-900/60 hover:border-rose-500/80 bg-gradient-to-br from-slate-900 via-slate-900 to-rose-950/20'
                    : 'border-emerald-900/40 hover:border-emerald-500/70 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/20'
                }`}
              >
                {/* Header: Avatar, Name & Status Badge */}
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 border ${
                          hasUnpaid
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        }`}
                      >
                        {initials}
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-100 text-sm leading-snug line-clamp-1">
                          {cust.name}
                        </h4>
                        {cust.phone ? (
                          <div className="text-[11px] text-amber-400 font-mono flex items-center gap-1 mt-0.5">
                            <Phone className="w-2.5 h-2.5" />
                            <span>{cust.phone}</span>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-500">දුරකථන අංකයක් නැත</span>
                        )}
                      </div>
                    </div>

                    {/* Status Pill */}
                    {hasUnpaid ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-950/90 text-rose-300 border border-rose-600/70 shrink-0">
                        නොගෙවූ ණය
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-600/70 shrink-0">
                        ✓ පියවා ඇත
                      </span>
                    )}
                  </div>

                  {/* Customer Address if available */}
                  {cust.address && (
                    <div className="flex items-center gap-1 text-[11px] text-slate-400 mb-2.5 bg-slate-950/60 px-2 py-1 rounded-md border border-slate-800">
                      <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className="truncate">{cust.address}</span>
                    </div>
                  )}

                  {/* Unpaid Debt Balance Highlighted Box (In Red / Amber) */}
                  <div
                    className={`p-2.5 rounded-xl border mb-3 ${
                      hasUnpaid
                        ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                        : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                    }`}
                  >
                    <div className="flex justify-between items-center text-[10px] font-semibold text-slate-400 mb-0.5">
                      <span>අයවිය යුතු ණය ශේෂය:</span>
                      <span className="text-[10px] font-mono">
                        {cust.unpaidBillsCount} / {cust.billsCount} බිල්පත්
                      </span>
                    </div>
                    <div
                      className={`text-lg font-black font-mono tracking-tight ${
                        hasUnpaid ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      Rs. {formatLKR(cust.unpaidBalance)}
                    </div>
                    {cust.settledTotal > 0 && (
                      <div className="flex justify-between items-center text-[10px] text-slate-400 mt-1 pt-1 border-t border-slate-800">
                        <span>පියවා ඇති මුළු ණය:</span>
                        <span className="font-mono text-emerald-300 font-semibold">
                          Rs. {formatLKR(cust.settledTotal)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Direct Settlement Action on Card if Unpaid */}
                  {hasUnpaid && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenPaymentPrompt(cust, null);
                      }}
                      className="w-full mt-1.5 mb-2 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>ණය පියවීම (Settle Payment)</span>
                    </button>
                  )}
                </div>

                {/* Footer details: Last purchase date & Click hint */}
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
                  <div className="flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-500" />
                    <span>අවසන් ණය: {cust.lastBillDate}</span>
                  </div>
                  <div className="flex items-center gap-0.5 text-amber-400 font-semibold group-hover:translate-x-0.5 transition-transform">
                    <span>දින ඉතිහාසය</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CHRONOLOGICAL CUSTOMER CREDIT LEDGER MODAL */}
      {currentActiveCustomer && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-base shrink-0 border ${
                    currentActiveCustomer.unpaidBalance > 0
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  }`}
                >
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-bold text-white">
                      {currentActiveCustomer.name}
                    </h3>
                    {currentActiveCustomer.unpaidBalance > 0 ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-950/90 text-rose-300 border border-rose-600/70">
                        නොගෙවූ ණය ඇත
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-600/70">
                        ✓ සියල්ල පියවා ඇත
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 mt-1">
                    {currentActiveCustomer.phone && (
                      <a
                        href={`tel:${currentActiveCustomer.phone}`}
                        className="text-amber-400 font-mono font-semibold hover:underline flex items-center gap-1"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{currentActiveCustomer.phone}</span>
                      </a>
                    )}
                    {currentActiveCustomer.address && (
                      <span className="text-slate-400 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-500" />
                        <span>{currentActiveCustomer.address}</span>
                      </span>
                    )}
                    <span className="text-slate-400 flex items-center gap-1">
                      <Receipt className="w-3 h-3 text-slate-500" />
                      <span>මුළු බිල්පත් {currentActiveCustomer.billsCount} ක්</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Settle, WhatsApp & Close buttons */}
              <div className="flex items-center gap-1.5 shrink-0">
                {currentActiveCustomer.unpaidBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => handleOpenPaymentPrompt(currentActiveCustomer, null)}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>ණය පියවීම (Settle)</span>
                  </button>
                )}
                {currentActiveCustomer.phone && (
                  <button
                    type="button"
                    onClick={() => handleWhatsAppFullStatement(currentActiveCustomer)}
                    className="bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
                    title="සම්පූර්ණ ණය වාර්තාව WhatsApp මගින් යවන්න"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">WhatsApp වාර්තාව</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedCustomer(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Sub-header: Financial Summary Stats */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 bg-slate-900/90 border-b border-slate-800 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">අයවිය යුතු ශේෂය</span>
                <span
                  className={`text-base font-black font-mono ${
                    currentActiveCustomer.unpaidBalance > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  Rs. {formatLKR(currentActiveCustomer.unpaidBalance)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">පියවූ මුළු මුදල</span>
                <span className="text-base font-black font-mono text-emerald-400">
                  Rs. {formatLKR(currentActiveCustomer.settledTotal)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">මුළු ණයට ගත් වටිනාකම</span>
                <span className="text-base font-black font-mono text-amber-300">
                  Rs. {formatLKR(currentActiveCustomer.totalCreditBilled)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">නොගෙවූ බිල්පත් ගණන</span>
                <span className="text-base font-black font-mono text-rose-400">
                  {currentActiveCustomer.unpaidBillsCount} / {currentActiveCustomer.billsCount}
                </span>
              </div>
            </div>

            {/* Timeline Controls: Sorting header */}
            <div className="px-4 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-bold text-slate-200">
                  දින පිළිවෙළට ණයට ගැනීම් (Chronological Credit History)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-semibold bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>
                  {sortOrder === 'asc'
                    ? 'පැරණිම සිට අලුත්ම දිනයට (Oldest → Newest)'
                    : 'අලුත්ම සිට පැරණිම දිනයට (Newest → Oldest)'}
                </span>
              </button>
            </div>

            {/* Chronological List of Credit Purchases */}
            <div className="p-4 overflow-y-auto space-y-3 max-h-[60vh]">
              {customerChronologicalBills.map((bill, index) => {
                const isSettled = Boolean(bill.isCreditSettled);
                return (
                  <div
                    key={bill.id}
                    className={`rounded-xl border p-3.5 transition-all shadow-md ${
                      isSettled
                        ? 'bg-slate-950/60 border-slate-800'
                        : 'bg-gradient-to-r from-rose-950/20 via-slate-950 to-slate-950 border-rose-900/60'
                    }`}
                  >
                    {/* Top Row: Date, Invoice # and Status Badge */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-slate-800 text-slate-300 font-mono text-[11px] font-bold flex items-center justify-center">
                          {index + 1}
                        </span>
                        <div className="flex items-center gap-1.5 font-bold text-slate-200">
                          <Calendar className="w-3.5 h-3.5 text-amber-400" />
                          <span>{bill.date}</span>
                          <span className="text-slate-500 font-normal font-mono text-[11px]">
                            ({bill.time})
                          </span>
                        </div>
                        <span className="font-mono text-amber-400/90 font-bold bg-slate-900 px-2 py-0.5 rounded border border-slate-800 text-[11px]">
                          {bill.invoiceNumber}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isSettled ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-600/70">
                            ✓ ණය පියවා ඇත
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-600/70">
                            නොගෙවූ ණය
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle: Items Purchased */}
                    <div className="py-2.5">
                      <div className="text-[11px] font-semibold text-slate-400 mb-1.5 flex items-center gap-1">
                        <ShoppingBag className="w-3 h-3 text-slate-500" />
                        <span>ණයට ගත් භාණ්ඩ ලැයිස්තුව ({bill.items.length}):</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {bill.items.map((ci, itemIdx) => (
                          <div
                            key={itemIdx}
                            className="bg-slate-900 border border-slate-800 px-2 py-1 rounded-md text-[11px] flex items-center gap-1.5 text-slate-200"
                          >
                            <span className="font-medium text-slate-100">
                              {getLocalizedItemName(ci.item, language)}
                            </span>
                            <span className="text-amber-400 font-mono text-[10px]">
                              x{ci.quantity} {ci.item.unit}
                            </span>
                            <span className="text-slate-400 font-mono text-[10px]">
                              (Rs. {formatLKR(ci.total)})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Bottom: Financial Details and Action Buttons */}
                    <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-3">
                        <div>
                          <span className="text-[10px] text-slate-400 block">මෙම බිලේ ණය මුදල:</span>
                          <span className="text-sm font-black font-mono text-amber-300">
                            Rs. {formatLKR(bill.grandTotal)}
                          </span>
                        </div>

                        {/* Previous balance displayed in bold RED as requested */}
                        <div>
                          <span className="text-[10px] text-rose-400 font-bold block">
                            පෙර ණය ශේෂය:
                          </span>
                          <span
                            className="text-xs font-black font-mono px-1.5 py-0.5 rounded border border-red-500/40"
                            style={{ color: '#dc2626', backgroundColor: '#fef2f2' }}
                          >
                            Rs. {formatLKR(bill.previousCreditBalance || 0)}
                          </span>
                        </div>

                        {bill.totalCreditAfterBill !== undefined && (
                          <div>
                            <span className="text-[10px] text-slate-400 block">
                              බිලෙන් පසු මුළු ණය:
                            </span>
                            <span className="text-xs font-bold font-mono text-amber-400">
                              Rs. {formatLKR(bill.totalCreditAfterBill)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Actions: Settle Toggle, View Bill, WhatsApp */}
                      <div className="flex items-center gap-1.5">
                        {/* Settle Action / View Settlement Receipt */}
                        {!isSettled ? (
                          <button
                            type="button"
                            onClick={() => handleOpenPaymentPrompt(currentActiveCustomer, bill)}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 text-white transition-all cursor-pointer shadow-sm"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>ණය පියවීම (Settle)</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleViewBillSettlementReceipt(bill)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 bg-emerald-950/90 hover:bg-emerald-900 text-emerald-300 border border-emerald-600/70 transition-all cursor-pointer shadow-sm"
                              title="ණය පියවීමේ රිසිට්පත මුද්‍රණය කරන්න හෝ බලන්න"
                            >
                              <Printer className="w-3.5 h-3.5 text-emerald-400" />
                              <span>රිසිට්පත</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleSettled(bill, false)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-all cursor-pointer"
                              title="නැවත නොගෙවූ බවට පත් කරන්න"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => onViewBill(bill)}
                          className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1 transition-colors cursor-pointer"
                          title="මුද්‍රිත බිල්පත බලන්න"
                        >
                          <Receipt className="w-3.5 h-3.5 text-cyan-400" />
                          <span>බිල</span>
                        </button>

                        {bill.customerPhone && (
                          <button
                            type="button"
                            onClick={() => onWhatsAppReminder(bill)}
                            className="bg-emerald-950/80 hover:bg-emerald-900/90 text-emerald-300 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-emerald-700/60 flex items-center gap-1 transition-colors cursor-pointer"
                            title="WhatsApp පණිවිඩයක් යවන්න"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                {currentActiveCustomer.name} ගේ මුළු ණය බිල්පත් {customerChronologicalBills.length} ක්
              </span>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold px-4 py-2 rounded-xl transition-colors cursor-pointer"
              >
                වසන්න (Close)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT PROMPT MODAL (ගෙවන ප්‍රමාණය සටහන් කිරීම) */}
      {paymentModalTarget && (
        <CreditPaymentModal
          isOpen={Boolean(paymentModalTarget)}
          onClose={() => setPaymentModalTarget(null)}
          customerName={paymentModalTarget.customerName}
          customerPhone={paymentModalTarget.customerPhone}
          customerAddress={paymentModalTarget.customerAddress}
          bill={paymentModalTarget.bill}
          totalDue={paymentModalTarget.totalDue}
          billsList={bills}
          setBills={setBills}
          onPaymentSuccess={(settlement) => {
            setActiveSettlementReceipt(settlement);
            setActionNotice(
              `✓ රිසිට්පත් අංක ${settlement.receiptNumber} මඟින් ණය පියවීම (Rs. ${formatLKR(settlement.amountPaid)}) සාර්ථකව සටහන් විය!`
            );
            setTimeout(() => setActionNotice(null), 4000);
          }}
        />
      )}

      {/* CREDIT SETTLEMENT THERMAL RECEIPT (ණය පියවීමේ බිල්පත / රිසිට්පත) */}
      {activeSettlementReceipt && (
        <CreditSettlementReceipt
          settlement={activeSettlementReceipt}
          onClose={() => setActiveSettlementReceipt(null)}
        />
      )}
    </div>
  );
};
