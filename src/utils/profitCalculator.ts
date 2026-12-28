import { Bill } from '../types';
import { loadCreditSettlements, loadExpenses } from './storage';

/**
 * Normalizes any date string (YYYY-MM-DD, YYYY-MM-DDT..., DD/MM/YYYY, etc.) to clean YYYY-MM-DD.
 */
export function normalizeDateOnly(dateStr?: string | null): string {
  if (!dateStr) return '';
  const clean = String(dateStr).trim();
  if (clean.includes('T')) {
    return clean.split('T')[0];
  }
  // Check for DD/MM/YYYY, DD.MM.YYYY, or DD-MM-YYYY
  const dmy = clean.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  // Check for YYYY/M/D, YYYY.M.D, or YYYY-M-D
  const ymd = clean.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return clean;
}

/**
 * Returns the reliable profit for a bill (grandTotal - cost).
 */
export function getBillRawProfit(b: Bill): number {
  if (typeof b.profit === 'number' && !isNaN(b.profit)) return Math.max(0, b.profit);
  const cost = getBillCost(b);
  return Math.max(0, b.grandTotal - cost);
}

/**
 * Returns the reliable cost for a bill.
 * Free quantity units received have cost 0 (100% profit).
 */
export function getBillCost(b: Bill): number {
  if (typeof b.totalCost === 'number' && !isNaN(b.totalCost) && b.totalCost >= 0) return b.totalCost;
  return (b.items || []).reduce((acc, ci) => {
    const freeUnits = ci.freeQuantityApplied || 0;
    const paidUnits = Math.max(0, ci.quantity - freeUnits);
    const effectiveCost = ci.costPrice !== undefined ? ci.costPrice : (ci.item?.buyingPrice || 0);
    return acc + effectiveCost * paidUnits;
  }, 0);
}

/**
 * Returns the date (YYYY-MM-DD) on which this bill's profit should be realized.
 *
 * User Rule:
 * 1. Cash, card, online payments: profit realized on the bill date (b.date).
 * 2. Credit sales:
 *    - Unsettled: profit is NOT realized yet (returns null).
 *    - Settled: profit is realized on the date it was settled (b.settledAt date, or b.date fallback).
 */
export function getProfitRealizationDate(b: Bill): string | null {
  if (b.paymentMethod !== 'credit') {
    return normalizeDateOnly(b.date);
  }
  // Credit sale
  if (!b.isCreditSettled) {
    return null; // Not settled yet -> do not add to any day's profit!
  }
  // Settled credit sale -> profit realized on the day it was settled
  if (b.settledAt) {
    return normalizeDateOnly(b.settledAt.split('T')[0]);
  }
  return normalizeDateOnly(b.date);
}

/**
 * Returns whether a bill's profit belongs to a specific target date (YYYY-MM-DD).
 */
export function isProfitRealizedOnDate(b: Bill, targetDate: string): boolean {
  const pDate = getProfitRealizationDate(b);
  if (!pDate || !targetDate) return false;
  return normalizeDateOnly(pDate) === normalizeDateOnly(targetDate);
}

/**
 * Returns whether a bill's profit belongs to a specific target month (YYYY-MM).
 */
export function isProfitRealizedInMonth(b: Bill, targetMonth: string): boolean {
  const pDate = getProfitRealizationDate(b);
  return pDate !== null && pDate.startsWith(targetMonth);
}

/**
 * Returns whether a bill's profit belongs to a specific target year (YYYY).
 */
export function isProfitRealizedInYear(b: Bill, targetYear: string): boolean {
  const pDate = getProfitRealizationDate(b);
  return pDate !== null && pDate.startsWith(targetYear);
}

/**
 * Calculate total realized profit for a given list of bills on a specific date.
 */
export function calculateDateProfit(bills: Bill[], targetDate: string): number {
  const target = normalizeDateOnly(targetDate);
  return bills
    .filter((b) => isProfitRealizedOnDate(b, target))
    .reduce((sum, b) => sum + getBillRawProfit(b), 0);
}

/**
 * Calculate total realized profit for a given list of bills in a specific month.
 */
export function calculateMonthProfit(bills: Bill[], targetMonth: string): number {
  return bills
    .filter((b) => isProfitRealizedInMonth(b, targetMonth))
    .reduce((sum, b) => sum + getBillRawProfit(b), 0);
}

/**
 * Calculate total realized profit for a given list of bills in a specific year.
 */
