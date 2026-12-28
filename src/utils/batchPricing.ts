import { Item, ItemBatch } from '../types';
import { formatLKR } from './barcodeDecoder';

export interface PriceOption {
  id: string;
  keyShortcut: string; // '1', '2', '3'
  type: 'old_retail' | 'new_retail' | 'old_wholesale' | 'new_wholesale';
  titleSinhala: string;
  titleEnglish: string;
  badgeSinhala: string;
  badgeEnglish: string;
  price: number;
  costPrice: number;
  quantityLeft: number;
  freeQuantityLeft?: number;
  isWholesale: boolean;
  batchId?: string;
  batchIndex: number;
  batchName: string;
  theme: 'indigo' | 'emerald' | 'amber' | 'purple' | 'cyan';
}

/**
 * Calculates the maximum discount percentage allowed on an item/batch.
 * Constraint: "wattam waladi labayen 50% wada satahan karanna denna epa"
 * Max discount amount per unit = 50% of (Selling Price - Buying Price).
 * Max discount percentage = (MaxDiscountAmount / SellingPrice) * 100.
 */
export function calculateMaxDiscountPercent(sellingPrice: number, buyingPrice: number): number {
  const sell = Number(sellingPrice) || 0;
  const buy = Number(buyingPrice) || 0;
  const profit = Math.max(0, sell - buy);
  if (sell <= 0 || profit <= 0) return 0;
  const maxDiscAmt = profit * 0.5;
  const maxDiscPct = (maxDiscAmt / sell) * 100;
  return Math.round(maxDiscPct * 10) / 10; // Round to 1 decimal place
}

/**
 * Returns formatted batch display name:
 * Index 0: "පැරණි තොගය" (Old Stock)
 * Index 1: "අලුත් තොගය 01" (New Stock 01)
 * Index 2: "අලුත් තොගය 02" (New Stock 02)
 * Index N: "අලුත් තොගය 0N"
 */
export function getBatchDisplayName(index: number): string {
  if (index === 0) return 'පැරණි තොගය';
  const numStr = String(index).padStart(2, '0');
  return `අලුත් තොගය ${numStr}`;
}

/**
 * Normalizes an item's batches array.
 * Ensures batches[0] is Old Stock and subsequent batches are New Stock 01, 02...
 */
export function normalizeItemBatches(item: Item): ItemBatch[] {
  if (item.batches && item.batches.length > 0) {
    return item.batches.map((b, idx) => ({
      ...b,
      batchName: getBatchDisplayName(idx),
      buyingPrice: Number(b.buyingPrice) || 0,
      sellingPrice: Number(b.sellingPrice) || 0,
      wholesalePrice: b.wholesalePrice ? Number(b.wholesalePrice) : undefined,
      quantity: Math.max(0, Number(b.quantity) || 0),
      freeQuantity: Math.max(0, Number(b.freeQuantity) || 0),
      maxDiscountPercent: b.maxDiscountPercent !== undefined ? b.maxDiscountPercent : item.maxDiscountPercent,
    }));
  }

  // Create initial Old Batch from item if batches do not exist yet
  const totalStock = Math.max(0, Number(item.stockQuantity) || 0);
  const freeStock = Math.max(0, Number(item.freeQuantity) || 0);
  const paidStock = Math.max(0, totalStock - freeStock);

  return [
    {
      id: 'batch-orig-' + (item.id || Date.now()),
      batchName: 'පැරණි තොගය',
      createdAt: item.updatedAt || new Date().toISOString(),
      buyingPrice: Number(item.buyingPrice) || 0,
      sellingPrice: Number(item.sellingPrice) || 0,
      wholesalePrice: item.wholesalePrice ? Number(item.wholesalePrice) : undefined,
      quantity: paidStock,
      freeQuantity: freeStock,
      maxDiscountPercent: item.maxDiscountPercent,
      maxDiscountAmount: item.maxDiscountAmount,
    },
  ];
}

