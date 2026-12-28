import React, { useState, useMemo } from 'react';
import { Bill, Item } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  getBillRawProfit,
  getBillCost,
  calculateDateProfit,
  calculateMonthProfit,
  calculateYearProfit,
  calculateAllTimeProfit,
  normalizeDateOnly,
  getCashierDrawerSummary,
} from '../utils/profitCalculator';
import {
  TrendingUp,
  DollarSign,
  Calendar,
  CalendarDays,
  Receipt,
  Download,
  Percent,
  ArrowUpRight,
  BarChart3,
  ShoppingBag,
  Clock,
  Sparkles,
  ArrowDownRight,
  Filter,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Banknote,
  Eye,
} from 'lucide-react';

interface ProfitLossReportProps {
  bills: Bill[];
  items?: Item[];
  selectedDate?: string;
  onSelectDate?: (date: string) => void;
}

export const ProfitLossReport: React.FC<ProfitLossReportProps> = ({
  bills,
  items = [],
  selectedDate: propSelectedDate,
  onSelectDate,
}) => {
  const [subView, setSubView] = useState<'daily' | 'monthly' | 'products'>('daily');
  const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
  const [internalDate, setInternalDate] = useState<string>(propSelectedDate || '');
  const [showSelectedDateBills, setShowSelectedDateBills] = useState<boolean>(true);

  // Synchronized active date
  const activeDate = propSelectedDate !== undefined ? propSelectedDate : internalDate;
  const handleDateChange = (newDate: string) => {
    setInternalDate(newDate);
    if (onSelectDate) {
      onSelectDate(newDate);
    }
  };

  // Date Strings
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  
  // Yesterday (14th date)
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  // Day before yesterday (13th date)
  const dayBefore = new Date(now.getTime() - 48 * 60 * 60 * 1000);
  const dayBeforeYesterdayStr = `${dayBefore.getFullYear()}-${String(dayBefore.getMonth() + 1).padStart(2, '0')}-${String(dayBefore.getDate()).padStart(2, '0')}`;

  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentYearPrefix = `${now.getFullYear()}`;

  // Target date for daily calculation (active selected date or today)
  const targetDateStr = activeDate || todayStr;

  // 1. Dynamic Selected Date Net Profit (තෝරාගත් දින ශුද්ධ ලාභය)
  const selectedDateBills = useMemo(
    () => bills.filter((b) => normalizeDateOnly(b.date) === normalizeDateOnly(targetDateStr)),
    [bills, targetDateStr]
  );
  const selectedDateRevenue = useMemo(
    () => selectedDateBills.reduce((acc, b) => acc + b.grandTotal, 0),
    [selectedDateBills]
  );
  const selectedDateCost = useMemo(
    () => selectedDateBills.reduce((acc, b) => acc + getBillCost(b), 0),
    [selectedDateBills]
  );
  const selectedDateDiscounts = useMemo(
    () => selectedDateBills.reduce((acc, b) => acc + (b.discountTotal || 0), 0),
    [selectedDateBills]
  );
  const selectedDateProfit = useMemo(
    () => calculateDateProfit(bills, targetDateStr),
    [bills, targetDateStr]
  );
  const selectedDateMargin = selectedDateRevenue > 0 ? (selectedDateProfit / selectedDateRevenue) * 100 : 0;
  const [drawerTick, setDrawerTick] = React.useState(0);
  React.useEffect(() => {
    const bump = () => setDrawerTick((v) => v + 1);
    window.addEventListener('sahanya_expenses_updated', bump);
    window.addEventListener('sahanya_payrolls_updated', bump);
    return () => {
      window.removeEventListener('sahanya_expenses_updated', bump);
      window.removeEventListener('sahanya_payrolls_updated', bump);
    };
  }, []);

  const selectedDateDrawer = useMemo(
    () => getCashierDrawerSummary(bills, targetDateStr),
    [bills, targetDateStr, drawerTick]
  );

  // Settled credit profit realized on targetDate
  const selectedDateSettledCreditBills = useMemo(
    () =>
      bills.filter(
        (b) =>
          b.paymentMethod === 'credit' &&
          b.isCreditSettled &&
          b.settledAt &&
          normalizeDateOnly(b.settledAt) === normalizeDateOnly(targetDateStr)
      ),
    [bills, targetDateStr]
  );
  const selectedDateSettledCreditProfit = useMemo(
    () => selectedDateSettledCreditBills.reduce((acc, b) => acc + getBillRawProfit(b), 0),
    [selectedDateSettledCreditBills]
  );

  // 2. Monthly Net Profit (මාසයේ ශුද්ධ ලාභය)
  const monthBills = useMemo(() => bills.filter((b) => b.date.startsWith(currentMonthPrefix)), [bills, currentMonthPrefix]);
  const monthRevenue = useMemo(() => monthBills.reduce((acc, b) => acc + b.grandTotal, 0), [monthBills]);
  const monthCost = useMemo(() => monthBills.reduce((acc, b) => acc + getBillCost(b), 0), [monthBills]);
  const monthProfit = useMemo(() => calculateMonthProfit(bills, currentMonthPrefix), [bills, currentMonthPrefix]);
  const monthMargin = monthRevenue > 0 ? (monthProfit / monthRevenue) * 100 : 0;

  // 3. Annual Net Profit (වාර්ෂික ශුද්ධ ලාභය)
  const yearBills = useMemo(() => bills.filter((b) => b.date.startsWith(currentYearPrefix)), [bills, currentYearPrefix]);
  const yearRevenue = useMemo(() => yearBills.reduce((acc, b) => acc + b.grandTotal, 0), [yearBills]);
  const yearCost = useMemo(() => yearBills.reduce((acc, b) => acc + getBillCost(b), 0), [yearBills]);
  const yearProfit = useMemo(() => calculateYearProfit(bills, currentYearPrefix), [bills, currentYearPrefix]);
  const yearMargin = yearRevenue > 0 ? (yearProfit / yearRevenue) * 100 : 0;

  // All-time Net Profit (Realized profit excluding unsettled credit)
  const allTimeRevenue = useMemo(() => bills.reduce((acc, b) => acc + b.grandTotal, 0), [bills]);
  const allTimeCost = useMemo(() => bills.reduce((acc, b) => acc + getBillCost(b), 0), [bills]);
  const allTimeProfit = useMemo(() => calculateAllTimeProfit(bills), [bills]);
  const allTimeMargin = allTimeRevenue > 0 ? (allTimeProfit / allTimeRevenue) * 100 : 0;

  // Group by Day (with accurate profit realization on settlement date for credit bills)
  const dailyBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        billsCount: number;
        revenue: number;
        cost: number;
        profit: number;
        settledCreditProfit: number;
        discount: number;
      }
    >();

    const getOrCreate = (d: string) => {
      const cleanDate = normalizeDateOnly(d);
      if (!map.has(cleanDate)) {
        map.set(cleanDate, {
          date: cleanDate,
          billsCount: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
          settledCreditProfit: 0,
          discount: 0,
        });
      }
      return map.get(cleanDate)!;
    };

    bills.forEach((b) => {
      const bDate = normalizeDateOnly(b.date);
      const saleEntry = getOrCreate(bDate);
      saleEntry.billsCount += 1;
      saleEntry.revenue += b.grandTotal;
      saleEntry.discount += b.discountTotal || 0;

      if (b.paymentMethod !== 'credit') {
        saleEntry.cost += getBillCost(b);
        saleEntry.profit += getBillRawProfit(b);
      } else {
        if (b.isCreditSettled) {
          const settleDate = b.settledAt ? normalizeDateOnly(b.settledAt) : bDate;
          const settleEntry = getOrCreate(settleDate);
          settleEntry.profit += getBillRawProfit(b);
          settleEntry.settledCreditProfit += getBillRawProfit(b);
        }
      }
    });

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [bills]);

  // Group by Month
  const monthlyBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        month: string;
        billsCount: number;
        revenue: number;
        cost: number;
        profit: number;
        settledCreditProfit: number;
        discount: number;
      }
    >();

    const getOrCreate = (m: string) => {
      if (!map.has(m)) {
        map.set(m, {
          month: m,
          billsCount: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
          settledCreditProfit: 0,
          discount: 0,
        });
      }
      return map.get(m)!;
    };

    bills.forEach((b) => {
      const cleanDate = normalizeDateOnly(b.date);
      const saleMonth = cleanDate.substring(0, 7);
      const saleEntry = getOrCreate(saleMonth);
      saleEntry.billsCount += 1;
      saleEntry.revenue += b.grandTotal;
      saleEntry.discount += b.discountTotal || 0;

      if (b.paymentMethod !== 'credit') {
        saleEntry.cost += getBillCost(b);
        saleEntry.profit += getBillRawProfit(b);
      } else {
        if (b.isCreditSettled) {
          const settleDate = b.settledAt ? normalizeDateOnly(b.settledAt) : cleanDate;
          const settleMonth = settleDate.substring(0, 7);
          const settleEntry = getOrCreate(settleMonth);
          settleEntry.profit += getBillRawProfit(b);
          settleEntry.settledCreditProfit += getBillRawProfit(b);
        }
      }
    });

    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
  }, [bills]);

  // Product profitability breakdown
  const productBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        nameSinhala: string;
        category: string;
        unit: string;
        qtySold: number;
        totalRevenue: number;
        totalCost: number;
        totalProfit: number;
      }
    >();

    bills.forEach((b) => {
      b.items.forEach((ci) => {
        const item = ci.item;
        const key = item.id || item.barcode;
        if (!map.has(key)) {
          map.set(key, {
            id: key,
            name: item.nameEnglish || item.nameSinhala,
            nameSinhala: item.nameSinhala,
            category: item.category || 'general',
            unit: item.unit || 'units',
            qtySold: 0,
            totalRevenue: 0,
            totalCost: 0,
            totalProfit: 0,
          });
        }
        const entry = map.get(key)!;
        entry.qtySold += ci.quantity;
        entry.totalRevenue += ci.total;
        const freeUnits = ci.freeQuantityApplied || 0;
        const paidUnits = Math.max(0, ci.quantity - freeUnits);
        const effectiveCost = ci.costPrice !== undefined ? ci.costPrice : (item.buyingPrice || 0);
        const lineCost = effectiveCost * paidUnits;
        entry.totalCost += lineCost;
        entry.totalProfit += ci.total - lineCost;
      });
    });

    return Array.from(map.values()).sort((a, b) => b.totalProfit - a.totalProfit);
  }, [bills]);

  // Export Profit CSV
  const handleExportProfitCSV = () => {
    const headers = ['දිනය/මාසය', 'බිල්පත් ගණන', 'ආදායම (Revenue)', 'පිරිවැය (Cost)', 'වට්ටම් (Discount)', 'ශුද්ධ ලාභය (Net Profit)', 'ලාභ ප්‍රතිශතය %'];
    const rows = dailyBreakdown.map((d) => [
      `"${d.date}"`,
      d.billsCount,
      d.revenue.toFixed(2),
      d.cost.toFixed(2),
      d.discount.toFixed(2),
      d.profit.toFixed(2),
      (d.revenue > 0 ? (d.profit / d.revenue) * 100 : 0).toFixed(1) + '%',
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `sahanya_profit_loss_${targetDateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex flex-col gap-4 animate-fadeIn">
      {/* 📅 DEDICATED CUSTOM DATE SELECTOR BAR FOR PROFIT & LOSS */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950/40 border-2 border-emerald-500/40 rounded-2xl p-3 sm:p-4 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-bold text-slate-100">
                ලාභය බැලීමට කැමති දිනයක් තෝරන්න (Select Date)
              </h3>
              {activeDate && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/40 font-mono font-bold animate-pulse">
                  📅 {activeDate} දින
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              14 දින හෝ ඕනෑම දිනයක් තෝරා එම දින ශුද්ධ ලාභය, ආදායම සහ නිකුත් වූ බිල්පත් පහසුවෙන් බලාගන්න.
            </p>
          </div>
        </div>

        {/* Quick Date Buttons & Calendar Picker */}
        <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
          <button
            type="button"
            onClick={() => handleDateChange(todayStr)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeDate === todayStr
                ? 'bg-emerald-600 text-white shadow-md'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            අද දින
          </button>
          
          <button
            type="button"
            onClick={() => handleDateChange(yesterdayStr)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
              activeDate === yesterdayStr
                ? 'bg-emerald-600 text-white shadow-md'
                : 'bg-slate-800 text-emerald-400 hover:bg-slate-700 border border-emerald-500/40'
            }`}
            title="ඊයේ දිනය තෝරන්න"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            <span>ඊයේ</span>
          </button>

          <button
            type="button"
            onClick={() => handleDateChange(dayBeforeYesterdayStr)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeDate === dayBeforeYesterdayStr
                ? 'bg-emerald-600 text-white shadow-md'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            පෙරේදා
          </button>

          {/* HTML5 Date Input for choosing ANY custom date */}
          <div className="flex items-center gap-1 bg-slate-950 px-2.5 py-1 rounded-xl border border-slate-700 focus-within:border-emerald-500">
            <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={activeDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="bg-transparent text-slate-200 text-xs focus:outline-none cursor-pointer"
              title="කැමති ඕනෑම දිනයක් තෝරන්න"
            />
          </div>

          {activeDate && (
            <button
              type="button"
              onClick={() => handleDateChange('')}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
              title="සියලු දින සාරාංශය පෙන්වන්න"
            >
              සියල්ල (All)
            </button>
          )}
        </div>
      </div>

      {/* 4 PRIMARY METRIC CARDS: Selected/Daily, Monthly, Annual, All-Time */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. තෝරාගත් දින ශුද්ධ ලාභය (Selected Date Net Profit) */}
        <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 border-2 border-emerald-500/60 shadow-lg">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="text-xs font-bold text-emerald-300">
                {activeDate ? `${activeDate} දින ශුද්ධ ලාභය` : 'අද දින ශුද්ධ ලාභය'}
              </span>
            </div>
            <span className="text-[10px] font-mono text-emerald-400 font-bold bg-slate-950 px-2 py-0.5 rounded border border-emerald-500/40">
              {targetDateStr}
            </span>
          </div>

          <div className="py-2">
            <span className="text-[11px] text-slate-400 block">
              {activeDate ? `Selected Date (${activeDate}) Net Profit` : "Today's Net Profit"}
            </span>
            <div className="text-xl sm:text-2xl font-black font-mono text-emerald-400 tracking-tight mt-0.5">
              Rs. {formatLKR(selectedDateProfit)}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px]">
            <div className="flex justify-between text-slate-300">
              <span>{targetDateStr} විකුණුම්:</span>
              <span className="font-mono font-semibold text-slate-100">Rs. {formatLKR(selectedDateRevenue)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>{targetDateStr} පිරිවැය:</span>
              <span className="font-mono text-slate-300">Rs. {formatLKR(selectedDateCost)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>නිකුත් කළ බිල්පත්:</span>
              <span className="font-mono text-purple-300 font-bold">{selectedDateBills.length} ක්</span>
            </div>
            {selectedDateSettledCreditProfit > 0 && (
              <div className="flex justify-between text-teal-300">
                <span>ණය පියවූ ලාභය:</span>
                <span className="font-mono font-bold">+Rs. {formatLKR(selectedDateSettledCreditProfit)}</span>
              </div>
            )}
            <div className="flex justify-between text-emerald-400 font-semibold pt-1 border-t border-slate-800">
              <span>ලාභ ප්‍රතිශතය (Margin):</span>
              <span className="font-mono">{selectedDateMargin.toFixed(1)}%</span>
            </div>
          </div>
        </div>

        {/* 2. මාසයේ ශුද්ධ ලාභය (Monthly Net Profit) */}
        <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950/40 border border-blue-500/40 shadow-lg">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-xs font-bold text-blue-300">මාසයේ ශුද්ධ ලාභය</span>
            </div>
            <span className="text-[10px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {currentMonthPrefix}
            </span>
          </div>

          <div className="py-2">
            <span className="text-[11px] text-slate-400 block">This Month's Net Profit</span>
            <div className="text-xl sm:text-2xl font-black font-mono text-blue-400 tracking-tight mt-0.5">
              Rs. {formatLKR(monthProfit)}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px]">
            <div className="flex justify-between text-slate-300">
              <span>මාසයේ විකුණුම්:</span>
              <span className="font-mono font-semibold text-slate-100">Rs. {formatLKR(monthRevenue)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>මාසයේ පිරිවැය:</span>
              <span className="font-mono text-slate-300">Rs. {formatLKR(monthCost)}</span>
            </div>
            <div className="flex justify-between text-blue-400 font-semibold pt-1 border-t border-slate-800">
              <span>ලාභ ප්‍රතිශතය (Margin):</span>
              <span className="font-mono">{monthMargin.toFixed(1)}%</span>
            </div>
          </div>
        </div>

        {/* 3. වාර්ෂික ශුද්ධ ලාභය (Annual Net Profit) */}
        <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-slate-900 via-slate-900 to-purple-950/40 border border-purple-500/40 shadow-lg">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
            <div className="flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-purple-400" />
              <span className="text-xs font-bold text-purple-300">වාර්ෂික ශුද්ධ ලාභය</span>
            </div>
            <span className="text-[10px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {currentYearPrefix}
            </span>
          </div>

          <div className="py-2">
            <span className="text-[11px] text-slate-400 block">Annual Net Profit</span>
            <div className="text-xl sm:text-2xl font-black font-mono text-purple-400 tracking-tight mt-0.5">
              Rs. {formatLKR(yearProfit)}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px]">
            <div className="flex justify-between text-slate-300">
              <span>වාර්ෂික විකුණුම්:</span>
              <span className="font-mono font-semibold text-slate-100">Rs. {formatLKR(yearRevenue)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>වාර්ෂික පිරිවැය:</span>
              <span className="font-mono text-slate-300">Rs. {formatLKR(yearCost)}</span>
            </div>
            <div className="flex justify-between text-purple-400 font-semibold pt-1 border-t border-slate-800">
              <span>ලාභ ප්‍රතිශතය (Margin):</span>
              <span className="font-mono">{yearMargin.toFixed(1)}%</span>
            </div>
          </div>
        </div>

        {/* 4. සමස්ත ශුද්ධ ලාභය (All-Time Total Net Profit) */}
        <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/40 border border-amber-500/40 shadow-lg">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
            <div className="flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-xs font-bold text-amber-300">සමස්ත ශුද්ධ ලාභය</span>
            </div>
            <span className="text-[10px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {bills.length} බිල්පත්
            </span>
          </div>

          <div className="py-2">
            <span className="text-[11px] text-slate-400 block">All-Time Net Profit</span>
            <div className="text-xl sm:text-2xl font-black font-mono text-amber-300 tracking-tight mt-0.5">
              Rs. {formatLKR(allTimeProfit)}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px]">
            <div className="flex justify-between text-slate-300">
              <span>සමස්ත විකුණුම්:</span>
              <span className="font-mono font-semibold text-slate-100">Rs. {formatLKR(allTimeRevenue)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>සමස්ත පිරිවැය:</span>
              <span className="font-mono text-slate-300">Rs. {formatLKR(allTimeCost)}</span>
            </div>
            <div className="flex justify-between text-amber-400 font-semibold pt-1 border-t border-slate-800">
              <span>සාමාන්‍ය ලාභය:</span>
              <span className="font-mono">{allTimeMargin.toFixed(1)}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* 📋 EXPANDABLE DETAIL FOR SELECTED DATE'S BILLS & SALES */}
      <div className="rounded-2xl p-4 bg-slate-900 border border-slate-800 shadow-md space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-emerald-400" />
            <h4 className="text-xs sm:text-sm font-bold text-slate-200">
              📅 {targetDateStr} දින නිකුත් කළ බිල්පත් සහ ලාභ විස්තරය ({selectedDateBills.length} ක්)
            </h4>
          </div>
          <button
            type="button"
            onClick={() => setShowSelectedDateBills(!showSelectedDateBills)}
            className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <span>{showSelectedDateBills ? 'සඟවන්න' : 'බලන්න'}</span>
            {showSelectedDateBills ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showSelectedDateBills && (
          <div className="space-y-2">
            {selectedDateBills.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-400 space-y-2">
                <p>"{targetDateStr}" දින නිකුත් කළ බිල්පත් හමු නොවීය.</p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleDateChange(yesterdayStr)}
                    className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-emerald-400 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    ඊයේ බිල්පත් බලන්න
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDateChange(todayStr)}
                    className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    අද බිල්පත් බලන්න
                  </button>
                </div>
              </div>
            ) : (
              <div className="table-scroll-container overflow-x-auto overflow-y-auto max-h-[520px]">
                <table className="w-full text-left text-xs border-collapse min-w-[750px]">
                  <thead className="sticky top-0 z-10 shadow-sm">
                    <tr className="bg-slate-950 text-slate-400 border-b border-slate-800">
                      <th className="py-2.5 px-3">බිල්පත් අංකය</th>
                      <th className="py-2.5 px-3">වේලාව</th>
                      <th className="py-2.5 px-3">පාරිභෝගිකයා</th>
                      <th className="py-2.5 px-3">ගෙවීම් ක්‍රමය</th>
                      <th className="py-2.5 px-3 text-right">බිල්පත් එකතුව</th>
                      <th className="py-2.5 px-3 text-right">ගැනුම් පිරිවැය</th>
                      <th className="py-2.5 px-3 text-right text-emerald-400 font-bold">ශුද්ධ ලාභය</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {selectedDateBills.map((b, idx) => {
                      const cost = getBillCost(b);
                      const profit = getBillRawProfit(b);
                      return (
                        <tr key={b.id || idx} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-2 px-3 font-mono font-bold text-slate-200">
                            {b.invoiceNumber || `INV-${idx + 1}`}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-400">
                            {b.time || ''}
                          </td>
                          <td className="py-2 px-3 text-slate-300">
                            <div>{b.customerName || 'සාමාන්‍ය පාරිභෝගිකයා'}</div>
                            {b.customerPhone && (
                              <div className="text-[10px] font-mono text-slate-500">{b.customerPhone}</div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                b.paymentMethod === 'cash'
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                                  : b.paymentMethod === 'credit'
                                  ? b.isCreditSettled
                                    ? 'bg-teal-950 text-teal-300 border border-teal-700/60'
                                    : 'bg-amber-950 text-amber-300 border border-amber-700/60'
                                  : b.paymentMethod === 'card'
                                  ? 'bg-blue-950 text-blue-300 border border-blue-700/60'
                                  : 'bg-purple-950 text-purple-300 border border-purple-700/60'
                              }`}
                            >
                              {b.paymentMethod === 'cash'
                                ? 'මුදල් (Cash)'
                                : b.paymentMethod === 'credit'
                                ? b.isCreditSettled
                                  ? 'ණය (පියවූ)'
                                  : 'ණය (නොගෙවූ)'
                                : b.paymentMethod === 'card'
                                ? 'LankaQR'
                                : 'Online'}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-100">
                            Rs. {formatLKR(b.grandTotal)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-slate-400">
                            Rs. {formatLKR(cost)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                            Rs. {formatLKR(profit)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Credit Profit Realization Policy Banner */}
      <div className="bg-slate-900/95 border border-emerald-500/40 rounded-xl px-4 py-2.5 text-xs text-slate-300 flex items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <span>
            <strong className="text-emerald-300 font-semibold">ණය අලෙවි ලාභ ගණනය කිරීමේ රීතිය:</strong> ණයට භාණ්ඩ අලෙවි කළ දිනයේ ලාභයට එය එකතු නොවේ. එම බිල්පත පාරිභෝගිකයා විසින් <strong>පියවූ දිනයට පමණක්</strong> ශුද්ධ ලාභය (Net Profit) ලෙස ස්වයංක්‍රීයව එක් කෙරේ.
          </span>
        </div>
        <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-600/60 font-semibold hidden sm:inline-block">
          ස්වයංක්‍රීයයි
        </span>
      </div>

      {/* Sub-view Switcher & CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 p-2 bg-slate-900 border border-slate-800 rounded-xl">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSubView('daily')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'daily'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>දින අනුව ලාභය (Daily)</span>
          </button>
          <button
            onClick={() => setSubView('monthly')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'monthly'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>මාසික ලාභය (Monthly)</span>
          </button>
          <button
            onClick={() => setSubView('products')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'products'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>භාණ්ඩ අනුව ලාභය (Products)</span>
          </button>
        </div>

        <button
          onClick={handleExportProfitCSV}
          className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-emerald-400" />
          <span>ලාභ වාර්තාව (CSV) බාගත කරන්න</span>
        </button>
      </div>

      {/* VIEW 1: DAILY PROFIT BREAKDOWN TABLE */}
      {subView === 'daily' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
          <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-400" />
              <span>දින අනුව සවිස්තරාත්මක ලාභ වාර්තාව (Daily Profit Breakdown)</span>
              <span className="text-[10px] text-slate-400 font-normal ml-2">
                (ඕනෑම පේළියක් ක්ලික් කර එම දින විස්තර බලන්න)
              </span>
            </h4>
            <span className="text-[11px] text-slate-400">මුළු දින {dailyBreakdown.length} ක්</span>
          </div>

          <div className="table-scroll-container overflow-x-auto overflow-y-auto max-h-[520px]">
            <table className="w-full text-left text-xs border-collapse min-w-[750px]">
              <thead className="sticky top-0 z-10 shadow-sm">
                <tr className="bg-slate-950/90 border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 px-3">දිනය (Date)</th>
                  <th className="py-2.5 px-3 text-center">බිල්පත් ගණන</th>
                  <th className="py-2.5 px-3 text-right">විකුණුම් ආදායම (Revenue)</th>
                  <th className="py-2.5 px-3 text-right">මිලදීගත් පිරිවැය (Cost)</th>
                  <th className="py-2.5 px-3 text-right">ලබාදුන් වට්ටම්</th>
                  <th className="py-2.5 px-3 text-right text-emerald-400 font-bold">
                    ශුද්ධ ලාභය (Net Profit)
                  </th>
                  <th className="py-2.5 px-3 text-right">ලාභ % (Margin)</th>
                  <th className="py-2.5 px-3 text-center">ක්‍රියාකාරකම</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {dailyBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      තවමත් විකුණුම් වාර්තා නොමැත.
                    </td>
                  </tr>
                ) : (
                  dailyBreakdown.map((d) => {
                    const margin = d.revenue > 0 ? (d.profit / d.revenue) * 100 : 0;
                    const isSelected = activeDate === d.date;
                    const isToday = d.date === todayStr;
                    return (
                      <tr
                        key={d.date}
                        onClick={() => handleDateChange(d.date)}
                        className={`hover:bg-slate-800/60 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-950/40 border-l-4 border-l-emerald-500 font-semibold'
                            : isToday
                            ? 'bg-slate-800/30'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-slate-200 flex items-center gap-1.5">
                          <span>{d.date}</span>
                          {isToday && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/40">
                              අද
                            </span>
                          )}
                          {isSelected && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-600 text-white text-[10px] font-bold">
                              තෝරාගෙන ඇත
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-slate-300">
                          {d.billsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-100">
                          Rs. {formatLKR(d.revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          Rs. {formatLKR(d.cost)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-400/80">
                          {d.discount > 0 ? `-Rs. ${formatLKR(d.discount)}` : 'Rs. 0.00'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                          <div>Rs. {formatLKR(d.profit)}</div>
                          {d.settledCreditProfit > 0 && (
                            <div className="text-[9.5px] text-teal-300 font-sans font-normal" title="මෙම දිනයේ ණය පියවීම් මගින් ලැබුණු ලාභය">
                              (+Rs. {formatLKR(d.settledCreditProfit)} ණය පියවීම්)
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-300 font-bold">
                          {margin.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDateChange(d.date);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {isSelected ? 'තෝරා ඇත' : 'තෝරන්න'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2: MONTHLY PROFIT BREAKDOWN TABLE */}
      {subView === 'monthly' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
          <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-blue-400" />
              <span>මාස අනුව සවිස්තරාත්මක ලාභ වාර්තාව (Monthly Profit Breakdown)</span>
            </h4>
            <span className="text-[11px] text-slate-400">මුළු මාස {monthlyBreakdown.length} ක්</span>
          </div>

          <div className="table-scroll-container overflow-x-auto overflow-y-auto max-h-[520px]">
            <table className="w-full text-left text-xs border-collapse min-w-[750px]">
              <thead className="sticky top-0 z-10 shadow-sm">
                <tr className="bg-slate-950/90 border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 px-3">මාසය (Month)</th>
                  <th className="py-2.5 px-3 text-center">බිල්පත් ගණන</th>
                  <th className="py-2.5 px-3 text-right">විකුණුම් ආදායම (Revenue)</th>
                  <th className="py-2.5 px-3 text-right">මිලදීගත් පිරිවැය (Cost)</th>
                  <th className="py-2.5 px-3 text-right">ලබාදුන් වට්ටම්</th>
                  <th className="py-2.5 px-3 text-right text-blue-400 font-bold">
                    ශුද්ධ ලාභය (Net Profit)
                  </th>
                  <th className="py-2.5 px-3 text-right">ලාභ % (Margin)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {monthlyBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      තවමත් විකුණුම් වාර්තා නොමැත.
                    </td>
                  </tr>
                ) : (
                  monthlyBreakdown.map((m) => {
                    const margin = m.revenue > 0 ? (m.profit / m.revenue) * 100 : 0;
                    const isCurrentMonth = m.month === currentMonthPrefix;
                    return (
                      <tr
                        key={m.month}
                        className={`hover:bg-slate-800/40 transition-colors ${
                          isCurrentMonth ? 'bg-blue-950/20 font-semibold' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-slate-200 flex items-center gap-1.5">
                          <span>{m.month}</span>
                          {isCurrentMonth && (
                            <span className="px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-300 text-[10px] font-bold border border-blue-500/40">
                              මෙම මාසය
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-slate-300">
                          {m.billsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-100">
                          Rs. {formatLKR(m.revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          Rs. {formatLKR(m.cost)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-400/80">
                          {m.discount > 0 ? `-Rs. ${formatLKR(m.discount)}` : 'Rs. 0.00'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-400">
                          <div>Rs. {formatLKR(m.profit)}</div>
                          {m.settledCreditProfit > 0 && (
                            <div className="text-[9.5px] text-teal-300 font-sans font-normal">
                              (+Rs. {formatLKR(m.settledCreditProfit)} ණය පියවීම්)
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-blue-300 font-bold">
                          {margin.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 3: PRODUCT-WISE PROFIT BREAKDOWN TABLE */}
      {subView === 'products' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
          <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-purple-400" />
              <span>භාණ්ඩ අනුව ලාභදායීතාවය (Product-Wise Profitability)</span>
            </h4>
            <span className="text-[11px] text-slate-400">භාණ්ඩ වර්ග {productBreakdown.length} ක්</span>
          </div>

          <div className="table-scroll-container overflow-x-auto overflow-y-auto max-h-[520px]">
            <table className="w-full text-left text-xs border-collapse min-w-[750px]">
              <thead className="sticky top-0 z-10 shadow-sm">
                <tr className="bg-slate-950/90 border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 px-3">භාණ්ඩයේ නම</th>
                  <th className="py-2.5 px-3">කාණ්ඩය</th>
                  <th className="py-2.5 px-3 text-right">අලෙවි වූ ප්‍රමාණය</th>
                  <th className="py-2.5 px-3 text-right">විකුණුම් ආදායම</th>
                  <th className="py-2.5 px-3 text-right">ගැනුම් පිරිවැය</th>
                  <th className="py-2.5 px-3 text-right text-emerald-400 font-bold">
                    උපයාගත් ලාභය
                  </th>
                  <th className="py-2.5 px-3 text-right">ලාභ % (Margin)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {productBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      තවමත් විකුණුම් වාර්තා නොමැත.
                    </td>
                  </tr>
                ) : (
                  productBreakdown.map((p) => {
                    const margin = p.totalRevenue > 0 ? (p.totalProfit / p.totalRevenue) * 100 : 0;
                    return (
                      <tr key={p.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 px-3 text-slate-200 font-medium">
                          <div>{p.nameSinhala || p.name}</div>
                          {p.nameSinhala && p.name && p.nameSinhala !== p.name && (
                            <div className="text-[10px] text-slate-400">{p.name}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{p.category}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-300">
                          {p.qtySold} {p.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-100">
                          Rs. {formatLKR(p.totalRevenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                          Rs. {formatLKR(p.totalCost)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                          Rs. {formatLKR(p.totalProfit)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-300 font-bold">
                          {margin.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

