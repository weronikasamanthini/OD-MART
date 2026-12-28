import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Bill,
  ExpenseRecord,
  PayrollPaymentRecord,
  CreditSettlement,
  SupplierPaymentRecord,
  StoreSettings,
  PaymentMethod,
  CustomBankRecord,
} from '../types';
import {
  loadBills,
  loadExpenses,
  loadPayrolls,
  loadCreditSettlements,
  loadSupplierPayments,
  loadCustomBanks,
  loadStoreSettings,
  DEFAULT_SRI_LANKAN_BANKS,
  saveOrUpdateExpense,
  saveOrUpdateBankTransaction,
  getActiveStorePhone,
  getSriLankaDateTime,
  normalizeDateOnly,
  cleanPhoneDigits,
  isMasterStore,
} from '../utils/storage';
import { getBillCost } from '../utils/profitCalculator';
import { formatLKR } from '../utils/barcodeDecoder';
import { syncWithServer } from '../utils/syncService';
import { StoreBrandLogo } from './StoreBrandLogo';
import { useLanguage } from '../context/LanguageContext';
import {
  FileSpreadsheet,
  Printer,
  Download,
  X,
  ArrowLeft,
  Search,
  Plus,
  CheckCircle2,
  Receipt,
  Eye,
  ListOrdered,
  Building2,
} from 'lucide-react';

interface IncomeTaxReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBackToPos?: () => void;
  activeStorePhone?: string;
  bills?: Bill[];
  storeSettings?: StoreSettings;
}

type DatePreset = 'month' | 'tax_year' | 'year' | 'today' | 'all' | 'custom';
type EntryFilter = 'all' | 'income' | 'expense';

interface IncomeExpenseEntry {
  id: string;
  date: string;
  time: string;
  kind: 'income' | 'expense';
  category: string;
  reference: string;
  description: string;
  party: string;
  paymentMethodLabel: string;
  incomeAmount: number;
  expenseAmount: number;
  cogsAmount: number;
  notes?: string;
}