/**
 * Returns active pricing options for billing:
 * 1. Retail mode: Old Retail Price (පැරණි මිල) and all active New Retail Prices (අලුත් මිල 01, 02...).
 * 2. Wholesale mode: Old Wholesale Price and New Wholesale Prices.
 * 
 * If a batch has no stock remaining (quantity <= 0 and freeQuantity <= 0), it is excluded from options.
 */
export function getItemBillingPriceOptions(item: Item, isWholesaleMode: boolean = false): PriceOption[] {
  const options: PriceOption[] = [];
  const batches = normalizeItemBatches(item);

  // Keep all batches if 2 or more exist so cashier can always choose between Old Price and New Price(s)
  const validBatches = batches.length >= 2
    ? batches
    : batches.filter((b, idx) => {
        const totalBatchStock = (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0);
        return totalBatchStock > 0 || idx === 0;
      });

  if (validBatches.length < 2) {
    return [];
  }

  validBatches.forEach((batch, idx) => {
    const isOld = idx === 0;
    const batchNameSinhala = getBatchDisplayName(idx);
    const totalBatchStock = Math.round(((Number(batch.quantity) || 0) + (Number(batch.freeQuantity) || 0)) * 100) / 100;

    if (isWholesaleMode) {
      const baseRetail = batch.sellingPrice > 0 ? batch.sellingPrice : (item.sellingPrice || 0);
      let wsPrice = batch.wholesalePrice && batch.wholesalePrice > 0 ? batch.wholesalePrice : undefined;
      if (!wsPrice && item.wholesalePrice && item.wholesalePrice > 0) {
        wsPrice = item.wholesalePrice;
      }
      if (!wsPrice) {
        wsPrice = Math.max(batch.buyingPrice || item.buyingPrice || 0, Math.round(baseRetail * 0.9 * 100) / 100);
      }

      const wsTitle = isOld
        ? 'පැරණි තොග මිල'
        : (validBatches.length === 2 ? 'අලුත් තොග මිල' : `අලුත් තොග මිල ${String(idx).padStart(2, '0')}`);
      const wsBadge = isOld
        ? '📦 පැරණි තොග මිල'
        : (validBatches.length === 2 ? '✨ අලුත් තොග මිල' : `✨ අලුත් තොග මිල ${String(idx).padStart(2, '0')}`);

      options.push({
        id: `opt-ws-${batch.id || idx}`,
        keyShortcut: String(idx + 1),
        type: isOld ? 'old_wholesale' : 'new_wholesale',
        titleSinhala: wsTitle,
        titleEnglish: isOld ? 'Old Wholesale' : `New Wholesale ${String(idx).padStart(2, '0')}`,
        badgeSinhala: wsBadge,
        badgeEnglish: isOld ? 'Old Price (WS)' : `New Price (WS) ${String(idx).padStart(2, '0')}`,
        price: wsPrice,
        costPrice: batch.buyingPrice,
        quantityLeft: batch.quantity,
        freeQuantityLeft: batch.freeQuantity,
        isWholesale: true,
        batchId: batch.id,
        batchIndex: idx,
        batchName: wsTitle,
        theme: isOld ? 'amber' : 'purple',
      });
    } else {
      const retailPrice = batch.sellingPrice > 0 ? batch.sellingPrice : (item.sellingPrice || 0);
      const retTitle = isOld
        ? 'පැරණි මිල'
        : (validBatches.length === 2 ? 'අලුත් මිල' : `අලුත් මිල ${String(idx).padStart(2, '0')}`);
      const retBadge = isOld
        ? '📦 පැරණි මිල'
        : (validBatches.length === 2 ? '✨ අලුත් මිල' : `✨ අලුත් මිල ${String(idx).padStart(2, '0')}`);

      options.push({
        id: `opt-retail-${batch.id || idx}`,
        keyShortcut: String(idx + 1),
        type: isOld ? 'old_retail' : 'new_retail',
        titleSinhala: retTitle,
        titleEnglish: isOld ? 'Old Price' : `New Price ${String(idx).padStart(2, '0')}`,
        badgeSinhala: retBadge,
        badgeEnglish: isOld ? 'Old Price' : `New Price ${String(idx).padStart(2, '0')}`,
        price: retailPrice,
        costPrice: batch.buyingPrice,
        quantityLeft: batch.quantity,
        freeQuantityLeft: batch.freeQuantity,
        isWholesale: false,
        batchId: batch.id,
        batchIndex: idx,
        batchName: retTitle,
        theme: isOld ? 'indigo' : (idx === 1 ? 'emerald' : 'cyan'),
      });
    }
  });

  return options;
}

