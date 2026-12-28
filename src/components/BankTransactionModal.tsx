import React, { useState, useEffect, useMemo } from 'react';
import { BankTransactionRecord, BankTransactionType, CustomBankRecord } from '../types';
import {
  loadBankTransactions,
  saveOrUpdateBankTransaction,
  deleteBankTransaction,
  loadCustomBanks,
  addCustomBank,
  deleteCustomBank,
  getActiveStorePhone,
  getSriLankaDateTime,
  normalizeDateOnly,
} from '../utils/storage';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  Landmark,
  Plus,
  Search,
  Trash2,
  X,
  CheckCircle2,
  Building2,
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  FileText,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';

interface BankTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeStorePhone?: string;
  onBackToPos?: () => void;
}

const SRI_LANKAN_BANKS = [
  { name: "Bank of Ceylon (BOC - ලංකා බැංකුව)", short: "BOC" },
  { name: "People's Bank (මහජන බැංකුව)", short: "People's" },
  { name: "Commercial Bank (කොමර්ෂල් බැංකුව)", short: "Commercial" },
  { name: "Sampath Bank (සම්පත් බැංකුව)", short: "Sampath" },
  { name: "Hatton National Bank (HNB)", short: "HNB" },
  { name: "Seylan Bank (සෙලාන් බැංකුව)", short: "Seylan" },
  { name: "National Savings Bank (NSB)", short: "NSB" },
  { name: "Nations Trust Bank (NTB)", short: "NTB" },
  { name: "DFCC Bank", short: "DFCC" },
  { name: "Pan Asia Bank", short: "Pan Asia" },
];