export const IncomeTaxReportModal: React.FC<IncomeTaxReportModalProps> = ({
  isOpen,
  onClose,
  onBackToPos,
  activeStorePhone,
  bills: propBills,
  storeSettings: propSettings,
}) => {
  const { language } = useLanguage();
  const effectivePhone = cleanPhoneDigits(activeStorePhone || getActiveStorePhone());
  const slNow = getSriLankaDateTime();
  const todayStr = slNow.dateStr;
  const currentYearNum = Number(todayStr.slice(0, 4)) || new Date().getFullYear();
  const currentMonthNum = Number(todayStr.slice(5, 7)) || new Date().getMonth() + 1;

  const [bills, setBills] = useState<Bill[]>(() => propBills || loadBills(effectivePhone));
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => loadExpenses(effectivePhone));
  const [payrolls, setPayrolls] = useState<PayrollPaymentRecord[]>(() => loadPayrolls(effectivePhone));
  const [settlements, setSettlements] = useState<CreditSettlement[]>(() =>
    loadCreditSettlements(effectivePhone)
  );
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentRecord[]>(() =>
    loadSupplierPayments(effectivePhone)
  );
  const [customBanks, setCustomBanks] = useState<CustomBankRecord[]>(() =>
    loadCustomBanks(effectivePhone)
  );
  const [settings, setSettings] = useState<StoreSettings>(
    () => propSettings || loadStoreSettings(effectivePhone)
  );

  // Filters & view state
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [customFrom, setCustomFrom] = useState<string>(`${todayStr.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState<string>(todayStr);
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [includeSupplierPayments, setIncludeSupplierPayments] = useState<boolean>(false);
  const [taxRateInput, setTaxRateInput] = useState<string>('0');
  const [viewMode, setViewMode] = useState<'ledger' | 'preview'>('ledger');
  const [printPaperMode, setPrintPaperMode] = useState<'a4' | '80mm'>('a4');
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Tax payment quick-record modal
  const [isTaxPayModalOpen, setIsTaxPayModalOpen] = useState<boolean>(false);
  const [taxPayDate, setTaxPayDate] = useState<string>(todayStr);
  const [taxPayAmount, setTaxPayAmount] = useState<string>('');
  const [taxPayPeriodNote, setTaxPayPeriodNote] = useState<string>(
    currentMonthNum >= 4
      ? `${currentYearNum}/${currentYearNum + 1} ආදායම් බදු`
      : `${currentYearNum - 1}/${currentYearNum} ආදායම් බදු`
  );
  const [taxPayRef, setTaxPayRef] = useState<string>('');
  const [taxPayMethod, setTaxPayMethod] = useState<PaymentMethod>('cash');
  const [taxPayBank, setTaxPayBank] = useState<string>(DEFAULT_SRI_LANKAN_BANKS[0].short);
  const [taxPayChequeNo, setTaxPayChequeNo] = useState<string>('');
  const [taxPayError, setTaxPayError] = useState<string | null>(null);

  const refreshAllLocal = () => {
    setBills(propBills || loadBills(effectivePhone));
    setExpenses(loadExpenses(effectivePhone));
    setPayrolls(loadPayrolls(effectivePhone));
    setSettlements(loadCreditSettlements(effectivePhone));
    setSupplierPayments(loadSupplierPayments(effectivePhone));
    setCustomBanks(loadCustomBanks(effectivePhone));
    setSettings(propSettings || loadStoreSettings(effectivePhone));
  };

  useEffect(() => {
    if (!isOpen) return;
    refreshAllLocal();

    const onUpdate = () => refreshAllLocal();
    window.addEventListener('sahanya_expenses_updated', onUpdate);
    window.addEventListener('sahanya_payrolls_updated', onUpdate);
    window.addEventListener('sahanya_custom_banks_updated', onUpdate);
    window.addEventListener('sahanya_data_synced', onUpdate);
    window.addEventListener('storage', onUpdate);
    return () => {
      window.removeEventListener('sahanya_expenses_updated', onUpdate);
      window.removeEventListener('sahanya_payrolls_updated', onUpdate);
      window.removeEventListener('sahanya_custom_banks_updated', onUpdate);
      window.removeEventListener('sahanya_data_synced', onUpdate);
      window.removeEventListener('storage', onUpdate);
    };
  }, [isOpen, effectivePhone, propBills, propSettings]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        if (isTaxPayModalOpen) {
          setIsTaxPayModalOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isTaxPayModalOpen, onClose]);

  const allBanks = useMemo(() => {
    const customEntries = customBanks.map((b) => ({
      id: b.id,
      name: b.accountNumber ? `${b.name} (${b.accountNumber})` : b.name,
      short: b.short,
    }));
    const defaultEntries = DEFAULT_SRI_LANKAN_BANKS.filter(
      (sb) => !customBanks.some((cb) => cb.short.toLowerCase() === sb.short.toLowerCase())
    ).map((sb) => ({
      id: sb.short,
      name: sb.name,
      short: sb.short,
    }));
    return [...customEntries, ...defaultEntries];
  }, [customBanks]);

  // Active Date Range Bounds
  const { rangeFrom, rangeTo, periodLabel } = useMemo(() => {
    if (datePreset === 'today') {
      return { rangeFrom: todayStr, rangeTo: todayStr, periodLabel: `අද (${todayStr})` };
    }
    if (datePreset === 'month') {
      const mStart = `${todayStr.slice(0, 7)}-01`;
      return {
        rangeFrom: mStart,
        rangeTo: todayStr,
        periodLabel: `මෙම මාසය (${mStart} සිට ${todayStr})`,
      };
    }
    if (datePreset === 'year') {
      const yStart = `${currentYearNum}-01-01`;
      const yEnd = `${currentYearNum}-12-31`;
      return {
        rangeFrom: yStart,
        rangeTo: yEnd,
        periodLabel: `${currentYearNum} වර්ෂය (${yStart} – ${yEnd})`,
      };
    }
    if (datePreset === 'tax_year') {
      const startYr = currentMonthNum >= 4 ? currentYearNum : currentYearNum - 1;
      const tStart = `${startYr}-04-01`;
      const tEnd = `${startYr + 1}-03-31`;
      return {
        rangeFrom: tStart,
        rangeTo: tEnd,
        periodLabel: `තක්සේරු වර්ෂය ${startYr}/${startYr + 1} (${tStart} – ${tEnd})`,
      };
    }
    if (datePreset === 'custom') {
      return {
        rangeFrom: customFrom || '',
        rangeTo: customTo || '',
        periodLabel: `${customFrom || 'ආරම්භය'} සිට ${customTo || 'අද දක්වා'}`,
      };
    }
    return { rangeFrom: '', rangeTo: '', periodLabel: 'සියලු කාලසීමාව (All Time)' };
  }, [datePreset, todayStr, currentYearNum, currentMonthNum, customFrom, customTo]);

  const isDateInRange = (rawDate?: string | null): boolean => {
    const d = normalizeDateOnly(rawDate);
    if (!d) return false;
    if (rangeFrom && d < rangeFrom) return false;
    if (rangeTo && d > rangeTo) return false;
    return true;
  };

  // Build Complete Income & Expense Ledger for Period
  const {
    allEntries,
    totalIncome,
    totalCOGS,
    grossProfit,
    totalExpenses,
    taxPaidTotal,
    operatingExpensesExclTax,
    netTaxableProfit,
    netProfitAfterTax,
    unsettledCreditTotal,
    incomeByCategory,
    expenseByCategory,
  } = useMemo(() => {
    const entries: IncomeExpenseEntry[] = [];
    let sumIncome = 0;
    let sumCOGS = 0;
    let sumUnsettledCredit = 0;

    // 1. Direct Non-Credit Sales Bills (realized income on bill date)
    for (const b of bills) {
      if (!b) continue;
      if (b.paymentMethod === 'credit') {
        if (!b.isCreditSettled && isDateInRange(b.date)) {
          sumUnsettledCredit += Math.max(0, Number(b.grandTotal) || 0);
        }
        continue;
      }
      if (!isDateInRange(b.date)) continue;
      const amt = Math.max(0, Number(b.grandTotal) || 0);
      const cost = getBillCost(b);
      sumIncome += amt;
      sumCOGS += cost;

      const methodCat =
        b.paymentMethod === 'card'
          ? 'කාඩ්පත් අලෙවි ආදායම'
          : b.paymentMethod === 'online'
          ? 'Online අලෙවි ආදායම'
          : 'මුදල් අලෙවි ආදායම';
      const methodBadge =
        b.paymentMethod === 'card' ? 'කාඩ්පත්' : b.paymentMethod === 'online' ? 'Online' : 'මුදල්';

      entries.push({
        id: `bill-${b.id}`,
        date: normalizeDateOnly(b.date),
        time: b.time || '',
        kind: 'income',
        category: methodCat,
        reference: b.invoiceNumber || b.id,
        description: `විකුණුම් බිල්පත (${(b.items || []).length} භාණ්ඩ)`,
        party: b.customerName || 'සාමාන්‍ය පාරිභෝගිකයා',
        paymentMethodLabel: methodBadge,
        incomeAmount: amt,
        expenseAmount: 0,
        cogsAmount: cost,
      });
    }

    // 2. Settled Credit Collections (Settlement records + any settled credit bills without explicit settlement record)
    const settledBillIdsCovered = new Set<string>();
    for (const s of settlements) {
      if (!s) continue;
      if (s.billId) settledBillIdsCovered.add(s.billId);
      if (Array.isArray(s.settledBillIds)) {
        s.settledBillIds.forEach((id) => {
          if (id) settledBillIdsCovered.add(id);
        });
      }
      if (!isDateInRange(s.date)) continue;
      const amt = Math.max(0, Number(s.amountPaid) || 0);
      if (amt <= 0) continue;
      sumIncome += amt;

      const sMethod =
        s.paymentMethod === 'card'
          ? 'කාඩ්පත්'
          : s.paymentMethod === 'cheque'
          ? 'චෙක්පත්'
          : s.paymentMethod === 'online'
          ? 'Online'
          : 'මුදල්';

      entries.push({
        id: `settle-${s.id}`,
        date: normalizeDateOnly(s.date),
        time: s.time || '',
        kind: 'income',
        category: 'ණය පියවීම් ආදායම',
        reference: s.settlementNumber || s.billInvoiceNumber || 'SET',
        description: `ණය බිල්පත් පියවීම${s.billInvoiceNumber ? ` (${s.billInvoiceNumber})` : ''}`,
        party: s.customerName || 'ණය ගැනුම්කරු',
        paymentMethodLabel: sMethod,
        incomeAmount: amt,
        expenseAmount: 0,
        cogsAmount: 0,
      });
    }

    for (const b of bills) {
      if (!b || b.paymentMethod !== 'credit' || !b.isCreditSettled) continue;
      const settleDate = b.settledAt ? normalizeDateOnly(b.settledAt) : normalizeDateOnly(b.date);
      if (!isDateInRange(settleDate)) continue;
      sumCOGS += getBillCost(b);

      if (!settledBillIdsCovered.has(b.id)) {
        const amt = Math.max(0, Number(b.settledAmount || b.grandTotal) || 0);
        sumIncome += amt;
        entries.push({
          id: `credit-settled-${b.id}`,
          date: settleDate,
          time: b.time || '',
          kind: 'income',
          category: 'ණය පියවීම් ආදායම',
          reference: b.invoiceNumber || b.id,
          description: 'ණය බිල්පත පියවීම',
          party: b.customerName || 'ණය ගැනුම්කරු',
          paymentMethodLabel: b.settlementMethod === 'card' ? 'කාඩ්පත්' : 'මුදල්',
          incomeAmount: amt,
          expenseAmount: 0,
          cogsAmount: getBillCost(b),
        });
      }
    }

    // 3. Store Operating Expenses (including Income Tax payments & linked payrolls)
    const expenseIds = new Set<string>();
    let sumExpenses = 0;
    let sumTaxPaid = 0;

    for (const exp of expenses) {
      if (!exp) continue;
      expenseIds.add(exp.id);
      if (!isDateInRange(exp.date)) continue;
      const amt = Math.max(0, Number(exp.amount) || 0);
      sumExpenses += amt;
      if (exp.category === 'ආදායම් බදු ගෙවීම') {
        sumTaxPaid += amt;
      }

      const methodLbl =
        exp.paymentMethod === 'card'
          ? `කාඩ්${exp.bankName ? ` (${exp.bankName})` : ''}`
          : exp.paymentMethod === 'cheque' || exp.paymentMethod === 'credit'
          ? `චෙක්${exp.chequeNumber ? ` #${exp.chequeNumber}` : ''}`
          : exp.cashSource === 'bank'
          ? `බැංකු${exp.bankName ? ` (${exp.bankName})` : ''}`
          : 'මුදල්';

      entries.push({
        id: `exp-${exp.id}`,
        date: normalizeDateOnly(exp.date),
        time: exp.time || '',
        kind: 'expense',
        category: exp.category || 'වෙනත් වියදම්',
        reference: exp.chequeNumber ? `CHQ-${exp.chequeNumber}` : exp.bankName || 'වියදම්',
        description: exp.notes || exp.category,
        party: exp.recipient || '',
        paymentMethodLabel: methodLbl,
        incomeAmount: 0,
        expenseAmount: amt,
        cogsAmount: 0,
        notes: exp.notes,
      });
    }

    // 4. Any Payroll Records not already linked to an Expense entry
    for (const p of payrolls) {
      if (!p || !isDateInRange(p.date)) continue;
      if (p.linkedExpenseId && expenseIds.has(p.linkedExpenseId)) continue;
      const amt = Math.max(0, Number(p.netPay) || 0);
      if (amt <= 0) continue;
      sumExpenses += amt;

      entries.push({
        id: `pay-${p.id}`,
        date: normalizeDateOnly(p.date),
        time: p.time || '',
        kind: 'expense',
        category: 'සේවක වැටුප් හා දීමනා',
        reference: p.slipNumber || 'PAY',
        description: `${p.employeeName} — ${p.paymentType === 'advance' ? 'අත්තිකාරම්' : 'මාසික වැටුප'}`,
        party: p.employeeName,
        paymentMethodLabel: p.paymentMethod === 'cheque' ? `චෙක් (${p.chequeNumber || ''})` : 'මුදල්',
        incomeAmount: 0,
        expenseAmount: amt,
        cogsAmount: 0,
      });
    }

    // 5. Optional Supplier Stock Payments (when toggled on for cash-basis overview)
    if (includeSupplierPayments) {
      for (const sp of supplierPayments) {
        if (!sp || !isDateInRange(sp.date)) continue;
        const amt = Math.max(0, Number(sp.amountPaid) || 0);
        if (amt <= 0) continue;
        sumExpenses += amt;

        entries.push({
          id: `sup-${sp.id}`,
          date: normalizeDateOnly(sp.date),
          time: sp.time || '',
          kind: 'expense',
          category: 'තොග සැපයුම් ගෙවීම්',
          reference: sp.voucherNumber || sp.billNumber || 'SUP',
          description: `සැපයුම්කරු ගෙවීම${sp.billNumber ? ` (බිල: ${sp.billNumber})` : ''}`,
          party: sp.supplierName,
          paymentMethodLabel:
            sp.paymentMethod === 'cheque'
              ? 'චෙක්'
              : sp.paymentMethod === 'card'
              ? 'කාඩ්'
              : sp.paymentMethod === 'online'
              ? 'බැංකු / Online'
              : 'මුදල්',
          incomeAmount: 0,
          expenseAmount: amt,
          cogsAmount: 0,
        });
      }
    }

    // Sort newest first
    entries.sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.time.localeCompare(a.time);
    });

    // Category Summaries
    const incCatMap = new Map<string, { category: string; count: number; total: number }>();
    const expCatMap = new Map<string, { category: string; count: number; total: number }>();

    for (const row of entries) {
      if (row.kind === 'income') {
        const cur = incCatMap.get(row.category) || { category: row.category, count: 0, total: 0 };
        cur.count += 1;
        cur.total += row.incomeAmount;
        incCatMap.set(row.category, cur);
      } else {
        const cur = expCatMap.get(row.category) || { category: row.category, count: 0, total: 0 };
        cur.count += 1;
        cur.total += row.expenseAmount;
        expCatMap.set(row.category, cur);
      }
    }

    const gProfit = sumIncome - sumCOGS;
    const opExclTax = Math.max(0, sumExpenses - sumTaxPaid);
    const netTaxable = gProfit - opExclTax;
    const netAfterTax = netTaxable - sumTaxPaid;

    return {
      allEntries: entries,
      totalIncome: sumIncome,
      totalCOGS: sumCOGS,
      grossProfit: gProfit,
      totalExpenses: sumExpenses,
      taxPaidTotal: sumTaxPaid,
      operatingExpensesExclTax: opExclTax,
      netTaxableProfit: netTaxable,
      netProfitAfterTax: netAfterTax,
      unsettledCreditTotal: sumUnsettledCredit,
      incomeByCategory: Array.from(incCatMap.values()).sort((a, b) => b.total - a.total),
      expenseByCategory: Array.from(expCatMap.values()).sort((a, b) => b.total - a.total),
    };
  }, [bills, expenses, payrolls, settlements, supplierPayments, rangeFrom, rangeTo, includeSupplierPayments]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEntries.filter((row) => {
      if (entryFilter !== 'all' && row.kind !== entryFilter) return false;
      if (!q) return true;
      return (
        row.category.toLowerCase().includes(q) ||
        row.reference.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.party.toLowerCase().includes(q) ||
        row.date.includes(q)
      );
    });
  }, [allEntries, entryFilter, searchQuery]);

  const filteredIncomeTotal = useMemo(
    () => filteredEntries.reduce((s, r) => s + r.incomeAmount, 0),
    [filteredEntries]
  );
  const filteredExpenseTotal = useMemo(
    () => filteredEntries.reduce((s, r) => s + r.expenseAmount, 0),
    [filteredEntries]
  );

  const parsedTaxRate = Math.max(0, Math.min(100, parseFloat(taxRateInput) || 0));
  const estimatedTaxPayable =
    netTaxableProfit > 0 && parsedTaxRate > 0 ? (netTaxableProfit * parsedTaxRate) / 100 : 0;

  // Print Handler (Formal A4 OR 80mm Thermal via @media print portal)
  const triggerTaxReportPrint = (mode: 'a4' | '80mm') => {
    if (isPrinting) return;
    setPrintPaperMode(mode);
    setIsPrinting(true);

    document.body.classList.remove(
      'paper-58mm',
      'paper-80mm',
      'paper-auto',
      'paper-a4',
      'printing-payslip',
      'payslip-80mm',
      'payslip-a4',
      'printing-tax-report',
      'tax-report-a4',
      'tax-report-80mm'
    );
    document.body.classList.add('printing-tax-report', mode === '80mm' ? 'tax-report-80mm' : 'tax-report-a4');

    let styleEl = document.getElementById('pos-thermal-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'pos-thermal-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.innerHTML =
      mode === '80mm'
        ? `@page { size: 80mm auto; margin: 0mm !important; }`
        : `@page { size: A4 portrait; margin: 10mm !important; }`;

    const cleanup = () => {
      setIsPrinting(false);
      document.body.classList.remove('printing-tax-report', 'tax-report-a4', 'tax-report-80mm');
      if (styleEl) {
        styleEl.innerHTML = `@page { size: 80mm auto; margin: 0mm !important; }`;
      }
    };

    const handleAfterPrint = () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      cleanup();
    };
    window.addEventListener('afterprint', handleAfterPrint, { once: true });

    setTimeout(() => {
      try {
        window.print();
      } catch (err) {
        console.error('Tax report print error:', err);
      } finally {
        setTimeout(cleanup, 1500);
      }
    }, 150);
  };

  // CSV Export for Accountants / IRD
  const handleExportCSV = () => {
    const headers = [
      'දිනය (Date)',
      'වර්ගය (Type)',
      'ප්‍රවර්ගය (Category)',
      'අංකය (Reference)',
      'විස්තරය (Description)',
      'පාර්ශවය (Party)',
      'ක්‍රමය (Payment Method)',
      'ආදායම Rs.',
      'වියදම Rs.',
    ];
    const rows = filteredEntries.map((r) => [
      `"${r.date}"`,
      `"${r.kind === 'income' ? 'ආදායම' : 'වියදම'}"`,
      `"${r.category.replace(/"/g, '""')}"`,
      `"${r.reference.replace(/"/g, '""')}"`,
      `"${r.description.replace(/"/g, '""')}"`,
      `"${r.party.replace(/"/g, '""')}"`,
      `"${r.paymentMethodLabel.replace(/"/g, '""')}"`,
      r.incomeAmount.toFixed(2),
      r.expenseAmount.toFixed(2),
    ]);
    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `income_expense_tax_${effectivePhone || 'store'}_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Record Actual Income Tax Payment
  const handleRecordTaxPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setTaxPayError(null);
    const amt = parseFloat(taxPayAmount);
    if (!amt || amt <= 0) {
      setTaxPayError('කරුණාකර වලංගු බදු මුදලක් ඇතුළත් කරන්න.');
      return;
    }
    if ((taxPayMethod === 'card' || taxPayMethod === 'cheque') && !taxPayBank) {
      setTaxPayError('කරුණාකර අදාළ බැංකුව තෝරන්න.');
      return;
    }
    if (taxPayMethod === 'cheque' && !taxPayChequeNo.trim()) {
      setTaxPayError('කරුණාකර චෙක් අංකය ඇතුළත් කරන්න.');
      return;
    }

    const expenseId = `exp-tax-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const payDate = taxPayDate || todayStr;
    let linkedBankTxId = '';

    const noteCombined = [
      taxPayPeriodNote.trim(),
      taxPayRef.trim() ? `රිසිට්/DIN: ${taxPayRef.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    if (taxPayMethod === 'card' || taxPayMethod === 'cheque') {
      const bankTx = saveOrUpdateBankTransaction(
        {
          date: payDate,
          bankName: taxPayBank,
          type: taxPayMethod === 'cheque' ? 'cheque' : 'withdrawal',
          chequeAction: taxPayMethod === 'cheque' ? 'issue' : undefined,
          paymentSource: taxPayMethod === 'cheque' ? 'cheque' : 'card',
          linkedExpenseId: expenseId,
          amount: amt,
          reference: taxPayChequeNo.trim() || taxPayRef.trim() || '',
          notes: `ආදායම් බදු ගෙවීම — ${noteCombined}`,
        },
        effectivePhone
      );
      linkedBankTxId = bankTx.id;
    }

    saveOrUpdateExpense(
      {
        id: expenseId,
        date: payDate,
        category: 'ආදායම් බදු ගෙවීම',
        amount: amt,
        paymentMethod: taxPayMethod,
        cashSource: taxPayMethod === 'cash' ? 'cashier' : undefined,
        bankName: taxPayMethod === 'card' || taxPayMethod === 'cheque' ? taxPayBank : '',
        chequeNumber: taxPayMethod === 'cheque' ? taxPayChequeNo.trim() : '',
        linkedBankTxId,
        recipient: 'දේශීය ආදායම් දෙපාර්තමේන්තුව (IRD)',
        notes: noteCombined || 'ආයතනයේ ආදායම් බදු ගෙවීම',
      },
      effectivePhone
    );

    syncWithServer(effectivePhone).catch(() => {});
    refreshAllLocal();
    setIsTaxPayModalOpen(false);
    setTaxPayAmount('');
    setTaxPayRef('');
    setTaxPayChequeNo('');
    setStatusNotice(`✓ රු. ${formatLKR(amt)} ක ආදායම් බදු ගෙවීම සාර්ථකව සටහන් කරන ලදී!`);
    setTimeout(() => setStatusNotice(null), 4000);
  };

  if (!isOpen) return null;

  const storeTitle = isMasterStore(effectivePhone)
    ? 'OD MART'
    : settings.storeNameSinhala || settings.storeName || `වෙළඳසැල (${effectivePhone})`;
  const storePhoneDisplay = settings.displayPhone || effectivePhone;

  // Reusable Printable Document Content (rendered in Preview Tab AND Portal for window.print)
  const renderPrintableDocument = (mode: 'a4' | '80mm') => {
    const isThermal = mode === '80mm';
    return (
      <div
        className={`bg-white text-black ${
          isThermal
            ? 'w-[72mm] mx-auto p-2 text-[10.5px] leading-snug'
            : 'w-full max-w-[192mm] mx-auto p-5 text-[11.5px] leading-normal border border-slate-300'
        }`}
      >
        {/* Organization Header */}
        <div className="text-center border-b-2 border-black pb-2.5 mb-3">
          {!isThermal && settings.logoUrl && (
            <img
              src={settings.logoUrl}
              alt={storeTitle}
              referrerPolicy="no-referrer"
              className="w-11 h-11 object-contain mx-auto mb-1"
            />
          )}
          <div className={`font-black tracking-tight ${isThermal ? 'text-sm' : 'text-lg'}`}>
            {storeTitle}
          </div>
          {settings.address && <div className="text-[10.5px] text-slate-700">{settings.address}</div>}
          <div className="text-[10.5px] font-mono tabular-nums">දුරකථන: {storePhoneDisplay}</div>
          <div className={`font-bold mt-1.5 uppercase ${isThermal ? 'text-xs' : 'text-sm'}`}>
            ආදායම් බදු ගෙවීම සඳහා ආදායම් හා වියදම් වාර්තාව
          </div>
          <div className="text-[10.5px] mt-0.5">
            කාලසීමාව: <strong>{periodLabel}</strong> · මුද්‍රිත දිනය: {todayStr}
          </div>
        </div>

        {/* Section 1: Tax Profit & Loss Summary */}
        <div className="mb-3 border border-slate-400 rounded-sm overflow-hidden">
          <div className="bg-slate-100 px-2.5 py-1.5 font-bold border-b border-slate-400 text-[11px]">
            1. ආදායම්, පිරිවැය හා බදු අයකළ හැකි ශුද්ධ ලාභ සාරාංශය
          </div>
          <table className="w-full text-left border-collapse">
            <tbody className="divide-y divide-slate-300 text-[11px]">
              <tr>
                <td className="py-1 px-2.5">මුළු විකුණුම් හා අයකළ ආදායම (Total Income)</td>
                <td className="py-1 px-2.5 text-right font-mono tabular-nums font-bold">
                  Rs. {formatLKR(totalIncome)}
                </td>
              </tr>
              <tr>
                <td className="py-1 px-2.5">විකුණුම් භාණ්ඩ පිරිවැය (Cost of Goods Sold)</td>
                <td className="py-1 px-2.5 text-right font-mono tabular-nums">
                  - Rs. {formatLKR(totalCOGS)}
                </td>
              </tr>
              <tr className="bg-slate-50 font-bold">
                <td className="py-1 px-2.5">දළ ලාභය (Gross Profit)</td>
                <td className="py-1 px-2.5 text-right font-mono tabular-nums">
                  Rs. {formatLKR(grossProfit)}
                </td>
              </tr>
              <tr>
                <td className="py-1 px-2.5">මෙහෙයුම් වියදම් (Operating Expenses)</td>
                <td className="py-1 px-2.5 text-right font-mono tabular-nums">
                  - Rs. {formatLKR(operatingExpensesExclTax)}
                </td>
              </tr>
              <tr className="bg-slate-100 font-extrabold border-t border-black">
                <td className="py-1.5 px-2.5">බදු අයකළ හැකි ශුද්ධ ලාභය (Taxable Net Profit)</td>
                <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                  Rs. {formatLKR(netTaxableProfit)}
                </td>
              </tr>
              {taxPaidTotal > 0 && (
                <tr>
                  <td className="py-1 px-2.5">මෙම කාලසීමාව තුළ ගෙවූ ආදායම් බදු (Tax Paid)</td>
                  <td className="py-1 px-2.5 text-right font-mono tabular-nums font-bold">
                    Rs. {formatLKR(taxPaidTotal)}
                  </td>
                </tr>
              )}
              {parsedTaxRate > 0 && (
                <tr>
                  <td className="py-1 px-2.5">ඇස්තමේන්තුගත බදු මුදල ({parsedTaxRate}%)</td>
                  <td className="py-1 px-2.5 text-right font-mono tabular-nums font-bold">
                    Rs. {formatLKR(estimatedTaxPayable)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Section 2: Income & Expense Categories Summary */}
        <div className={`grid gap-3 mb-3 ${isThermal ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <div className="border border-slate-400 rounded-sm overflow-hidden">
            <div className="bg-slate-100 px-2 py-1 font-bold border-b border-slate-400 text-[10.5px]">
              ආදායම් මූලාශ්‍ර අනුව
            </div>
            <table className="w-full text-[10.5px] border-collapse">
              <tbody className="divide-y divide-slate-200">
                {incomeByCategory.length === 0 ? (
                  <tr>
                    <td className="py-1.5 px-2 text-slate-600">ආදායම් සටහන් නැත</td>
                  </tr>
                ) : (
                  incomeByCategory.map((c) => (
                    <tr key={c.category}>
                      <td className="py-1 px-2">
                        {c.category} ({c.count})
                      </td>
                      <td className="py-1 px-2 text-right font-mono tabular-nums font-semibold">
                        Rs. {formatLKR(c.total)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="border border-slate-400 rounded-sm overflow-hidden">
            <div className="bg-slate-100 px-2 py-1 font-bold border-b border-slate-400 text-[10.5px]">
              වියදම් වර්ග අනුව
            </div>
            <table className="w-full text-[10.5px] border-collapse">
              <tbody className="divide-y divide-slate-200">
                {expenseByCategory.length === 0 ? (
                  <tr>
                    <td className="py-1.5 px-2 text-slate-600">වියදම් සටහන් නැත</td>
                  </tr>
                ) : (
                  expenseByCategory.map((c) => (
                    <tr key={c.category}>
                      <td className="py-1 px-2">
                        {c.category} ({c.count})
                      </td>
                      <td className="py-1 px-2 text-right font-mono tabular-nums font-semibold">
                        Rs. {formatLKR(c.total)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Detailed Income & Expense List */}
        <div className="border border-slate-400 rounded-sm overflow-hidden mb-4">
          <div className="bg-slate-100 px-2.5 py-1.5 font-bold border-b border-slate-400 text-[11px] flex items-center justify-between">
            <span>2. සම්පූර්ණ ආදායම් හා වියදම් ලැයිස්තුව ({filteredEntries.length})</span>
          </div>

          {isThermal ? (
            <div className="divide-y divide-slate-300 px-1.5">
              {filteredEntries.length === 0 ? (
                <div className="py-2 text-center text-[10px]">සටහන් නොමැත</div>
              ) : (
                filteredEntries.map((row) => (
                  <div key={row.id} className="py-1 text-[10px]">
                    <div className="flex justify-between font-bold">
                      <span>
                        {row.date} · {row.kind === 'income' ? 'ආදායම' : 'වියදම'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {row.kind === 'income'
                          ? `+Rs. ${formatLKR(row.incomeAmount)}`
                          : `-Rs. ${formatLKR(row.expenseAmount)}`}
                      </span>
                    </div>
                    <div className="truncate text-slate-700">
                      {row.category} {row.party ? `· ${row.party}` : ''}
                    </div>
                  </div>
                ))
              )}
              <div className="py-1.5 border-t border-black font-bold text-[10.5px] space-y-0.5">
                <div className="flex justify-between">
                  <span>මුළු ආදායම:</span>
                  <span className="font-mono tabular-nums">Rs. {formatLKR(filteredIncomeTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>මුළු වියදම:</span>
                  <span className="font-mono tabular-nums">Rs. {formatLKR(filteredExpenseTotal)}</span>
                </div>
              </div>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[10.5px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-400 font-bold">
                  <th className="py-1.5 px-2">දිනය</th>
                  <th className="py-1.5 px-2">ප්‍රවර්ගය / අංකය</th>
                  <th className="py-1.5 px-2">විස්තරය / පාර්ශවය</th>
                  <th className="py-1.5 px-2">ක්‍රමය</th>
                  <th className="py-1.5 px-2 text-right">ආදායම (Rs.)</th>
                  <th className="py-1.5 px-2 text-right">වියදම (Rs.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-slate-600">
                      තෝරාගත් කාලසීමාව තුළ ආදායම් හෝ වියදම් සටහන් නොමැත.
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((row) => (
                    <tr key={row.id}>
                      <td className="py-1 px-2 font-mono tabular-nums whitespace-nowrap">{row.date}</td>
                      <td className="py-1 px-2">
                        <div className="font-semibold">{row.category}</div>
                        <div className="text-[9.5px] font-mono text-slate-600">{row.reference}</div>
                      </td>
                      <td className="py-1 px-2">
                        <div>{row.description}</div>
                        {row.party && <div className="text-[9.5px] text-slate-600">{row.party}</div>}
                      </td>
                      <td className="py-1 px-2 whitespace-nowrap">{row.paymentMethodLabel}</td>
                      <td className="py-1 px-2 text-right font-mono tabular-nums font-semibold">
                        {row.incomeAmount > 0 ? formatLKR(row.incomeAmount) : '—'}
                      </td>
                      <td className="py-1 px-2 text-right font-mono tabular-nums font-semibold">
                        {row.expenseAmount > 0 ? formatLKR(row.expenseAmount) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-black font-extrabold">
                  <td colSpan={4} className="py-1.5 px-2 text-right">
                    මුළු එකතුව (Totals):
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                    Rs. {formatLKR(filteredIncomeTotal)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                    Rs. {formatLKR(filteredExpenseTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* Certification / Signatures */}
        {!isThermal && (
          <div className="pt-6 grid grid-cols-2 gap-8 text-[10.5px]">
            <div className="text-center">
              <div className="border-t border-black pt-1.5 mx-6">
                ආයතන හිමිකරුගේ අත්සන (Proprietor Signature)
              </div>
            </div>
            <div className="text-center">
              <div className="border-t border-black pt-1.5 mx-6">
                දිනය / නිල මුද්‍රාව (Date &amp; Official Stamp)
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      id="income-tax-report-modal"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/90 backdrop-blur-sm select-none"
    >
      <div className="relative w-full max-w-6xl h-[94vh] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-slate-100">
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {onBackToPos && (
              <button
                type="button"
                id="income-tax-back-btn"
                onClick={onBackToPos}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{language === 'si' ? 'ආපසු' : 'Back'}</span>
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden p-0.5 shrink-0">
              <StoreBrandLogo
                storePhone={effectivePhone}
                logoUrl={settings.logoUrl}
                storeName={storeTitle}
                className="w-full h-full"
                iconClassName="w-5 h-5 text-emerald-400"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {language === 'si'
                  ? 'ආදායම් බදු සහ ආදායම් / වියදම් වාර්තාව'
                  : 'Income Tax & Income/Expense Statement'}
              </h2>
              <div className="text-xs text-slate-400 truncate flex items-center gap-1.5">
                <span>{storeTitle}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{storePhoneDisplay}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              id="income-tax-record-payment-btn"
              onClick={() => {
                setTaxPayError(null);
                setIsTaxPayModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>බදු ගෙවීමක් සටහන් කරන්න</span>
            </button>

            <button
              type="button"
              id="income-tax-print-a4-btn"
              disabled={isPrinting}
              onClick={() => triggerTaxReportPrint('a4')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>A4 ප්‍රින්ට් කරන්න</span>
            </button>

            <button
              type="button"
              id="income-tax-print-80mm-btn"
              disabled={isPrinting}
              onClick={() => triggerTaxReportPrint('80mm')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5 text-amber-400" />
              <span>80mm</span>
            </button>

            <button
              type="button"
              id="income-tax-export-csv-btn"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              title="CSV ගොනුව බාගත කරන්න"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="වසන්න"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Feedback Banner */}
        {statusNotice && (
          <div className="px-4 py-2 bg-emerald-950/70 border-b border-emerald-500/40 text-xs text-emerald-200 font-semibold flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* Filter & Controls Toolbar */}
        <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Period Segmented Buttons */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
              {(
                [
                  { id: 'month', label: 'මෙම මාසය' },
                  { id: 'tax_year', label: 'බදු වර්ෂය (Apr–Mar)' },
                  { id: 'year', label: 'මෙම වර්ෂය' },
                  { id: 'today', label: 'අද' },
                  { id: 'all', label: 'සියල්ල' },
                  { id: 'custom', label: 'දින තෝරන්න' },
                ] as { id: DatePreset; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDatePreset(p.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    datePreset === p.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* View Switcher: Interactive Ledger vs A4 Print Preview */}
            <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('ledger')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  viewMode === 'ledger'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
                <span>ලැයිස්තුව</span>
              </button>
              <button
                type="button"
                id="income-tax-preview-toggle-btn"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  viewMode === 'preview'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>A4 පෙරදසුන</span>
              </button>
            </div>
          </div>

          {/* Custom Date Range + Search + Type Filter + Supplier Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {datePreset === 'custom' && (
                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="bg-transparent text-slate-100 font-mono text-xs focus:outline-none"
                  />
                  <span className="text-slate-500">—</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="bg-transparent text-slate-100 font-mono text-xs focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'සියල්ල' },
                    { id: 'income', label: 'ආදායම්' },
                    { id: 'expense', label: 'වියදම්' },
                  ] as { id: EntryFilter; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEntryFilter(t.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      entryFilter === t.id
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeSupplierPayments}
                  onChange={(e) => setIncludeSupplierPayments(e.target.checked)}
                  className="accent-emerald-500 rounded cursor-pointer"
                />
                <span>සැපයුම්කරු ගෙවීම් ඇතුළත් කරන්න</span>
              </label>

              <div className="inline-flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1">
                <span className="text-slate-400">බදු %:</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={taxRateInput}
                  onChange={(e) => setTaxRateInput(e.target.value)}
                  className="w-12 bg-transparent text-amber-300 font-mono tabular-nums font-bold focus:outline-none text-right"
                  placeholder="0"
                />
              </div>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="වර්ගය, අංකය, නම සොයන්න..."
                className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {viewMode === 'preview' ? (
            <div className="bg-slate-800/60 p-3 sm:p-5 rounded-xl border border-slate-700 overflow-x-auto">
              {renderPrintableDocument('a4')}
            </div>
          ) : (
            <>
              {/* 4-Column Tax & Financial KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">මුළු ආදායම (Total Income)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-emerald-400">
                    Rs. {formatLKR(totalIncome)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {incomeByCategory.reduce((s, c) => s + c.count, 0)} ගනුදෙනු
                    {unsettledCreditTotal > 0 ? ` · ණය හිඟ: Rs. ${formatLKR(unsettledCreditTotal)}` : ''}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">දළ ලාභය (Gross Profit)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-sky-400">
                    Rs. {formatLKR(grossProfit)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    විකුණුම් පිරිවැය: Rs. {formatLKR(totalCOGS)}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">මෙහෙයුම් වියදම් (Expenses)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-rose-400">
                    Rs. {formatLKR(operatingExpensesExclTax)}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    ගෙවූ බදු: Rs. {formatLKR(taxPaidTotal)}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-emerald-500/40 space-y-1">
                  <div className="text-xs text-emerald-300 font-semibold">
                    බදු අයකළ හැකි ශුද්ධ ලාභය
                  </div>
                  <div
                    className={`text-xl font-bold font-mono tabular-nums ${
                      netTaxableProfit >= 0 ? 'text-white' : 'text-rose-400'
                    }`}
                  >
                    Rs. {formatLKR(netTaxableProfit)}
                  </div>
                  <div className="text-[11px] text-amber-300 font-mono tabular-nums">
                    {parsedTaxRate > 0
                      ? `ඇස්තමේන්තු බද්ද (${parsedTaxRate}%): Rs. ${formatLKR(estimatedTaxPayable)}`
                      : `බදු පසු ඉතිරිය: Rs. ${formatLKR(netProfitAfterTax)}`}
                  </div>
                </div>
              </div>

              {/* Categorized Breakdown Tables */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-200">ආදායම් මූලාශ්‍ර සාරාංශය</h3>
                    <span className="text-xs font-mono tabular-nums font-bold text-emerald-400">
                      Rs. {formatLKR(totalIncome)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/70 max-h-44 overflow-y-auto">
                    {incomeByCategory.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        මෙම කාලසීමාව තුළ ආදායම් සටහන් නොමැත.
                      </div>
                    ) : (
                      incomeByCategory.map((c) => (
                        <div
                          key={c.category}
                          className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 truncate text-slate-200">
                            {c.category}{' '}
                            <span className="text-slate-500 font-mono tabular-nums">({c.count})</span>
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-emerald-300 shrink-0">
                            Rs. {formatLKR(c.total)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-200">වියදම් වර්ග අනුව සාරාංශය</h3>
                    <span className="text-xs font-mono tabular-nums font-bold text-rose-400">
                      Rs. {formatLKR(totalExpenses)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/70 max-h-44 overflow-y-auto">
                    {expenseByCategory.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        මෙම කාලසීමාව තුළ වියදම් සටහන් නොමැත.
                      </div>
                    ) : (
                      expenseByCategory.map((c) => (
                        <div
                          key={c.category}
                          className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 truncate text-slate-200">
                            {c.category}{' '}
                            <span className="text-slate-500 font-mono tabular-nums">({c.count})</span>
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-rose-300 shrink-0">
                            Rs. {formatLKR(c.total)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Full Chronological Income & Expense Table */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-xs sm:text-sm font-bold text-white">
                      සම්පූර්ණ ආදායම් හා වියදම් ලැයිස්තුව ({filteredEntries.length})
                    </h3>
                  </div>
                  <div className="text-xs text-slate-400 font-mono tabular-nums">
                    {periodLabel}
                  </div>
                </div>

                {filteredEntries.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <FileSpreadsheet className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">
                      තෝරාගත් කාලසීමාව තුළ ආදායම් හෝ වියදම් සටහන් හමු නොවීය.
                    </p>
                    <p className="text-xs text-slate-500">
                      වෙනත් කාලසීමාවක් තෝරා බලන්න හෝ ඉහළ බොත්තමෙන් නව බදු ගෙවීමක් සටහන් කරන්න.
                    </p>
                  </div>
                ) : (
                  <div className="table-scroll-container overflow-x-auto max-h-[420px]">
                    <table className="w-full text-left text-xs border-collapse min-w-[740px]">
                      <thead className="sticky top-0 z-10 bg-slate-900 border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2.5 px-3">දිනය / වේලාව</th>
                          <th className="py-2.5 px-3">ප්‍රවර්ගය / අංකය</th>
                          <th className="py-2.5 px-3">විස්තරය / පාර්ශවය</th>
                          <th className="py-2.5 px-3">ක්‍රමය</th>
                          <th className="py-2.5 px-3 text-right text-emerald-400">ආදායම (Rs.)</th>
                          <th className="py-2.5 px-3 text-right text-rose-400">වියදම (Rs.)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {filteredEntries.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-900/80 transition-colors">
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                              <div>{row.date}</div>
                              {row.time && <div className="text-[10px] text-slate-500">{row.time}</div>}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-100">{row.category}</div>
                              <div className="text-[10px] font-mono text-slate-400">{row.reference}</div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="text-slate-200">{row.description}</div>
                              {row.party && (
                                <div className="text-[11px] text-slate-400">{row.party}</div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-slate-300 whitespace-nowrap">
                              {row.paymentMethodLabel}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-400 whitespace-nowrap">
                              {row.incomeAmount > 0 ? formatLKR(row.incomeAmount) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-rose-400 whitespace-nowrap">
                              {row.expenseAmount > 0 ? formatLKR(row.expenseAmount) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-900 border-t-2 border-slate-700 font-bold">
                        <tr>
                          <td colSpan={4} className="py-2.5 px-3 text-right text-slate-300">
                            මුළු එකතුව (Totals):
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-300">
                            Rs. {formatLKR(filteredIncomeTotal)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-300">
                            Rs. {formatLKR(filteredExpenseTotal)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 shrink-0">
          <span>
            පෙන්වන්නේ: <strong className="text-slate-100 font-mono tabular-nums">{filteredEntries.length}</strong>{' '}
            · ශුද්ධ ලාභය:{' '}
            <strong className="text-emerald-400 font-mono tabular-nums">
              Rs. {formatLKR(netTaxableProfit)}
            </strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
          >
            වසන්න
          </button>
        </div>
      </div>

      {/* Sub-Modal: Record Income Tax Payment */}
      {isTaxPayModalOpen && (
        <div
          id="income-tax-record-modal"
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setIsTaxPayModalOpen(false)}
        >
          <form
            onSubmit={handleRecordTaxPayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-3.5 text-slate-100"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
              <div className="flex items-center gap-2 font-bold text-sm text-white">
                <Building2 className="w-4 h-4 text-emerald-400" />
                <span>ආදායම් බදු ගෙවීම සටහන් කිරීම</span>
              </div>
              <button
                type="button"
                onClick={() => setIsTaxPayModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {taxPayError && (
              <div className="p-2.5 rounded-lg bg-rose-950/70 border border-rose-500/50 text-xs text-rose-200">
                {taxPayError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">ගෙවූ දිනය</label>
                <input
                  type="date"
                  value={taxPayDate}
                  onChange={(e) => setTaxPayDate(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">ගෙවූ බදු මුදල (Rs.)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={taxPayAmount}
                  onChange={(e) => setTaxPayAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-emerald-300 font-mono font-bold focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-400 mb-1">තක්සේරු වර්ෂය / විස්තරය</label>
              <input
                type="text"
                value={taxPayPeriodNote}
                onChange={(e) => setTaxPayPeriodNote(e.target.value)}
                placeholder="උදා: 2025/2026 ආදායම් බදු 1 වන වාරිකය"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">ගෙවීම් ක්‍රමය</label>
                <select
                  value={taxPayMethod}
                  onChange={(e) => setTaxPayMethod(e.target.value as PaymentMethod)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="cash">මුදල් (Cash)</option>
                  <option value="card">කාඩ් / Online (Bank)</option>
                  <option value="cheque">චෙක්පත් (Cheque)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">රිසිට් / DIN අංකය</label>
                <input
                  type="text"
                  value={taxPayRef}
                  onChange={(e) => setTaxPayRef(e.target.value)}
                  placeholder="Optional"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {(taxPayMethod === 'card' || taxPayMethod === 'cheque') && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">බැංකුව</label>
                  <select
                    value={taxPayBank}
                    onChange={(e) => setTaxPayBank(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
                  >
                    {allBanks.map((b) => (
                      <option key={b.id} value={b.short}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                {taxPayMethod === 'cheque' && (
                  <div>
                    <label className="block text-slate-400 mb-1">චෙක් අංකය</label>
                    <input
                      type="text"
                      value={taxPayChequeNo}
                      onChange={(e) => setTaxPayChequeNo(e.target.value)}
                      placeholder="Cheque No"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsTaxPayModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="submit"
                id="income-tax-save-payment-btn"
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                සුරකින්න
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dedicated Off-screen Print Portal so multi-page A4 & 80mm reports print cleanly without clipping */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="tax-report-print-area" className="hidden">
            {renderPrintableDocument(printPaperMode)}
          </div>,
          document.body
        )}
    </div>
  );
};