/**
 * Checks whether an item has both old price and new price available to choose.
 * "bill ekata banda ekathu kirimedi parani ha aluth mila dekama athnam pamanak mila thoranna penwanna"
 */
export function hasBothOldAndNewPrices(item: Item, isWholesale: boolean = false): boolean {
  if (item.batches && item.batches.length >= 2) {
    return true;
  }
  const opts = getItemBillingPriceOptions(item, isWholesale);
  if (opts.length >= 2) return true;
  const altOpts = getItemBillingPriceOptions(item, !isWholesale);
  return altOpts.length >= 2;
}

/**
 * Checks whether an item has multiple active price choices for the given billing mode.
 */
export function hasMultipleSellingPrices(item: Item, isWholesale: boolean = false): boolean {
  return hasBothOldAndNewPrices(item, isWholesale);
}

export function hasMultiplePriceOptions(item: Item, isWholesale: boolean = false): boolean {
  return hasBothOldAndNewPrices(item, isWholesale);
}

/**
 * Deducts stock from an item considering FIFO and Free Quantity priorities:
 * 1. Sells from the selected batch or Old Stock's paid quantity first.
 * 2. When paid quantity reaches 0, sells from that batch's free quantity (නොමිලේ ලැබුණ තොගය).
 * 3. When both paid & free stock of Old Stock reach 0, New Batch 01 automatically becomes "පැරණි තොගය" (at its own prices)!
 * 4. Subsequent batches shift forward: "අලුත් තොගය 02" becomes "අලුත් තොගය 01", 03 becomes 02, etc. ("ediriyata thogaya genna").
 */