export function calculateYearProfit(bills: Bill[], targetYear: string): number {
  return bills
    .filter((b) => isProfitRealizedInYear(b, targetYear))
    .reduce((sum, b) => sum + getBillRawProfit(b), 0);
}

/**
 * Calculate total realized profit across all time (excluding unsettled credit).
 */
export function calculateAllTimeProfit(bills: Bill[]): number {
  return bills
    .filter((b) => getProfitRealizationDate(b) !== null)
    .reduce((sum, b) => sum + getBillRawProfit(b), 0);
}

/**
 * Cashier Drawer Summary for a given date (YYYY-MM-DD):
 * Calculates:
 * - Direct cash sales made on that date
 * - Cash collected from credit settlements on that date
 * - Total physical cash that should be in the cashier drawer
 * - Other channels (Card, Online, Unpaid Credit) for reconciliation
 */
export interface CashierDrawerSummary {
  targetDate: string;
  totalCashInDrawer: number;
  cashSalesTotal: number;
  cashBillsCount: number;
  creditSettlementCash: number;
  creditSettlementsCount: number;
  cashierOutflowsTotal: number;
  cashierOutflowsCount: number;
  cardSalesTotal: number;
  onlineSalesTotal: number;
  unpaidCreditSalesTotal: number;
}

export function getCashierDrawerSummary(bills: Bill[], targetDate: string): CashierDrawerSummary {
  const settlements = loadCreditSettlements();
  const expenses = loadExpenses();
  const target = normalizeDateOnly(targetDate);

  // 1. Direct Cash sales made on targetDate
  const cashBills = bills.filter((b) => normalizeDateOnly(b.date) === target && b.paymentMethod === 'cash');
  const cashSalesTotal = cashBills.reduce((acc, b) => acc + (b.grandTotal || 0), 0);

  // 2. Cash collected from credit settlements on targetDate
  const cashSettlements = settlements.filter(
    (s) => normalizeDateOnly(s.date) === target && (s.paymentMethod === 'cash' || !s.paymentMethod)
  );
  let creditSettlementCash = cashSettlements.reduce((acc, s) => acc + (s.amountPaid || 0), 0);

  // Cross-check: If any bill was settled directly (e.g. quick toggle) on targetDate via cash
  // that did not have an explicit CreditSettlement record:
  const settledBillIdsFromSettlements = new Set(
    cashSettlements.flatMap((s) => [s.billId, ...(s.settledBillIds || [])]).filter(Boolean)
  );

  bills.forEach((b) => {
    if (
      b.paymentMethod === 'credit' &&
      b.isCreditSettled &&
      b.settledAt &&
      normalizeDateOnly(b.settledAt) === target &&
      (!b.settlementMethod || b.settlementMethod === 'cash') &&
      !settledBillIdsFromSettlements.has(b.id)
    ) {
      creditSettlementCash += b.settledAmount || b.grandTotal || 0;
    }
  });

  // 3. Cash outflows paid directly from Cashier Drawer (e.g. Salaries / Advances)
  const cashierOutflows = expenses.filter(
    (e) => normalizeDateOnly(e.date) === target && e.paymentMethod === 'cash' && e.cashSource === 'cashier'
  );
  const cashierOutflowsTotal = cashierOutflows.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

  const totalCashInDrawer = cashSalesTotal + creditSettlementCash - cashierOutflowsTotal;

  // Other payment channels on targetDate (not in cash drawer)
  const cardSalesTotal = bills
    .filter((b) => normalizeDateOnly(b.date) === target && b.paymentMethod === 'card')
    .reduce((acc, b) => acc + (b.grandTotal || 0), 0);

  const onlineSalesTotal = bills
    .filter((b) => normalizeDateOnly(b.date) === target && b.paymentMethod === 'online')
    .reduce((acc, b) => acc + (b.grandTotal || 0), 0);

  const unpaidCreditSalesTotal = bills
    .filter((b) => normalizeDateOnly(b.date) === target && b.paymentMethod === 'credit' && !b.isCreditSettled)
    .reduce((acc, b) => acc + (b.grandTotal || 0), 0);

  return {
    targetDate: target,
    totalCashInDrawer,
    cashSalesTotal,
    cashBillsCount: cashBills.length,
    creditSettlementCash,
    creditSettlementsCount: cashSettlements.length,
    cashierOutflowsTotal,
    cashierOutflowsCount: cashierOutflows.length,
    cardSalesTotal,
    onlineSalesTotal,
    unpaidCreditSalesTotal,
  };
}
