import React, { useState, useEffect, useMemo } from 'react';
import { ExpenseRecord, ExpenseCategory, PaymentMethod, CustomBankRecord } from '../types';
import {
  loadExpenses,
  saveOrUpdateExpense,
  deleteExpense,
  loadCustomBanks,
  saveOrUpdateBankTransaction,
  DEFAULT_SRI_LANKAN_BANKS,
  getActiveStorePhone,
  getSriLankaDateTime,
  normalizeDateOnly,
} from '../utils/storage';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  Wallet,
  Plus,
  Search,
  Trash2,
  X,
  CheckCircle2,
  Receipt,
  CreditCard,
  Banknote,
  FileText,
  Building2,
  ArrowLeft,
} from 'lucide-react';

interface ExpenseManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeStorePhone?: string;
  onBackToPos?: () => void;
}

const DEFAULT_CATEGORIES: ExpenseCategory[] = [
  'විදුලි හා ජල බිල්පත්',
  'ප්‍රවාහන හා ඉන්ධන',
  'සේවක වැටුප් හා දීමනා',
  'වෙළඳසැල් කුලී',
  'නඩත්තු හා අලුත්වැඩියා',
  'ආහාර හා තේ පැන්',
  'දුරකථන හා අන්තර්ජාල',
  'වෙළඳසැල් බඩු/ඇසුරුම්',
  'ආදායම් බදු ගෙවීම',
  'වෙනත් වියදම්',
];