export function deductItemStockWithBatchRollOver(
  item: Item,
  quantitySold: number,
  preferredBatchId?: string
): { updatedItem: Item; freeQuantityDeducted: number } {
  let qtyNeeded = Math.max(0, Number(quantitySold) || 0);
  if (qtyNeeded <= 0) {
    return { updatedItem: item, freeQuantityDeducted: 0 };
  }

  // Ensure clean batches array
  let batches: ItemBatch[] = normalizeItemBatches(item).map((b) => ({ ...b }));
  let totalFreeDeducted = 0;

  // Helper to deduct from a specific batch: first paid stock, then free stock
  const deductFromBatch = (batch: ItemBatch, needed: number): number => {
    let rem = needed;
    const paidQty = Math.max(0, Number(batch.quantity) || 0);
    if (paidQty > 0) {
      const takePaid = Math.min(rem, paidQty);
      batch.quantity = Math.max(0, Math.round((paidQty - takePaid) * 1000) / 1000);
      rem = Math.max(0, Math.round((rem - takePaid) * 1000) / 1000);
    }
    if (rem > 0) {
      const freeQty = Math.max(0, Number(batch.freeQuantity) || 0);
      if (freeQty > 0) {
        const takeFree = Math.min(rem, freeQty);
        batch.freeQuantity = Math.max(0, Math.round((freeQty - takeFree) * 1000) / 1000);
        totalFreeDeducted = Math.round((totalFreeDeducted + takeFree) * 1000) / 1000;
        rem = Math.max(0, Math.round((rem - takeFree) * 1000) / 1000);
      }
    }
    return rem;
  };

  // 1. If preferredBatchId was specified by cashier, deduct from that batch first
  if (preferredBatchId) {
    const prefIdx = batches.findIndex((b) => b.id === preferredBatchId);
    if (prefIdx !== -1) {
      qtyNeeded = deductFromBatch(batches[prefIdx], qtyNeeded);
    }
  }

  // 2. Deduct remaining needed quantity in FIFO order starting from Old Stock (batches[0])
  if (qtyNeeded > 0) {
    for (let i = 0; i < batches.length; i++) {
      qtyNeeded = deductFromBatch(batches[i], qtyNeeded);
      if (qtyNeeded <= 0) break;
    }
  }

  // 3. Roll-over / Auto-promotion:
  // "parani thogaya awasan unama parani milata labuna nomilaye thogaya alawikaranna
  //  ekath awasan unama aluth thogaya auto parani thogaya lesa namkaranna aluth milatama
  //  thogayak iwarawena wita ediriyata thogaya genna"
  while (
    batches.length > 1 &&
    (Number(batches[0].quantity) || 0) <= 0 &&
    (Number(batches[0].freeQuantity) || 0) <= 0
  ) {
    batches.shift(); // Remove the exhausted old batch
  }

  // Re-index remaining batches so batches[0] is always "පැරණි තොගය" and batches[1..N] are "අලුත් තොගය 01", "02"...
  batches.forEach((b, idx) => {
    b.batchName = getBatchDisplayName(idx);
  });

  // Calculate new total stock and free stock
  const newTotalStock = Math.round(
    batches.reduce((sum, b) => sum + (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0), 0) * 1000
  ) / 1000;
  const newTotalFree = Math.round(
    batches.reduce((sum, b) => sum + (Number(b.freeQuantity) || 0), 0) * 1000
  ) / 1000;

  // Primary item prices update to the current active Old Stock
  const activeOld = batches[0];
  const activeSelling = activeOld && activeOld.sellingPrice > 0 ? activeOld.sellingPrice : item.sellingPrice;
  const activeBuying = activeOld && activeOld.buyingPrice !== undefined ? activeOld.buyingPrice : item.buyingPrice;
  const activeWholesale = activeOld && activeOld.wholesalePrice !== undefined && activeOld.wholesalePrice > 0
    ? activeOld.wholesalePrice
    : item.wholesalePrice;
  const activeMaxDiscPct = activeOld?.maxDiscountPercent !== undefined ? activeOld.maxDiscountPercent : item.maxDiscountPercent;
  const activeMaxDiscAmt = activeOld?.maxDiscountAmount !== undefined ? activeOld.maxDiscountAmount : item.maxDiscountAmount;

  const updatedItem: Item = {
    ...item,
    batches,
    stockQuantity: newTotalStock,
    freeQuantity: newTotalFree,
    sellingPrice: activeSelling,
    buyingPrice: activeBuying,
    wholesalePrice: activeWholesale,
    maxDiscountPercent: activeMaxDiscPct,
    maxDiscountAmount: activeMaxDiscAmt,
    updatedAt: new Date().toISOString(),
  };

  return { updatedItem, freeQuantityDeducted: totalFreeDeducted };
}

/**
 * Legacy compatibility functions
 */
export function getDistinctSellingBatches(item: Item): ItemBatch[] {
  if (!item.batches || item.batches.length <= 1) return [];
  const activeBatches = item.batches.filter((b) => (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0) > 0);
  return activeBatches;
}

export function getAllDistinctBatches(item: Item): ItemBatch[] {
  return getDistinctSellingBatches(item);
}