export const BankTransactionModal: React.FC<BankTransactionModalProps> = ({
  isOpen,
  onClose,
  activeStorePhone,
  onBackToPos,
}) => {
  const effectivePhone = activeStorePhone || getActiveStorePhone();
  const [transactions, setTransactions] = useState<BankTransactionRecord[]>(() =>
    loadBankTransactions(effectivePhone)
  );
  const [customBanks, setCustomBanks] = useState<CustomBankRecord[]>(() =>
    loadCustomBanks(effectivePhone)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | BankTransactionType>('all');
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [isAddBankOpen, setIsAddBankOpen] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newBankAccount, setNewBankAccount] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const allBanks = useMemo(() => {
    const customEntries = customBanks.map((b) => ({
      id: b.id,
      name: b.accountNumber ? `${b.name} (${b.accountNumber})` : b.name,
      short: b.short,
      isCustom: true,
    }));
    const defaultEntries = SRI_LANKAN_BANKS.filter(
      (sb) => !customBanks.some((cb) => cb.short.toLowerCase() === sb.short.toLowerCase())
    ).map((sb) => ({
      id: sb.short,
      name: sb.name,
      short: sb.short,
      isCustom: false,
    }));
    return [...customEntries, ...defaultEntries];
  }, [customBanks]);

  // Form State
  const todayStr = getSriLankaDateTime().dateStr;
  const [formData, setFormData] = useState({
    date: todayStr,
    bankName: SRI_LANKAN_BANKS[0].short,
    toBankName: SRI_LANKAN_BANKS[1].short,
    chequeAction: 'deposit' as 'deposit' | 'issue',
    type: 'deposit' as BankTransactionType,
    amount: '',
    reference: '',
  });

  // Reload when storage or store phone changes
  useEffect(() => {
    setTransactions(loadBankTransactions(effectivePhone));
    setCustomBanks(loadCustomBanks(effectivePhone));

    const handleStorageUpdate = () => {
      setTransactions(loadBankTransactions(effectivePhone));
    };
    const handleCustomBanksUpdate = () => {
      setCustomBanks(loadCustomBanks(effectivePhone));
    };

    window.addEventListener('sahanya_bank_transactions_updated', handleStorageUpdate);
    window.addEventListener('sahanya_custom_banks_updated', handleCustomBanksUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      window.removeEventListener('sahanya_bank_transactions_updated', handleStorageUpdate);
      window.removeEventListener('sahanya_custom_banks_updated', handleCustomBanksUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, [effectivePhone]);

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

  // Metrics
  const totalDeposits = useMemo(() => {
    return transactions
      .filter((t) => t.type === 'deposit' || (t.type === 'cheque' && t.chequeAction === 'deposit'))
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [transactions]);

  const totalWithdrawals = useMemo(() => {
    return transactions
      .filter((t) => t.type === 'withdrawal' || (t.type === 'cheque' && t.chequeAction === 'issue'))
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [transactions]);

  const netBalance = totalDeposits - totalWithdrawals;

  // Filtered transactions
  const filteredTransactions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return transactions.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;

      if (query) {
        const bankMatch = t.bankName.toLowerCase().includes(query);
        const toBankMatch = (t.toBankName || '').toLowerCase().includes(query);
        const acMatch = (t.accountNumber || '').toLowerCase().includes(query);
        const refMatch = (t.reference || '').toLowerCase().includes(query);
        const notesMatch = (t.notes || '').toLowerCase().includes(query);
        const amountMatch = t.amount.toString().includes(query);
        return bankMatch || toBankMatch || acMatch || refMatch || notesMatch || amountMatch;
      }

      return true;
    });
  }, [transactions, searchQuery, typeFilter]);

  const handleAddNewBank = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newBankName.trim();
    if (!cleanName) {
      alert('කරුණාකර නව බැංකුවේ නම ඇතුළත් කරන්න.');
      return;
    }

    const added = addCustomBank(cleanName, newBankAccount.trim(), effectivePhone);
    setCustomBanks(loadCustomBanks(effectivePhone));
    setFormData((prev) => ({
      ...prev,
      bankName: added.short,
    }));
    setNewBankName('');
    setNewBankAccount('');
    setIsAddBankOpen(false);
    showNotification(`✅ "${added.name}" නව බැංකුව ලැයිස්තුවට එක් කරන ලදී!`);
  };

  const handleDeleteCustomBank = (id: string, name: string) => {
    if (window.confirm(`"${name}" බැංකුව ලැයිස්තුවෙන් ඉවත් කිරීමට අවශ්‍ය බව තහවුරු කරන්නද?`)) {
      deleteCustomBank(id, effectivePhone);
      setCustomBanks(loadCustomBanks(effectivePhone));
      showNotification(`🗑️ "${name}" බැංකුව ඉවත් කරන ලදී.`);
    }
  };

  const handleSaveTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    const amountVal = parseFloat(formData.amount);
    if (!amountVal || amountVal <= 0) {
      alert('කරුණාකර වලංගු මුදලක් ඇතුළත් කරන්න.');
      return;
    }

    if (formData.type === 'transfer' && formData.bankName === formData.toBankName) {
      alert('මුදල් හුවමාරුව සඳහා වෙනස් බැංකු දෙකක් තෝරන්න.');
      return;
    }

    if (formData.type === 'cheque' && !formData.reference.trim()) {
      alert('කරුණාකර චෙක්පත් අංකය ඇතුළත් කරන්න.');
      return;
    }

    const saved = saveOrUpdateBankTransaction(
      {
        date: formData.date || todayStr,
        bankName: formData.bankName,
        toBankName: formData.type === 'transfer' ? formData.toBankName : undefined,
        chequeAction: formData.type === 'cheque' ? formData.chequeAction : undefined,
        type: formData.type,
        amount: amountVal,
        reference: formData.type === 'cheque' ? formData.reference.trim() : '',
      },
      effectivePhone
    );

    setTransactions(loadBankTransactions(effectivePhone));
    setFormData((prev) => ({
      ...prev,
      date: todayStr,
      amount: '',
      reference: '',
    }));
    setIsAddFormOpen(false);
    showNotification(`✅ Rs. ${formatLKR(saved.amount)} ක බැංකු ගනුදෙනුව සාර්ථකව සටහන් විය!`);
  };

  const handleDeleteTransaction = (id: string, amount: number) => {
    if (window.confirm(`මෙම Rs. ${formatLKR(amount)} ක බැංකු ගනුදෙනු සටහන ඉවත් කිරීමට අවශ්‍ය බව තහවුරු කරන්නද?`)) {
      deleteBankTransaction(id, effectivePhone);
      setTransactions(loadBankTransactions(effectivePhone));
      showNotification('🗑️ ගනුදෙනු සටහන ඉවත් කරන ලදී.');
    }
  };

  if (!isOpen) return null;

  const filterTabs: {
    id: 'all' | BankTransactionType;
    label: string;
    activeClass: string;
    inactiveClass: string;
  }[] = [
    {
      id: 'all',
      label: 'සියල්ල',
      activeClass: 'bg-slate-900 text-white border-black ring-2 ring-slate-400 shadow-md',
      inactiveClass: 'bg-slate-200 text-black border-slate-400 hover:bg-slate-300',
    },
    {
      id: 'deposit',
      label: 'මුදල් තැන්පතු',
      activeClass: 'bg-green-700 text-white border-black ring-2 ring-green-400 shadow-md',
      inactiveClass: 'bg-green-500 text-white border-green-700 hover:bg-green-600 opacity-85 hover:opacity-100',
    },
    {
      id: 'withdrawal',
      label: 'මුදල් ගැනුම්',
      activeClass: 'bg-red-700 text-white border-black ring-2 ring-red-400 shadow-md',
      inactiveClass: 'bg-red-500 text-white border-red-700 hover:bg-red-600 opacity-85 hover:opacity-100',
    },
    {
      id: 'transfer',
      label: 'මුදල් හුවමාරු',
      activeClass: 'bg-blue-700 text-white border-black ring-2 ring-blue-400 shadow-md',
      inactiveClass: 'bg-blue-500 text-white border-blue-700 hover:bg-blue-600 opacity-85 hover:opacity-100',
    },
    {
      id: 'cheque',
      label: 'චෙක්පත්',
      activeClass: 'bg-yellow-400 text-black border-black ring-2 ring-yellow-500 shadow-md',
      inactiveClass: 'bg-yellow-300 text-black border-yellow-500 hover:bg-yellow-400 opacity-90 hover:opacity-100',
    },
  ];

  const formTypeTabs: {
    id: BankTransactionType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    activeClass: string;
    inactiveClass: string;
  }[] = [
    {
      id: 'deposit',
      label: 'මුදල් තැන්පතු',
      icon: ArrowDownLeft,
      activeClass: 'bg-green-700 text-white border-black shadow-md ring-2 ring-green-400',
      inactiveClass: 'bg-green-500 text-white border-green-700 hover:bg-green-600 opacity-85 hover:opacity-100',
    },
    {
      id: 'withdrawal',
      label: 'මුදල් ගැනුම්',
      icon: ArrowUpRight,
      activeClass: 'bg-red-700 text-white border-black shadow-md ring-2 ring-red-400',
      inactiveClass: 'bg-red-500 text-white border-red-700 hover:bg-red-600 opacity-85 hover:opacity-100',
    },
    {
      id: 'transfer',
      label: 'මුදල් හුවමාරු',
      icon: RefreshCw,
      activeClass: 'bg-blue-700 text-white border-black shadow-md ring-2 ring-blue-400',
      inactiveClass: 'bg-blue-500 text-white border-blue-700 hover:bg-blue-600 opacity-85 hover:opacity-100',
    },
    {
      id: 'cheque',
      label: 'චෙක්පත්',
      icon: FileText,
      activeClass: 'bg-yellow-400 text-black border-black shadow-md ring-2 ring-yellow-500',
      inactiveClass: 'bg-yellow-300 text-black border-yellow-500 hover:bg-yellow-400 opacity-90 hover:opacity-100',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white text-black border-2 border-slate-300 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 bg-white border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-sky-500 p-0.5 flex items-center justify-center shadow-sm">
              <div className="w-full h-full bg-white rounded-[10px] flex items-center justify-center text-indigo-700">
                <Landmark className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-black">
                  බැංකු ගනුදෙනු (Bank Transactions)
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 font-mono text-[11px] font-bold border border-indigo-300">
                  {transactions.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-800 font-medium">
                බැංකු තැන්පතු, ගැනුම්, හුවමාරු හා චෙක්පත් ගනුදෙනු කළමනාකරණය
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsAddBankOpen(!isAddBankOpen);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer border ${
                isAddBankOpen
                  ? 'bg-slate-200 text-black hover:bg-slate-300 border-slate-300'
                  : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-300'
              }`}
            >
              <Building2 className="w-4 h-4" />
              <span>{isAddBankOpen ? 'බැංකු කවුළුව වසන්න' : 'නව බැංකුවක්'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAddFormOpen(!isAddFormOpen)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer ${
                isAddFormOpen
                  ? 'bg-slate-200 text-black hover:bg-slate-300 border border-slate-300'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
              }`}
            >
              {isAddFormOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{isAddFormOpen ? 'ආකෘතිය වසන්න' : 'නව ගනුදෙනුවක්'}</span>
            </button>
            <button
              type="button"
              id="bank-back-to-pos-btn"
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

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 border-b border-slate-200 text-xs">
          <div className="bg-white border border-emerald-200 rounded-xl p-2.5 flex flex-col shadow-xs">
            <div className="flex items-center gap-1.5 text-black text-[11px] font-bold">
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-700" />
              <span>මුළු තැන්පතු (Deposits)</span>
            </div>
            <span className="text-emerald-700 font-extrabold font-mono text-base sm:text-lg mt-0.5">
              Rs. {formatLKR(totalDeposits)}
            </span>
          </div>

          <div className="bg-white border border-rose-200 rounded-xl p-2.5 flex flex-col shadow-xs">
            <div className="flex items-center gap-1.5 text-black text-[11px] font-bold">
              <ArrowUpRight className="w-3.5 h-3.5 text-rose-700" />
              <span>මුළු ගැනුම් (Withdrawals)</span>
            </div>
            <span className="text-rose-700 font-extrabold font-mono text-base sm:text-lg mt-0.5">
              Rs. {formatLKR(totalWithdrawals)}
            </span>
          </div>

          <div className="bg-white border border-indigo-200 rounded-xl p-2.5 flex flex-col shadow-xs">
            <div className="flex items-center gap-1.5 text-black text-[11px] font-bold">
              <Landmark className="w-3.5 h-3.5 text-indigo-700" />
              <span>ශුද්ධ ශේෂය (Net Balance)</span>
            </div>
            <span
              className={`font-extrabold font-mono text-base sm:text-lg mt-0.5 ${
                netBalance >= 0 ? 'text-indigo-700' : 'text-amber-700'
              }`}
            >
              Rs. {formatLKR(netBalance)}
            </span>
          </div>
        </div>

        {/* Add New Bank Panel */}
        {isAddBankOpen && (
          <form
            onSubmit={handleAddNewBank}
            className="p-3 sm:p-4 bg-sky-50/70 border-b-2 border-sky-200 animate-in slide-in-from-top-2 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-black flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-sky-700" />
                නව බැංකුවක් එක් කරන්න (Add New Bank)
              </span>
              <button
                type="button"
                onClick={() => setIsAddBankOpen(false)}
                className="text-slate-600 hover:text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="බැංකුවේ නම (උදා: BOC - කොළඹ) *"
                value={newBankName}
                onChange={(e) => setNewBankName(e.target.value)}
                className="px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-sky-600"
              />
              <input
                type="text"
                placeholder="ගිණුම් අංකය (විකල්ප)"
                value={newBankAccount}
                onChange={(e) => setNewBankAccount(e.target.value)}
                className="px-3 py-2 bg-white text-black text-xs font-mono rounded-xl border border-slate-300 focus:outline-none focus:border-sky-600"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>බැංකුව එක් කරන්න</span>
              </button>
            </div>

            {customBanks.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-black mr-1">එක් කළ බැංකු:</span>
                {customBanks.map((cb) => (
                  <span
                    key={cb.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-black text-[11px] font-bold"
                  >
                    <span>
                      {cb.name}
                      {cb.accountNumber ? ` (${cb.accountNumber})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomBank(cb.id, cb.name)}
                      className="text-rose-600 hover:text-rose-800 cursor-pointer"
                      title="බැංකුව ඉවත් කරන්න"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </form>
        )}

        {/* Add Transaction Form (collapsible) */}
        {isAddFormOpen && (
          <form
            onSubmit={handleSaveTransaction}
            className="p-3 sm:p-4 bg-slate-50 border-b-2 border-slate-200 animate-in slide-in-from-top-3 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-black uppercase tracking-wide flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-indigo-700" />
                නව බැංකු ගනුදෙනුවක් ඇතුළත් කරන්න
              </span>
              <span className="text-[10px] text-black font-mono font-bold">දිනය: {formData.date}</span>
            </div>

            {/* Transaction Type Selection */}
            <div>
              <label className="text-[11px] text-black font-bold block mb-1">
                ගනුදෙනු වර්ගය *
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {formTypeTabs.map((t) => {
                  const Icon = t.icon;
                  const active = formData.type === t.id;
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => setFormData({ ...formData, type: t.id })}
                      className={`p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                        active ? t.activeClass : t.inactiveClass
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cheque Sub-Type Selector (Deposit vs Issue) */}
            {formData.type === 'cheque' && (
              <div>
                <label className="text-[11px] text-black font-bold block mb-1">
                  චෙක්පත් ගනුදෙනු වර්ගය *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, chequeAction: 'deposit' })}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      formData.chequeAction === 'deposit'
                        ? 'bg-green-700 text-white border-black ring-2 ring-green-400 shadow-md'
                        : 'bg-green-500 text-white border-green-700 hover:bg-green-600 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>චෙක්පත් තැන්පත්</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, chequeAction: 'issue' })}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      formData.chequeAction === 'issue'
                        ? 'bg-red-700 text-white border-black ring-2 ring-red-400 shadow-md'
                        : 'bg-red-500 text-white border-red-700 hover:bg-red-600 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>චෙක්පත් නිකුත් කිරීම්</span>
                  </button>
                </div>
              </div>
            )}

            {/* Dynamic Form Fields per Transaction Type */}
            {formData.type === 'transfer' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* From Bank */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-black font-bold">
                      සිට බැංකුව (From Bank) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAddBankOpen(true)}
                      className="text-[10px] font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      + නව බැංකුවක්
                    </button>
                  </div>
                  <select
                    value={formData.bankName}
                    onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-sky-600"
                  >
                    {allBanks.map((b) => (
                      <option key={`from-${b.id}`} value={b.short}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* To Bank */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    වෙත බැංකුව (To Bank) *
                  </label>
                  <select
                    value={formData.toBankName}
                    onChange={(e) => setFormData({ ...formData, toBankName: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-sky-600"
                  >
                    {allBanks.map((b) => (
                      <option key={`to-${b.id}`} value={b.short}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Amount */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    මුදල (LKR) *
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
                      className="w-full pl-10 pr-3 py-2 bg-white text-black font-mono font-bold text-base rounded-xl border border-slate-300 focus:outline-none focus:border-sky-600"
                    />
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    දිනය (Date) *
                  </label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-sky-600 font-mono font-semibold"
                  />
                </div>
              </div>
            ) : formData.type === 'cheque' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {/* Bank */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-black font-bold">
                      බැංකුව (Bank) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAddBankOpen(true)}
                      className="text-[10px] font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      + නව බැංකුවක්
                    </button>
                  </div>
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

                {/* Cheque Number */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    චෙක් අංකය (Cheque No) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="චෙක්පත් අංකය..."
                    value={formData.reference}
                    onChange={(e) => setFormData({ ...formData, reference: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-mono font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-amber-600"
                  />
                </div>

                {/* Amount */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    මුදල (LKR) *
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
                      className="w-full pl-10 pr-3 py-2 bg-white text-black font-mono font-bold text-base rounded-xl border border-slate-300 focus:outline-none focus:border-amber-600"
                    />
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    දිනය (Date) *
                  </label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-amber-600 font-mono font-semibold"
                  />
                </div>
              </div>
            ) : (
              /* Deposit & Withdrawal: Bank, Amount, Date ONLY */
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* Bank Name */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-black font-bold">
                      බැංකුව (Bank) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAddBankOpen(true)}
                      className="text-[10px] font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      + නව බැංකුවක්
                    </button>
                  </div>
                  <select
                    value={formData.bankName}
                    onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs font-semibold rounded-xl border border-slate-300 focus:outline-none focus:border-indigo-600"
                  >
                    {allBanks.map((b) => (
                      <option key={`dw-${b.id}`} value={b.short}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Amount */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    මුදල (LKR) *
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
                      className="w-full pl-10 pr-3 py-2 bg-white text-black font-mono font-bold text-base rounded-xl border border-slate-300 focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>

                {/* Date */}
                <div>
                  <label className="text-[11px] text-black font-bold block mb-1">
                    දිනය (Date) *
                  </label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full px-3 py-2 bg-white text-black text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-indigo-600 font-mono font-semibold"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAddFormOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-black text-xs font-bold cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>ගනුදෙනුව සුරකින්න</span>
              </button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div className="p-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Search box */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="බැංකුව, චෙක් අංකය, මුදල සොයන්න..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8.5 pr-3 py-1.5 bg-slate-50 text-black placeholder-slate-500 rounded-xl border border-slate-300 focus:outline-none focus:border-indigo-600 text-xs font-medium"
            />
          </div>

          {/* Color-coded Type Filter Tabs */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {filterTabs.map((f) => {
              const isSelected = typeFilter === f.id;
              return (
                <button
                  type="button"
                  key={f.id}
                  onClick={() => setTypeFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all cursor-pointer active:scale-95 ${
                    isSelected ? f.activeClass : f.inactiveClass
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Transactions List */}
        <div className="flex-1 overflow-y-auto p-3 bg-white">
          {filteredTransactions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-black">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-black mb-3">
                <Landmark className="w-6 h-6" />
              </div>
              <p className="font-bold text-black text-sm">බැංකු ගනුදෙනු කිසිවක් නැත</p>
              <p className="text-xs text-slate-700 mt-1 max-w-sm">
                නව බැංකු ගනුදෙනුවක් ඇතුළත් කිරීමට ඉහළ "නව ගනුදෙනුවක්" බොත්තම ක්ලික් කරන්න.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTransactions.map((tx) => {
                const normDate = normalizeDateOnly(tx.date);
                const isDeposit = tx.type === 'deposit';
                const isWithdrawal = tx.type === 'withdrawal';
                const isTransfer = tx.type === 'transfer';
                const isCheque = tx.type === 'cheque';
                const isChequeDeposit = isCheque && tx.chequeAction === 'deposit';
                const isChequeIssue = isCheque && tx.chequeAction === 'issue';

                return (
                  <div
                    key={tx.id}
                    className="p-3 rounded-xl bg-white border border-slate-200 hover:border-slate-400 shadow-xs transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                          isDeposit || isChequeDeposit
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : isWithdrawal || isChequeIssue
                            ? 'bg-rose-50 border-rose-300 text-rose-700'
                            : isCheque
                            ? 'bg-amber-50 border-amber-300 text-amber-700'
                            : 'bg-sky-50 border-sky-300 text-sky-700'
                        }`}
                      >
                        {isDeposit || isChequeDeposit ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : isWithdrawal || isChequeIssue ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : isTransfer ? (
                          <RefreshCw className="w-4 h-4" />
                        ) : (
                          <Landmark className="w-4 h-4" />
                        )}
                      </div>

                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-black text-sm flex items-center gap-1.5">
                            <span>{tx.bankName}</span>
                            {isTransfer && tx.toBankName && (
                              <>
                                <ArrowRight className="w-3.5 h-3.5 text-sky-700" />
                                <span>{tx.toBankName}</span>
                              </>
                            )}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              isDeposit
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : isWithdrawal
                                ? 'bg-rose-100 text-rose-900 border-rose-300'
                                : isChequeDeposit
                                ? 'bg-emerald-100 text-emerald-900 border-amber-400'
                                : isChequeIssue
                                ? 'bg-rose-100 text-rose-900 border-amber-400'
                                : isCheque
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-sky-100 text-sky-900 border-sky-300'
                            }`}
                          >
                            {isDeposit
                              ? 'මුදල් තැන්පතු'
                              : isWithdrawal
                              ? 'මුදල් ගැනුම්'
                              : isChequeDeposit
                              ? 'චෙක්පත් තැන්පත්'
                              : isChequeIssue
                              ? 'චෙක්පත් නිකුත්'
                              : isCheque
                              ? 'චෙක්පත්'
                              : 'මුදල් හුවමාරු'}
                          </span>
                          {tx.paymentSource === 'card' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-900 border border-blue-300">
                              💳 කාඩ්පත් වියදම්
                            </span>
                          )}
                          {tx.paymentSource === 'cheque' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              වියදම් චෙක්පත
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-black flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="font-mono font-semibold text-black">
                            📅 {normDate} {tx.time ? `• ⏰ ${tx.time}` : ''}
                          </span>
                          {tx.reference && (
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono font-bold border ${
                                isCheque
                                  ? 'text-amber-900 bg-amber-50 border-amber-200'
                                  : 'text-blue-900 bg-blue-50 border-blue-200'
                              }`}
                            >
                              {isCheque ? `චෙක් අංකය: ${tx.reference}` : tx.reference}
                            </span>
                          )}
                          {!tx.reference && tx.accountNumber && (
                            <span className="text-blue-900 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded font-mono font-bold">
                              💳 {tx.accountNumber}
                            </span>
                          )}
                          {tx.notes && (
                            <span className="text-slate-900 font-semibold">
                              • {tx.notes}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto border-t sm:border-t-0 border-slate-200 pt-2 sm:pt-0">
                      <div className="text-right">
                        <div
                          className={`font-mono font-extrabold text-base ${
                            isDeposit || isChequeDeposit
                              ? 'text-emerald-700'
                              : isWithdrawal || isChequeIssue
                              ? 'text-rose-700'
                              : 'text-indigo-700'
                          }`}
                        >
                          {isDeposit || isChequeDeposit ? '+' : isWithdrawal || isChequeIssue ? '-' : ''}
                          Rs. {formatLKR(tx.amount)}
                        </div>
                        {tx.recordedBy && (
                          <div className="text-[10px] text-slate-700 font-semibold">
                            මඟින්: {tx.recordedBy}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteTransaction(tx.id, tx.amount)}
                        className="p-1.5 rounded-lg text-slate-700 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="ගනුදෙනුව ඉවත් කරන්න"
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

        {/* Footer */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-black font-semibold">
          <div>
            පෙන්වන්නේ: <strong className="text-black font-extrabold">{filteredTransactions.length}</strong> /{' '}
            {transactions.length}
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