export const ExpenseManagementModal: React.FC<ExpenseManagementModalProps> = ({
  isOpen,
  onClose,
  activeStorePhone,
  onBackToPos,
}) => {
  const effectivePhone = activeStorePhone || getActiveStorePhone();
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => loadExpenses(effectivePhone));
  const [customBanks, setCustomBanks] = useState<CustomBankRecord[]>(() =>
    loadCustomBanks(effectivePhone)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'yesterday' | 'month'>('today');
  const [isAddFormOpen, setIsAddFormOpen] = useState(true);
  const [showExpenseDetails, setShowExpenseDetails] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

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

  // Form State
  const todayStr = getSriLankaDateTime().dateStr;
  const [formData, setFormData] = useState({
    date: todayStr,
    category: DEFAULT_CATEGORIES[0] as string,
    customCategory: '',
    amount: '',
    paymentMethod: 'cash' as PaymentMethod,
    bankName: DEFAULT_SRI_LANKAN_BANKS[0].short,
    cardDetails: '',
    chequeNumber: '',
    recipient: '',
    notes: '',
  });

  // Reload when storage or store phone changes
  useEffect(() => {
    setExpenses(loadExpenses(effectivePhone));
    setCustomBanks(loadCustomBanks(effectivePhone));

    const handleStorageUpdate = () => {
      setExpenses(loadExpenses(effectivePhone));
    };
    const handleCustomBanksUpdate = () => {
      setCustomBanks(loadCustomBanks(effectivePhone));
    };

    window.addEventListener('sahanya_expenses_updated', handleStorageUpdate);
    window.addEventListener('sahanya_custom_banks_updated', handleCustomBanksUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      window.removeEventListener('sahanya_expenses_updated', handleStorageUpdate);
      window.removeEventListener('sahanya_custom_banks_updated', handleCustomBanksUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, [effectivePhone]);

  // Ensure default bankName stays valid if custom banks change
  useEffect(() => {
    if (allBanks.length > 0 && !allBanks.some((b) => b.short === formData.bankName)) {
      setFormData((prev) => ({ ...prev, bankName: allBanks[0].short }));
    }
  }, [allBanks, formData.bankName]);

  // Reset view when modal opens
  useEffect(() => {
    if (isOpen) {
      setIsAddFormOpen(true);
      setShowExpenseDetails(false);
    }
  }, [isOpen]);

  // Handle ESC key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const showNotification = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(null), 3500);
  };

  // Calculate totals
  const todayDateStr = getSriLankaDateTime().dateStr;
  const currentMonthStr = todayDateStr.substring(0, 7); // YYYY-MM

  const todayTotal = useMemo(() => {
    return expenses
      .filter((e) => normalizeDateOnly(e.date) === todayDateStr)
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [expenses, todayDateStr]);

  const monthTotal = useMemo(() => {
    return expenses
      .filter((e) => normalizeDateOnly(e.date).startsWith(currentMonthStr))
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [expenses, currentMonthStr]);

  const filteredExpenses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayDateStr = yesterday.toISOString().split('T')[0];

    return expenses.filter((e) => {
      const eDate = normalizeDateOnly(e.date);

      // Date Filter
      if (dateFilter === 'today' && eDate !== todayDateStr) return false;
      if (dateFilter === 'yesterday' && eDate !== yesterdayDateStr) return false;
      if (dateFilter === 'month' && !eDate.startsWith(currentMonthStr)) return false;

      // Category Filter
      if (selectedCategory !== 'all' && e.category !== selectedCategory) return false;

      // Query Search
      if (query) {
        const catMatch = e.category.toLowerCase().includes(query);
        const recipientMatch = (e.recipient || '').toLowerCase().includes(query);
        const notesMatch = (e.notes || '').toLowerCase().includes(query);
        const bankMatch = (e.bankName || '').toLowerCase().includes(query);
        const cardMatch = (e.cardDetails || '').toLowerCase().includes(query);
        const chqMatch = (e.chequeNumber || '').toLowerCase().includes(query);
        const amountMatch = e.amount.toString().includes(query);
        return (
          catMatch ||
          recipientMatch ||
          notesMatch ||
          bankMatch ||
          cardMatch ||
          chqMatch ||
          amountMatch
        );
      }

      return true;
    });
  }, [expenses, searchQuery, selectedCategory, dateFilter, todayDateStr, currentMonthStr]);

  const filteredTotal = useMemo(() => {
    return filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [filteredExpenses]);

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amountVal = parseFloat(formData.amount);
    if (!amountVal || amountVal <= 0) {
      alert('කරුණාකර වලංගු වියදම් මුදලක් ඇතුළත් කරන්න.');
      return;
    }

    if (formData.paymentMethod === 'card' && !formData.bankName) {
      alert('කරුණාකර කාඩ්පතට අදාළ බැංකුව තෝරන්න.');
      return;
    }

    if (formData.paymentMethod === 'cheque') {
      if (!formData.bankName) {
        alert('කරුණාකර චෙක්පතට අදාළ බැංකුව තෝරන්න.');
        return;
      }
      if (!formData.chequeNumber.trim()) {
        alert('කරුණාකර චෙක් අංකය ඇතුළත් කරන්න.');
        return;
      }
    }

    const effectiveCat =
      formData.category === 'වෙනත් වියදම්' && formData.customCategory.trim()
        ? formData.customCategory.trim()
        : formData.category;

    const expenseId = 'exp-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
    const expenseDate = formData.date || todayStr;
    let linkedBankTxId = '';

    // Build clear expense description for Bank Transactions
    const detailParts = [
      effectiveCat,
      formData.recipient.trim() ? `ලැබුම්කරු: ${formData.recipient.trim()}` : '',
      formData.notes.trim() ? formData.notes.trim() : '',
    ].filter(Boolean);

    if (formData.paymentMethod === 'card') {
      const cardInfo = formData.cardDetails.trim();
      const bankTx = saveOrUpdateBankTransaction(
        {
          date: expenseDate,
          bankName: formData.bankName,
          type: 'withdrawal',
          paymentSource: 'card',
          linkedExpenseId: expenseId,
          amount: amountVal,
          accountNumber: cardInfo,
          reference: cardInfo ? `CARD: ${cardInfo}` : 'කාඩ්පත් වියදම',
          notes: `වියදම් (කාඩ්පත්): ${detailParts.join(' | ')}`,
        },
        effectivePhone
      );
      linkedBankTxId = bankTx.id;
    } else if (formData.paymentMethod === 'cheque') {
      const chqNo = formData.chequeNumber.trim();
      const bankTx = saveOrUpdateBankTransaction(
        {
          date: expenseDate,
          bankName: formData.bankName,
          type: 'cheque',
          chequeAction: 'issue',
          paymentSource: 'cheque',
          linkedExpenseId: expenseId,
          amount: amountVal,
          reference: chqNo,
          notes: `වියදම් (චෙක්පත්): ${detailParts.join(' | ')}`,
        },
        effectivePhone
      );
      linkedBankTxId = bankTx.id;
    }

    const saved = saveOrUpdateExpense(
      {
        id: expenseId,
        date: expenseDate,
        category: effectiveCat,
        amount: amountVal,
        paymentMethod: formData.paymentMethod,
        bankName:
          formData.paymentMethod === 'card' || formData.paymentMethod === 'cheque'
            ? formData.bankName
            : '',
        cardDetails: formData.paymentMethod === 'card' ? formData.cardDetails.trim() : '',
        chequeNumber: formData.paymentMethod === 'cheque' ? formData.chequeNumber.trim() : '',
        linkedBankTxId,
        recipient: formData.recipient,
        notes: formData.notes,
      },
      effectivePhone
    );

    setExpenses(loadExpenses(effectivePhone));
    setFormData((prev) => ({
      date: todayStr,
      category: DEFAULT_CATEGORIES[0],
      customCategory: '',
      amount: '',
      paymentMethod: 'cash',
      bankName: prev.bankName || DEFAULT_SRI_LANKAN_BANKS[0].short,
      cardDetails: '',
      chequeNumber: '',
      recipient: '',
      notes: '',
    }));
    showNotification(
      linkedBankTxId
        ? `✅ Rs. ${formatLKR(saved.amount)} ක වියදම සටහන් කර බැංකු ගනුදෙනු වලින් අඩු කරන ලදී!`
        : `✅ Rs. ${formatLKR(saved.amount)} ක වියදම සාර්ථකව සටහන් විය!`
    );
  };

  const handleDeleteExpense = (id: string, amount: number) => {
    if (window.confirm(`මෙම Rs. ${formatLKR(amount)} ක වියදම් සටහන ඉවත් කිරීමට අවශ්‍ය බව තහවුරු කරන්නද?`)) {
      deleteExpense(id, effectivePhone);
      setExpenses(loadExpenses(effectivePhone));
      showNotification('🗑️ වියදම් සටහන ඉවත් කරන ලදී.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white text-black border-2 border-slate-300 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 bg-white border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 p-0.5 flex items-center justify-center shadow-sm">
              <div className="w-full h-full bg-white rounded-[10px] flex items-center justify-center text-emerald-700">
                <Wallet className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-black">
                  ආයතනයේ වියදම් (Store Expenses)
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-mono text-[11px] font-bold border border-emerald-300">
                  {expenses.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-700 font-medium">
                දෛනික විදුලි, ප්‍රවාහන, වැටුප් ඇතුළු මෙහෙයුම් වියදම් සටහන් කිරීම හා පාලනය
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              id="expense-add-tab-btn"
              onClick={() => {
                setIsAddFormOpen(true);
                setShowExpenseDetails(false);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer border ${
                isAddFormOpen && !showExpenseDetails
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-slate-100 text-black hover:bg-slate-200 border-slate-300'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>අලුත් වියදමක්</span>
            </button>
            <button
              type="button"
              id="expense-details-btn"
              onClick={() => {
                const next = !showExpenseDetails;
                setShowExpenseDetails(next);
                if (next) {
                  setIsAddFormOpen(false);
                } else {
                  setIsAddFormOpen(true);
                }
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer border ${
                showExpenseDetails
                  ? 'bg-blue-600 text-white border-blue-700'
                  : 'bg-blue-50 hover:bg-blue-100 text-blue-900 border-blue-300'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>වියදම් විස්තර</span>
              <span
                className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] font-black ${
                  showExpenseDetails ? 'bg-white text-blue-800' : 'bg-blue-600 text-white'
                }`}
              >
                {expenses.length}
              </span>
            </button>
            <button
              type="button"
              id="expenses-back-to-pos-btn"
              onClick={onBackToPos || onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-extrabold shadow-sm transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>ආපසු POS</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-black border border-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Status notice */}
        {statusNotice && (
          <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-black text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* Top Summary Cards */}
        <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 border-b border-slate-200 text-xs">
          <div className="bg-white border border-emerald-200 rounded-xl p-2.5 flex flex-col shadow-xs">
            <span className="text-black text-[11px] font-bold">අද දින වියදම් (Today)</span>
            <span className="text-emerald-700 font-extrabold font-mono text-base sm:text-lg mt-0.5">
              Rs. {formatLKR(todayTotal)}
            </span>
          </div>
          <div className="bg-white border border-sky-200 rounded-xl p-2.5 flex flex-col shadow-xs">
            <span className="text-black text-[11px] font-bold">මෙම මාසය (This Month)</span>
            <span className="text-sky-700 font-extrabold font-mono text-base sm:text-lg mt-0.5">
              Rs. {formatLKR(monthTotal)}
            </span>
          </div>
          <div className="bg-white border border-amber-200 rounded-xl p-2.5 flex flex-col shadow-xs">
            <span className="text-black text-[11px] font-bold">තෝරාගත් එකතුව</span>
            <span className="text-amber-700 font-extrabold font-mono text-base sm:text-lg mt-0.5">
              Rs. {formatLKR(filteredTotal)}
            </span>
          </div>
        </div>

        {/* Add Expense Form (collapsible) */}
        {isAddFormOpen && (
          <form
            onSubmit={handleSaveExpense}
            className="p-3 sm:p-4 bg-slate-50 border-b-2 border-slate-200 animate-in slide-in-from-top-3 flex flex-col gap-3 overflow-y-auto max-h-[55vh]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-black uppercase tracking-wide flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-700" />
                නව වියදමක් ඇතුළත් කරන්න (Add Expense)
              </span>
              <span className="text-[10px] text-black font-mono font-bold">දිනය: {formData.date}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Amount (No quick amount chips) */}
              <div className="sm:col-span-1">
                <label className="text-[11px] text-black font-bold block mb-1">
                  වියදම් මුදල (LKR) *
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-700">
                    Rs.
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    autoFocus
                    placeholder="0.00"
                    value={formData.amount}
                    onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    className="w-full pl-10 pr-3 py-2 bg-white text-black font-mono font-bold text-base rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* Category */}
              <div className="sm:col-span-1">
                <label className="text-[11px] text-black font-bold block mb-1">
                  වියදම් වර්ගය (Category) *
                </label>
                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600"
                >
                  {DEFAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                {formData.category === 'වෙනත් වියදම්' && (
                  <input
                    type="text"
                    placeholder="වර්ගය සඳහන් කරන්න..."
                    value={formData.customCategory}
                    onChange={(e) => setFormData({ ...formData, customCategory: e.target.value })}
                    className="w-full mt-1.5 px-3 py-1.5 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600"
                  />
                )}
              </div>

              {/* Date */}
              <div className="sm:col-span-1">
                <label className="text-[11px] text-black font-bold block mb-1">
                  දිනය (Date)
                </label>
                <input
                  type="date"
                  value={formData.date}
                  onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                  className="w-full px-3 py-2 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600 font-mono font-semibold"
                />
              </div>
            </div>

            {/* Payment Method */}
            <div>
              <label className="text-[11px] text-black font-bold block mb-1">
                ගෙවූ ආකාරය (Payment Method) *
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    id: 'cash' as PaymentMethod,
                    label: 'මුදල්',
                    icon: Banknote,
                    activeClass: 'bg-emerald-600 text-white border-emerald-700 shadow-sm',
                  },
                  {
                    id: 'card' as PaymentMethod,
                    label: 'කාඩ්පත්',
                    icon: CreditCard,
                    activeClass: 'bg-blue-600 text-white border-blue-700 shadow-sm',
                  },
                  {
                    id: 'cheque' as PaymentMethod,
                    label: 'චෙක්පත්',
                    icon: FileText,
                    activeClass: 'bg-amber-500 text-black border-amber-600 shadow-sm',
                  },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = formData.paymentMethod === m.id;
                  return (
                    <button
                      type="button"
                      key={m.id}
                      onClick={() => setFormData({ ...formData, paymentMethod: m.id })}
                      className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                        active
                          ? m.activeClass
                          : 'bg-white text-black hover:bg-slate-100 border-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bank Card Details when Card is selected */}
            {formData.paymentMethod === 'card' && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-in fade-in duration-150">
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    බැංකුව තෝරන්න (Bank) *
                  </label>
                  <select
                    value={formData.bankName}
                    onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-blue-600"
                  >
                    {allBanks.map((b) => (
                      <option key={`card-${b.id}`} value={b.short}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    බැංකු කාඩ්පත් විස්තර / අංකය (Card Details)
                  </label>
                  <input
                    type="text"
                    placeholder="උදා: Visa **** 1234 / Debit Card..."
                    value={formData.cardDetails}
                    onChange={(e) => setFormData({ ...formData, cardDetails: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-mono rounded-xl border border-slate-300 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            )}

            {/* Cheque Details when Cheque is selected */}
            {formData.paymentMethod === 'cheque' && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-in fade-in duration-150">
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    බැංකුව තෝරන්න (Bank) *
                  </label>
                  <select
                    value={formData.bankName}
                    onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-amber-600"
                  >
                    {allBanks.map((b) => (
                      <option key={`chq-${b.id}`} value={b.short}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    චෙක් අංකය (Cheque Number) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="චෙක්පත් අංකය ඇතුළත් කරන්න..."
                    value={formData.chequeNumber}
                    onChange={(e) => setFormData({ ...formData, chequeNumber: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-mono font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-amber-600"
                  />
                </div>
              </div>
            )}

            {/* Recipient & Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] text-black font-bold block mb-1">
                  කාටද ගෙව්වේ / ලැබුම්කරු (Recipient)
                </label>
                <input
                  type="text"
                  placeholder="නම / ආයතනය / සේවකයා..."
                  value={formData.recipient}
                  onChange={(e) => setFormData({ ...formData, recipient: e.target.value })}
                  className="w-full px-3 py-1.5 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="text-[11px] text-black font-bold block mb-1">
                  විශේෂ සටහන / බිල්පත් අංකය (Notes)
                </label>
                <input
                  type="text"
                  placeholder="බිල්පත් අංකය හෝ වැඩිදුර විස්තර..."
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3 py-1.5 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowExpenseDetails(true);
                  setIsAddFormOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Receipt className="w-4 h-4" />
                <span>වියදම් විස්තර ({expenses.length})</span>
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>වියදම සුරකින්න</span>
              </button>
            </div>
          </form>
        )}

        {/* Expense Details Section (Only visible when "වියදම් විස්තර" button is clicked) */}
        {showExpenseDetails && (
          <>
            {/* Filter & Search Bar */}
            <div className="p-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Search box */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="වියදම් වර්ගය, බැංකුව, චෙක් අංකය, සටහන් සොයන්න..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8.5 pr-3 py-1.5 bg-slate-50 text-black placeholder-slate-500 rounded-xl border border-slate-300 focus:outline-none focus:border-emerald-600 text-xs font-medium"
            />
          </div>

          {/* Quick Date Filters */}
          <div className="flex items-center gap-1">
            {[
              { id: 'today', label: 'අද' },
              { id: 'yesterday', label: 'ඊයේ' },
              { id: 'month', label: 'මෙම මාසය' },
              { id: 'all', label: 'සියල්ල' },
            ].map((f) => (
              <button
                type="button"
                key={f.id}
                onClick={() => setDateFilter(f.id as 'all' | 'today' | 'yesterday' | 'month')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                  dateFilter === f.id
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-slate-100 text-black hover:bg-slate-200 border-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Category Dropdown Filter */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-2.5 py-1 bg-slate-50 text-black font-semibold rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-emerald-600"
          >
            <option value="all">සියලු වර්ග (All Categories)</option>
            {DEFAULT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {/* Expenses List / Table */}
        <div className="flex-1 overflow-y-auto p-3 bg-white">
          {filteredExpenses.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-black">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-black mb-3">
                <Receipt className="w-6 h-6" />
              </div>
              <p className="font-bold text-black text-sm">වියදම් සටහන් කිසිවක් නැත</p>
              <p className="text-xs text-slate-700 mt-1 max-w-sm">
                නව වියදමක් ඇතුළත් කිරීමට ඉහළ "අලුත් වියදමක්" බොත්තම ක්ලික් කරන්න.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredExpenses.map((expense) => {
                const normDate = normalizeDateOnly(expense.date);
                const isToday = normDate === todayDateStr;
                const isCheque = expense.paymentMethod === 'cheque' || expense.paymentMethod === 'credit';

                return (
                  <div
                    key={expense.id}
                    className="p-3 rounded-xl bg-white border border-slate-200 hover:border-slate-400 shadow-xs transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0 mt-0.5">
                        <Wallet className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-black text-sm">
                            {expense.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              expense.paymentMethod === 'cash'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : expense.paymentMethod === 'card'
                                ? 'bg-blue-100 text-blue-900 border-blue-300'
                                : 'bg-amber-100 text-amber-900 border-amber-300'
                            }`}
                          >
                            {expense.paymentMethod === 'cash'
                              ? expense.cashSource === 'cashier'
                                ? 'මුදල් (Cashier)'
                                : expense.cashSource === 'bank'
                                ? 'මුදල් (බැංකුවෙන්)'
                                : 'මුදල්'
                              : expense.paymentMethod === 'card'
                              ? 'කාඩ්පත්'
                              : isCheque
                              ? 'චෙක්පත්'
                              : expense.paymentMethod}
                          </span>
                          {expense.bankName && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-black border border-slate-300 text-[10px] font-bold">
                              <Building2 className="w-3 h-3 text-slate-700" />
                              {expense.bankName}
                            </span>
                          )}
                          {isToday && (
                            <span className="bg-emerald-600 text-white text-[10px] px-1.5 py-0.5 rounded font-bold">
                              අද
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-black flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="font-mono font-semibold text-black">
                            📅 {normDate} {expense.time ? `• ⏰ ${expense.time}` : ''}
                          </span>
                          {expense.cardDetails && (
                            <span className="bg-blue-50 text-blue-900 border border-blue-200 px-1.5 py-0.5 rounded font-mono font-bold">
                              💳 {expense.cardDetails}
                            </span>
                          )}
                          {expense.chequeNumber && (
                            <span className="bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.5 rounded font-mono font-bold">
                              චෙක් අංකය: {expense.chequeNumber}
                            </span>
                          )}
                          {expense.recipient && (
                            <span className="text-black font-semibold">
                              👤 {expense.recipient}
                            </span>
                          )}
                          {expense.notes && (
                            <span className="text-slate-800 italic font-medium">
                              "{expense.notes}"
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto border-t sm:border-t-0 border-slate-200 pt-2 sm:pt-0">
                      <div className="text-right">
                        <div className="text-emerald-700 font-mono font-extrabold text-base">
                          Rs. {formatLKR(expense.amount)}
                        </div>
                        {expense.recordedBy && (
                          <div className="text-[10px] text-slate-700 font-semibold">
                            මඟින්: {expense.recordedBy}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(expense.id, expense.amount)}
                        className="p-1.5 rounded-lg text-slate-700 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="වියදම ඉවත් කරන්න"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
          </>
        )}

        {/* Footer */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-black font-semibold">
          <div>
            පෙන්වන්නේ: <strong className="text-black font-extrabold">{filteredExpenses.length}</strong> /{' '}
            {expenses.length}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-black font-bold transition-colors cursor-pointer border border-slate-300"
          >
            වසන්න (Close)
          </button>
        </div>
      </div>
    </div>
  );
};