export function addStockToExistingPrice(
  existingItem: Item,
  quantityToAdd: number,
  freeQuantityToAdd: number = 0
): Item {
  const safeQty = Math.max(0, Number(quantityToAdd) || 0);
  const safeFree = Math.max(0, Number(freeQuantityToAdd) || 0);

  const batches = normalizeItemBatches(existingItem);
  const targetIdx = 0; // Add to current old stock
  batches[targetIdx] = {
    ...batches[targetIdx],
    quantity: Math.round(((Number(batches[targetIdx].quantity) || 0) + safeQty) * 100) / 100,
    freeQuantity: Math.round(((Number(batches[targetIdx].freeQuantity) || 0) + safeFree) * 100) / 100,
  };

  const newTotalStock = Math.round(
    batches.reduce((sum, b) => sum + (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0), 0) * 100
  ) / 100;
  const newFreeStock = Math.round(
    batches.reduce((sum, b) => sum + (Number(b.freeQuantity) || 0), 0) * 100
  ) / 100;

  return {
    ...existingItem,
    stockQuantity: newTotalStock,
    freeQuantity: newFreeStock,
    batches,
    updatedAt: new Date().toISOString(),
  };
}

export function addNewPriceWithTwoTierAveraging(
  existingItem: Item,
  newPriceData: {
    buyingPrice: number;
    sellingPrice: number;
    wholesalePrice?: number;
    newStockQuantity: number;
    freeQuantity?: number;
    maxDiscountAmount?: number;
    maxDiscountPercent?: number;
  }
): Item {
  return addOrUpdateItemBatch(
    existingItem,
    newPriceData.newStockQuantity,
    newPriceData.buyingPrice,
    newPriceData.sellingPrice,
    newPriceData.freeQuantity,
    newPriceData.wholesalePrice,
    newPriceData.maxDiscountAmount,
    newPriceData.maxDiscountPercent
  );
}

export function addOrUpdateItemBatch(
  existingItem: Item,
  quantityToAdd: number,
  buyingPrice: number,
  sellingPrice: number,
  freeQuantityToAdd: number = 0,
  wholesalePrice?: number,
  maxDiscountAmount?: number,
  maxDiscountPercent?: number
): Item {
  const safeQty = Math.max(0, Number(quantityToAdd) || 0);
  const safeFree = Math.max(0, Number(freeQuantityToAdd) || 0);
  const batches = normalizeItemBatches(existingItem);

  const priceDiffers =
    Math.abs((existingItem.sellingPrice || 0) - sellingPrice) >= 0.01 ||
    (wholesalePrice !== undefined && wholesalePrice > 0 && Math.abs((existingItem.wholesalePrice || 0) - wholesalePrice) >= 0.01);
  if (!priceDiffers) {
    return addStockToExistingPrice(existingItem, safeQty, safeFree);
  }

  // Add as a new batch
  const newBatchIndex = batches.length;
  const newBatch: ItemBatch = {
    id: 'batch-new-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    batchName: getBatchDisplayName(newBatchIndex),
    createdAt: new Date().toISOString(),
    buyingPrice,
    sellingPrice,
    wholesalePrice: wholesalePrice || existingItem.wholesalePrice,
    quantity: safeQty,
    freeQuantity: safeFree,
    maxDiscountAmount,
    maxDiscountPercent: maxDiscountPercent !== undefined ? maxDiscountPercent : calculateMaxDiscountPercent(sellingPrice, buyingPrice),
  };

  const finalBatches = [...batches, newBatch];
  const finalTotalStock = Math.round(
    finalBatches.reduce((sum, b) => sum + (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0), 0) * 100
  ) / 100;
  const finalTotalFree = Math.round(
    finalBatches.reduce((sum, b) => sum + (Number(b.freeQuantity) || 0), 0) * 100
  ) / 100;

  return {
    ...existingItem,
    batches: finalBatches,
    stockQuantity: finalTotalStock,
    freeQuantity: finalTotalFree,
    updatedAt: new Date().toISOString(),
  };
}
