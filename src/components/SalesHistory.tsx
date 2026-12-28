import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Bill, Item, CreditSettlement, DeletedBill } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ThermalReceipt } from './ThermalReceipt';
import { CreditCustomerCards } from './CreditCustomerCards';
import { ProfitLossReport } from './ProfitLossReport';
import { CreditPaymentModal } from './CreditPaymentModal';
import { CreditSettlementReceipt } from './CreditSettlementReceipt';
import { useLanguage } from '../context/LanguageContext';
import { getLocalizedItemName } from '../utils/bluetoothPrinter';
import {
  saveBills,
  saveItems,
  loadItems,
  settleBillCredit,
  loadStoreSettings,
  loadCreditSettlements,
  deleteBillLocally,
  clearAllBillsLocally,
  sortBillsDescending,
  getSriLankaDateTime,
  loadBills,
  scanAndRecoverAllLocalBills,
  getActiveStorePhone,
  isTestBill,
  isCorruptOrNegativeProfitBill,
  purgeCorruptAndNegativeProfitBills,
  cleanPhoneDigits,
  getEffectiveStorePhone,
  isItemBelongingToStore,
  PRIMARY_STORE_PHONE,
  loadDeletedBills,
  saveDeletedBills,
  restoreBillLocally,
  restoreAllDeletedBills,
  permanentlyDeleteBill,
  clearAllDeletedBills,
} from '../utils/storage';
import {
  deleteBillOnServer,
  syncWithServer,
  pushLocalBillsToServer,
  fetchAndApplyServerDatabase,
  pollLatestBillsFromServer,
  saveBillInstantly,
  restoreBillOnServer,
  permanentDeleteBillOnServer,
} from '../utils/syncService';
import {
  getBillRawProfit,
  getProfitRealizationDate,
  calculateDateProfit,
  getCashierDrawerSummary,
  normalizeDateOnly,
} from '../utils/profitCalculator';
import {
  Receipt,
  Search,
  Calendar,
  Eye,
  Printer,
  Share2,
  TrendingUp,
  DollarSign,
  FileSpreadsheet,
  Download,
  Filter,
  CheckCircle2,
  Trash2,
  AlertTriangle,
  RotateCcw,
  ShieldAlert,
  Users,
  Phone,
  MapPin,
  Wallet,
  UserCheck,
  Banknote,
  Sparkles,
  Edit3,
  RefreshCw,
  CloudDownload,
  ChevronDown,
  ChevronUp,
  BarChart2,
  ArchiveRestore,
  Undo2,
  ArrowLeft,
} from 'lucide-react';

interface SalesHistoryProps {
  bills: Bill[];
  setBills?: React.Dispatch<React.SetStateAction<Bill[]>>;
  items?: Item[];
  setItems?: React.Dispatch<React.SetStateAction<Item[]>>;
  activeStorePhone?: string;
  onBackToPos?: () => void;
  backLabel?: string;
}

