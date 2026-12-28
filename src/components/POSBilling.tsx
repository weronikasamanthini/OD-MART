import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Item, CartItem, StoreSettings, Bill, PaymentMethod, ItemCategory, ItemUnit, CreditCustomer, HeldBill, DraftCartData, CreditSettlement, SupplierPaymentRecord } from '../types';
import { findAllBarcodeMatches, playScanBeep, formatLKR } from '../utils/barcodeDecoder';
import {
  appendBill,
  generateInvoiceNumber,
  saveItems,
  loadCustomers,
  findCustomerByPhone,
  saveOrUpdateCustomer,
  getCustomerCreditBalance,
  normalizePhone,
  loadBills,
  getSriLankaDateTime,
  getActiveStorePhone,
  getEffectiveStorePhone,
  loadHeldBills,
  saveHeldBills,
  saveDraftCart,
  loadDraftCart,
  clearDraftCart,
  sortBillsDescending,
  compactBillStoreSettings,
  saveStoreSettings,
} from '../utils/storage';
import { compressUploadedImageFile } from '../utils/productImages';
import { saveBillInstantly, saveItemInstantly, saveAllItemsInstantly } from '../utils/syncService';
import { pushBackHandler, removeBackHandler } from '../utils/backNavigation';
import { getDeviceId, getDeviceTerminalCode } from '../utils/deviceHelper';
import { CameraScannerModal } from './CameraScannerModal';
import { BatchManagementModal } from './BatchManagementModal';
import {
  hasMultipleSellingPrices,
  hasBothOldAndNewPrices,
  addOrUpdateItemBatch,
  getDistinctSellingBatches,
  getItemBillingPriceOptions,
  deductItemStockWithBatchRollOver,
  PriceOption,
} from '../utils/batchPricing';
import { ThermalReceipt } from './ThermalReceipt';
import { PosDebtSupplierPaymentModal } from './PosDebtSupplierPaymentModal';
import { CreditSettlementReceipt } from './CreditSettlementReceipt';
import { SupplierPaymentReceipt } from './SupplierPaymentReceipt';
import { POSBillingModel2 } from './POSBillingModel2';
import confetti from 'canvas-confetti';
import { useLanguage } from '../context/LanguageContext';
import { getLocalizedItemName } from '../utils/bluetoothPrinter';
import {
  Barcode,
  Camera,
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Scale,
  Percent,
  CheckCircle2,
  DollarSign,
  CreditCard,
  Wallet,
  Globe,
  Sparkles,
  ShoppingBag,
  ShoppingCart,
  RotateCcw,
  AlertCircle,
  HelpCircle,
  Share2,
  Boxes,
  Edit3,
  Keyboard,
  ArrowUpDown,
  ArrowRightLeft,
  ArrowLeft,
  Receipt,
  X,
  AlertTriangle,
  Tag,
  Calculator,
  TrendingUp,
  TrendingDown,
  UserCheck,
  UserPlus,
  MapPin,
  Phone,
  User,
  Clock,
  Undo2,
  LayoutGrid,
  QrCode,
  Upload,
  Landmark,
} from 'lucide-react';

interface POSBillingProps {
  items: Item[];
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
  storeSettings: StoreSettings;
  onViewHistory: () => void;
  pendingScanCode?: string | null;
  onClearPendingScanCode?: () => void;
  bills?: Bill[];
  setBills?: React.Dispatch<React.SetStateAction<Bill[]>>;
  activeStorePhone?: string;
  isPosActive?: boolean;
}

export const POSBilling: React.FC<POSBillingProps> = ({
  items,
  setItems,
  storeSettings,
  onViewHistory,
  pendingScanCode,
  onClearPendingScanCode,
  bills,
  setBills,
  activeStorePhone,
  isPosActive = true,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const getBillItemName = (item?: Partial<Item> | null) => getLocalizedItemName(item, language);
  const [barcodeInput, setBarcodeInput] = useState('');
  
  // Restore draft bill if available in storage so switching tabs or page reloads never lose the in-progress bill!
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const draft = loadDraftCart(activeStorePhone);
      return draft && Array.isArray(draft.cart) ? draft.cart : [];
    } catch {
      return [];
    }
  });

  // Held Bills (රඳවා තැබූ බිල්පත්) State
  const [heldBills, setHeldBills] = useState<HeldBill[]>(() => loadHeldBills(activeStorePhone));
  const [isHeldBillsModalOpen, setIsHeldBillsModalOpen] = useState(false);

  // POS Debtor & Supplier Payment State
  const [isDebtSupplierModalOpen, setIsDebtSupplierModalOpen] = useState(false);
  const [activeCreditSettlementReceipt, setActiveCreditSettlementReceipt] = useState<CreditSettlement | null>(null);
  const [activeSupplierPaymentReceipt, setActiveSupplierPaymentReceipt] = useState<SupplierPaymentRecord | null>(null);

  // Multi-item Barcode Match Modal (when barcode <= 8 digits matches multiple products)
  const [multiBarcodeSelectModal, setMultiBarcodeSelectModal] = useState<{
    scannedCode: string;
    items: Item[];
    weightKg?: number;
  } | null>(null);

  // Refs for scrolling to top when a new item is added/scanned
  const desktopCartContainerRef = useRef<HTMLDivElement>(null);
  const mobileCartContainerRef = useRef<HTMLDivElement>(null);

  // Cart displayed with the newly added item at the top (Reverse addition order for UI display only)
  // The underlying `cart` array remains in strict chronological order so printing preserves the exact addition order
  const displayCart = useMemo(() => {
    return cart
      .map((cartItem, originalIdx) => ({
        cartItem,
        originalIdx,
        itemNumberInBill: originalIdx + 1,
        isLatestAdded: originalIdx === cart.length - 1,
      }))
      .reverse();
  }, [cart]);

  // Automatically scroll cart container to top when a new item is added
  useEffect(() => {
    (window as any).__hasActiveCart = cart.length > 0;
    if (cart.length > 0) {
      desktopCartContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      mobileCartContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      setIsMobileScanBilling(false);
      wasMobileBarcodeScanRef.current = false;
    }
    return () => {
      (window as any).__hasActiveCart = false;
    };
  }, [cart.length]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [discountPercent, setDiscountPercent] = useState<number>(() => {
    try {
      const draft = loadDraftCart(activeStorePhone);
      return draft?.discountPercent !== undefined ? draft.discountPercent : (storeSettings.defaultDiscount || 0);
    } catch {
      return storeSettings.defaultDiscount || 0;
    }
  });
  const [discountFixed, setDiscountFixed] = useState<number>(() => {
    try {
      return loadDraftCart(activeStorePhone)?.discountFixed || 0;
    } catch {
      return 0;
    }
  });
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashTendered, setCashTendered] = useState<string>(() => {
    try {
      return loadDraftCart(activeStorePhone)?.cashTendered || '';
    } catch {
      return '';
    }
  });
  const [customerName, setCustomerName] = useState(() => {
    try {
      return loadDraftCart(activeStorePhone)?.customerName || '';
    } catch {
      return '';
    }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    try {
      return loadDraftCart(activeStorePhone)?.customerPhone || '';
    } catch {
      return '';
    }
  });
  const [customerAddress, setCustomerAddress] = useState(() => {
    try {
      return loadDraftCart(activeStorePhone)?.customerAddress || '';
    } catch {
      return '';
    }
  });
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [uploadedQrUrl, setUploadedQrUrl] = useState<string>(() => storeSettings.paymentQrUrl || '');

  useEffect(() => {
    setUploadedQrUrl(storeSettings.paymentQrUrl || '');
  }, [storeSettings.paymentQrUrl]);

  const handleUploadLankaQrImage = async (file: File) => {
    try {
      const dataUrl = await compressUploadedImageFile(file, 560, 0.88);
      const effectivePhone = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());
      const nextSettings: StoreSettings = {
        ...storeSettings,
        phone: effectivePhone,
        paymentQrUrl: dataUrl,
        acceptsQrPayments: true,
        bankDetailsUpdatedAt: new Date().toISOString(),
      };
      setUploadedQrUrl(dataUrl);
      saveStoreSettings(nextSettings, effectivePhone);
      window.dispatchEvent(
        new CustomEvent('sahanya_data_synced', {
          detail: { settings: nextSettings, phone: effectivePhone },
        })
      );
      window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
      setScanStatusMessage({
        text: '✓ LankaQR රූපය සාර්ථකව සුරකින ලදී!',
        type: 'success',
      });
    } catch {
      setScanStatusMessage({
        text: '⚠️ QR රූපය උඩුගත කිරීමට නොහැකි විය. වෙනත් පින්තූරයක් උත්සාහ කරන්න.',
        type: 'error',
      });
    }
  };
  const [existingCustomer, setExistingCustomer] = useState<CreditCustomer | null>(null);
  const [customerPreviousCredit, setCustomerPreviousCredit] = useState<number>(0);
  const [customersList, setCustomersList] = useState<CreditCustomer[]>(() => loadCustomers(activeStorePhone));
  const [showCustomerDropdown, setShowCustomerDropdown] = useState<boolean>(false);
  const [completedBill, setCompletedBill] = useState<Bill | null>(null);
  const [lastCompletedBill, setLastCompletedBill] = useState<Bill | null>(null);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState<boolean>(false);

  const latestIssuedBill = useMemo(() => {
    const effectivePhone = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());
    const source = bills && bills.length > 0 ? bills : loadBills(effectivePhone);
    const combined = lastCompletedBill
      ? [lastCompletedBill, ...(source || []).filter((b) => b.id !== lastCompletedBill.id)]
      : (source || []);
    return sortBillsDescending(combined)[0] || null;
  }, [lastCompletedBill, bills, activeStorePhone]);
  const [scanStatusMessage, setScanStatusMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [billingPriceType, setBillingPriceType] = useState<'retail' | 'wholesale'>(() => {
    try {
      return loadDraftCart(activeStorePhone)?.billingPriceType || 'retail';
    } catch {
      return 'retail';
    }
  });
  const [editingQtyMap, setEditingQtyMap] = useState<Record<number, string>>({});

  useEffect(() => {
    setEditingQtyMap({});
  }, [cart.length]);

  const clearEditingQty = (index: number) => {
    setEditingQtyMap((prev) => {
      if (prev[index] === undefined) return prev;
      const next = { ...prev };
      delete next[index];
      return next;
    });
  };

  // Resolve quantity-based wholesale price tier if defined for an item
  const resolveWholesaleUnitPrice = (
    liveItem: Item,
    qty: number,
    fallbackPrice: number,
    isWholesaleMode: boolean
  ): { price: number; matchedMinQty?: number } => {
    const tiers = liveItem.wholesaleTiers;
    if (!tiers || tiers.length === 0 || qty <= 0) {
      return { price: fallbackPrice };
    }
    const allowInCurrentMode =
      isWholesaleMode ||
      (Boolean(storeSettings?.enableWholesaleTab) && liveItem.wholesaleEnabled === true);
    if (!allowInCurrentMode) {
      return { price: fallbackPrice };
    }
    const minBreakAllowed = isWholesaleMode ? 0 : 1;
    const matched = [...tiers]
      .filter((t) => Number(t.minQty) > minBreakAllowed && Number(t.unitPrice) > 0)
      .sort((a, b) => Number(b.minQty) - Number(a.minQty))
      .find((t) => qty >= Number(t.minQty));
    if (matched) {
      return {
        price: Math.round(Number(matched.unitPrice) * 100) / 100,
        matchedMinQty: Number(matched.minQty),
      };
    }
    return { price: fallbackPrice };
  };

  // Compute quantity-based price tiers expressed explicitly as discounts from the base selling price
  const getQuantityTierDiscountOptions = (
    liveItem: Item,
    currentQty: number,
    basePriceOverride?: number
  ) => {
    const tiers = liveItem.wholesaleTiers;
    if (!Array.isArray(tiers) || tiers.length === 0) return [];
    const basePrice =
      basePriceOverride && basePriceOverride > 0
        ? basePriceOverride
        : Number(liveItem.sellingPrice) || 0;
    if (basePrice <= 0) return [];
    const safeQty = currentQty > 0 ? currentQty : 1;
    return [...tiers]
      .filter(
        (t) =>
          Number(t.minQty) > 0 &&
          Number(t.unitPrice) > 0 &&
          Number(t.unitPrice) < basePrice
      )
      .sort((a, b) => Number(a.minQty) - Number(b.minQty))
      .map((t) => {
        const minQty = Number(t.minQty);
        const tierUnitPrice = Math.round(Number(t.unitPrice) * 100) / 100;
        const unitDiscount = Math.round((basePrice - tierUnitPrice) * 100) / 100;
        const discountPercent = Math.round((unitDiscount / basePrice) * 1000) / 10;
        return {
          id: t.id || `tier-${minQty}-${tierUnitPrice}`,
          minQty,
          basePrice,
          tierUnitPrice,
          unitDiscount,
          discountPercent,
          totalDiscountForQty: Math.round(unitDiscount * safeQty * 100) / 100,
          totalDiscountAtMinQty: Math.round(unitDiscount * minQty * 100) / 100,
          isMatched: currentQty >= minQty,
        };
      });
  };

  const isMatchingConfiguredTierDiscount = (
    liveItem: Item,
    qty: number,
    unitPrice: number,
    discAmt: number,
    discPct: number
  ): boolean => {
    if (discAmt <= 0 && discPct <= 0) return false;
    const opts = getQuantityTierDiscountOptions(liveItem, qty, unitPrice);
    if (opts.length === 0) return false;
    return opts.some(
      (opt) =>
        qty >= opt.minQty &&
        ((discAmt > 0 && Math.abs(discAmt - opt.totalDiscountForQty) <= 0.5) ||
          (discPct > 0 && Math.abs(discPct - opt.discountPercent) <= 0.25))
    );
  };

  // Core pricing resolver for an item: calculates Old & New Retail and Old & New Wholesale prices
  const getItemPricingTiers = (liveItem: Item, target?: CartItem) => {
    const batches = liveItem.batches && liveItem.batches.length > 0 ? liveItem.batches : [];
    const bOld = batches.length > 0 ? batches[0] : null;
    const bNew = batches.length > 1 ? batches[batches.length - 1] : bOld;

    const oldRetail = bOld && bOld.sellingPrice > 0 ? bOld.sellingPrice : (liveItem.sellingPrice || target?.unitPrice || 0);
    const newRetail = bNew && bNew.sellingPrice > 0 ? bNew.sellingPrice : (liveItem.sellingPrice || target?.unitPrice || 0);

    const oldWs = bOld?.wholesalePrice && bOld.wholesalePrice > 0
      ? bOld.wholesalePrice
      : (liveItem.wholesalePrice && liveItem.wholesalePrice > 0
          ? (bNew && bNew.sellingPrice > 0 && bOld ? Math.round(bOld.sellingPrice * (liveItem.wholesalePrice / bNew.sellingPrice) * 100) / 100 : liveItem.wholesalePrice)
          : Math.max(bOld?.buyingPrice || liveItem.buyingPrice || 0, Math.round(oldRetail * 0.9 * 100) / 100));

    const newWs = bNew?.wholesalePrice && bNew.wholesalePrice > 0
      ? bNew.wholesalePrice
      : (liveItem.wholesalePrice && liveItem.wholesalePrice > 0
          ? liveItem.wholesalePrice
          : Math.max(bNew?.buyingPrice || liveItem.buyingPrice || 0, Math.round(newRetail * 0.9 * 100) / 100));

    return {
      batches,
      bOld,
      bNew,
      oldRetail,
      newRetail,
      oldWs,
      newWs,
      hasOldStock: bOld ? Number(bOld.quantity) > 0 : false,
      hasMultipleTiers: batches.length >= 2,
    };
  };

  // Direct updater for a cart item's price mode (retail vs wholesale) and tier (old vs new price)
  const updateCartItemPricing = (idx: number, isWholesale: boolean, tier: 'old' | 'new') => {
    setCart((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const liveItem = items.find((i) => i.id === target.item.id || (Boolean(target.item.barcode) && i.barcode === target.item.barcode)) || target.item;
      const { bOld, bNew, oldRetail, newRetail, oldWs, newWs } = getItemPricingTiers(liveItem, target);
      const chosenBatch = tier === 'old' ? bOld : bNew;

      const basePrice = isWholesale
        ? (tier === 'old' ? oldWs : newWs)
        : (tier === 'old' ? oldRetail : newRetail);
      const resolvedTier = isWholesale
        ? resolveWholesaleUnitPrice(liveItem, target.quantity, basePrice, true)
        : { price: basePrice };
      const newPrice = resolvedTier.price;

      const newCostPrice = chosenBatch?.buyingPrice !== undefined
        ? chosenBatch.buyingPrice
        : (liveItem.buyingPrice || target.costPrice || 0);

      const newBatchName = isWholesale
        ? (resolvedTier.matchedMinQty
            ? `තොග මිල (${resolvedTier.matchedMinQty}+)`
            : (tier === 'old' ? 'පැරණි මිල (තොග)' : 'අලුත් මිල (තොග)'))
        : (tier === 'old' ? 'පැරණි මිල' : 'අලුත් මිල');

      const gross = Math.round(target.quantity * newPrice * 100) / 100;
      const discAmt = target.discountPercent && target.discountPercent > 0
        ? Math.round(((gross * target.discountPercent) / 100) * 100) / 100
        : 0;

      const updated = [...prev];
      updated[idx] = {
        ...target,
        item: liveItem,
        unitPrice: newPrice,
        costPrice: newCostPrice,
        batchId: chosenBatch?.id || target.batchId,
        batchName: newBatchName,
        isWholesale,
        discount: discAmt,
        total: Math.max(0, gross - discAmt),
      };
      return updated;
    });
  };

  // Toggle cart item wholesale vs retail price with one click
  const toggleCartItemWholesale = (idx: number) => {
    setCart((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const willBeWholesale = !target.isWholesale;
      const liveItem = items.find((i) => i.id === target.item.id || (Boolean(target.item.barcode) && i.barcode === target.item.barcode)) || target.item;
      const { bNew, hasMultipleTiers, bOld, oldRetail, newRetail, oldWs, newWs } = getItemPricingTiers(liveItem, target);
      const isNewTier = hasMultipleTiers && (
        (bNew && target.batchId === bNew.id) ||
        (target.batchName && target.batchName.includes('අලුත්'))
      );
      const tier: 'old' | 'new' = isNewTier ? 'new' : 'old';
      const chosenBatch = tier === 'old' ? bOld : bNew;

      const basePrice = willBeWholesale
        ? (tier === 'old' ? oldWs : newWs)
        : (tier === 'old' ? oldRetail : newRetail);
      const resolvedTier = willBeWholesale
        ? resolveWholesaleUnitPrice(liveItem, target.quantity, basePrice, true)
        : { price: basePrice };
      const newPrice = resolvedTier.price;

      const newCostPrice = chosenBatch?.buyingPrice !== undefined
        ? chosenBatch.buyingPrice
        : (liveItem.buyingPrice || target.costPrice || 0);

      const newBatchName = willBeWholesale
        ? (resolvedTier.matchedMinQty
            ? `තොග මිල (${resolvedTier.matchedMinQty}+)`
            : (tier === 'old' ? 'පැරණි මිල (තොග)' : 'අලුත් මිල (තොග)'))
        : (tier === 'old' ? 'පැරණි මිල' : 'අලුත් මිල');

      const gross = Math.round(target.quantity * newPrice * 100) / 100;
      const discAmt = target.discountPercent && target.discountPercent > 0
        ? Math.round(((gross * target.discountPercent) / 100) * 100) / 100
        : 0;

      const updated = [...prev];
      updated[idx] = {
        ...target,
        item: liveItem,
        unitPrice: newPrice,
        costPrice: newCostPrice,
        batchId: chosenBatch?.id || target.batchId,
        batchName: newBatchName,
        isWholesale: willBeWholesale,
        discount: discAmt,
        total: Math.max(0, gross - discAmt),
      };
      return updated;
    });
  };

  // Switch global billing mode between retail and wholesale for NEW items added from now on
  // (Do NOT overwrite prices of items already added to the bill)
  const handleSwitchBillingPriceType = (newType: 'retail' | 'wholesale') => {
    setBillingPriceType(newType);

    setScanStatusMessage({
      text: newType === 'wholesale'
        ? '📦 තොග මිල මාදිලිය සක්‍රීය විය — මින් ඉදිරියට එක් කරන භාණ්ඩ තොග මිලට එක්වේ'
        : '🏷️ සිල්ලර මිල මාදිලිය සක්‍රීය විය — මින් ඉදිරියට එක් කරන භාණ්ඩ සිල්ලර මිලට එක්වේ',
      type: 'info',
    });
  };

  // Apply a specific PriceOption directly to a cart item
  const applyPriceOptionToCartItem = (idx: number, opt: PriceOption) => {
    setCart((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const newPrice = opt.price;
      const newCostPrice = opt.costPrice;
      const newBatchId = opt.batchId || target.batchId;
      const newBatchName = opt.badgeSinhala || opt.batchName;
      const willBeWholesale = opt.isWholesale;

      const gross = Math.round(target.quantity * newPrice * 100) / 100;
      const discAmt = target.discountPercent && target.discountPercent > 0
        ? Math.round(((gross * target.discountPercent) / 100) * 100) / 100
        : 0;
      const updated = [...prev];
      updated[idx] = {
        ...target,
        unitPrice: newPrice,
        costPrice: newCostPrice,
        batchId: newBatchId,
        batchName: newBatchName,
        isWholesale: willBeWholesale,
        discount: discAmt,
        total: Math.max(0, gross - discAmt),
      };
      return updated;
    });
  };

  // Switch cart item price mode between 'old' (පැරණි මිල), 'new' (නව තොග මිල), and 'wholesale' (තොග මිල)
  const setCartItemPriceMode = (idx: number, mode: 'old' | 'new' | 'wholesale') => {
    setCart((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const distinct = getDistinctSellingBatches(target.item);
      const oldBatch = distinct.length > 1 ? distinct[0] : null;
      const newBatch = distinct.length > 1 ? distinct[distinct.length - 1] : null;

      let newPrice = target.unitPrice;
      let newBatchName = target.batchName;
      let willBeWholesale = false;

      if (mode === 'wholesale') {
        const liveItem = items.find((i) => i.id === target.item.id || (Boolean(target.item.barcode) && i.barcode === target.item.barcode)) || target.item;
        const itemWs = liveItem.wholesalePrice && liveItem.wholesalePrice > 0 ? liveItem.wholesalePrice : undefined;
        const baseWs = itemWs || (oldBatch?.wholesalePrice && oldBatch.wholesalePrice > 0 ? oldBatch.wholesalePrice : target.unitPrice);
        const resolvedTier = resolveWholesaleUnitPrice(liveItem, target.quantity, baseWs, true);
        newPrice = resolvedTier.price;
        newBatchName = resolvedTier.matchedMinQty
          ? `තොග මිල (${resolvedTier.matchedMinQty}+)`
          : 'තොග මිල (Wholesale)';
        willBeWholesale = true;
      } else if (mode === 'old') {
        if (!oldBatch) return prev;
        newPrice = oldBatch.sellingPrice;
        newBatchName = oldBatch.batchName || 'පැරණි මිල (Old Price)';
        willBeWholesale = false;
      } else {
        newPrice = newBatch ? newBatch.sellingPrice : target.item.sellingPrice;
        newBatchName = newBatch?.batchName || 'නව තොග මිල';
        willBeWholesale = false;
      }

      const gross = Math.round(target.quantity * newPrice * 100) / 100;
      const discAmt = target.discountPercent && target.discountPercent > 0 ? Math.round(((gross * target.discountPercent) / 100) * 100) / 100 : 0;
      const updated = [...prev];
      updated[idx] = {
        ...target,
        unitPrice: newPrice,
        isWholesale: willBeWholesale,
        batchName: newBatchName,
        discount: discAmt,
        total: Math.max(0, gross - discAmt),
      };
      return updated;
    });
  };

  // Sync customers when window gains focus or payment method changes
  useEffect(() => {
    setCustomersList(loadCustomers());
  }, [paymentMethod]);

  // Autocomplete suggestions based on typed phone or name
  const filteredCustomerSuggestions = useMemo(() => {
    const q = customerPhone.trim().toLowerCase();
    if (!q) return customersList.slice(0, 6);
    const cleanQ = normalizePhone(q);
    return customersList.filter((c) => {
      const matchPhone = cleanQ ? normalizePhone(c.phone).includes(cleanQ) : false;
      const matchName = c.name.toLowerCase().includes(q);
      const matchAddress = c.address ? c.address.toLowerCase().includes(q) : false;
      return matchPhone || matchName || matchAddress;
    }).slice(0, 6);
  }, [customerPhone, customersList]);

  // Phone input handler with auto-fill
  const handlePhoneInputChange = (inputVal: string) => {
    setCustomerPhone(inputVal);
    setShowCustomerDropdown(true);

    const found = findCustomerByPhone(inputVal, customersList);
    if (found) {
      setExistingCustomer(found);
      setCustomerName(found.name);
      setCustomerAddress(found.address || '');
      const creditInfo = getCustomerCreditBalance(found.phone, bills || loadBills());
      setCustomerPreviousCredit(creditInfo.previousBalance);
    } else {
      setExistingCustomer(null);
      setCustomerPreviousCredit(0);
    }
  };

  const handleSelectCustomer = (cust: CreditCustomer) => {
    setCustomerPhone(cust.phone);
    setCustomerName(cust.name);
    setCustomerAddress(cust.address || '');
    setExistingCustomer(cust);
    const creditInfo = getCustomerCreditBalance(cust.phone, bills || loadBills());
    setCustomerPreviousCredit(creditInfo.previousBalance);
    setShowCustomerDropdown(false);
  };

  // Auto-clear scan status message after 5 seconds
  useEffect(() => {
    if (scanStatusMessage) {
      const timer = setTimeout(() => {
        setScanStatusMessage(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [scanStatusMessage]);

  // Discount Modal State & Refs
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState<boolean>(false);
  const [tempDiscountValue, setTempDiscountValue] = useState<string>('');
  const [tempDiscountType, setTempDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const discountModalInputRef = useRef<HTMLInputElement>(null);
  
  // Quick Item Adjustment Modal (Quantity, Price, and Discount adjust via Keyboard or Mouse)
  const [itemAdjustModal, setItemAdjustModal] = useState<{
    item: Item;
    quantity: string;
    unitPrice: string;
    isExistingInCart: boolean;
    discountPercent?: string;
    discountAmount?: string;
    initialFocus?: 'qty' | 'price' | 'discount';
    selectedBatchId?: string;
    selectedBatchName?: string;
    costPrice?: number;
    isWholesale?: boolean;
    cartIndex?: number;
  } | null>(null);
  const adjustQtyInputRef = useRef<HTMLInputElement>(null);
  const adjustPriceInputRef = useRef<HTMLInputElement>(null);
  const adjustDiscountPercentInputRef = useRef<HTMLInputElement>(null);
  const adjustDiscountAmountInputRef = useRef<HTMLInputElement>(null);
  const [showWholesaleInAdjustModal, setShowWholesaleInAdjustModal] = useState<boolean>(false);

  // Active selected cart item index for keyboard editing (F1)
  const [selectedCartIndex, setSelectedCartIndex] = useState<number | null>(null);
  
  // Stock In Mode State
  const [posMode, setPosMode] = useState<'billing' | 'restock'>('billing');
  // Alternative POS Dashboard Model ('classic' = Model 1 dark default, 'grid' = Model 2 white 5-column visual grid)
  const [posDashboardModel, setPosDashboardModel] = useState<'classic' | 'grid'>(() => {
    try {
      return localStorage.getItem('pos_dashboard_model_v1') === 'grid' ? 'grid' : 'classic';
    } catch {
      return 'classic';
    }
  });
  const switchPosDashboardModel = (next: 'classic' | 'grid') => {
    setPosDashboardModel(next);
    try {
      localStorage.setItem('pos_dashboard_model_v1', next);
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent('sahanya_pos_dashboard_model_changed', { detail: { model: next } }));
    } catch {}
  };
  const handleUpdateItemImage = (targetItem: Item, newImageUrl: string | null) => {
    const effPhone = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());
    const nowIso = new Date().toISOString();
    let updatedTarget: Item | null = null;
    setItems((prev) => {
      const next = prev.map((it) => {
        if (it.id === targetItem.id || (Boolean(targetItem.barcode) && it.barcode === targetItem.barcode)) {
          const copy: Item = { ...it, storePhone: effPhone, updatedAt: nowIso };
          if (newImageUrl) copy.imageUrl = newImageUrl;
          else delete copy.imageUrl;
          updatedTarget = copy;
          return copy;
        }
        return it;
      });
      saveItems(next, effPhone);
      return next;
    });
    setCart((prev) =>
      prev.map((ci) => {
        if (ci.item.id === targetItem.id || (Boolean(targetItem.barcode) && ci.item.barcode === targetItem.barcode)) {
          const copyItem: Item = { ...ci.item };
          if (newImageUrl) copyItem.imageUrl = newImageUrl;
          else delete copyItem.imageUrl;
          return { ...ci, item: copyItem };
        }
        return ci;
      })
    );
    if (updatedTarget) {
      saveItemInstantly(updatedTarget, effPhone).catch(() => {});
    }
  };
  const [restockModalItem, setRestockModalItem] = useState<Item | null>(null);
  const [restockQtyInput, setRestockQtyInput] = useState<string>('10');
  const [restockBuyingPrice, setRestockBuyingPrice] = useState<number>(0);
  const [restockSellingPrice, setRestockSellingPrice] = useState<number>(0);

  // Quick Register New Item Modal (when unknown barcode is scanned in Billing or Restock Mode)
  const [newProductQuickModal, setNewProductQuickModal] = useState<{
    barcode: string;
    nameSinhala: string;
    nameEnglish: string;
    category: ItemCategory;
    unit: ItemUnit;
    isWeighed: boolean;
    buyingPrice: number;
    sellingPrice: number;
    wholesalePrice?: number;
    maxDiscountAmount?: number;
    maxDiscountPercent?: number;
    stockQuantity: number;
    onlineAvailable?: boolean;
    addToCartAfterAdd?: boolean;
  } | null>(null);

  // Dedicated Minimal Price Selection Card Modal
  // "bill ekata banda ekathu kirimedi parani ha aluth mila dekama athnam pamanak mila thoranna penwanna"
  // "mila thorana card eke sillara thoga button dekak danna sillara theruwama parani mila ha aluth mila thoranna ha thoga mila theruwama parani thogamila ha aluth toga mila thoranna penwanna mema card eke wenath kisidu deyak penwanna epa theru pasu bill ekata ekathu karanna"
  const [priceSelectionModal, setPriceSelectionModal] = useState<{
    item: Item;
    quantity?: number;
    scannedBarcode?: string;
    isWholesale: boolean;
  } | null>(null);
  const [priceSelectionTab, setPriceSelectionTab] = useState<'retail' | 'wholesale'>('retail');
  const [priceSelectionQty, setPriceSelectionQty] = useState<number>(1);
  const [priceSelectionCustomPrice, setPriceSelectionCustomPrice] = useState<string>('');
  const [showPriceSelectionCustom, setShowPriceSelectionCustom] = useState<boolean>(false);
  const priceSelectionModalRef = useRef(priceSelectionModal);
  priceSelectionModalRef.current = priceSelectionModal;
  const priceSelectionTabRef = useRef(priceSelectionTab);
  priceSelectionTabRef.current = priceSelectionTab;
  const priceSelectionQtyRef = useRef(priceSelectionQty);
  priceSelectionQtyRef.current = priceSelectionQty;
  const showPriceSelectionCustomRef = useRef(showPriceSelectionCustom);
  showPriceSelectionCustomRef.current = showPriceSelectionCustom;

  const openPriceSelectionCard = (item: Item, quantity: number = 1, scannedBarcode?: string, isWholesale: boolean = false) => {
    const initQty = quantity > 0 ? quantity : (item.isWeighed ? 1.0 : 1);
    setPriceSelectionTab(isWholesale ? 'wholesale' : 'retail');
    setPriceSelectionQty(initQty);
    priceSelectionQtyRef.current = initQty;
    setShowPriceSelectionCustom(false);
    setPriceSelectionCustomPrice('');
    setPriceSelectionModal({
      item,
      quantity: initQty,
      scannedBarcode,
      isWholesale,
    });
  };

  const [batchEditModalItem, setBatchEditModalItem] = useState<{ item: Item; cartIndex: number } | null>(null);
  const [isMobilePaymentOpen, setIsMobilePaymentOpen] = useState<boolean>(false);
  const [isMobileFullBilling, setIsMobileFullBilling] = useState<boolean>(false);
  const [isMobileScanBilling, setIsMobileScanBilling] = useState<boolean>(false);
  const wasMobileBarcodeScanRef = useRef<boolean>(false);
  const [mobileCartPos, setMobileCartPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 16, y: 520 };
    return { x: 16, y: Math.max(80, window.innerHeight - 88) };
  });
  const cartDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const clampCartPos = () => {
      setMobileCartPos((prev) => ({
        x: Math.min(Math.max(8, prev.x), Math.max(8, window.innerWidth - 96)),
        y: Math.min(Math.max(8, prev.y), Math.max(8, window.innerHeight - 68)),
      }));
    };
    window.addEventListener('resize', clampCartPos);
    return () => window.removeEventListener('resize', clampCartPos);
  }, []);

  // Focus the item's quantity window immediately upon scanning with text selected (Desktop only)
  const focusItemQuantityInput = (cartIndex: number) => {
    if (isPhoneOrTouchDevice()) return;
    setTimeout(() => {
      const desktopEl = document.getElementById(`cart-qty-input-${cartIndex}`) as HTMLInputElement | null;
      const mobileEl = document.getElementById(`mobile-cart-qty-input-${cartIndex}`) as HTMLInputElement | null;
      const targetEl = desktopEl || mobileEl;
      if (targetEl) {
        targetEl.focus();
        targetEl.select();
      }
    }, 40);
  };

  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const [showProductList, setShowProductList] = useState<boolean>(false);

  // Register mobile/browser back button handlers for POS sub-views and modals
  useEffect(() => {
    if (showProductList) pushBackHandler('pos-product-list', () => setShowProductList(false));
    else removeBackHandler('pos-product-list');
  }, [showProductList]);

  useEffect(() => {
    if (isMobilePaymentOpen) pushBackHandler('pos-mobile-payment', () => setIsMobilePaymentOpen(false));
    else removeBackHandler('pos-mobile-payment');
  }, [isMobilePaymentOpen]);

  useEffect(() => {
    if (isHeldBillsModalOpen) pushBackHandler('pos-held-bills', () => setIsHeldBillsModalOpen(false));
    else removeBackHandler('pos-held-bills');
  }, [isHeldBillsModalOpen]);

  useEffect(() => {
    if (isDebtSupplierModalOpen) pushBackHandler('pos-debt-supplier', () => setIsDebtSupplierModalOpen(false));
    else removeBackHandler('pos-debt-supplier');
  }, [isDebtSupplierModalOpen]);

  useEffect(() => {
    if (priceSelectionModal) pushBackHandler('pos-price-modal', () => setPriceSelectionModal(null));
    else removeBackHandler('pos-price-modal');
  }, [priceSelectionModal]);

  useEffect(() => {
    if (completedBill) pushBackHandler('pos-completed-bill', () => setCompletedBill(null));
    else removeBackHandler('pos-completed-bill');
  }, [completedBill]);

  // Keyboard navigation & highlight state in Product List Catalog
  const [highlightedProductIndex, setHighlightedProductIndex] = useState<number | null>(null);
  const highlightedProductIndexRef = useRef<number | null>(null);
  highlightedProductIndexRef.current = highlightedProductIndex;

  // Stable refs for keyboard listener to prevent destroying/re-attaching listener on every keystroke
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const posModeRef = useRef(posMode);
  posModeRef.current = posMode;
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  const cashTenderedRef = useRef(cashTendered);
  cashTenderedRef.current = cashTendered;
  const itemAdjustModalRef = useRef(itemAdjustModal);
  itemAdjustModalRef.current = itemAdjustModal;
  const restockModalItemRef = useRef(restockModalItem);
  restockModalItemRef.current = restockModalItem;
  const newProductQuickModalRef = useRef(newProductQuickModal);
  newProductQuickModalRef.current = newProductQuickModal;
  const completedBillRef = useRef(completedBill);
  completedBillRef.current = completedBill;
  const isCameraOpenRef = useRef(isCameraOpen);
  isCameraOpenRef.current = isCameraOpen;
  const isDiscountModalOpenRef = useRef(isDiscountModalOpen);
  isDiscountModalOpenRef.current = isDiscountModalOpen;
  const multiBarcodeSelectModalRef = useRef(multiBarcodeSelectModal);
  multiBarcodeSelectModalRef.current = multiBarcodeSelectModal;
  const isExternalModalOpenRef = useRef(false);
  isExternalModalOpenRef.current = Boolean(
    isHeldBillsModalOpen ||
    isDebtSupplierModalOpen ||
    activeCreditSettlementReceipt ||
    activeSupplierPaymentReceipt ||
    isMobilePaymentOpen
  );
  const selectedCartIndexRef = useRef(selectedCartIndex);
  selectedCartIndexRef.current = selectedCartIndex;
  const billingPriceTypeRef = useRef(billingPriceType);
  billingPriceTypeRef.current = billingPriceType;
  const isPosActiveRef = useRef(isPosActive);
  isPosActiveRef.current = isPosActive;

  // Fresh callback refs for global keyboard listener & async scanner callbacks
  const handleBarcodeSubmitRef = useRef<(codeToProcess?: string) => void>(() => {});
  const addItemToCartRef = useRef<(...args: any[]) => boolean>(() => false);
  const openPriceSelectionCardRef = useRef<(item: Item, quantity?: number, scannedBarcode?: string, isWholesale?: boolean) => void>(() => {});
  const handleProductNavigationRef = useRef<(key: 'Control' | 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Tab' | 'ShiftTab' | 'Enter') => boolean>(() => false);
  const handleCheckoutRef = useRef<(autoPrint?: boolean, overrideMethod?: PaymentMethod) => void>(() => {});
  const openDiscountModalRef = useRef<() => void>(() => {});
  const focusSearchInputRef = useRef<(force?: boolean) => void>(() => {});

  const productCardsRef = useRef<(HTMLDivElement | null)[]>([]);

  // Filter products for quick grid (computed early so keyboard listener has access)
  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (selectedCategory === 'All' && !q) {
      return items;
    }
    const qDigits = q.replace(/\D/g, '');
    return items.filter((item) => {
      const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!q) return true;

      const itemBc = (item.barcode || '').toLowerCase().trim();
      const itemBcDigits = itemBc.replace(/\D/g, '');

      const matchesBarcode =
        itemBc.includes(q) ||
        (q.length >= 8 && itemBc.length >= 8 && (q.startsWith(itemBc) || itemBc.startsWith(q) || q.substring(0, 8) === itemBc.substring(0, 8))) ||
        (qDigits.length >= 8 && itemBcDigits.length >= 8 && (qDigits.startsWith(itemBcDigits) || itemBcDigits.startsWith(qDigits) || qDigits.substring(0, 8) === itemBcDigits.substring(0, 8)));

      return (
        matchesBarcode ||
        item.nameSinhala.toLowerCase().includes(q) ||
        item.nameEnglish.toLowerCase().includes(q) ||
        (item.itemNumber !== undefined && (
          String(item.itemNumber) === q ||
          `#${item.itemNumber}` === q ||
          String(item.itemNumber).startsWith(q)
        ))
      );
    });
  }, [items, selectedCategory, searchQuery]);

  // Pre-compute old-batch selling prices once per items change for instant product grid rendering
  const oldBatchPriceByItemId = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((item) => {
      if (item.batches && item.batches.length > 1) {
        const distinct = getDistinctSellingBatches(item);
        if (distinct.length > 1 && distinct[0].sellingPrice !== item.sellingPrice) {
          map.set(item.id, distinct[0].sellingPrice);
        }
      }
    });
    return map;
  }, [items]);

  const filteredProductsRef = useRef<Item[]>(filteredProducts);
  filteredProductsRef.current = filteredProducts;

  const showProductListRef = useRef<boolean>(showProductList);
  showProductListRef.current = showProductList;

  const lastMousePosRef = useRef({ x: 0, y: 0 });

  // Grid column count helper for ArrowUp / ArrowDown navigation
  const getGridColumnCount = () => {
    const cards = productCardsRef.current;
    if (!cards || cards.length < 2) return 4;
    const first = cards[0];
    if (!first) return 4;
    const firstTop = first.offsetTop;
    for (let i = 1; i < cards.length; i++) {
      const c = cards[i];
      if (c && Math.abs(c.offsetTop - firstTop) > 10) {
        return i; // exact column count
      }
    }
    return cards.length || 4;
  };

  // Product Navigation via Ctrl, Arrow Keys, Tab, Shift+Tab, and Enter
  const handleProductNavigation = (
    key: 'Control' | 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Tab' | 'ShiftTab' | 'Enter'
  ): boolean => {
    const prods = filteredProductsRef.current;
    if (!showProductListRef.current || prods.length === 0) return false;

    const total = prods.length;

    if (key === 'Control') {
      const cur = highlightedProductIndexRef.current;
      const next = cur !== null && cur >= 0 && cur < total ? cur : 0;
      setHighlightedProductIndex(next);
      highlightedProductIndexRef.current = next;
      return true;
    }

    if (key === 'Enter') {
      const cur = highlightedProductIndexRef.current;
      if (cur !== null && prods[cur]) {
        const chosen = prods[cur];
        const isWholesale = billingPriceTypeRef.current === 'wholesale';
        if (isPhoneOrTouchDevice() || hasBothOldAndNewPrices(chosen, isWholesale)) {
          openPriceSelectionCard(chosen, 1, undefined, isWholesale);
        } else {
          const added = addItemToCart(chosen, 1, undefined, undefined, false, undefined, undefined, undefined, isWholesale);
          if (added) {
            playScanBeep('success');
            setScanStatusMessage({
              text: isWholesale
                ? `✓ තොග මිලට එක්විය: ${chosen.nameSinhala} x 1 (Rs. ${formatLKR(chosen.wholesalePrice || chosen.sellingPrice)})`
                : `✓ එකතු කරන ලදී: ${chosen.nameSinhala} x 1 (Rs. ${formatLKR(chosen.sellingPrice)})`,
              type: 'success',
            });
            setShowProductList(false);
            focusSearchInput();
          }
        }
        setSearchQuery('');
        setHighlightedProductIndex(null);
        highlightedProductIndexRef.current = null;
        return true;
      }
      return false;
    }

    // 1-by-1 Item Navigation with Tab / Arrow keys
    const cur = highlightedProductIndexRef.current;
    let newIndex = 0;
    const cols = getGridColumnCount();

    if (key === 'ArrowRight' || key === 'Tab') {
      // Step forward strictly 1 item at a time
      newIndex = cur === null ? 0 : (cur + 1) % total;
    } else if (key === 'ArrowLeft' || key === 'ShiftTab') {
      // Step backward strictly 1 item at a time
      newIndex = cur === null ? total - 1 : (cur - 1 + total) % total;
    } else if (key === 'ArrowDown') {
      if (cur === null) {
        newIndex = 0;
      } else if (cur + cols < total) {
        newIndex = cur + cols;
      } else {
        newIndex = (cur + 1) % total;
      }
    } else if (key === 'ArrowUp') {
      if (cur === null) {
        newIndex = total - 1;
      } else if (cur - cols >= 0) {
        newIndex = cur - cols;
      } else {
        newIndex = (cur - 1 + total) % total;
      }
    }

    setHighlightedProductIndex(newIndex);
    highlightedProductIndexRef.current = newIndex;
    return true;
  };

  // Reset or clamp highlight when product list toggles or filtered list changes
  useEffect(() => {
    if (!showProductList) {
      setHighlightedProductIndex(null);
      highlightedProductIndexRef.current = null;
    }
  }, [showProductList]);

  useEffect(() => {
    if (highlightedProductIndex !== null) {
      if (filteredProducts.length === 0) {
        setHighlightedProductIndex(null);
        highlightedProductIndexRef.current = null;
      } else if (highlightedProductIndex >= filteredProducts.length) {
        const adjusted = filteredProducts.length - 1;
        setHighlightedProductIndex(adjusted);
        highlightedProductIndexRef.current = adjusted;
      }
    }
  }, [filteredProducts.length, highlightedProductIndex]);

  // Instant scroll highlighted card into view without animation lag
  useEffect(() => {
    if (showProductList && highlightedProductIndex !== null && productCardsRef.current[highlightedProductIndex]) {
      productCardsRef.current[highlightedProductIndex]?.scrollIntoView({
        behavior: 'auto',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [highlightedProductIndex, showProductList]);

  // Helper to check if running on a phone/touch/small screen device
  const isPhoneOrTouchDevice = () => {
    if (typeof window === 'undefined') return false;
    const isMobileUA =
      typeof navigator !== 'undefined' &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    const hasTouch =
      'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
    const isSmallScreen = window.innerWidth < 768;
    return isMobileUA || hasTouch || isSmallScreen;
  };

  // Helper: auto focus Barcode / Product Search input after adding any item (Desktop with scanner/physical keyboard only!)
  const focusSearchInput = (force = false) => {
    if (!isPosActiveRef.current) {
      return;
    }
    // If Price Selection Modal is open, never steal focus!
    if (priceSelectionModalRef.current) {
      return;
    }
    // On phones/touch screens, NEVER auto-focus programmatically, as it pops up the soft keyboard
    if (!force && isPhoneOrTouchDevice()) {
      return;
    }
    // Prevent stealing focus if user is actively interacting with another input or textarea
    const activeEl = document.activeElement;
    if (!force && activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
      if (activeEl !== searchInputRef.current && activeEl !== barcodeInputRef.current) {
        return;
      }
    }
    requestAnimationFrame(() => {
      if (!isPosActiveRef.current || priceSelectionModalRef.current) {
        return;
      }
      const currentActive = document.activeElement;
      if (!force && currentActive && (currentActive.tagName === 'INPUT' || currentActive.tagName === 'TEXTAREA' || currentActive.tagName === 'SELECT')) {
        if (currentActive !== searchInputRef.current && currentActive !== barcodeInputRef.current) {
          return;
        }
      }
      if (searchInputRef.current) {
        searchInputRef.current.focus();
        searchInputRef.current.select();
      } else if (barcodeInputRef.current) {
        barcodeInputRef.current.focus();
        barcodeInputRef.current.select();
      }
    });
  };
  focusSearchInputRef.current = focusSearchInput;

  // Optional helper to focus cash input when user explicitly invokes cash shortcut [F4]
  const focusCashInput = (force = false) => {
    if (!force && isPhoneOrTouchDevice()) {
      return;
    }
    setTimeout(() => {
      if (cashInputRef.current) {
        cashInputRef.current.focus();
        cashInputRef.current.select();
      }
    }, 40);
  };

  // Keyboard Arrow navigation between interactive POS input windows
  const navigateInputs = (currentId: string, direction: 'up' | 'down') => {
    const ids = [
      'pos-search-input',
      'pos-discount-input',
      'cash-tendered-input',
      'customer-name-input',
      'customer-phone-input',
      'checkout-and-print-bill-btn',
    ];
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null && !el.hasAttribute('disabled') && el.offsetParent !== null);

    const idx = elements.findIndex((el) => el.id === currentId);
    if (idx !== -1) {
      const nextIdx =
        direction === 'down'
          ? (idx + 1) % elements.length
          : (idx - 1 + elements.length) % elements.length;
      const target = elements[nextIdx];
      target.focus();
      if (target instanceof HTMLInputElement) {
        target.select();
      }
    }
  };

  const handleInputArrowNav = (e: React.KeyboardEvent<HTMLElement>, id: string) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      navigateInputs(id, 'down');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      navigateInputs(id, 'up');
    }
  };

  // Auto-focus barcode / search input on load, tab switch, after adding items, and after modal close (Desktop only!)
  useEffect(() => {
    if (!isPosActive) return;
    if (isPhoneOrTouchDevice()) return; // Never auto-pop virtual keyboard on phone
    if (
      !priceSelectionModal &&
      !multiBarcodeSelectModal &&
      !itemAdjustModal &&
      !restockModalItem &&
      !newProductQuickModal &&
      !completedBill &&
      !isCameraOpen &&
      !isDiscountModalOpen &&
      !isHeldBillsModalOpen &&
      !isDebtSupplierModalOpen &&
      !activeCreditSettlementReceipt &&
      !activeSupplierPaymentReceipt &&
      !isMobilePaymentOpen
    ) {
      focusSearchInput();
    }
  }, [isPosActive, completedBill, posMode, priceSelectionModal, multiBarcodeSelectModal, itemAdjustModal, restockModalItem, newProductQuickModal, isCameraOpen, isDiscountModalOpen, isHeldBillsModalOpen, isDebtSupplierModalOpen, activeCreditSettlementReceipt, activeSupplierPaymentReceipt, isMobilePaymentOpen, showProductList]);

  // Handle incoming scan from other tabs (via App.tsx)
  useEffect(() => {
    if (pendingScanCode) {
      handleBarcodeSubmitRef.current(pendingScanCode);
      onClearPendingScanCode?.();
    }
  }, [pendingScanCode]);

  // Click anywhere on POS screen automatically keeps cursor in barcode / search input (Desktop only)
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (!isPosActiveRef.current) return;
      if (isPhoneOrTouchDevice()) return; // Never auto-focus on phone clicks
      if (
        priceSelectionModal ||
        multiBarcodeSelectModal ||
        itemAdjustModal ||
        restockModalItem ||
        newProductQuickModal ||
        completedBill ||
        isCameraOpen ||
        isDiscountModalOpen ||
        isHeldBillsModalOpen ||
        isDebtSupplierModalOpen ||
        activeCreditSettlementReceipt ||
        activeSupplierPaymentReceipt ||
        isMobilePaymentOpen
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [role="button"]')) {
        return;
      }
      focusSearchInput();
    };

    document.addEventListener('click', handleDocumentClick);
    return () => document.removeEventListener('click', handleDocumentClick);
  }, [isPosActive, priceSelectionModal, multiBarcodeSelectModal, itemAdjustModal, restockModalItem, newProductQuickModal, completedBill, isCameraOpen, isDiscountModalOpen, isHeldBillsModalOpen, isDebtSupplierModalOpen, activeCreditSettlementReceipt, activeSupplierPaymentReceipt, isMobilePaymentOpen]);

  // Listen for Navbar quick action events (Add Items, Next Bill, Held Bills, Debtor/Supplier Payments)
  const handleHoldCurrentBillRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onOpenAddItems = (e: Event) => {
      const customEv = e as CustomEvent<{ forceOpen?: boolean }>;
      setIsMobilePaymentOpen(false);
      wasMobileBarcodeScanRef.current = false;
      setIsMobileScanBilling(false);
      // On phone/touch devices, open clean full-screen catalog and NEVER open the soft keyboard automatically
      if (isPhoneOrTouchDevice()) {
        setIsMobileFullBilling(true);
        setShowProductList(true);
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      } else {
        if (customEv.detail?.forceOpen) {
          setShowProductList(true);
        } else {
          setShowProductList((prev) => !prev);
        }
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
        });
      }
    };
    const onNextBill = () => handleHoldCurrentBillRef.current();
    const onOpenHeld = () => setIsHeldBillsModalOpen(true);
    const onOpenDebtSupp = () => setIsDebtSupplierModalOpen(true);
    const onOpenCamera = () => setIsCameraOpen(true);

    window.addEventListener('sahanya_pos_open_add_items', onOpenAddItems);
    window.addEventListener('sahanya_pos_next_bill', onNextBill);
    window.addEventListener('sahanya_pos_open_held_bills', onOpenHeld);
    window.addEventListener('sahanya_pos_open_debt_supplier', onOpenDebtSupp);
    window.addEventListener('sahanya_pos_open_camera_scan', onOpenCamera);
    return () => {
      window.removeEventListener('sahanya_pos_open_add_items', onOpenAddItems);
      window.removeEventListener('sahanya_pos_next_bill', onNextBill);
      window.removeEventListener('sahanya_pos_open_held_bills', onOpenHeld);
      window.removeEventListener('sahanya_pos_open_debt_supplier', onOpenDebtSupp);
      window.removeEventListener('sahanya_pos_open_camera_scan', onOpenCamera);
    };
  }, []);

  // Global Omnipresent Hardware Barcode Scanner Key Listener & POS Shortcuts
  // Uses capture phase to intercept scanner wedge data AT ANY MOMENT, even if cash/discount input has focus
  useEffect(() => {
    let scanBuffer = '';
    let lastKeyTime = Date.now();
    let charTimes: number[] = [];
    let activeInputBeforeScan: HTMLInputElement | null = null;
    let inputPreScanVal = '';

    const handleGlobalScanKeyDown = (e: KeyboardEvent) => {
      // Ignore all keys when POS tab is hidden or an App-level modal is open
      if (!isPosActiveRef.current) {
        return;
      }
      // Allow Debtor/Supplier Payment, Held Bills, or Payment Receipts to receive normal keyboard input uninterrupted
      if (isExternalModalOpenRef.current) {
        if (e.key === 'Escape') {
          setIsHeldBillsModalOpen(false);
          setIsDebtSupplierModalOpen(false);
          setActiveCreditSettlementReceipt(null);
          setActiveSupplierPaymentReceipt(null);
          setIsMobilePaymentOpen(false);
        }
        return;
      }
      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      const isSearchInput = target === searchInputRef.current;

      // Handle keyboard shortcuts when Multi-Item Barcode Picker Modal is open
      if (multiBarcodeSelectModalRef.current) {
        const mModal = multiBarcodeSelectModalRef.current;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setMultiBarcodeSelectModal(null);
          focusSearchInputRef.current();
          return;
        }
        if (/^[1-9]$/.test(e.key)) {
          const idx = parseInt(e.key, 10) - 1;
          if (mModal.items[idx]) {
            e.preventDefault();
            e.stopPropagation();
            handlePickedMultiBarcodeItemRef.current(mModal.items[idx], mModal.scannedCode, mModal.weightKg);
            return;
          }
        }
        return;
      }

      // Handle keyboard shortcuts when Dedicated Price Selection Card Modal is open
      if (priceSelectionModalRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setPriceSelectionModal(null);
          focusSearchInputRef.current();
          return;
        }
        if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          setPriceSelectionTab((prev) => (prev === 'retail' ? 'wholesale' : 'retail'));
          return;
        }
        if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4' || (e.key === 'Enter' && !showPriceSelectionCustomRef.current)) {
          const optIdx = e.key === 'Enter' ? 0 : parseInt(e.key, 10) - 1;
          const isWs = priceSelectionTabRef.current === 'wholesale';
          const modalItem = priceSelectionModalRef.current.item;
          const modalQty = priceSelectionQtyRef.current || priceSelectionModalRef.current.quantity || 1;
          const modalBc = priceSelectionModalRef.current.scannedBarcode;
          const options = getItemBillingPriceOptions(modalItem, isWs);
          const chosenOpt = options[optIdx];
          if (chosenOpt) {
            e.preventDefault();
            e.stopPropagation();
            const added = addItemToCartRef.current(
              modalItem,
              modalQty,
              modalBc,
              chosenOpt.price,
              false,
              undefined,
              undefined,
              chosenOpt.batchId,
              isWs,
              chosenOpt.costPrice,
              chosenOpt.batchName
            );
            if (added) {
              playScanBeep('success');
              setScanStatusMessage({
                text: `✓ බිලට එක්විය: ${modalItem.nameSinhala} - ${chosenOpt.titleSinhala} (Rs. ${formatLKR(chosenOpt.price)})`,
                type: 'success',
              });
            }
            setPriceSelectionModal(null);
            focusSearchInputRef.current();
            return;
          } else if (e.key === 'Enter' && options.length === 0) {
            e.preventDefault();
            e.stopPropagation();
            const fallbackPrice = isWs ? (modalItem.wholesalePrice || modalItem.sellingPrice) : modalItem.sellingPrice;
            const added = addItemToCartRef.current(
              modalItem,
              modalQty,
              modalBc,
              fallbackPrice,
              false,
              undefined,
              undefined,
              undefined,
              isWs,
              modalItem.buyingPrice
            );
            if (added) {
              playScanBeep('success');
            }
            setPriceSelectionModal(null);
            focusSearchInputRef.current();
            return;
          }
        }
        // When price selection modal is active, prevent wedge / buffer interference
        return;
      }

      // Check whether a rapid barcode burst terminated with Tab
      const preCheckAvg = charTimes.length > 1
        ? (charTimes[charTimes.length - 1] - charTimes[0]) / (charTimes.length - 1)
        : 999;
      const isRapidTabSuffix = e.key === 'Tab' && scanBuffer.trim().length >= 3 && preCheckAvg < 120;

      // 0. Product List Navigation & Highlight (Ctrl, Tab, Arrow keys, Enter)
      if (showProductListRef.current && !isRapidTabSuffix) {
        if (e.key === 'Control') {
          e.preventDefault();
          e.stopPropagation();
          handleProductNavigationRef.current('Control');
          return;
        }

        if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          handleProductNavigationRef.current(e.shiftKey ? 'ShiftTab' : 'Tab');
          return;
        }

        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          if (isSearchInput && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && highlightedProductIndexRef.current === null) {
            // allow caret movement within search box when no item is highlighted
          } else {
            e.preventDefault();
            e.stopPropagation();
            handleProductNavigationRef.current(e.key as any);
            return;
          }
        }

        if (e.key === 'Enter' && highlightedProductIndexRef.current !== null && preCheckAvg >= 120) {
          e.preventDefault();
          e.stopPropagation();
          handleProductNavigationRef.current('Enter');
          return;
        }
      } else if (!showProductListRef.current) {
        // If product list is hidden, Ctrl key also opens product catalog and highlights first item
        if (e.key === 'Control') {
          if (!itemAdjustModalRef.current && !restockModalItemRef.current && !newProductQuickModalRef.current && !completedBillRef.current && !isCameraOpenRef.current && !isDiscountModalOpenRef.current) {
            e.preventDefault();
            e.stopPropagation();
            setShowProductList(true);
            setHighlightedProductIndex(0);
            highlightedProductIndexRef.current = 0;
            return;
          }
        }
      }

      // Space key shortcut: Discount / Profit View or Complete Bill (only when specifically focused or idle)
      if (e.key === ' ') {
        if (!completedBillRef.current && !itemAdjustModalRef.current && !restockModalItemRef.current && !newProductQuickModalRef.current && !isCameraOpenRef.current && !isDiscountModalOpenRef.current) {
          if (target?.id !== 'customer-name-input' && target?.id !== 'customer-phone-input') {
            if (target === cashInputRef.current) {
              e.preventDefault();
              if (cashTenderedRef.current.trim() !== '') {
                // Cash entered + Space -> Issue Bill & Show Prepared Bill!
                handleCheckoutRef.current(false);
                return;
              } else {
                // Empty cash input + Space -> Open discount window with profit view!
                openDiscountModalRef.current();
                return;
              }
            } else if (!isInput || (isSearchInput && searchQueryRef.current.trim() === '')) {
              // Not typing search text -> Open discount window with profit view!
              if (cartRef.current.length > 0) {
                e.preventDefault();
                openDiscountModalRef.current();
                return;
              }
            }
          }
        }
      }

      // 3. Escape key shortcut: Exit product list / cancel active views
      if (e.key === 'Escape') {
        if (itemAdjustModalRef.current || restockModalItemRef.current || newProductQuickModalRef.current || isCameraOpenRef.current || isDiscountModalOpenRef.current) {
          // Inner modals handle their own Escape
          return;
        }
        if (completedBillRef.current) {
          e.preventDefault();
          setCompletedBill(null);
          focusSearchInputRef.current();
          return;
        }
        if (showProductListRef.current) {
          e.preventDefault();
          setShowProductList(false);
          focusSearchInputRef.current();
          return;
        }
      }

      // F12 key shortcut: Issue and Print Bill with chosen printer (always intercept to prevent browser devtools)
      if (e.key === 'F12') {
        e.preventDefault();
        e.stopPropagation();
        if (completedBillRef.current) {
          // If bill receipt is open, trigger print dialog so user can print with chosen printer!
          const printBtn = document.getElementById('print-80mm-receipt-btn');
          if (printBtn) {
            printBtn.click();
          } else {
            window.print();
          }
          return;
        }
        if (cartRef.current.length > 0) {
          handleCheckoutRef.current(false);
        } else {
          setScanStatusMessage({
            text: '💡 කරුණාකර පළමුව බිලට භාණ්ඩ එකතු කරන්න! (Please add items to bill first)',
            type: 'info',
          });
        }
        return;
      }

      // 4. F1 key shortcut: Edit item in the bill (or toggle focus if edit modal is already open)
      if (e.key === 'F1') {
        e.preventDefault();
        e.stopPropagation();

        if (itemAdjustModalRef.current) {
          // If modal is already open, toggle focus between Quantity, Price, and Discount
          if (document.activeElement === adjustQtyInputRef.current) {
            adjustPriceInputRef.current?.focus();
            adjustPriceInputRef.current?.select();
          } else if (document.activeElement === adjustPriceInputRef.current) {
            adjustDiscountPercentInputRef.current?.focus();
            adjustDiscountPercentInputRef.current?.select();
          } else {
            adjustQtyInputRef.current?.focus();
            adjustQtyInputRef.current?.select();
          }
          return;
        }

        if (!restockModalItemRef.current && !newProductQuickModalRef.current && !completedBillRef.current && !isCameraOpenRef.current && !isDiscountModalOpenRef.current) {
          const curCart = cartRef.current;
          if (curCart.length === 0) {
            playScanBeep('error');
            setScanStatusMessage({
              text: '💡 සංස්කරණය කිරීමට බිලට කිසිදු භාණ්ඩයක් එක් කර නැත. කරුණාකර පළමුව භාණ්ඩයක් එක් කරන්න.',
              type: 'info',
            });
            return;
          }

          // Target item to edit: selectedCartIndex if valid, else latest item in cart
          const curSel = selectedCartIndexRef.current;
          const targetIdx =
            curSel !== null && curSel >= 0 && curSel < curCart.length
              ? curSel
              : curCart.length - 1;

          const targetCartItem = curCart[targetIdx];
          if (targetCartItem) {
            setSelectedCartIndex(targetIdx);
            const liveItem = itemsRef.current.find((i) => i.id === targetCartItem.item.id || (Boolean(targetCartItem.item.barcode) && i.barcode === targetCartItem.item.barcode)) || targetCartItem.item;
            setBatchEditModalItem({ item: liveItem, cartIndex: targetIdx });
            setScanStatusMessage({
              text: `✏️ [F1] තොග සහ මිල සංස්කරණය: ${liveItem.nameSinhala}`,
              type: 'info',
            });
          }
          return;
        }
      }

      // Handle standard POS shortcuts only if not in text input or modal
      if (!isInput && !itemAdjustModalRef.current && !restockModalItemRef.current && !newProductQuickModalRef.current && !completedBillRef.current && !isCameraOpenRef.current && !isDiscountModalOpenRef.current) {
        if (e.key === 'F4' || e.key === 'F2') {
          e.preventDefault();
          setPaymentMethod('cash');
          setTimeout(() => {
            cashInputRef.current?.focus();
            cashInputRef.current?.select();
          }, 50);
          return;
        }
      }

      // Reset scanner buffer on pause (>500ms normally, or >150ms when typing inside a non-search input so manual edits don't contaminate scans)
      const resetThreshold = isInput && !isSearchInput ? 150 : 500;
      if (timeDiff > resetThreshold) {
        scanBuffer = '';
        charTimes = [];
        if (isInput && !isSearchInput) {
          activeInputBeforeScan = target as HTMLInputElement;
          inputPreScanVal = (target as HTMLInputElement).value || '';
        } else {
          activeInputBeforeScan = null;
          inputPreScanVal = '';
        }
      }

      if (e.key === 'Enter' || isRapidTabSuffix) {
        const trimmed = scanBuffer.trim();
        const avgInterval = charTimes.length > 1
          ? (charTimes[charTimes.length - 1] - charTimes[0]) / (charTimes.length - 1)
          : 999;
        const isRapidScan = (charTimes.length >= 2 && avgInterval < 120) || (charTimes.length >= 1 && avgInterval < 90);

        // If focused on search input, prefer full input value when manually typed,
        // or prefer rapid scanner buffer if search input had leftover text before the scan burst
        let codeToSubmit = trimmed;
        if (isSearchInput && target) {
          const inputVal = ((target as HTMLInputElement).value || searchQueryRef.current || '').trim();
          if (isRapidScan && trimmed.length >= 3 && inputVal !== trimmed) {
            const bufferMatches = findAllBarcodeMatches(trimmed, itemsRef.current).matches.length > 0;
            codeToSubmit = bufferMatches ? trimmed : (inputVal || trimmed);
          } else if (inputVal && (inputVal.length > trimmed.length || !trimmed)) {
            codeToSubmit = inputVal;
          }
        }

        if (codeToSubmit.length >= 1 && (isRapidScan || !isInput || isSearchInput)) {
          e.preventDefault();
          e.stopPropagation();

          // If another input was typed into by the scanner gun, restore its pre-scan value!
          if (activeInputBeforeScan && isInput && !isSearchInput) {
            activeInputBeforeScan.value = inputPreScanVal;
            activeInputBeforeScan.dispatchEvent(new Event('input', { bubbles: true }));
            activeInputBeforeScan.dispatchEvent(new Event('change', { bubbles: true }));
            if (activeInputBeforeScan === cashInputRef.current) {
              setCashTendered(inputPreScanVal);
            }
            activeInputBeforeScan.blur();
          }

          // If completed bill modal was open, close it to start a new sale
          if (completedBillRef.current) {
            setCompletedBill(null);
          }

          // If item adjust modal was open, commit current item cleanly if sane, and close modal
          if (itemAdjustModalRef.current) {
            const curModal = itemAdjustModalRef.current;
            const qty = parseFloat(curModal.quantity);
            const price = parseFloat(curModal.unitPrice);
            const discPct = parseFloat(curModal.discountPercent || '0') || 0;
            const discAmt = parseFloat(curModal.discountAmount || '0') || 0;
            // Protect: Never commit if contaminated by barcode number (qty/price < 100000)
            if (!isNaN(qty) && qty > 0 && qty < 10000 && !isNaN(price) && price > 0 && price < 500000) {
              addItemToCartRef.current(curModal.item, qty, undefined, price, curModal.isExistingInCart, discPct, discAmt);
            }
            setItemAdjustModal(null);
          }

          setHighlightedProductIndex(null);
          highlightedProductIndexRef.current = null;
          handleBarcodeSubmitRef.current(codeToSubmit);
          scanBuffer = '';
          charTimes = [];
          setSearchQuery('');
          return;
        }

        // If product list is open and user has an item highlighted, Enter uses exact same mouse-click card/add flow!
        if (showProductListRef.current && highlightedProductIndexRef.current !== null) {
          const prods = filteredProductsRef.current;
          const idx = highlightedProductIndexRef.current;
          if (prods[idx]) {
            e.preventDefault();
            e.stopPropagation();
            const chosen = prods[idx];
            const isWholesale = billingPriceTypeRef.current === 'wholesale';
            if (isPhoneOrTouchDevice() || hasBothOldAndNewPrices(chosen, isWholesale)) {
              openPriceSelectionCardRef.current(chosen, 1, undefined, isWholesale);
            } else {
              const added = addItemToCartRef.current(chosen, 1, undefined, undefined, false, undefined, undefined, undefined, isWholesale);
              if (added) {
                playScanBeep('success');
                setScanStatusMessage({
                  text: isWholesale
                    ? `✓ තොග මිලට එක්විය: ${chosen.nameSinhala} x 1 (Rs. ${formatLKR(chosen.wholesalePrice || chosen.sellingPrice)})`
                    : `✓ එකතු කරන ලදී: ${chosen.nameSinhala} x 1 (Rs. ${formatLKR(chosen.sellingPrice)})`,
                  type: 'success',
                });
                setShowProductList(false);
                focusSearchInputRef.current();
              }
            }
            setSearchQuery('');
            setHighlightedProductIndex(null);
            highlightedProductIndexRef.current = null;
            scanBuffer = '';
            charTimes = [];
            return;
          }
        }

        scanBuffer = '';
        charTimes = [];

        // If not a barcode scan and no modal is open:
        if (!itemAdjustModalRef.current && !restockModalItemRef.current && !newProductQuickModalRef.current && !isCameraOpenRef.current && !isDiscountModalOpenRef.current) {
          // If completed bill modal was open, close it and open product list for new bill
          if (completedBillRef.current) {
            e.preventDefault();
            setCompletedBill(null);
            setShowProductList(true);
            return;
          }

          // If product list is hidden, pressing Enter opens the product list!
          if (!showProductListRef.current) {
            // If focused on cash input with a cash amount entered and cart has items, let checkout proceed
            if (target === cashInputRef.current && cashTenderedRef.current.trim() !== '' && cartRef.current.length > 0) {
              // let cash input handler handle checkout
            } else if (isSearchInput && searchQueryRef.current.trim() !== '') {
              // let search input handler submit search
            } else {
              e.preventDefault();
              setShowProductList(true);
              return;
            }
          }
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        scanBuffer += e.key;
        charTimes.push(now);

        // Hardware scanner rapid key interception: if an input other than search is focused,
        // intercept keydown to prevent barcode digits from leaking into quantity, price, discount, or cash
        if (charTimes.length >= 2 && isInput && !isSearchInput) {
          const avgRecent = (now - charTimes[0]) / charTimes.length;
          if (avgRecent < 75) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }
    };

    window.addEventListener('keydown', handleGlobalScanKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleGlobalScanKeyDown, { capture: true });
    };
  }, []);

  // Handle Restock Submit
  const handlePerformRestock = (qtyToAdd?: number) => {
    if (!restockModalItem) return;
    const qty = qtyToAdd !== undefined ? qtyToAdd : parseFloat(restockQtyInput);
    if (isNaN(qty) || qty <= 0) {
      alert('කරුණාකර වලංගු තොග ප්‍රමාණයක් ඇතුළත් කරන්න.');
      return;
    }

    const updated = items.map((i) => {
      if (i.id === restockModalItem.id) {
        const buy = restockBuyingPrice > 0 ? restockBuyingPrice : i.buyingPrice;
        const sell = restockSellingPrice > 0 ? restockSellingPrice : i.sellingPrice;
        if ((sell > 0 && Math.abs(sell - i.sellingPrice) > 0.01) || (i.batches && i.batches.length > 0)) {
          return addOrUpdateItemBatch(i, qty, buy, sell);
        }
        return {
          ...i,
          stockQuantity: i.stockQuantity + qty,
          buyingPrice: buy,
          sellingPrice: sell,
          updatedAt: new Date().toISOString(),
        };
      }
      return i;
    });

    setItems(updated);
    saveItems(updated, activeStorePhone);
    const restockedItem = updated.find((i) => i.id === restockModalItem.id);
    if (restockedItem) {
      saveItemInstantly(restockedItem, activeStorePhone).catch(() => {});
    }
    playScanBeep('success');
    setScanStatusMessage({
      text: `📦 "${restockModalItem.nameSinhala}" තොගයට +${qty} ${restockModalItem.unit} සාර්ථකව එකතු විය! (නව තොගය: ${(restockModalItem.stockQuantity + qty).toFixed(2)} ${restockModalItem.unit})`,
      type: 'success',
    });
    setRestockModalItem(null);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);
  };

  // Process a selected item after either single barcode match or multi-item picker selection
  const handlePickedMultiBarcodeItem = (
    item: Item,
    code: string,
    weightKg?: number,
    matchedByItemNumber?: boolean
  ) => {
    setMultiBarcodeSelectModal(null);
    playScanBeep('success');

    // If in RESTOCK MODE -> open Restock prompt
    if (posModeRef.current === 'restock') {
      setRestockModalItem(item);
      setRestockBuyingPrice(item.buyingPrice);
      setRestockSellingPrice(item.sellingPrice);
      if (weightKg) {
        setRestockQtyInput(weightKg.toString());
      } else {
        setRestockQtyInput(item.isWeighed ? '5' : '10');
      }
      setScanStatusMessage({
        text: `📦 [තොග එකතු කිරීම] ${item.nameSinhala} හමුවිය. එකතු කිරීමට ප්‍රමාණය තහවුරු කරන්න.`,
        type: 'success',
      });
      setBarcodeInput('');
      return;
    }

    // If in BILLING MODE
    const isWholesale = billingPriceTypeRef.current === 'wholesale';
    const isWeighedItem = Boolean(item.isWeighed || item.unit === 'kg' || item.unit === 'g');
    const scanQty = weightKg !== undefined ? Math.round(weightKg * 1000) / 1000 : (isWeighedItem ? 1.0 : 1);

    // If item has Old & New prices (multiple prices), let cashier pick Old Price / New Price BEFORE adding to bill
    if (hasBothOldAndNewPrices(item, isWholesale)) {
      openPriceSelectionCardRef.current(item, scanQty, code, isWholesale);
      setBarcodeInput('');
      return;
    }

    const added = addItemToCartRef.current(item, scanQty, code, undefined, false, undefined, undefined, undefined, isWholesale);
    if (!added) {
      setBarcodeInput('');
      return;
    }

    const effectivePrice = isWholesale ? (item.wholesalePrice || item.sellingPrice) : item.sellingPrice;
    if (weightKg !== undefined) {
      setScanStatusMessage({
        text: `✓ තරාදි බාර්කෝඩ් කියවන ලදී: ${getBillItemName(item)} - ${scanQty.toFixed(3)} kg`,
        type: 'success',
      });
    } else if (matchedByItemNumber) {
      setScanStatusMessage({
        text: isWholesale
          ? `✓ අංක #${item.itemNumber} භාණ්ඩය: ${getBillItemName(item)} x 1 තොග මිලට බිලට එකතු විය (Rs. ${formatLKR(effectivePrice)})`
          : `✓ අංක #${item.itemNumber} භාණ්ඩය: ${getBillItemName(item)} x 1 බිලට එකතු විය (Rs. ${formatLKR(effectivePrice)})`,
        type: 'success',
      });
    } else {
      setScanStatusMessage({
        text: isWholesale
          ? `✓ තොග මිලට එක්විය: ${getBillItemName(item)} x ${scanQty} (Rs. ${formatLKR(effectivePrice)})`
          : `✓ එකතු කරන ලදී: ${getBillItemName(item)} x ${scanQty} (Rs. ${formatLKR(effectivePrice)})`,
        type: 'success',
      });
    }
    setBarcodeInput('');
    focusSearchInput();
  };

  const handlePickedMultiBarcodeItemRef = useRef(handlePickedMultiBarcodeItem);
  handlePickedMultiBarcodeItemRef.current = handlePickedMultiBarcodeItem;

  // Global keydown listener for USB/Bluetooth barcode guns (enter key handling)
  const handleBarcodeSubmit = (codeToProcess?: string) => {
    const code = (codeToProcess || barcodeInput).trim();
    if (!code) return;

    if (typeof window !== 'undefined' && window.innerWidth < 768 && posModeRef.current === 'billing') {
      wasMobileBarcodeScanRef.current = true;
    }

    // Automatically close receipt / completed bill view if cashier scans for a new customer
    if (completedBillRef.current) {
      setCompletedBill(null);
    }

    const liveItems = itemsRef.current;
    const { matches, parseResult } = findAllBarcodeMatches(code, liveItems);

    // Multiple products matched this barcode (e.g. within 8 digits) -> let cashier pick product first, then Old/New price!
    if (matches.length > 1) {
      playScanBeep('success');
      setMultiBarcodeSelectModal({
        scannedCode: code,
        items: matches,
        weightKg: parseResult.isWeighedScaleBarcode ? parseResult.weightKg : undefined,
      });
      setBarcodeInput('');
      return;
    }

    if (matches.length === 1) {
      const item = matches[0];
      handlePickedMultiBarcodeItemRef.current(
        item,
        code,
        parseResult.isWeighedScaleBarcode ? parseResult.weightKg : undefined,
        parseResult.matchedByItemNumber
      );
      return;
    } else {
      // Try matching by item name if user typed text in search
      const nameMatches = liveItems.filter(
        (i) =>
          i.nameSinhala.toLowerCase() === code.toLowerCase() ||
          i.nameEnglish.toLowerCase() === code.toLowerCase() ||
          i.nameSinhala.toLowerCase().includes(code.toLowerCase()) ||
          i.nameEnglish.toLowerCase().includes(code.toLowerCase())
      );
      if (nameMatches.length > 1) {
        playScanBeep('success');
        setMultiBarcodeSelectModal({
          scannedCode: code,
          items: nameMatches,
        });
        setBarcodeInput('');
        return;
      }
      if (nameMatches.length === 1) {
        handlePickedMultiBarcodeItemRef.current(nameMatches[0], nameMatches[0].barcode);
        return;
      }

      // Barcode / Code NOT in stock!
      playScanBeep('error');
      setScanStatusMessage({
        text: `⚠️ මෙම භාණ්ඩය තොගයේ නොමැත! (${code})`,
        type: 'error',
      });
      setBarcodeInput('');
      setSearchQuery('');
      focusSearchInput();
      return;
    }
  };
  handleBarcodeSubmitRef.current = handleBarcodeSubmit;

  const addItemToCart = (
    item: Item,
    quantity: number,
    scannedBarcode?: string,
    customPrice?: number,
    replaceExisting?: boolean,
    customDiscountPercent?: number,
    customDiscountAmount?: number,
    selectedBatchId?: string,
    isWholesale?: boolean,
    customCostPrice?: number,
    selectedBatchName?: string,
    targetCartIndex?: number,
    keepCatalogOpen?: boolean
  ): boolean => {
    // Resolve batch: Default to oldest batch with available stock (FIFO) as requested by user
    // "nawathoga ekathuwi athi wita mulinma parani thoga walin banda alawi karanna"
    // "billa ekata banda ekathukirimedi mulinma parani milen banda ekathu karanna"
    const batches = item.batches && item.batches.length > 0 ? item.batches : [];
    let chosenBatch = undefined;
    if (batches.length > 0) {
      if (selectedBatchId) {
        chosenBatch = batches.find((b) => b.id === selectedBatchId) || batches[0];
      } else {
        // User rule: "billa ekata banda ekathukirimedi mulinma parani milen banda ekathu karanna"
        // Always default to Old batch (batches[0]) first!
        chosenBatch = batches[0];
      }
    }

    const resolvedBatchId = selectedBatchId || chosenBatch?.id;
    const resolvedBatchName = selectedBatchName || (isWholesale
      ? (chosenBatch ? `${chosenBatch.batchName} (තොග)` : 'පැරණි මිල (තොග)')
      : (chosenBatch?.batchName || 'පැරණි මිල'));
    const resolvedCostPrice = customCostPrice !== undefined
      ? customCostPrice
      : (chosenBatch?.buyingPrice !== undefined ? chosenBatch.buyingPrice : item.buyingPrice || 0);

    const baseRetail = chosenBatch?.sellingPrice !== undefined && chosenBatch.sellingPrice > 0
      ? chosenBatch.sellingPrice
      : (item.sellingPrice || 0);

    let baseModeDefaultPrice: number;
    if (isWholesale) {
      const bWs = chosenBatch?.wholesalePrice && chosenBatch.wholesalePrice > 0 && chosenBatch.wholesalePrice < baseRetail ? chosenBatch.wholesalePrice : undefined;
      const itemWs = item.wholesalePrice && item.wholesalePrice > 0 && item.wholesalePrice < baseRetail ? item.wholesalePrice : undefined;
      if (bWs) {
        baseModeDefaultPrice = bWs;
      } else if (itemWs) {
        baseModeDefaultPrice = itemWs;
      } else {
        baseModeDefaultPrice = Math.max(resolvedCostPrice, Math.round(baseRetail * 0.9 * 100) / 100);
        if (baseModeDefaultPrice >= baseRetail && baseRetail > 1) {
          baseModeDefaultPrice = Math.round((baseRetail - 1) * 100) / 100;
        }
      }
    } else {
      baseModeDefaultPrice = baseRetail;
    }

    const initialTierResolution = resolveWholesaleUnitPrice(item, quantity, baseModeDefaultPrice, Boolean(isWholesale));
    const defaultPrice = initialTierResolution.price;
    const price = customPrice !== undefined && !isNaN(customPrice) ? customPrice : defaultPrice;
    const effectiveBatchName =
      !selectedBatchName && initialTierResolution.matchedMinQty && customPrice === undefined
        ? `තොග මිල (${initialTierResolution.matchedMinQty}+)`
        : resolvedBatchName;
    const rawStock = item.stockQuantity;
    const availableStock =
      rawStock !== undefined && rawStock !== null && !isNaN(Number(rawStock))
        ? Number(rawStock)
        : Infinity;

    // Rule: Do not allow adding item if stock is 0 or less
    if (availableStock <= 0) {
      playScanBeep('error');
      setScanStatusMessage({
        text: `⚠️ තොග අවසන් වී ඇත! "${getBillItemName(item)}" තොග ශේෂය: 0 ${item.unit}. බිලට එකතු කළ නොහැක.`,
        type: 'error',
      });
      return false;
    }

    // Notification of Profit vs Loss based on cost (without using the word "ලාභය")
    const buyPrice = resolvedCostPrice;
    if (buyPrice > 0 && price < buyPrice) {
      const unitLoss = buyPrice - price;
      setScanStatusMessage({
        text: `⚠️ අලාභයක් සහිතයි (Loss): "${getBillItemName(item)}" පිරිවැය: Rs. ${formatLKR(buyPrice)} | විකුණුම් මිල: Rs. ${formatLKR(price)} (-Rs. ${formatLKR(unitLoss)})`,
        type: 'info',
      });
    }

    const usesTierPricing =
      customPrice === undefined &&
      Array.isArray(item.wholesaleTiers) &&
      item.wholesaleTiers.length > 0 &&
      (Boolean(isWholesale) || (Boolean(storeSettings?.enableWholesaleTab) && item.wholesaleEnabled === true));

    // Matching row search: matches same item AND same price/batch tier
    // If the price or batch is different, it will NOT match and will be added as a separate row!
    const findMatchingIndex = (list: CartItem[]) => {
      if (targetCartIndex !== undefined && targetCartIndex >= 0 && targetCartIndex < list.length) {
        return targetCartIndex;
      }
      return list.findIndex((ci) => {
        if (ci.item.id !== item.id) return false;
        if (Boolean(ci.isWholesale) !== Boolean(isWholesale)) return false;
        if (usesTierPricing) {
          if (ci.batchId && resolvedBatchId && ci.batchId !== resolvedBatchId) return false;
          return true;
        }
        if (ci.batchId && resolvedBatchId) {
          return ci.batchId === resolvedBatchId && Math.abs(ci.unitPrice - price) < 0.01;
        }
        return Math.abs(ci.unitPrice - price) < 0.01;
      });
    };

    // Calculate total quantity of this item across ALL rows in the cart using live cartRef so consecutive scans never read stale cart
    const liveCart = cartRef.current;
    const matchingIndex = findMatchingIndex(liveCart);
    const existingQty = matchingIndex > -1 ? liveCart[matchingIndex].quantity : 0;
    const otherRowsQty = liveCart
      .filter((ci, idx) => ci.item.id === item.id && (matchingIndex === -1 || idx !== matchingIndex))
      .reduce((sum, ci) => sum + ci.quantity, 0);

    const targetRowNewQty = (replaceExisting && matchingIndex > -1) ? quantity : (existingQty + quantity);
    const requestedTotalQty = otherRowsQty + targetRowNewQty;

    if (requestedTotalQty > availableStock) {
      playScanBeep('error');
      const currentItemCartTotal = liveCart
        .filter((ci) => ci.item.id === item.id)
        .reduce((sum, ci) => sum + ci.quantity, 0);
      const effectiveCurrent = replaceExisting && matchingIndex > -1 ? currentItemCartTotal - existingQty : currentItemCartTotal;
      const maxAddable = Math.max(0, availableStock - effectiveCurrent);
      setScanStatusMessage({
        text: `⚠️ තොග ඉක්මවා බිල් කළ නොහැක! "${getBillItemName(item)}" පවතින උපරිම තොගය: ${availableStock} ${item.unit} පමණි. (තව එකතු කළ හැක්කේ: ${maxAddable} ${item.unit})`,
        type: 'error',
      });
      return false;
    }

    const remainingStock = availableStock - requestedTotalQty;

    const computeNextCart = (prev: CartItem[]): CartItem[] => {
      const existingIndex = findMatchingIndex(prev);
      const isWeighedItem = Boolean(item.isWeighed || item.unit === 'kg' || item.unit === 'g');
      const normalizeCartQty = (val: number) =>
        isWeighedItem || !Number.isInteger(val) ? Math.round(val * 1000) / 1000 : val;
      if (existingIndex > -1) {
        const updated = [...prev];
        const existing = updated[existingIndex];
        const newQty = normalizeCartQty(replaceExisting ? quantity : existing.quantity + quantity);
        const tierForNewQty = usesTierPricing
          ? resolveWholesaleUnitPrice(item, newQty, baseModeDefaultPrice, Boolean(existing.isWholesale || isWholesale))
          : { price: replaceExisting ? price : existing.unitPrice };
        const effectivePrice =
          customPrice !== undefined && !isNaN(customPrice)
            ? customPrice
            : usesTierPricing
              ? tierForNewQty.price
              : (replaceExisting ? price : existing.unitPrice);
        const grossTotal = Math.round(newQty * effectivePrice * 100) / 100;

        let finalDiscPercent = 0;
        let finalDiscAmount = 0;

        if (customDiscountAmount !== undefined && customDiscountAmount > 0) {
          finalDiscAmount = Math.min(grossTotal, Math.round(customDiscountAmount * 100) / 100);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        } else if (customDiscountPercent !== undefined && customDiscountPercent > 0) {
          finalDiscPercent = customDiscountPercent;
          finalDiscAmount = Math.min(grossTotal, Math.round(((grossTotal * finalDiscPercent) / 100) * 100) / 100);
        } else if (customDiscountPercent === 0 || customDiscountAmount === 0) {
          finalDiscPercent = 0;
          finalDiscAmount = 0;
        } else if (existing.discountPercent !== undefined && existing.discountPercent > 0) {
          finalDiscPercent = existing.discountPercent;
          finalDiscAmount = Math.min(grossTotal, Math.round(((grossTotal * finalDiscPercent) / 100) * 100) / 100);
        } else if (existing.discount > 0) {
          finalDiscAmount = Math.min(grossTotal, existing.discount);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        }

        // Clamp discount if it exceeds allowable item limit (50% of profit),
        // unless it matches an owner-configured quantity-based tier discount
        const isExistingTierDisc = isMatchingConfiguredTierDiscount(
          item,
          newQty,
          effectivePrice,
          finalDiscAmount,
          finalDiscPercent
        );
        if (!isExistingTierDisc) {
          const itemProfit = Math.max(0, Math.round((effectivePrice - buyPrice) * 100) / 100);
          const profit50AmtPerUnit = itemProfit > 0 ? Math.round((itemProfit * 0.5) * 100) / 100 : 0;
          const profit50Pct = effectivePrice > 0 && profit50AmtPerUnit > 0 ? Math.round((profit50AmtPerUnit / effectivePrice) * 1000) / 10 : 0;

          let maxPct = profit50Pct;
          let maxAmtPerUnit = profit50AmtPerUnit;

          if (item.maxDiscountAmount && item.maxDiscountAmount > 0) {
            maxAmtPerUnit = Math.min(item.maxDiscountAmount, profit50AmtPerUnit > 0 ? profit50AmtPerUnit : item.maxDiscountAmount);
            maxPct = effectivePrice > 0 ? Math.round((maxAmtPerUnit / effectivePrice) * 1000) / 10 : 0;
          } else if (item.maxDiscountPercent && item.maxDiscountPercent > 0) {
            maxPct = profit50Pct > 0 ? Math.min(item.maxDiscountPercent, profit50Pct) : item.maxDiscountPercent;
            maxAmtPerUnit = Math.round(((effectivePrice * maxPct) / 100) * 100) / 100;
          }

          const maxAmtTotal = Math.round((maxAmtPerUnit * newQty) * 100) / 100;
          if (finalDiscPercent > maxPct) {
            finalDiscPercent = maxPct;
            finalDiscAmount = Math.min(grossTotal, Math.round(((grossTotal * finalDiscPercent) / 100) * 100) / 100);
          } else if (finalDiscAmount > maxAmtTotal) {
            finalDiscAmount = maxAmtTotal;
            finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
          }

          // Absolute safeguard: ensure selling price after discount never drops below buying price
          const minSellingPrice = buyPrice;
          const maxDiscountAllowed = Math.max(0, grossTotal - (minSellingPrice * newQty));
          finalDiscAmount = Math.min(finalDiscAmount, maxDiscountAllowed);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        } else {
          finalDiscAmount = Math.min(grossTotal, finalDiscAmount);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        }

        updated[existingIndex] = {
          ...existing,
          unitPrice: effectivePrice,
          quantity: newQty,
          discount: finalDiscAmount,
          discountPercent: finalDiscPercent,
          total: Math.max(0, grossTotal - finalDiscAmount),
          scannedBarcode: scannedBarcode || existing.scannedBarcode,
          batchId: resolvedBatchId !== undefined ? resolvedBatchId : existing.batchId,
          batchName: tierForNewQty.matchedMinQty
            ? `තොග මිල (${tierForNewQty.matchedMinQty}+)`
            : (effectiveBatchName !== undefined ? effectiveBatchName : existing.batchName),
          costPrice: resolvedCostPrice,
          isWholesale: isWholesale !== undefined ? isWholesale : existing.isWholesale,
        };
        return updated;
      } else {
        const normalizedQuantity = normalizeCartQty(quantity);
        const grossTotal = Math.round(normalizedQuantity * price * 100) / 100;
        let finalDiscPercent = 0;
        let finalDiscAmount = 0;

        if (customDiscountAmount !== undefined && customDiscountAmount > 0) {
          finalDiscAmount = Math.min(grossTotal, Math.round(customDiscountAmount * 100) / 100);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        } else if (customDiscountPercent !== undefined && customDiscountPercent > 0) {
          finalDiscPercent = customDiscountPercent;
          finalDiscAmount = Math.min(grossTotal, Math.round(((grossTotal * finalDiscPercent) / 100) * 100) / 100);
        }

        // Clamp discount if it exceeds allowable item limit (50% of profit),
        // unless it matches an owner-configured quantity-based tier discount
        const isNewTierDisc = isMatchingConfiguredTierDiscount(
          item,
          normalizedQuantity,
          price,
          finalDiscAmount,
          finalDiscPercent
        );
        if (!isNewTierDisc) {
          const itemProfit = Math.max(0, Math.round((price - buyPrice) * 100) / 100);
          const profit50AmtPerUnit = itemProfit > 0 ? Math.round((itemProfit * 0.5) * 100) / 100 : 0;
          const profit50Pct = price > 0 && profit50AmtPerUnit > 0 ? Math.round((profit50AmtPerUnit / price) * 1000) / 10 : 0;

          let maxPct = profit50Pct;
          let maxAmtPerUnit = profit50AmtPerUnit;

          if (item.maxDiscountAmount && item.maxDiscountAmount > 0) {
            maxAmtPerUnit = Math.min(item.maxDiscountAmount, profit50AmtPerUnit > 0 ? profit50AmtPerUnit : item.maxDiscountAmount);
            maxPct = price > 0 ? Math.round((maxAmtPerUnit / price) * 1000) / 10 : 0;
          } else if (item.maxDiscountPercent && item.maxDiscountPercent > 0) {
            maxPct = profit50Pct > 0 ? Math.min(item.maxDiscountPercent, profit50Pct) : item.maxDiscountPercent;
            maxAmtPerUnit = Math.round(((price * maxPct) / 100) * 100) / 100;
          }

          const maxAmtTotal = Math.round((maxAmtPerUnit * normalizedQuantity) * 100) / 100;
          if (finalDiscPercent > maxPct) {
            finalDiscPercent = maxPct;
            finalDiscAmount = Math.min(grossTotal, Math.round(((grossTotal * finalDiscPercent) / 100) * 100) / 100);
          } else if (finalDiscAmount > maxAmtTotal) {
            finalDiscAmount = maxAmtTotal;
            finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
          }

          // Absolute safeguard: ensure selling price after discount never drops below buying price
          const minSellingPrice = buyPrice;
          const maxDiscountAllowed = Math.max(0, grossTotal - (minSellingPrice * normalizedQuantity));
          finalDiscAmount = Math.min(finalDiscAmount, maxDiscountAllowed);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        } else {
          finalDiscAmount = Math.min(grossTotal, finalDiscAmount);
          finalDiscPercent = grossTotal > 0 ? Math.round((finalDiscAmount / grossTotal) * 1000) / 10 : 0;
        }

        return [
          ...prev,
          {
            item,
            quantity: normalizedQuantity,
            unitPrice: price,
            discount: finalDiscAmount,
            discountPercent: finalDiscPercent,
            total: Math.max(0, grossTotal - finalDiscAmount),
            scannedBarcode,
            batchId: resolvedBatchId,
            batchName: effectiveBatchName,
            costPrice: resolvedCostPrice,
            isWholesale,
          },
        ];
      }
    };

    const nextCart = computeNextCart(liveCart);
    cartRef.current = nextCart;
    setSelectedCartIndex(matchingIndex > -1 ? matchingIndex : Math.max(0, nextCart.length - 1));
    setCart(nextCart);

    if (wasMobileBarcodeScanRef.current && typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileScanBilling(true);
      setIsMobileFullBilling(false);
    }

    // When an item is added to the bill, switch directly to the bill view (unless keepCatalogOpen is explicitly requested on mobile catalog)
    if (!keepCatalogOpen) {
      setShowProductList(false);
      setIsMobilePaymentOpen(false);
    }
    focusSearchInput();
    const itemBatches = item.batches && item.batches.length > 0 ? item.batches : [];
    const isWeighedDisplay = Boolean(item.isWeighed || item.unit === 'kg' || item.unit === 'g');
    let stockMsg = '';
    if (itemBatches.length >= 2) {
      const bOld = itemBatches[0];
      const bNew = itemBatches[itemBatches.length - 1];
      if (Number(bOld.quantity) > 0) {
        stockMsg = ` | පැරණි තොගය: ${bOld.quantity} ${item.unit}`;
      } else {
        stockMsg = ` | නව තොගය: ${bNew.quantity} ${item.unit}`;
      }
    } else {
      stockMsg = ` | තොගය: ${remainingStock.toFixed(isWeighedDisplay ? 3 : 1)} ${item.unit}`;
    }
    const batchLabel = effectiveBatchName ? ` [${effectiveBatchName}]` : '';
    const displayAddedQty = isWeighedDisplay || !Number.isInteger(quantity)
      ? (Math.round(quantity * 1000) / 1000).toFixed(3)
      : quantity;
    setScanStatusMessage({
      text: `✓ එකතු කරන ලදී: ${getBillItemName(item)}${batchLabel} x ${displayAddedQty} (Rs. ${formatLKR(price)}${stockMsg})`,
      type: 'success',
    });
    return true;
  };
  addItemToCartRef.current = addItemToCart;
  openPriceSelectionCardRef.current = openPriceSelectionCard;
  handleProductNavigationRef.current = handleProductNavigation;

  const updateCartItemQuantity = (index: number, rawNewQty: number): boolean => {
    if (isNaN(rawNewQty) || rawNewQty <= 0) {
      removeCartItem(index);
      return true;
    }
    const target = cart[index];
    if (!target) return false;
    const isWeighedTarget = Boolean(target.item.isWeighed || target.item.unit === 'kg' || target.item.unit === 'g');
    const newQty = isWeighedTarget || !Number.isInteger(rawNewQty)
      ? Math.round(rawNewQty * 1000) / 1000
      : rawNewQty;
    // Absolute protection: Barcode numbers (e.g. 479100234567) must never leak into quantity
    if (newQty > 9999 || (!String(newQty).includes('.') && String(newQty).length > 5) || String(newQty).length > 8) {
      return false;
    }

    // Check sum of this item across all other cart rows to prevent overall inventory overselling
    const itemTotalInOtherRows = cart
      .filter((ci, idx) => ci.item.id === target.item.id && idx !== index)
      .reduce((sum, ci) => sum + ci.quantity, 0);
    const totalRequested = itemTotalInOtherRows + newQty;

    if (target.item.stockQuantity !== undefined && totalRequested > target.item.stockQuantity) {
      playScanBeep('error');
      const maxForThisRow = Math.max(0, target.item.stockQuantity - itemTotalInOtherRows);
      setScanStatusMessage({
        text: `⚠️ තොග ඉක්මවා බිල් කළ නොහැක! "${getBillItemName(target.item)}" පවතින උපරිම තොගය: ${target.item.stockQuantity} ${target.item.unit} පමණි. (මෙම පේළියට උපරිම: ${maxForThisRow} ${target.item.unit})`,
        type: 'error',
      });
      return false;
    }
    setCart((prev) => {
      const updated = [...prev];
      const target = updated[index];
      if (!target) return prev;
      const liveItem = items.find((i) => i.id === target.item.id || (Boolean(target.item.barcode) && i.barcode === target.item.barcode)) || target.item;
      const { bNew, oldRetail, newRetail, oldWs, newWs } = getItemPricingTiers(liveItem, target);
      const isNewTier = Boolean(
        (bNew && target.batchId === bNew.id) ||
        (target.batchName && target.batchName.includes('අලුත්'))
      );
      const tierKey: 'old' | 'new' = isNewTier ? 'new' : 'old';
      const baseModePrice = target.isWholesale
        ? (tierKey === 'old' ? oldWs : newWs)
        : (tierKey === 'old' ? oldRetail : newRetail);
      const hasTierRule =
        Array.isArray(liveItem.wholesaleTiers) &&
        liveItem.wholesaleTiers.length > 0 &&
        (Boolean(target.isWholesale) || (Boolean(storeSettings?.enableWholesaleTab) && liveItem.wholesaleEnabled === true));

      let nextUnitPrice = target.unitPrice;
      let nextBatchName = target.batchName;
      if (hasTierRule) {
        const resolvedTier = resolveWholesaleUnitPrice(liveItem, newQty, baseModePrice, Boolean(target.isWholesale));
        const wasTierOrBasePrice =
          Math.abs(target.unitPrice - baseModePrice) < 0.01 ||
          Boolean(liveItem.wholesaleTiers?.some((t) => Math.abs(Number(t.unitPrice) - target.unitPrice) < 0.01));
        if (resolvedTier.matchedMinQty) {
          nextUnitPrice = resolvedTier.price;
          nextBatchName = `තොග මිල (${resolvedTier.matchedMinQty}+)`;
        } else if (target.isWholesale || wasTierOrBasePrice) {
          nextUnitPrice = baseModePrice;
          nextBatchName = target.isWholesale
            ? (tierKey === 'old' ? 'පැරණි මිල (තොග)' : 'අලුත් මිල (තොග)')
            : (tierKey === 'old' ? 'පැරණි මිල' : 'අලුත් මිල');
        }
      }

      const grossTotal = Math.round(newQty * nextUnitPrice * 100) / 100;
      let newDiscAmt = target.discount;
      if (target.discountPercent !== undefined && target.discountPercent > 0) {
        newDiscAmt = Math.min(grossTotal, Math.round(((grossTotal * target.discountPercent) / 100) * 100) / 100);
      } else if (newDiscAmt > grossTotal) {
        newDiscAmt = grossTotal;
      }
      updated[index] = {
        ...target,
        unitPrice: nextUnitPrice,
        batchName: nextBatchName,
        quantity: newQty,
        discount: newDiscAmt,
        total: Math.max(0, grossTotal - newDiscAmt),
      };
      return updated;
    });
    return true;
  };

  const handleInlineQtyInputChange = (index: number, rawStr: string, isWeighedRow: boolean) => {
    const allowedPattern = isWeighedRow ? /^\d*\.?\d*$/ : /^\d*$/;
    if (!allowedPattern.test(rawStr)) return;
    if (rawStr.length > 8) return;
    const parsedNum = isWeighedRow ? parseFloat(rawStr) : parseInt(rawStr, 10);
    if (!isNaN(parsedNum) && parsedNum > 9999) return;

    setEditingQtyMap((prev) => ({ ...prev, [index]: rawStr }));

    if (rawStr.trim() === '' || isNaN(parsedNum) || parsedNum <= 0) {
      return;
    }

    const updatedOk = updateCartItemQuantity(index, parsedNum);
    if (!updatedOk) {
      clearEditingQty(index);
    }
  };

  const updateCartItemPrice = (index: number, newPrice: number) => {
    if (isNaN(newPrice) || newPrice < 0) return;
    const targetItem = cart[index];
    if (!targetItem) return;
    const effectiveBuyPrice = targetItem.costPrice !== undefined ? targetItem.costPrice : (targetItem.item.buyingPrice || 0);
    if (effectiveBuyPrice > 0) {
      if (newPrice < effectiveBuyPrice) {
        const unitLoss = effectiveBuyPrice - newPrice;
        setScanStatusMessage({
          text: `⚠️ අලාභයක් සහිතයි (Loss): "${getBillItemName(targetItem.item)}" පිරිවැය: Rs. ${formatLKR(effectiveBuyPrice)} | නව මිල: Rs. ${formatLKR(newPrice)} (-Rs. ${formatLKR(unitLoss)})`,
          type: 'info',
        });
      } else {
        const unitDiff = newPrice - effectiveBuyPrice;
        setScanStatusMessage({
          text: `✓ "${getBillItemName(targetItem.item)}" පිරිවැය: Rs. ${formatLKR(effectiveBuyPrice)} | නව මිල: Rs. ${formatLKR(newPrice)} (+Rs. ${formatLKR(unitDiff)})`,
          type: 'success',
        });
      }
    }
    setCart((prev) => {
      const updated = [...prev];
      const target = updated[index];
      if (!target) return prev;
      const grossTotal = Math.round(target.quantity * newPrice * 100) / 100;
      let newDiscAmt = target.discount;
      if (target.discountPercent !== undefined && target.discountPercent > 0) {
        newDiscAmt = Math.min(grossTotal, Math.round(((grossTotal * target.discountPercent) / 100) * 100) / 100);
      } else if (newDiscAmt > grossTotal) {
        newDiscAmt = grossTotal;
      }
      updated[index] = {
        ...target,
        unitPrice: newPrice,
        discount: newDiscAmt,
        total: Math.max(0, grossTotal - newDiscAmt),
      };
      return updated;
    });
  };

  // Quick 1-click discount application on cart item
  const applyQuickDiscountToCartItem = (index: number, percent: number) => {
    let appliedPercent = percent;
    setCart((prev) => {
      const updated = [...prev];
      const target = updated[index];
      if (!target) return prev;
      const grossTotal = Math.round(target.quantity * target.unitPrice * 100) / 100;

      // Enforce 50% profit limit
      const buyPrice = target.item.buyingPrice || 0;
      const itemProfit = Math.max(0, Math.round((target.unitPrice - buyPrice) * 100) / 100);
      const profit50Amt = itemProfit > 0 ? Math.round((itemProfit * 0.5) * 100) / 100 : 0;
      const profit50Pct = target.unitPrice > 0 && profit50Amt > 0 ? Math.round((profit50Amt / target.unitPrice) * 1000) / 10 : 0;
      const maxAllowedPct = target.item.maxDiscountPercent && target.item.maxDiscountPercent > 0
        ? Math.min(target.item.maxDiscountPercent, profit50Pct)
        : profit50Pct;

      const safePercent = Math.max(0, Math.min(percent, maxAllowedPct));
      appliedPercent = safePercent;
      const discAmt = safePercent > 0 ? Math.min(grossTotal, Math.round(((grossTotal * safePercent) / 100) * 100) / 100) : 0;

      updated[index] = {
        ...target,
        discountPercent: safePercent,
        discount: discAmt,
        total: Math.max(0, grossTotal - discAmt),
      };
      return updated;
    });
    playScanBeep('success');
    setScanStatusMessage({
      text: appliedPercent > 0
        ? `✓ ${appliedPercent}% වට්ටමක් යෙදිණි: ${getBillItemName(cart[index]?.item)}`
        : `✓ වට්ටම ඉවත් කරන ලදී: ${getBillItemName(cart[index]?.item)}`,
      type: 'success',
    });
    focusSearchInput();
  };

  // Open item adjustment modal with full keyboard controls
  const openItemAdjustModal = (
    item: Item,
    initialQty?: number,
    initialPrice?: number,
    initialFocus: 'qty' | 'price' | 'discount' = 'qty',
    initialDiscountPercent?: number,
    initialDiscountAmount?: number,
    isExistingInCart?: boolean,
    initialIsWholesale?: boolean,
    initialBatchId?: string,
    initialBatchName?: string,
    initialCostPrice?: number,
    targetCartIndex?: number
  ) => {
    const existingCartItem = targetCartIndex !== undefined && cart[targetCartIndex]
      ? cart[targetCartIndex]
      : cart.find((ci) => ci.item.id === item.id);
    const isExisting = isExistingInCart !== undefined
      ? isExistingInCart
      : !!existingCartItem;

    const isWholesale = initialIsWholesale !== undefined
      ? initialIsWholesale
      : (existingCartItem ? !!existingCartItem.isWholesale : billingPriceType === 'wholesale' && !!(item.wholesalePrice && item.wholesalePrice > 0));

    setShowWholesaleInAdjustModal(isWholesale || !!(item.wholesalePrice && item.wholesalePrice > 0));

    let qtyVal: number = 1;
    if (initialQty !== undefined) {
      qtyVal = initialQty;
    } else if (isExisting && existingCartItem) {
      qtyVal = existingCartItem.quantity;
    } else {
      qtyVal = 1;
    }

    const fifoBatch = item.batches && item.batches.length > 0
      ? (initialBatchId ? item.batches.find((b) => b.id === initialBatchId) : item.batches.find((b) => Number(b.quantity) > 0) || item.batches[0])
      : undefined;

    let priceVal: number = item.sellingPrice;
    if (initialPrice !== undefined) {
      priceVal = initialPrice;
    } else if (isExisting && existingCartItem) {
      priceVal = existingCartItem.unitPrice;
    } else if (isWholesale) {
      priceVal = fifoBatch?.wholesalePrice && fifoBatch.wholesalePrice > 0
        ? fifoBatch.wholesalePrice
        : (item.wholesalePrice && item.wholesalePrice > 0 ? item.wholesalePrice : (fifoBatch?.sellingPrice || item.sellingPrice));
    } else {
      priceVal = fifoBatch?.sellingPrice && fifoBatch.sellingPrice > 0
        ? fifoBatch.sellingPrice
        : item.sellingPrice;
    }

    const formattedQty = item.isWeighed
      ? Number(qtyVal).toFixed(3).replace(/\.?0+$/, '') || '1'
      : String(qtyVal);

    const grossCalc = (parseFloat(formattedQty) || 1) * priceVal;

    let discPctStr = '';
    let discAmtStr = '';

    if (initialDiscountPercent !== undefined) {
      discPctStr = initialDiscountPercent > 0 ? String(initialDiscountPercent) : '';
    } else if (isExisting && existingCartItem && (existingCartItem.discountPercent || 0) > 0) {
      discPctStr = String(existingCartItem.discountPercent);
    }

    if (initialDiscountAmount !== undefined) {
      discAmtStr = initialDiscountAmount > 0 ? String(initialDiscountAmount) : '';
    } else if (isExisting && existingCartItem && (existingCartItem.discount || 0) > 0) {
      discAmtStr = String(existingCartItem.discount);
    }

    if (discPctStr && !discAmtStr && grossCalc > 0) {
      const pct = parseFloat(discPctStr) || 0;
      discAmtStr = String(Math.round(((grossCalc * pct) / 100) * 100) / 100);
    } else if (discAmtStr && !discPctStr && grossCalc > 0) {
      const amt = parseFloat(discAmtStr) || 0;
      discPctStr = String(Math.round((amt / grossCalc) * 1000) / 10);
    }

    const selectedBatchId = initialBatchId !== undefined
      ? initialBatchId
      : (existingCartItem?.batchId || (item.batches?.find(b => b.quantity > 0)?.id || item.batches?.[0]?.id));
    const selectedBatchName = isWholesale
      ? 'තොග මිල (Wholesale)'
      : (initialBatchName !== undefined
          ? initialBatchName
          : (existingCartItem?.batchName || item.batches?.find(b => b.id === selectedBatchId)?.batchName));
    const costPrice = initialCostPrice !== undefined
      ? initialCostPrice
      : (existingCartItem?.costPrice !== undefined 
          ? existingCartItem.costPrice 
          : (item.batches?.find(b => b.id === selectedBatchId)?.buyingPrice !== undefined 
              ? item.batches.find(b => b.id === selectedBatchId)!.buyingPrice 
              : item.buyingPrice));

    setItemAdjustModal({
      item,
      quantity: formattedQty,
      unitPrice: String(priceVal),
      isExistingInCart: isExisting,
      discountPercent: discPctStr,
      discountAmount: discAmtStr,
      initialFocus,
      selectedBatchId,
      selectedBatchName,
      costPrice,
      isWholesale,
      cartIndex: targetCartIndex !== undefined ? targetCartIndex : (existingCartItem ? cart.indexOf(existingCartItem) : undefined),
    });

    if (!isPhoneOrTouchDevice()) {
      setTimeout(() => {
        if (initialFocus === 'discount') {
          adjustDiscountPercentInputRef.current?.focus();
          adjustDiscountPercentInputRef.current?.select();
        } else if (initialFocus === 'price') {
          adjustPriceInputRef.current?.focus();
          adjustPriceInputRef.current?.select();
        } else {
          adjustQtyInputRef.current?.focus();
          adjustQtyInputRef.current?.select();
        }
      }, 60);
    }
  };

  const handleConfirmItemAdjust = () => {
    if (!itemAdjustModal) return;
    const qty = parseFloat(itemAdjustModal.quantity);
    const price = parseFloat(itemAdjustModal.unitPrice);
    const discPct = parseFloat(itemAdjustModal.discountPercent || '0') || 0;
    const discAmt = parseFloat(itemAdjustModal.discountAmount || '0') || 0;

    if (isNaN(qty) || qty <= 0) {
      alert('කරුණාකර වලංගු ප්‍රමාණයක් ඇතුළත් කරන්න.');
      adjustQtyInputRef.current?.focus();
      return;
    }
    const availableStock = itemAdjustModal.item.stockQuantity !== undefined ? itemAdjustModal.item.stockQuantity : Infinity;
    if (availableStock <= 0) {
      alert(`⚠️ තොග අවසන් වී ඇත!\n"${getBillItemName(itemAdjustModal.item)}" තොග ශේෂය: 0 ${itemAdjustModal.item.unit}. බිලට එකතු කළ නොහැක.`);
      return;
    }
    if (qty > availableStock) {
      alert(`⚠️ තොග ඉක්මවා බිල් කළ නොහැක!\n"${getBillItemName(itemAdjustModal.item)}" සඳහා පවතින උපරිම තොගය ${availableStock} ${itemAdjustModal.item.unit} පමණි.`);
      adjustQtyInputRef.current?.focus();
      return;
    }
    if (isNaN(price) || price < 0) {
      alert('කරුණාකර වලංගු මිලක් ඇතුළත් කරන්න.');
      adjustPriceInputRef.current?.focus();
      return;
    }

    // Profit vs Loss notification on item adjust (without using the word "ලාභය")
    const buyPrice = itemAdjustModal.costPrice !== undefined ? itemAdjustModal.costPrice : (itemAdjustModal.item.buyingPrice || 0);
    if (buyPrice > 0 && price < buyPrice) {
      const unitLoss = buyPrice - price;
      setScanStatusMessage({
        text: `⚠️ අලාභයක් සහිතයි (Loss): "${getBillItemName(itemAdjustModal.item)}" විකුණුම් මිල: Rs. ${formatLKR(price)} (-Rs. ${formatLKR(unitLoss)})`,
        type: 'info',
      });
    }

    // Strict validation: Do not allow adding to bill if discount exceeds allowable limit (at most 50% of profit)
    const itemProfit = Math.max(0, Math.round((price - buyPrice) * 100) / 100);
    const profit50AmtPerUnit = itemProfit > 0 ? Math.round((itemProfit * 0.5) * 100) / 100 : 0;
    const profit50Pct = price > 0 && profit50AmtPerUnit > 0 ? Math.round((profit50AmtPerUnit / price) * 1000) / 10 : 0;

    let maxDiscPct = profit50Pct;
    let maxDiscAmtPerUnit = profit50AmtPerUnit;

    if (itemAdjustModal.item.maxDiscountAmount && itemAdjustModal.item.maxDiscountAmount > 0) {
      maxDiscAmtPerUnit = Math.min(itemAdjustModal.item.maxDiscountAmount, profit50AmtPerUnit > 0 ? profit50AmtPerUnit : itemAdjustModal.item.maxDiscountAmount);
      maxDiscPct = price > 0 ? Math.round((maxDiscAmtPerUnit / price) * 1000) / 10 : 0;
    } else if (itemAdjustModal.item.maxDiscountPercent && itemAdjustModal.item.maxDiscountPercent > 0) {
      maxDiscPct = profit50Pct > 0 ? Math.min(itemAdjustModal.item.maxDiscountPercent, profit50Pct) : itemAdjustModal.item.maxDiscountPercent;
      maxDiscAmtPerUnit = Math.round(((price * maxDiscPct) / 100) * 100) / 100;
    }

    const maxDiscAmtTotal = Math.round((maxDiscAmtPerUnit * qty) * 100) / 100;
    const isTierDiscountSelected = isMatchingConfiguredTierDiscount(
      itemAdjustModal.item,
      qty,
      price,
      discAmt,
      discPct
    );
    const isOverLimit =
      !isTierDiscountSelected &&
      ((discPct > maxDiscPct + 0.05) ||
        (discAmt > maxDiscAmtTotal + 0.05) ||
        (maxDiscAmtTotal <= 0 && (discPct > 0 || discAmt > 0)));

    if (isOverLimit) {
      alert(
        language === 'si'
          ? `❌ මෙම භාණ්ඩයට ලබාදිය හැකි උපරිම වට්ටම (${maxDiscPct}% / Rs. ${formatLKR(maxDiscAmtTotal)}) ඉක්මවා ඇති බැවින් බිලට එක් කළ නොහැක!`
          : `❌ Entered discount exceeds allowable limit (${maxDiscPct}% / Rs. ${formatLKR(maxDiscAmtTotal)}). Cannot add to bill!`
      );
      adjustDiscountPercentInputRef.current?.focus();
      return;
    }

    addItemToCart(
      itemAdjustModal.item,
      qty,
      undefined,
      price,
      itemAdjustModal.isExistingInCart,
      discPct,
      discAmt,
      itemAdjustModal.selectedBatchId,
      itemAdjustModal.isWholesale,
      itemAdjustModal.costPrice,
      itemAdjustModal.selectedBatchName,
      itemAdjustModal.cartIndex
    );
    playScanBeep('success');
    const batchTag = itemAdjustModal.selectedBatchName ? ` [${itemAdjustModal.selectedBatchName}]` : '';
    setScanStatusMessage({
      text: itemAdjustModal.isExistingInCart
        ? `✓ බිල යාවත්කාලීන විය: ${getBillItemName(itemAdjustModal.item)}${batchTag} (${qty} ${itemAdjustModal.item.unit} x Rs. ${formatLKR(price)})${
            discPct > 0 ? ` [${discPct}% වට්ටම]` : discAmt > 0 ? ` [Rs. ${formatLKR(discAmt)} වට්ටම]` : ''
          }`
        : `✓ බිලට එක්විය: ${getBillItemName(itemAdjustModal.item)}${batchTag} (${qty} ${itemAdjustModal.item.unit} x Rs. ${formatLKR(price)})${
            discPct > 0 ? ` [${discPct}% වට්ටම]` : discAmt > 0 ? ` [Rs. ${formatLKR(discAmt)} වට්ටම]` : ''
          }`,
      type: 'success',
    });
    setItemAdjustModal(null);
    focusSearchInput();
  };

  const handleQtyStep = (delta: number) => {
    if (!itemAdjustModal) return;
    const current = parseFloat(itemAdjustModal.quantity) || 0;
    const next = Math.max(itemAdjustModal.item.isWeighed ? 0.05 : 1, current + delta);
    const maxStock = itemAdjustModal.item.stockQuantity !== undefined ? itemAdjustModal.item.stockQuantity : Infinity;
    if (next > maxStock) {
      alert(`⚠️ උපරිම පවතින තොගය (${maxStock} ${itemAdjustModal.item.unit}) ඉක්මවිය නොහැක!`);
      return;
    }
    const formatted = itemAdjustModal.item.isWeighed
      ? Number(next.toFixed(3)).toString()
      : Math.round(next).toString();
    setItemAdjustModal({
      ...itemAdjustModal,
      quantity: formatted,
    });
  };

  const handlePriceStep = (delta: number) => {
    if (!itemAdjustModal) return;
    const current = parseFloat(itemAdjustModal.unitPrice) || 0;
    const next = Math.max(0, current + delta);
    setItemAdjustModal({
      ...itemAdjustModal,
      unitPrice: Number(next.toFixed(2)).toString(),
    });
  };

  const removeCartItem = (index: number) => {
    setCart((prev) => {
      const updated = prev.filter((_, i) => i !== index);
      cartRef.current = updated;
      if (updated.length === 0) {
        setShowProductList(false);
        setIsMobileFullBilling(false);
        setIsMobileScanBilling(false);
        wasMobileBarcodeScanRef.current = false;
        setSelectedCartIndex(null);
      } else {
        setSelectedCartIndex((curr) => {
          if (curr === null) return updated.length - 1;
          if (curr >= updated.length) return updated.length - 1;
          return curr;
        });
      }
      return updated;
    });
    focusSearchInput();
  };

  const clearCart = () => {
    if (cart.length === 0) return;
    if (window.confirm('ඔබට මෙම බිල්පතේ සියලු භාණ්ඩ ඉවත් කිරීමට අවශ්‍යද? (Clear Cart?)')) {
      cartRef.current = [];
      setCart([]);
      setSelectedCartIndex(null);
      setDiscountFixed(0);
      setDiscountPercent(storeSettings.defaultDiscount || 0);
      setCashTendered('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setPaymentReference('');
      setScanStatusMessage(null);
      setShowProductList(false);
      setIsMobilePaymentOpen(false);
      setIsMobileFullBilling(false);
      setIsMobileScanBilling(false);
      wasMobileBarcodeScanRef.current = false;
      clearDraftCart(activeStorePhone);
      focusSearchInput();
    }
  };

  // Totals calculations
  const subtotal = cart.reduce((acc, item) => acc + item.quantity * item.unitPrice, 0);
  const totalCost = cart.reduce((acc, ci) => {
    const invItem = items.find((it) => it.id === ci.item.id || (Boolean(ci.item.barcode) && it.barcode === ci.item.barcode));
    const availableFree = Math.max(0, (invItem?.freeQuantity !== undefined ? invItem.freeQuantity : ci.item.freeQuantity) || 0);
    const freeUnits = Math.min(ci.quantity, availableFree);
    const paidUnits = Math.max(0, ci.quantity - freeUnits);
    const effectiveCost = ci.costPrice !== undefined ? ci.costPrice : (invItem?.buyingPrice !== undefined ? invItem.buyingPrice : ci.item.buyingPrice || 0);
    return acc + paidUnits * effectiveCost;
  }, 0);
  const grossProfit = Math.round((subtotal - totalCost) * 100) / 100;

  // Total discounts from individual items
  const itemDiscountsTotal = cart.reduce((acc, ci) => acc + (ci.discount || 0), 0);

  // Overall bill discount (applied via the discount modal)
  const remainingForBillDiscount = Math.max(0, subtotal - itemDiscountsTotal);
  const billDiscount =
    discountType === 'percent'
      ? Math.round((subtotal * discountPercent) / 100 * 100) / 100
      : Math.min(remainingForBillDiscount, discountFixed);

  const calculatedDiscount = Math.min(subtotal, itemDiscountsTotal + billDiscount);
  const taxTotal = storeSettings.taxRate > 0 ? (subtotal - calculatedDiscount) * (storeSettings.taxRate / 100) : 0;
  const grandTotal = Math.max(0, subtotal - calculatedDiscount + taxTotal);
  const netProfitLoss = Math.round((grandTotal - totalCost) * 100) / 100;

  const cashNum = parseFloat(cashTendered);
  const isCashEntered = !isNaN(cashNum) && cashNum > 0;
  const changeDue = paymentMethod === 'cash' && isCashEntered ? Math.max(0, cashNum - grandTotal) : 0;

  // Auto-sync held bills if store phone changes
  useEffect(() => {
    setHeldBills(loadHeldBills(activeStorePhone));
  }, [activeStorePhone]);

  // Auto-save draft cart asynchronously after UI paint so item additions stay instantaneous
  useEffect(() => {
    const timer = setTimeout(() => {
      if (cart.length > 0) {
        saveDraftCart(
          {
            cart,
            customerName,
            customerPhone,
            customerAddress,
            billingPriceType,
            discountType,
            discountPercent,
            discountFixed,
            cashTendered,
            updatedAt: Date.now(),
          },
          activeStorePhone
        );
      } else {
        clearDraftCart(activeStorePhone);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [
    cart,
    customerName,
    customerPhone,
    customerAddress,
    billingPriceType,
    discountType,
    discountPercent,
    discountFixed,
    cashTendered,
    activeStorePhone,
  ]);

  /**
   * Hold Current Bill (රඳවා තැබීම)
   * Saves the entire in-progress draft bill into heldBills so cashier can serve another customer
   */
  const handleHoldCurrentBill = () => {
    if (cart.length === 0) {
      setScanStatusMessage({
        text: '💡 නව බිලක් සකස් කිරීම සඳහා සූදානම්! භාණ්ඩ ස්කෑන් කරන්න.',
        type: 'info',
      });
      focusSearchInput();
      return;
    }

    const { dateStr, timeStr12 } = getSriLankaDateTime();
    const newHeldBill: HeldBill = {
      id: `held_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      heldAt: `${dateStr} ${timeStr12}`,
      heldTimestamp: Date.now(),
      cart: [...cart],
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      customerAddress: customerAddress.trim() || undefined,
      billingPriceType,
      discountType,
      discountPercent,
      discountFixed,
      cashTendered: cashTendered.trim() || undefined,
      subtotal,
      grandTotal,
      itemCount: cart.length,
      notes: customerName ? `${customerName} (${cart.length} භාණ්ඩ)` : `අයිතම ${cart.length}ක්`,
    };

    const updated = [newHeldBill, ...heldBills];
    setHeldBills(updated);
    saveHeldBills(updated, activeStorePhone);

    // Clear active cart cleanly so cashier can start next customer immediately
    cartRef.current = [];
    setCart([]);
    setSelectedCartIndex(null);
    setDiscountFixed(0);
    setDiscountPercent(storeSettings.defaultDiscount || 0);
    setCashTendered('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setExistingCustomer(null);
    setIsMobilePaymentOpen(false);
    setIsMobileScanBilling(false);
    wasMobileBarcodeScanRef.current = false;
    if (isMobileFullBilling) {
      setShowProductList(true);
      setIsMobileFullBilling(true);
    } else {
      setShowProductList(false);
      setIsMobileFullBilling(false);
    }
    clearDraftCart(activeStorePhone);

    playScanBeep('success');
    setScanStatusMessage({
      text: `⏸️ බිල සාර්ථකව රඳවා තබන ලදී (#${updated.length})! නව පාරිභෝගිකයෙකු සඳහා බිල් සකස් කළ හැක.`,
      type: 'success',
    });
    focusSearchInput();
  };
  handleHoldCurrentBillRef.current = handleHoldCurrentBill;

  /**
   * Recall a Held Bill (රඳවා ඇති බිලක් යළි කැඳවීම)
   * If an in-progress bill is currently open in cart, it automatically swaps/holds the current one!
   */
  const handleRecallHeldBill = (heldBill: HeldBill) => {
    // If cashier already has items in the current cart, auto-hold current draft first
    if (cart.length > 0) {
      const { dateStr, timeStr12 } = getSriLankaDateTime();
      const currentDraftToHold: HeldBill = {
        id: `held_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        heldAt: `${dateStr} ${timeStr12}`,
        heldTimestamp: Date.now(),
        cart: [...cart],
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        customerAddress: customerAddress.trim() || undefined,
        billingPriceType,
        discountType,
        discountPercent,
        discountFixed,
        cashTendered: cashTendered.trim() || undefined,
        subtotal,
        grandTotal,
        itemCount: cart.length,
      };
      const remaining = heldBills.filter((b) => b.id !== heldBill.id);
      const swapped = [currentDraftToHold, ...remaining];
      setHeldBills(swapped);
      saveHeldBills(swapped, activeStorePhone);
    } else {
      const remaining = heldBills.filter((b) => b.id !== heldBill.id);
      setHeldBills(remaining);
      saveHeldBills(remaining, activeStorePhone);
    }

    // Restore the chosen held bill into active POS state
    cartRef.current = heldBill.cart;
    setCart(heldBill.cart);
    setCustomerName(heldBill.customerName || '');
    setCustomerPhone(heldBill.customerPhone || '');
    setCustomerAddress(heldBill.customerAddress || '');
    if (heldBill.billingPriceType) setBillingPriceType(heldBill.billingPriceType);
    if (heldBill.discountType) setDiscountType(heldBill.discountType);
    setDiscountFixed(heldBill.discountFixed || 0);
    setDiscountPercent(
      heldBill.discountPercent !== undefined ? heldBill.discountPercent : storeSettings.defaultDiscount || 0
    );
    setCashTendered(heldBill.cashTendered || '');
    setSelectedCartIndex(null);
    setIsHeldBillsModalOpen(false);

    playScanBeep('success');
    setScanStatusMessage({
      text: `✓ රඳවා තැබූ බිල යළි කැඳවන ලදී (${heldBill.itemCount} භාණ්ඩ - Rs. ${formatLKR(heldBill.grandTotal)}).`,
      type: 'success',
    });
    focusSearchInput();
  };

  /**
   * Delete single held bill
   */
  const handleDeleteHeldBill = (billId: string) => {
    const remaining = heldBills.filter((b) => b.id !== billId);
    setHeldBills(remaining);
    saveHeldBills(remaining, activeStorePhone);
    setScanStatusMessage({
      text: '🗑️ රඳවා තැබූ බිල්පත ඉවත් කරන ලදී.',
      type: 'info',
    });
  };

  /**
   * Clear all held bills
   */
  const handleClearAllHeldBills = () => {
    if (heldBills.length === 0) return;
    if (window.confirm('ඔබට රඳවා ඇති සියලු බිල්පත් ඉවත් කිරීමට අවශ්‍යද?')) {
      setHeldBills([]);
      saveHeldBills([], activeStorePhone);
      setIsHeldBillsModalOpen(false);
      setScanStatusMessage({
        text: '🗑️ සියලු රඳවා තැබූ බිල්පත් ඉවත් කරන ලදී.',
        type: 'info',
      });
    }
  };

  function openDiscountModal() {
    if (cart.length === 0) {
      alert('කරුණාකර පළමුව බිල්පතට භාණ්ඩ එකතු කරන්න! (Add items to bill first)');
      return;
    }
    setTempDiscountType(discountType);
    setTempDiscountValue(
      discountType === 'percent'
        ? (discountPercent > 0 ? String(discountPercent) : '')
        : (discountFixed > 0 ? String(discountFixed) : '')
    );
    setIsDiscountModalOpen(true);
    if (!isPhoneOrTouchDevice()) {
      setTimeout(() => {
        discountModalInputRef.current?.focus();
        discountModalInputRef.current?.select();
      }, 60);
    }
  }

  function handleApplyDiscount() {
    const val = parseFloat(tempDiscountValue) || 0;
    if (tempDiscountType === 'percent') {
      setDiscountType('percent');
      setDiscountPercent(Math.min(100, Math.max(0, val)));
      setDiscountFixed(0);
    } else {
      setDiscountType('fixed');
      setDiscountFixed(Math.max(0, val));
      setDiscountPercent(0);
    }
    setIsDiscountModalOpen(false);
    focusSearchInput();
  }

  function handleCheckout(autoPrint: boolean = false, overrideMethod?: PaymentMethod) {
    const activePayMethod: PaymentMethod = overrideMethod || paymentMethod;
    if (overrideMethod && overrideMethod !== paymentMethod) {
      setPaymentMethod(overrideMethod);
    }
    if (cart.length === 0) {
      setScanStatusMessage({
        text: '💡 කරුණාකර පළමුව බිලට භාණ්ඩ එකතු කරන්න! (Cart is empty)',
        type: 'info',
      });
      return;
    }

    const parsedCash = parseFloat(cashTendered);
    const hasCashEntered = !isNaN(parsedCash) && parsedCash > 0;

    if (activePayMethod === 'cash' && hasCashEntered && parsedCash < grandTotal) {
      setScanStatusMessage({
        text: `⚠️ දුන් මුදල (Rs. ${formatLKR(parsedCash)}) මුළු මුදලට (Rs. ${formatLKR(grandTotal)}) වඩා අඩුය!`,
        type: 'error',
      });
      return;
    }

    // Validation for Credit Bill
    if (activePayMethod === 'credit') {
      if (!customerPhone.trim()) {
        setScanStatusMessage({
          text: '⚠️ ණය බිල්පතක් නිකුත් කිරීම සඳහා කරුණාකර පාරිභෝගිකයාගේ දුරකථන අංකය ඇතුළත් කරන්න!',
          type: 'error',
        });
        return;
      }
      if (!customerName.trim()) {
        setScanStatusMessage({
          text: '⚠️ ණය බිල්පතක් නිකුත් කිරීම සඳහා කරුණාකර පාරිභෝගිකයාගේ නම ඇතුළත් කරන්න!',
          type: 'error',
        });
        return;
      }
    }

    const effectiveCashTendered = activePayMethod === 'cash' ? (hasCashEntered ? parsedCash : grandTotal) : grandTotal;
    const effectiveChangeDue = activePayMethod === 'cash' && hasCashEntered ? Math.max(0, parsedCash - grandTotal) : 0;

    // Strictly use Sri Lanka Standard Time (Asia/Colombo) for all bill issuance
    const slTime = getSriLankaDateTime();
    const dateStr = slTime.dateStr;
    const timeStr = slTime.timeStr;

    // Deduct stock from items list permanently
    const updatedItems = items.map((invItem) => {
      const soldItems = cart.filter((c) => c.item.id === invItem.id);
      if (soldItems.length > 0) {
        let currentItem = invItem;
        for (const soldItem of soldItems) {
          const { updatedItem, freeQuantityDeducted } = deductItemStockWithBatchRollOver(
            currentItem,
            soldItem.quantity,
            soldItem.batchId
          );
          soldItem.freeQuantityApplied = freeQuantityDeducted;
          currentItem = updatedItem;
        }

        return {
          ...currentItem,
          updatedAt: slTime.isoSL,
        };
      }
      return invItem;
    });

    const effectiveStorePhone = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());

    // Save stock to storage
    saveItems(updatedItems, effectiveStorePhone);
    setItems(updatedItems);

    // Calculate Customer Credit Ledger Data
    let previousCreditBalance = 0;
    let totalCreditAfterBill = grandTotal;

    if (activePayMethod === 'credit') {
      const creditInfo = getCustomerCreditBalance(customerPhone.trim(), bills || loadBills(effectiveStorePhone));
      previousCreditBalance = creditInfo.previousBalance;
      totalCreditAfterBill = previousCreditBalance + grandTotal;

      // Save or update customer in persistent registry
      saveOrUpdateCustomer({
        phone: customerPhone.trim(),
        name: customerName.trim(),
        address: customerAddress.trim(),
      }, effectiveStorePhone);
      setCustomersList(loadCustomers(effectiveStorePhone));
    }

    const finalCartItems: CartItem[] = cart.map((ci) => {
      const invItem = items.find((it) => it.id === ci.item.id || (Boolean(ci.item.barcode) && it.barcode === ci.item.barcode));
      const availableFree = Math.max(0, (invItem?.freeQuantity !== undefined ? invItem.freeQuantity : ci.item.freeQuantity) || 0);
      const freeUnits = Math.min(ci.quantity, availableFree);
      return {
        ...ci,
        freeQuantityApplied: freeUnits > 0 ? freeUnits : undefined,
      };
    });

    const billTotalCost = finalCartItems.reduce((acc, ci) => {
      const freeUnits = ci.freeQuantityApplied || 0;
      const paidUnits = Math.max(0, ci.quantity - freeUnits);
      const invItem = items.find((it) => it.id === ci.item.id || (Boolean(ci.item.barcode) && it.barcode === ci.item.barcode));
      const effectiveCost = ci.costPrice !== undefined ? ci.costPrice : (invItem?.buyingPrice !== undefined ? invItem.buyingPrice : ci.item.buyingPrice || 0);
      return acc + paidUnits * effectiveCost;
    }, 0);
    const billProfit = Math.max(0, Math.round((grandTotal - billTotalCost) * 100) / 100);

    const terminal = getDeviceTerminalCode();
    const deviceId = getDeviceId();
    const invNumber = generateInvoiceNumber(undefined, effectiveStorePhone, terminal);

    const newBill: Bill = {
      id: 'bill-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
      invoiceNumber: invNumber,
      deviceId,
      terminalCode: terminal,
      date: dateStr,
      time: timeStr,
      items: finalCartItems,
      subtotal,
      discountTotal: calculatedDiscount,
      discountPercent: discountType === 'percent' ? discountPercent : 0,
      taxTotal,
      grandTotal,
      totalCost: billTotalCost,
      profit: billProfit,
      paymentMethod: activePayMethod,
      cashTendered: effectiveCashTendered,
      changeDue: effectiveChangeDue,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      customerAddress: customerAddress.trim() || undefined,
      paymentReference:
        (activePayMethod === 'card' || activePayMethod === 'online') && paymentReference.trim()
          ? paymentReference.trim()
          : undefined,
      previousCreditBalance: activePayMethod === 'credit' ? previousCreditBalance : undefined,
      totalCreditAfterBill: activePayMethod === 'credit' ? totalCreditAfterBill : undefined,
      isCreditSettled: activePayMethod === 'credit' ? false : undefined,
      cashierName: storeSettings.cashierName || 'කැෂියර් 01',
      storePhone: effectiveStorePhone,
      storeSettings: compactBillStoreSettings(
        {
          ...storeSettings,
          phone: effectiveStorePhone,
        },
        effectiveStorePhone
      ),
    };

    // Save bill permanently to phone-isolated storage
    appendBill(newBill, effectiveStorePhone);
    const updatedBillsList = loadBills(effectiveStorePhone);
    if (setBills) {
      setBills(updatedBillsList);
    }

    // Instantly persist bill & stock deduction to backend server and sync across devices
    saveBillInstantly(newBill, updatedItems, effectiveStorePhone).catch((err) => {
      console.warn('Instant bill persistence failed:', err);
    });

    // Notify all app components that local bills have changed
    window.dispatchEvent(
      new CustomEvent('sahanya_data_synced', {
        detail: { bills: updatedBillsList, phone: effectiveStorePhone },
      })
    );
    window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));

    setAutoPrintReceipt(autoPrint);
    setLastCompletedBill(newBill);
    setCompletedBill(newBill);

    // Scan status feedback
    if (activePayMethod === 'credit') {
      setScanStatusMessage({
        text: `✓ ණය බිල්පත නිකුත් විය: ${customerName} | මෙම බිල: Rs. ${formatLKR(grandTotal)} | මුළු ණය ශේෂය: Rs. ${formatLKR(totalCreditAfterBill)}`,
        type: 'success',
      });
    }

    // Trigger confetti celebration
    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
      });
    } catch {
      // ignore
    }

    // Reset current POS screen & focus empty cash input
    cartRef.current = [];
    setCart([]);
    clearDraftCart(activeStorePhone);
    setDiscountFixed(0);
    setDiscountPercent(storeSettings.defaultDiscount || 0);
    setCashTendered('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setPaymentReference('');
    setExistingCustomer(null);
    setCustomerPreviousCredit(0);
    setShowCustomerDropdown(false);
    setShowProductList(false);
    setIsMobilePaymentOpen(false);
    setIsMobileFullBilling(false);
    setIsMobileScanBilling(false);
    wasMobileBarcodeScanRef.current = false;
    focusSearchInput();
  }
  openDiscountModalRef.current = openDiscountModal;
  handleCheckoutRef.current = handleCheckout;

  const categories = [
    'All',
    'Meat & Poultry',
    'Rice & Grains',
    'Provisions & Dhal',
    'Spices & Curry',
    'Dry Fish & Sea',
    'Snacks & Nuts',
    'Groceries & Other',
  ];

  return (
    <div
      className={
        posDashboardModel === 'grid'
          ? 'w-full'
          : 'flex flex-col md:flex-row gap-3 lg:gap-4 p-2 sm:p-4 max-w-[1720px] mx-auto md:h-[calc(100vh-74px)] md:overflow-hidden'
      }
    >
      {posDashboardModel === 'grid' ? (
        <POSBillingModel2
          items={items}
          cart={cart}
          storeSettings={storeSettings}
          language={language}
          billingPriceType={billingPriceType}
          onSwitchPriceType={handleSwitchBillingPriceType}
          onSwitchToModel1={() => switchPosDashboardModel('classic')}
          onAddItemToCart={(it) => {
            const isWholesale = billingPriceType === 'wholesale';
            if (hasMultipleSellingPrices(it) || it.isWeighed) {
              openPriceSelectionCard(it, 1, undefined, isWholesale);
            } else {
              const added = addItemToCart(it, 1, undefined, undefined, false, undefined, undefined, undefined, isWholesale);
              if (added) {
                playScanBeep('success');
              }
            }
          }}
          onBarcodeSubmit={(code) => handleBarcodeSubmitRef.current(code)}
          onOpenCamera={() => setIsCameraOpen(true)}
          onUpdateCartQty={(idx, qty) => updateCartItemQuantity(idx, qty)}
          onRemoveCartItem={(idx) => removeCartItem(idx)}
          onEditCartItem={(idx) => {
            const ci = cart[idx];
            if (ci) {
              setSelectedCartIndex(idx);
              openItemAdjustModal(
                ci.item,
                ci.quantity,
                ci.unitPrice,
                'qty',
                ci.discountPercent,
                ci.discount,
                true,
                ci.isWholesale,
                ci.batchId,
                ci.batchName,
                ci.costPrice,
                idx
              );
            }
          }}
          onClearCart={clearCart}
          onHoldBill={handleHoldCurrentBill}
          heldBillsCount={heldBills.length}
          onOpenHeldBills={() => setIsHeldBillsModalOpen(true)}
          onOpenDiscountModal={openDiscountModal}
          subtotal={subtotal}
          calculatedDiscount={calculatedDiscount}
          taxTotal={taxTotal}
          grandTotal={grandTotal}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          cashTendered={cashTendered}
          setCashTendered={setCashTendered}
          changeDue={changeDue}
          customerName={customerName}
          setCustomerName={setCustomerName}
          customerPhone={customerPhone}
          setCustomerPhone={setCustomerPhone}
          customerAddress={customerAddress}
          setCustomerAddress={setCustomerAddress}
          paymentReference={paymentReference}
          setPaymentReference={setPaymentReference}
          lankaQrUrl={uploadedQrUrl}
          onUploadLankaQr={handleUploadLankaQrImage}
          customersList={customersList}
          onCheckout={(autoPrint, overrideMethod) => handleCheckout(autoPrint, overrideMethod)}
          hasLastCompletedBill={Boolean(latestIssuedBill)}
          onPrintLastBill={() => {
            if (latestIssuedBill) {
              setAutoPrintReceipt(true);
              setCompletedBill(latestIssuedBill);
            }
          }}
          onUpdateItemImage={handleUpdateItemImage}
          scanStatusMessage={scanStatusMessage}
          onDismissStatus={() => setScanStatusMessage(null)}
        />
      ) : (
        <>
      {/* LEFT COLUMN: Quick Search, Product Catalog Grid, or Editable Bill Items List */}
      <div className="flex-1 min-w-0 flex flex-col gap-2.5 md:h-full md:overflow-y-auto pr-1 scrollbar-thin pb-16 md:pb-6">
        {/* Live Scan / Action Status Alert Bar (also floats cleanly above mobile catalog/full-bill overlays) */}
        {scanStatusMessage && (
          <div
            className={`${
              isMobileScanBilling
                ? 'fixed top-14 inset-x-2 z-[68] md:static md:inset-auto md:z-auto'
                : showProductList || isMobileFullBilling
                ? 'fixed top-2 inset-x-2 z-[68] md:static md:inset-auto md:z-auto'
                : ''
            } flex items-center justify-between px-3.5 py-2 rounded-xl text-xs font-semibold shadow-md ${
              scanStatusMessage.type === 'success'
                ? 'bg-emerald-950/95 border border-emerald-500/60 text-emerald-200'
                : scanStatusMessage.type === 'error'
                ? 'bg-rose-950/95 border border-rose-500/60 text-rose-200'
                : 'bg-cyan-950/95 border border-cyan-500/60 text-cyan-200'
            }`}
          >
            <span className="flex-1">{scanStatusMessage.text}</span>
            <button
              type="button"
              onClick={() => setScanStatusMessage(null)}
              className="ml-2 text-slate-400 hover:text-white p-0.5 cursor-pointer"
              title="වසන්න"
            >
              ✕
            </button>
          </div>
        )}

        {/* VIEW 1: Full Product Catalog (when showProductList is true) */}
        {showProductList ? (
          <>
            {/* MOBILE FULL-SCREEN CATALOG (Phones < 768px):
                Shows the Product List, Quick Camera Scan below top bar, Draggable Cart Icon, and Print Button */}
            <div className="md:hidden fixed inset-0 z-[60] bg-slate-950 flex flex-col overflow-hidden">
              <div className="px-2.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowProductList(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{cart.length > 0 ? (language === 'si' ? 'බිල්පත' : 'Bill') : (language === 'si' ? 'ආපසු' : 'Back')}</span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    id="mobile-catalog-switch-to-model2-btn"
                    onClick={() => {
                      setShowProductList(false);
                      switchPosDashboardModel('grid');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-orange-50 text-neutral-900 border border-neutral-300 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap active:scale-95"
                    title="සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-orange-600" />
                    <span>Model 2</span>
                  </button>
                  <button
                    type="button"
                    id="mobile-catalog-top-camera-btn"
                    onClick={() => setIsCameraOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs flex items-center gap-1.5 shadow border border-emerald-400/70 cursor-pointer"
                    title={language === 'si' ? 'කැමරාවෙන් Scan කරන්න' : 'Scan Barcode (Camera)'}
                  >
                    <Camera className="w-4 h-4 stroke-[2.5]" />
                    <span>{language === 'si' ? 'කැමරාවෙන් Scan' : 'Scan'}</span>
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-2 pb-24 grid grid-cols-2 sm:grid-cols-3 gap-2 content-start scrollbar-thin">
                {items.map((item) => {
                  const isOutOfStock = item.stockQuantity <= 0;
                  const isWholesale = billingPriceType === 'wholesale';
                  const activePrice = isWholesale ? (item.wholesalePrice || item.sellingPrice) : item.sellingPrice;
                  return (
                    <button
                      key={`mob-cat-${item.id}`}
                      type="button"
                      onClick={() => {
                        openPriceSelectionCard(item, 1, undefined, isWholesale);
                      }}
                      className={`text-left bg-slate-900 border rounded-xl p-2.5 flex flex-col justify-between cursor-pointer ${
                        isOutOfStock
                          ? 'border-rose-900/50 opacity-60'
                          : 'border-slate-800 hover:border-emerald-500'
                      }`}
                    >
                      <div>
                        <h4 className="font-bold text-xs text-slate-100 leading-snug line-clamp-2">
                          {getBillItemName(item)}
                        </h4>
                      </div>
                      <div className="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-1">
                        <span className={`text-xs font-mono font-black ${isWholesale ? 'text-purple-300' : 'text-emerald-400'}`}>
                          Rs. {formatLKR(activePrice)}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {item.stockQuantity} {item.unit}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Draggable Cart Icon (Can be dragged anywhere on the phone screen) */}
              <button
                type="button"
                id="mobile-draggable-cart-btn"
                style={{ left: `${mobileCartPos.x}px`, top: `${mobileCartPos.y}px`, touchAction: 'none' }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  cartDragRef.current = {
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: mobileCartPos.x,
                    origY: mobileCartPos.y,
                    moved: false,
                  };
                }}
                onPointerMove={(e) => {
                  const drag = cartDragRef.current;
                  if (!drag) return;
                  const dx = e.clientX - drag.startX;
                  const dy = e.clientY - drag.startY;
                  if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
                    drag.moved = true;
                  }
                  const maxX = Math.max(8, window.innerWidth - e.currentTarget.offsetWidth - 8);
                  const maxY = Math.max(8, window.innerHeight - e.currentTarget.offsetHeight - 8);
                  setMobileCartPos({
                    x: Math.min(maxX, Math.max(8, drag.origX + dx)),
                    y: Math.min(maxY, Math.max(8, drag.origY + dy)),
                  });
                }}
                onPointerUp={(e) => {
                  const drag = cartDragRef.current;
                  cartDragRef.current = null;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  if (drag && !drag.moved) {
                    if (cart.length > 0) {
                      setShowProductList(false);
                      setIsMobilePaymentOpen(false);
                    } else {
                      setShowProductList(false);
                      setIsMobileFullBilling(false);
                    }
                  }
                }}
                onPointerCancel={() => {
                  cartDragRef.current = null;
                }}
                className="fixed z-[65] select-none flex items-center gap-2 px-3.5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black shadow-2xl shadow-black border-2 border-amber-200 cursor-grab active:cursor-grabbing"
                title={language === 'si' ? 'බිල්පත බලන්න / අදින්න' : 'View Cart / Drag'}
              >
                <div className="relative">
                  <ShoppingCart className="w-5 h-5 stroke-[2.5]" />
                  <span className="absolute -top-2.5 -right-2.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-[11px] font-mono font-black flex items-center justify-center shadow border border-white/60">
                    {cart.length}
                  </span>
                </div>
                {cart.length > 0 && (
                  <span className="text-xs font-mono font-black pl-1">
                    Rs. {formatLKR(grandTotal)}
                  </span>
                )}
              </button>

              {/* Bottom Right Mobile Action Controls: Previous Issued Bill, Held Bills, Next Bill, and Print */}
              <div className="fixed bottom-4 right-3 z-[64] flex items-center gap-1.5">
                {latestIssuedBill && (
                  <button
                    type="button"
                    id="mobile-catalog-prev-issued-bill-btn"
                    onClick={() => {
                      setAutoPrintReceipt(false);
                      setCompletedBill(latestIssuedBill);
                    }}
                    className="px-2.5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-black text-xs flex items-center gap-1 shadow-2xl border-2 border-indigo-300 cursor-pointer"
                    title={language === 'si' ? 'අවසන් බිල්පත බලන්න / මුද්‍රණය කරන්න' : 'View / Reprint Previous Bill'}
                  >
                    <Receipt className="w-4 h-4 stroke-[2.5]" />
                    <span>{language === 'si' ? 'පෙර බිල' : 'Prev Bill'}</span>
                  </button>
                )}
                {heldBills.length > 0 && (
                  <button
                    type="button"
                    id="mobile-catalog-prev-bill-btn"
                    onClick={() => {
                      if (heldBills.length === 1) {
                        handleRecallHeldBill(heldBills[0]);
                      } else {
                        setIsHeldBillsModalOpen(true);
                      }
                    }}
                    className="px-2.5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-500 active:scale-95 text-white font-black text-xs flex items-center gap-1 shadow-2xl border-2 border-sky-300 cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4 stroke-[2.5]" />
                    <span>{language === 'si' ? `රඳවා (${heldBills.length})` : `Held (${heldBills.length})`}</span>
                  </button>
                )}

                <button
                  type="button"
                  id="mobile-catalog-next-bill-btn"
                  onClick={handleHoldCurrentBill}
                  className="px-3 py-3 rounded-2xl bg-amber-600 hover:bg-amber-500 active:scale-95 text-white font-black text-xs flex items-center gap-1 shadow-2xl border-2 border-amber-300 cursor-pointer"
                >
                  <span>Next Bill</span>
                </button>

                <button
                  type="button"
                  id="mobile-catalog-print-btn"
                  disabled={cart.length === 0}
                  onClick={() => {
                    if (cart.length > 0) {
                      handleCheckout(true);
                    }
                  }}
                  className={`px-4 py-3 rounded-2xl font-black text-sm flex items-center gap-1.5 shadow-2xl border-2 transition-all active:scale-95 ${
                    cart.length > 0
                      ? 'bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 text-white border-emerald-300 shadow-emerald-950 cursor-pointer'
                      : 'bg-slate-800/90 text-slate-400 border-slate-700 cursor-not-allowed'
                  }`}
                >
                  <Printer className="w-4 h-4 stroke-[2.5]" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {/* DESKTOP & TABLET CATALOG VIEW (md:flex) */}
            <div className="hidden md:flex md:flex-col gap-2.5">
            {/* Product Catalog Top Header Banner with Close Button & Keyboard Shortcuts Helper */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 shadow-sm">
              <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
                <div className="flex items-center gap-2 text-xs text-slate-200">
                  <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {cart.length > 0 ? (
                      <>
                        {t('itemsInBill')}: <strong className="text-emerald-300 font-bold">{cart.length}</strong> (Rs. {formatLKR(grandTotal)})
                      </>
                    ) : (
                      <>{t('catalogTitle')}</>
                    )}
                  </span>
                </div>

                {/* Mobile Cart Icon Button in Catalog Header */}
                <div className="flex items-center gap-1.5 md:hidden">
                  <button
                    type="button"
                    id="mobile-catalog-cart-btn"
                    onClick={() => {
                      setShowProductList(false);
                      setIsMobilePaymentOpen(false);
                    }}
                    className={`relative px-2.5 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer border ${
                      cart.length > 0
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/70'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                    title="බිල්පත බලන්න"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    <span className="font-mono font-black">{cart.length}</span>
                    {cart.length > 0 && (
                      <span className="text-[10px] font-mono bg-emerald-950/80 px-1.5 py-0.2 rounded text-emerald-200">
                        Rs. {formatLKR(grandTotal)}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Keyboard shortcuts helper pills (Desktop only) */}
              <div className="hidden lg:flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300 bg-slate-950/80 px-2.5 py-1 rounded-lg border border-slate-800 font-medium">
                <span className="flex items-center gap-1 text-amber-300 font-bold">
                  <kbd className="bg-amber-950/80 border border-amber-500/50 text-amber-300 px-1.5 py-0.5 rounded text-[9px]">Ctrl</kbd>
                  <span>{t('highlightHint')}</span>
                </span>
                <span className="text-slate-600">•</span>
                <span className="flex items-center gap-1 text-slate-200 font-bold">
                  <kbd className="bg-slate-800 border border-slate-700 text-slate-200 px-1 py-0.5 rounded text-[9px]">↑ ↓ ← →</kbd>
                  <span>/</span>
                  <kbd className="bg-slate-800 border border-slate-700 text-slate-200 px-1 py-0.5 rounded text-[9px]">Tab</kbd>
                  <span>{t('selectHint')}</span>
                </span>
                <span className="text-slate-600">•</span>
                <span className="flex items-center gap-1 text-emerald-300 font-bold">
                  <kbd className="bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 px-1.5 py-0.5 rounded text-[9px]">Enter ↵</kbd>
                  <span>{t('addBillHint')}</span>
                </span>
              </div>

              <button
                type="button"
                id="pos-close-product-list-btn"
                onClick={() => {
                  setShowProductList(false);
                  focusSearchInput();
                }}
                className="hidden sm:flex px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold items-center gap-1.5 shadow-md shadow-rose-950 active:scale-95 transition-all cursor-pointer ring-1 ring-rose-400/40 shrink-0 self-end sm:self-auto"
                title="Esc"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>{t('closeBtn')}</span>
                <span className="text-[10px] bg-rose-700 px-1.5 py-0.5 rounded text-rose-100 font-mono">[Esc]</span>
              </button>
            </div>

            {/* Category Filter Pills & Search */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 shadow-md flex flex-col gap-2">
              <div className="flex flex-col sm:flex-row gap-2 items-center justify-between">
                {/* Search / Barcode Input + Camera Scan */}
                <div className="flex items-center gap-1.5 w-full sm:w-96">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
                    <input
                      id="pos-search-input"
                      ref={searchInputRef}
                      type="text"
                      placeholder={t('searchCatalogPlaceholder')}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setShowProductList(false);
                          focusSearchInput();
                        } else if (e.key === 'Enter' && searchQuery.trim() && highlightedProductIndexRef.current === null) {
                          e.preventDefault();
                          handleBarcodeSubmitRef.current(searchQuery.trim());
                          setSearchQuery('');
                        }
                      }}
                      className="w-full bg-slate-950 text-slate-100 text-xs pl-8 pr-3 py-2 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 font-medium placeholder-slate-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
                    className="p-2 bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white rounded-lg border border-emerald-500/60 shadow-sm cursor-pointer shrink-0"
                    title={language === 'si' ? 'කැමරාවෙන් බාර්කෝඩ් ස්කෑන් කරන්න' : 'Scan Barcode with Camera'}
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  {/* Retail vs Wholesale Price Mode Toggle */}
                  <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-700">
                    <button
                      type="button"
                      onClick={() => handleSwitchBillingPriceType('retail')}
                      className={`px-2 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                        billingPriceType === 'retail'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                      title="සිල්ලර මිලට බිල්පත් කිරීම (Retail Mode)"
                    >
                      <span>🏷️ සිල්ලර</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchBillingPriceType('wholesale')}
                      className={`px-2 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                        billingPriceType === 'wholesale'
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                      title="තොග මිලට බිල්පත් කිරීම (Wholesale Mode)"
                    >
                      <span>📦 තොග මිල</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    id="pos-catalog-switch-to-model2-btn"
                    onClick={() => switchPosDashboardModel('grid')}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-orange-50 text-neutral-900 border border-neutral-300 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    title="සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-orange-600" />
                    <span>Model 2</span>
                  </button>

                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <span>{t('itemsWord')}:</span>
                    <strong className="text-emerald-400">{filteredProducts.length}</strong>
                  </div>
                </div>
              </div>

              {/* Category Pills */}
              <div className="flex gap-1 overflow-x-auto pb-0.5 scrollbar-thin">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2 py-1 rounded-lg text-[10px] sm:text-xs font-medium whitespace-nowrap transition-all ${
                      selectedCategory === cat
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {cat === 'All'
                      ? t('allCategories')
                      : cat === 'Meat & Poultry'
                      ? t('meatCategory')
                      : cat === 'Rice & Grains'
                      ? t('riceCategory')
                      : cat === 'Provisions & Dhal'
                      ? t('provisionsCategory')
                      : cat === 'Spices & Curry'
                      ? t('spicesCategory')
                      : cat === 'Dry Fish & Sea'
                      ? t('dryFishCategory')
                      : cat === 'Snacks & Nuts'
                      ? t('snacksCategory')
                      : t('otherCategory')}
                  </button>
                ))}
              </div>
            </div>

            {/* Active Highlighted Product Banner for Step-by-Step Navigation */}
            {highlightedProductIndex !== null && filteredProducts[highlightedProductIndex] && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 bg-gradient-to-r from-amber-950 via-slate-900 to-amber-950 border-2 border-amber-400 rounded-xl px-3.5 py-2 shadow-lg shadow-amber-950/60">
                <div className="flex items-center gap-2.5 text-xs text-amber-200 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-amber-400 text-slate-950 font-black flex items-center justify-center text-[11px] shrink-0 shadow">
                    {highlightedProductIndex + 1}
                  </span>
                  <div className="flex items-baseline gap-2 truncate">
                    <span className="font-extrabold text-white text-sm">
                      {getBillItemName(filteredProducts[highlightedProductIndex])}
                    </span>
                    <span className="text-amber-300 font-mono text-xs">
                      #{filteredProducts[highlightedProductIndex].itemNumber || (highlightedProductIndex + 1)}
                    </span>
                    <span className="text-emerald-300 font-bold text-sm">
                      Rs. {formatLKR(filteredProducts[highlightedProductIndex].sellingPrice)}
                    </span>
                    <span className="text-slate-300 text-[11px]">
                      ({language === 'si' ? 'භාණ්ඩය' : 'Item'} {highlightedProductIndex + 1} / {filteredProducts.length})
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] text-amber-300/90 font-semibold hidden md:inline">
                    [Tab / Arrow] {t('nextProduct')}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleProductNavigation('Enter');
                    }}
                    className="px-3 py-1 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-lg text-xs font-black flex items-center gap-1 shadow cursor-pointer"
                  >
                    <span>↵ Enter ({t('addBillHint')})</span>
                  </button>
                </div>
              </div>
            )}

            {/* Product Grid - Compact Cards & Small Fonts */}
            <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 max-h-[540px] overflow-y-auto pr-1 scrollbar-thin ${cart.length > 0 ? 'pb-20 md:pb-1' : ''}`}>
              {filteredProducts.map((item, idx) => {
                const isOutOfStock = item.stockQuantity <= 0;
                const isLowStock = item.stockQuantity <= item.minStockAlert;
                const isHighlighted = idx === highlightedProductIndex;
                const oldBatchPrice = oldBatchPriceByItemId.get(item.id);

                return (
                  <div
                    key={item.id}
                    ref={(el) => {
                      productCardsRef.current[idx] = el;
                    }}
                    onMouseMove={(e) => {
                      if (
                        Math.abs(e.clientX - lastMousePosRef.current.x) > 4 ||
                        Math.abs(e.clientY - lastMousePosRef.current.y) > 4
                      ) {
                        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
                        setHighlightedProductIndex(idx);
                        highlightedProductIndexRef.current = idx;
                      }
                    }}
                    onClick={() => {
                      const isWholesale = billingPriceType === 'wholesale';
                      if (isPhoneOrTouchDevice() || hasBothOldAndNewPrices(item, isWholesale)) {
                        openPriceSelectionCard(item, 1, undefined, isWholesale);
                      } else {
                        const added = addItemToCart(item, 1, undefined, undefined, false, undefined, undefined, undefined, isWholesale);
                        if (added) {
                          playScanBeep('success');
                          setScanStatusMessage({
                            text: isWholesale
                              ? `✓ තොග මිලට එක්විය: ${getBillItemName(item)} x 1 (Rs. ${formatLKR(item.wholesalePrice || item.sellingPrice)})`
                              : `✓ එකතු කරන ලදී: ${getBillItemName(item)} x 1 (Rs. ${formatLKR(item.sellingPrice)})`,
                            type: 'success',
                          });
                          setShowProductList(false);
                          focusSearchInput();
                        }
                      }
                      setSearchQuery('');
                      setHighlightedProductIndex(null);
                      highlightedProductIndexRef.current = null;
                    }}
                    className={`group relative bg-slate-900 border rounded-xl p-2.5 flex flex-col justify-between cursor-pointer ${
                      isHighlighted
                        ? 'ring-4 ring-amber-400/90 border-2 border-amber-300 bg-amber-950/70 shadow-xl shadow-amber-950 z-20'
                        : isOutOfStock
                        ? 'border-rose-900/50 opacity-60 hover:border-emerald-500'
                        : isLowStock
                        ? 'border-amber-900/50 hover:border-emerald-500'
                        : 'border-slate-800 hover:border-emerald-500'
                    }`}
                  >
                    {/* Highlighted Badge Indicator */}
                    {isHighlighted && (
                      <div className="absolute -top-3 right-2 px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-black tracking-wide shadow-lg flex items-center gap-1 uppercase">
                        <span>↵ Enter (බිලට)</span>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 mb-0.5">
                        <div className="flex items-center gap-1 min-w-0">
                          {item.itemNumber && (
                            <span className="bg-indigo-950 text-indigo-300 font-bold px-1.5 py-0.5 rounded border border-indigo-700/60 text-[10px] shrink-0 shadow-sm">
                              #{item.itemNumber}
                            </span>
                          )}
                          <span className="bg-slate-950 px-1 py-0.5 rounded border border-slate-800 text-emerald-400 font-semibold truncate max-w-[75px]">
                            {item.barcode}
                          </span>
                        </div>
                        <span
                          className={`text-[9px] px-1 py-0.2 rounded shrink-0 font-bold ${
                            item.isWeighed ? 'bg-amber-950/80 text-amber-300' : 'bg-blue-950/80 text-blue-300'
                          }`}
                        >
                          {item.isWeighed ? 'Kg' : item.unit}
                        </span>
                      </div>

                      <h4
                        className={`font-semibold text-xs leading-tight line-clamp-1 ${
                          isHighlighted ? 'text-amber-300 font-bold' : 'text-slate-100 group-hover:text-emerald-300'
                        }`}
                      >
                        {getBillItemName(item)}
                      </h4>
                      {item.netWeightVolume && (
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-[9px] px-1 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-semibold shrink-0">
                            {item.netWeightVolume}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-xs font-mono font-bold ${billingPriceType === 'retail' ? 'text-emerald-400 font-extrabold' : 'text-slate-300'}`}
                            title="නව තොග මිල / විකුණුම් මිල"
                          >
                            Rs. {formatLKR(item.sellingPrice)}
                          </span>
                          {oldBatchPrice !== undefined && (
                            <span
                              className="text-[10px] font-mono px-1 py-0.2 rounded border bg-amber-950/80 text-amber-300 border-amber-800/60 font-semibold"
                              title="පැරණි මිල (Old Price)"
                            >
                              පැරණි: {formatLKR(oldBatchPrice)}
                            </span>
                          )}
                          {item.wholesalePrice !== undefined && item.wholesalePrice > 0 && (
                            <span
                              className={`text-[10px] font-mono px-1 py-0.2 rounded border ${
                                billingPriceType === 'wholesale'
                                  ? 'bg-purple-950 text-purple-200 border-purple-600 font-bold'
                                  : 'bg-slate-950 text-purple-400 border-slate-800'
                              }`}
                              title="තොග මිල (Wholesale Price)"
                            >
                              තොග: {formatLKR(item.wholesalePrice)}
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-[9px] px-1 py-0.2 rounded border inline-flex items-center gap-0.5 font-medium mt-0.5 ${
                            isOutOfStock
                              ? 'bg-rose-950/80 text-rose-300 border-rose-800'
                              : isLowStock
                              ? 'bg-amber-950/80 text-amber-300 border-amber-800'
                              : 'bg-slate-950 text-slate-300 border-slate-800'
                          }`}
                        >
                          <span>
                            {item.stockQuantity} {item.unit}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.wholesalePrice !== undefined && item.wholesalePrice > 0 && (
                          <button
                            type="button"
                            aria-label="Add wholesale"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isPhoneOrTouchDevice() || hasBothOldAndNewPrices(item, true)) {
                                openPriceSelectionCard(item, 1, undefined, true);
                              } else {
                                const added = addItemToCart(item, 1, undefined, undefined, false, undefined, undefined, undefined, true);
                                if (added) {
                                  playScanBeep('success');
                                  setScanStatusMessage({
                                    text: `✓ තොග මිලට එක්විය: ${getBillItemName(item)} x 1 (Rs. ${formatLKR(item.wholesalePrice || item.sellingPrice)})`,
                                    type: 'success',
                                  });
                                  setShowProductList(false);
                                  focusSearchInput();
                                }
                              }
                            }}
                            className="px-1.5 h-6 rounded bg-purple-950 hover:bg-purple-800 border border-purple-700/80 text-purple-200 text-[10px] font-bold flex items-center gap-0.5 transition-colors shadow"
                            title="තොග මිලට එක් කරන්න (Wholesale)"
                          >
                            <span>තොග</span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="Add item"
                          onClick={(e) => {
                            e.stopPropagation();
                            const isWholesale = billingPriceType === 'wholesale';
                            if (isPhoneOrTouchDevice() || hasBothOldAndNewPrices(item, isWholesale)) {
                              openPriceSelectionCard(item, 1, undefined, isWholesale);
                            } else {
                              const added = addItemToCart(item, 1, undefined, undefined, false, undefined, undefined, undefined, isWholesale);
                              if (added) {
                                playScanBeep('success');
                                setScanStatusMessage({
                                  text: isWholesale
                                    ? `✓ තොග මිලට එක්විය: ${getBillItemName(item)} x 1 (Rs. ${formatLKR(item.wholesalePrice || item.sellingPrice)})`
                                    : `✓ එකතු කරන ලදී: ${getBillItemName(item)} x 1 (Rs. ${formatLKR(item.sellingPrice)})`,
                                  type: 'success',
                                });
                                setShowProductList(false);
                                focusSearchInput();
                              }
                            }
                          }}
                          className={`w-6 h-6 rounded flex items-center justify-center transition-colors shadow ${
                            isHighlighted
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold'
                              : 'bg-slate-800 group-hover:bg-emerald-600 text-slate-300 group-hover:text-white'
                          }`}
                          title="බිලට එක් කරන්න (Enter)"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            </div>
          </>
        ) : cart.length > 0 ? (
          /* VIEW 2: FULL EDITABLE BILL ITEMS LIST ON THE LEFT (when an item is added to the bill) */
          <div className={
            isMobileFullBilling || isMobileScanBilling
              ? 'fixed inset-0 z-[60] bg-slate-950 p-2.5 flex flex-col gap-2 md:static md:inset-auto md:z-auto md:bg-transparent md:p-0 md:h-full'
              : 'flex flex-col gap-2.5 h-full'
          }>
            {/* Mobile-only ultra-clean Scan Billing Header: ONLY item list title + camera icon to scan next item (no other POS buttons!) */}
            {isMobileScanBilling && (
              <div className="md:hidden bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="font-bold text-slate-100 text-xs">
                    {language === 'si' ? 'එකතු වූ භාණ්ඩ ලැයිස්තුව' : 'Added Items List'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-[11px] font-mono font-bold">
                    {cart.length}
                  </span>
                </div>
                <button
                  type="button"
                  id="mobile-scan-bill-top-camera-btn"
                  onClick={() => setIsCameraOpen(true)}
                  className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white border border-emerald-400/70 shadow-md cursor-pointer shrink-0"
                  title={language === 'si' ? 'කැමරාවෙන් තවත් භාණ්ඩ Scan කරන්න' : 'Scan Next Item'}
                  aria-label={language === 'si' ? 'කැමරාවෙන් Scan කරන්න' : 'Scan Barcode'}
                >
                  <Camera className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>
            )}
            {/* Mobile-only clean header when in Full-Screen Mobile Billing session (opened from Add Items) */}
            {isMobileFullBilling && !isMobileScanBilling && (
              <div className="md:hidden bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 flex items-center justify-between gap-1.5 shrink-0">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowProductList(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>{language === 'si' ? 'භාණ්ඩ' : 'Items'}</span>
                  </button>
                  <button
                    type="button"
                    id="mobile-full-bill-top-camera-btn"
                    onClick={() => setIsCameraOpen(true)}
                    className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-400/70 cursor-pointer active:scale-95 shrink-0"
                    title={language === 'si' ? 'කැමරාවෙන් Scan කරන්න' : 'Scan Barcode'}
                  >
                    <Camera className="w-4 h-4 stroke-[2.5]" />
                  </button>
                  <button
                    type="button"
                    id="mobile-full-bill-switch-to-model2-btn"
                    onClick={() => switchPosDashboardModel('grid')}
                    className="px-2 py-1.5 rounded-lg bg-white hover:bg-orange-50 text-neutral-900 border border-neutral-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
                    title="සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-orange-600" />
                    <span>M2</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {latestIssuedBill && (
                    <button
                      type="button"
                      id="mobile-bill-prev-issued-bill-btn"
                      onClick={() => {
                        setAutoPrintReceipt(false);
                        setCompletedBill(latestIssuedBill);
                      }}
                      className="px-2 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer active:scale-95"
                      title={language === 'si' ? 'අවසන් බිල්පත බලන්න' : 'View Previous Bill'}
                    >
                      <Receipt className="w-3 h-3 stroke-[2.5]" />
                      <span>{language === 'si' ? 'පෙර බිල' : 'Prev Bill'}</span>
                    </button>
                  )}
                  {heldBills.length > 0 && (
                    <button
                      type="button"
                      id="mobile-bill-prev-bill-btn"
                      onClick={() => {
                        if (heldBills.length === 1) {
                          handleRecallHeldBill(heldBills[0]);
                        } else {
                          setIsHeldBillsModalOpen(true);
                        }
                      }}
                      className="px-2 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <Undo2 className="w-3 h-3 stroke-[2.5]" />
                      <span>{language === 'si' ? `රඳවා (${heldBills.length})` : `Held (${heldBills.length})`}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    id="mobile-bill-next-bill-btn"
                    onClick={handleHoldCurrentBill}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-extrabold cursor-pointer active:scale-95"
                  >
                    Next Bill
                  </button>
                </div>

                <button
                  type="button"
                  onClick={clearCart}
                  className="p-1.5 bg-rose-950/60 text-rose-400 rounded-lg border border-rose-900/60 cursor-pointer shrink-0"
                  title={t('clearBill')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
            {/* Top Bar for Bill Items View */}
            <div className={`${isMobileFullBilling || isMobileScanBilling ? 'hidden md:flex' : 'flex'} bg-slate-900 border border-slate-800 rounded-xl p-2 sm:p-3 shadow-md flex-col sm:flex-row items-center justify-between gap-2`}>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-xs sm:text-sm flex items-center gap-2">
                    <span>{language === 'si' ? 'බිල්පතේ භාණ්ඩ ලැයිස්තුව' : 'Bill Items'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-[11px] font-mono font-bold">
                      {cart.length} {t('itemCount')}
                    </span>
                  </h3>
                  <p className="hidden sm:block text-[11px] text-slate-400">
                    {language === 'si' ? 'ප්‍රමාණය [↑/↓] සහ මිල මෙතැනින් සංස්කරණය (Edit) කරන්න' : 'Adjust quantity [↑/↓] and unit price here'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                {/* Retail vs Wholesale Price Mode Toggle */}
                <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-700 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSwitchBillingPriceType('retail')}
                    className={`px-2 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      billingPriceType === 'retail'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="සිල්ලර මිලට බිල්පත් කිරීම (Retail Mode)"
                  >
                    <span>🏷️ සිල්ලර</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchBillingPriceType('wholesale')}
                    className={`px-2 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      billingPriceType === 'wholesale'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="තොග මිලට බිල්පත් කිරීම (Wholesale Mode)"
                  >
                    <span>📦 තොග</span>
                  </button>
                </div>

                {/* Search / Barcode Quick Add Input + Camera Scan */}
                <div className="flex items-center gap-1.5 flex-1 sm:w-64">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      id="pos-search-input"
                      ref={searchInputRef}
                      type="text"
                      placeholder={t('searchPlaceholder')}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (searchQuery.trim()) {
                            handleBarcodeSubmitRef.current(searchQuery.trim());
                            setSearchQuery('');
                          } else {
                            setShowProductList(true);
                          }
                        } else {
                          handleInputArrowNav(e, 'pos-search-input');
                        }
                      }}
                      className="w-full bg-slate-950 text-slate-100 text-xs pl-7 pr-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 font-medium placeholder-slate-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
                    className="inline-flex p-1.5 bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white rounded-lg border border-emerald-500/60 shadow-sm cursor-pointer shrink-0"
                    title={language === 'si' ? 'කැමරාවෙන් බාර්කෝඩ් ස්කෑන් කරන්න' : 'Scan Barcode with Camera'}
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>

                {/* Switch to Model 2 (White Visual Grid POS) */}
                <button
                  id="pos-switch-to-model2-btn"
                  type="button"
                  onClick={() => switchPosDashboardModel('grid')}
                  className="px-2.5 py-1.5 bg-white hover:bg-orange-50 text-neutral-900 border border-neutral-300 rounded-lg text-xs font-bold flex items-center gap-1 shrink-0 transition-all cursor-pointer whitespace-nowrap"
                  title="සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-orange-600" />
                  <span>Model 2</span>
                </button>

                {/* Clear Cart Button */}
                <button
                  id="clear-bill-btn"
                  type="button"
                  onClick={clearCart}
                  className="p-1.5 bg-rose-950/40 hover:bg-rose-900/60 active:scale-95 text-rose-400 rounded-lg text-xs border border-rose-900/60 flex items-center justify-center shrink-0 transition-all cursor-pointer"
                  title={t('clearBill')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Editable Bill Items View */}
            <div className="flex-1 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-lg flex flex-col min-h-[120px] md:min-h-[380px]">
              {/* MOBILE VIEW (phones & small screens - md:hidden):
                  Compact single-line header (Item Name, Qty, Price, Total Price) + compact item rows below */}
              <div ref={mobileCartContainerRef} className="md:hidden flex-1 overflow-y-auto flex flex-col scrollbar-thin bg-slate-950/40">
                {/* Single-line compact table header */}
                <div className="bg-slate-950/95 border-b border-slate-700 px-2 py-1.5 grid grid-cols-12 gap-1 text-[10px] font-extrabold text-slate-200 items-center sticky top-0 z-10">
                  <div className="col-span-4 truncate">{language === 'si' ? 'භාණ්ඩය' : 'Item Name'}</div>
                  <div className="col-span-3 text-center">{language === 'si' ? 'Qty' : 'Qty'}</div>
                  <div className="col-span-2 text-right">{language === 'si' ? 'මිල' : 'Price'}</div>
                  <div className="col-span-3 text-right">{language === 'si' ? 'එකතුව' : 'Total'}</div>
                </div>

                {/* Compact Bill Items List below header */}
                <div className="divide-y divide-slate-800/80">
                  {displayCart.map(({ cartItem, originalIdx, itemNumberInBill, isLatestAdded }) => {
                    const item = cartItem.item;
                    const isSelected = selectedCartIndex === originalIdx || (selectedCartIndex === null && isLatestAdded);
                    return (
                      <div
                        key={originalIdx}
                        onClick={() => setSelectedCartIndex(originalIdx)}
                        className={`px-2 py-1.5 grid grid-cols-12 gap-1 items-center transition-colors ${
                          isSelected ? 'bg-slate-800/90 ring-1 ring-inset ring-emerald-500/60' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        {/* Item Name */}
                        <div className="col-span-4 min-w-0 pr-0.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[9px] font-mono font-bold text-indigo-300 shrink-0">
                              {itemNumberInBill}.
                            </span>
                            <span className="text-[11px] font-bold text-white truncate leading-tight">
                              {getBillItemName(item)}
                            </span>
                          </div>
                          {(cartItem.batchName || cartItem.discount > 0) && (
                            <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                              {cartItem.batchName && (
                                <span className={`text-[8px] font-bold px-1 rounded border leading-tight ${
                                  cartItem.batchName.includes('පැරණි')
                                    ? 'bg-amber-950/90 text-amber-300 border-amber-700/70'
                                    : 'bg-emerald-950/90 text-emerald-300 border-emerald-700/70'
                                }`}>
                                  {cartItem.batchName}
                                </span>
                              )}
                              {cartItem.discount > 0 && (
                                <span className="text-[9px] font-mono text-cyan-300">
                                  -{formatLKR(cartItem.discount)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Qty Stepper */}
                        <div className="col-span-3 flex items-center justify-center gap-0.5">
                          {(() => {
                            const isWeighedRow = Boolean(item.isWeighed || item.unit === 'kg' || item.unit === 'g');
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    clearEditingQty(originalIdx);
                                    updateCartItemQuantity(
                                      originalIdx,
                                      isWeighedRow
                                        ? Math.max(0.05, Math.round((cartItem.quantity - 0.1) * 1000) / 1000)
                                        : cartItem.quantity - 1
                                    );
                                  }}
                                  className="w-5 h-6 rounded bg-slate-800 hover:bg-slate-700 active:scale-90 text-white font-bold flex items-center justify-center border border-slate-700 shrink-0 cursor-pointer"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>

                                <input
                                  id={`mobile-cart-qty-input-${originalIdx}`}
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    editingQtyMap[originalIdx] !== undefined
                                      ? editingQtyMap[originalIdx]
                                      : String(cartItem.quantity)
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                  onFocus={(e) => e.target.select()}
                                  onBlur={() => clearEditingQty(originalIdx)}
                                  onChange={(e) =>
                                    handleInlineQtyInputChange(originalIdx, e.target.value, isWeighedRow)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      clearEditingQty(originalIdx);
                                      focusSearchInput(true);
                                    } else if (e.key === 'ArrowUp') {
                                      e.preventDefault();
                                      clearEditingQty(originalIdx);
                                      if (originalIdx > 0) {
                                        const prevInput = document.getElementById(`mobile-cart-qty-input-${originalIdx - 1}`) as HTMLInputElement | null;
                                        if (prevInput) {
                                          prevInput.focus();
                                          prevInput.select();
                                        }
                                      }
                                    } else if (e.key === 'ArrowDown') {
                                      e.preventDefault();
                                      clearEditingQty(originalIdx);
                                      if (originalIdx < cart.length - 1) {
                                        const nextInput = document.getElementById(`mobile-cart-qty-input-${originalIdx + 1}`) as HTMLInputElement | null;
                                        if (nextInput) {
                                          nextInput.focus();
                                          nextInput.select();
                                        }
                                      }
                                    }
                                  }}
                                  className="w-9 min-w-0 bg-slate-950 text-white font-mono text-[11px] font-bold py-0.5 rounded border border-emerald-500/50 focus:outline-none focus:border-emerald-400 text-center"
                                />

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    clearEditingQty(originalIdx);
                                    updateCartItemQuantity(
                                      originalIdx,
                                      isWeighedRow
                                        ? Math.round((cartItem.quantity + 0.1) * 1000) / 1000
                                        : cartItem.quantity + 1
                                    );
                                  }}
                                  className="w-5 h-6 rounded bg-emerald-700 hover:bg-emerald-600 active:scale-90 text-white font-bold flex items-center justify-center border border-emerald-500/60 shrink-0 cursor-pointer"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>
                              </>
                            );
                          })()}
                        </div>

                        {/* Unit Price */}
                        <div className="col-span-2 text-right font-mono text-[11px] font-semibold text-amber-300 truncate">
                          {formatLKR(cartItem.unitPrice)}
                        </div>

                        {/* Total Price + Compact Edit/Delete */}
                        <div className="col-span-3 flex items-center justify-end gap-1 min-w-0">
                          <span className="font-mono text-[11px] font-black text-emerald-300 truncate">
                            {formatLKR(cartItem.total)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCartIndex(originalIdx);
                              const liveItem = items.find((i) => i.id === cartItem.item.id || (Boolean(cartItem.item.barcode) && i.barcode === cartItem.item.barcode)) || cartItem.item;
                              setBatchEditModalItem({ item: liveItem, cartIndex: originalIdx });
                            }}
                            className="p-1 rounded bg-slate-800 hover:bg-emerald-700 text-slate-300 hover:text-white shrink-0 cursor-pointer"
                            title={`${t('editWord')} [F1]`}
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeCartItem(originalIdx);
                            }}
                            className="p-1 rounded bg-rose-950/60 hover:bg-rose-800 text-rose-300 shrink-0 cursor-pointer"
                            title={t('deleteWord')}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* DESKTOP VIEW (table for md:flex and larger):
                  Spreadsheet table format with clean compact columns */}
              <div className="hidden md:flex md:flex-col flex-1 overflow-hidden">
                <div className="bg-slate-950/90 border-b border-slate-700 px-2.5 py-1.5 grid grid-cols-12 gap-1.5 text-[10px] font-bold text-slate-200 uppercase tracking-wider">
                  <div className="col-span-1 text-center text-slate-300 flex items-center justify-center">
                    <span>#</span>
                  </div>
                  <div className="col-span-4 text-slate-100">{t('itemCol')}</div>
                  <div className="col-span-2 text-right text-slate-100">{t('priceCol')}</div>
                  <div className="col-span-2 text-center text-slate-100">{t('qtyCol')}</div>
                  <div className="col-span-2 text-right text-slate-100">{t('totalCol')}</div>
                  <div className="col-span-1 text-center text-slate-300 flex items-center justify-center gap-1">
                    <span>{t('actionCol')}</span>
                    <span className="text-[8px] bg-emerald-950 text-emerald-300 px-1 py-0.2 rounded font-mono font-bold border border-emerald-500/40" title="සංස්කරණය කිරීමට F1 ඔබන්න">
                      F1
                    </span>
                  </div>
                </div>

                <div ref={desktopCartContainerRef} className="flex-1 overflow-y-auto divide-y divide-slate-800/70 scrollbar-thin">
                  {displayCart.map(({ cartItem, originalIdx, itemNumberInBill, isLatestAdded }) => {
                    const item = cartItem.item;
                    const isSelected = selectedCartIndex === originalIdx || (selectedCartIndex === null && isLatestAdded);
                    return (
                      <div
                        key={originalIdx}
                        onClick={() => setSelectedCartIndex(originalIdx)}
                        onDoubleClick={() =>
                          openItemAdjustModal(
                            item,
                            cartItem.quantity,
                            cartItem.unitPrice,
                            'qty',
                            cartItem.discountPercent,
                            cartItem.discount,
                            true,
                            cartItem.isWholesale,
                            cartItem.batchId,
                            cartItem.batchName,
                            cartItem.costPrice,
                            originalIdx
                          )
                        }
                        className={`px-2.5 py-1.5 grid grid-cols-12 gap-1.5 items-center transition-colors cursor-pointer ${
                          isSelected ? 'bg-slate-800/90 ring-1 ring-emerald-500/60' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        {/* # Index */}
                        <div className="col-span-1 text-center text-[11px] font-mono text-slate-200 font-bold flex items-center justify-center">
                          <span className="text-slate-100 font-bold">#{itemNumberInBill}</span>
                        </div>

                        {/* Item Details */}
                        <div className="col-span-4 min-w-0">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="font-semibold text-white text-[11px] leading-tight truncate">
                              {getBillItemName(item)}
                            </span>
                            {cartItem.batchName && (
                              <span className={`text-[9px] font-bold px-1 py-0 rounded border inline-flex items-center ${
                                cartItem.batchName.includes('පැරණි')
                                  ? 'bg-amber-950 text-amber-300 border-amber-600/70'
                                  : 'bg-emerald-950 text-emerald-300 border-emerald-600/70'
                              }`}>
                                {cartItem.batchName}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-300 font-medium flex-wrap">
                            {item.itemNumber && (
                              <span className="font-mono text-indigo-200 font-bold bg-indigo-900 px-1 py-0 rounded border border-indigo-700 shadow-sm text-[9px]">
                                #{item.itemNumber}
                              </span>
                            )}
                            <span className="font-mono text-emerald-300 font-semibold text-[10px]">{item.barcode}</span>
                            {item.netWeightVolume && (
                              <span className="font-semibold text-[9px] text-cyan-300 bg-cyan-950 px-1 py-0 rounded border border-cyan-700/60">
                                ⚖️ {item.netWeightVolume}
                              </span>
                            )}
                          </div>
                          {cartItem.discount > 0 && (
                            <div className="mt-0.5">
                              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-cyan-300 bg-cyan-950/90 px-1 py-0 rounded border border-cyan-500/60 shadow-sm">
                                <span>✓ {cartItem.discountPercent ? `${cartItem.discountPercent}%` : ''} {t('discount')}: -Rs. {formatLKR(cartItem.discount)}</span>
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Unit Price (Read-only as requested: mila kauluwen mila wenas karanna denna epa) */}
                        <div className="col-span-2 text-right flex items-center justify-end">
                          <div className="font-mono text-[11px] font-bold text-amber-300 px-2 py-0.5 bg-slate-950/90 rounded-md border border-slate-700 shadow-inner">
                            Rs. {formatLKR(cartItem.unitPrice)}
                          </div>
                        </div>

                        {/* Quantity Stepper & Input */}
                        <div className="col-span-2 flex items-center justify-center gap-1">
                          {(() => {
                            const isWeighedRow = Boolean(item.isWeighed || item.unit === 'kg' || item.unit === 'g');
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    clearEditingQty(originalIdx);
                                    updateCartItemQuantity(
                                      originalIdx,
                                      isWeighedRow
                                        ? Math.max(0.05, Math.round((cartItem.quantity - 0.1) * 1000) / 1000)
                                        : cartItem.quantity - 1
                                    );
                                  }}
                                  className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 active:scale-90 text-slate-200 flex items-center justify-center text-[10px] transition-transform font-bold shrink-0"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>

                                <input
                                  id={`cart-qty-input-${originalIdx}`}
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    editingQtyMap[originalIdx] !== undefined
                                      ? editingQtyMap[originalIdx]
                                      : String(cartItem.quantity)
                                  }
                                  onFocus={(e) => e.target.select()}
                                  onBlur={() => clearEditingQty(originalIdx)}
                                  onChange={(e) =>
                                    handleInlineQtyInputChange(originalIdx, e.target.value, isWeighedRow)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      clearEditingQty(originalIdx);
                                      focusSearchInput(true);
                                    } else if (e.key === 'ArrowUp') {
                                      e.preventDefault();
                                      clearEditingQty(originalIdx);
                                      if (originalIdx > 0) {
                                        const prevInput = document.getElementById(`cart-qty-input-${originalIdx - 1}`) as HTMLInputElement | null;
                                        if (prevInput) {
                                          prevInput.focus();
                                          prevInput.select();
                                        }
                                      }
                                    } else if (e.key === 'ArrowDown') {
                                      e.preventDefault();
                                      clearEditingQty(originalIdx);
                                      if (originalIdx < cart.length - 1) {
                                        const nextInput = document.getElementById(`cart-qty-input-${originalIdx + 1}`) as HTMLInputElement | null;
                                        if (nextInput) {
                                          nextInput.focus();
                                          nextInput.select();
                                        }
                                      }
                                    }
                                  }}
                                  className="w-10 lg:w-12 xl:w-14 bg-slate-950 text-center font-mono text-[11px] font-bold text-white py-0.5 rounded-md border border-emerald-500/60 focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/50 shadow-inner"
                                  title={t('qtyCol')}
                                />

                                <button
                                  type="button"
                                  onClick={() => {
                                    clearEditingQty(originalIdx);
                                    updateCartItemQuantity(
                                      originalIdx,
                                      isWeighedRow
                                        ? Math.round((cartItem.quantity + 0.1) * 1000) / 1000
                                        : cartItem.quantity + 1
                                    );
                                  }}
                                  className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 active:scale-90 text-slate-200 flex items-center justify-center text-[10px] transition-transform font-bold shrink-0"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>

                                <span className="text-[10px] text-slate-300 font-semibold ml-0.5 shrink-0">
                                  {item.unit}
                                </span>
                              </>
                            );
                          })()}
                        </div>

                        {/* Line Total & Profit / Loss */}
                        <div className="col-span-2 text-right flex flex-col items-end justify-center">
                          <div className="font-mono font-bold text-[11px] text-emerald-300">
                            Rs. {formatLKR(cartItem.total)}
                          </div>
                          {cartItem.discount > 0 && (
                            <div className="text-[9px] font-mono text-slate-400 line-through">
                              Rs. {formatLKR(cartItem.unitPrice * cartItem.quantity)}
                            </div>
                          )}
                          {/* Real-time Item Profit vs Loss badge */}
                          {(() => {
                            const invItem = items.find((it) => it.id === item.id || (Boolean(item.barcode) && it.barcode === item.barcode));
                            const availableFree = Math.max(0, (invItem?.freeQuantity !== undefined ? invItem.freeQuantity : item.freeQuantity) || 0);
                            const freeUnits = Math.min(cartItem.quantity, availableFree);
                            const paidUnits = Math.max(0, cartItem.quantity - freeUnits);
                            const effectiveCost = cartItem.costPrice !== undefined ? cartItem.costPrice : (invItem?.buyingPrice !== undefined ? invItem.buyingPrice : item.buyingPrice || 0);
                            const itemCost = effectiveCost * paidUnits;
                            const profitLoss = Math.round((cartItem.total - itemCost) * 100) / 100;
                            if (effectiveCost <= 0) return null;

                            return (
                              <div className="mt-0.5">
                                {profitLoss > 0 ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 px-1 py-0 rounded text-[9px] font-mono font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40"
                                    title={`පිරිවැය: Rs. ${formatLKR(itemCost)} | +Rs. ${formatLKR(profitLoss)}`}
                                  >
                                    <TrendingUp className="w-2 h-2 text-emerald-400" />
                                    <span>+Rs. {formatLKR(profitLoss)}</span>
                                  </span>
                                ) : profitLoss < 0 ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 px-1 py-0 rounded text-[9px] font-mono font-black bg-rose-950 text-rose-300 border border-rose-500 shadow-sm animate-pulse"
                                    title={`පිරිවැය: Rs. ${formatLKR(itemCost)} | -Rs. ${formatLKR(Math.abs(profitLoss))}`}
                                  >
                                    <TrendingDown className="w-2 h-2 text-rose-400" />
                                    <span>-Rs. {formatLKR(Math.abs(profitLoss))}</span>
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center px-1 py-0 rounded text-[9px] font-mono text-slate-400 bg-slate-900 border border-slate-700"
                                    title="පිරිවැය මිලට විකිණේ (Rs. 0)"
                                  >
                                    Rs. 0
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Actions */}
                        <div className="col-span-1 flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedCartIndex(originalIdx);
                              const liveItem = items.find((i) => i.id === cartItem.item.id || (Boolean(cartItem.item.barcode) && i.barcode === cartItem.item.barcode)) || cartItem.item;
                              setBatchEditModalItem({ item: liveItem, cartIndex: originalIdx });
                            }}
                            className={`p-1 rounded-md transition-colors cursor-pointer flex items-center gap-0.5 group ${
                              isSelected
                                ? 'bg-emerald-600 text-white shadow-sm font-bold'
                                : 'hover:bg-emerald-950/60 text-slate-300 hover:text-emerald-300'
                            }`}
                            title={`${t('editWord')} [F1]`}
                          >
                            <Edit3 className="w-3 h-3" />
                            {isSelected && (
                              <span className="text-[8px] bg-slate-900 text-emerald-300 px-1 py-0 rounded font-mono font-bold border border-emerald-400/40">
                                F1
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeCartItem(originalIdx);
                            }}
                            className="p-1 rounded-md hover:bg-rose-950/60 text-slate-300 hover:text-rose-400 transition-colors cursor-pointer"
                            title={t('deleteWord')}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>

            {/* Mobile Bill Summary, Payment & Print Buttons (Shown below Bill Items on Phone) */}
            <div className="md:hidden bg-slate-900 border border-slate-800 rounded-xl p-3 shadow-lg flex flex-col gap-2.5 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-semibold">
                  {t('itemsInBill')}: <strong className="text-white font-mono">{cart.length}</strong>
                  {calculatedDiscount > 0 && (
                    <span className="ml-2 text-amber-300 font-mono">(-Rs. {formatLKR(calculatedDiscount)})</span>
                  )}
                </span>
                <div className="text-right">
                  <span className="text-[11px] text-slate-400 mr-1.5">{t('netTotal')}:</span>
                  <span className="text-emerald-400 text-lg font-black font-mono">Rs. {formatLKR(grandTotal)}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  id="mobile-open-payment-btn"
                  onClick={() => setIsMobilePaymentOpen(true)}
                  className="flex-1 py-3 px-3 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 hover:from-emerald-500 hover:to-teal-400 active:scale-[0.98] text-white font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-emerald-950 ring-2 ring-emerald-400/70 cursor-pointer"
                >
                  <Wallet className="w-4 h-4 stroke-[2.5]" />
                  <span>{language === 'si' ? 'ගෙවීම් පර්යන්තය' : 'Payments'}</span>
                </button>
                <button
                  type="button"
                  id="mobile-bill-direct-print-btn"
                  onClick={() => handleCheckout(true)}
                  className="px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 font-black text-sm flex items-center justify-center gap-1.5 shadow-xl border border-amber-300 cursor-pointer"
                >
                  <Printer className="w-4 h-4 stroke-[2.5]" />
                  <span>Print</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Empty Cart Actions: Mobile Camera Scan + Previous Bill / Held Bills, and Desktop Previous Bill / Held Bills */
          <div className="pt-1 space-y-2.5">
            <div className="md:hidden flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="mobile-top-camera-scan-btn"
                onClick={() => setIsCameraOpen(true)}
                className="inline-flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 hover:from-emerald-500 hover:to-teal-400 active:scale-[0.98] text-white font-black text-sm shadow-lg shadow-emerald-950/70 border border-emerald-300/80 cursor-pointer transition-all"
                title={language === 'si' ? 'කැමරාවෙන් Scan කරන්න' : 'Scan Barcode (Camera)'}
              >
                <Camera className="w-6 h-6 stroke-[2.5] shrink-0" />
                <span>{language === 'si' ? 'කැමරාවෙන් Scan කරන්න' : 'Scan Barcode'}</span>
              </button>

              <button
                type="button"
                id="mobile-top-switch-to-model2-btn"
                onClick={() => switchPosDashboardModel('grid')}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-white hover:bg-orange-50 active:scale-[0.98] text-neutral-900 border border-neutral-300 text-xs sm:text-sm font-extrabold shadow-lg cursor-pointer transition-all whitespace-nowrap shrink-0"
                title="සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)"
              >
                <LayoutGrid className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Model 2</span>
              </button>

              {latestIssuedBill && (
                <button
                  type="button"
                  id="mobile-top-prev-bill-btn"
                  onClick={() => {
                    setAutoPrintReceipt(false);
                    setCompletedBill(latestIssuedBill);
                  }}
                  className="inline-flex items-center gap-2 py-2.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white font-black text-xs sm:text-sm shadow-lg border border-indigo-400/70 cursor-pointer transition-all"
                  title={language === 'si' ? 'අවසන් බිල්පත බලන්න / මුද්‍රණය කරන්න' : 'View / Reprint Previous Bill'}
                >
                  <Receipt className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span>{language === 'si' ? 'පෙර බිල' : 'Prev Bill'}</span>
                  <span className="font-mono text-[11px] bg-indigo-950/70 px-1.5 py-0.5 rounded text-indigo-200">
                    {latestIssuedBill.invoiceNumber}
                  </span>
                </button>
              )}

              {heldBills.length > 0 && (
                <button
                  type="button"
                  id="mobile-top-held-bills-btn"
                  onClick={() => {
                    if (heldBills.length === 1) {
                      handleRecallHeldBill(heldBills[0]);
                    } else {
                      setIsHeldBillsModalOpen(true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white font-black text-xs shadow-lg border border-sky-400/70 cursor-pointer transition-all"
                >
                  <Undo2 className="w-4 h-4 stroke-[2.5] shrink-0" />
                  <span>{language === 'si' ? `රඳවා (${heldBills.length})` : `Held (${heldBills.length})`}</span>
                </button>
              )}
            </div>

            {(latestIssuedBill || heldBills.length > 0) && (
              <div className="hidden md:flex flex-wrap items-center gap-2.5 bg-slate-900/80 border border-slate-800 rounded-2xl p-3">
                {latestIssuedBill && (
                  <button
                    type="button"
                    id="desktop-empty-prev-bill-btn"
                    onClick={() => {
                      setAutoPrintReceipt(false);
                      setCompletedBill(latestIssuedBill);
                    }}
                    className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white font-bold text-xs shadow-lg border border-indigo-400/60 cursor-pointer transition-all"
                    title={language === 'si' ? 'අවසන් බිල්පත බලන්න / මුද්‍රණය කරන්න' : 'View / Reprint Previous Bill'}
                  >
                    <Receipt className="w-4 h-4 shrink-0" />
                    <span>{language === 'si' ? 'පෙර බිල' : 'Previous Bill'}</span>
                    <span className="font-mono text-[11px] bg-indigo-950/75 px-2 py-0.5 rounded text-indigo-100">
                      #{latestIssuedBill.invoiceNumber} • Rs. {formatLKR(latestIssuedBill.total)}
                    </span>
                  </button>
                )}

                {heldBills.length > 0 && (
                  <button
                    type="button"
                    id="desktop-empty-held-bills-btn"
                    onClick={() => setIsHeldBillsModalOpen(true)}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white font-bold text-xs shadow-lg border border-sky-400/60 cursor-pointer transition-all"
                  >
                    <Undo2 className="w-4 h-4 shrink-0" />
                    <span>
                      {language === 'si' ? `රඳවා ඇති බිල් (${heldBills.length})` : `Held Bills (${heldBills.length})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* RIGHT COLUMN: Checkout Terminal & Payment (Desktop & Tablet always visible; Mobile uses Payment button sheet) */}
      <div className="hidden md:flex w-full md:w-[310px] lg:w-[375px] xl:w-[410px] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex-col justify-between overflow-hidden shrink-0 md:max-h-full">
        {/* Checkout Header */}
        <div className="px-3.5 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <Receipt className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-100 text-xs sm:text-sm leading-none">{t('paymentTerminal')}</h3>
              <p className="text-[10px] text-slate-300 font-semibold mt-0.5">
                {t('terminalSub')}: {generateInvoiceNumber(Date.now() % 1000)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {latestIssuedBill && (
              <button
                type="button"
                id="pos-terminal-prev-bill-btn"
                onClick={() => {
                  setAutoPrintReceipt(false);
                  setCompletedBill(latestIssuedBill);
                }}
                className="text-[11px] font-bold text-indigo-200 hover:text-white bg-indigo-950/70 hover:bg-indigo-600 px-2 py-1 rounded-lg border border-indigo-500/50 flex items-center gap-1 transition-colors cursor-pointer"
                title={language === 'si' ? 'අවසන් බිල්පත බලන්න' : 'View Previous Bill'}
              >
                <Receipt className="w-3 h-3" />
                <span>{language === 'si' ? 'පෙර බිල' : 'Prev Bill'}</span>
              </button>
            )}
            {cart.length > 0 && (
              <button
                id="clear-pos-cart-btn"
                onClick={clearCart}
                className="text-xs text-rose-300 hover:text-rose-200 hover:bg-rose-950/50 p-1.5 rounded-lg border border-rose-800/80 flex items-center transition-colors cursor-pointer"
                title={t('clearBill')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Cart Quick Overview Banner + Live Items List Inside Payment Terminal */}
        {cart.length > 0 ? (
          <>
            <div className="px-3 py-1.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center gap-2 text-slate-300 font-medium">
                <ShoppingBag className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {t('itemsInBill')}: <strong className="text-white font-mono font-bold">{cart.length} {t('itemCount')}</strong>
                </span>
                <span className="text-slate-600">•</span>
                <span className="font-mono text-slate-200">
                  {cart.reduce((acc, ci) => acc + ci.quantity, 0).toFixed(2).replace(/\.?0+$/, '')} {t('summaryTotalQty')}
                </span>
              </div>
              <span className="text-[11px] text-emerald-400 font-mono font-bold bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/50">
                Rs. {formatLKR(subtotal)}
              </span>
            </div>

            {/* Live Bill Items Preview directly inside Payment Terminal */}
            <div
              id="terminal-cart-items-list"
              className="max-h-[165px] overflow-y-auto divide-y divide-slate-800/80 bg-slate-950/75 border-b border-slate-800 shrink-0 scrollbar-thin"
            >
              {displayCart.map(({ cartItem, originalIdx, itemNumberInBill, isLatestAdded }) => {
                const isSelected = selectedCartIndex === originalIdx || (selectedCartIndex === null && isLatestAdded);
                return (
                  <div
                    key={`term-item-${originalIdx}`}
                    onClick={() => setSelectedCartIndex(originalIdx)}
                    className={`px-3 py-1.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSelected ? 'bg-emerald-950/40' : 'hover:bg-slate-900/80'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono font-bold text-indigo-300 shrink-0">
                          {itemNumberInBill}.
                        </span>
                        <span className="font-bold text-slate-100 truncate text-[11px]">
                          {getBillItemName(cartItem.item)}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 pl-4 flex items-center gap-1.5">
                        <span>
                          {cartItem.quantity} {cartItem.item.unit} × Rs. {formatLKR(cartItem.unitPrice)}
                        </span>
                        {cartItem.batchName && (
                          <span className="text-[9px] text-amber-300/90 truncate">
                            ({cartItem.batchName})
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono font-bold text-emerald-300 text-[11px]">
                        Rs. {formatLKR(cartItem.total)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCartItem(originalIdx);
                        }}
                        className="p-1 rounded hover:bg-rose-950/80 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                        title={t('deleteWord')}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="px-3 py-2 bg-slate-950/40 text-center text-xs text-slate-400 shrink-0">
            <span>{t('emptyCartTitle')}</span>
          </div>
        )}

        {/* Bill Calculations & Checkout Controls (Scrollable Middle Section) */}
        <div className="flex-1 overflow-y-auto scrollbar-thin p-2.5 sm:p-3 flex flex-col gap-2">
          {/* Discount Trigger Bar (Opens Space Modal with Profit View) */}
          <div className="flex items-center justify-between text-xs bg-slate-950/90 p-2 rounded-xl border border-slate-800">
            <div className="flex items-center gap-1.5 text-slate-200 font-bold">
              <Percent className="w-3.5 h-3.5 text-amber-400" />
              <span>{t('discount')}:</span>
              {calculatedDiscount > 0 ? (
                <span className="text-amber-300 font-mono font-bold">
                  -Rs. {formatLKR(calculatedDiscount)} ({discountType === 'percent' ? `${discountPercent}%` : language === 'si' ? 'ස්ථාවර' : 'Fixed'})
                </span>
              ) : (
                <span className="text-slate-400 text-xs font-semibold">{t('noDiscount')}</span>
              )}
            </div>
            <button
              type="button"
              id="pos-open-discount-modal-btn"
              onClick={openDiscountModal}
              className="px-2 py-0.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-200 border border-amber-500/50 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm"
              title="Space"
            >
              <span>{t('addDiscountBtn')}</span>
              <span className="text-[9px] bg-amber-950/90 px-1.5 py-0.2 rounded border border-amber-600/50 text-amber-200 font-mono">
                Space
              </span>
            </button>
          </div>

          {/* Totals Breakdown */}
          <div className="bg-slate-950/60 p-2 rounded-xl border border-slate-800/80 flex flex-col gap-1 text-xs">
            <div className="flex justify-between text-xs text-slate-300 font-semibold">
              <span>{t('subtotal')}:</span>
              <span className="font-mono font-bold text-slate-100">Rs. {formatLKR(subtotal)}</span>
            </div>
            {calculatedDiscount > 0 && (
              <div className="flex justify-between text-xs text-amber-300 font-bold">
                <span>{t('discount')}:</span>
                <span className="font-mono">-Rs. {formatLKR(calculatedDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between items-center text-xs font-bold text-white pt-1 border-t border-slate-800">
              <span className="text-slate-200">{t('netTotal')}:</span>
              <span className="text-emerald-400 text-lg sm:text-xl font-black font-mono">Rs. {formatLKR(grandTotal)}</span>
            </div>

            {/* Bill Profit vs Loss Live Calculation */}
            {cart.length > 0 && totalCost > 0 && (
              <div className="flex justify-between items-center text-[11px] pt-1 border-t border-slate-800/90">
                <span className="text-slate-400 font-medium flex items-center gap-1">
                  {netProfitLoss >= 0 ? (
                    <>
                      <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400 font-bold">(+):</span>
                    </>
                  ) : (
                    <>
                      <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                      <span className="text-rose-400 font-bold">(-):</span>
                    </>
                  )}
                </span>
                <span
                  className={`font-mono font-bold px-2 py-0.5 rounded text-[11px] border flex items-center gap-1 ${
                    netProfitLoss >= 0
                      ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                      : 'bg-rose-950 text-rose-300 border-rose-500 font-black animate-pulse'
                  }`}
                >
                  <span>{netProfitLoss >= 0 ? `+Rs. ${formatLKR(netProfitLoss)}` : `-Rs. ${formatLKR(Math.abs(netProfitLoss))}`}</span>
                  {totalCost > 0 && (
                    <span className="text-[9px] opacity-75">
                      ({netProfitLoss >= 0 ? '+' : ''}{Math.round((netProfitLoss / totalCost) * 100)}%)
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Compact Payment Method Selector Cards */}
          <div className="grid grid-cols-4 gap-1">
            {(['cash', 'card', 'credit', 'online'] as PaymentMethod[]).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`py-1.5 px-1 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer ${
                  paymentMethod === method
                    ? 'bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-400'
                    : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-700/80'
                }`}
              >
                {method === 'cash' && <DollarSign className="w-3 h-3" />}
                {method === 'card' && <QrCode className="w-3 h-3" />}
                {method === 'credit' && <Wallet className="w-3 h-3" />}
                {method === 'online' && <Globe className="w-3 h-3" />}
                <span>
                  {method === 'cash'
                    ? t('cashMethod')
                    : method === 'card'
                    ? 'LankaQR'
                    : method === 'credit'
                    ? t('creditMethod')
                    : t('onlineMethod')}
                </span>
              </button>
            ))}
          </div>

          {/* Cash Tendered & Change Due - Dedicated Window */}
          {paymentMethod === 'cash' && (
            <div className="bg-slate-950/90 p-2 rounded-xl border border-slate-800 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-slate-100 flex items-center gap-1">
                    <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t('cashReceived')}:</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-semibold block">
                    {t('optionalNote')}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-300 font-extrabold font-mono">Rs.</span>
                  <input
                    id="cash-tendered-input"
                    ref={cashInputRef}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={cashTendered}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setCashTendered(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (cart.length > 0 && cashTendered.trim() !== '') {
                          handleCheckout(false);
                        } else if (!showProductList) {
                          setShowProductList(true);
                        } else if (cart.length > 0) {
                          handleCheckout(false);
                        }
                      } else if (e.key === ' ') {
                        e.preventDefault();
                        if (cashTendered.trim() !== '') {
                          // Cash entered + Space -> Finalize bill and show receipt
                          handleCheckout(false);
                        } else {
                          // Empty cash + Space -> Open discount & profit modal
                          openDiscountModal();
                        }
                      } else if (e.key === 'Shift') {
                        e.preventDefault();
                        if (cart.length > 0) {
                          handleCheckout(false);
                        }
                      } else {
                        handleInputArrowNav(e, 'cash-tendered-input');
                      }
                    }}
                    className="w-36 bg-slate-900 text-emerald-300 text-base font-black font-mono text-right px-3 py-1.5 rounded-xl border-2 border-emerald-500/60 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400 shadow-inner"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800 font-bold">
                <span className="text-slate-300">{t('changeDue')}:</span>
                <span className={`text-xs font-mono font-bold ${changeDue >= 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                  Rs. {formatLKR(changeDue)}
                </span>
              </div>
            </div>
          )}

          {/* Customer Details: Dedicated Credit Customer Ledger Box or Compact Cash/Card Contact */}
          {paymentMethod === 'credit' ? (
            <div className="bg-amber-950/30 border-2 border-amber-500/60 rounded-xl p-3 space-y-2.5 shadow-lg relative">
              <div className="flex items-center justify-between pb-1.5 border-b border-amber-500/20">
                <div className="flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold text-amber-300">
                    {t('creditCustomerSection')}
                  </span>
                </div>
                {existingCustomer ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    <UserCheck className="w-3 h-3" />
                    {t('existingCreditCustomer')}
                  </span>
                ) : customerPhone.trim().length >= 5 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    <UserPlus className="w-3 h-3" />
                    {t('newCreditCustomer')}
                  </span>
                ) : null}
              </div>

              {/* Phone number input with Auto-fill suggestions */}
              <div className="relative">
                <div className="flex items-center justify-between mb-0.5">
                  <label className="text-[10px] font-semibold text-slate-300 flex items-center gap-1">
                    <Phone className="w-3 h-3 text-amber-400" />
                    <span>{t('customerPhone')}</span>
                    <span className="text-amber-400">*</span>
                  </label>
                  {customersList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCustomerDropdown((prev) => !prev)}
                      className="text-[10px] text-amber-400 hover:text-amber-300 underline cursor-pointer"
                    >
                      {t('creditCustomersDirectory')} ({customersList.length})
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="customer-phone-input"
                    type="tel"
                    placeholder="077XXXXXXX"
                    value={customerPhone}
                    onChange={(e) => handlePhoneInputChange(e.target.value)}
                    onFocus={() => setShowCustomerDropdown(true)}
                    onKeyDown={(e) => handleInputArrowNav(e, 'customer-phone-input')}
                    className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-1.5 rounded-lg border border-amber-500/50 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 font-medium pr-7"
                  />
                  {customerPhone && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerPhone('');
                        setCustomerName('');
                        setCustomerAddress('');
                        setExistingCustomer(null);
                        setCustomerPreviousCredit(0);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Suggestions Dropdown */}
                {showCustomerDropdown && filteredCustomerSuggestions.length > 0 && (
                  <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-slate-900 border border-amber-500/50 rounded-xl shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                    <div className="p-1.5 bg-slate-950 border-b border-slate-800 text-[10px] font-semibold text-slate-400 flex items-center justify-between">
                      <span>ලියාපදිංචි පාරිභෝගිකයෙකු තෝරන්න</span>
                      <button
                        type="button"
                        onClick={() => setShowCustomerDropdown(false)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    {filteredCustomerSuggestions.map((cust) => {
                      const cCredit = getCustomerCreditBalance(cust.phone, bills || loadBills());
                      return (
                        <button
                          key={cust.id}
                          type="button"
                          onClick={() => handleSelectCustomer(cust)}
                          className="w-full text-left p-2 hover:bg-amber-950/40 border-b border-slate-800/60 last:border-b-0 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                              <span>{cust.name}</span>
                              <span className="text-[10px] font-normal text-amber-300">({cust.phone})</span>
                            </p>
                            {cust.address && (
                              <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                                <MapPin className="w-2.5 h-2.5 text-slate-500" />
                                {cust.address}
                              </p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-[10px] block text-slate-400">ණය ශේෂය</span>
                            <span className={`text-xs font-bold ${cCredit.previousBalance > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                              Rs. {formatLKR(cCredit.previousBalance)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Customer Name & Address inputs */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-300 mb-0.5 flex items-center gap-1">
                    <User className="w-3 h-3 text-amber-400" />
                    <span>{t('customerName')}</span>
                    <span className="text-amber-400">*</span>
                  </label>
                  <input
                    id="customer-name-input"
                    type="text"
                    placeholder="සුනිල් පෙරේරා"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    onKeyDown={(e) => handleInputArrowNav(e, 'customer-name-input')}
                    className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-1.5 rounded-lg border border-amber-500/40 focus:outline-none focus:border-amber-400 font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-300 mb-0.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-amber-400" />
                    <span>{t('customerAddress')}</span>
                  </label>
                  <input
                    id="customer-address-input"
                    type="text"
                    placeholder="දෙනියාය / ලිපිනය"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    onKeyDown={(e) => handleInputArrowNav(e, 'customer-address-input')}
                    className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-1.5 rounded-lg border border-amber-500/40 focus:outline-none focus:border-amber-400 font-medium"
                  />
                </div>
              </div>

              {/* Real-time Credit Ledger Calculation Box */}
              <div className="p-2 bg-slate-950/80 rounded-lg border border-amber-500/30 text-xs space-y-1">
                {customerPreviousCredit > 0 ? (
                  <>
                    <div className="flex justify-between items-center text-rose-300 font-bold bg-rose-950/60 border border-rose-500/50 px-2 py-1 rounded-md">
                      <span className="text-[11px] text-rose-300 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-rose-400" />
                        <span>{t('previousCreditDebt')}:</span>
                      </span>
                      <span className="font-mono font-black text-rose-400 text-xs">Rs. {formatLKR(customerPreviousCredit)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300 px-0.5">
                      <span className="text-[11px]">{t('thisBillCredit')}:</span>
                      <span className="font-semibold text-emerald-400">+ Rs. {formatLKR(grandTotal)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-amber-400 pt-1 border-t border-slate-800 px-0.5">
                      <span>{t('totalUpdatedCredit')}:</span>
                      <span className="text-sm font-black">Rs. {formatLKR(customerPreviousCredit + grandTotal)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between font-bold text-amber-300 items-center">
                    <span className="text-[11px]">{t('thisBillCredit')} (නව ණය):</span>
                    <span className="text-sm font-black text-amber-400">Rs. {formatLKR(grandTotal)}</span>
                  </div>
                )}
              </div>
            </div>
          ) : paymentMethod === 'card' ? (
            /* LankaQR Payment Box: QR Code Image + Reference No. */
            <div className="bg-slate-950/90 border border-indigo-500/50 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-indigo-400" />
                  <span>LankaQR ගෙවීම</span>
                </span>
                <label className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-950 hover:bg-indigo-900 text-indigo-200 border border-indigo-500/40 flex items-center gap-1 cursor-pointer">
                  <Upload className="w-3 h-3" />
                  <span>{uploadedQrUrl ? 'QR වෙනස්' : 'QR එක් කරන්න'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadLankaQrImage(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="flex items-center gap-2.5">
                {uploadedQrUrl ? (
                  <div className="w-24 h-24 rounded-lg bg-white p-1.5 border border-slate-700 shrink-0 flex items-center justify-center">
                    <img
                      src={uploadedQrUrl}
                      alt="LankaQR"
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-24 h-24 rounded-lg bg-slate-900 border border-dashed border-indigo-500/50 shrink-0 flex flex-col items-center justify-center text-center p-1.5 gap-1">
                    <QrCode className="w-7 h-7 text-indigo-400/70" />
                    <span className="text-[9px] text-slate-400 leading-tight">LankaQR රූපය උඩුගත කරන්න</span>
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <label
                    htmlFor="lankaqr-ref-input"
                    className="block text-[10px] font-semibold text-slate-300"
                  >
                    Reference No. (යොමු අංකය):
                  </label>
                  <input
                    id="lankaqr-ref-input"
                    type="text"
                    placeholder="උදා: QR20261220..."
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    className="w-full bg-slate-900 text-indigo-200 placeholder-slate-500 text-xs font-mono px-2.5 py-2 rounded-lg border border-indigo-500/50 focus:outline-none focus:border-indigo-400"
                  />
                  <p className="text-[10px] text-slate-400">
                    මුළු මුදල: <strong className="text-emerald-400 font-mono">Rs. {formatLKR(grandTotal)}</strong>
                  </p>
                </div>
              </div>
            </div>
          ) : paymentMethod === 'online' ? (
            /* Online Payment Box: Reference No. + Phone Number */
            <div className="bg-slate-950/90 border border-cyan-500/50 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                <Globe className="w-4 h-4 text-cyan-400" />
                <span>Online ගෙවීම (Transfer / Slip)</span>
              </div>
              {(() => {
                const hasBankDetails = Boolean(
                  storeSettings.bankName ||
                    storeSettings.bankBranch ||
                    storeSettings.bankAccountNumber ||
                    storeSettings.bankAccountName
                );
                return (
                  <div className="bg-slate-900 border border-cyan-500/40 rounded-lg p-2 text-[11px] space-y-1">
                    <div className="flex items-center gap-1 font-bold text-cyan-300 border-b border-slate-800 pb-1">
                      <Landmark className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span>බැංකු ගිණුම් විස්තර</span>
                    </div>
                    {hasBankDetails ? (
                      <div className="space-y-0.5 text-[11px]">
                        {storeSettings.bankName && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400 shrink-0">බැංකුව:</span>
                            <span className="text-slate-100 font-semibold text-right break-words">
                              {storeSettings.bankName}
                            </span>
                          </div>
                        )}
                        {storeSettings.bankBranch && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400 shrink-0">ශාඛාව:</span>
                            <span className="text-slate-100 font-medium text-right break-words">
                              {storeSettings.bankBranch}
                            </span>
                          </div>
                        )}
                        {storeSettings.bankAccountNumber && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400 shrink-0">ගිණුම් අංකය:</span>
                            <span className="text-cyan-200 font-mono font-bold text-right select-all break-all">
                              {storeSettings.bankAccountNumber}
                            </span>
                          </div>
                        )}
                        {storeSettings.bankAccountName && (
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-400 shrink-0">ගිණුම් හිමියා:</span>
                            <span className="text-slate-100 font-medium text-right break-words">
                              {storeSettings.bankAccountName}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[10px] text-amber-300/90 leading-snug">
                        ආයතනයේ සැකසුම් → බැංකු ගිණුම් විස්තර තුළ බැංකු තොරතුරු ඇතුළත් කරන්න.
                      </p>
                    )}
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 gap-2">
                <div>
                  <label
                    htmlFor="online-ref-input"
                    className="block text-[10px] font-semibold text-slate-300 mb-0.5"
                  >
                    Reference No. (යොමු අංකය):
                  </label>
                  <input
                    id="online-ref-input"
                    type="text"
                    placeholder="උදා: REF / Slip No."
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    className="w-full bg-slate-900 text-cyan-200 placeholder-slate-500 text-xs font-mono px-2.5 py-1.5 rounded-lg border border-cyan-500/50 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="customer-phone-input"
                    className="block text-[10px] font-semibold text-slate-300 mb-0.5 flex items-center gap-1"
                  >
                    <Phone className="w-3 h-3 text-cyan-400" />
                    <span>දුරකථන අංකය (Phone No.):</span>
                  </label>
                  <input
                    id="customer-phone-input"
                    type="tel"
                    placeholder="077XXXXXXX"
                    value={customerPhone}
                    onChange={(e) => handlePhoneInputChange(e.target.value)}
                    onKeyDown={(e) => handleInputArrowNav(e, 'customer-phone-input')}
                    className="w-full bg-slate-900 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-1.5 rounded-lg border border-cyan-500/50 focus:outline-none focus:border-cyan-400 font-medium"
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Standard Optional Customer Contact for Cash */
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <input
                id="customer-name-input"
                type="text"
                placeholder={t('customerName')}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                onKeyDown={(e) => handleInputArrowNav(e, 'customer-name-input')}
                className="bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 font-medium"
              />
              <input
                id="customer-phone-input"
                type="tel"
                placeholder={t('customerPhone')}
                value={customerPhone}
                onChange={(e) => handlePhoneInputChange(e.target.value)}
                onKeyDown={(e) => handleInputArrowNav(e, 'customer-phone-input')}
                className="bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 font-medium"
              />
            </div>
          )}
        </div>

        {/* Dedicated Pinned Action Footer: Issue Bill & Preview First */}
        <div className="p-2.5 sm:p-3 bg-slate-950 border-t border-slate-800 shrink-0">
          <button
            id="checkout-and-print-bill-btn"
            onClick={() => handleCheckout(false)}
            disabled={cart.length === 0}
            onKeyDown={(e) => handleInputArrowNav(e, 'checkout-and-print-bill-btn')}
            className={`w-full py-3 px-3.5 rounded-xl font-black text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-2xl transition-all active:scale-[0.98] ${
              cart.length > 0
                ? 'bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow-emerald-950 cursor-pointer ring-2 ring-emerald-400/80 hover:ring-emerald-300'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
            }`}
            title={language === 'si' ? 'බිල්පත නිකුත් කර බලන්න [F10 / Enter]' : 'Issue Bill & Preview [F10 / Enter]'}
          >
            <Printer className="w-5 h-5 stroke-[2.5] text-white" />
            <span className="tracking-wide">
              {language === 'si' ? 'බිල්පත නිකුත් කරන්න (බිල බලන්න)' : 'Issue Bill (View Receipt)'}
            </span>
            <span className="text-xs bg-emerald-950/90 px-2 py-0.5 rounded-md font-mono text-emerald-200 border border-emerald-500/60 shadow-sm font-bold">
              F10
            </span>
          </button>
        </div>
      </div>
        </>
      )}

      {/* DEDICATED DISCOUNT & PROFIT MODAL WINDOW (Triggered by Space Key) */}
      {isDiscountModalOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 animate-in fade-in"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setIsDiscountModalOpen(false);
              focusSearchInput();
            }
          }}
        >
          <div className="bg-slate-900 border-2 border-amber-500/60 rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 shadow-2xl shadow-amber-950/60 flex flex-col gap-4 text-slate-100">
            {/* Header */}
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-950/80 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <Percent className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-white">වට්ටම් හා ලාභ කවුළුව</h3>
                  <p className="text-xs text-amber-300/80">
                    Space යතුරෙන් විවෘත විය (Discount & Profit Window)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsDiscountModalOpen(false);
                  focusSearchInput();
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Bill Profit Summary Display */}
            <div className="bg-slate-950 rounded-xl p-3 border border-slate-800 flex flex-col gap-2">
              <div className="text-xs text-slate-400 font-medium">වත්මන් බිල්පතේ විස්තර:</div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-900/80 p-2 rounded-lg border border-slate-800/80">
                  <span className="text-slate-400 block text-[11px]">මුළු එකතුව (Subtotal):</span>
                  <span className="text-sm font-bold font-mono text-slate-200">Rs. {formatLKR(subtotal)}</span>
                </div>
                <div className="bg-emerald-950/40 p-2 rounded-lg border border-emerald-500/30">
                  <span className="text-emerald-400 block text-[11px] font-semibold">සම්පූර්ණ ලාභය (Gross Profit):</span>
                  <span className="text-base font-black font-mono text-emerald-300">Rs. {formatLKR(grossProfit)}</span>
                </div>
              </div>
              {grossProfit > 0 && subtotal > 0 && (
                <div className="text-[11px] text-slate-400 flex items-center justify-between px-1">
                  <span>ලාභ ප්‍රතිශතය (Margin):</span>
                  <span className="font-bold text-emerald-400 font-mono">
                    {Math.round((grossProfit / subtotal) * 100)}%
                  </span>
                </div>
              )}
            </div>

            {/* Quantity-Based Tier Price Discounts (ප්‍රමාණය අනුව වෙනස් වන මිල වට්ටම් ලෙස) */}
            {(() => {
              const tierRows = cart
                .map((ci, idx) => {
                  const liveItem =
                    items.find(
                      (i) =>
                        i.id === ci.item.id ||
                        (Boolean(ci.item.barcode) && i.barcode === ci.item.barcode)
                    ) || ci.item;
                  const basePrice =
                    liveItem.sellingPrice > 0 ? liveItem.sellingPrice : ci.unitPrice;
                  const options = getQuantityTierDiscountOptions(
                    liveItem,
                    ci.quantity,
                    basePrice
                  );
                  if (options.length === 0) return null;
                  const matched = [...options].reverse().find((o) => o.isMatched) || null;
                  return { ci, idx, liveItem, basePrice, options, matched };
                })
                .filter(Boolean) as Array<{
                  ci: CartItem;
                  idx: number;
                  liveItem: Item;
                  basePrice: number;
                  options: ReturnType<typeof getQuantityTierDiscountOptions>;
                  matched: ReturnType<typeof getQuantityTierDiscountOptions>[number] | null;
                }>;

              if (tierRows.length === 0) return null;

              const applyTierToCartRow = (
                idx: number,
                liveItem: Item,
                tier: ReturnType<typeof getQuantityTierDiscountOptions>[number]
              ) => {
                setCart((prev) => {
                  const target = prev[idx];
                  if (!target) return prev;
                  const maxStock =
                    liveItem.stockQuantity !== undefined ? liveItem.stockQuantity : Infinity;
                  const nextQty =
                    target.quantity < tier.minQty && tier.minQty <= maxStock
                      ? tier.minQty
                      : target.quantity;
                  const nextGross = Math.round(nextQty * tier.basePrice * 100) / 100;
                  const nextDiscAmt = Math.min(
                    nextGross,
                    Math.round(tier.unitDiscount * nextQty * 100) / 100
                  );
                  const nextDiscPct =
                    nextGross > 0 ? Math.round((nextDiscAmt / nextGross) * 1000) / 10 : 0;
                  const updated = [...prev];
                  updated[idx] = {
                    ...target,
                    quantity: nextQty,
                    unitPrice: tier.basePrice,
                    discount: nextDiscAmt,
                    discountPercent: nextDiscPct,
                    total: Math.max(0, nextGross - nextDiscAmt),
                    batchName: `ප්‍රමාණ වට්ටම (${tier.minQty}+)`,
                  };
                  cartRef.current = updated;
                  return updated;
                });
                playScanBeep('success');
              };

              const eligibleToApply = tierRows.filter((r) => r.matched);

              return (
                <div className="bg-cyan-950/35 border border-cyan-500/40 rounded-xl p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-cyan-300 text-xs font-bold">
                      <Tag className="w-3.5 h-3.5 shrink-0" />
                      <span>ප්‍රමාණය අනුව වට්ටම් (Qty Tier Discounts)</span>
                    </div>
                    {eligibleToApply.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          eligibleToApply.forEach((r) => {
                            if (r.matched) applyTierToCartRow(r.idx, r.liveItem, r.matched);
                          });
                        }}
                        className="px-2 py-0.5 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold cursor-pointer shrink-0"
                      >
                        සියල්ල යොදන්න
                      </button>
                    )}
                  </div>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-0.5">
                    {tierRows.map(({ ci, idx, liveItem, basePrice, options }) => (
                      <div
                        key={`${ci.item.id}-${idx}`}
                        className="bg-slate-950/85 border border-slate-800 rounded-lg p-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-100 truncate">
                            {getBillItemName(liveItem)}
                          </span>
                          <span className="font-mono text-slate-400 shrink-0">
                            {ci.quantity} {liveItem.unit} · Rs. {formatLKR(basePrice)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {options.map((opt) => {
                            const isApplied =
                              ci.quantity >= opt.minQty &&
                              Math.abs(ci.unitPrice - opt.basePrice) < 0.05 &&
                              Math.abs((ci.discount || 0) - opt.totalDiscountForQty) <= 0.5;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => applyTierToCartRow(idx, liveItem, opt)}
                                className={`px-2 py-1 rounded-md border text-[10px] font-mono text-left transition-all cursor-pointer ${
                                  isApplied
                                    ? 'bg-emerald-600 text-white border-emerald-400 font-bold'
                                    : opt.isMatched
                                    ? 'bg-cyan-950/90 hover:bg-cyan-900 text-cyan-200 border-cyan-500/70'
                                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                              >
                                <span className="font-bold">{opt.minQty}+</span>
                                <span> → Rs. {formatLKR(opt.tierUnitPrice)} </span>
                                <span className={isApplied ? 'text-emerald-100' : 'text-amber-300'}>
                                  (වට්ටම: -Rs. {formatLKR(opt.unitDiscount)} / {opt.discountPercent}%)
                                </span>
                                {isApplied && <span className="ml-1">✓</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Discount Input Form */}
            <div className="flex flex-col gap-2.5">
              <label className="text-xs font-bold text-slate-300 flex items-center justify-between">
                <span>ලබාදෙන වට්ටම (Enter Discount):</span>
                <span className="text-[11px] text-slate-400 font-normal">
                  (ප්‍රතිශතය හෝ ස්ථාවර මුදල)
                </span>
              </label>

              {/* Discount Type Selector */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-950 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setTempDiscountType('percent');
                    discountModalInputRef.current?.focus();
                  }}
                  className={`py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    tempDiscountType === 'percent'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Percent className="w-3.5 h-3.5" />
                  <span>ප්‍රතිශතය (%)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTempDiscountType('fixed');
                    discountModalInputRef.current?.focus();
                  }}
                  className={`py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    tempDiscountType === 'fixed'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>රුපියල් (Rs. Fixed)</span>
                </button>
              </div>

              {/* Discount Value Input Window */}
              <div className="relative">
                <input
                  id="modal-discount-value-input"
                  ref={discountModalInputRef}
                  type="number"
                  step="any"
                  min="0"
                  max={tempDiscountType === 'percent' ? '100' : undefined}
                  placeholder={tempDiscountType === 'percent' ? 'උදා: 5, 10 (%)' : 'උදා: 50, 100 (රු.)'}
                  value={tempDiscountValue}
                  onChange={(e) => setTempDiscountValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyDiscount();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setIsDiscountModalOpen(false);
                      focusSearchInput();
                    }
                  }}
                  className="w-full bg-slate-950 text-amber-300 text-lg font-bold font-mono px-3.5 py-2.5 rounded-xl border-2 border-amber-500/60 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-amber-400/80">
                  {tempDiscountType === 'percent' ? '%' : 'LKR'}
                </span>
              </div>

              {/* Live Preview of Net Total after discount */}
              {(() => {
                const val = parseFloat(tempDiscountValue) || 0;
                const previewDisc = tempDiscountType === 'percent'
                  ? Math.round((subtotal * val) / 100 * 100) / 100
                  : Math.min(subtotal, val);
                const previewNet = Math.max(0, subtotal - previewDisc);
                const previewProfit = Math.round((grossProfit - previewDisc) * 100) / 100;

                return (
                  <div className="bg-slate-950/60 rounded-xl p-2.5 border border-slate-800/80 text-xs flex justify-between items-center">
                    <div>
                      <span className="text-slate-400 block text-[11px]">වට්ටමෙන් පසු නව එකතුව:</span>
                      <span className="text-sm font-bold font-mono text-emerald-400">Rs. {formatLKR(previewNet)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 block text-[11px]">
                        {previewProfit >= 0 ? 'නව ලාභය (Net Profit):' : 'අලාභය (Net Loss):'}
                      </span>
                      <span
                        className={`text-xs font-mono font-bold px-2 py-0.5 rounded border inline-block ${
                          previewProfit >= 0
                            ? 'text-emerald-300 bg-emerald-950/80 border-emerald-500/40'
                            : 'text-rose-300 bg-rose-950 border-rose-500 font-black animate-pulse'
                        }`}
                      >
                        {previewProfit >= 0 ? `+Rs. ${formatLKR(previewProfit)}` : `-Rs. ${formatLKR(Math.abs(previewProfit))}`}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setTempDiscountValue('0');
                  setDiscountPercent(0);
                  setDiscountFixed(0);
                  setIsDiscountModalOpen(false);
                  focusSearchInput();
                }}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                වට්ටම් ඉවත් කරන්න
              </button>
              <button
                type="button"
                id="apply-discount-modal-btn"
                onClick={handleApplyDiscount}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-amber-950 flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
              >
                <span>වට්ටම තහවුරු කරන්න (Apply Discount)</span>
                <span className="text-[10px] bg-amber-800 px-1.5 py-0.5 rounded font-mono text-amber-100">
                  Enter ↵
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK ITEM ADJUSTMENT MODAL (Keyboard Quantity, Price & Discount Control - Positioned to the left on PC) */}
      {itemAdjustModal && (() => {
        const item = itemAdjustModal.item;
        const parsedQty = parseFloat(itemAdjustModal.quantity) || 0;
        const parsedPrice = parseFloat(itemAdjustModal.unitPrice) || 0;
        const grossTotalCalc = Math.round(parsedQty * parsedPrice * 100) / 100;
        const isWeighed = item.isWeighed;

        const isWholesaleModeForModal = !!itemAdjustModal.isWholesale || billingPriceType === 'wholesale';
        const dynamicRetailOptions = getItemBillingPriceOptions(item, false);
        const dynamicWholesaleOptions = getItemBillingPriceOptions(item, true);

        const activeRetailOptions: PriceOption[] = dynamicRetailOptions.length > 0
          ? dynamicRetailOptions
          : [
              {
                id: 'opt-old-retail',
                keyShortcut: '1',
                type: 'old_retail',
                titleSinhala: 'සිල්ලර මිල',
                titleEnglish: 'Retail Price',
                badgeSinhala: '📦 පැරණි මිල',
                badgeEnglish: 'Old Price',
                price: item.sellingPrice,
                costPrice: item.buyingPrice || 0,
                quantityLeft: item.stockQuantity,
                freeQuantityLeft: item.freeQuantity || 0,
                isWholesale: false,
                batchId: item.batches?.[0]?.id,
                batchIndex: 0,
                batchName: 'පැරණි තොගය',
                theme: 'indigo',
              },
            ];

        const activeWholesaleOptions: PriceOption[] = dynamicWholesaleOptions.length > 0
          ? dynamicWholesaleOptions
          : [
              {
                id: 'opt-old-ws',
                keyShortcut: '1',
                type: 'old_wholesale',
                titleSinhala: 'තොග මිල',
                titleEnglish: 'Wholesale Price',
                badgeSinhala: '📦 පැරණි මිල (තොග)',
                badgeEnglish: 'Old Price (WS)',
                price: item.wholesalePrice || Math.max(item.buyingPrice || 0, Math.round(item.sellingPrice * 0.9 * 100) / 100),
                costPrice: item.buyingPrice || 0,
                quantityLeft: item.stockQuantity,
                freeQuantityLeft: item.freeQuantity || 0,
                isWholesale: true,
                batchId: item.batches?.[0]?.id,
                batchIndex: 0,
                batchName: 'පැරණි මිල (තොග)',
                theme: 'amber',
              },
            ];

        const allFourOptions: PriceOption[] = isWholesaleModeForModal ? activeWholesaleOptions : activeRetailOptions;

        // Profit-based discount ceiling (calculated accurately for whichever price/batch is selected)
        const buyPrice = (itemAdjustModal.costPrice !== undefined && itemAdjustModal.costPrice > 0)
          ? itemAdjustModal.costPrice
          : (item.buyingPrice || 0);
        const sellPrice = parsedPrice > 0 ? parsedPrice : item.sellingPrice;
        const itemProfit = Math.max(0, Math.round((sellPrice - buyPrice) * 100) / 100);
        const profit50AmtPerUnit = itemProfit > 0 ? Math.round((itemProfit * 0.5) * 100) / 100 : 0;
        const profit50Pct = sellPrice > 0 && profit50AmtPerUnit > 0 ? Math.round((profit50AmtPerUnit / sellPrice) * 1000) / 10 : 0;

        // Allowable discount per unit: bound by 50% profit
        let maxDiscAmtPerUnit = profit50AmtPerUnit;
        let maxDiscPct = profit50Pct;

        if (item.maxDiscountAmount && item.maxDiscountAmount > 0) {
          maxDiscAmtPerUnit = Math.min(item.maxDiscountAmount, profit50AmtPerUnit > 0 ? profit50AmtPerUnit : item.maxDiscountAmount);
          maxDiscPct = sellPrice > 0 ? Math.round((maxDiscAmtPerUnit / sellPrice) * 1000) / 10 : 0;
        } else if (item.maxDiscountPercent && item.maxDiscountPercent > 0) {
          maxDiscPct = profit50Pct > 0 ? Math.min(item.maxDiscountPercent, profit50Pct) : item.maxDiscountPercent;
          maxDiscAmtPerUnit = Math.round(((sellPrice * maxDiscPct) / 100) * 100) / 100;
        }

        const maxDiscAmtTotal = Math.round((maxDiscAmtPerUnit * parsedQty) * 100) / 100;

        const currentDiscPct = parseFloat(itemAdjustModal.discountPercent || '0') || 0;
        const currentDiscAmt = parseFloat(itemAdjustModal.discountAmount || '0') || 0;
        const netTotalCalc = Math.max(0, Math.round((grossTotalCalc - currentDiscAmt) * 100) / 100);

        const basePriceForTierDisplay =
          item.sellingPrice > 0 ? item.sellingPrice : sellPrice;
        const tierDiscountOptions = getQuantityTierDiscountOptions(
          item,
          parsedQty,
          basePriceForTierDisplay
        );
        const isConfiguredTierDiscount = isMatchingConfiguredTierDiscount(
          item,
          parsedQty,
          sellPrice,
          currentDiscAmt,
          currentDiscPct
        );

        const isOverMaxDiscount =
          !isConfiguredTierDiscount &&
          ((currentDiscPct > maxDiscPct + 0.01) ||
            (currentDiscAmt > maxDiscAmtTotal + 0.01) ||
            (maxDiscAmtTotal <= 0 && (currentDiscPct > 0 || currentDiscAmt > 0)));

        // Calculations for all 4 price types: Base, Discount, Net, and Profit
        const fourPriceCalculations = allFourOptions.map((opt) => {
          const optGross = Math.round(parsedQty * opt.price * 100) / 100;
          let optDiscAmt = 0;
          if (currentDiscPct > 0) {
            optDiscAmt = optGross > 0 ? Math.round(((optGross * currentDiscPct) / 100) * 100) / 100 : 0;
          } else if (currentDiscAmt > 0) {
            if (grossTotalCalc > 0) {
              const impliedPct = currentDiscAmt / grossTotalCalc;
              optDiscAmt = Math.min(optGross, Math.round(optGross * impliedPct * 100) / 100);
            } else {
              optDiscAmt = Math.min(currentDiscAmt, optGross);
            }
          }
          const optNetTotal = Math.max(0, Math.round((optGross - optDiscAmt) * 100) / 100);
          const optUnitNet = parsedQty > 0 ? Math.round((optNetTotal / parsedQty) * 100) / 100 : opt.price;

          const optBuyPrice = opt.costPrice !== undefined ? opt.costPrice : (item.buyingPrice || 0);
          const optTotalCost = Math.round(optBuyPrice * parsedQty * 100) / 100;
          const optProfit = Math.round((optNetTotal - optTotalCost) * 100) / 100;
          const optMargin = optNetTotal > 0 ? Math.round((optProfit / optNetTotal) * 1000) / 10 : 0;
          const optUnitProfit = Math.round((optUnitNet - optBuyPrice) * 100) / 100;

          const isSelected = opt.isWholesale
            ? (!!itemAdjustModal.isWholesale && (
                (opt.batchId && itemAdjustModal.selectedBatchId === opt.batchId) ||
                Math.abs(parsedPrice - opt.price) < 0.05 ||
                itemAdjustModal.selectedBatchName === opt.badgeSinhala
              ))
            : (!itemAdjustModal.isWholesale && (
                (opt.batchId && itemAdjustModal.selectedBatchId === opt.batchId) ||
                Math.abs(parsedPrice - opt.price) < 0.05 ||
                itemAdjustModal.selectedBatchName === opt.badgeSinhala
              ));

          return {
            opt,
            gross: optGross,
            discAmt: optDiscAmt,
            netTotal: optNetTotal,
            unitNet: optUnitNet,
            profit: optProfit,
            margin: optMargin,
            unitProfit: optUnitProfit,
            isSelected,
          };
        });

        const retailButtons = fourPriceCalculations.filter((c) => !c.opt.isWholesale);
        const wholesaleButtons = fourPriceCalculations.filter((c) => c.opt.isWholesale);

        // Switch between price tiers (Old Retail, New Retail, Old Wholesale, New Wholesale) and recalculate discount
        const handleSelectPriceOption = (opt: PriceOption) => {
          const newUnitPrice = opt.price;
          const newCostPrice = opt.costPrice;
          const newBatchId = opt.batchId;
          const newBatchName = opt.badgeSinhala;
          const newIsWholesale = opt.isWholesale;

          const curDiscPct = parseFloat(itemAdjustModal.discountPercent || '0') || 0;
          const curDiscAmt = parseFloat(itemAdjustModal.discountAmount || '0') || 0;
          const qty = parseFloat(itemAdjustModal.quantity) || 1;
          const newGross = Math.round(qty * newUnitPrice * 100) / 100;

          let updatedDiscAmtStr = '';
          let updatedDiscPctStr = '';

          if (curDiscPct > 0) {
            updatedDiscPctStr = String(curDiscPct);
            const newAmt = newGross > 0 ? Math.round(((newGross * curDiscPct) / 100) * 100) / 100 : 0;
            updatedDiscAmtStr = newAmt > 0 ? String(newAmt) : '';
          } else if (curDiscAmt > 0) {
            updatedDiscAmtStr = String(curDiscAmt);
            const newPct = newGross > 0 ? Math.round((curDiscAmt / newGross) * 1000) / 10 : 0;
            updatedDiscPctStr = newPct > 0 ? String(newPct) : '';
          }

          setItemAdjustModal({
            ...itemAdjustModal,
            unitPrice: String(newUnitPrice),
            costPrice: newCostPrice,
            selectedBatchId: newBatchId,
            selectedBatchName: newBatchName,
            isWholesale: newIsWholesale,
            discountAmount: updatedDiscAmtStr,
            discountPercent: updatedDiscPctStr,
          });
        };

        // Helper to update discount by percentage
        const handleDiscountPercentChange = (valStr: string) => {
          const valNum = parseFloat(valStr);
          if (valStr === '' || isNaN(valNum) || valNum <= 0) {
            setItemAdjustModal({
              ...itemAdjustModal,
              discountPercent: valStr,
              discountAmount: '',
            });
          } else {
            const calculatedAmt = grossTotalCalc > 0 ? Math.round(((grossTotalCalc * valNum) / 100) * 100) / 100 : 0;
            setItemAdjustModal({
              ...itemAdjustModal,
              discountPercent: valStr,
              discountAmount: String(calculatedAmt),
            });
          }
        };

        // Helper to update discount by amount
        const handleDiscountAmountChange = (valStr: string) => {
          const valNum = parseFloat(valStr);
          if (valStr === '' || isNaN(valNum) || valNum <= 0) {
            setItemAdjustModal({
              ...itemAdjustModal,
              discountAmount: valStr,
              discountPercent: '',
            });
          } else {
            const calculatedPct = grossTotalCalc > 0 ? Math.round((valNum / grossTotalCalc) * 1000) / 10 : 0;
            setItemAdjustModal({
              ...itemAdjustModal,
              discountAmount: valStr,
              discountPercent: String(calculatedPct),
            });
          }
        };

        // Quick preset percentages for easy 1-click discount selection (only up to max allowable limit)
        const presetPercentages: number[] = [];
        if (maxDiscPct > 0) {
          if (maxDiscPct >= 2) presetPercentages.push(1);
          if (maxDiscPct >= 4) presetPercentages.push(2);
          if (maxDiscPct >= 6) presetPercentages.push(3);
          if (!presetPercentages.includes(maxDiscPct)) {
            presetPercentages.push(maxDiscPct);
          }
        }
        presetPercentages.sort((a, b) => a - b);

        return (
          <div
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-in fade-in"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setItemAdjustModal(null);
                searchInputRef.current?.focus();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setItemAdjustModal(null);
                searchInputRef.current?.focus();
              }
            }}
          >
            <div className="bg-slate-900 border-2 border-emerald-500/50 rounded-xl w-full max-w-sm sm:max-w-[420px] p-3 sm:p-3.5 shadow-2xl shadow-emerald-950/60 flex flex-col gap-2.5 text-slate-100 max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150">
              {/* Modal Header */}
              <div className="flex items-start justify-between pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-emerald-950/80 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                    {isWeighed ? <Scale className="w-4 h-4" /> : <ShoppingBag className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {itemAdjustModal.isExistingInCart && (
                        <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${
                          isWeighed
                            ? 'bg-amber-500 text-slate-950 font-black'
                            : 'bg-amber-950/90 text-amber-300 border border-amber-600/70'
                        }`}>
                          {isWeighed ? '⚖️ බර වෙනස් කිරීම (Edit Weight)' : 'බිලෙන් සංස්කරණය'}
                        </span>
                      )}
                      {item.itemNumber && (
                        <span className="px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-mono font-bold text-[10px] shrink-0">
                          #{item.itemNumber}
                        </span>
                      )}
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-mono shrink-0">
                        {item.barcode}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-white mt-0.5 truncate">
                      {getBillItemName(item)}
                    </h3>
                    <p className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5 truncate">
                      {item.netWeightVolume && (
                        <span className="px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 text-[10px] font-bold">
                          ⚖️ {item.netWeightVolume}
                        </span>
                      )}
                      <span>•</span>
                      <span className="shrink-0 text-slate-400">
                        වත්මන් තොගය: <strong className="text-slate-200">{item.stockQuantity} {item.unit}</strong>
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setItemAdjustModal(null);
                    searchInputRef.current?.focus();
                  }}
                  className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center text-xs font-bold transition-colors shrink-0 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Quantity / Weight Adjustment Section */}
              <div className={`bg-slate-950/90 border-2 rounded-lg p-2.5 flex flex-col gap-1.5 ${
                isWeighed ? 'border-amber-500/60 shadow-lg shadow-amber-950/30' : 'border-slate-800'
              }`}>
                <div className="flex items-center justify-between">
                  <label htmlFor="adjust-qty-input" className={`flex items-center gap-1 text-[11px] font-bold ${
                    isWeighed ? 'text-amber-300' : 'text-emerald-400'
                  }`}>
                    {isWeighed ? <Scale className="w-4 h-4 text-amber-400" /> : <Boxes className="w-3.5 h-3.5" />}
                    <span>{isWeighed ? 'බර ප්‍රමාණය (Weight in Kg):' : `ප්‍රමාණය (Quantity / ${item.unit}):`}</span>
                  </label>
                  {!isWeighed && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleQtyStep(-1)}
                        className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-mono text-xs cursor-pointer font-bold"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQtyStep(1)}
                        className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-mono text-xs cursor-pointer font-bold"
                      >
                        +1
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative w-full">
                  <input
                    id="adjust-qty-input"
                    ref={adjustQtyInputRef}
                    type="number"
                    step={isWeighed ? '0.001' : '1'}
                    min={isWeighed ? '0.001' : '1'}
                    inputMode="decimal"
                    value={itemAdjustModal.quantity}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      const val = e.target.value;
                      // Guard: barcode numbers are 8+ digits, never let barcode scan inject into quantity field!
                      if (val.replace(/\D/g, '').length >= 7) return;
                      setItemAdjustModal({
                        ...itemAdjustModal,
                        quantity: val,
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleConfirmItemAdjust();
                      }
                    }}
                    className={`w-full bg-slate-900 font-bold font-mono text-center py-2 px-3 rounded-lg border-2 focus:outline-none focus:ring-2 ${
                      isWeighed
                        ? 'text-amber-200 text-2xl border-amber-500/70 focus:border-amber-400 focus:ring-amber-500/30'
                        : 'text-white text-xl border-emerald-500/40 focus:border-emerald-400 focus:ring-emerald-500/20'
                    }`}
                  />
                  <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs font-black uppercase font-mono ${
                    isWeighed ? 'text-amber-400' : 'text-slate-400'
                  }`}>
                    {item.unit}
                  </span>
                </div>
              </div>

              {/* Pricing Mode Toggle for Modal: Retail vs Wholesale */}
              <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-indigo-400" />
                  <span>මිල ක්‍රමය (Price Type):</span>
                </span>
                <div className="flex items-center bg-slate-900 p-0.5 rounded-lg border border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      const batch = itemAdjustModal.selectedBatchId && item.batches
                        ? item.batches.find((b) => b.id === itemAdjustModal.selectedBatchId)
                        : (item.batches?.find((b) => Number(b.quantity) > 0) || item.batches?.[0]);
                      const newPrice = batch?.sellingPrice && batch.sellingPrice > 0 ? batch.sellingPrice : item.sellingPrice;
                      const costPrice = batch?.buyingPrice !== undefined ? batch.buyingPrice : (item.buyingPrice || 0);
                      setItemAdjustModal({
                        ...itemAdjustModal,
                        isWholesale: false,
                        unitPrice: String(newPrice),
                        costPrice,
                        selectedBatchName: batch ? batch.batchName : 'සිල්ලර මිල',
                      });
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      !itemAdjustModal.isWholesale
                        ? 'bg-emerald-600 text-white shadow-sm font-extrabold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>🏷️ සිල්ලර මිල</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const batch = itemAdjustModal.selectedBatchId && item.batches
                        ? item.batches.find((b) => b.id === itemAdjustModal.selectedBatchId)
                        : (item.batches?.find((b) => Number(b.quantity) > 0) || item.batches?.[0]);
                      const baseRetail = batch?.sellingPrice && batch.sellingPrice > 0 ? batch.sellingPrice : item.sellingPrice;
                      const bWs = batch?.wholesalePrice && batch.wholesalePrice > 0 && batch.wholesalePrice < baseRetail ? batch.wholesalePrice : undefined;
                      const itemWs = item.wholesalePrice && item.wholesalePrice > 0 && item.wholesalePrice < baseRetail ? item.wholesalePrice : undefined;
                      let newPrice: number;
                      if (bWs) {
                        newPrice = bWs;
                      } else if (itemWs) {
                        newPrice = itemWs;
                      } else {
                        newPrice = Math.max(batch?.buyingPrice || item.buyingPrice || 0, Math.round(baseRetail * 0.9 * 100) / 100);
                        if (newPrice >= baseRetail && baseRetail > 1) {
                          newPrice = Math.round((baseRetail - 1) * 100) / 100;
                        }
                      }
                      const costPrice = batch?.buyingPrice !== undefined ? batch.buyingPrice : (item.buyingPrice || 0);
                      setItemAdjustModal({
                        ...itemAdjustModal,
                        isWholesale: true,
                        unitPrice: String(newPrice),
                        costPrice,
                        selectedBatchName: batch ? `${batch.batchName} (තොග මිල)` : 'තොග මිල',
                      });
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      itemAdjustModal.isWholesale
                        ? 'bg-purple-600 text-white shadow-sm font-extrabold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>📦 තොග මිල</span>
                  </button>
                </div>
              </div>

              {/* Batch & Wholesale Stock Selection Section (පැරණි හා නව සිල්ලර මිල / පැරණි හා නව තොග මිල) */}
              {!isWholesaleModeForModal && retailButtons.length > 0 && (
                <div className="bg-slate-950/90 border border-emerald-500/40 rounded-xl p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-emerald-400 text-[11px] font-bold">
                      <Boxes className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{language === 'si' ? 'සිල්ලර මිල තෝරන්න (පැරණි මිල / අලුත් මිල):' : 'Select Retail Price (Old / New):'}</span>
                    </span>
                    <span className="text-[10px] text-emerald-400/80 font-mono font-bold bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800/40">
                      පැරණි & අලුත් සිල්ලර මිල
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {retailButtons.map((calc) => {
                      const opt = calc.opt;
                      const isSelected = calc.isSelected;
                      const isOutOfStock = opt.quantityLeft <= 0;

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectPriceOption(opt)}
                          className={`p-2.5 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-950/90 border-emerald-400 ring-2 ring-emerald-500/60 shadow-lg shadow-emerald-950/40'
                              : 'bg-slate-900/95 hover:bg-slate-850 border-slate-800 hover:border-emerald-600/60'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-xs text-emerald-200 flex items-center gap-1.5">
                              <span>{opt.badgeSinhala}</span>
                              {isSelected && (
                                <span className="text-[9px] bg-emerald-500 text-slate-950 px-1.5 py-0.2 rounded font-black">
                                  තෝරා ඇත ✓
                                </span>
                              )}
                            </span>
                            <span className={`text-[10px] font-mono font-bold ${isOutOfStock ? 'text-rose-400' : 'text-slate-400'}`}>
                              තොගය: {opt.quantityLeft} {item.unit}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-xs font-mono">
                            <span className="text-slate-300">
                              මිල: <strong className="text-amber-300 font-bold text-sm">Rs. {formatLKR(opt.price)}</strong>
                            </span>
                          </div>

                          {calc.discAmt > 0 && (
                            <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300 border-t border-slate-800/80 pt-1 mt-0.5">
                              <span>වට්ටම: -Rs. {formatLKR(calc.discAmt)}</span>
                              <span className="font-bold text-emerald-300">ශුද්ධ: Rs. {formatLKR(calc.netTotal)}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isWholesaleModeForModal && wholesaleButtons.length > 0 && (
                <div className="bg-slate-950/90 border border-purple-500/40 rounded-xl p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-purple-300 text-[11px] font-bold">
                      <Tag className="w-3.5 h-3.5 text-purple-400" />
                      <span>{language === 'si' ? 'තොග මිල තෝරන්න (පැරණි මිල / අලුත් මිල):' : 'Select Wholesale Price (Old / New):'}</span>
                    </span>
                    <span className="text-[10px] text-purple-400/80 font-mono font-bold bg-purple-950/60 px-1.5 py-0.5 rounded border border-purple-800/40">
                      පැරණි & අලුත් තොග මිල
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {wholesaleButtons.map((calc) => {
                      const opt = calc.opt;
                      const isSelected = calc.isSelected;
                      const isOutOfStock = opt.quantityLeft <= 0;

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectPriceOption(opt)}
                          className={`p-2.5 rounded-xl border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-purple-950/90 border-purple-400 ring-2 ring-purple-500/60 shadow-lg shadow-purple-950/40'
                              : 'bg-slate-900/95 hover:bg-slate-850 border-slate-800 hover:border-purple-600/60'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-xs text-purple-200 flex items-center gap-1.5">
                              <span>{opt.badgeSinhala}</span>
                              {isSelected && (
                                <span className="text-[9px] bg-purple-500 text-slate-950 px-1.5 py-0.2 rounded font-black">
                                  තෝරා ඇත ✓
                                </span>
                              )}
                            </span>
                            <span className={`text-[10px] font-mono font-bold ${isOutOfStock ? 'text-rose-400' : 'text-slate-400'}`}>
                              තොගය: {opt.quantityLeft} {item.unit}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-xs font-mono">
                            <span className="text-slate-300">
                              මිල: <strong className="text-purple-300 font-bold text-sm">Rs. {formatLKR(opt.price)}</strong>
                            </span>
                          </div>

                          {calc.discAmt > 0 && (
                            <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300 border-t border-slate-800/80 pt-1 mt-0.5">
                              <span>වට්ටම: -Rs. {formatLKR(calc.discAmt)}</span>
                              <span className="font-bold text-purple-300">ශුද්ධ: Rs. {formatLKR(calc.netTotal)}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Unit Price Adjustment Section */}
              <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="adjust-price-input" className="flex items-center gap-1 text-amber-400 text-[11px] font-semibold">
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>ඒකක විකුණුම් මිල (Selling Price / {item.unit}):</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    මුල් මිල: Rs. {formatLKR(item.sellingPrice)}
                  </span>
                </div>

                <div className="relative w-full">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none font-mono">
                    Rs.
                  </span>
                  <input
                    id="adjust-price-input"
                    ref={adjustPriceInputRef}
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    value={itemAdjustModal.unitPrice}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      const val = e.target.value;
                      // Guard: barcode numbers are 8+ digits, never let barcode scan inject into price field!
                      if (val.replace(/\D/g, '').length >= 7) return;
                      setItemAdjustModal({
                        ...itemAdjustModal,
                        unitPrice: val,
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleConfirmItemAdjust();
                      }
                    }}
                    className="w-full bg-slate-900 text-amber-400 text-xl font-bold font-mono text-center py-1.5 px-8 rounded-lg border-2 border-amber-500/40 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              {/* Item Discount Section (භාණ්ඩයේ වට්ටම / Item Discount) */}
              <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <label className="flex items-center gap-1 text-cyan-400 text-[11px] font-bold">
                    <Tag className="w-3.5 h-3.5" />
                    <span>{language === 'si' ? 'භාණ්ඩයේ වට්ටම:' : 'Item Discount:'}</span>
                  </label>

                  {/* Allowable Discount Badge */}
                  {maxDiscPct > 0 ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-950/90 text-amber-300 border border-amber-600/60 font-bold flex items-center gap-1">
                      <span>{language === 'si' ? 'උපරිම වට්ටම' : 'Max Discount'}:</span>
                      <strong className="font-mono text-amber-200">{maxDiscPct}%</strong>
                      {maxDiscAmtPerUnit > 0 && (
                        <span className="text-slate-400 text-[9px] font-mono">
                          (~Rs. {formatLKR(maxDiscAmtPerUnit * parsedQty)})
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-[10px] text-amber-400 bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-500/40 font-semibold">
                      {language === 'si' ? 'වට්ටම් නැත (ලාභයක් නැත)' : 'No discount'}
                    </span>
                  )}
                </div>

                {/* Quantity-Based Price Tiers shown explicitly as Discounts */}
                {tierDiscountOptions.length > 0 && (
                  <div className="bg-cyan-950/35 border border-cyan-500/40 rounded-lg p-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-cyan-300 flex items-center gap-1">
                        <Tag className="w-3 h-3" />
                        <span>ප්‍රමාණය අනුව වට්ටම් (Qty Price Discounts)</span>
                      </span>
                      <span className="text-slate-400 font-mono">
                        මුල් මිල: Rs. {formatLKR(basePriceForTierDisplay)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      {tierDiscountOptions.map((tier) => {
                        const isCurrentlyApplied =
                          parsedQty >= tier.minQty &&
                          Math.abs(parsedPrice - tier.basePrice) < 0.05 &&
                          Math.abs(currentDiscAmt - tier.totalDiscountForQty) <= 0.5;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() => {
                              const maxStock =
                                item.stockQuantity !== undefined ? item.stockQuantity : Infinity;
                              const appliedQty =
                                parsedQty < tier.minQty && tier.minQty <= maxStock
                                  ? tier.minQty
                                  : Math.max(parsedQty, 1);
                              const discAmtForQty =
                                Math.round(tier.unitDiscount * appliedQty * 100) / 100;
                              setItemAdjustModal({
                                ...itemAdjustModal,
                                quantity: String(appliedQty),
                                unitPrice: String(tier.basePrice),
                                isWholesale: false,
                                selectedBatchName: `ප්‍රමාණ වට්ටම (${tier.minQty}+)`,
                                discountAmount: String(discAmtForQty),
                                discountPercent: String(tier.discountPercent),
                              });
                            }}
                            className={`w-full px-2 py-1.5 rounded-md border text-[10px] font-mono flex items-center justify-between gap-2 transition-all cursor-pointer ${
                              isCurrentlyApplied
                                ? 'bg-emerald-700/90 border-emerald-400 text-white font-bold'
                                : tier.isMatched
                                ? 'bg-cyan-950/90 hover:bg-cyan-900 border-cyan-500/70 text-cyan-100'
                                : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
                            }`}
                          >
                            <span className="flex items-center gap-1.5">
                              <span className="font-bold text-white">{tier.minQty}+ කට</span>
                              <span>Rs. {formatLKR(tier.tierUnitPrice)}</span>
                              {tier.isMatched && !isCurrentlyApplied && (
                                <span className="text-[9px] px-1 rounded bg-cyan-500 text-slate-950 font-black">
                                  සුදුසුයි
                                </span>
                              )}
                              {isCurrentlyApplied && (
                                <span className="text-[9px] px-1 rounded bg-white text-emerald-800 font-black">
                                  යොදා ඇත ✓
                                </span>
                              )}
                            </span>
                            <span className={isCurrentlyApplied ? 'text-emerald-100 font-bold' : 'text-amber-300 font-bold'}>
                              වට්ටම: -Rs. {formatLKR(tier.unitDiscount)} ({tier.discountPercent}%)
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Quick Presets */}
                <div className="flex items-center gap-1 flex-wrap pt-0.5">
                  <span className="text-[10px] text-slate-400 font-medium">
                    {language === 'si' ? 'ප්‍රතිශතය:' : 'Presets:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setItemAdjustModal({
                        ...itemAdjustModal,
                        discountPercent: '',
                        discountAmount: '',
                      });
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono transition-all cursor-pointer border ${
                      currentDiscPct === 0 && currentDiscAmt === 0
                        ? 'bg-slate-700 text-white border-slate-500'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    0%
                  </button>
                  {presetPercentages.map((pct) => {
                    const isMax = maxDiscPct > 0 && pct === maxDiscPct;
                    const isActive = currentDiscPct === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleDiscountPercentChange(String(pct))}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono transition-all cursor-pointer border flex items-center gap-1 ${
                          isActive
                            ? 'bg-cyan-600 text-white border-cyan-400 shadow-sm shadow-cyan-900'
                            : isMax
                            ? 'bg-amber-950/70 hover:bg-amber-900/80 text-amber-300 border-amber-600/70'
                            : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
                        }`}
                      >
                        <span>{pct}%</span>
                        {isMax && (
                          <span className="text-[8px] uppercase px-0.5 rounded bg-amber-500 text-slate-950 font-black">
                            {language === 'si' ? 'උපරිම' : 'MAX'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Dual Inputs: % and Rs. */}
                <div className="grid grid-cols-2 gap-2 mt-0.5">
                  {/* Discount Percentage Input */}
                  <div className="relative">
                    <label htmlFor="adjust-discount-percent-input" className="text-[10px] text-slate-300 font-semibold mb-0.5 block">
                      {language === 'si' ? 'වට්ටම් ප්‍රතිශතය (%)' : 'Discount Percent (%)'}
                    </label>
                    <div className="relative">
                      <input
                        id="adjust-discount-percent-input"
                        ref={adjustDiscountPercentInputRef}
                        type="number"
                        step="any"
                        min="0"
                        max="100"
                        inputMode="decimal"
                        placeholder="0"
                        value={itemAdjustModal.discountPercent || ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleDiscountPercentChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!isOverMaxDiscount) {
                              handleConfirmItemAdjust();
                            }
                          }
                        }}
                        className="w-full bg-slate-900 text-cyan-300 text-base font-bold font-mono text-center py-1 px-3 rounded-lg border border-cyan-500/40 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-500/30"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none font-mono">
                        %
                      </span>
                    </div>
                  </div>

                  {/* Discount Amount Input */}
                  <div className="relative">
                    <label htmlFor="adjust-discount-amount-input" className="text-[10px] text-slate-300 font-semibold mb-0.5 block">
                      {language === 'si' ? 'වට්ටම් මුදල (Rs.)' : 'Discount Amount (Rs.)'}
                    </label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 pointer-events-none font-mono">
                        Rs.
                      </span>
                      <input
                        id="adjust-discount-amount-input"
                        ref={adjustDiscountAmountInputRef}
                        type="number"
                        step="any"
                        min="0"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={itemAdjustModal.discountAmount || ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleDiscountAmountChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!isOverMaxDiscount) {
                              handleConfirmItemAdjust();
                            }
                          }
                        }}
                        className="w-full bg-slate-900 text-cyan-300 text-base font-bold font-mono text-center py-1 px-6 rounded-lg border border-cyan-500/40 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-500/30"
                      />
                    </div>
                  </div>
                </div>

                {/* 4-Price Discount & Net Total Calculation Card (මිල වර්ග 4 සඳහාම වට්ටම් හා ශුද්ධ මිල ගණනය) */}
                <div className="bg-slate-900/90 border border-cyan-500/30 rounded-xl p-2.5 flex flex-col gap-2 shadow-inner">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-cyan-300 text-[11px] font-bold">
                      <Calculator className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{language === 'si' ? 'මිල වර්ග 4 සඳහාම වට්ටම් හා ශුද්ධ මිල ගණනය:' : 'Discount Calculation for All 4 Price Types:'}</span>
                    </span>
                    {currentDiscPct > 0 ? (
                      <span className="text-[10px] text-cyan-300 font-mono font-bold bg-cyan-950/80 border border-cyan-700/60 px-1.5 py-0.2 rounded">
                        {currentDiscPct}% වට්ටම
                      </span>
                    ) : currentDiscAmt > 0 ? (
                      <span className="text-[10px] text-cyan-300 font-mono font-bold bg-cyan-950/80 border border-cyan-700/60 px-1.5 py-0.2 rounded">
                        Rs. {formatLKR(currentDiscAmt)} වට්ටම
                      </span>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {fourPriceCalculations.map((calc) => {
                      const isSelected = calc.isSelected;
                      return (
                        <button
                          key={calc.opt.id}
                          type="button"
                          onClick={() => handleSelectPriceOption(calc.opt)}
                          className={`p-2 rounded-lg border text-left flex flex-col gap-1 transition-all cursor-pointer ${
                            isSelected
                              ? (calc.opt.isWholesale ? 'bg-purple-950/80 border-purple-400 ring-1 ring-purple-400/50' : 'bg-emerald-950/80 border-emerald-400 ring-1 ring-emerald-400/50')
                              : 'bg-slate-950/80 hover:bg-slate-850 border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className={`font-bold ${calc.opt.isWholesale ? 'text-purple-300' : 'text-emerald-300'}`}>
                              {calc.opt.badgeSinhala}
                            </span>
                            {isSelected ? (
                              <span className="text-[8px] bg-slate-200 text-slate-950 px-1 py-0.2 rounded font-black">
                                තෝරා ඇත ✓
                              </span>
                            ) : (
                              <span className="text-[9px] text-slate-400 hover:text-white">තෝරන්න ↵</span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono flex items-center justify-between text-slate-300">
                            <span>මිල: Rs. {formatLKR(calc.opt.price)}</span>
                            {calc.discAmt > 0 ? (
                              <span className="text-cyan-300 font-bold">-Rs. {formatLKR(calc.discAmt)}</span>
                            ) : (
                              <span className="text-slate-500">වට්ටම් නැත</span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono flex items-center justify-between border-t border-slate-800/80 pt-1">
                            <span className="text-slate-400 text-[9px]">ශුද්ධ එකතුව:</span>
                            <span className={`font-bold ${isSelected ? 'text-amber-300' : 'text-slate-200'}`}>
                              Rs. {formatLKR(calc.netTotal)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Exceeds allowable discount notice & strict block */}
                {isOverMaxDiscount && (
                  <div className="flex items-start gap-1.5 bg-rose-950/90 border border-rose-500/80 rounded-lg p-2 text-rose-200 text-[11px] font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400 mt-0.5" />
                    <div className="flex flex-col gap-0.5 flex-1">
                      <span className="font-bold text-rose-300">
                        {language === 'si' ? 'අවසර ලත් උපරිම වට්ටම ඉක්මවා ඇත!' : 'Allowable Discount Exceeded!'}
                      </span>
                      <span className="text-[10px] text-rose-200 leading-snug">
                        {language === 'si'
                          ? `ලබාදිය හැකි උපරිම වට්ටම ${maxDiscPct}% (Rs. ${formatLKR(maxDiscAmtTotal)}) කි.`
                          : `Max allowable discount is ${maxDiscPct}% (Rs. ${formatLKR(maxDiscAmtTotal)}).`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          handleDiscountPercentChange(String(maxDiscPct));
                        }}
                        className="mt-0.5 self-start px-2 py-0.5 bg-rose-900/90 hover:bg-rose-800 text-rose-100 rounded text-[9px] font-bold border border-rose-500/60 flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <span>✓ උපරිම සීමාවට ({maxDiscPct}%) සකසන්න</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Total Calculation Display */}
              <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 p-2 sm:p-2.5 rounded-lg border border-emerald-500/30 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>එකතුව ගණනය:</span>
                  <span className="font-mono text-slate-200 font-semibold">
                    {parsedQty} {item.unit} × Rs. {formatLKR(parsedPrice)} = Rs. {formatLKR(grossTotalCalc)}
                  </span>
                </div>
                {currentDiscAmt > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-cyan-300 font-semibold">
                    <span>වට්ටම (Discount):</span>
                    <span className="font-mono">
                      -Rs. {formatLKR(currentDiscAmt)} ({currentDiscPct}%)
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                  <span className="text-[11px] uppercase tracking-wider text-emerald-400 font-bold">
                    ගෙවිය යුතු මුදල (Net Total):
                  </span>
                  <div className="text-lg font-black font-mono text-emerald-400">
                    Rs. {formatLKR(netTotalCalc)}
                  </div>
                </div>

                {/* Real-time Profit vs Loss on adjusted item */}
                {(() => {
                  const effectiveBuyPrice = (itemAdjustModal.costPrice !== undefined && itemAdjustModal.costPrice > 0)
                    ? itemAdjustModal.costPrice
                    : (item.buyingPrice || 0);
                  if (effectiveBuyPrice <= 0) return null;
                  const itemCost = Math.round(effectiveBuyPrice * parsedQty * 100) / 100;
                  const profitLoss = Math.round((netTotalCalc - itemCost) * 100) / 100;
                  const marginPct = netTotalCalc > 0 ? Math.round((profitLoss / netTotalCalc) * 1000) / 10 : 0;
                  const unitProfit = Math.round(((netTotalCalc / (parsedQty || 1)) - effectiveBuyPrice) * 100) / 100;
                  return (
                    <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[11px]">
                      <span className="text-slate-300 font-medium flex items-center gap-1.5">
                        {profitLoss >= 0 ? (
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                        )}
                        <span>{profitLoss >= 0 ? 'අපේක්ෂිත ලාභය (Expected Profit):' : 'අලාභය (Loss):'}</span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          (ඒකකයකට: {unitProfit >= 0 ? '+' : '-'}Rs. {formatLKR(Math.abs(unitProfit))})
                        </span>
                      </span>
                      <span
                        className={`font-mono font-bold px-2 py-0.5 rounded text-[11px] border flex items-center gap-1 ${
                          profitLoss >= 0
                            ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-950 text-rose-300 border-rose-500 font-black animate-pulse'
                        }`}
                      >
                        <span>{profitLoss >= 0 ? `+Rs. ${formatLKR(profitLoss)}` : `-Rs. ${formatLKR(Math.abs(profitLoss))}`}</span>
                        {netTotalCalc > 0 && (
                          <span className="text-[9px] opacity-75">
                            ({marginPct}%)
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Bottom Action Bar */}
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setItemAdjustModal(null);
                    searchInputRef.current?.focus();
                  }}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 active:scale-98 text-slate-300 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer"
                >
                  <span>අවලංගු කරන්න</span>
                </button>
                <button
                  type="button"
                  disabled={isOverMaxDiscount}
                  onClick={handleConfirmItemAdjust}
                  className={`flex-[2] py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg transition-all ${
                    isOverMaxDiscount
                      ? 'bg-rose-950/70 border border-rose-600/60 text-rose-300 cursor-not-allowed opacity-80'
                      : 'bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white shadow-emerald-950/60 cursor-pointer'
                  }`}
                  title={isOverMaxDiscount ? 'උපරිම වට්ටම ඉක්මවා ඇති බැවින් බිලට එක් කළ නොහැක' : ''}
                >
                  {isOverMaxDiscount ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                      <span>වට්ටම වැඩියි - එක් කළ නොහැක</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{itemAdjustModal.isExistingInCart ? 'බිල යාවත්කාලීන කරන්න' : 'බිලට එකතු කරන්න'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Batch & Price Adjustment Modal opened directly from cart item Edit icon (initialTab="new") */}
      {batchEditModalItem && (
        <BatchManagementModal
          item={batchEditModalItem.item}
          initialTab="new"
          onClose={() => setBatchEditModalItem(null)}
          onSave={(updatedItem) => {
            // 1. Update items in parent state and persistent storage
            setItems((prev) => {
              const next = prev.map((i) => (i.id === updatedItem.id ? updatedItem : i));
              saveItems(next, activeStorePhone);
              return next;
            });
            saveItemInstantly(updatedItem, activeStorePhone);

            // 2. Real-time update in current bill
            const cartIdx = batchEditModalItem.cartIndex;
            const targetCart = cart[cartIdx];
            const isWs = targetCart?.isWholesale || billingPriceType === 'wholesale';

            let effectiveNewPrice = updatedItem.sellingPrice;
            let effectiveNewCost = updatedItem.buyingPrice;
            let effectiveBatchId: string | undefined = undefined;
            let effectiveBatchName: string | undefined = undefined;

            if (updatedItem.batches && updatedItem.batches.length > 1) {
              const latestBatch = updatedItem.batches[updatedItem.batches.length - 1];
              effectiveNewPrice = isWs
                ? (latestBatch.wholesalePrice || latestBatch.sellingPrice)
                : latestBatch.sellingPrice;
              effectiveNewCost = latestBatch.buyingPrice;
              effectiveBatchId = latestBatch.id;
              effectiveBatchName = isWs ? `${latestBatch.batchName} (තොග)` : latestBatch.batchName;
            } else {
              effectiveNewPrice = isWs
                ? (updatedItem.wholesalePrice || updatedItem.sellingPrice)
                : updatedItem.sellingPrice;
            }

            setCart((prev) => {
              const updated = [...prev];
              const target = updated[cartIdx];
              if (!target) return prev;
              const grossTotal = Math.round(target.quantity * effectiveNewPrice * 100) / 100;
              let newDiscAmt = 0;
              if (target.discountPercent && target.discountPercent > 0) {
                newDiscAmt = Math.min(grossTotal, Math.round(((grossTotal * target.discountPercent) / 100) * 100) / 100);
              }
              updated[cartIdx] = {
                ...target,
                item: updatedItem,
                unitPrice: effectiveNewPrice,
                costPrice: effectiveNewCost !== undefined ? effectiveNewCost : target.costPrice,
                batchId: effectiveBatchId || target.batchId,
                batchName: effectiveBatchName || target.batchName,
                discount: newDiscAmt,
                total: Math.max(0, grossTotal - newDiscAmt),
              };
              return updated;
            });

            setBatchEditModalItem(null);
            setScanStatusMessage({
              text: `✓ "${getBillItemName(updatedItem)}" නව මිල Rs. ${formatLKR(effectiveNewPrice)} ලෙස යාවත්කාලීන වී බිලට එක්විය!`,
              type: 'success',
            });
            focusItemQuantityInput(cartIdx);
          }}
        />
      )}

      {/* MULTI-ITEM BARCODE SELECTION MODAL
          When a barcode (<= 8 digits) matches multiple products, show them to pick first,
          then proceed to Old/New price selection (if applicable) and add to bill */}
      {multiBarcodeSelectModal && (
        <div className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-slate-900 border-2 border-amber-500/70 rounded-2xl shadow-2xl max-w-lg w-full max-h-[82vh] overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-slate-950 px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-bold bg-amber-950 text-amber-300 px-2 py-0.5 rounded border border-amber-700/60">
                    {multiBarcodeSelectModal.scannedCode}
                  </span>
                  <span className="text-xs font-bold text-slate-400">
                    භාණ්ඩ {multiBarcodeSelectModal.items.length}ක් හමුවිය
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-black text-white mt-1">
                  බිලට එක් කිරීමට භාණ්ඩය තෝරන්න
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMultiBarcodeSelectModal(null);
                  focusSearchInput();
                }}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title="වසන්න [Esc]"
              >
                ✕
              </button>
            </div>

            {/* Matching Products List */}
            <div className="p-3 overflow-y-auto flex-1 space-y-2">
              {multiBarcodeSelectModal.items.map((matchedItem, idx) => {
                const isWs = billingPriceType === 'wholesale';
                const hasDualPrices = hasBothOldAndNewPrices(matchedItem, isWs);
                const displayPrice = isWs
                  ? (matchedItem.wholesalePrice || matchedItem.sellingPrice)
                  : matchedItem.sellingPrice;

                return (
                  <button
                    key={matchedItem.id}
                    type="button"
                    onClick={() =>
                      handlePickedMultiBarcodeItem(
                        matchedItem,
                        multiBarcodeSelectModal.scannedCode,
                        multiBarcodeSelectModal.weightKg
                      )
                    }
                    className="w-full text-left p-3 rounded-xl bg-slate-950/90 hover:bg-slate-800 border border-slate-800 hover:border-amber-500/70 transition-all flex items-center justify-between gap-3 cursor-pointer group"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {idx < 9 && (
                        <span className="w-6 h-6 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-black text-white group-hover:text-amber-300 transition-colors truncate">
                            {getBillItemName(matchedItem)}
                          </span>
                          {hasDualPrices && (
                            <span className="text-[10px] font-bold bg-indigo-950 text-indigo-300 px-1.5 py-0.5 rounded border border-indigo-700/60 shrink-0">
                              පැරණි / අලුත් මිල
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] font-mono">
                          <span className="text-emerald-400 bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800/60">
                            {matchedItem.barcode}
                          </span>
                          {matchedItem.itemNumber && (
                            <span className="text-indigo-300 bg-indigo-950/60 px-1.5 py-0.5 rounded border border-indigo-800/60">
                              #{matchedItem.itemNumber}
                            </span>
                          )}
                          <span
                            className={
                              matchedItem.stockQuantity <= 0
                                ? 'text-rose-400 font-bold'
                                : 'text-slate-400'
                            }
                          >
                            තොගය: {matchedItem.stockQuantity} {matchedItem.unit}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm sm:text-base font-mono font-black text-emerald-400">
                        Rs. {formatLKR(displayPrice)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {isWs ? 'තොග මිල' : 'සිල්ලර මිල'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="bg-slate-950 px-4 py-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
              <span>[1–9] යතුරු මගින් හෝ ක්ලික් කර තෝරන්න</span>
              <button
                type="button"
                onClick={() => {
                  setMultiBarcodeSelectModal(null);
                  focusSearchInput();
                }}
                className="text-slate-300 hover:text-white font-bold cursor-pointer"
              >
                වසන්න [Esc]
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED PRICE SELECTION CARD MODAL
          "bill ekata banda ekathu kirimedi parani ha aluth mila dekama athnam pamanak mila thoranna penwanna
           mila thorana card eke sillara thoga button dekak danna sillara theruwama parani mila ha aluth mila thoranna
           ha thoga mila theruwama parani thogamila ha aluth toga mila thoranna penwanna
           mema card eke wenath kisidu deyak penwanna epa theru pasu bill ekata ekathu karanna" */}
      {priceSelectionModal && (
        <div className="fixed inset-0 z-[75] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border-2 border-emerald-500/70 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden flex flex-col">
            {/* Modal Header: Item Name & Barcode */}
            <div className="bg-slate-950 px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="min-w-0 pr-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded border border-emerald-700/60">
                    {priceSelectionModal.item.barcode}
                  </span>
                  {priceSelectionModal.item.itemNumber && (
                    <span className="text-xs font-mono font-bold bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded border border-indigo-700/60">
                      #{priceSelectionModal.item.itemNumber}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-black text-white truncate mt-1">
                  {getBillItemName(priceSelectionModal.item)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPriceSelectionModal(null);
                  focusSearchInput();
                }}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
                title="වසන්න [Esc]"
              >
                ✕
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4">
              {/* Optional Quantity / Weight Stepper for weighed or bulk items */}
              {(() => {
                const isModalItemWeighed = Boolean(
                  priceSelectionModal.item.isWeighed ||
                  priceSelectionModal.item.unit === 'kg' ||
                  priceSelectionModal.item.unit === 'g'
                );
                return (
                  <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300">
                      {isModalItemWeighed ? 'බර (Kg)' : 'ප්‍රමාණය'}:
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.max(
                            isModalItemWeighed ? 0.05 : 1,
                            Math.round((priceSelectionQty - (isModalItemWeighed ? 0.1 : 1)) * 1000) / 1000
                          );
                          setPriceSelectionQty(next);
                          priceSelectionQtyRef.current = next;
                        }}
                        className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-bold flex items-center justify-center cursor-pointer border border-slate-700"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        step={isModalItemWeighed ? '0.001' : '1'}
                        min={isModalItemWeighed ? '0.001' : '1'}
                        value={priceSelectionQty}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setPriceSelectionQty(val);
                          priceSelectionQtyRef.current = val;
                        }}
                        className="w-20 bg-slate-900 border border-slate-700 rounded-lg text-center font-mono font-extrabold text-emerald-400 py-1 text-sm focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.round((priceSelectionQty + (isModalItemWeighed ? 0.1 : 1)) * 1000) / 1000;
                          setPriceSelectionQty(next);
                          priceSelectionQtyRef.current = next;
                        }}
                        className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-bold flex items-center justify-center cursor-pointer border border-slate-700"
                      >
                        +
                      </button>
                      <span className="text-xs text-slate-300 font-bold ml-1">{priceSelectionModal.item.unit}</span>
                    </div>
                  </div>
                );
              })()}

              {/* 1. SILLARA (RETAIL) vs THOGA (WHOLESALE) TWO TOP BUTTONS */}
              <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-950 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setPriceSelectionTab('retail')}
                  className={`py-3 px-3 rounded-lg font-black text-sm transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    priceSelectionTab === 'retail'
                      ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/60 ring-2 ring-emerald-400'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
                  }`}
                >
                  <span className="text-base">🏷️</span>
                  <span>සිල්ලර මිල</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPriceSelectionTab('wholesale')}
                  className={`py-3 px-3 rounded-lg font-black text-sm transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    priceSelectionTab === 'wholesale'
                      ? 'bg-purple-600 text-white shadow-lg shadow-purple-950/60 ring-2 ring-purple-400'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
                  }`}
                >
                  <span className="text-base">📦</span>
                  <span>තොග මිල</span>
                </button>
              </div>

              {/* 2. PRICE SELECTION BUTTONS (Strictly price buttons only - nothing else!) */}
              <div className="flex flex-col gap-2.5">
                {(() => {
                  const isWs = priceSelectionTab === 'wholesale';
                  const options = getItemBillingPriceOptions(priceSelectionModal.item, isWs);
                  const effectiveQty = priceSelectionQtyRef.current || priceSelectionQty || priceSelectionModal.quantity || 1;

                  if (options.length === 0) {
                    const fallbackPrice = isWs
                      ? (priceSelectionModal.item.wholesalePrice || priceSelectionModal.item.sellingPrice)
                      : priceSelectionModal.item.sellingPrice;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const keepOpen = !priceSelectionModal.scannedBarcode && typeof window !== 'undefined' && window.innerWidth < 768 && showProductListRef.current;
                          const added = addItemToCart(
                            priceSelectionModal.item,
                            effectiveQty,
                            priceSelectionModal.scannedBarcode,
                            fallbackPrice,
                            false,
                            undefined,
                            undefined,
                            undefined,
                            isWs,
                            priceSelectionModal.item.buyingPrice,
                            undefined,
                            undefined,
                            keepOpen
                          );
                          if (added) {
                            playScanBeep('success');
                          }
                          setPriceSelectionModal(null);
                          focusSearchInput();
                        }}
                        className="w-full py-4 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-base flex items-center justify-between border-2 border-emerald-400 shadow-lg cursor-pointer"
                      >
                        <span>{isWs ? '📦 තොග මිල' : '🏷️ සිල්ලර මිල'}</span>
                        <span className="font-mono text-xl">Rs. {formatLKR(fallbackPrice)}</span>
                      </button>
                    );
                  }

                  return options.map((opt, optIdx) => {
                    const isOld = opt.batchIndex === 0;

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const keepOpen = !priceSelectionModal.scannedBarcode && typeof window !== 'undefined' && window.innerWidth < 768 && showProductListRef.current;
                          const added = addItemToCart(
                            priceSelectionModal.item,
                            effectiveQty,
                            priceSelectionModal.scannedBarcode,
                            opt.price,
                            false,
                            undefined,
                            undefined,
                            opt.batchId,
                            isWs,
                            opt.costPrice,
                            opt.batchName,
                            undefined,
                            keepOpen
                          );
                          if (added) {
                            playScanBeep('success');
                            setScanStatusMessage({
                              text: `✓ බිලට එක්විය: ${getBillItemName(priceSelectionModal.item)} - ${opt.titleSinhala} (Rs. ${formatLKR(opt.price)})`,
                              type: 'success',
                            });
                          }
                          setPriceSelectionModal(null);
                          focusSearchInput();
                        }}
                        className={`w-full p-4 rounded-xl text-left border-2 transition-all flex items-center justify-between cursor-pointer group active:scale-[0.98] ${
                          isOld
                            ? 'bg-amber-950/40 hover:bg-amber-900/60 border-amber-600/70 hover:border-amber-400 text-amber-100 shadow-md shadow-amber-950/40'
                            : 'bg-emerald-950/40 hover:bg-emerald-900/60 border-emerald-600/70 hover:border-emerald-400 text-emerald-100 shadow-md shadow-emerald-950/40'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-8 h-8 rounded-lg font-mono font-black text-sm flex items-center justify-center shrink-0 border shadow-sm ${
                              isOld
                                ? 'bg-amber-500 text-slate-950 border-amber-300'
                                : 'bg-emerald-500 text-slate-950 border-emerald-300'
                            }`}
                          >
                            {optIdx + 1}
                          </span>
                          <div>
                            <div className="font-black text-base flex items-center gap-2">
                              <span>{opt.badgeSinhala}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-black/60 border border-slate-700 text-slate-300">
                                [{optIdx + 1}]
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 font-mono mt-0.5 flex items-center gap-2">
                              <span>
                                ඉතිරි තොගය: <strong className="text-white font-bold">{opt.quantityLeft} {priceSelectionModal.item.unit}</strong>
                              </span>
                              {(opt.freeQuantityLeft || 0) > 0 && (
                                <span className="text-emerald-400 font-bold bg-emerald-950/80 px-1 rounded border border-emerald-700/60 text-[11px]">
                                  + නොමිලේ {opt.freeQuantityLeft}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-black text-xl text-white group-hover:scale-105 transition-transform">
                            Rs. {formatLKR(opt.price)}
                          </div>
                          <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                            {isWs ? 'තොග ඒකක මිල' : 'ඒකක මිල'}
                          </span>
                        </div>
                      </button>
                    );
                  });
                })()}
              </div>

              {/* Optional Custom Price / Change Price Option (වෙනස් කරන්න) */}
              <div className="border-t border-slate-800/80 pt-2">
                {!showPriceSelectionCustom ? (
                  <button
                    type="button"
                    onClick={() => {
                      const isWs = priceSelectionTab === 'wholesale';
                      const defaultP = isWs
                        ? (priceSelectionModal.item.wholesalePrice || priceSelectionModal.item.sellingPrice)
                        : priceSelectionModal.item.sellingPrice;
                      setPriceSelectionCustomPrice(defaultP ? String(defaultP) : '');
                      setShowPriceSelectionCustom(true);
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/80 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <span>✏️</span>
                    <span>වෙනත් මිලක් ඇතුළත් කරන්න / වෙනස් කරන්න</span>
                  </button>
                ) : (
                  <div className="bg-slate-950 p-3 rounded-xl border border-cyan-700/70 flex flex-col gap-2 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between text-xs text-cyan-300 font-bold">
                      <span>✏️ වෙනස් කළ ඒකක මිල:</span>
                      <button
                        type="button"
                        onClick={() => setShowPriceSelectionCustom(false)}
                        className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                      >
                        අවලංගු කරන්න ✕
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-400 font-mono">Rs.</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        autoFocus
                        placeholder="0.00"
                        value={priceSelectionCustomPrice}
                        onChange={(e) => setPriceSelectionCustomPrice(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const p = parseFloat(priceSelectionCustomPrice);
                            if (!isNaN(p) && p > 0) {
                              const isWs = priceSelectionTab === 'wholesale';
                              const effectiveQty = priceSelectionQtyRef.current || priceSelectionQty || priceSelectionModal.quantity || 1;
                              const keepOpen = !priceSelectionModal.scannedBarcode && typeof window !== 'undefined' && window.innerWidth < 768 && showProductListRef.current;
                              const added = addItemToCart(
                                priceSelectionModal.item,
                                effectiveQty,
                                priceSelectionModal.scannedBarcode,
                                p,
                                false,
                                undefined,
                                undefined,
                                undefined,
                                isWs,
                                priceSelectionModal.item.buyingPrice,
                                isWs ? 'තොග මිල (වෙනස් කළ)' : 'සිල්ලර මිල (වෙනස් කළ)',
                                undefined,
                                keepOpen
                              );
                              if (added) {
                                playScanBeep('success');
                                setScanStatusMessage({
                                  text: `✓ බිලට එක්විය: ${getBillItemName(priceSelectionModal.item)} (Rs. ${formatLKR(p)})`,
                                  type: 'success',
                                });
                              }
                              setPriceSelectionModal(null);
                              focusSearchInput();
                            }
                          } else if (e.key === 'Escape') {
                            setShowPriceSelectionCustom(false);
                          }
                        }}
                        className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 font-mono font-black text-emerald-400 text-base focus:outline-none focus:border-cyan-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const p = parseFloat(priceSelectionCustomPrice);
                          if (!isNaN(p) && p > 0) {
                            const isWs = priceSelectionTab === 'wholesale';
                            const effectiveQty = priceSelectionQtyRef.current || priceSelectionQty || priceSelectionModal.quantity || 1;
                            const keepOpen = !priceSelectionModal.scannedBarcode && typeof window !== 'undefined' && window.innerWidth < 768 && showProductListRef.current;
                            const added = addItemToCart(
                              priceSelectionModal.item,
                              effectiveQty,
                              priceSelectionModal.scannedBarcode,
                              p,
                              false,
                              undefined,
                              undefined,
                              undefined,
                              isWs,
                              priceSelectionModal.item.buyingPrice,
                              isWs ? 'තොග මිල (වෙනස් කළ)' : 'සිල්ලර මිල (වෙනස් කළ)',
                              undefined,
                              keepOpen
                            );
                            if (added) {
                              playScanBeep('success');
                              setScanStatusMessage({
                                text: `✓ බිලට එක්විය: ${getBillItemName(priceSelectionModal.item)} (Rs. ${formatLKR(p)})`,
                                type: 'success',
                              });
                            }
                            setPriceSelectionModal(null);
                            focusSearchInput();
                          }
                        }}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-extrabold text-xs rounded-lg cursor-pointer transition-all shadow-md"
                      >
                        ✓ එක්කරන්න
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Minimal Footer: Keyboard shortcut hint */}
              <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  කීබෝඩ් එකෙන් තෝරන්න: <strong className="text-amber-400 font-mono">[1]</strong> හෝ <strong className="text-emerald-400 font-mono">[2]</strong>
                </span>
                <span className="font-mono text-slate-500">[Esc] අවලංගු කරන්න</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QUICK RESTOCK MODAL (In POS Billing - Positioned to the left on PC) */}
      {restockModalItem && (
        <div className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm p-3 sm:p-5 sm:pl-6 md:pl-10 lg:pl-14 flex items-start sm:items-center justify-start animate-in fade-in overflow-y-auto">
          <div className="bg-slate-900 border-2 border-indigo-500/60 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 max-h-[94vh] overflow-y-auto animate-in fade-in slide-in-from-left-4 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold">
                  <Boxes className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm">
                    {getBillItemName(restockModalItem)}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    බාර්කෝඩ්: {restockModalItem.barcode} | දැනට තොගය: {restockModalItem.stockQuantity} {restockModalItem.unit}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setRestockModalItem(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-xs text-slate-300 font-medium">
                එකතු කරන තොග ප්‍රමාණය ({restockModalItem.unit}):
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  autoFocus
                  placeholder="ප්‍රමාණය ඇතුළත් කරන්න (Enter quantity)"
                  value={restockQtyInput}
                  onChange={(e) => setRestockQtyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handlePerformRestock();
                    }
                  }}
                  className="flex-1 bg-slate-950 text-slate-100 text-xl font-bold font-mono text-center py-2.5 rounded-xl border border-indigo-500/50 focus:outline-none focus:border-indigo-400"
                />
                <span className="text-sm font-bold text-slate-300 font-mono">{restockModalItem.unit}</span>
              </div>
            </div>

            {/* New Stock Preview */}
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex justify-between items-center text-xs">
              <span className="text-slate-400">නව මුළු තොගය (New Total):</span>
              <strong className="text-emerald-400 text-sm font-mono">
                {(restockModalItem.stockQuantity + (parseFloat(restockQtyInput) || 0)).toFixed(2)}{' '}
                {restockModalItem.unit}
              </strong>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRestockModalItem(null)}
                className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2.5 rounded-xl text-xs font-semibold"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="button"
                onClick={() => handlePerformRestock()}
                className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-indigo-950"
              >
                📦 තොගයට එක් කරන්න
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK NEW PRODUCT REGISTRATION MODAL (When unknown barcode is scanned during POS Billing or Restock - Positioned to the left on PC) */}
      {newProductQuickModal && (
        <div
          className="fixed inset-0 z-[75] bg-black/85 backdrop-blur-sm p-3 sm:p-5 sm:pl-6 md:pl-10 lg:pl-14 flex items-start sm:items-center justify-start animate-in fade-in overflow-y-auto"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setNewProductQuickModal(null);
              focusSearchInput();
            }
          }}
        >
          <div className="bg-slate-900 border-2 border-emerald-500/60 rounded-2xl p-5 max-w-md w-full shadow-2xl flex flex-col gap-4 max-h-[94vh] overflow-y-auto animate-in fade-in slide-in-from-left-4 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      බාර්කෝඩ් එක තොගයේ නැත
                    </span>
                  </div>
                  <h3 className="font-bold text-slate-100 text-sm mt-0.5">
                    {newProductQuickModal.addToCartAfterAdd
                      ? 'තොගයට සහ බිලට අලුතින් එක් කරන්න'
                      : 'නව භාණ්ඩයක් ලියාපදිංචි කර තොගයට එක් කරන්න'}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    බාර්කෝඩ් අංකය: <strong className="text-amber-300">{newProductQuickModal.barcode}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewProductQuickModal(null);
                  focusSearchInput();
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
                title="වසන්න [Esc]"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newProductQuickModal.nameSinhala) {
                  alert('කරුණාකර භාණ්ඩයේ නම ඇතුළත් කරන්න.');
                  return;
                }
                const buyP = Number(newProductQuickModal.buyingPrice);
                const sellP = Number(newProductQuickModal.sellingPrice);
                const stockQ = Number(newProductQuickModal.stockQuantity);

                if (!newProductQuickModal.buyingPrice || isNaN(buyP) || buyP <= 0) {
                  alert('❌ අනිවාර්යයි: නව භාණ්ඩය තොගයට එක්කිරීමේදී ගැනුම් මිල (Buying Price) ඇතුළත් කළ යුතුය!');
                  return;
                }
                if (!newProductQuickModal.sellingPrice || isNaN(sellP) || sellP <= 0) {
                  alert('❌ අනිවාර්යයි: නව භාණ්ඩය තොගයට එක්කිරීමේදී විකුණුම් මිල (Selling Price) ඇතුළත් කළ යුතුය!');
                  return;
                }
                if (!newProductQuickModal.stockQuantity || isNaN(stockQ) || stockQ <= 0) {
                  alert('❌ අනිවාර්යයි: නව භාණ්ඩය තොගයට එක්කිරීමේදී තොග ප්‍රමාණය (Quantity) ඇතුළත් කළ යුතුය!');
                  return;
                }
                if (sellP < buyP) {
                  alert('❌ වලංගු නොවන මිලකි! විකුණුම් මිල ගැනුම් මිලට වඩා අඩු විය නොහැක.');
                  return;
                }
                const nextItemNum = items.reduce((max, i) => Math.max(max, i.itemNumber || 0), 0) + 1;
                const profitCalc = Math.round((sellP - buyP) * 100) / 100;
                const maxAllowedDisc = profitCalc > 0 ? Math.round((profitCalc * 0.5) * 100) / 100 : 0;
                let discAmt = Number(newProductQuickModal.maxDiscountAmount) || 0;
                let discPct = Number(newProductQuickModal.maxDiscountPercent) || 0;

                if (discAmt > maxAllowedDisc + 0.05) {
                  alert(`❌ වට්ටම ලාභ මුදලෙන් 50% (Rs. ${formatLKR(maxAllowedDisc)}) ඉක්මවා සටහන් කළ නොහැක!`);
                  return;
                }

                const wholesaleP =
                  newProductQuickModal.wholesalePrice && Number(newProductQuickModal.wholesalePrice) > 0
                    ? Number(newProductQuickModal.wholesalePrice)
                    : undefined;
                const stockQtyNum = Number(newProductQuickModal.stockQuantity) || 0;
                const nowIso = new Date().toISOString();
                const newItemObj: Item = {
                  id: 'item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
                  itemNumber: nextItemNum,
                  barcode: newProductQuickModal.barcode,
                  nameSinhala: newProductQuickModal.nameSinhala,
                  nameEnglish: newProductQuickModal.nameEnglish || '',
                  category: newProductQuickModal.category || 'Meat & Poultry',
                  unit: newProductQuickModal.unit || 'kg',
                  isWeighed: newProductQuickModal.unit === 'kg' || newProductQuickModal.unit === 'g',
                  buyingPrice: buyP,
                  sellingPrice: sellP,
                  wholesalePrice: wholesaleP,
                  batches: stockQtyNum > 0
                    ? [
                        {
                          id: 'batch-' + Date.now(),
                          batchName: `පැරණි තොගය (Rs. ${formatLKR(sellP)})`,
                          createdAt: nowIso,
                          buyingPrice: buyP,
                          sellingPrice: sellP,
                          wholesalePrice: wholesaleP,
                          quantity: stockQtyNum,
                          freeQuantity: 0,
                          maxDiscountAmount: discAmt,
                          maxDiscountPercent: discPct,
                        },
                      ]
                    : [],
                  maxDiscountAmount: discAmt,
                  maxDiscountPercent: discPct,
                  stockQuantity: stockQtyNum,
                  minStockAlert: 5,
                  onlineAvailable: newProductQuickModal.onlineAvailable !== false,
                  updatedAt: nowIso,
                };

                const updated = [newItemObj, ...items];
                const saved = saveItems(updated, activeStorePhone);
                setItems(saved);
                saveItemInstantly(newItemObj, activeStorePhone).catch(() => {});
                playScanBeep('success');

                if (newProductQuickModal.addToCartAfterAdd) {
                  const isWs = billingPriceType === 'wholesale';
                  if (isPhoneOrTouchDevice() || hasBothOldAndNewPrices(newItemObj, isWs)) {
                    openPriceSelectionCard(newItemObj, 1.0, newItemObj.barcode, isWs);
                  } else {
                    addItemToCart(newItemObj, 1, newItemObj.barcode, undefined, false, undefined, undefined, undefined, isWs);
                  }
                  setScanStatusMessage({
                    text: `🎉 නව භාණ්ඩය #${newItemObj.itemNumber} "${newItemObj.nameSinhala}" තොගයට සහ බිලට සාර්ථකව එක්විය!`,
                    type: 'success',
                  });
                } else {
                  setScanStatusMessage({
                    text: `🎉 නව භාණ්ඩය #${newItemObj.itemNumber} "${newItemObj.nameSinhala}" (${newItemObj.stockQuantity} ${newItemObj.unit}) සාර්ථකව තොගයට එක්විය!`,
                    type: 'success',
                  });
                }

                setNewProductQuickModal(null);
                setTimeout(() => searchInputRef.current?.focus(), 50);
              }}
              className="flex flex-col gap-3"
            >
              <div>
                <label className="text-xs text-slate-300 font-medium">භාණ්ඩයේ නම (සිංහලෙන්)*:</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newProductQuickModal.nameSinhala}
                  onChange={(e) =>
                    setNewProductQuickModal({ ...newProductQuickModal, nameSinhala: e.target.value })
                  }
                  placeholder="උදා: ෆ්‍රෙෂ් චිකන් / සම්බා සහල්"
                  className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-3 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-slate-300 font-medium">ඒකකය (Unit):</label>
                  <select
                    value={newProductQuickModal.unit}
                    onChange={(e) => {
                      const u = e.target.value as ItemUnit;
                      setNewProductQuickModal({
                        ...newProductQuickModal,
                        unit: u,
                        isWeighed: u === 'kg' || u === 'g',
                      });
                    }}
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="kg">කිලෝග්‍රෑම් (kg)</option>
                    <option value="g">ග්‍රෑම් (g)</option>
                    <option value="packet">පැකට් (Packet)</option>
                    <option value="bottle">බෝතල් (Bottle)</option>
                    <option value="pcs">කෑලි (Pieces)</option>
                    <option value="L">ලීටර් (L)</option>
                    <option value="ml">මිලිලීටර් (ml)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-300 font-medium">කාණ්ඩය:</label>
                  <select
                    value={newProductQuickModal.category}
                    onChange={(e) =>
                      setNewProductQuickModal({
                        ...newProductQuickModal,
                        category: e.target.value as ItemCategory,
                      })
                    }
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Meat & Poultry">Meat & Poultry</option>
                    <option value="Rice & Grains">Rice & Grains</option>
                    <option value="Provisions & Dhal">Provisions & Dhal</option>
                    <option value="Spices & Curry">Spices & Curry</option>
                    <option value="Dry Fish & Sea">Dry Fish & Sea</option>
                    <option value="Snacks & Nuts">Snacks & Nuts</option>
                    <option value="Groceries & Other">Groceries & Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="text-xs text-slate-300 font-medium">ගැනුම් මිල (Rs.):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newProductQuickModal.buyingPrice || ''}
                    onChange={(e) => {
                      const newBuy = parseFloat(e.target.value) || 0;
                      const sell = newProductQuickModal.sellingPrice || 0;
                      const prof = Math.round((sell - newBuy) * 100) / 100;
                      const maxD = prof > 0 ? Math.round((prof * 0.5) * 100) / 100 : 0;
                      let curD = newProductQuickModal.maxDiscountAmount || 0;
                      if (curD > maxD) curD = maxD;
                      setNewProductQuickModal({
                        ...newProductQuickModal,
                        buyingPrice: newBuy,
                        maxDiscountAmount: curD,
                        maxDiscountPercent: sell > 0 && curD > 0 ? Math.round((curD / sell) * 1000) / 10 : 0,
                      });
                    }}
                    placeholder="0.00"
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs font-mono px-2.5 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-300 font-medium">විකුණුම් මිල (Rs.)*:</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={newProductQuickModal.sellingPrice || ''}
                    onChange={(e) => {
                      const newSell = parseFloat(e.target.value) || 0;
                      const buy = newProductQuickModal.buyingPrice || 0;
                      const prof = Math.round((newSell - buy) * 100) / 100;
                      const maxD = prof > 0 ? Math.round((prof * 0.5) * 100) / 100 : 0;
                      let curD = newProductQuickModal.maxDiscountAmount || 0;
                      if (curD > maxD) curD = maxD;
                      setNewProductQuickModal({
                        ...newProductQuickModal,
                        sellingPrice: newSell,
                        maxDiscountAmount: curD,
                        maxDiscountPercent: newSell > 0 && curD > 0 ? Math.round((curD / newSell) * 1000) / 10 : 0,
                      });
                    }}
                    placeholder="0.00"
                    className="w-full mt-1 bg-slate-950 text-emerald-300 font-bold text-xs font-mono px-2.5 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-indigo-300 font-medium">තොග මිල (Rs.):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newProductQuickModal.wholesalePrice || ''}
                    onChange={(e) =>
                      setNewProductQuickModal({
                        ...newProductQuickModal,
                        wholesalePrice: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.00"
                    className="w-full mt-1 bg-slate-950 text-indigo-300 font-bold text-xs font-mono px-2.5 py-2 rounded-xl border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-300 font-medium">තොගය ({newProductQuickModal.unit}):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newProductQuickModal.stockQuantity || ''}
                    onChange={(e) =>
                      setNewProductQuickModal({
                        ...newProductQuickModal,
                        stockQuantity: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.00"
                    className="w-full mt-1 bg-slate-950 text-slate-100 font-bold text-xs font-mono px-2.5 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Profit Analysis & 50% Limit for Quick Product Registration */}
              {(() => {
                const qBuy = newProductQuickModal.buyingPrice || 0;
                const qSell = newProductQuickModal.sellingPrice || 0;
                const qProfit = Math.round((qSell - qBuy) * 100) / 100;
                const qProfitPct = qBuy > 0 ? Math.round((qProfit / qBuy) * 1000) / 10 : (qSell > 0 ? 100 : 0);
                const qMaxDiscAmt = qProfit > 0 ? Math.round((qProfit * 0.5) * 100) / 100 : 0;
                const qMaxDiscPct = qSell > 0 && qMaxDiscAmt > 0 ? Math.round((qMaxDiscAmt / qSell) * 1000) / 10 : 0;

                return (
                  <div className="flex flex-col gap-2 bg-slate-950/90 border border-emerald-500/30 rounded-xl p-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
                      <span className="flex items-center gap-1">
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>ලාභය හා වට්ටම් සීමාව (Profit & Discount Limit):</span>
                      </span>
                      <span className="text-[10px] text-amber-400 font-mono">
                        ලාභයෙන් 50% උපරිම: Rs. {formatLKR(qMaxDiscAmt)}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="bg-slate-900 p-1.5 rounded-lg border border-slate-800">
                        <div className="text-[10px] text-slate-400">ලාභය</div>
                        <div className="font-mono font-bold text-emerald-400">
                          Rs. {formatLKR(qProfit)}
                        </div>
                      </div>
                      <div className="bg-slate-900 p-1.5 rounded-lg border border-slate-800">
                        <div className="text-[10px] text-slate-400">ලාභ %</div>
                        <div className="font-mono font-bold text-cyan-400">
                          {qProfitPct}%
                        </div>
                      </div>
                      <div className="bg-slate-900 p-1.5 rounded-lg border border-amber-500/30">
                        <div className="text-[10px] text-amber-300">උපරිම වට්ටම</div>
                        <div className="font-mono font-bold text-amber-400">
                          Rs. {formatLKR(qMaxDiscAmt)}
                        </div>
                      </div>
                    </div>

                    {/* Quick presets */}
                    {qMaxDiscAmt > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setNewProductQuickModal({
                              ...newProductQuickModal,
                              maxDiscountAmount: 0,
                              maxDiscountPercent: 0,
                            });
                          }}
                          className="px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-slate-300 text-[10px] font-bold rounded border border-slate-700"
                        >
                          0%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const half = Math.round((qProfit * 0.25) * 100) / 100;
                            const halfPct = qSell > 0 ? Math.round((half / qSell) * 1000) / 10 : 0;
                            setNewProductQuickModal({
                              ...newProductQuickModal,
                              maxDiscountAmount: half,
                              maxDiscountPercent: halfPct,
                            });
                          }}
                          className="px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-cyan-300 text-[10px] font-bold rounded border border-cyan-500/40"
                        >
                          25% ලාභය
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewProductQuickModal({
                              ...newProductQuickModal,
                              maxDiscountAmount: qMaxDiscAmt,
                              maxDiscountPercent: qMaxDiscPct,
                            });
                          }}
                          className="px-2 py-0.5 bg-amber-950/80 hover:bg-amber-900 text-amber-300 text-[10px] font-bold rounded border border-amber-500/50"
                        >
                          50% ලාභය (Rs. {formatLKR(qMaxDiscAmt)})
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-300 font-semibold flex items-center justify-between">
                          <span>ලබාදිය හැකි වට්ටම (Rs.):</span>
                          <span className="text-[9px] text-amber-400 font-mono">Max Rs. {formatLKR(qMaxDiscAmt)}</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={qMaxDiscAmt}
                          disabled={qProfit <= 0}
                          value={newProductQuickModal.maxDiscountAmount || ''}
                          onChange={(e) => {
                            let amt = parseFloat(e.target.value) || 0;
                            if (amt < 0) amt = 0;
                            if (amt > qMaxDiscAmt) amt = qMaxDiscAmt;
                            const pct = qSell > 0 && amt > 0 ? Math.round((amt / qSell) * 1000) / 10 : 0;
                            setNewProductQuickModal({
                              ...newProductQuickModal,
                              maxDiscountAmount: amt,
                              maxDiscountPercent: pct,
                            });
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-900 text-amber-300 text-xs font-mono font-bold p-1.5 rounded-lg border border-slate-700 disabled:opacity-50"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-300 font-semibold flex items-center justify-between">
                          <span>වට්ටම් ප්‍රතිශතය (%):</span>
                          <span className="text-[9px] text-emerald-400 font-mono">Max {qMaxDiscPct}%</span>
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max={qMaxDiscPct}
                          disabled={qProfit <= 0}
                          value={newProductQuickModal.maxDiscountPercent || ''}
                          onChange={(e) => {
                            let pct = parseFloat(e.target.value) || 0;
                            if (pct < 0) pct = 0;
                            let amt = qSell > 0 ? Math.round(((qSell * pct) / 100) * 100) / 100 : 0;
                            if (amt > qMaxDiscAmt) {
                              amt = qMaxDiscAmt;
                              pct = qMaxDiscPct;
                            }
                            setNewProductQuickModal({
                              ...newProductQuickModal,
                              maxDiscountAmount: amt,
                              maxDiscountPercent: pct,
                            });
                          }}
                          placeholder="0%"
                          className="w-full mt-1 bg-slate-900 text-emerald-300 text-xs font-mono font-bold p-1.5 rounded-lg border border-slate-700 disabled:opacity-50"
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Checkbox: Also add to current bill */}
              <div className="flex items-center gap-2 p-2.5 bg-slate-950/80 rounded-xl border border-slate-800">
                <input
                  type="checkbox"
                  id="quick-add-to-cart-cb"
                  checked={!!newProductQuickModal.addToCartAfterAdd}
                  onChange={(e) =>
                    setNewProductQuickModal({
                      ...newProductQuickModal,
                      addToCartAfterAdd: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded text-emerald-500 bg-slate-900 border-slate-700 focus:ring-emerald-500 cursor-pointer"
                />
                <label htmlFor="quick-add-to-cart-cb" className="text-xs text-slate-200 cursor-pointer select-none font-medium">
                  තොගයට එක් කළ පසු වහාම මෙම බිලටද (Cart) එකතු කරන්න
                </label>
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setNewProductQuickModal(null);
                    focusSearchInput();
                  }}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2.5 rounded-xl text-xs font-semibold transition-colors"
                >
                  අවලංගු කරන්න [Esc]
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-emerald-950 flex items-center justify-center gap-1.5 transition-all active:scale-95"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {newProductQuickModal.addToCartAfterAdd
                      ? 'තොගයට හා බිලට එක් කරන්න'
                      : 'තොගයට එක් කරන්න'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CAMERA SCANNER MODAL */}
      <CameraScannerModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onScan={(code) => {
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            wasMobileBarcodeScanRef.current = true;
          }
          handleBarcodeSubmitRef.current(code);
        }}
      />

      {/* MOBILE PAYMENT RECORDING & PRINT MODAL */}
      {isMobilePaymentOpen && cart.length > 0 && (
        <div
          id="mobile-payment-modal"
          className="md:hidden fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
        >
          <div className="bg-slate-900 border-2 border-emerald-500/60 rounded-2xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-slate-950 px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center">
                  <Wallet className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {language === 'si' ? 'ගෙවීම් පර්යන්තය' : 'Record Payment'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {cart.length} {t('itemCount')} • {t('paymentTerminal')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMobilePaymentOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 scrollbar-thin">
              {/* Added Bill Items List inside Mobile Payment Terminal */}
              <div className="bg-slate-950/90 border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-200">
                  <span>{language === 'si' ? 'බිල්පතේ භාණ්ඩ' : 'Bill Items'}</span>
                  <span className="font-mono text-emerald-400">{cart.length} {t('itemCount')}</span>
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-800/80 scrollbar-thin">
                  {displayCart.map(({ cartItem, originalIdx, itemNumberInBill }) => (
                    <div
                      key={`mob-term-item-${originalIdx}`}
                      className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-100 truncate text-[11px]">
                          {itemNumberInBill}. {getBillItemName(cartItem.item)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {cartItem.quantity} {cartItem.item.unit} × Rs. {formatLKR(cartItem.unitPrice)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono font-bold text-emerald-300 text-[11px]">
                          Rs. {formatLKR(cartItem.total)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeCartItem(originalIdx)}
                          className="p-1 rounded hover:bg-rose-950/80 text-slate-400 hover:text-rose-400 cursor-pointer"
                          title={t('deleteWord')}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bill Summary + Discount Trigger */}
              <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>{t('subtotal')}:</span>
                  <span className="font-mono font-bold text-slate-100">Rs. {formatLKR(subtotal)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 flex items-center gap-1">
                    <Percent className="w-3 h-3 text-amber-400" />
                    <span>{t('discount')}:</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {calculatedDiscount > 0 && (
                      <span className="font-mono font-bold text-amber-300">
                        -Rs. {formatLKR(calculatedDiscount)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={openDiscountModal}
                      className="px-2 py-0.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-200 border border-amber-500/50 rounded-md text-[11px] font-bold cursor-pointer"
                    >
                      {calculatedDiscount > 0 ? (language === 'si' ? 'වෙනස්' : 'Edit') : t('addDiscountBtn')}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                  <span className="text-xs font-extrabold text-slate-200">{t('netTotal')}:</span>
                  <span className="text-xl font-black font-mono text-emerald-400">
                    Rs. {formatLKR(grandTotal)}
                  </span>
                </div>
              </div>

              {/* Payment Method Grid */}
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
                  {language === 'si' ? 'ගෙවීම් ක්‍රමය තෝරන්න' : 'Payment Method'}
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['cash', 'card', 'credit', 'online'] as PaymentMethod[]).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`py-2 px-1 text-xs font-bold rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                        paymentMethod === method
                          ? 'bg-emerald-600 text-white shadow-md ring-2 ring-emerald-400'
                          : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-700/80'
                      }`}
                    >
                      {method === 'cash' && <DollarSign className="w-4 h-4" />}
                      {method === 'card' && <QrCode className="w-4 h-4" />}
                      {method === 'credit' && <Wallet className="w-4 h-4" />}
                      {method === 'online' && <Globe className="w-4 h-4" />}
                      <span className="text-[11px]">
                        {method === 'cash'
                          ? t('cashMethod')
                          : method === 'card'
                          ? 'LankaQR'
                          : method === 'credit'
                          ? t('creditMethod')
                          : t('onlineMethod')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Cash Tendered Input & Quick Amounts */}
              {paymentMethod === 'cash' && (
                <div className="bg-slate-950/90 p-3 rounded-xl border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-slate-100 flex items-center gap-1">
                        <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{t('cashReceived')}:</span>
                      </span>
                      <span className="text-[10px] text-slate-400 block">{t('optionalNote')}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-slate-300 font-bold font-mono">Rs.</span>
                      <input
                        id="mobile-cash-tendered-input"
                        type="number"
                        step="any"
                        inputMode="decimal"
                        placeholder={formatLKR(grandTotal)}
                        value={cashTendered}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setCashTendered(e.target.value)}
                        className="w-32 bg-slate-900 text-emerald-300 text-base font-black font-mono text-right px-3 py-1.5 rounded-xl border-2 border-emerald-500/60 focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setCashTendered(String(grandTotal))}
                      className="px-2 py-1 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-600/60 text-emerald-300 text-[11px] font-bold cursor-pointer"
                    >
                      {language === 'si' ? 'හරියටම' : 'Exact'}
                    </button>
                    {[100, 500, 1000, 5000].map((note) => (
                      <button
                        key={note}
                        type="button"
                        onClick={() => setCashTendered(String(note))}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-mono font-bold cursor-pointer"
                      >
                        {note}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-800 font-bold">
                    <span className="text-slate-300">{t('changeDue')}:</span>
                    <span className={`text-sm font-mono font-black ${changeDue >= 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                      Rs. {formatLKR(changeDue)}
                    </span>
                  </div>
                </div>
              )}

              {/* Credit Customer Section OR Optional Customer Details */}
              {paymentMethod === 'credit' ? (
                <div className="bg-amber-950/30 border-2 border-amber-500/60 rounded-xl p-3 space-y-2.5 relative">
                  <div className="flex items-center justify-between pb-1.5 border-b border-amber-500/20">
                    <div className="flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-amber-400" />
                      <span className="text-xs font-bold text-amber-300">{t('creditCustomerSection')}</span>
                    </div>
                    {existingCustomer && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                        <UserCheck className="w-3 h-3" />
                        {t('existingCreditCustomer')}
                      </span>
                    )}
                  </div>

                  <div className="relative">
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="text-[10px] font-semibold text-slate-300 flex items-center gap-1">
                        <Phone className="w-3 h-3 text-amber-400" />
                        <span>{t('customerPhone')}</span>
                        <span className="text-amber-400">*</span>
                      </label>
                      {customersList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowCustomerDropdown((prev) => !prev)}
                          className="text-[10px] text-amber-400 hover:text-amber-300 underline cursor-pointer"
                        >
                          {t('creditCustomersDirectory')} ({customersList.length})
                        </button>
                      )}
                    </div>
                    <input
                      id="mobile-customer-phone-input"
                      type="tel"
                      placeholder="077XXXXXXX"
                      value={customerPhone}
                      onChange={(e) => handlePhoneInputChange(e.target.value)}
                      onFocus={() => setShowCustomerDropdown(true)}
                      className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-2 rounded-lg border border-amber-500/50 focus:outline-none focus:border-amber-400 font-medium"
                    />
                    {showCustomerDropdown && filteredCustomerSuggestions.length > 0 && (
                      <div className="mt-1 bg-slate-900 border border-amber-500/50 rounded-xl shadow-xl overflow-hidden max-h-40 overflow-y-auto">
                        {filteredCustomerSuggestions.map((cust) => {
                          const cCredit = getCustomerCreditBalance(cust.phone, bills || loadBills());
                          return (
                            <button
                              key={cust.id}
                              type="button"
                              onClick={() => handleSelectCustomer(cust)}
                              className="w-full text-left p-2 hover:bg-amber-950/40 border-b border-slate-800/60 last:border-b-0 flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div>
                                <p className="text-xs font-bold text-slate-100">
                                  {cust.name} <span className="text-[10px] text-amber-300">({cust.phone})</span>
                                </p>
                              </div>
                              <span className={`text-xs font-mono font-bold ${cCredit.previousBalance > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                Rs. {formatLKR(cCredit.previousBalance)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-300 mb-0.5">
                        {t('customerName')} <span className="text-amber-400">*</span>
                      </label>
                      <input
                        id="mobile-customer-name-input"
                        type="text"
                        placeholder="සුනිල් පෙරේරා"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-1.5 rounded-lg border border-amber-500/40 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-300 mb-0.5">
                        {t('customerAddress')}
                      </label>
                      <input
                        id="mobile-customer-address-input"
                        type="text"
                        placeholder="ලිපිනය"
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        className="w-full bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-1.5 rounded-lg border border-amber-500/40 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  <div className="p-2 bg-slate-950/80 rounded-lg border border-amber-500/30 text-xs flex justify-between font-bold text-amber-300">
                    <span>{customerPreviousCredit > 0 ? t('totalUpdatedCredit') : t('thisBillCredit')}:</span>
                    <span className="font-mono font-black text-amber-400">
                      Rs. {formatLKR(customerPreviousCredit + grandTotal)}
                    </span>
                  </div>
                </div>
              ) : paymentMethod === 'card' ? (
                <div className="bg-slate-950/90 border border-indigo-500/50 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-indigo-400" />
                      <span>LankaQR ගෙවීම</span>
                    </span>
                    <label className="text-[10px] font-bold px-2 py-1 rounded-md bg-indigo-950 hover:bg-indigo-900 text-indigo-200 border border-indigo-500/40 flex items-center gap-1 cursor-pointer">
                      <Upload className="w-3 h-3" />
                      <span>{uploadedQrUrl ? 'QR වෙනස්' : 'QR උඩුගත'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadLankaQrImage(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    {uploadedQrUrl ? (
                      <div className="w-44 h-44 rounded-xl bg-white p-2 border border-slate-700 flex items-center justify-center">
                        <img
                          src={uploadedQrUrl}
                          alt="LankaQR"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    ) : (
                      <div className="w-full py-5 rounded-xl bg-slate-900 border border-dashed border-indigo-500/50 flex flex-col items-center justify-center text-center gap-1.5">
                        <QrCode className="w-9 h-9 text-indigo-400/70" />
                        <span className="text-xs text-slate-400">ඉහත බොත්තමෙන් LankaQR රූපය උඩුගත කරන්න</span>
                      </div>
                    )}
                    <div className="w-full">
                      <label className="block text-[10px] font-semibold text-slate-300 mb-0.5">
                        Reference No. (යොමු අංකය):
                      </label>
                      <input
                        id="mobile-lankaqr-ref-input"
                        type="text"
                        placeholder="උදා: QR20261220..."
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        className="w-full bg-slate-900 text-indigo-200 placeholder-slate-500 text-xs font-mono px-2.5 py-2 rounded-lg border border-indigo-500/50 focus:outline-none focus:border-indigo-400"
                      />
                    </div>
                  </div>
                </div>
              ) : paymentMethod === 'online' ? (
                <div className="bg-slate-950/90 border border-cyan-500/50 rounded-xl p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                    <Globe className="w-4 h-4 text-cyan-400" />
                    <span>Online ගෙවීම (Transfer / Slip)</span>
                  </div>
                  {(() => {
                    const hasBankDetails = Boolean(
                      storeSettings.bankName ||
                        storeSettings.bankBranch ||
                        storeSettings.bankAccountNumber ||
                        storeSettings.bankAccountName
                    );
                    return (
                      <div className="bg-slate-900 border border-cyan-500/40 rounded-lg p-2.5 text-[11px] space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-cyan-300 border-b border-slate-800 pb-1">
                          <Landmark className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          <span>බැංකු ගිණුම් විස්තර</span>
                        </div>
                        {hasBankDetails ? (
                          <div className="space-y-0.5 text-[11px]">
                            {storeSettings.bankName && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">බැංකුව:</span>
                                <span className="text-slate-100 font-semibold text-right break-words">
                                  {storeSettings.bankName}
                                </span>
                              </div>
                            )}
                            {storeSettings.bankBranch && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">ශාඛාව:</span>
                                <span className="text-slate-100 font-medium text-right break-words">
                                  {storeSettings.bankBranch}
                                </span>
                              </div>
                            )}
                            {storeSettings.bankAccountNumber && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">ගිණුම් අංකය:</span>
                                <span className="text-cyan-200 font-mono font-bold text-right select-all break-all">
                                  {storeSettings.bankAccountNumber}
                                </span>
                              </div>
                            )}
                            {storeSettings.bankAccountName && (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">ගිණුම් හිමියා:</span>
                                <span className="text-slate-100 font-medium text-right break-words">
                                  {storeSettings.bankAccountName}
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-[10px] text-amber-300/90 leading-snug">
                            ආයතනයේ සැකසුම් → බැංකු ගිණුම් විස්තර තුළ බැංකු තොරතුරු ඇතුළත් කරන්න.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-300 mb-0.5">
                      Reference No. (යොමු අංකය):
                    </label>
                    <input
                      id="mobile-online-ref-input"
                      type="text"
                      placeholder="උදා: REF / Slip No."
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      className="w-full bg-slate-900 text-cyan-200 placeholder-slate-500 text-xs font-mono px-2.5 py-2 rounded-lg border border-cyan-500/50 focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-300 mb-0.5">
                      දුරකථන අංකය (Phone No.):
                    </label>
                    <input
                      id="mobile-customer-phone-input"
                      type="tel"
                      placeholder="077XXXXXXX"
                      value={customerPhone}
                      onChange={(e) => handlePhoneInputChange(e.target.value)}
                      className="w-full bg-slate-900 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-2 rounded-lg border border-cyan-500/50 focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <input
                    id="mobile-customer-name-input"
                    type="text"
                    placeholder={t('customerName')}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    id="mobile-customer-phone-input"
                    type="tel"
                    placeholder={t('customerPhone')}
                    value={customerPhone}
                    onChange={(e) => handlePhoneInputChange(e.target.value)}
                    className="bg-slate-950 text-slate-100 placeholder-slate-500 text-xs px-2.5 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}
              {/* Validation Error Banner inside Mobile Payment Modal */}
              {scanStatusMessage && scanStatusMessage.type === 'error' && (
                <div className="bg-rose-950/90 border border-rose-500/70 rounded-xl px-3 py-2 text-xs font-bold text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{scanStatusMessage.text}</span>
                </div>
              )}
            </div>

            {/* Modal Footer: Record Payment & Print */}
            <div className="bg-slate-950 p-3 border-t border-slate-800 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsMobilePaymentOpen(false)}
                className="px-3.5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                {language === 'si' ? 'ආපසු' : 'Back'}
              </button>
              <button
                type="button"
                id="mobile-record-and-print-btn"
                onClick={() => handleCheckout(true)}
                className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 hover:from-emerald-500 hover:to-teal-400 active:scale-[0.98] text-white font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-emerald-950 ring-2 ring-emerald-400/80 cursor-pointer"
              >
                <Printer className="w-4 h-4 stroke-[2.5]" />
                <span>{language === 'si' ? 'මුදල් සටහන් කර Print කරන්න' : 'Record Payment & Print'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COMPLETED BILL RECEIPT DASHBOARD MODAL */}
      {completedBill && (
        <div className="fixed inset-0 z-[90] overflow-y-auto bg-black/85 backdrop-blur-md p-2 sm:p-3 flex items-center justify-center">
          <div className="w-full max-w-3xl my-auto flex flex-col items-center">
            <ThermalReceipt
              bill={completedBill}
              autoPrint={autoPrintReceipt}
              onClose={() => {
                setCompletedBill(null);
                setAutoPrintReceipt(false);
              }}
            />
          </div>
        </div>
      )}

      {/* HELD BILLS MODAL (Compact Small Window) */}
      {isHeldBillsModalOpen && (
        <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5 animate-in fade-in duration-150">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-md max-h-[72vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="bg-slate-950 px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/40 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-100 flex items-center gap-1.5">
                  <span>{language === 'si' ? 'රඳවා ඇති බිල්' : 'Held Bills'}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 font-black text-[10px]">
                    {heldBills.length}
                  </span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsHeldBillsModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {heldBills.length === 0 ? (
                <div className="text-center py-6 px-3 flex flex-col items-center justify-center">
                  <div className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700 text-slate-500 flex items-center justify-center mb-2">
                    <Clock className="w-5 h-5" />
                  </div>
                  <h4 className="text-xs font-bold text-slate-300">
                    {language === 'si' ? 'රඳවා ඇති බිල්පත් නොමැත' : 'No held bills found'}
                  </h4>
                  <p className="text-[11px] text-slate-500 max-w-xs mt-0.5">
                    {language === 'si' ? (
                      <>බිලක් සකසන විට <strong>Next Bill</strong> ක්ලික් කිරීමෙන් එය මෙහි තබා නව බිලක් සැකසිය හැක.</>
                    ) : (
                      <>Click <strong>Next Bill</strong> while billing to hold the current bill and start a new one.</>
                    )}
                  </p>
                </div>
              ) : (
                heldBills.map((hBill, hIdx) => (
                  <div
                    key={hBill.id}
                    className="bg-slate-950/80 border border-slate-800 hover:border-amber-500/50 rounded-lg p-2.5 transition-all shadow flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 pb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold flex items-center justify-center shrink-0">
                          #{hIdx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-100 text-xs truncate">
                              {hBill.customerName || 'Walk-in'}
                            </span>
                            {hBill.customerPhone && (
                              <span className="text-[10px] font-mono text-slate-400">({hBill.customerPhone})</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-1">
                            <span>{hBill.heldAt}</span>
                            <span>•</span>
                            <span>
                              {hBill.billingPriceType === 'wholesale'
                                ? (language === 'si' ? 'තොග' : 'Wholesale')
                                : (language === 'si' ? 'සිල්ලර' : 'Retail')}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[9.5px] text-slate-400 block">
                          {hBill.cart.length} {language === 'si' ? 'අයිතම' : 'items'}
                        </span>
                        <span className="text-xs font-black text-emerald-400 font-mono">
                          Rs. {formatLKR(hBill.grandTotal)}
                        </span>
                      </div>
                    </div>

                    {/* Items Summary Pills */}
                    <div className="flex flex-wrap gap-1 max-h-14 overflow-y-auto">
                      {hBill.cart.map((cItem, cIdx) => (
                        <span
                          key={cIdx}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] text-slate-300"
                        >
                          <span className="font-medium truncate max-w-[110px]">{getBillItemName(cItem.item)}</span>
                          <span className="font-mono text-emerald-400 font-bold">x{cItem.quantity}</span>
                        </span>
                      ))}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center justify-between pt-1 gap-2 border-t border-slate-800/60">
                      <button
                        type="button"
                        onClick={() => handleDeleteHeldBill(hBill.id)}
                        className="px-2 py-1 text-[11px] text-rose-400 hover:text-rose-200 hover:bg-rose-950/50 rounded-md border border-rose-900/60 transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{language === 'si' ? 'ඉවත්' : 'Remove'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRecallHeldBill(hBill)}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-[11px] rounded-md shadow transition-all flex items-center gap-1 cursor-pointer"
                      >
                        <Undo2 className="w-3 h-3 stroke-[2.5]" />
                        <span>{language === 'si' ? 'යළි කැඳවන්න' : 'Recall Bill'}</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-950 px-3.5 py-2 border-t border-slate-800 flex items-center justify-between shrink-0">
              {heldBills.length > 1 ? (
                <button
                  type="button"
                  onClick={handleClearAllHeldBills}
                  className="text-[11px] text-rose-400 hover:text-rose-300 hover:underline cursor-pointer"
                >
                  {language === 'si' ? 'සියල්ල ඉවත් කරන්න' : 'Clear All'}
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setIsHeldBillsModalOpen(false)}
                className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
              >
                {language === 'si' ? 'වසන්න' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POS DEBTOR & SUPPLIER PAYMENT MODAL */}
      <PosDebtSupplierPaymentModal
        isOpen={isDebtSupplierModalOpen}
        onClose={() => setIsDebtSupplierModalOpen(false)}
        billsList={bills || loadBills(activeStorePhone || getEffectiveStorePhone())}
        setBills={setBills}
        activeStorePhone={activeStorePhone || getEffectiveStorePhone()}
        cashierName={storeSettings.cashierName}
        onCreditPaymentSuccess={(settlement) => {
          setActiveCreditSettlementReceipt(settlement);
          setScanStatusMessage({
            text: `✓ ණය ගෙවීම සටහන් කර රිසිට්පත නිකුත් කරන ලදී (${settlement.receiptNumber})`,
            type: 'success',
          });
        }}
        onSupplierPaymentSuccess={(payment) => {
          setActiveSupplierPaymentReceipt(payment);
          setScanStatusMessage({
            text: `✓ සැපයුම්කරු ගෙවීම සටහන් කර අත්සන් බිල නිකුත් කරන ලදී (${payment.voucherNumber})`,
            type: 'success',
          });
        }}
      />

      {/* ISSUED DEBTOR CREDIT SETTLEMENT RECEIPT FROM POS */}
      {activeCreditSettlementReceipt && (
        <CreditSettlementReceipt
          settlement={activeCreditSettlementReceipt}
          onClose={() => {
            setActiveCreditSettlementReceipt(null);
            focusSearchInput();
          }}
        />
      )}

      {/* ISSUED SUPPLIER PAYMENT VOUCHER WITH SIGNATURES FROM POS */}
      {activeSupplierPaymentReceipt && (
        <SupplierPaymentReceipt
          payment={activeSupplierPaymentReceipt}
          onClose={() => {
            setActiveSupplierPaymentReceipt(null);
            focusSearchInput();
          }}
        />
      )}
    </div>
  );
};