export const SalesHistory: React.FC<SalesHistoryProps> = ({
  bills,
  setBills,
  items = [],
  setItems,
  activeStorePhone,
  onBackToPos,
  backLabel,
}) => {
  const { language } = useLanguage();
  const [activeTab, setActiveTab] = useState<'all' | 'credit' | 'paid' | 'profit' | 'deleted'>('all');
  const [creditSubView, setCreditSubView] = useState<'cards' | 'table'>('cards');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  const effectivePhone = activeStorePhone || getActiveStorePhone();
  const [deletedBills, setDeletedBills] = useState<DeletedBill[]>(() => loadDeletedBills(effectivePhone));
  const [deletedDateFilter, setDeletedDateFilter] = useState<string>('');

  // Restoring & Trash modals state
  const [restoringBill, setRestoringBill] = useState<DeletedBill | null>(null);
  const [restoreDeductStock, setRestoreDeductStock] = useState<boolean>(true);
  const [isRestoreAllModalOpen, setIsRestoreAllModalOpen] = useState<boolean>(false);
  const [isEmptyTrashModalOpen, setIsEmptyTrashModalOpen] = useState<boolean>(false);

  // Horizontal scroll ref and handler for Sales Bills Table
  const billsTableScrollRef = useRef<HTMLDivElement>(null);
  const scrollBillsTable = (direction: 'left' | 'right') => {
    if (billsTableScrollRef.current) {
      billsTableScrollRef.current.scrollBy({
        left: direction === 'left' ? -350 : 350,
        behavior: 'smooth',
      });
    }
  };

  // Credit settlement payment modal & receipt states
  const [paymentModalBill, setPaymentModalBill] = useState<Bill | null>(null);
  const [activeSettlementReceipt, setActiveSettlementReceipt] = useState<CreditSettlement | null>(null);

  // Deletion & Editing modals state
  const [deletingBill, setDeletingBill] = useState<Bill | null>(null);
  const [deleteRestoreStock, setDeleteRestoreStock] = useState<boolean>(true);
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<'cash' | 'card' | 'credit' | 'online'>('cash');
  const [editNotes, setEditNotes] = useState('');
  const [editDiscount, setEditDiscount] = useState<number>(0);
  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSyncingBills, setIsSyncingBills] = useState(false);

  // Automatically refresh bills from storage and server whenever SalesHistory is open or data sync occurs
  React.useEffect(() => {
    const mergeBillsSafe = (incoming?: Bill[]) => {
      const stored = loadBills(effectivePhone);
      const map = new Map<string, Bill>();
      stored.forEach((b) => {
        if (b && b.id && !isTestBill(b)) map.set(b.id, b);
      });
      if (Array.isArray(incoming)) {
        incoming.forEach((b) => {
          if (b && b.id && !isTestBill(b)) map.set(b.id, b);
        });
      }
      return sortBillsDescending(Array.from(map.values()));
    };

    const current = mergeBillsSafe(bills);
    if (setBills) {
      setBills(current);
    }
    setDeletedBills(loadDeletedBills(effectivePhone));

    // Pull latest authoritative bills from server in background so other devices' sales appear instantly
    fetchAndApplyServerDatabase(effectivePhone)
      .then((ok) => {
        if (ok && setBills) {
          setBills(loadBills(effectivePhone));
          setDeletedBills(loadDeletedBills(effectivePhone));
        }
      })
      .catch(() => {});

    const handleSyncEvent = (e: any) => {
      const p = e.detail?.phone;
      if (!p || getEffectiveStorePhone(p) === getEffectiveStorePhone(effectivePhone)) {
        if (e.detail?.bills && Array.isArray(e.detail.bills)) {
          if (setBills) setBills(mergeBillsSafe(e.detail.bills));
        } else {
          const latest = loadBills(effectivePhone);
          if (setBills) setBills(latest);
        }
        setDeletedBills(loadDeletedBills(effectivePhone));
      }
    };

    window.addEventListener('sahanya_data_synced', handleSyncEvent);
    window.addEventListener('sahanya_local_data_changed', handleSyncEvent);
    // Real-time polling heartbeat while Sales History is open
    const historyPollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      pollLatestBillsFromServer(effectivePhone).catch(() => {});
    }, 2500);

    return () => {
      clearInterval(historyPollInterval);
      window.removeEventListener('sahanya_data_synced', handleSyncEvent);
      window.removeEventListener('sahanya_local_data_changed', handleSyncEvent);
    };
  }, [setBills, effectivePhone]);

  const handleSyncAllDevices = async () => {
    setIsSyncingBills(true);
    try {
      // 1. Scan and recover local bills from browser storage & backups on this device
      const { recoveredCount, allBills } = scanAndRecoverAllLocalBills(effectivePhone);
      if (setBills) setBills(allBills);

      // 2. Push to server database so all devices get them
      await pushLocalBillsToServer(allBills, effectivePhone);

      // 3. Bidirectional merge with server
      await syncWithServer(effectivePhone);
      const latestBills = loadBills(effectivePhone);
      if (setBills) setBills(latestBills);

      setActionNotice({
        type: 'success',
        text: `✓ Cloud සමමුහුර්ත කිරීම සාර්ථකයි! මුළු බිල්පත් ${latestBills.length} ක් ඇත.${
          recoveredCount > 0 ? ` (මෙම උපකරණයෙන් අලුතින් බිල්පත් ${recoveredCount} ක් සොයාගෙන Server එකට යවන ලදී)` : ''
        }`,
      });
    } catch (e: any) {
      setActionNotice({
        type: 'error',
        text: 'සමමුහුර්ත කිරීමේදී දෝෂයක් සිදු විය: ' + (e?.message || 'Server connection error'),
      });
    } finally {
      setIsSyncingBills(false);
      setTimeout(() => setActionNotice(null), 5000);
    }
  };

  // Clean corrupt bills (negative profit or huge numbers)
  const handleCleanCorruptBills = async () => {
    try {
      const res = purgeCorruptAndNegativeProfitBills(effectivePhone);
      await syncWithServer(effectivePhone);
      const latest = loadBills(effectivePhone);
      if (setBills) setBills(latest);
      if (res.removedBillsCount > 0) {
        setActionNotice({
          type: 'success',
          text: `විශාල අංක හෝ සෘණ ලාභ (Negative Profit) සහිත දෝෂ සහිත බිල්පත් ${res.removedBillsCount} ක් සාර්ථකව ඉවත් කරන ලදී.`,
        });
      } else {
        setActionNotice({
          type: 'success',
          text: 'දෝෂ සහිත බිල්පත් හමු නොවීය. සියලු විකුණුම් බිල්පත් නිවැරදියි.',
        });
      }
    } catch {
      const latest = loadBills(effectivePhone);
      if (setBills) setBills(latest);
      setActionNotice({
        type: 'success',
        text: 'බිල්පත් පිරිසිදු කරන ලදී.',
      });
    }
    setTimeout(() => setActionNotice(null), 5000);
  };

  // Confirm restore single deleted bill
  const handleConfirmRestoreBill = async () => {
    if (!restoringBill) return;
    const invoiceNo = restoringBill.invoiceNumber;
    const billToRestore = restoringBill;
    setRestoringBill(null);

    try {
      const { bills: updatedBills, items: updatedItems } = restoreBillLocally(
        billToRestore.id,
        restoreDeductStock,
        effectivePhone
      );
      if (setBills) setBills(updatedBills);
      if (setItems && restoreDeductStock) setItems(updatedItems);
      setDeletedBills(loadDeletedBills(effectivePhone));

      // Push restore to server so other devices get it immediately
      await restoreBillOnServer(billToRestore.id, restoreDeductStock, effectivePhone);

      setActionNotice({
        type: 'success',
        text: `✓ බිල්පත් අංක ${invoiceNo} සාර්ථකව විකුණුම් බිල්පත් වෙත නැවත එකතු කරන ලදී${
          restoreDeductStock ? ' (භාණ්ඩ තොග ප්‍රමාණය නැවත අඩු විය)' : ''
        }!`,
      });
    } catch (e: any) {
      setActionNotice({
        type: 'error',
        text: 'බිල්පත යළි එකතු කිරීමේදී දෝෂයක් සිදු විය: ' + (e?.message || 'Error'),
      });
    }
    setTimeout(() => setActionNotice(null), 5000);
  };

  // Confirm restore all deleted bills
  const handleRestoreAllDeletedBills = async () => {
    setIsRestoreAllModalOpen(false);
    try {
      const { bills: updatedBills, count } = restoreAllDeletedBills(false, effectivePhone);
      if (setBills) setBills(updatedBills);
      setDeletedBills(loadDeletedBills(effectivePhone));

      await restoreBillOnServer('all', false, effectivePhone);

      setActionNotice({
        type: 'success',
        text: `✓ සියලු ඉවත් කළ බිල්පත් ${count} ක් සාර්ථකව විකුණුම් බිල්පත් වෙත නැවත එකතු කරන ලදී!`,
      });
    } catch (e: any) {
      setActionNotice({
        type: 'error',
        text: 'බිල්පත් යළි එකතු කිරීමේදී දෝෂයක් සිදු විය: ' + (e?.message || 'Error'),
      });
    }
    setTimeout(() => setActionNotice(null), 5000);
  };

  // Permanently delete single bill from trash
  const handlePermanentDelete = async (billId: string) => {
    const updated = permanentlyDeleteBill(billId, effectivePhone);
    setDeletedBills(updated);
    await permanentDeleteBillOnServer(billId, effectivePhone);
    setActionNotice({
      type: 'success',
      text: 'බිල්පත කුණු කූඩයෙන් ස්ථිරවම මකා දමන ලදී.',
    });
    setTimeout(() => setActionNotice(null), 4000);
  };

  // Empty trash
  const handleEmptyTrash = async () => {
    setIsEmptyTrashModalOpen(false);
    clearAllDeletedBills(effectivePhone);
    setDeletedBills([]);
    await permanentDeleteBillOnServer('all', effectivePhone);
    setActionNotice({
      type: 'success',
      text: 'කුණු කූඩය සම්පූර්ණයෙන්ම හිස් කරන ලදී.',
    });
    setTimeout(() => setActionNotice(null), 4000);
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

  // Calculations for credit vs paid tabs (strictly phone-isolated, ignoring test bills)
  const nonTestBills = useMemo(() => {
    const currentStoreSettings = loadStoreSettings(effectivePhone);
    const storeDisplayDigits = cleanPhoneDigits(currentStoreSettings?.displayPhone);
    const storeOwnDigits = cleanPhoneDigits(currentStoreSettings?.phone);
    return bills.filter((b) => {
      if (!b || isTestBill(b)) return false;
      const bPhone = cleanPhoneDigits((b as any).storePhone || b.storeSettings?.phone);
      const matchesOwnStore =
        !bPhone ||
        getEffectiveStorePhone(bPhone) === getEffectiveStorePhone(effectivePhone) ||
        (storeDisplayDigits && bPhone === storeDisplayDigits) ||
        (storeOwnDigits && bPhone === storeOwnDigits);
      return matchesOwnStore;
    });
  }, [bills, effectivePhone]);
  const totalCreditBills = nonTestBills.filter((b) => b.paymentMethod === 'credit');
  const unpaidCreditBills = totalCreditBills.filter((b) => !b.isCreditSettled);
  const settledCreditBills = totalCreditBills.filter((b) => b.isCreditSettled);
  const totalCreditDue = unpaidCreditBills.reduce((acc, b) => acc + b.grandTotal, 0);
  const totalCreditSettled = settledCreditBills.reduce((acc, b) => acc + b.grandTotal, 0);
  const totalPaidBills = nonTestBills.filter((b) => b.paymentMethod !== 'credit');
  const uniqueCreditCustomers = new Set(
    totalCreditBills.map((b) => b.customerPhone || b.customerName).filter(Boolean)
  ).size;

  // Filter bills & ensure latest bill is ALWAYS at the top (chronological descending)
  const filteredBills = sortBillsDescending(
    nonTestBills.filter((b) => {
      // Tab filter
      if (activeTab === 'credit' && b.paymentMethod !== 'credit') return false;
      if (activeTab === 'paid' && b.paymentMethod === 'credit') return false;

      const q = searchQuery.toLowerCase().trim();
      const billItems = Array.isArray(b.items) ? b.items : [];
      const matchesQuery =
        !q ||
        String(b.invoiceNumber || '').toLowerCase().includes(q) ||
        (b.customerName && String(b.customerName).toLowerCase().includes(q)) ||
        (b.customerPhone && String(b.customerPhone).includes(q)) ||
        (b.customerAddress && String(b.customerAddress).toLowerCase().includes(q)) ||
        billItems.some(
          (i) =>
            String(i?.item?.nameSinhala || '').toLowerCase().includes(q) ||
            String(i?.item?.nameEnglish || '').toLowerCase().includes(q) ||
            String(i?.item?.barcode || '').includes(q)
        );

      const matchesDate =
        !selectedDate ||
        normalizeDateOnly(b.date) === normalizeDateOnly(selectedDate);
      return matchesQuery && matchesDate;
    })
  );

  // Filter for deleted bills tab (independent of main sales history selectedDate)
  const filteredDeletedBills = useMemo(() => {
    return deletedBills.filter((b) => {
      const q = searchQuery.toLowerCase().trim();
      const billItems = Array.isArray(b.items) ? b.items : [];
      const matchesQuery =
        !q ||
        String(b.invoiceNumber || '').toLowerCase().includes(q) ||
        (b.customerName && String(b.customerName).toLowerCase().includes(q)) ||
        (b.customerPhone && String(b.customerPhone).includes(q)) ||
        (b.deletedReason && String(b.deletedReason).toLowerCase().includes(q)) ||
        billItems.some(
          (i) =>
            String(i?.item?.nameSinhala || '').toLowerCase().includes(q) ||
            String(i?.item?.nameEnglish || '').toLowerCase().includes(q) ||
            String(i?.item?.barcode || '').includes(q)
        );

      const matchesDate =
        !deletedDateFilter ||
        normalizeDateOnly(b.date) === normalizeDateOnly(deletedDateFilter) ||
        (b.deletedAt && normalizeDateOnly(b.deletedAt) === normalizeDateOnly(deletedDateFilter));
      return matchesQuery && matchesDate;
    });
  }, [deletedBills, searchQuery, deletedDateFilter]);

  // Date helpers (Sri Lanka Time)
  const todayStr = getSriLankaDateTime().dateStr;
  const effectiveDrawerDate = selectedDate || todayStr;

  // Extract distinct dates from bills for quick date selector
  const availableDates = React.useMemo(() => {
    const set = new Set<string>();
    bills.forEach((b) => {
      const d = normalizeDateOnly(b.date);
      if (d) set.add(d);
    });
    // Also include today if not in set
    if (todayStr) set.add(todayStr);
    return Array.from(set).sort().reverse();
  }, [bills, todayStr]);

  const [, setDrawerRefreshTick] = useState(0);
  useEffect(() => {
    const refresh = () => setDrawerRefreshTick((n) => n + 1);
    window.addEventListener('sahanya_expenses_updated', refresh);
    window.addEventListener('sahanya_payrolls_updated', refresh);
    return () => {
      window.removeEventListener('sahanya_expenses_updated', refresh);
      window.removeEventListener('sahanya_payrolls_updated', refresh);
    };
  }, []);

  // Calculate Cashier Drawer Cash Summary (Physical cash required in register)
  const drawerSummary = getCashierDrawerSummary(bills, effectiveDrawerDate);

  // Calculate stats
  const totalSalesRevenue = filteredBills.reduce((acc, b) => acc + b.grandTotal, 0);

  // User rule: credit bills do NOT contribute to daily profit until settled.
  // When a credit bill is settled, its profit is realized on the settled date.
  const totalProfit = selectedDate
    ? calculateDateProfit(bills, selectedDate)
    : filteredBills
        .filter((b) => getProfitRealizationDate(b) !== null)
        .reduce((acc, b) => acc + getBillRawProfit(b), 0);

  const averageBillValue = filteredBills.length > 0 ? totalSalesRevenue / filteredBills.length : 0;

  // Toggle for 7-day revenue trend chart visibility
  const [showRevenueChart, setShowRevenueChart] = useState(true);

  // Daily revenue trend over the last 7 days (Sri Lanka Standard Time based)
  const last7DaysData = useMemo(() => {
    const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayNamesSi = ['ඉරිදා', 'සඳුදා', 'අඟහ', 'බදාදා', 'බ්‍රහස්', 'සිකු', 'සෙන'];

    const result: Array<{
      dateStr: string;
      shortLabel: string;
      fullLabel: string;
      dayName: string;
      revenue: number;
      cashSales: number;
      creditSales: number;
      profit: number;
      billsCount: number;
    }> = [];

    // Parse today in SL time
    const slToday = getSriLankaDateTime();
    const todayParts = (slToday.dateStr || '').split('-');
    const baseYear = todayParts.length === 3 ? Number(todayParts[0]) : new Date().getFullYear();
    const baseMonth = todayParts.length === 3 ? Number(todayParts[1]) - 1 : new Date().getMonth();
    const baseDay = todayParts.length === 3 ? Number(todayParts[2]) : new Date().getDate();
    const baseDate = new Date(baseYear, baseMonth, baseDay);

    for (let i = 6; i >= 0; i--) {
      const d = new Date(baseDate);
      d.setDate(baseDate.getDate() - i);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const targetDate = `${yyyy}-${mm}-${dd}`;
      const dayIdx = d.getDay();

      let dayTotal = 0;
      let dayCash = 0;
      let dayCredit = 0;
      let dayProfit = 0;
      let dayCount = 0;

      bills.forEach((b) => {
        const bDate = normalizeDateOnly(b.date);
        if (bDate === targetDate) {
          const grand = Number(b.grandTotal) || 0;
          dayTotal += grand;
          dayCount += 1;
          dayProfit += getBillRawProfit(b);
          if (b.paymentMethod === 'credit') {
            dayCredit += grand;
          } else {
            dayCash += grand;
          }
        }
      });

      const dayLabel = i === 0 ? 'අද (Today)' : i === 1 ? 'ඊයේ' : `${dayNamesEn[dayIdx]} ${mm}/${dd}`;

      result.push({
        dateStr: targetDate,
        shortLabel: dayLabel,
        fullLabel: `${targetDate} (${dayNamesSi[dayIdx]})`,
        dayName: dayNamesEn[dayIdx],
        revenue: Math.round(dayTotal * 100) / 100,
        cashSales: Math.round(dayCash * 100) / 100,
        creditSales: Math.round(dayCredit * 100) / 100,
        profit: Math.round(dayProfit * 100) / 100,
        billsCount: dayCount,
      });
    }

    return result;
  }, [bills]);

  const total7DayRevenue = useMemo(() => {
    return last7DaysData.reduce((acc, d) => acc + d.revenue, 0);
  }, [last7DaysData]);

  const avgDailyRevenue = useMemo(() => {
    return Math.round(total7DayRevenue / 7);
  }, [total7DayRevenue]);

  const peakDay = useMemo(() => {
    return last7DaysData.reduce((max, d) => (d.revenue > max.revenue ? d : max), last7DaysData[0]);
  }, [last7DaysData]);

  // Toggle credit settlement
  const handleToggleCreditSettled = (bill: Bill, isSettled: boolean) => {
    const updated = settleBillCredit(bill.id, isSettled);
    if (setBills) {
      setBills(updated);
    }
    setActionNotice({
      type: 'success',
      text: isSettled
        ? `✓ බිල්පත් අංක ${bill.invoiceNumber} හි ණය මුදල (Rs. ${formatLKR(bill.grandTotal)}) පියවූ බව සටහන් කරන ලදී!`
        : `බිල්පත් අංක ${bill.invoiceNumber} නැවත නොගෙවූ ණය ලෙස සටහන් කරන ලදී!`,
    });
    setTimeout(() => setActionNotice(null), 4000);
  };

  // WhatsApp Credit Reminder
  const handleWhatsAppReminder = (bill: Bill) => {
    const rawPhone = (bill.customerPhone || '').replace(/[^0-9]/g, '');
    const phone = rawPhone.startsWith('0') ? '94' + rawPhone.substring(1) : rawPhone;
    const storeSettings = loadStoreSettings();
    const store = storeSettings?.storeNameSinhala || storeSettings?.storeName || 'OD MART';
    const storePhone = storeSettings?.displayPhone || storeSettings?.phone || '0761402409';
    const totalDue = bill.totalCreditAfterBill || bill.grandTotal;
    const msg = `හෙලෝ ${bill.customerName || 'පාරිභෝගික මහතා/මිය'}, ${store} වෙතින්.\nඔබගේ බිල්පත් අංක: ${bill.invoiceNumber} හි ණය මුදල: Rs. ${formatLKR(bill.grandTotal)} වේ.\nඔබගේ මුළු ණය ශේෂය: Rs. ${formatLKR(totalDue)} වේ.\nකරුණාකර හැකි ඉක්මනින් ගෙවීමට කටයුතු කරන්න. ස්තූතියි!\n(${store} - ${storePhone})`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  // Handle single bill deletion with stock restoration
  const handleConfirmDeleteBill = () => {
    if (!deletingBill) return;

    const invoiceNo = deletingBill.invoiceNumber;
    let updatedItemsToSend: Item[] | undefined = undefined;

    // 1. Optionally restore stock
    if (deleteRestoreStock) {
      const propItems = (items || []).filter((it) => isItemBelongingToStore(it, effectivePhone));
      const currentItems = propItems.length > 0 ? [...propItems] : loadItems(effectivePhone);
      const updatedItems = currentItems.map((invItem) => {
        const matchingCartItem = deletingBill.items.find(
          (ci) => ci.item.id === invItem.id || ci.item.barcode === invItem.barcode
        );
        if (matchingCartItem) {
          return {
            ...invItem,
            stockQuantity: Number(((Number(invItem.stockQuantity) || 0) + Number(matchingCartItem.quantity)).toFixed(3)),
            storePhone: effectivePhone,
            updatedAt: new Date().toISOString(),
          };
        }
        return invItem;
      });

      saveItems(updatedItems, effectivePhone);
      if (setItems) {
        setItems(updatedItems);
      }
      updatedItemsToSend = updatedItems;
    }

    // 2. Remove bill from list permanently (locally and on server)
    const billIdToDelete = deletingBill.id;
    const { bills: updatedBills, deletedBills: updatedDeleted } = deleteBillLocally(billIdToDelete, false, effectivePhone);
    if (setBills) {
      setBills(updatedBills);
    }
    setDeletedBills(updatedDeleted || loadDeletedBills(effectivePhone));
    // Delete immediately on backend server with restored stock so background sync immediately updates all devices!
    deleteBillOnServer(billIdToDelete, false, updatedItemsToSend, effectivePhone).catch(() => {});

    setDeletingBill(null);
    setActionNotice({
      type: 'success',
      text: `බිල්පත් අංක ${invoiceNo} සාර්ථකව මකා දමන ලදී${
        deleteRestoreStock ? ' (තොග ප්‍රමාණයන් නැවත තොගයට එකතු කරන ලදී)' : ''
      }.`,
    });
    setTimeout(() => setActionNotice(null), 4000);
  };

  // Open Edit Bill Modal
  const handleOpenEditBill = (bill: Bill) => {
    setEditingBill(bill);
    setEditCustomerName(bill.customerName || '');
    setEditCustomerPhone(bill.customerPhone || '');
    setEditPaymentMethod(bill.paymentMethod || 'cash');
    setEditNotes(bill.notes || '');
    setEditDiscount(bill.discountTotal || 0);
  };

  // Save Edited Bill & instantly sync across all devices
  const handleSaveEditedBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill) return;

    const subtotal = editingBill.subtotal || editingBill.items.reduce((s, it) => s + it.total, 0);
    const newDiscount = Math.max(0, Number(editDiscount) || 0);
    const newGrandTotal = Math.max(0, subtotal - newDiscount);

    const updated: Bill = {
      ...editingBill,
      customerName: editCustomerName.trim(),
      customerPhone: editCustomerPhone.trim(),
      paymentMethod: editPaymentMethod,
      notes: editNotes.trim(),
      discountTotal: newDiscount,
      grandTotal: newGrandTotal,
    };

    const activePhone = effectivePhone;
    const updatedBills = bills.map((b) => (b.id === updated.id ? updated : b));
    saveBills(updatedBills, activePhone);
    if (setBills) {
      setBills(updatedBills);
    }

    // Instant server push & SSE broadcast to all logged in devices
    saveBillInstantly(updated, undefined, activePhone).catch(() => {});
    syncWithServer(activePhone).catch(() => {});

    setEditingBill(null);
    setActionNotice({
      type: 'success',
      text: `✓ බිල්පත් අංක ${updated.invoiceNumber} සාර්ථකව සංස්කරණය විය. සියලුම උපාංගවල යාවත්කාලීන විය!`,
    });
    setTimeout(() => setActionNotice(null), 4000);
  };

  // Handle Clear All Bills
  const handleConfirmClearAllBills = () => {
    clearAllBillsLocally(effectivePhone);
    if (setBills) {
      setBills([]);
    }
    setDeletedBills(loadDeletedBills(effectivePhone));
    deleteBillOnServer(undefined, true, undefined, effectivePhone).catch(() => {});
    setIsClearAllModalOpen(false);
    setActionNotice({
      type: 'success',
      text: 'සියලුම විකුණුම් බිල්පත් ඉතිහාසය සාර්ථකව මකා දමන ලදී (All sales history cleared).',
    });
    setTimeout(() => setActionNotice(null), 4000);
  };

  // Export to CSV
  const handleExportCSV = () => {
    if (bills.length === 0) {
      alert('අපනයනය කිරීමට බිල්පත් නොමැත (No bills to export)');
      return;
    }

    const headers = [
      'Invoice Number',
      'Date',
      'Time',
      'Items Count',
      'Subtotal',
      'Discount',
      'Grand Total',
      'Profit',
      'Payment Method',
      'Customer Name',
      'Customer Phone',
    ];

    const rows = bills.map((b) => [
      `"${b.invoiceNumber}"`,
      `"${b.date}"`,
      `"${b.time}"`,
      b.items.length,
      b.subtotal.toFixed(2),
      b.discountTotal.toFixed(2),
      b.grandTotal.toFixed(2),
      (b.profit || 0).toFixed(2),
      `"${b.paymentMethod}"`,
      `"${b.customerName || ''}"`,
      `"${b.customerPhone || ''}"`,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `sahanya_sales_invoices_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="p-2.5 sm:p-4 max-w-[1680px] mx-auto flex flex-col gap-3">
      {/* TABS & ACTIONS HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {onBackToPos && (
            <button
              type="button"
              id="history-back-to-pos-btn"
              onClick={onBackToPos}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{backLabel || 'ආපසු POS'}</span>
            </button>
          )}
          {/* Navigation Tabs */}
          <div className="flex items-center gap-1.5 p-1 bg-slate-900 border border-slate-800 rounded-xl flex-wrap">
          <button
            onClick={() => setActiveTab('all')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'all'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>සියලු බිල්පත් (All)</span>
            <span className="px-1.5 py-0.2 rounded-full bg-slate-700 text-slate-300 text-[10px]">
              {bills.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('credit')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'credit'
                ? 'bg-amber-950 border border-amber-600/70 text-amber-300 shadow-sm'
                : 'text-amber-400/80 hover:text-amber-300'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>ණය බිල්පත් (Credit / Due)</span>
            <span className="px-1.5 py-0.2 rounded-full bg-amber-900/80 text-amber-200 text-[10px] font-bold">
              {totalCreditBills.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('paid')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'paid'
                ? 'bg-emerald-950 border border-emerald-600/70 text-emerald-300 shadow-sm'
                : 'text-emerald-400/80 hover:text-emerald-300'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>ගෙවූ බිල්පත් (Paid)</span>
            <span className="px-1.5 py-0.2 rounded-full bg-emerald-900/80 text-emerald-200 text-[10px]">
              {totalPaidBills.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('profit')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'profit'
                ? 'bg-purple-950 border border-purple-500/80 text-purple-200 shadow-sm'
                : 'text-purple-400/90 hover:text-purple-300'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-purple-400" />
            <span>ලාභ / අලාභ (Profit & Loss)</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('deleted');
              setDeletedBills(loadDeletedBills(effectivePhone));
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'deleted'
                ? 'bg-rose-950 border border-rose-500/80 text-rose-200 shadow-sm'
                : 'text-rose-400/90 hover:text-rose-300'
            }`}
          >
            <ArchiveRestore className="w-3.5 h-3.5 text-rose-400" />
            <span>ඉවත්කළ බිල්පත් (Deleted)</span>
            {deletedBills.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-900/80 text-rose-200 text-[10px] font-bold">
                {deletedBills.length}
              </span>
            )}
          </button>
          </div>
        </div>
      </div>

      {activeTab === 'profit' ? (
        <ProfitLossReport
          bills={bills}
          items={items}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
        />
      ) : activeTab === 'deleted' ? (
        <div className="flex flex-col gap-4 animate-fadeIn">
          {/* Deleted Bills Banner */}
          <div className="bg-rose-950/40 border border-rose-600/50 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-lg">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
                <ArchiveRestore className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-rose-100">
                    ඉවත්කළ බිල්පත් ලේඛනාගාරය (Deleted Bills Trash)
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-rose-900/80 border border-rose-700/60 text-rose-200 text-xs font-mono font-bold">
                    {deletedBills.length} Bills
                  </span>
                </div>
                <p className="text-xs text-rose-300/80 mt-1 max-w-2xl leading-relaxed">
                  මකා දැමූ හෝ පිරිසිදු කරන ලද බිල්පත් මෙහි සුරක්ෂිතව පවතී. අවශ්‍ය නම් ඕනෑම බිල්පතක් නැවත සක්‍රීය විකුණුම් බිල්පත් (Active Sales Bills) වෙත ක්ෂණිකව එකතු කරගත හැක (Restore to Sales).
                </p>
              </div>
            </div>

            {/* Bulk Action Buttons */}
            <div className="flex items-center gap-2 shrink-0">
              {deletedBills.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsRestoreAllModalOpen(true)}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-2 rounded-xl flex items-center gap-1.5 shadow-md shadow-emerald-950 transition-colors cursor-pointer"
                    title="සියලු ඉවත් කළ බිල්පත් නැවත විකුණුම් බිල්පත් ලැයිස්තුවට එකතු කරන්න"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>සියල්ල එකතු කරන්න (Restore All)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsEmptyTrashModalOpen(true)}
                    className="bg-rose-900/60 hover:bg-rose-800 text-rose-200 text-xs font-semibold px-3 py-2 rounded-xl border border-rose-700/70 flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="කුණු කූඩය සම්පූර්ණයෙන්ම හිස් කරන්න (ස්ථිරවම මකා දැමීම)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>කුණු කූඩය හිස් කරන්න</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-slate-900 p-3.5 rounded-xl border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-slate-400 block font-medium">මුළු ඉවත් කළ බිල්පත්</span>
                <span className="text-xl font-bold font-mono text-slate-100">{deletedBills.length}</span>
              </div>
              <div className="w-9 h-9 rounded-lg bg-slate-800 flex items-center justify-center text-slate-400">
                <ArchiveRestore className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-slate-900 p-3.5 rounded-xl border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-slate-400 block font-medium">ඉවත් කළ බිල්පත්වල මුළු වටිනාකම</span>
                <span className="text-xl font-bold font-mono text-rose-300">
                  Rs. {formatLKR(deletedBills.reduce((acc, b) => acc + (b.grandTotal || 0), 0))}
                </span>
              </div>
              <div className="w-9 h-9 rounded-lg bg-rose-500/10 flex items-center justify-center text-rose-400">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-slate-900 p-3.5 rounded-xl border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-slate-400 block font-medium">පෙරූ බිල්පත් ගණන (Filtered)</span>
                <span className="text-xl font-bold font-mono text-emerald-400">{filteredDeletedBills.length}</span>
              </div>
              <div className="w-9 h-9 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Search bar & Date Filter specifically for Deleted Bills */}
          <div className="flex flex-col sm:flex-row gap-2 items-center justify-between bg-slate-900 p-3 rounded-xl border border-slate-800">
            <div className="flex flex-col sm:flex-row items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="ඉවත්කළ බිල්පත් සොයන්න (Invoice, Customer, Reason)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500/50"
                />
              </div>

              {/* Date Filter for Deleted Bills */}
              <div className="flex items-center gap-1.5 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800 w-full sm:w-auto">
                <Calendar className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <input
                  type="date"
                  value={deletedDateFilter}
                  onChange={(e) => setDeletedDateFilter(e.target.value)}
                  title="ඉවත් කළ දිනය අනුව පෙරන්න"
                  className="bg-transparent text-slate-100 text-xs focus:outline-none cursor-pointer"
                />
                {deletedDateFilter && (
                  <button
                    type="button"
                    onClick={() => setDeletedDateFilter('')}
                    className="text-[11px] text-rose-400 hover:text-rose-200 ml-1 cursor-pointer font-bold whitespace-nowrap"
                    title="සියලු දින බලන්න"
                  >
                    සියල්ල
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              {(searchQuery || deletedDateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDeletedDateFilter('');
                  }}
                  className="text-xs text-rose-400 hover:text-rose-200 cursor-pointer"
                >
                  පෙරහන් ඉවත් කරන්න (Clear Filters)
                </button>
              )}
            </div>
          </div>

          {/* Deleted Bills Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950/80 text-[11px] text-slate-400 uppercase font-bold border-b border-slate-800">
                  <tr>
                    <th className="px-3 py-3 w-10 text-center">#</th>
                    <th className="px-3 py-3">බිල්පත් අංකය</th>
                    <th className="px-3 py-3">සාදන ලද දිනය / වෙලාව</th>
                    <th className="px-3 py-3">ඉවත් කළ දිනය / හේතුව</th>
                    <th className="px-3 py-3">පාරිභෝගිකයා</th>
                    <th className="px-3 py-3 text-center">භාණ්ඩ</th>
                    <th className="px-3 py-3 text-center">ගෙවීම් ක්‍රමය</th>
                    <th className="px-3 py-3 text-right">මුළු මුදල</th>
                    <th className="px-3 py-3 text-right">ලාභය</th>
                    <th className="px-3 py-3 text-center">ක්‍රියාකාරකම්</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {filteredDeletedBills.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="text-center py-12 font-sans">
                        <div className="flex flex-col items-center justify-center text-slate-500 gap-2">
                          <ArchiveRestore className="w-10 h-10 text-slate-600" />
                          <p className="text-sm font-semibold text-slate-300">
                            {deletedBills.length === 0
                              ? 'ඉවත් කළ බිල්පත් කිසිවක් නැත (No Deleted Bills)'
                              : 'සොයන ලද නිර්ණායකවලට අදාළ ඉවත් කළ බිල්පත් හමු නොවීය'}
                          </p>
                          <p className="text-xs text-slate-500">
                            {deletedBills.length === 0
                              ? 'මකා දමන බිල්පත් මෙම ලේඛනාගාරයේ තැන්පත් වන අතර ඕනෑම වේලාවක නැවත ලබා ගත හැක.'
                              : 'කරුණාකර වෙනත් සෙවුම් පදයක් හෝ දිනයක් තෝරා බලන්න.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredDeletedBills.map((dbill, index) => {
                      const isCredit = dbill.paymentMethod === 'credit';
                      const profitVal = dbill.profit ?? Math.max(0, (dbill.grandTotal || 0) - (dbill.totalCost || 0));
                      const deletedDateFormatted = dbill.deletedAt
                        ? new Date(dbill.deletedAt).toLocaleString('en-GB', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })
                        : '—';

                      return (
                        <tr
                          key={dbill.id || index}
                          className="hover:bg-slate-800/40 transition-colors border-b border-slate-800/40"
                        >
                          <td className="px-3 py-2.5 text-center text-slate-500 text-[11px] font-sans">
                            {index + 1}
                          </td>

                          {/* Invoice Number */}
                          <td className="px-3 py-2.5 font-bold text-rose-300">
                            <div className="flex items-center gap-1.5">
                              <Receipt className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              <span>{dbill.invoiceNumber}</span>
                            </div>
                          </td>

                          {/* Original Date / Time */}
                          <td className="px-3 py-2.5 text-slate-400 text-[11px]">
                            <div>{dbill.date}</div>
                            <div className="text-[10px] text-slate-500">{dbill.time}</div>
                          </td>

                          {/* Deleted At & Reason */}
                          <td className="px-3 py-2.5 text-[11px] font-sans">
                            <div className="text-rose-300/90 font-mono text-[10px]">{deletedDateFormatted}</div>
                            <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] bg-rose-950/70 border border-rose-800/50 text-rose-300">
                              {dbill.deletedReason || 'User Deleted'}
                            </span>
                          </td>

                          {/* Customer */}
                          <td className="px-3 py-2.5 font-sans">
                            {dbill.customerName ? (
                              <div>
                                <div className="text-slate-200 font-medium text-xs">
                                  {dbill.customerName}
                                </div>
                                {dbill.customerPhone && (
                                  <div className="text-[10px] text-slate-500 font-mono">
                                    {dbill.customerPhone}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-500 text-xs">Walk-in</span>
                            )}
                          </td>

                          {/* Items Count */}
                          <td className="px-3 py-2.5 text-center font-sans">
                            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-xs font-semibold">
                              {dbill.items?.length || 0}
                            </span>
                          </td>

                          {/* Payment Method */}
                          <td className="px-3 py-2.5 text-center font-sans">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isCredit
                                  ? 'bg-amber-950 text-amber-300 border border-amber-700/60'
                                  : dbill.paymentMethod === 'card'
                                  ? 'bg-blue-950 text-blue-300 border border-blue-700/60'
                                  : 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                              }`}
                            >
                              {dbill.paymentMethod === 'card' ? 'LankaQR' : dbill.paymentMethod}
                            </span>
                          </td>

                          {/* Grand Total */}
                          <td className="px-3 py-2.5 text-right font-bold text-slate-100 text-xs">
                            Rs. {formatLKR(dbill.grandTotal)}
                          </td>

                          {/* Profit */}
                          <td className="px-3 py-2.5 text-right font-medium text-xs text-purple-300">
                            Rs. {formatLKR(profitVal)}
                          </td>

                          {/* Actions */}
                          <td className="px-3 py-2.5 text-center font-sans">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* Restore Button */}
                              <button
                                type="button"
                                onClick={() => {
                                  setRestoringBill(dbill);
                                  setRestoreDeductStock(true);
                                }}
                                className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 shadow-sm transition-colors cursor-pointer"
                                title="මෙම බිල්පත නැවත විකුණුම් බිල්පත් වෙත එක් කරන්න (Restore to Sales Bills)"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>යළි එකතු කරන්න</span>
                              </button>

                              {/* View Receipt */}
                              <button
                                type="button"
                                onClick={() => setSelectedBill(dbill)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-sky-600 text-slate-300 hover:text-white transition-colors cursor-pointer"
                                title="බිල්පත බලන්න (View Receipt)"
                              >
                                <Eye className="w-3.5 h-3.5 text-sky-400 hover:text-white" />
                              </button>

                              {/* Permanent Delete */}
                              <button
                                type="button"
                                onClick={() => handlePermanentDelete(dbill.id)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                title="ස්ථිරවම මකන්න (Permanently Delete from Trash)"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-400 hover:text-white" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer summary bar */}
            <div className="bg-slate-950/90 border-t border-slate-800 px-4 py-2.5 flex items-center justify-between text-xs text-slate-400">
              <span className="font-medium">
                ඉවත් කළ බිල්පත්: <strong className="text-rose-300 font-mono">{filteredDeletedBills.length}</strong> / {deletedBills.length}
              </span>
              <span className="text-[11px] text-slate-500 hidden sm:inline">
                💡 'යළි එකතු කරන්න' ක්ලික් කිරීමෙන් බිල්පත නැවත විකුණුම් ලැයිස්තුවට හා Server වෙත සමමුහුර්ත වේ.
              </span>
            </div>
          </div>
        </div>
      ) : activeTab === 'credit' && creditSubView === 'cards' ? (
        <div className="flex flex-col gap-3 animate-fadeIn">
          {/* Credit SubView Switcher */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setCreditSubView('cards')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  creditSubView === 'cards'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>ණයකරුවන්ගේ කාඩ්පත් (Customer Cards)</span>
                <span className="px-1.5 py-0.2 rounded-full bg-amber-900/80 text-amber-200 text-[10px] font-bold">
                  {uniqueCreditCustomers || totalCreditBills.length}
                </span>
              </button>
              <button
                onClick={() => setCreditSubView('table')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  creditSubView === 'table'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>සියලු ණය බිල්පත් ලැයිස්තුව (Bills Table)</span>
                <span className="px-1.5 py-0.2 rounded-full bg-slate-700 text-slate-300 text-[10px]">
                  {totalCreditBills.length}
                </span>
              </button>
            </div>

            <div className="text-xs text-amber-300/90 bg-amber-950/50 border border-amber-600/50 px-3 py-1.5 rounded-xl font-medium flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              <span>අයවිය යුතු මුළු ණය මුදල:</span>
              <strong className="text-amber-100 font-mono font-bold text-sm">
                Rs. {formatLKR(totalCreditDue)}
              </strong>
            </div>
          </div>

          <CreditCustomerCards
            bills={bills}
            setBills={setBills}
            onViewBill={(b) => setSelectedBill(b)}
            onWhatsAppReminder={handleWhatsAppReminder}
          />
        </div>
      ) : (
        <>
          {/* Credit SubView Switcher when table is selected */}
          {activeTab === 'credit' && (
            <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
              <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                <button
                  onClick={() => setCreditSubView('cards')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>ණයකරුවන්ගේ කාඩ්පත් (Customer Cards)</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400 text-[10px]">
                    {uniqueCreditCustomers || totalCreditBills.length}
                  </span>
                </button>
                <button
                  onClick={() => setCreditSubView('table')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white shadow-sm cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>සියලු ණය බිල්පත් ලැයිස්තුව (Bills Table)</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-900/80 text-amber-200 text-[10px] font-bold">
                    {totalCreditBills.length}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* CREDIT DUE BANNER (When Credit Tab is selected) */}
          {activeTab === 'credit' && (
        <div className="bg-amber-950/40 border border-amber-600/50 rounded-xl p-2.5 sm:p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-amber-200">
                නොගෙවූ ණය බිල්පත් ලැයිස්තුව (Customer Credit Ledger)
              </h4>
              <p className="text-[11px] text-amber-300/80">
                පාරිභෝගිකයින්ගෙන් අයවීමට ඇති මුළු ණය මුදල: <strong className="text-amber-100 font-mono font-bold">Rs. {formatLKR(totalCreditDue)}</strong>
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono text-amber-300 bg-amber-900/60 px-2 py-0.5 rounded-md border border-amber-700/50">
            {totalCreditBills.length} ණය බිල්පත්
          </span>
        </div>
      )}

      {/* Metric Cards - Compact Aesthetic */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {activeTab === 'credit' ? (
          <>
            <div className="bg-slate-900 border border-amber-900/50 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-amber-400/90 font-medium">අයවිය යුතු මුළු ණය</p>
                <h3 className="text-sm sm:text-lg font-bold text-amber-300 font-mono mt-0.5">
                  Rs. {formatLKR(totalCreditDue)}
                </h3>
              </div>
              <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
                <DollarSign className="w-3.5 h-3.5" />
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">ණය බිල්පත් ගණන</p>
                <h3 className="text-base sm:text-xl font-bold text-slate-100 mt-0.5">
                  {totalCreditBills.length}
                </h3>
              </div>
              <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
                <ShieldAlert className="w-3.5 h-3.5" />
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">සාමාන්‍ය ණය අගය</p>
                <h3 className="text-sm sm:text-base font-bold text-purple-400 font-mono mt-0.5">
                  Rs. {formatLKR(totalCreditBills.length ? totalCreditDue / totalCreditBills.length : 0)}
                </h3>
              </div>
              <div className="w-7 h-7 rounded-lg bg-purple-500/20 text-purple-400 flex items-center justify-center">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">ණය පාරිභෝගිකයින්</p>
                <h3 className="text-base sm:text-xl font-bold text-blue-400 mt-0.5">
                  {uniqueCreditCustomers || totalCreditBills.length}
                </h3>
              </div>
              <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center">
                <Users className="w-3.5 h-3.5" />
              </div>
            </div>
          </>
        ) : (
          <div className="col-span-2 md:col-span-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {/* 1. දවසේ Cashier එකේ තිබිය යුතු මුදල (Cash in Drawer) */}
            <div className="bg-gradient-to-br from-slate-900 to-emerald-950/60 border-2 border-emerald-500/60 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-lg shadow-black/40">
              <div>
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  <p className="text-[11px] text-emerald-300 font-bold">Cashier එකේ මුදල</p>
                </div>
                <h3 className="text-sm sm:text-base font-black text-emerald-400 font-mono mt-0.5">
                  Rs. {formatLKR(drawerSummary.totalCashInDrawer)}
                </h3>
                <span className="text-[9.5px] text-slate-400 block truncate">
                  {selectedDate ? `${selectedDate} දින` : 'අද දින'} භෞතික Cash
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
                <Banknote className="w-4 h-4" />
              </div>
            </div>

            {/* 2. මුළු විකුණුම් (Total Sales) */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">මුළු විකුණුම් (Sales)</p>
                <h3 className="text-sm sm:text-base font-bold text-slate-100 font-mono mt-0.5">
                  Rs. {formatLKR(totalSalesRevenue)}
                </h3>
                <span className="text-[9.5px] text-slate-500 block">සියලුම ගෙවීම් ක්‍රම</span>
              </div>
              <div className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center shrink-0">
                <DollarSign className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* 3. ඇස්තමේන්තු ශුද්ධ ලාභය (Net Realized Profit) */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-blue-300 font-medium">ශුද්ධ ලාභය (Profit)</p>
                <h3 className="text-sm sm:text-base font-bold text-blue-400 font-mono mt-0.5">
                  Rs. {formatLKR(totalProfit)}
                </h3>
                <span className="text-[9.5px] text-slate-400 block truncate" title="ණය පියවූ පසු එම දිනයේ ලාභයට එකතු වේ">
                  ණය පියවූ ලාභය ඇතුළුව
                </span>
              </div>
              <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* 4. නිකුත් කළ බිල්පත් ගණන */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">නිකුත් කළ බිල්පත්</p>
                <h3 className="text-sm sm:text-base font-bold text-slate-100 mt-0.5">
                  {filteredBills.length}
                </h3>
                <span className="text-[9.5px] text-slate-500 block">බිල්පත් ලැයිස්තුව</span>
              </div>
              <div className="w-7 h-7 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                <Receipt className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* 5. සාමාන්‍ය බිල (Avg Bill) */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex items-center justify-between shadow-sm col-span-2 sm:col-span-1">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">සාමාන්‍ය බිල (Avg)</p>
                <h3 className="text-sm sm:text-base font-bold text-purple-400 font-mono mt-0.5">
                  Rs. {formatLKR(averageBillValue)}
                </h3>
                <span className="text-[9.5px] text-slate-500 block">බිලක සාමාන්‍ය</span>
              </div>
              <div className="w-7 h-7 rounded-lg bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* DAILY REVENUE TREND LINE GRAPH (LAST 7 DAYS) */}
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950/40 border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-slate-100 text-sm sm:text-base">
                  පසුගිය දින 7 විකුණුම් ආදායම් ප්‍රවණතාව (Daily Revenue Trend)
                </h3>
                <span className="text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-700/60 px-2 py-0.5 rounded-full font-bold">
                  දින 7
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                පසුගිය දින 7 තුළ දෛනික විකුණුම් ආදායම හා ලාභ ප්‍රවණතාවය (Last 7 Days Sales Performance)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Desktop Summary Badges */}
            <div className="hidden sm:flex items-center gap-2 text-xs">
              <div className="bg-slate-900/90 border border-slate-800 px-2.5 py-1 rounded-lg">
                <span className="text-slate-400 text-[10px]">දින 7 මුළු: </span>
                <strong className="text-emerald-400 font-mono font-bold">Rs. {formatLKR(total7DayRevenue)}</strong>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 px-2.5 py-1 rounded-lg">
                <span className="text-slate-400 text-[10px]">දිනක සාමාන්‍ය: </span>
                <strong className="text-cyan-400 font-mono font-bold">Rs. {formatLKR(avgDailyRevenue)}</strong>
              </div>
              {peakDay && peakDay.revenue > 0 && (
                <div className="bg-slate-900/90 border border-slate-800 px-2.5 py-1 rounded-lg">
                  <span className="text-slate-400 text-[10px]">උපරිම: </span>
                  <strong className="text-amber-400 font-mono font-bold">{peakDay.shortLabel}</strong>
                </div>
              )}
            </div>

            <button
              onClick={() => setShowRevenueChart(!showRevenueChart)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title={showRevenueChart ? 'ප්‍රස්තාරය සඟවන්න' : 'ප්‍රස්තාරය පෙන්වන්න'}
            >
              {showRevenueChart ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Quick Stats */}
        <div className="flex sm:hidden items-center justify-between text-xs bg-slate-900/80 p-2 rounded-xl border border-slate-800">
          <div>
            <span className="text-slate-400 text-[10px]">දින 7 මුළු: </span>
            <strong className="text-emerald-400 font-mono font-bold text-xs">Rs. {formatLKR(total7DayRevenue)}</strong>
          </div>
          <div>
            <span className="text-slate-400 text-[10px]">දිනක සාමාන්‍ය: </span>
            <strong className="text-cyan-400 font-mono font-bold text-xs">Rs. {formatLKR(avgDailyRevenue)}</strong>
          </div>
        </div>

        {showRevenueChart && (
          <div className="w-full h-64 sm:h-72 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={last7DaysData} margin={{ top: 10, right: 15, left: -5, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.6} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  tickLine={{ stroke: '#475569' }}
                  axisLine={{ stroke: '#475569' }}
                />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  tickLine={{ stroke: '#475569' }}
                  axisLine={{ stroke: '#475569' }}
                  tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      return (
                        <div className="bg-slate-950 border border-slate-700/80 p-3 rounded-xl shadow-2xl text-xs flex flex-col gap-1.5 min-w-[210px]">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 font-bold text-slate-200">
                            <span className="flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                              <span>{data.fullLabel}</span>
                            </span>
                            <span className="bg-slate-800 text-slate-300 font-mono text-[10px] px-1.5 py-0.5 rounded">
                              {data.billsCount} බිල්පත්
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-medium">මුළු ආදායම:</span>
                            <strong className="text-emerald-400 font-mono font-bold text-sm">
                              Rs. {formatLKR(data.revenue)}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-cyan-400 font-medium">Cash විකුණුම්:</span>
                            <span className="text-cyan-200 font-mono font-semibold">
                              Rs. {formatLKR(data.cashSales)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-amber-400 font-medium">ණය විකුණුම්:</span>
                            <span className="text-amber-200 font-mono font-semibold">
                              Rs. {formatLKR(data.creditSales)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-900">
                            <span className="text-purple-400 font-medium">ශුද්ධ ලාභය:</span>
                            <span className="text-purple-300 font-mono font-semibold">
                              Rs. {formatLKR(data.profit)}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  wrapperStyle={{ paddingTop: '8px', fontSize: '11px' }}
                  iconType="circle"
                />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="මුළු ආදායම (Total Revenue)"
                  stroke="#10b981"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#10b981', strokeWidth: 2, stroke: '#064e3b' }}
                  activeDot={{ r: 6, fill: '#34d399', stroke: '#ffffff', strokeWidth: 2 }}
                />
                <Line
                  type="monotone"
                  dataKey="cashSales"
                  name="Cash විකුණුම්"
                  stroke="#06b6d4"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={{ r: 3, fill: '#06b6d4' }}
                />
                <Line
                  type="monotone"
                  dataKey="creditSales"
                  name="ණය විකුණුම්"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="3 3"
                  dot={{ r: 3, fill: '#f59e0b' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Action Notification */}
      {actionNotice && (
        <div
          className={`p-2.5 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2 animate-fadeIn ${
            actionNotice.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-300'
              : 'bg-rose-950/80 border-rose-500/60 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{actionNotice.text}</span>
          </div>
          <button onClick={() => setActionNotice(null)} className="text-slate-400 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* Toolbar & Filters */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 shadow-md flex flex-col md:flex-row gap-2.5 items-center justify-between">
        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full md:w-auto">
          {/* Search */}
          <div className="relative w-full sm:w-80">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="බිල්පත් අංකය, පාරිභෝගිකයා හෝ භාණ්ඩය..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 text-slate-100 text-xs pl-8 pr-3 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Date Filter */}
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            <div className="flex items-center gap-1 bg-slate-950 px-2 py-1 rounded-lg border border-slate-700">
              <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                title="කැමති ඕනෑම දිනයක් තෝරන්න"
                className="bg-transparent text-slate-100 text-xs focus:outline-none cursor-pointer"
              />
            </div>

            {/* Quick date chips */}
            <div className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5">
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className={`text-[11px] px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  !selectedDate
                    ? 'bg-emerald-600 text-white font-bold shadow-sm'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                සියල්ල
              </button>

              {availableDates.slice(0, 5).map((d) => {
                const isSelected = selectedDate === d;
                const isToday = d === todayStr;
                const label = isToday ? `අද (${d})` : d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDate(d)}
                    className={`text-[11px] px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap font-mono ${
                      isSelected
                        ? 'bg-emerald-600 text-white font-bold shadow-sm'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 font-mono">
          බිල්පත් {filteredBills.length} ක් හමු විය
        </div>
      </div>

      {/* Selected Date Notice Banner */}
      {selectedDate && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-xl p-2.5 flex items-center justify-between gap-3 text-xs text-emerald-200">
          <div className="flex items-center gap-2 flex-wrap">
            <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong>{selectedDate}</strong> දින නිකුත් වූ බිල්පත් <strong>{filteredBills.length}</strong> ක් පෙන්වයි.
            </span>
            <span className="text-slate-400 hidden sm:inline">|</span>
            <span className="text-emerald-300">
              එදින ආදායම: <strong>Rs. {formatLKR(totalSalesRevenue)}</strong>
            </span>
            <span className="text-slate-400 hidden sm:inline">|</span>
            <span className="text-emerald-300">
              ශුද්ධ ලාභය: <strong>Rs. {formatLKR(totalProfit)}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedDate('')}
            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-[11px] font-medium border border-slate-700 cursor-pointer shrink-0"
          >
            සියලු බිල්පත් පෙන්වන්න ✕
          </button>
        </div>
      )}

      {/* 💵 විකුණුම් බිල්පත් යටතේ දවසේ Cashier එකේ තිබිය යුතු මුදල (Cash in Drawer Reconciliation Bar) */}
      <div
        id="cashier-drawer-reconciliation-bar"
        className="bg-gradient-to-r from-emerald-950/70 via-slate-900 to-emerald-950/70 border-2 border-emerald-500/50 rounded-xl p-3 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-3 animate-fadeIn"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0 shadow-md shadow-emerald-950">
            <Banknote className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-200">
                {selectedDate
                  ? `${selectedDate} දින Cashier එකේ තිබිය යුතු මුදල:`
                  : `අද (${todayStr}) දින Cashier එකේ තිබිය යුතු මුදල:`}
              </span>
              <span className="text-[9.5px] px-2 py-0.2 rounded-full bg-emerald-900/90 text-emerald-300 border border-emerald-500/60 font-bold uppercase tracking-wider">
                භෞතික මුදල් (Cash in Drawer)
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-black font-mono text-emerald-400 tracking-tight mt-0.5">
              Rs. {formatLKR(drawerSummary.totalCashInDrawer)}
            </div>
          </div>
        </div>

        {/* Breakdown Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs w-full md:w-auto">
          {/* Cash Sales */}
          <div className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-emerald-800/60 text-slate-300 flex items-center gap-1.5 shadow-sm">
            <span className="text-slate-400 text-[11px]">💵 මුදල් විකුණුම්:</span>
            <strong className="text-emerald-300 font-mono font-bold text-xs">
              Rs. {formatLKR(drawerSummary.cashSalesTotal)}
            </strong>
            <span className="text-slate-500 text-[10px]">({drawerSummary.cashBillsCount} බිල්)</span>
          </div>

          {/* Cash from Credit Settlements */}
          <div className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-teal-800/60 text-slate-300 flex items-center gap-1.5 shadow-sm">
            <span className="text-slate-400 text-[11px]">🤝 ලැබුණු ණය පියවීම්:</span>
            <strong className="text-teal-300 font-mono font-bold text-xs">
              Rs. {formatLKR(drawerSummary.creditSettlementCash)}
            </strong>
          </div>

          {/* Cashier Cash Outflows (Salary / Advance paid from Cashier Drawer) */}
          {drawerSummary.cashierOutflowsTotal > 0 && (
            <div className="px-2.5 py-1 rounded-lg bg-rose-950/70 border border-rose-700/60 text-rose-200 flex items-center gap-1.5 shadow-sm">
              <span className="text-rose-300 text-[11px]">💸 Cashier ගෙවීම් (වැටුප්/Advance):</span>
              <strong className="text-rose-300 font-mono font-bold text-xs">
                -Rs. {formatLKR(drawerSummary.cashierOutflowsTotal)}
              </strong>
              <span className="text-rose-400 text-[10px]">({drawerSummary.cashierOutflowsCount})</span>
            </div>
          )}

          {/* Card Sales */}
          {drawerSummary.cardSalesTotal > 0 && (
            <div className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-blue-800/50 text-slate-400 flex items-center gap-1.5 shadow-sm">
              <span className="text-[11px]">💳 කාඩ්පත්:</span>
              <strong className="text-blue-300 font-mono font-semibold text-xs">
                Rs. {formatLKR(drawerSummary.cardSalesTotal)}
              </strong>
            </div>
          )}

          {/* Bank / Online */}
          {drawerSummary.onlineSalesTotal > 0 && (
            <div className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-indigo-800/50 text-slate-400 flex items-center gap-1.5 shadow-sm">
              <span className="text-[11px]">🌐 Online:</span>
              <strong className="text-indigo-300 font-mono font-semibold text-xs">
                Rs. {formatLKR(drawerSummary.onlineSalesTotal)}
              </strong>
            </div>
          )}

          {/* Pending Credit */}
          {drawerSummary.unpaidCreditSalesTotal > 0 && (
            <div className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-amber-800/50 text-slate-400 flex items-center gap-1.5 shadow-sm">
              <span className="text-[11px]">⏳ අයවිය යුතු ණය:</span>
              <strong className="text-amber-300 font-mono font-semibold text-xs">
                Rs. {formatLKR(drawerSummary.unpaidCreditSalesTotal)}
              </strong>
            </div>
          )}
        </div>
      </div>

      {/* Sales Invoices Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-lg flex flex-col">
        {/* Table scroll container - max-height keeps bottom horizontal scrollbar always visible on screen */}
        <div 
          ref={billsTableScrollRef}
          className="table-scroll-container overflow-x-auto overflow-y-auto max-h-[calc(100vh-230px)] min-h-[380px]"
        >
          <table className="w-full text-left text-xs text-slate-300 border-collapse min-w-[980px]">
            <thead className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800 sticky top-0 z-20 shadow-md">
              <tr>
                <th className="py-2.5 px-3">බිල්පත් අංකය</th>
                <th className="py-2.5 px-3">දිනය සහ වේලාව</th>
                <th className="py-2.5 px-3">පාරිභෝගිකයා</th>
                <th className="py-2.5 px-3">භාණ්ඩ වර්ග</th>
                <th className="py-2.5 px-3 text-right">වට්ටම්</th>
                <th className="py-2.5 px-3 text-right">මුළු මුදල</th>
                <th className="py-2.5 px-3 text-right">ලාභය</th>
                <th className="py-2.5 px-3 text-center">ගෙවීම් ක්‍රමය</th>
                <th className="py-2.5 px-3 text-center">ක්‍රියාකාරකම්</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredBills.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center">
                    <div className="max-w-md mx-auto flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400">
                        <Receipt className="w-6 h-6 text-slate-400" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-200">
                          {selectedDate
                            ? `${selectedDate} දිනට බිල්පත් හමු නොවීය`
                            : activeTab === 'credit'
                            ? 'ණය බිල්පත් කිසිවක් හමු නොවීය'
                            : 'බිල්පත් කිසිවක් හමු නොවීය'}
                        </h4>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                          {selectedDate ? (
                            'මෙම දිනය සඳහා බිල්පත් නොමැත. සියලුම දිනවල බිල්පත් බැලීමට පහත බොත්තම ඔබන්න.'
                          ) : (
                            'වෙනත් පරිගණකයකින් බිල්පත් නිකුත් කළේ නම්, එම පරිගණකයෙන්ද මෙම Link එක විවෘත කරන්න හෝ පහත "Sync බිල්පත්" ඔබන්න.'
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap justify-center mt-1">
                        {selectedDate && (
                          <button
                            type="button"
                            onClick={() => setSelectedDate('')}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                          >
                            සියලු දිනවල බිල්පත් පෙන්වන්න
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleSyncAllDevices}
                          disabled={isSyncingBills}
                          className="px-3 py-1.5 rounded-lg bg-blue-900/80 hover:bg-blue-800 border border-blue-600/70 text-blue-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 text-blue-400 ${isSyncingBills ? 'animate-spin' : ''}`} />
                          <span>{isSyncingBills ? 'සමමුහුර්ත වෙමින්...' : 'Sync / බිල්පත් නැවත ලබාගන්න'}</span>
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredBills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-slate-800/40 transition-colors">
                    {/* Invoice No */}
                    <td className="py-2 px-3">
                      <div className="font-mono font-bold text-emerald-400 flex items-center gap-1.5 flex-wrap">
                        <span>{bill.invoiceNumber}</span>
                        {(bill.terminalCode || (bill.invoiceNumber?.match(/-([A-Z0-9]+)-\d{4}$/) ? bill.invoiceNumber.match(/-([A-Z0-9]+)-\d{4}$/)![1] : null)) && (
                          <span
                            className="px-1.5 py-0.2 rounded text-[10px] bg-blue-950 border border-blue-600/70 text-blue-300 font-sans font-semibold"
                            title="බිල්පත නිකුත් කළ කවුන්ටරය / Device"
                          >
                            {bill.terminalCode || bill.invoiceNumber.match(/-([A-Z0-9]+)-\d{4}$/)![1]}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Date/Time */}
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-200">{bill.date}</div>
                      <div className="text-[10px] text-slate-500 font-mono">{bill.time}</div>
                    </td>

                    {/* Customer */}
                    <td className="py-2 px-3">
                      {bill.customerName || bill.customerPhone ? (
                        <div>
                          <div className="font-medium text-slate-200 flex items-center gap-1">
                            <span>{bill.customerName || 'නමක් නැත'}</span>
                          </div>
                          {bill.customerPhone && (
                            <div className="text-[10px] text-amber-400 font-mono flex items-center gap-1">
                              <Phone className="w-2.5 h-2.5" />
                              <span>{bill.customerPhone}</span>
                            </div>
                          )}
                          {bill.customerAddress && (
                            <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                              <MapPin className="w-2.5 h-2.5 text-slate-500" />
                              <span>{bill.customerAddress}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500 italic text-[11px]">සාමාන්‍ය පාරිභෝගික</span>
                      )}
                    </td>

                    {/* Items */}
                    <td className="py-2 px-3">
                      <span className="font-semibold text-slate-200">
                        {bill.items.length} භාණ්ඩ
                      </span>
                      <div className="text-[10px] text-slate-400 max-w-[180px] truncate">
                        {bill.items.map((i) => getLocalizedItemName(i.item, language)).join(', ')}
                      </div>
                    </td>

                    {/* Discount */}
                    <td className="py-2 px-3 text-right font-mono text-slate-400 text-[11px]">
                      {bill.discountTotal > 0 ? `-Rs. ${formatLKR(bill.discountTotal)}` : '-'}
                    </td>

                    {/* Grand Total */}
                    <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                      Rs. {formatLKR(bill.grandTotal)}
                    </td>

                    {/* Profit */}
                    <td className="py-2 px-3 text-right font-mono text-[11px]">
                      {bill.paymentMethod === 'credit' ? (
                        bill.isCreditSettled ? (
                          <div>
                            <span className="font-bold text-emerald-400">
                              Rs. {formatLKR(getBillRawProfit(bill))}
                            </span>
                            <span
                              className="block text-[9px] text-teal-300 font-sans font-normal"
                              title="ණය පියවූ දිනට ලාභය එකතු විය"
                            >
                              ✓ පියවූ ලාභය ({bill.settledAt ? bill.settledAt.split('T')[0] : bill.date})
                            </span>
                          </div>
                        ) : (
                          <div>
                            <span className="text-slate-500 line-through">
                              Rs. {formatLKR(getBillRawProfit(bill))}
                            </span>
                            <span
                              className="block text-[9.5px] text-amber-400 font-sans font-medium"
                              title="ණය පියවූ පසු එම දිනයේ ලාභයට ස්වයංක්‍රීයව එකතු වේ"
                            >
                              ණය (පියවූ පසු ලාභයට)
                            </span>
                          </div>
                        )
                      ) : (
                        <span className="font-semibold text-blue-400">
                          Rs. {formatLKR(getBillRawProfit(bill))}
                        </span>
                      )}
                    </td>

                    {/* Payment Method & Credit Settlement Status */}
                    <td className="py-2 px-3 text-center">
                      {bill.paymentMethod === 'credit' ? (
                        <div className="flex flex-col items-center gap-1">
                          {bill.isCreditSettled ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-600/70 text-[10px] font-bold">
                              ✓ ණය පියවා ඇත
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-amber-950/90 text-amber-300 border border-amber-600/70 text-[10px] font-bold">
                              ණය (නොගෙවූ)
                            </span>
                          )}
                          {(bill.previousCreditBalance || 0) > 0 && (
                            <span className="text-[9px] text-slate-400 font-mono">
                              පෙර: Rs. {formatLKR(bill.previousCreditBalance || 0)}
                            </span>
                          )}
                        </div>
                      ) : bill.paymentMethod === 'cash' ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-600/70 text-[10px] font-semibold">
                          මුදල් (Cash)
                        </span>
                      ) : bill.paymentMethod === 'card' ? (
                        <span className="px-2 py-0.5 rounded-full bg-blue-950/90 text-blue-300 border border-blue-600/70 text-[10px] font-semibold">
                          LankaQR
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[10px] font-semibold uppercase">
                          {bill.paymentMethod}
                        </span>
                      )}
                    </td>

                    {/* Actions: View, WhatsApp (for credit), Settle Credit & Delete */}
                    <td className="py-2 px-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => setSelectedBill(bill)}
                          className="px-2 py-1 rounded-md bg-slate-800 hover:bg-emerald-600 text-slate-200 hover:text-white flex items-center gap-1 transition-colors text-xs cursor-pointer"
                          title="View & Print Bill"
                        >
                          <Eye className="w-3 h-3" />
                          <span>බිල</span>
                        </button>

                        {bill.paymentMethod === 'credit' && (
                          !bill.isCreditSettled ? (
                            <button
                              onClick={() => setPaymentModalBill(bill)}
                              className="px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors cursor-pointer"
                              title="මෙම බිලේ ණය මුදල පියවීම සටහන් කර රිසිට්පත නිකුත් කරන්න"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>ණය පියවීම</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-0.5">
                              <button
                                onClick={() => handleViewBillSettlementReceipt(bill)}
                                className="px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 bg-emerald-950/90 hover:bg-emerald-900 text-emerald-300 border border-emerald-600/70 transition-colors cursor-pointer shadow-sm"
                                title="ණය පියවීමේ රිසිට්පත බලන්න හෝ මුද්‍රණය කරන්න"
                              >
                                <Printer className="w-3 h-3 text-emerald-400" />
                                <span>රිසිට්පත</span>
                              </button>
                              <button
                                onClick={() => handleToggleCreditSettled(bill, false)}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors cursor-pointer"
                                title="නැවත නොගෙවූ බවට පත් කරන්න"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            </div>
                          )
                        )}

                        {bill.paymentMethod === 'credit' && bill.customerPhone && (
                          <button
                            onClick={() => handleWhatsAppReminder(bill)}
                            className="px-2 py-1 rounded-md bg-emerald-950/90 hover:bg-emerald-800/80 text-emerald-300 hover:text-emerald-100 border border-emerald-600/60 flex items-center gap-1 transition-colors text-[11px] cursor-pointer"
                            title="Send WhatsApp payment reminder"
                          >
                            <Share2 className="w-3 h-3 text-emerald-400" />
                            <span className="hidden sm:inline">මතක් කරන්න</span>
                          </button>
                        )}

                        <button
                          onClick={() => handleOpenEditBill(bill)}
                          className="px-2 py-1 rounded-md bg-slate-800 hover:bg-sky-600 text-slate-300 hover:text-white flex items-center gap-1 transition-colors text-xs cursor-pointer"
                          title="Edit Bill details (Customer, Payment, Discount, Notes)"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span className="hidden md:inline">සංස්කරණය</span>
                        </button>

                        <button
                          onClick={() => {
                            setDeletingBill(bill);
                            setDeleteRestoreStock(true);
                          }}
                          className="p-1 rounded-md bg-slate-800 hover:bg-rose-600 text-slate-400 hover:text-white transition-colors text-xs cursor-pointer"
                          title="Delete this bill"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Always visible horizontal scroll navigation & status bar */}
        <div className="bg-slate-950/95 border-t border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-xs text-slate-400 select-none sticky bottom-0 z-10 shadow-lg">
          <div className="flex items-center gap-2 text-[11px]">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="font-medium text-slate-300">
              මුළු බිල්පත් ගණන: <strong className="text-emerald-400 font-mono">{filteredBills.length}</strong>
            </span>
            <span className="hidden sm:inline text-slate-600">|</span>
            <span className="hidden sm:inline text-slate-400 text-[11px]">
              ↔ තිරය තිරස්ව බැලීමට පහළ scroll bar එක හෝ බොත්තම් භාවිත කරන්න
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollBillsTable('left')}
              className="bg-slate-800 hover:bg-slate-700 active:bg-slate-900 text-slate-200 text-xs px-2.5 py-1 rounded-md border border-slate-700 flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
              title="වමට Scroll කරන්න"
            >
              <span>◀ වමට</span>
            </button>
            <button
              type="button"
              onClick={() => scrollBillsTable('right')}
              className="bg-slate-800 hover:bg-slate-700 active:bg-slate-900 text-slate-200 text-xs px-2.5 py-1 rounded-md border border-slate-700 flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
              title="දකුණට Scroll කරන්න"
            >
              <span>දකුණට ▶</span>
            </button>
          </div>
        </div>
      </div>
    </>
  )}

      {/* SINGLE BILL DELETE CONFIRMATION MODAL */}
      {deletingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-rose-600/50 rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-base">
                  විකුණුම් බිල්පත මකා දැමීම (Delete Bill)
                </h3>
                <p className="text-xs text-slate-400 font-mono">
                  බිල්පත් අංකය: {deletingBill.invoiceNumber} • මුළු මුදල: Rs.{' '}
                  {formatLKR(deletingBill.grandTotal)}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              ඔබට මෙම බිල්පත පද්ධතියෙන් ඉවත් කිරීමට අවශ්‍යද? මෙහි අඩංගු භාණ්ඩ ({deletingBill.items.length}{' '}
              වර්ග) තොගයට නැවත එකතු කිරීමට අවශ්‍ය නම් පහත විකල්පය තෝරන්න.
            </p>

            {/* Stock Restoration Option */}
            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col gap-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteRestoreStock}
                  onChange={(e) => setDeleteRestoreStock(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 bg-slate-900 border-slate-700"
                />
                <div>
                  <span className="text-xs font-bold text-emerald-400 block">
                    🔄 විකුණන ලද භාණ්ඩ ප්‍රමාණ නැවත තොගයට එකතු කරන්න (Restore Stock)
                  </span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">
                    මෙම බිල යටතේ අඩු වූ තොග ප්‍රමාණ ස්වයංක්‍රීයව Item Stock එකට නැවත එකතු වේ.
                  </span>
                </div>
              </label>
            </div>

            {/* Bill Preview Snapshot */}
            <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 text-[11px] max-h-32 overflow-y-auto space-y-1">
              <div className="font-semibold text-slate-400 mb-1">අඩංගු භාණ්ඩ:</div>
              {deletingBill.items.map((it, idx) => (
                <div key={idx} className="flex justify-between text-slate-300">
                  <span>
                    {getLocalizedItemName(it.item, language)} ({it.quantity} {it.item.unit})
                  </span>
                  <span className="font-mono">Rs. {formatLKR(it.total)}</span>
                </div>
              ))}
            </div>

            {/* Buttons */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeletingBill(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                අවලංගු කරන්න (Cancel)
              </button>
              <button
                id="confirm-delete-bill-btn"
                type="button"
                onClick={handleConfirmDeleteBill}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-rose-950 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>ඔව්, බිල මකා දමන්න (Confirm Delete)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESTORE SINGLE BILL CONFIRMATION MODAL */}
      {restoringBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-emerald-600/50 rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-3 text-emerald-400">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-base">
                  බිල්පත නැවත විකුණුම් වෙත එකතු කිරීම (Restore Bill)
                </h3>
                <p className="text-xs text-slate-400 font-mono">
                  බිල්පත් අංකය: {restoringBill.invoiceNumber} • මුළු මුදල: Rs.{' '}
                  {formatLKR(restoringBill.grandTotal)}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              ඔබට මෙම බිල්පත නැවත සක්‍රීය විකුණුම් බිල්පත් (Active Sales Bills) ලැයිස්තුවට එකතු කිරීමට අවශ්‍යද?
            </p>

            {/* Stock Restoration Option */}
            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col gap-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={restoreDeductStock}
                  onChange={(e) => setRestoreDeductStock(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 bg-slate-900 border-slate-700 cursor-pointer"
                />
                <div>
                  <span className="text-xs font-bold text-emerald-400 block">
                    🔄 විකුණන ලද භාණ්ඩ තොගය නැවත අඩු කරන්න (Re-deduct sold inventory stock)
                  </span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">
                    බිල මකා දැමීමේදී භාණ්ඩ තොගය ආපසු එකතු කර තිබුණේ නම්, මෙම බිල නැවත ලබා ගැනීමේදී විකුණූ ප්‍රමාණය තොගයෙන් නැවත අඩු කිරීමට මෙය සක්‍රීයව තබන්න.
                  </span>
                </div>
              </label>
            </div>

            {/* Bill summary preview */}
            <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 text-[11px] max-h-36 overflow-y-auto space-y-1">
              <div className="flex justify-between text-slate-400 mb-1 font-semibold">
                <span>අඩංගු භාණ්ඩ ({restoringBill.items.length}):</span>
                <span className="font-mono">දිනය: {restoringBill.date} {restoringBill.time}</span>
              </div>
              {restoringBill.items.map((it, idx) => (
                <div key={idx} className="flex justify-between text-slate-300">
                  <span>
                    {getLocalizedItemName(it.item, language)} ({it.quantity} {it.item.unit})
                  </span>
                  <span className="font-mono">Rs. {formatLKR(it.total)}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setRestoringBill(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="button"
                onClick={handleConfirmRestoreBill}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-950 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>යළි එකතු කරන්න (Restore Bill)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESTORE ALL DELETED BILLS CONFIRMATION MODAL */}
      {isRestoreAllModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-emerald-600/50 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-3 text-emerald-400">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center">
                <ArchiveRestore className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-base">
                  සියලු ඉවත් කළ බිල්පත් යළි එකතු කිරීම
                </h3>
                <p className="text-xs text-slate-400 font-mono">
                  මුළු බිල්පත් ගණන: {deletedBills.length}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              කුණු කූඩයේ ඇති සියලුම බිල්පත් ({deletedBills.length}) නැවත සක්‍රීය විකුණුම් බිල්පත් (Active Sales Bills) වෙත එකතු කිරීමට අවශ්‍යද?
            </p>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsRestoreAllModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="button"
                onClick={handleRestoreAllDeletedBills}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-950 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>ඔව්, සියල්ල එකතු කරන්න</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EMPTY TRASH CONFIRMATION MODAL */}
      {isEmptyTrashModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-rose-600/60 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-base">
                  කුණු කූඩය සම්පූර්ණයෙන්ම හිස් කිරීම
                </h3>
                <p className="text-xs text-rose-300 font-semibold">
                  අවවාදයයි: මෙම ක්‍රියාව ආපසු හැරවිය නොහැක!
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              කුණු කූඩයේ ඇති ඉවත් කළ බිල්පත් {deletedBills.length} ම ස්ථිරවම මකා දැමීමට ඔබ ස්ථිරද? මෙම බිල්පත් ඉන්පසු කිසිලෙසකින්වත් නැවත ලබා ගත නොහැක.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsEmptyTrashModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="button"
                onClick={handleEmptyTrash}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-rose-950 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>ඔව්, ස්ථිරවම මකන්න (Empty Trash)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAR ALL BILLS CONFIRMATION MODAL */}
      {isClearAllModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-rose-600 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 flex items-center justify-center">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-base">
                  සියලු විකුණුම් බිල්පත් මකා දැමීම
                </h3>
                <p className="text-xs text-rose-400 font-semibold">අවවාදයයි: මෙම ක්‍රියාව ආපසු හැරවිය නොහැක!</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              දැනට පද්ධතියේ ඇති සියලුම විකුණුම් බිල්පත් ({bills.length}) සම්පූර්ණයෙන්ම මකා දැමෙනු ඇත.
              තොග භාණ්ඩවලට මෙයින් බලපෑමක් සිදු නොවේ. ඉදිරියට යාමට පෙර ඔබට Excel/CSV Backup එකක් ලබාගත හැක.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsClearAllModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                අවලංගු කරන්න
              </button>
              <button
                id="confirm-clear-all-bills-btn"
                type="button"
                onClick={handleConfirmClearAllBills}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-rose-950 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>සියල්ල මකන්න (Clear All)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT BILL MODAL */}
      {editingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-sky-600/50 rounded-2xl w-full max-w-lg p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5 text-sky-400">
                <Edit3 className="w-5 h-5" />
                <h3 className="font-bold text-slate-100 text-base">
                  බිල්පත සංස්කරණය (Edit Bill) #{editingBill.invoiceNumber}
                </h3>
              </div>
              <button
                onClick={() => setEditingBill(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEditedBill} className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    පාරිභෝගික නම (Customer Name)
                  </label>
                  <input
                    type="text"
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    placeholder="General Customer"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    දුරකථන අංකය (Phone Number)
                  </label>
                  <input
                    type="tel"
                    value={editCustomerPhone}
                    onChange={(e) => setEditCustomerPhone(e.target.value)}
                    placeholder="07XXXXXXXX"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    ගෙවීම් ක්‍රමය (Payment Method)
                  </label>
                  <select
                    value={editPaymentMethod}
                    onChange={(e) => setEditPaymentMethod(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                  >
                    <option value="cash">මුදල් (Cash)</option>
                    <option value="card">කාඩ්පත් (Card)</option>
                    <option value="bank_transfer">බැංකු මාරු (Bank Transfer)</option>
                    <option value="credit">ණයට (Credit / Due)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    වට්ටම (Discount Rs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editDiscount}
                    onChange={(e) => setEditDiscount(parseFloat(e.target.value) || 0)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  සටහන් (Notes)
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="බිල පිළිබඳ සටහන්..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center text-xs">
                <span className="text-slate-400">මුළු එකතුව (New Grand Total):</span>
                <span className="text-emerald-400 font-bold font-mono text-sm">
                  Rs. {formatLKR(Math.max(0, (editingBill.subtotal || editingBill.items.reduce((s, it) => s + it.total, 0)) - (Number(editDiscount) || 0)))}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBill(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  අවලංගු කරන්න
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-sky-950 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>වෙනස්කම් සුරකින්න (Save & Sync)</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DETAILED RECEIPT MODAL */}
      {selectedBill && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md p-2 sm:p-3 flex items-center justify-center">
          <div className="w-full max-w-3xl my-auto flex flex-col items-center">
            <ThermalReceipt
              bill={selectedBill}
              onClose={() => setSelectedBill(null)}
              onPrint={() => {
                window.print();
                setSelectedBill(null);
              }}
            />
          </div>
        </div>
      )}

      {/* PAYMENT PROMPT MODAL (ණය පියවීම් සටහන් කිරීම) */}
      {paymentModalBill && (
        <CreditPaymentModal
          isOpen={Boolean(paymentModalBill)}
          onClose={() => setPaymentModalBill(null)}
          customerName={paymentModalBill.customerName || 'පාරිභෝගිකයා'}
          customerPhone={paymentModalBill.customerPhone}
          customerAddress={paymentModalBill.customerAddress}
          bill={paymentModalBill}
          totalDue={paymentModalBill.grandTotal}
          billsList={bills}
          setBills={setBills}
          onPaymentSuccess={(settlement) => {
            setActiveSettlementReceipt(settlement);
            setActionNotice({
              type: 'success',
              text: `✓ රිසිට්පත් අංක ${settlement.receiptNumber} මඟින් ණය පියවීම (Rs. ${formatLKR(settlement.amountPaid)}) සාර්ථකව සටහන් විය!`,
            });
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
