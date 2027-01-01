import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Item, ItemBatch, ItemCategory, ItemUnit, StoreSettings, RestockBatchItem, Bill } from '../types';
import { saveItems, saveStoreSettings, loadItems, loadBills, getMissingCatalogItems, restoreMissingCatalogItems, deleteItemLocally, generateNextBarcode, getActiveStorePhone, getEffectiveStorePhone, hasLettersInBarcode, removeItemsWithLetterBarcodes, isTestItem, isTestBill, sanitizeConcatenatedBarcode, purgeAllTestBillsAndItems } from '../utils/storage';
import { syncWithServer, deleteItemOnServer, saveItemInstantly, saveAllItemsInstantly, purgeLetterBarcodeItemsFromServer, toggleStoreOnlineStoreOnServer } from '../utils/syncService';
import { formatLKR, decodeBarcode, playScanBeep } from '../utils/barcodeDecoder';
import { addOrUpdateItemBatch, addStockToExistingPrice, addNewPriceWithTwoTierAveraging, getDistinctSellingBatches, getAllDistinctBatches, normalizeItemBatches } from '../utils/batchPricing';
import { BatchManagementModal } from './BatchManagementModal';
import { CameraScannerModal } from './CameraScannerModal';
import { ThermalStockReport } from './ThermalStockReport';
import { BackupRestoreModal } from './BackupRestoreModal';
import { WholesaleStockTab } from './WholesaleStockTab';
import { transliterateSinglishToSinhala } from '../utils/singlishToSinhala';
import { isOfflineStandaloneMode } from '../utils/offlineMode';
import {
  DEFAULT_ITEM_CATEGORIES,
  DEFAULT_ITEM_UNITS,
  DEFAULT_MEASUREMENT_SYMBOLS,
  DIMENSION_UNITS,
  DEFAULT_SIZE_PRESETS,
  UnitOption,
  loadCustomCategories,
  saveCustomCategory,
  loadCustomUnits,
  saveCustomUnit,
  loadCustomSizes,
  saveCustomSize,
  removeCustomSize,
  buildDimensionMeasurementString,
  getGroupedItemCategories,
} from '../utils/catalogOptions';
import {
  Package,
  Search,
  Plus,
  Edit2,
  Trash2,
  Printer,
  Share2,
  AlertTriangle,
  CheckCircle,
  XCircle,
  ArrowUpDown,
  Filter,
  RefreshCw,
  TrendingUp,
  Boxes,
  Scan,
  Camera,
  Scale,
  Sparkles,
  Check,
  Tag,
  Percent,
  DollarSign,
  Layers,
  ArrowRight,
  ListPlus,
  ShoppingCart,
  Save,
  HardDrive,
  FileSpreadsheet,
  History,
  Receipt,
  Truck,
  Lock,
  X,
  ShoppingBag,
  ArrowLeft,
} from 'lucide-react';

interface StockManagementProps {
  items: Item[];
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
  storeSettings: StoreSettings;
  onUpdateStoreSettings?: (updated: StoreSettings) => void;
  onOpenSuppliers?: () => void;
  onOpenOnlineOrders?: () => void;
  pendingOnlineOrdersCount?: number;
  onOpenOnlineStore?: () => void;
  activeStorePhone?: string;
  onBackToPos?: () => void;
  backLabel?: string;
}

export const StockManagement: React.FC<StockManagementProps> = ({
  items,
  setItems,
  storeSettings,
  onUpdateStoreSettings,
  onOpenSuppliers,
  activeStorePhone,
  onBackToPos,
  backLabel,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [filterStockStatus, setFilterStockStatus] = useState<'all' | 'low' | 'out'>('all');
  const [stockTab, setStockTab] = useState<'all' | 'free' | 'wholesale'>('all');
  const isWholesaleTabEnabled = Boolean(storeSettings?.enableWholesaleTab);

  useEffect(() => {
    if (stockTab === 'wholesale' && !isWholesaleTabEnabled) {
      setStockTab('all');
    }
  }, [stockTab, isWholesaleTabEnabled]);

  const wholesaleItemsCount = useMemo(
    () =>
      items.filter(
        (it) =>
          it.wholesaleEnabled === true ||
          (it.wholesaleEnabled !== false &&
            ((Number(it.wholesalePrice) || 0) > 0 ||
              (Array.isArray(it.wholesaleTiers) && it.wholesaleTiers.length > 0)))
      ).length,
    [items]
  );
  
  // Bills & Sales Tracking (විකුණුම් විස්තර ගණනය කිරීම සඳහා)
  const currentPhone = activeStorePhone || getActiveStorePhone();
  const [bills, setBills] = useState<Bill[]>(() => loadBills(currentPhone));

  // Horizontal scroll ref and handler for Stock Table
  const stockTableScrollRef = useRef<HTMLDivElement>(null);
  const scrollStockTable = (direction: 'left' | 'right') => {
    if (stockTableScrollRef.current) {
      stockTableScrollRef.current.scrollBy({
        left: direction === 'left' ? -350 : 350,
        behavior: 'smooth',
      });
    }
  };

  useEffect(() => {
    const reloadAll = (e?: Event) => {
      const targetPhone = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());
      const detailPhone = (e as CustomEvent | undefined)?.detail?.phone;
      if (detailPhone && getEffectiveStorePhone(detailPhone) !== targetPhone) return;
      setBills(loadBills(targetPhone));
      setItems(loadItems(targetPhone));
    };
    window.addEventListener('focus', reloadAll);
    window.addEventListener('sahanya_data_synced', reloadAll);
    window.addEventListener('sahanya_bills_updated', reloadAll);
    window.addEventListener('sahanya_local_data_changed', reloadAll);
    return () => {
      window.removeEventListener('focus', reloadAll);
      window.removeEventListener('sahanya_data_synced', reloadAll);
      window.removeEventListener('sahanya_bills_updated', reloadAll);
      window.removeEventListener('sahanya_local_data_changed', reloadAll);
    };
  }, [activeStorePhone, setItems]);

  // Compute sales statistics per item (විකිණූ මුළු ප්‍රමාණය, විකුණුම් ආදායම, බිල්පත් ගණන)
  const itemSalesStats = useMemo(() => {
    const statsMap: Record<
      string,
      { totalSold: number; totalRevenue: number; billsCount: number; lastSoldDate?: string }
    > = {};
    for (const b of bills) {
      for (const ci of b.items || []) {
        const keyId = ci.item?.id;
        const keyBarcode = ci.item?.barcode;
        const q = Number(ci.quantity) || 0;
        const rev = Number(ci.total) || 0;

        const keys = [keyId, keyBarcode].filter(Boolean) as string[];
        for (const k of keys) {
          if (!statsMap[k]) {
            statsMap[k] = { totalSold: 0, totalRevenue: 0, billsCount: 0, lastSoldDate: b.date };
          }
          statsMap[k].totalSold += q;
          statsMap[k].totalRevenue += rev;
          statsMap[k].billsCount += 1;
          if (!statsMap[k].lastSoldDate || b.date > statsMap[k].lastSoldDate!) {
            statsMap[k].lastSoldDate = b.date;
          }
        }
      }
    }
    return statsMap;
  }, [bills]);

  const totalItemsSoldQty = useMemo(() => {
    return (Object.values(itemSalesStats) as Array<{ totalSold: number; totalRevenue: number }>).reduce(
      (acc, s) => acc + s.totalSold,
      0
    );
  }, [itemSalesStats]);

  const totalSalesRevenueVal = useMemo(() => {
    return (Object.values(itemSalesStats) as Array<{ totalSold: number; totalRevenue: number }>).reduce(
      (acc, s) => acc + s.totalRevenue,
      0
    );
  }, [itemSalesStats]);

  // Missing Catalog Items Detection (පැරණි නාමාවලි තොග අස්ථානගත වීම හඳුනාගැනීම)
  const missingCatalogItems = useMemo(() => {
    return getMissingCatalogItems(items);
  }, [items]);

  const handleRestoreMissingCatalog = async () => {
    const activePhone = currentPhone;
    const res = restoreMissingCatalogItems(items, activePhone);
    if (res.addedItems.length > 0) {
      setItems(res.updated);
      playScanBeep('success');
      setScanMessage({
        type: 'info',
        text: `⏳ පැරණි නාමාවලියේ අස්ථානගත වූ භාණ්ඩ ${res.addedItems.length}ක් සේවාදායකයට ස්ථිරව සුරකිමින් පවතී...`,
      });

      try {
        // 1. Instantly save all items directly to server database
        await saveAllItemsInstantly(res.updated, activePhone);

        // 2. Run full sync to broadcast to all connected devices with this store phone
        const syncRes = await syncWithServer(activePhone);
        if (syncRes.success) {
          setScanMessage({
            type: 'success',
            text: `✅ පැරණි නාමාවලිය සාර්ථකව ප්‍රතිසාධනය කර මෙම දුරකථන අංකයට අයත් සියලුම Device වලට Auto-Sync කරන ලදී! (${res.updated.length} Items)`,
          });
        } else {
          setScanMessage({
            type: 'success',
            text: `✅ පැරණි නාමාවලියේ අස්ථානගත වූ භාණ්ඩ ${res.addedItems.length}ක් සාර්ථකව ප්‍රතිසාධනය කර සුරකින ලදී!`,
          });
        }
      } catch {
        setScanMessage({
          type: 'success',
          text: `✅ පැරණි නාමාවලියේ අස්ථානගත වූ භාණ්ඩ ${res.addedItems.length}ක් සාර්ථකව ප්‍රතිසාධනය විය!`,
        });
      }
    }
  };

  // Detection of invalid items where barcode contains letters or test items
  const itemsWithInvalidBarcodesOrTest = useMemo(() => {
    return items.filter((i) => hasLettersInBarcode(i.barcode) || isTestItem(i));
  }, [items]);

  const handlePurgeLetterBarcodeItems = async () => {
    const activePhone = currentPhone;
    const { updated, removedItems } = removeItemsWithLetterBarcodes(items, activePhone);
    const cleanItems = updated.filter((i) => !isTestItem(i));
    if (removedItems.length > 0 || cleanItems.length !== items.length) {
      setItems(cleanItems);
      saveItems(cleanItems, activePhone);
      playScanBeep('success');
      setScanMessage({
        type: 'info',
        text: `⏳ වලංගු නොවන හෝ ටෙස්ට් භාණ්ඩ තොගයෙන් ඉවත් කර සේවාදායකයට සුරකිමින් පවතී...`,
      });

      try {
        await saveAllItemsInstantly(cleanItems, activePhone);
        await purgeLetterBarcodeItemsFromServer(activePhone);
        await syncWithServer(activePhone);

        setScanMessage({
          type: 'success',
          text: `✅ වලංගු නොවන හෝ ටෙස්ට් භාණ්ඩ සාර්ථකව තොගයෙන් ඉවත් කරන ලදී!`,
        });
      } catch {
        setScanMessage({
          type: 'success',
          text: `✅ වලංගු නොවන හෝ ටෙස්ට් භාණ්ඩ තොගයෙන් ඉවත් කරන ලදී!`,
        });
      }
    }
  };

  // Run automatic cleanup if any letter barcodes or test items exist in inventory
  useEffect(() => {
    if (itemsWithInvalidBarcodesOrTest.length > 0) {
      handlePurgeLetterBarcodeItems();
    }
  }, [itemsWithInvalidBarcodesOrTest.length]);

  // Barcode Scanning for Stock State
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [scanMessage, setScanMessage] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Staged Restock Batch List (ස්කෑන් කර ලැයිස්තුවට එකතු කර පසුව තොගයට එකතු කිරීමේ පහසුකම)
  const [restockBatch, setRestockBatch] = useState<RestockBatchItem[]>([]);
  const [highlightedBatchId, setHighlightedBatchId] = useState<string | null>(null);

  // Thermal Stock Report & Backup Modals
  const [isThermalStockReportOpen, setIsThermalStockReportOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);

  // Edit / Add Modal
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalNotice, setAddModalNotice] = useState<string>('');
  const isOfflineStandalone = isOfflineStandaloneMode();
  const [alsoEnableStoreForOnline, setAlsoEnableStoreForOnline] = useState(() => !isOfflineStandalone && storeSettings.enableOnlineStore === false);
  const [togglingOnlineStore, setTogglingOnlineStore] = useState(false);

  const { eligibleOnlineCount } = useMemo(() => {
    const valid = items.filter((it) => it && !isTestItem(it) && !hasLettersInBarcode(it.barcode));
    const eligible = valid.filter((it) => {
      if (it.onlineAvailable === false) return false;
      let qty = Number(it.stockQuantity) || 0;
      let price = Number(it.sellingPrice) || 0;
      let wholesale = Number(it.wholesalePrice) || 0;
      if (Array.isArray(it.batches) && it.batches.length > 0) {
        if (qty <= 0) {
          qty = it.batches.reduce((s, b) => s + (Number(b?.quantity) || 0) + (Number(b?.freeQuantity) || 0), 0);
        }
        if (price <= 0) {
          const activeBatch =
            it.batches.find((b) => Number(b?.sellingPrice) > 0 && ((Number(b?.quantity) || 0) + (Number(b?.freeQuantity) || 0)) > 0) ||
            it.batches.find((b) => Number(b?.sellingPrice) > 0);
          if (activeBatch) price = Number(activeBatch.sellingPrice) || 0;
        }
        if (wholesale <= 0) {
          const activeWholesaleBatch =
            it.batches.find((b) => Number(b?.wholesalePrice) > 0 && ((Number(b?.quantity) || 0) + (Number(b?.freeQuantity) || 0)) > 0) ||
            it.batches.find((b) => Number(b?.wholesalePrice) > 0);
          if (activeWholesaleBatch) wholesale = Number(activeWholesaleBatch.wholesalePrice) || 0;
        }
      }
      return qty > 0 && (price > 0 || wholesale > 0);
    }).length;
    return {
      eligibleOnlineCount: eligible,
    };
  }, [items]);

  const handleToggleOnlineStore = async (enableNext?: boolean) => {
    if (togglingOnlineStore) return;
    setTogglingOnlineStore(true);
    try {
      const targetPhone = activeStorePhone || getActiveStorePhone();
      const next = typeof enableNext === 'boolean' ? enableNext : !(storeSettings.enableOnlineStore !== false);
      const updatedSettings: StoreSettings = {
        ...storeSettings,
        enableOnlineStore: next,
        onlineStoreUpdatedAt: new Date().toISOString(),
      };
      saveStoreSettings(updatedSettings, targetPhone);
      if (onUpdateStoreSettings) {
        onUpdateStoreSettings(updatedSettings);
      }
      const res = await toggleStoreOnlineStoreOnServer(next, targetPhone, updatedSettings, items);
      if (!res.success) {
        setScanMessage({
          type: 'error',
          text: '⚠️ සර්වර් වෙත යාවත්කාලීන කිරීමේදී ගැටලුවක් ඇති විය. අන්තර්ජාල සම්බන්ධතාවය පරීක්ෂා කර නැවත උත්සාහ කරන්න.',
        });
        return;
      }
      playScanBeep('success');
      setScanMessage(null);
    } finally {
      setTogglingOnlineStore(false);
    }
  };

  // Requirement 6: Add stock to existing price ("පවතින මිලට තොගයක් එකතු කරන්න")
  const [addStockExistingPriceQty, setAddStockExistingPriceQty] = useState<string>('');
  const [addStockExistingPriceFreeQty, setAddStockExistingPriceFreeQty] = useState<string>('');

  // Requirements 1 & 3: New stock quantity entered when price differs in Edit Item modal
  const [newPriceReceivedQty, setNewPriceReceivedQty] = useState<string>('');
  const [newPriceReceivedFreeQty, setNewPriceReceivedFreeQty] = useState<string>('');

  // Compact Quick Restock Card state (තොග එකතු කිරීමේ නව කුඩා කාඩ්පත)
  const [quickRestockItem, setQuickRestockItem] = useState<Item | null>(null);
  const [quickRestockInputs, setQuickRestockInputs] = useState<
    Record<string, { addedQty: string; freeQty: string }>
  >({});
  const [quickRestockOnlineAvailable, setQuickRestockOnlineAvailable] = useState<boolean>(true);

  // Single Restock Modal (Optional quick popup)
  const [restockModalItem, setRestockModalItem] = useState<Item | null>(null);
  const [restockAmount, setRestockAmount] = useState<string>('10');
  const [restockFreeAmount, setRestockFreeAmount] = useState<string>('0');
  const [updatePricesInRestock, setUpdatePricesInRestock] = useState(false);
  const [restockBuyingPrice, setRestockBuyingPrice] = useState<number>(0);
  const [restockSellingPrice, setRestockSellingPrice] = useState<number>(0);
  const [restockWholesalePrice, setRestockWholesalePrice] = useState<number>(0);
  const [restockMaxDiscountAmount, setRestockMaxDiscountAmount] = useState<number>(0);
  const [restockMaxDiscountPercent, setRestockMaxDiscountPercent] = useState<number>(0);

  // Price Batch Management Modal
  const [managingBatchesItem, setManagingBatchesItem] = useState<Item | null>(null);
  const [newBatchName, setNewBatchName] = useState<string>('');
  const [newBatchBuyPrice, setNewBatchBuyPrice] = useState<number | ''>('');
  const [newBatchSellPrice, setNewBatchSellPrice] = useState<number | ''>('');
  const [newBatchQty, setNewBatchQty] = useState<number | ''>('');
  const [newBatchFreeQty, setNewBatchFreeQty] = useState<number | ''>('');

  // Old and New Price entry state when creating a new item (පැරණි තොග මිල හා නව තොග මිල එකතු කිරීම)
  const [hasOldAndNewBatchesInAdd, setHasOldAndNewBatchesInAdd] = useState(false);
  const [addOldBatchSellingPrice, setAddOldBatchSellingPrice] = useState<number | ''>('');
  const [addOldBatchBuyingPrice, setAddOldBatchBuyingPrice] = useState<number | ''>('');
  const [addOldBatchWholesalePrice, setAddOldBatchWholesalePrice] = useState<number | ''>('');
  const [addOldBatchQty, setAddOldBatchQty] = useState<number | ''>('');
  const [addOldBatchFreeQty, setAddOldBatchFreeQty] = useState<number | ''>('');
  const [addNewBatchSellingPrice, setAddNewBatchSellingPrice] = useState<number | ''>('');
  const [addNewBatchBuyingPrice, setAddNewBatchBuyingPrice] = useState<number | ''>('');
  const [addNewBatchWholesalePrice, setAddNewBatchWholesalePrice] = useState<number | ''>('');
  const [addNewBatchQty, setAddNewBatchQty] = useState<number | ''>('');
  const [addNewBatchFreeQty, setAddNewBatchFreeQty] = useState<number | ''>('');

  // Form state for Add/Edit
  const [formData, setFormData] = useState<Partial<Item>>({
    barcode: '',
    nameSinhala: '',
    nameEnglish: '',
    category: 'Meat & Poultry',
    unit: 'kg',
    isWeighed: true,
    buyingPrice: 0,
    sellingPrice: 0,
    wholesalePrice: 0,
    maxDiscountAmount: 0,
    maxDiscountPercent: 0,
    stockQuantity: 0,
    freeQuantity: 0,
    minStockAlert: 5,
    onlineAvailable: true,
  });

  // Real-time Singlish (English keyboard) -> Sinhala typing for Sinhala Item Name
  const [autoSinhalaTyping, setAutoSinhalaTyping] = useState(true);

  const handleSinhalaNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const rawValue = inputEl.value;
    if (!autoSinhalaTyping || !/[A-Za-z]/.test(rawValue)) {
      setFormData((prev) => ({ ...prev, nameSinhala: rawValue }));
      return;
    }
    const caret = inputEl.selectionEnd ?? rawValue.length;
    const left = rawValue.slice(0, caret);
    const right = rawValue.slice(caret);
    const convertedLeft = /[A-Za-z]/.test(left) ? transliterateSinglishToSinhala(left) : left;
    const convertedRight = /[A-Za-z]/.test(right) ? transliterateSinglishToSinhala(right) : right;
    const nextValue = convertedLeft + convertedRight;
    const nextCaret = convertedLeft.length;
    setFormData((prev) => ({ ...prev, nameSinhala: nextValue }));
    requestAnimationFrame(() => {
      if (document.activeElement === inputEl) {
        try {
          inputEl.setSelectionRange(nextCaret, nextCaret);
        } catch {
          // ignore selection restoration errors
        }
      }
    });
  };

  const [customCategories, setCustomCategories] = useState<string[]>(() =>
    loadCustomCategories(currentPhone)
  );
  const [customUnits, setCustomUnits] = useState<UnitOption[]>(() =>
    loadCustomUnits(currentPhone)
  );
  const [customSizes, setCustomSizes] = useState<string[]>(() =>
    loadCustomSizes(currentPhone)
  );

  useEffect(() => {
    setCustomCategories(loadCustomCategories(currentPhone));
    setCustomUnits(loadCustomUnits(currentPhone));
    setCustomSizes(loadCustomSizes(currentPhone));
  }, [currentPhone]);

  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [isAddingUnit, setIsAddingUnit] = useState(false);
  const [newUnitCodeInput, setNewUnitCodeInput] = useState('');
  const [newUnitLabelInput, setNewUnitLabelInput] = useState('');
  const [isAddingSize, setIsAddingSize] = useState(false);
  const [newSizeInput, setNewSizeInput] = useState('');

  const [dimLength, setDimLength] = useState('');
  const [dimWidth, setDimWidth] = useState('');
  const [dimHeight, setDimHeight] = useState('');
  const [dimUnit, setDimUnit] = useState<string>('m');

  useEffect(() => {
    setDimLength('');
    setDimWidth('');
    setDimHeight('');
    setIsAddingCategory(false);
    setNewCategoryInput('');
    setIsAddingUnit(false);
    setNewUnitCodeInput('');
    setNewUnitLabelInput('');
    setIsAddingSize(false);
    setNewSizeInput('');
  }, [editingItem?.id, isAddModalOpen]);

  const applyNetWeightUnitSymbol = (symbol: string) => {
    setFormData((prev) => {
      const current = String(prev.netWeightVolume || '').trim();
      const base = current.replace(/\s*(sq\.?\s*ft|kg|ml|cm|mm|ft|in|g|l|m)$/i, '').trim();
      const next = base ? `${base}${symbol}` : symbol;
      return { ...prev, netWeightVolume: next };
    });
  };

  const applyDimensionFields = (nextL: string, nextW: string, nextH: string, nextU: string) => {
    setDimLength(nextL);
    setDimWidth(nextW);
    setDimHeight(nextH);
    setDimUnit(nextU);
    const built = buildDimensionMeasurementString(nextL, nextW, nextH, nextU);
    if (built) {
      setFormData((prev) => ({ ...prev, netWeightVolume: built }));
    }
  };

  const handleCreateCustomCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) return;
    const updated = saveCustomCategory(trimmed, currentPhone);
    setCustomCategories(updated);
    setFormData((prev) => ({ ...prev, category: trimmed }));
    setNewCategoryInput('');
    setIsAddingCategory(false);
  };

  const handleCreateCustomUnit = () => {
    const trimmedCode = newUnitCodeInput.trim();
    if (!trimmedCode) return;
    const { units: updated, addedValue } = saveCustomUnit(
      trimmedCode,
      newUnitLabelInput.trim(),
      currentPhone
    );
    setCustomUnits(updated);
    if (addedValue) {
      const isWeightUnit =
        addedValue.toLowerCase() === 'kg' || addedValue.toLowerCase() === 'g';
      setFormData((prev) => ({
        ...prev,
        unit: addedValue as ItemUnit,
        isWeighed: isWeightUnit,
      }));
    }
    setNewUnitCodeInput('');
    setNewUnitLabelInput('');
    setIsAddingUnit(false);
  };

  const handleCreateCustomSize = () => {
    const trimmed = newSizeInput.trim();
    if (!trimmed) return;
    const updated = saveCustomSize(trimmed, currentPhone);
    setCustomSizes(updated);
    setFormData((prev) => ({ ...prev, netWeightVolume: trimmed }));
    setNewSizeInput('');
    setIsAddingSize(false);
  };

  const handleDeleteCustomSize = (sizeVal: string) => {
    const updated = removeCustomSize(sizeVal, currentPhone);
    setCustomSizes(updated);
  };

  const categories = useMemo<ItemCategory[]>(() => {
    const seen = new Set<string>();
    const list: ItemCategory[] = [];
    const pushUnique = (val: string) => {
      const clean = String(val || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    DEFAULT_ITEM_CATEGORIES.forEach(pushUnique);
    customCategories.forEach(pushUnique);
    items.forEach((it) => pushUnique(it.category));
    return list;
  }, [customCategories, items]);

  const groupedCategories = useMemo(
    () => getGroupedItemCategories(categories),
    [categories]
  );

  const [categoryGroupFilter, setCategoryGroupFilter] = useState<string>('all');

  const filteredCategoryGroups = useMemo(
    () =>
      categoryGroupFilter === 'all'
        ? groupedCategories
        : groupedCategories.filter((g) => g.id === categoryGroupFilter),
    [groupedCategories, categoryGroupFilter]
  );

  const unitOptions = useMemo<UnitOption[]>(() => {
    const seen = new Set<string>();
    const list: UnitOption[] = [];
    const pushOption = (opt: UnitOption) => {
      const val = String(opt.value || '').trim();
      if (!val) return;
      const key = val.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ value: val, label: opt.label || val });
    };
    DEFAULT_ITEM_UNITS.forEach(pushOption);
    customUnits.forEach(pushOption);
    items.forEach((it) => {
      if (it.unit) pushOption({ value: it.unit, label: it.unit });
    });
    return list;
  }, [customUnits, items]);

  const sizePresets = useMemo<string[]>(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    [...DEFAULT_SIZE_PRESETS, ...customSizes].forEach((s) => {
      const clean = String(s || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    });
    return list;
  }, [customSizes]);

  // Global Hardware Barcode Gun Key Listener (Fast scanner wedge support for PC)
  useEffect(() => {
    let charBuffer = '';
    let lastKeyTime = Date.now();
    let charTimes: number[] = [];
    let activeInputBeforeScan: HTMLInputElement | HTMLTextAreaElement | null = null;
    let inputPreScanVal = '';

    const handleGlobalScanKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when camera scanner is active
      if (isCameraOpen) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      const currentTime = Date.now();
      const timeDiff = currentTime - lastKeyTime;
      lastKeyTime = currentTime;

      if (timeDiff > 260) {
        charBuffer = '';
        charTimes = [];
        if (isInput) {
          activeInputBeforeScan = target as (HTMLInputElement | HTMLTextAreaElement);
          inputPreScanVal = (target as HTMLInputElement).value || '';
        } else {
          activeInputBeforeScan = null;
          inputPreScanVal = '';
        }
      }

      // If scanner is rapidly sending characters, prevent barcode digits from leaking into focused inputs!
      if (charTimes.length >= 2 && isInput) {
        const avgRecent = (currentTime - charTimes[0]) / charTimes.length;
        if (avgRecent < 75) {
          e.preventDefault();
          e.stopPropagation();
        }
      }

      if (e.key === 'Enter') {
        const trimmed = charBuffer.trim();
        const avgInterval =
          charTimes.length > 1
            ? (charTimes[charTimes.length - 1] - charTimes[0]) / (charTimes.length - 1)
            : 999;
        // Hardware barcode scanners send keystrokes rapidly (< 90ms average interval)
        const isRapidScan = charTimes.length >= 3 && avgInterval < 90;

        if (trimmed.length >= 2 && (isRapidScan || !isInput)) {
          e.preventDefault();
          e.stopPropagation();

          // If an input was typed into by the scanner, restore its pre-scan value!
          if (activeInputBeforeScan && isInput) {
            activeInputBeforeScan.value = inputPreScanVal;
            activeInputBeforeScan.dispatchEvent(new Event('input', { bubbles: true }));
            activeInputBeforeScan.dispatchEvent(new Event('change', { bubbles: true }));
            activeInputBeforeScan.blur();
          }

          // If Add/Edit Item modal is currently open:
          if (isAddModalOpen || editingItem) {
            // Strictly accept digits only of ANY length (no letters):
            const digitsOnly = trimmed.replace(/\D/g, '');
            if (digitsOnly.length > 0 && digitsOnly === trimmed) {
              setFormData((prev) => ({ ...prev, barcode: digitsOnly }));
              playScanBeep('success');
              setScanMessage({
                type: 'success',
                text: `✓ බාර්කෝඩ් අංකය [${digitsOnly}] (${digitsOnly.length} digits) සාර්ථකව ඇතුළත් විය.`,
              });
            } else {
              playScanBeep('error');
              setScanMessage({
                type: 'error',
                text: `❌ වලංගු නොවන බාර්කෝඩ් අංකයකි (${trimmed})! බාර්කෝඩ් සඳහා අකුරු (Letters) ඇතුළත් කළ නොහැක. ඕනෑම ප්‍රමාණයක ඉලක්කම් (Digits පමණක්) භාවිත කරන්න.`,
              });
            }
            charBuffer = '';
            charTimes = [];
            return;
          }

          if (restockModalItem || quickRestockItem || managingBatchesItem) {
            charBuffer = '';
            charTimes = [];
            return;
          }

          handleProcessBarcode(trimmed);
          charBuffer = '';
          charTimes = [];
          return;
        }
        charBuffer = '';
        charTimes = [];
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        charBuffer += e.key;
        charTimes.push(currentTime);
      }
    };

    window.addEventListener('keydown', handleGlobalScanKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleGlobalScanKeyDown, { capture: true });
    };
  }, [items, isAddModalOpen, editingItem, isCameraOpen, restockModalItem, quickRestockItem, managingBatchesItem]);

  // Add an item directly to the staged Restock Batch
  const addItemToRestockBatch = (
    itemObj: Item,
    quantityToAdd: number,
    isNew: boolean = false,
    buyingPrice?: number,
    sellingPrice?: number,
    scannedCode?: string,
    maxDiscountAmount?: number,
    maxDiscountPercent?: number,
    freeQuantityToAdd: number = 0,
    wholesalePrice?: number
  ) => {
    setRestockBatch((prev) => {
      const existingIdx = prev.findIndex((b) => {
        if (itemObj.barcode && b.item.barcode && b.item.barcode.trim() === itemObj.barcode.trim()) {
          return true;
        }
        if (itemObj.id && b.item.id && b.item.id === itemObj.id) {
          return true;
        }
        return false;
      });

      let targetId = '';

      if (existingIdx >= 0) {
        const copy = [...prev];
        const current = copy[existingIdx];
        targetId = current.id;
        const updatedItem = {
          ...current,
          quantityToAdd: current.quantityToAdd + quantityToAdd,
          freeQuantityToAdd: (current.freeQuantityToAdd || 0) + freeQuantityToAdd,
          buyingPrice: buyingPrice !== undefined && buyingPrice > 0 ? buyingPrice : current.buyingPrice,
          sellingPrice: sellingPrice !== undefined && sellingPrice > 0 ? sellingPrice : current.sellingPrice,
          wholesalePrice: wholesalePrice !== undefined && wholesalePrice > 0 ? wholesalePrice : current.wholesalePrice,
          maxDiscountAmount: maxDiscountAmount !== undefined ? maxDiscountAmount : current.maxDiscountAmount,
          maxDiscountPercent: maxDiscountPercent !== undefined ? maxDiscountPercent : current.maxDiscountPercent,
        };
        // Move recently scanned item to the top
        copy.splice(existingIdx, 1);
        setHighlightedBatchId(targetId);
        setTimeout(() => setHighlightedBatchId(null), 1800);
        return [updatedItem, ...copy];
      } else {
        targetId = 'batch-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
        const newBatchItem: RestockBatchItem = {
          id: targetId,
          isNewItem: isNew,
          item: itemObj,
          quantityToAdd: quantityToAdd,
          freeQuantityToAdd: freeQuantityToAdd,
          buyingPrice: buyingPrice !== undefined && buyingPrice > 0 ? buyingPrice : itemObj.buyingPrice,
          sellingPrice: sellingPrice !== undefined && sellingPrice > 0 ? sellingPrice : itemObj.sellingPrice,
          wholesalePrice: wholesalePrice !== undefined && wholesalePrice > 0 ? wholesalePrice : itemObj.wholesalePrice,
          maxDiscountAmount: maxDiscountAmount !== undefined ? maxDiscountAmount : itemObj.maxDiscountAmount,
          maxDiscountPercent: maxDiscountPercent !== undefined ? maxDiscountPercent : itemObj.maxDiscountPercent,
          scannedCode: scannedCode,
        };
        setHighlightedBatchId(targetId);
        setTimeout(() => setHighlightedBatchId(null), 1800);
        return [newBatchItem, ...prev];
      }
    });
  };

  // Update a single field in a batch item
  const handleUpdateBatchItem = (batchId: string, updates: Partial<RestockBatchItem>) => {
    setRestockBatch((prev) =>
      prev.map((b) => (b.id === batchId ? { ...b, ...updates } : b))
    );
  };

  // Remove single item from batch
  const handleRemoveFromBatch = (batchId: string) => {
    setRestockBatch((prev) => prev.filter((b) => b.id !== batchId));
  };

  // Clear entire batch
  const handleClearBatch = () => {
    if (restockBatch.length === 0) return;
    if (window.confirm('ඔබට තොග ලැබීම් ලැයිස්තුව (Restock Batch) හිස් කිරීමට අවශ්‍යද?')) {
      setRestockBatch([]);
      setScanMessage({
        type: 'info',
        text: '🗑️ තොග ලැබීම් ලැයිස්තුව හිස් කරන ලදී.',
      });
    }
  };

  // Save ALL items in Restock Batch to main Inventory Database
  const handleCommitRestockBatch = (enableOnlineToo = false) => {
    if (restockBatch.length === 0) {
      alert('කරුණාකර පළමුව තොග එකතු කිරීමේ ලැයිස්තුවට භාණ්ඩ ස්කෑන් කර හෝ ඇතුළත් කරගන්න.');
      return;
    }

    // Filter out any items in batch that have letter barcodes
    const invalidBatchItems = restockBatch.filter((b) => hasLettersInBarcode(b.item.barcode));
    if (invalidBatchItems.length > 0) {
      alert(`❌ තොග එකතු කිරීමේදී බාර්කෝඩ් අංකය වෙනුවට අකුරු සහිත භාණ්ඩ (${invalidBatchItems.length}) හඳුනාගන්නා ලදී! එම භාණ්ඩ තොගයෙන් ඉවත් කරන ලදී.`);
      setRestockBatch((prev) => prev.filter((b) => !hasLettersInBarcode(b.item.barcode)));
      return;
    }

    let updatedInventory = [...items];
    let newItemsCount = 0;
    let restockedCount = 0;

    restockBatch.forEach((batchItem) => {
      const existingIndex = updatedInventory.findIndex(
        (i) =>
          (Boolean(batchItem.item.barcode) && i.barcode === batchItem.item.barcode) ||
          (Boolean(batchItem.item.id) && i.id === batchItem.item.id)
      );

      const freeToAdd = Number(batchItem.freeQuantityToAdd) || 0;

      if (existingIndex >= 0) {
        // Update existing item with batch tracking (පැරණි හා නව තොග කාණ්ඩ)
        const existing = updatedInventory[existingIndex];
        const effectiveBuy = batchItem.buyingPrice > 0 ? batchItem.buyingPrice : existing.buyingPrice;
        const effectiveSell = batchItem.sellingPrice > 0 ? batchItem.sellingPrice : existing.sellingPrice;
        const effectiveWholesale = (batchItem.wholesalePrice && batchItem.wholesalePrice > 0) ? batchItem.wholesalePrice : existing.wholesalePrice;

        const batchUpdated = addOrUpdateItemBatch(
          existing,
          batchItem.quantityToAdd,
          effectiveBuy,
          effectiveSell,
          freeToAdd,
          effectiveWholesale,
          batchItem.maxDiscountAmount,
          batchItem.maxDiscountPercent
        );
        updatedInventory[existingIndex] = enableOnlineToo
          ? { ...batchUpdated, onlineAvailable: true }
          : batchUpdated;
        restockedCount++;
      } else {
        // Add new item to inventory with sequential item number and initial batch
        const nextItemNum =
          (batchItem.item.itemNumber && batchItem.item.itemNumber > 0)
            ? batchItem.item.itemNumber
            : (updatedInventory.reduce((max, i) => Math.max(max, i.itemNumber || 0), 0) + 1);

        const brandNewItem: Item = {
          ...batchItem.item,
          id: batchItem.item.id || 'item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
          itemNumber: nextItemNum,
          stockQuantity: batchItem.quantityToAdd + freeToAdd,
          freeQuantity: freeToAdd,
          totalFreeReceived: freeToAdd,
          buyingPrice: batchItem.buyingPrice,
          sellingPrice: batchItem.sellingPrice,
          wholesalePrice: batchItem.wholesalePrice || batchItem.item.wholesalePrice,
          batches: [{
            id: 'batch-' + Date.now(),
            batchName: 'පැරණි තොගය',
            createdAt: new Date().toISOString(),
            buyingPrice: batchItem.buyingPrice,
            sellingPrice: batchItem.sellingPrice,
            wholesalePrice: batchItem.wholesalePrice || batchItem.item.wholesalePrice,
            quantity: batchItem.quantityToAdd + freeToAdd,
            freeQuantity: freeToAdd,
          }],
          maxDiscountAmount: batchItem.maxDiscountAmount ?? batchItem.item.maxDiscountAmount ?? 0,
          maxDiscountPercent: batchItem.maxDiscountPercent ?? batchItem.item.maxDiscountPercent ?? 0,
          onlineAvailable: enableOnlineToo ? true : batchItem.item.onlineAvailable !== false,
          updatedAt: new Date().toISOString(),
        };
        updatedInventory = [brandNewItem, ...updatedInventory];
        newItemsCount++;
      }
    });

    const shouldActivateStore = enableOnlineToo && storeSettings.enableOnlineStore === false;
    const activatedSettings: StoreSettings | null = shouldActivateStore
      ? {
          ...storeSettings,
          enableOnlineStore: true,
          onlineStoreUpdatedAt: new Date().toISOString(),
        }
      : null;

    if (activatedSettings) {
      saveStoreSettings(activatedSettings, currentPhone);
      if (onUpdateStoreSettings) onUpdateStoreSettings(activatedSettings);
    }

    const saved = saveItems(updatedInventory, currentPhone);
    setItems(saved);
    playScanBeep('success');
    saveAllItemsInstantly(saved, currentPhone)
      .then(async () => {
        if (activatedSettings) {
          await toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, saved);
        } else {
          await syncWithServer(currentPhone);
        }
      })
      .catch(() => {
        if (activatedSettings) {
          toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, saved).catch(() => {});
        } else {
          syncWithServer(currentPhone).catch(() => {});
        }
      });

    const totalBatchCount = restockBatch.length;
    setRestockBatch([]);
    setScanMessage({
      type: 'success',
      text: activatedSettings
        ? `🎉 සාර්ථකයි! භාණ්ඩ වර්ග ${totalBatchCount} ක් තොගයට එක් කර, ආයතනය Online Store වෙතද සක්‍රීය කෙරිණි!`
        : `🎉 සාර්ථකයි! භාණ්ඩ වර්ග ${totalBatchCount} ක් (නව භාණ්ඩ ${newItemsCount} ක් සහ පවතින තොග ${restockedCount} ක්) ගබඩා තොගයට සාර්ථකව ඇතුළත් විය!`,
    });
  };

  // Handle scanned or entered barcode for Stock operations
  const handleProcessBarcode = (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;

    // Check if barcode contains letters (English or Sinhala)
    if (hasLettersInBarcode(trimmed)) {
      playScanBeep('error');
      setScanMessage({
        type: 'error',
        text: `❌ බාර්කෝඩ් අංකය වෙනුවට අකුරු (${trimmed}) ඇතුළත් කළ නොහැක! බාර්කෝඩ් සඳහා ඉලක්කම් පමණක් භාවිත කරන්න.`,
      });
      return;
    }

    // Check if barcode matches existing item (or scale barcode for existing item)
    const result = decodeBarcode(trimmed, items);

    if (result.matchedItem) {
      // Existing item found -> Open "තොග හා මිල කළමනාකරණය" (Price & Stock Management Modal) directly
      playScanBeep('success');
      const item = result.matchedItem;
      setManagingBatchesItem(item);
      setScanMessage({
        type: 'success',
        text: `⚡ #${item.itemNumber || 1} "${item.nameSinhala}" හඳුනාගැනිණි! තොග හා මිල කළමනාකරණය විවෘත විය.`,
      });
      return;
    } else {
      // Item NOT found in inventory (නව භාණ්ඩය) -> Accept purely numeric barcodes of ANY length (no letters allowed):
      const digitsOnly = trimmed.replace(/\D/g, '');
      if (digitsOnly.length === 0 || digitsOnly !== trimmed) {
        playScanBeep('error');
        setScanMessage({
          type: 'error',
          text: `❌ වලංගු නොවන බාර්කෝඩ් අංකයකි (${trimmed})! බාර්කෝඩ් සඳහා අකුරු (Letters) භාවිතා කළ නොහැක. ඕනෑම ප්‍රමාණයක ඉලක්කම් (Digits පමණක්) භාවිත කරන්න.`,
        });
        return;
      }

      playScanBeep('success');

      // Check if it is a genuine in-store weighing scale barcode (13-digit with GS1 variable measure prefix 20-29 or 02)
      let initialBarcode = digitsOnly;
      let initialQty = 1;
      let initialUnit: ItemUnit = 'pcs';
      let isWeighed = false;

      if (digitsOnly.length === 13 && /^(2[0-9]|02)/.test(digitsOnly)) {
        const base8 = digitsOnly.substring(0, 8);
        const weightGrams = parseInt(digitsOnly.substring(8), 10);
        if (!isNaN(weightGrams) && weightGrams > 0) {
          initialBarcode = base8;
          initialQty = weightGrams / 1000;
          initialUnit = 'kg';
          isWeighed = true;
        }
      }

      const nextNum = items.length + 1;
      setFormData({
        itemNumber: nextNum,
        barcode: initialBarcode,
        nameSinhala: '',
        nameEnglish: '',
        netWeightVolume: '',
        category: isWeighed ? 'Meat & Poultry' : 'Groceries & Other',
        unit: initialUnit,
        isWeighed: isWeighed,
        buyingPrice: 0,
        sellingPrice: 0,
        maxDiscountAmount: 0,
        maxDiscountPercent: 0,
        stockQuantity: initialQty,
        minStockAlert: 5,
        onlineAvailable: true,
      });

      setAddModalNotice(
        `✨ තොගයේ නොමැති නව බාර්කෝඩ් අංකයක් හඳුනාගැනිණි (${initialBarcode})! නව භාණ්ඩයේ විස්තර පුරවා තොගයට එක්කරන්න.`
      );
      setEditingItem(null);
      setAlsoEnableStoreForOnline(storeSettings.enableOnlineStore === false);
      setHasOldAndNewBatchesInAdd(false);
      setAddOldBatchSellingPrice('');
      setAddOldBatchBuyingPrice('');
      setAddOldBatchQty('');
      setAddNewBatchSellingPrice('');
      setAddNewBatchBuyingPrice('');
      setAddNewBatchQty('');
      setIsAddModalOpen(true);
      setScanMessage({
        type: 'info',
        text: `🆕 නව භාණ්ඩයක්! බාර්කෝඩ් අංකය [${initialBarcode}] ඇතුළත් විය. විස්තර පුරවා තොගයට එක් කරන්න.`,
      });
    }
  };

  // Filter items
  const filteredItems = items.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      item.barcode.toLowerCase().includes(q) ||
      item.nameSinhala.toLowerCase().includes(q) ||
      item.nameEnglish.toLowerCase().includes(q) ||
      (item.itemNumber !== undefined && (
        String(item.itemNumber) === q ||
        `#${item.itemNumber}` === q ||
        String(item.itemNumber).startsWith(q)
      ));

    const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;

    const matchesStatus =
      filterStockStatus === 'all' ||
      (filterStockStatus === 'low' && item.stockQuantity > 0 && item.stockQuantity <= item.minStockAlert) ||
      (filterStockStatus === 'out' && item.stockQuantity <= 0);

    return matchesSearch && matchesCategory && matchesStatus;
  });

  const getRemainingFreeQty = (item: Item): number => {
    const rawFree =
      item.freeQuantity !== undefined
        ? Math.max(0, Number(item.freeQuantity) || 0)
        : Array.isArray(item.batches)
        ? item.batches.reduce((s, b) => s + Math.max(0, Number(b?.freeQuantity) || 0), 0)
        : 0;
    return Math.min(Math.max(0, Number(item.stockQuantity) || 0), rawFree);
  };

  // Items that currently have remaining free-issue stock
  const allFreeStockItems = items.filter((item) => getRemainingFreeQty(item) > 0);
  const filteredFreeItems = filteredItems.filter((item) => getRemainingFreeQty(item) > 0);

  // Stock Summary Metrics
  const totalStockItemsCount = items.length;
  const totalStockValuationSelling = items.reduce((acc, i) => acc + i.stockQuantity * i.sellingPrice, 0);
  const totalStockValuationCost = items.reduce((acc, i) => {
    const freeQty = getRemainingFreeQty(i);
    const paidQty = Math.max(0, i.stockQuantity - freeQty);
    return acc + paidQty * i.buyingPrice;
  }, 0);
  const totalFreeStockQty = items.reduce((acc, i) => acc + getRemainingFreeQty(i), 0);
  const totalFreeStockProfitValue = items.reduce((acc, i) => {
    const freeQty = getRemainingFreeQty(i);
    return acc + freeQty * i.sellingPrice;
  }, 0);
  const lowStockCount = items.filter((i) => i.stockQuantity > 0 && i.stockQuantity <= i.minStockAlert).length;
  const outOfStockCount = items.filter((i) => i.stockQuantity <= 0).length;

  // Batch Metrics
  const totalBatchCost = restockBatch.reduce((sum, b) => sum + b.quantityToAdd * b.buyingPrice, 0);
  const totalBatchQty = restockBatch.reduce((sum, b) => sum + b.quantityToAdd, 0);
  const totalBatchFreeQty = restockBatch.reduce((sum, b) => sum + (b.freeQuantityToAdd || 0), 0);
  const totalBatchFreeProfit = restockBatch.reduce((sum, b) => sum + (b.freeQuantityToAdd || 0) * b.sellingPrice, 0);

  const handleSaveItem = (e: React.FormEvent, forceEnableOnline = false) => {
    e.preventDefault();

    const cleanBarcode = sanitizeConcatenatedBarcode((formData.barcode || '').trim().replace(/[\x00-\x1F\x7F]/g, ''));
    if (!formData.nameSinhala || !formData.nameSinhala.trim()) {
      alert('කරුණාකර භාණ්ඩයේ සිංහල නම ඇතුළත් කරන්න.');
      return;
    }

    // Barcode is optional right now; if provided, letters are strictly prohibited (digits only):
    if (cleanBarcode && (hasLettersInBarcode(cleanBarcode) || !/^\d+$/.test(cleanBarcode))) {
      alert('❌ වලංගු නොවන බාර්කෝඩ් අංකයකි! බාර්කෝඩ් අංකය සඳහා අකුරු (Letters) භාවිතා කළ නොහැක. ඕනෑම ප්‍රමාණයක ඉලක්කම් (Digits 0-9 පමණක්) ඇතුළත් කරන්න.');
      return;
    }

    const isPublishingToOnline = forceEnableOnline || alsoEnableStoreForOnline || storeSettings.enableOnlineStore !== false;

    // If editing an existing item, save all edited fields (name, barcode, retail/wholesale prices, stock, batches, online availability):
    if (editingItem) {
      if (cleanBarcode) {
        const duplicateBarcodeItem = items.find(
          (i) => i.id !== editingItem.id && i.barcode.trim() !== '' && i.barcode.trim() === cleanBarcode
        );
        if (duplicateBarcodeItem) {
          alert(`❌ මෙම බාර්කෝඩ් අංකය (${cleanBarcode}) දැනටමත් "${duplicateBarcodeItem.nameSinhala}" සඳහා භාවිතා කර ඇත!`);
          return;
        }
      }

      const buyPrice = Math.max(0, Number(formData.buyingPrice) || 0);
      const sellPrice = Math.max(0, Number(formData.sellingPrice) || 0);
      const wholesalePriceVal =
        formData.wholesalePrice !== undefined && Number(formData.wholesalePrice) > 0
          ? Number(formData.wholesalePrice)
          : undefined;

      if (sellPrice <= 0 && (!isPublishingToOnline || !wholesalePriceVal)) {
        alert('❌ අනිවාර්යයි: විකුණුම් මිල (Selling Price) හෝ තොග මිල ඇතුළත් කළ යුතුය!');
        return;
      }

      const profit = Math.round((sellPrice - buyPrice) * 100) / 100;
      const maxAllowedDiscount = profit > 0 ? Math.round((profit * 0.5) * 100) / 100 : 0;
      const maxAllowedDiscPct = sellPrice > 0 && maxAllowedDiscount > 0 ? Math.round((maxAllowedDiscount / sellPrice) * 1000) / 10 : 0;
      const discAmt = Number(formData.maxDiscountAmount) || 0;
      const discPct = Number(formData.maxDiscountPercent) || 0;

      if (
        sellPrice > 0 &&
        (discAmt > maxAllowedDiscount + 0.05 ||
          discPct > maxAllowedDiscPct + 0.05 ||
          (maxAllowedDiscount <= 0 && (discAmt > 0 || discPct > 0)))
      ) {
        alert(`❌ වට්ටම ලාභයෙන් 50% (උපරිම: ${maxAllowedDiscPct}% / Rs. ${formatLKR(maxAllowedDiscount)}) ඉක්මවා සටහන් කළ නොහැක!`);
        return;
      }

      const unitVal = (formData.unit || editingItem.unit) as ItemUnit;
      const nextOnlineAvailable = forceEnableOnline ? true : formData.onlineAvailable !== false;
      const nowIso = new Date().toISOString();

      const addSameQty = Math.max(0, parseFloat(addStockExistingPriceQty) || 0);
      const addSameFree = Math.max(0, parseFloat(addStockExistingPriceFreeQty) || 0);
      const newPriceQty = Math.max(0, parseFloat(newPriceReceivedQty) || 0);
      const newPriceFree = Math.max(0, parseFloat(newPriceReceivedFreeQty) || 0);
      const isPriceDifferent = Math.abs(sellPrice - editingItem.sellingPrice) >= 0.01;

      let updatedItem: Item = {
        ...editingItem,
        barcode: cleanBarcode,
        nameSinhala: formData.nameSinhala.trim(),
        nameEnglish: (formData.nameEnglish || '').trim(),
        netWeightVolume: (formData.netWeightVolume || '').trim() || undefined,
        category: (formData.category || editingItem.category) as ItemCategory,
        unit: unitVal,
        isWeighed: unitVal === 'kg' || unitVal === 'g',
        minStockAlert: formData.minStockAlert !== undefined ? Number(formData.minStockAlert) : editingItem.minStockAlert,
        buyingPrice: buyPrice,
        sellingPrice: sellPrice,
        wholesalePrice: wholesalePriceVal,
        maxDiscountAmount: discAmt,
        maxDiscountPercent: discPct,
        onlineAvailable: nextOnlineAvailable,
        updatedAt: nowIso,
      };

      if (addSameQty > 0 || addSameFree > 0) {
        const added = addStockToExistingPrice(updatedItem, addSameQty, addSameFree);
        updatedItem = {
          ...updatedItem,
          batches: added.batches,
          stockQuantity: added.stockQuantity,
          freeQuantity: added.freeQuantity,
          totalFreeReceived: Math.max(Number(editingItem.totalFreeReceived) || 0, added.freeQuantity || 0),
          updatedAt: nowIso,
        };
      } else if (isPriceDifferent && (newPriceQty > 0 || newPriceFree > 0)) {
        const tiered = addNewPriceWithTwoTierAveraging(editingItem, {
          buyingPrice: buyPrice,
          sellingPrice: sellPrice,
          wholesalePrice: wholesalePriceVal,
          newStockQuantity: newPriceQty,
          freeQuantity: newPriceFree,
          maxDiscountAmount: discAmt,
          maxDiscountPercent: discPct,
        });
        updatedItem = {
          ...tiered,
          barcode: cleanBarcode,
          nameSinhala: formData.nameSinhala.trim(),
          nameEnglish: (formData.nameEnglish || '').trim(),
          netWeightVolume: (formData.netWeightVolume || '').trim() || undefined,
          category: (formData.category || editingItem.category) as ItemCategory,
          unit: unitVal,
          isWeighed: unitVal === 'kg' || unitVal === 'g',
          minStockAlert: formData.minStockAlert !== undefined ? Number(formData.minStockAlert) : editingItem.minStockAlert,
          onlineAvailable: nextOnlineAvailable,
          updatedAt: nowIso,
        };
      } else {
        const editedTotalStock =
          formData.stockQuantity !== undefined
            ? Math.max(0, Number(formData.stockQuantity) || 0)
            : Number(editingItem.stockQuantity) || 0;
        const editedFree =
          formData.freeQuantity !== undefined
            ? Math.max(0, Number(formData.freeQuantity) || 0)
            : Number(editingItem.freeQuantity) || 0;
        const normalizedFree = Math.min(editedTotalStock, editedFree);
        const editedPaid = Math.max(0, Math.round((editedTotalStock - normalizedFree) * 100) / 100);

        let updatedBatches = editingItem.batches ? [...editingItem.batches] : undefined;
        if (!updatedBatches || updatedBatches.length <= 1) {
          const baseBatch = updatedBatches && updatedBatches[0];
          updatedBatches =
            editedTotalStock > 0
              ? [
                  {
                    id: baseBatch?.id || `batch-orig-${editingItem.id}`,
                    batchName: baseBatch?.batchName || 'පැරණි තොගය',
                    createdAt: baseBatch?.createdAt || editingItem.updatedAt || nowIso,
                    buyingPrice: buyPrice,
                    sellingPrice: sellPrice,
                    wholesalePrice: wholesalePriceVal,
                    quantity: editedPaid,
                    freeQuantity: normalizedFree,
                    maxDiscountAmount: discAmt,
                    maxDiscountPercent: discPct,
                  },
                ]
              : [];
        }
        updatedItem = {
          ...updatedItem,
          stockQuantity: editedTotalStock,
          freeQuantity: normalizedFree,
          totalFreeReceived: Math.max(Number(editingItem.totalFreeReceived) || 0, normalizedFree),
          batches: updatedBatches,
        };
      }

      const updated = items.map((i) => (i.id === editingItem.id ? updatedItem : i));
      const shouldActivateStore =
        (forceEnableOnline || (alsoEnableStoreForOnline && updatedItem.onlineAvailable !== false)) &&
        storeSettings.enableOnlineStore === false;
      const activatedSettings: StoreSettings | null = shouldActivateStore
        ? {
            ...storeSettings,
            enableOnlineStore: true,
            onlineStoreUpdatedAt: nowIso,
          }
        : null;
      if (activatedSettings) {
        saveStoreSettings(activatedSettings, currentPhone);
        if (onUpdateStoreSettings) onUpdateStoreSettings(activatedSettings);
      }

      setItems(updated);
      saveItems(updated, currentPhone);

      saveItemInstantly(updatedItem, currentPhone)
        .then(async () => {
          if (activatedSettings) {
            await toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated);
          } else {
            await syncWithServer(currentPhone);
          }
        })
        .catch(() => {
          if (activatedSettings) {
            toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated).catch(() => {});
          } else {
            syncWithServer(currentPhone).catch(() => {});
          }
        });

      playScanBeep('success');
      setScanMessage({
        type: 'success',
        text: activatedSettings
          ? `✏️ "${updatedItem.nameSinhala}" යාවත්කාලීන කර, ආයතනය Online Store වෙතද සක්‍රීය කරන ලදී!`
          : `✏️ "${updatedItem.nameSinhala}" හි විස්තර (මිල, තොගය සහ නම) සාර්ථකව යාවත්කාලීන කරන ලදී!`,
      });

      setEditingItem(null);
      setIsAddModalOpen(false);
      setAlsoEnableStoreForOnline(false);
      setAddStockExistingPriceQty('');
      setAddStockExistingPriceFreeQty('');
      setNewPriceReceivedQty('');
      setNewPriceReceivedFreeQty('');
      setAddModalNotice('');
      return;
    }

    // Strict validation when adding a new item to inventory:
    if (!editingItem && hasOldAndNewBatchesInAdd) {
      const oldSell = Number(addOldBatchSellingPrice);
      const oldBuy = Number(addOldBatchBuyingPrice);
      const oldQty = Number(addOldBatchQty);
      const newSell = Number(addNewBatchSellingPrice);
      const newBuy = Number(addNewBatchBuyingPrice);
      const newQty = Number(addNewBatchQty);

      if (!oldSell || oldSell <= 0 || !newSell || newSell <= 0) {
        alert('❌ කරුණාකර පැරණි තොගයේ සහ නව තොගයේ විකුණුම් මිල (Selling Price) දෙකම ඇතුළත් කරන්න.');
        return;
      }
      if (!oldBuy || oldBuy <= 0 || !newBuy || newBuy <= 0) {
        alert('❌ කරුණාකර පැරණි තොගයේ සහ නව තොගයේ ගැනුම් මිල (Buying Price) දෙකම ඇතුළත් කරන්න.');
        return;
      }
      if (isNaN(oldQty) || oldQty < 0 || isNaN(newQty) || newQty <= 0) {
        alert('❌ කරුණාකර පැරණි තොගයේ සහ නව තොගයේ ප්‍රමාණයන් (Quantities) නිවැරදිව ඇතුළත් කරන්න.');
        return;
      }
    } else if (!editingItem) {
      const buyPriceVal = Number(formData.buyingPrice) || 0;
      const sellPriceVal = Number(formData.sellingPrice) || 0;
      const wholesalePriceInput = Number(formData.wholesalePrice) || 0;

      if (!isPublishingToOnline && (formData.buyingPrice === undefined || formData.buyingPrice === '' || isNaN(buyPriceVal) || buyPriceVal <= 0)) {
        alert('❌ අනිවාර්යයි: අලුතින් තොගයට භාණ්ඩ එකතු කිරීමේදී ගැනුම් මිල (Buying Price) අනිවාර්යයෙන් ඇතුළත් කළ යුතුය! (Online Store සඳහා පමණක් නම් ගැනුම් මිල 0 ලෙස තැබිය හැක)');
        return;
      }

      if (sellPriceVal <= 0 && (!isPublishingToOnline || wholesalePriceInput <= 0)) {
        alert('❌ අනිවාර්යයි: විකුණුම් මිල (Selling Price) ඇතුළත් කළ යුතුය!');
        return;
      }

      const stockQtyVal = Number(formData.stockQuantity);
      if (formData.stockQuantity === undefined || formData.stockQuantity === '' || isNaN(stockQtyVal) || stockQtyVal <= 0) {
        alert('❌ අනිවාර්යයි: අලුතින් තොගයට භාණ්ඩ එකතු කිරීමේදී ආරම්භක තොග ප්‍රමාණය (Quantity) අනිවාර්යයෙන් ඇතුළත් කළ යුතුය!');
        return;
      }

      if (buyPriceVal > 0 && sellPriceVal > 0 && sellPriceVal < buyPriceVal) {
        alert('❌ වලංගු නොවන මිලකි! විකුණුම් මිල (Selling Price) ගැනුම් මිලට (Buying Price) වඩා අඩු විය නොහැක.');
        return;
      }
    }

    const buyPrice = Number(formData.buyingPrice) || 0;
    const sellPrice = Number(formData.sellingPrice) || 0;
    const profit = Math.round((sellPrice - buyPrice) * 100) / 100;
    const maxAllowedDiscount = profit > 0 ? Math.round((profit * 0.5) * 100) / 100 : 0;
    const maxAllowedDiscPct = sellPrice > 0 && maxAllowedDiscount > 0 ? Math.round((maxAllowedDiscount / sellPrice) * 1000) / 10 : 0;
    let discAmt = Number(formData.maxDiscountAmount) || 0;
    let discPct = Number(formData.maxDiscountPercent) || 0;

    if (discAmt > maxAllowedDiscount + 0.05 || discPct > maxAllowedDiscPct + 0.05 || (maxAllowedDiscount <= 0 && (discAmt > 0 || discPct > 0))) {
      alert(`❌ වට්ටම ලාභයෙන් 50% (උපරිම: ${maxAllowedDiscPct}% / Rs. ${formatLKR(maxAllowedDiscount)}) ඉක්මවා සටහන් කළ නොහැක!`);
      return;
    }

    const nextNum = formData.itemNumber
      ? Number(formData.itemNumber)
      : (items.reduce((max, i) => Math.max(max, i.itemNumber || 0), 0) + 1);

    // Check if already in batch or existing inventory
      const initialQty = Number(formData.stockQuantity) || 0;
      let initialFree = Math.max(0, Number(formData.freeQuantity) || 0);
      let wholesalePriceVal = formData.wholesalePrice !== undefined && Number(formData.wholesalePrice) > 0 ? Number(formData.wholesalePrice) : undefined;

      // Check if item with this non-empty barcode already exists in inventory
      const existingIndex = cleanBarcode ? items.findIndex((i) => i.barcode.trim() === cleanBarcode) : -1;
      if (existingIndex >= 0) {
        const existing = items[existingIndex];
        const buyPrice = Number(formData.buyingPrice) || 0;
        const batchUpdated = addOrUpdateItemBatch(
          existing,
          initialQty,
          buyPrice > 0 ? buyPrice : existing.buyingPrice,
          sellPrice > 0 ? sellPrice : existing.sellingPrice,
          initialFree,
          wholesalePriceVal,
          discAmt,
          discPct
        );
        const updatedItem: Item = {
          ...batchUpdated,
          onlineAvailable: forceEnableOnline ? true : formData.onlineAvailable !== false,
        };

        const updated = items.map((i, idx) => (idx === existingIndex ? updatedItem : i));
        const shouldActivateStore =
          (forceEnableOnline || (alsoEnableStoreForOnline && updatedItem.onlineAvailable !== false)) &&
          storeSettings.enableOnlineStore === false;
        const activatedSettings: StoreSettings | null = shouldActivateStore
          ? {
              ...storeSettings,
              enableOnlineStore: true,
              onlineStoreUpdatedAt: new Date().toISOString(),
            }
          : null;
        if (activatedSettings) {
          saveStoreSettings(activatedSettings, currentPhone);
          if (onUpdateStoreSettings) onUpdateStoreSettings(activatedSettings);
        }
        saveItems(updated, currentPhone);
        setItems(updated);
        saveItemInstantly(updatedItem, currentPhone)
          .then(async () => {
            if (activatedSettings) {
              await toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated);
            } else {
              await syncWithServer(currentPhone);
            }
          })
          .catch(() => {
            if (activatedSettings) {
              toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated).catch(() => {});
            } else {
              syncWithServer(currentPhone).catch(() => {});
            }
          });

        setIsAddModalOpen(false);
        setAlsoEnableStoreForOnline(false);
        setAddModalNotice('');
        playScanBeep('success');
        setScanMessage({
          type: 'success',
          text: activatedSettings
            ? `🎉 "${existing.nameSinhala}"${cleanBarcode ? ` (${cleanBarcode})` : ''} තොගයට එක් කර, Online Store වෙතද ප්‍රකාශයට පත් කෙරිණි!`
            : `🎉 "${existing.nameSinhala}"${cleanBarcode ? ` (${cleanBarcode})` : ''} භාණ්ඩයට නව මිල (Rs. ${formatLKR(sellPrice)}) යටතේ +${initialQty}${initialFree > 0 ? ` (සහ නොමිලේ +${initialFree})` : ''} ${existing.unit} සාර්ථකව එකතු විය!`,
        });
        return;
      }

      let initialBatches: ItemBatch[] = [];
      let finalItemSell = sellPrice;
      let finalItemBuy = Number(formData.buyingPrice) || 0;
      let finalItemStock = Math.round((initialQty + initialFree) * 100) / 100;

      if (hasOldAndNewBatchesInAdd) {
        const oldSell = Number(addOldBatchSellingPrice) || 0;
        const oldBuy = Number(addOldBatchBuyingPrice) || 0;
        const oldWholesale = Number(addOldBatchWholesalePrice) || 0;
        const oldQty = Number(addOldBatchQty) || 0;
        const oldFree = Number(addOldBatchFreeQty) || 0;
        const newSell = Number(addNewBatchSellingPrice) || 0;
        const newBuy = Number(addNewBatchBuyingPrice) || 0;
        const newWholesale = Number(addNewBatchWholesalePrice) || 0;
        const newQty = Number(addNewBatchQty) || 0;
        const newFree = Number(addNewBatchFreeQty) || 0;

        if (oldSell > 0 && (oldQty > 0 || oldFree > 0)) {
          initialBatches.push({
            id: 'batch-old-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
            batchName: `පැරණි තොගය (Rs. ${formatLKR(oldSell)})`,
            createdAt: new Date().toISOString(),
            buyingPrice: oldBuy,
            sellingPrice: oldSell,
            wholesalePrice: oldWholesale > 0 ? oldWholesale : wholesalePriceVal,
            quantity: oldQty + oldFree,
            freeQuantity: oldFree,
          });
        }

        if (newSell > 0 && (newQty > 0 || newFree > 0)) {
          initialBatches.push({
            id: 'batch-new-' + (Date.now() + 1) + '-' + Math.random().toString(36).substring(2, 5),
            batchName: `නව මිල තොගය (Rs. ${formatLKR(newSell)})`,
            createdAt: new Date().toISOString(),
            buyingPrice: newBuy,
            sellingPrice: newSell,
            wholesalePrice: newWholesale > 0 ? newWholesale : wholesalePriceVal,
            quantity: newQty + newFree,
            freeQuantity: newFree,
          });
        }

        finalItemStock = Math.round((oldQty + oldFree + newQty + newFree) * 100) / 100;
        finalItemSell = newSell > 0 ? newSell : oldSell;
        finalItemBuy = newBuy > 0 ? newBuy : oldBuy;
        if (newWholesale > 0) {
          wholesalePriceVal = newWholesale;
        } else if (oldWholesale > 0) {
          wholesalePriceVal = oldWholesale;
        }
        initialFree = Math.round((oldFree + newFree) * 100) / 100;
      } else if (finalItemStock > 0) {
        initialBatches = [{
          id: 'batch-' + Date.now(),
          batchName: `පැරණි තොගය (Rs. ${formatLKR(sellPrice)})`,
          createdAt: new Date().toISOString(),
          buyingPrice: Number(formData.buyingPrice) || 0,
          sellingPrice: sellPrice,
          wholesalePrice: wholesalePriceVal,
          quantity: finalItemStock,
          freeQuantity: initialFree,
        }];
      }

      const newItemObj: Item = {
        id: 'item-' + Date.now(),
        itemNumber: nextNum,
        barcode: cleanBarcode,
        nameSinhala: formData.nameSinhala || '',
        nameEnglish: formData.nameEnglish || '',
        netWeightVolume: formData.netWeightVolume || '',
        category: formData.category || 'Groceries & Other',
        unit: formData.unit || 'kg',
        isWeighed: formData.unit === 'kg' || formData.unit === 'g',
        buyingPrice: finalItemBuy,
        sellingPrice: finalItemSell,
        wholesalePrice: wholesalePriceVal,
        batches: initialBatches,
        maxDiscountAmount: discAmt,
        maxDiscountPercent: discPct,
        stockQuantity: finalItemStock,
        freeQuantity: initialFree,
        totalFreeReceived: initialFree,
        minStockAlert: Number(formData.minStockAlert) || 5,
        onlineAvailable: forceEnableOnline ? true : formData.onlineAvailable !== false,
        updatedAt: new Date().toISOString(),
      };

      // Save directly into the inventory (update storeSettings BEFORE saveItems to prevent stale auto-sync race)
      const updated = [newItemObj, ...items];
      const shouldActivateStore =
        (forceEnableOnline || (alsoEnableStoreForOnline && newItemObj.onlineAvailable !== false)) &&
        storeSettings.enableOnlineStore === false;
      const activatedSettings: StoreSettings | null = shouldActivateStore
        ? {
            ...storeSettings,
            enableOnlineStore: true,
            onlineStoreUpdatedAt: new Date().toISOString(),
          }
        : null;
      if (activatedSettings) {
        saveStoreSettings(activatedSettings, currentPhone);
        if (onUpdateStoreSettings) onUpdateStoreSettings(activatedSettings);
      }
      saveItems(updated, currentPhone);
      setItems(updated);
      saveItemInstantly(newItemObj, currentPhone)
        .then(async () => {
          if (activatedSettings) {
            await toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated);
          } else {
            await syncWithServer(currentPhone);
          }
        })
        .catch(() => {
          if (activatedSettings) {
            toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated).catch(() => {});
          } else {
            syncWithServer(currentPhone).catch(() => {});
          }
        });

      setIsAddModalOpen(false);
      setAlsoEnableStoreForOnline(false);
      setAddModalNotice('');
      playScanBeep('success');
      setScanMessage({
        type: 'success',
        text: activatedSettings
          ? `🎉 නව භාණ්ඩය #${newItemObj.itemNumber} "${newItemObj.nameSinhala}" තොගයට එක් කර, Online Store වෙතද ප්‍රකාශයට පත් කෙරිණි!`
          : `🎉 නව භාණ්ඩය #${newItemObj.itemNumber} "${newItemObj.nameSinhala}" (+${finalItemStock} ${newItemObj.unit}${initialFree > 0 ? ` [මිලදීගත් ${initialQty} + නොමිලේ ${initialFree}]` : ''}) සාර්ථකව තොග ලැයිස්තුවට ඇතුළත් විය!`,
      });
  };

  const handleDeleteItem = (id: string, name: string) => {
    if (window.confirm(`ඔබට "${name}" භාණ්ඩය තොග ලැයිස්තුවෙන් ඉවත් කිරීමට අවශ්‍යද?`)) {
      const target = items.find((i) => i.id === id);
      const updated = deleteItemLocally(id, currentPhone);
      setItems(updated);
      deleteItemOnServer(id, target?.barcode, currentPhone);
      setScanMessage({
        type: 'info',
        text: `🗑️ "${name}" භාණ්ඩය සියලුම උපාංගවලින් ඉවත් කරන ලදී.`,
      });
    }
  };

  const handleRestock = () => {
    if (!restockModalItem) return;
    const addQty = parseFloat(restockAmount) || 0;
    const freeQty = parseFloat(restockFreeAmount) || 0;
    if (addQty <= 0 && freeQty <= 0) {
      alert('කරුණාකර වලංගු ප්‍රමාණයක් ඇතුළත් කරන්න.');
      return;
    }

    if (updatePricesInRestock) {
      const profit = Math.round((restockSellingPrice - restockBuyingPrice) * 100) / 100;
      const maxAllowed = profit > 0 ? Math.round((profit * 0.5) * 100) / 100 : 0;
      if (restockMaxDiscountAmount > maxAllowed + 0.05) {
        alert(`❌ වට්ටම් මුදල ලාභයෙන් 50% (Rs. ${formatLKR(maxAllowed)}) ඉක්මවා සටහන් කළ නොහැක!`);
        return;
      }
    }

    const totalToAdd = addQty + freeQty;
    const effectiveBuy = updatePricesInRestock && restockBuyingPrice > 0 ? restockBuyingPrice : restockModalItem.buyingPrice;
    const effectiveSell = updatePricesInRestock && restockSellingPrice > 0 ? restockSellingPrice : restockModalItem.sellingPrice;
    const effectiveWholesale = updatePricesInRestock && restockWholesalePrice > 0 ? restockWholesalePrice : restockModalItem.wholesalePrice;

    const updated = items.map((i) => {
      if (i.id === restockModalItem.id) {
        return addOrUpdateItemBatch(
          i,
          addQty,
          effectiveBuy,
          effectiveSell,
          freeQty,
          effectiveWholesale,
          updatePricesInRestock ? restockMaxDiscountAmount : i.maxDiscountAmount,
          updatePricesInRestock ? restockMaxDiscountPercent : i.maxDiscountPercent
        );
      }
      return i;
    });

    setItems(updated);
    saveItems(updated, currentPhone);
    const updatedRestocked = updated.find((i) => i.id === restockModalItem.id);
    if (updatedRestocked) {
      saveItemInstantly(updatedRestocked, currentPhone)
        .then(() => syncWithServer(currentPhone))
        .catch(() => syncWithServer(currentPhone).catch(() => {}));
    } else {
      syncWithServer(currentPhone).catch(() => {});
    }
    playScanBeep('success');
    const freeProfit = freeQty * (updatePricesInRestock ? restockSellingPrice : restockModalItem.sellingPrice);
    setScanMessage({
      type: 'success',
      text: `📦 "${restockModalItem.nameSinhala}" සඳහා +${addQty} ${restockModalItem.unit}${freeQty > 0 ? ` සහ නොමිලේ ලැබුණු +${freeQty} ${restockModalItem.unit} (100% ලාභය Rs. ${formatLKR(freeProfit)})` : ''} සාර්ථකව එකතු විය! (මුළු තොගය: ${(restockModalItem.stockQuantity + totalToAdd).toFixed(2)} ${restockModalItem.unit})`,
    });
    setRestockModalItem(null);
  };

  // Open compact Quick Restock card (නව කුඩා තොග එකතු කිරීමේ කාඩ්පත)
  const handleOpenQuickRestock = (item: Item) => {
    setQuickRestockItem(item);
    setQuickRestockOnlineAvailable(item.onlineAvailable !== false);
    const batches = normalizeItemBatches(item);
    const initial: Record<string, { addedQty: string; freeQty: string }> = {};
    batches.forEach((b) => {
      initial[b.id] = { addedQty: '', freeQty: '' };
    });
    setQuickRestockInputs(initial);
  };

  // Save compact Quick Restock card
  const handleSaveQuickRestock = (enableOnlineToo = false) => {
    if (!quickRestockItem) return;

    const allBatches = normalizeItemBatches(quickRestockItem);
    let totalAddedPaid = 0;
    let totalAddedFree = 0;

    const updatedBatches = allBatches.map((b) => {
      const input = quickRestockInputs[b.id] || { addedQty: '', freeQty: '' };
      const addQty = Math.max(0, parseFloat(input.addedQty) || 0);
      const freeQty = Math.max(0, parseFloat(input.freeQty) || 0);

      totalAddedPaid += addQty;
      totalAddedFree += freeQty;

      return {
        ...b,
        quantity: Math.round(((Number(b.quantity) || 0) + addQty) * 100) / 100,
        freeQuantity: Math.round(((Number(b.freeQuantity) || 0) + freeQty) * 100) / 100,
      };
    });

    if (totalAddedPaid <= 0 && totalAddedFree <= 0) {
      alert('කරුණාකර අවම වශයෙන් එක් කාණ්ඩයක් සඳහා සපයන හෝ නොමිලේ ලැබෙන තොග ප්‍රමාණයක් ඇතුළත් කරන්න.');
      return;
    }

    const newTotalStock = Math.round(
      updatedBatches.reduce((sum, b) => sum + (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0), 0) * 100
    ) / 100;
    const newTotalFree = Math.round(
      updatedBatches.reduce((sum, b) => sum + (Number(b.freeQuantity) || 0), 0) * 100
    ) / 100;

    const updatedItem: Item = {
      ...quickRestockItem,
      batches: updatedBatches,
      stockQuantity: newTotalStock,
      freeQuantity: newTotalFree,
      onlineAvailable: enableOnlineToo ? true : quickRestockOnlineAvailable,
      updatedAt: new Date().toISOString(),
    };

    const shouldActivateStore = enableOnlineToo && storeSettings.enableOnlineStore === false;
    const activatedSettings: StoreSettings | null = shouldActivateStore
      ? {
          ...storeSettings,
          enableOnlineStore: true,
          onlineStoreUpdatedAt: new Date().toISOString(),
        }
      : null;

    if (activatedSettings) {
      saveStoreSettings(activatedSettings, currentPhone);
      if (onUpdateStoreSettings) onUpdateStoreSettings(activatedSettings);
    }

    const updatedList = items.map((it) => (it.id === updatedItem.id ? updatedItem : it));
    setItems(updatedList);
    saveItems(updatedList, currentPhone);
    saveItemInstantly(updatedItem, currentPhone)
      .then(async () => {
        if (activatedSettings) {
          await toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updatedList);
        } else {
          await syncWithServer(currentPhone);
        }
      })
      .catch(() => {
        if (activatedSettings) {
          toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updatedList).catch(() => {});
        } else {
          syncWithServer(currentPhone).catch(() => {});
        }
      });

    playScanBeep('success');
    setScanMessage({
      type: 'success',
      text: activatedSettings
        ? `✅ "${updatedItem.nameSinhala}" තොග යාවත්කාලීන කර Online Store වෙතද ප්‍රකාශයට පත් කෙරිණි!`
        : `✅ "${updatedItem.nameSinhala}" සඳහා තොග සාර්ථකව එකතු විය! (+${totalAddedPaid}${totalAddedFree > 0 ? ` [🎁 නොමිලේ +${totalAddedFree}]` : ''} ${updatedItem.unit}). මුළු තොගය: ${newTotalStock.toFixed(2)} ${updatedItem.unit}`,
    });

    setQuickRestockItem(null);
    setQuickRestockInputs({});
  };

  // WhatsApp Stock Summary
  const handleWhatsAppStockReport = () => {
    let text = `📦 *${storeSettings.storeNameSinhala || storeSettings.storeName} - තොග වාර්තාව*\n`;
    text += `දිනය: ${new Date().toLocaleDateString()} වේලාව: ${new Date().toLocaleTimeString()}\n`;
    text += `--------------------------------\n`;
    text += `මුළු භාණ්ඩ වර්ග: *${totalStockItemsCount}*\n`;
    text += `අඩු තොග අනතුරු ඇඟවීම්: *${lowStockCount}*\n`;
    text += `තොග අවසන් භාණ්ඩ: *${outOfStockCount}*\n`;
    text += `මුළු තොග වටිනාකම: *Rs. ${formatLKR(totalStockValuationSelling)}*\n`;
    text += `--------------------------------\n`;

    if (lowStockCount > 0 || outOfStockCount > 0) {
      text += `⚠️ *අඩු / අවසන් වූ තොග ලැයිස්තුව:*\n`;
      items
        .filter((i) => i.stockQuantity <= i.minStockAlert)
        .forEach((i, idx) => {
          text += `${idx + 1}. ${i.barcode ? `[${i.barcode}] ` : ''}*${i.nameSinhala}*: ඉතිරි *${i.stockQuantity} ${i.unit}*\n`;
        });
      text += `--------------------------------\n`;
    }

    const encoded = encodeURIComponent(text);
    const phone = storeSettings.whatsapp || storeSettings.phone.replace(/\D/g, '');
    window.open(`https://wa.me/${phone}?text=${encoded}`, '_blank');
  };

  const handlePrintStockReport = () => {
    setIsThermalStockReportOpen(true);
  };

  return (
    <div className="p-2 sm:p-3 lg:px-3 max-w-[1800px] lg:max-w-full mx-auto flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {onBackToPos ? (
          <button
            type="button"
            id="stock-back-to-pos-btn"
            onClick={onBackToPos}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{backLabel || 'ආපසු POS වෙත (Back to POS)'}</span>
          </button>
        ) : (
          <div />
        )}

        {/* Compact Online ON / OFF Toggle Button Only (hidden in offline standalone apps) */}
        {!isOfflineStandalone && (
          <button
            type="button"
            id="stock-toggle-online-store-btn"
            disabled={togglingOnlineStore}
            onClick={() => handleToggleOnlineStore()}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold shadow-md transition-all active:scale-95 disabled:opacity-60 cursor-pointer whitespace-nowrap border ${
              storeSettings.enableOnlineStore !== false
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/70'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-600'
            }`}
            title={
              storeSettings.enableOnlineStore !== false
                ? 'Online Store දැනට ON (නැවැත්වීමට click කරන්න)'
                : 'Online Store දැනට OFF (සක්‍රීය කිරීමට click කරන්න)'
            }
          >
            <span
              className={`inline-flex items-center w-8 h-4 rounded-full p-0.5 transition-colors ${
                storeSettings.enableOnlineStore !== false ? 'bg-emerald-950/70 justify-end' : 'bg-slate-950 justify-start'
              }`}
            >
              <span
                className={`w-3 h-3 rounded-full ${
                  storeSettings.enableOnlineStore !== false ? 'bg-emerald-300' : 'bg-slate-400'
                }`}
              />
            </span>
            <span>
              {togglingOnlineStore
                ? 'සැකසෙමින්...'
                : storeSettings.enableOnlineStore !== false
                ? 'Online: ON'
                : 'Online: OFF'}
            </span>
          </button>
        )}
      </div>
      {/* Real-time feedback notification */}
      {scanMessage && (
        <div
          className={`p-2.5 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border shadow-md transition-all animate-in fade-in duration-200 ${
            scanMessage.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-200'
              : scanMessage.type === 'info'
              ? 'bg-indigo-950/80 border-indigo-500/60 text-indigo-200'
              : 'bg-rose-950/80 border-rose-500/60 text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2 text-xs">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
            <span>{scanMessage.text}</span>
          </span>
          <div className="flex items-center gap-2 ml-auto">
            {!isOfflineStandalone && scanMessage.type === 'success' && storeSettings.enableOnlineStore === false && eligibleOnlineCount > 0 && (
              <button
                type="button"
                id="scan-message-publish-online-btn"
                onClick={() => handleToggleOnlineStore(true)}
                disabled={togglingOnlineStore}
                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
              >
                <ShoppingBag className="w-3 h-3" />
                <span>Online Store වෙත එක් කරන්න ({eligibleOnlineCount})</span>
              </button>
            )}
            <button
              onClick={() => setScanMessage(null)}
              className="text-slate-400 hover:text-white text-xs pl-1 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* 📦 COMPACT & ELEGANT RESTOCK BATCH LIST (තොග ලැබීම් ලැයිස්තුව) */}
      {restockBatch.length > 0 && (
        <div className="bg-slate-900 border-2 border-emerald-500/50 rounded-xl p-2.5 sm:p-3 shadow-xl flex flex-col gap-2.5 animate-in fade-in slide-in-from-top-3 duration-200">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
                <ListPlus className="w-3.5 h-3.5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-100">
                    තොග ලැබීම් ලැයිස්තුව (Stock In Batch)
                  </h3>
                  <span className="bg-emerald-500 text-slate-950 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full">
                    {restockBatch.length} {restockBatch.length === 1 ? 'Item' : 'Items'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">
                  ස්කෑන් කළ භාණ්ඩ තොගයට එක්කිරීමට පෙර මෙහි පරීක්ෂා කර සුරකින්න.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end">
              <button
                type="button"
                id="clear-restock-batch-btn"
                onClick={handleClearBatch}
                className="bg-slate-800/80 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 text-xs px-2 py-1.5 rounded-lg border border-slate-700/80 transition-colors flex items-center gap-1 cursor-pointer"
                title="ලැයිස්තුව හිස් කරන්න"
              >
                <Trash2 className="w-3 h-3" />
                <span>හිස් කරන්න</span>
              </button>

              <button
                type="button"
                id="commit-restock-batch-top-btn"
                onClick={() => handleCommitRestockBatch(false)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow-md shadow-emerald-950 flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>✅ තොගයට සුරකින්න (Save)</span>
              </button>

              {!isOfflineStandalone && storeSettings.enableOnlineStore === false && (
                <button
                  type="button"
                  id="commit-restock-batch-top-and-online-btn"
                  onClick={() => handleCommitRestockBatch(true)}
                  className="bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow-md shadow-sky-950 flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>🌐 සුරැක Online Store වෙතත් එක් කරන්න</span>
                </button>
              )}
            </div>
          </div>

          {/* Compact Table (fits cleanly on PC without horizontal scrollbar) */}
          <div className="overflow-x-auto lg:overflow-x-hidden overflow-y-auto rounded-xl border border-slate-800/80 bg-slate-950/90 max-h-[460px]">
            <table className="w-full text-left text-xs border-collapse min-w-[820px] lg:min-w-0">
              <thead className="sticky top-0 z-20">
                <tr className="border-b border-slate-800 bg-slate-900 text-slate-300 font-semibold text-[11px] shadow-sm">
                  <th className="py-2.5 px-1.5 text-center" rowSpan={2}>#</th>
                  <th className="py-2.5 px-2 max-lg:min-w-[160px]" rowSpan={2}>භාණ්ඩය (Item)</th>
                  <th className="py-1.5 px-2 text-center max-lg:min-w-[160px] bg-slate-950/90 border-r border-slate-800 text-amber-300 font-bold" colSpan={1}>
                    පවතින තොගය (පැරණි මිලට)
                  </th>
                  <th className="py-1.5 px-2 text-center bg-emerald-950/70 text-emerald-300 border-l border-emerald-800/50 font-bold" colSpan={6}>
                    අලුතින් සටහන් කරන මිල යටතේ (Under New Price)
                  </th>
                  <th className="py-2.5 px-1.5 text-center" rowSpan={2}>ඉවත්</th>
                </tr>
                <tr className="border-b border-slate-800 bg-slate-900/95 text-[10px] font-bold text-slate-400">
                  <th className="py-1 px-2 text-center bg-slate-950/90 text-amber-300/90 border-r border-slate-800">
                    පවතින තොගය & පැරණි මිල
                  </th>
                  <th className="py-1 px-1.5 text-center max-lg:min-w-[120px] bg-emerald-950/40 text-emerald-300">
                    අලුත් තොග ප්‍රමාණය
                  </th>
                  <th className="py-1 px-1.5 text-center max-lg:min-w-[120px] bg-amber-950/40 text-amber-300">
                    🎁 නොමිලේ ලැබුණු තොගය
                  </th>
                  <th className="py-1 px-1.5 text-right max-lg:min-w-[80px] bg-emerald-950/30 text-slate-200">
                    ගැනුම් මිල
                  </th>
                  <th className="py-1 px-1.5 text-right max-lg:min-w-[90px] bg-emerald-950/50 text-emerald-300 font-bold">
                    අලුත් විකුණුම් මිල
                  </th>
                  <th className="py-1 px-1.5 text-right max-lg:min-w-[90px] bg-indigo-950/40 text-indigo-300 font-bold">
                    අලුත් තොග විකුණුම් මිල
                  </th>
                  <th className="py-1 px-2 text-right max-lg:min-w-[90px] bg-emerald-950/40 text-slate-200">
                    මුළු පිරිවැය
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {restockBatch.map((batchItem, index) => {
                  const currentStock = batchItem.isNewItem ? 0 : batchItem.item.stockQuantity;
                  const freeToAdd = batchItem.freeQuantityToAdd || 0;
                  const newTotal = currentStock + batchItem.quantityToAdd + freeToAdd;
                  const lineCost = batchItem.quantityToAdd * batchItem.buyingPrice;
                  const lineFreeProfit = freeToAdd * batchItem.sellingPrice;
                  const isJustScanned = batchItem.id === highlightedBatchId;

                  return (
                    <tr
                      key={batchItem.id}
                      className={`transition-all duration-200 ${
                        isJustScanned
                          ? 'bg-emerald-950/70 ring-1 ring-emerald-400 font-medium'
                          : 'hover:bg-slate-900/60'
                      }`}
                    >
                      <td className="py-2 px-2.5 text-center font-mono text-[11px] text-slate-400">
                        {batchItem.item.itemNumber || index + 1}
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1.5">
                          {isJustScanned && (
                            <span className="bg-emerald-500 text-slate-950 text-[9px] font-black px-1 rounded animate-pulse shrink-0">
                              NEW
                            </span>
                          )}
                          <div>
                            <div className="font-semibold text-slate-100 text-xs flex items-center gap-1.5 flex-wrap">
                              <span>{batchItem.item.nameSinhala}</span>
                              {batchItem.item.netWeightVolume && (
                                <span className="px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-semibold text-[9px]">
                                  ⚖️ {batchItem.item.netWeightVolume}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5 flex-wrap">
                              <span>{batchItem.item.barcode}</span>
                              {batchItem.item.nameEnglish && (
                                <span className="text-slate-500 truncate max-w-[120px]">
                                  ({batchItem.item.nameEnglish})
                                </span>
                              )}
                              <span className="text-emerald-400/90 font-medium">
                                (නව එකතුව: {newTotal.toFixed(2)} {batchItem.item.unit})
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Section A: පවතින තොගය (පැරණි මිලට) */}
                      <td className="py-2 px-2.5 bg-slate-950/70 border-r border-slate-800/80">
                        <div className="flex flex-col gap-0.5 text-[11px] min-w-[140px]">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-slate-400 text-[10px]">පවතින තොගය:</span>
                            <strong className="text-amber-300 font-mono font-bold text-[11px]">
                              {batchItem.isNewItem ? 'නව භාණ්ඩයකි' : `${currentStock.toFixed(2)} ${batchItem.item.unit}`}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-slate-400 text-[10px]">විකුණුම් මිල:</span>
                            <span className="font-mono text-emerald-400 font-bold text-[11px]">
                              Rs. {formatLKR(batchItem.item.sellingPrice)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-slate-500 text-[10px]">තොග මිල:</span>
                            <span className="font-mono text-indigo-300 text-[10px]">
                              Rs. {formatLKR(batchItem.item.wholesalePrice || batchItem.item.sellingPrice)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-slate-500 text-[10px]">ගැනුම් මිල:</span>
                            <span className="font-mono text-slate-400 text-[10px]">
                              Rs. {formatLKR(batchItem.item.buyingPrice)}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Section B: අලුතින් සටහන් කරන මිල යටතේ */}
                      {/* 1. අලුත් තොග ප්‍රමාණය */}
                      <td className="py-2 px-2 text-center bg-emerald-950/10">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const step = batchItem.item.isWeighed ? 0.5 : 1;
                              const newQty = Math.max(0, batchItem.quantityToAdd - step);
                              handleUpdateBatchItem(batchItem.id, { quantityToAdd: Number(newQty.toFixed(2)) });
                            }}
                            className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold flex items-center justify-center text-xs"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            step="0.01"
                            value={batchItem.quantityToAdd}
                            onChange={(e) => {
                              const s = e.target.value;
                              if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                              const val = parseFloat(s) || 0;
                              handleUpdateBatchItem(batchItem.id, { quantityToAdd: val });
                            }}
                            className="w-14 bg-slate-900 text-emerald-300 font-mono font-bold text-xs text-center py-0.5 px-1 rounded border border-emerald-500/60 focus:outline-none focus:border-emerald-400"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const step = batchItem.item.isWeighed ? 0.5 : 1;
                              handleUpdateBatchItem(batchItem.id, {
                                quantityToAdd: Number((batchItem.quantityToAdd + step).toFixed(2)),
                              });
                            }}
                            className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold flex items-center justify-center text-xs"
                          >
                            +
                          </button>
                          <span className="text-[10px] text-slate-400 font-semibold ml-0.5">
                            {batchItem.item.unit}
                          </span>
                        </div>
                      </td>

                      {/* 2. 🎁 නොමිලේ ලැබුණු තොගය */}
                      <td className="py-2 px-2 text-center bg-amber-950/20">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const step = batchItem.item.isWeighed ? 0.5 : 1;
                              const currentFree = batchItem.freeQuantityToAdd || 0;
                              const newFree = Math.max(0, currentFree - step);
                              handleUpdateBatchItem(batchItem.id, { freeQuantityToAdd: Number(newFree.toFixed(2)) });
                            }}
                            className="w-5 h-5 rounded bg-amber-900/60 hover:bg-amber-800 text-amber-200 font-bold flex items-center justify-center text-xs"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={batchItem.freeQuantityToAdd || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const s = e.target.value;
                              if (s.replace(/\D/g, '').length >= 7) return;
                              const val = Math.max(0, parseFloat(s) || 0);
                              handleUpdateBatchItem(batchItem.id, { freeQuantityToAdd: val });
                            }}
                            className="w-13 bg-slate-900 text-amber-300 font-mono font-bold text-xs text-center py-0.5 px-1 rounded border border-amber-600/50 focus:outline-none focus:border-amber-400"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const step = batchItem.item.isWeighed ? 0.5 : 1;
                              const currentFree = batchItem.freeQuantityToAdd || 0;
                              handleUpdateBatchItem(batchItem.id, {
                                freeQuantityToAdd: Number((currentFree + step).toFixed(2)),
                              });
                            }}
                            className="w-5 h-5 rounded bg-amber-900/60 hover:bg-amber-800 text-amber-200 font-bold flex items-center justify-center text-xs"
                          >
                            +
                          </button>
                        </div>
                        {freeToAdd > 0 && (
                          <div className="text-[9px] text-amber-400 font-semibold mt-0.5">
                            100% ලාභ: Rs. {formatLKR(lineFreeProfit)}
                          </div>
                        )}
                      </td>

                      {/* 3. ගැනුම් මිල */}
                      <td className="py-2 px-2.5 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={batchItem.buyingPrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            const val = parseFloat(s) || 0;
                            handleUpdateBatchItem(batchItem.id, { buyingPrice: val });
                          }}
                          className="w-16 bg-slate-900 text-slate-200 font-mono text-xs text-right py-0.5 px-1 rounded border border-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </td>

                      {/* 4. අලුත් විකුණුම් මිල */}
                      <td className="py-2 px-2.5 text-right bg-emerald-950/20">
                        <input
                          type="number"
                          step="0.01"
                          value={batchItem.sellingPrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            const val = parseFloat(s) || 0;
                            handleUpdateBatchItem(batchItem.id, { sellingPrice: val });
                          }}
                          className="w-18 bg-slate-900 text-emerald-300 font-mono font-bold text-xs text-right py-0.5 px-1.5 rounded border border-emerald-500/70 focus:outline-none focus:border-emerald-400"
                        />
                      </td>

                      {/* 5. අලුත් තොග විකුණුම් මිල */}
                      <td className="py-2 px-2.5 text-right bg-indigo-950/20">
                        <input
                          type="number"
                          step="0.01"
                          value={batchItem.wholesalePrice || ''}
                          placeholder="-"
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            const val = parseFloat(s) || 0;
                            handleUpdateBatchItem(batchItem.id, { wholesalePrice: val });
                          }}
                          className="w-18 bg-slate-900 text-indigo-300 font-mono font-bold text-xs text-right py-0.5 px-1.5 rounded border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                        />
                      </td>

                      {/* 6. මුළු පිරිවැය */}
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-200 text-xs">
                        Rs. {formatLKR(lineCost)}
                      </td>

                      {/* 7. ඉවත් */}
                      <td className="py-2 px-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveFromBatch(batchItem.id)}
                          className="p-1 text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 rounded transition-colors cursor-pointer"
                          title="ඉවත් කරන්න"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Compact Summary bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-400">
              <span>වර්ග: <strong className="text-slate-200 font-mono">{restockBatch.length}</strong></span>
              <span>එකතු වන තොගය: <strong className="text-emerald-300 font-mono font-bold">{totalBatchQty.toFixed(2)}</strong></span>
              {totalBatchFreeQty > 0 && (
                <span className="text-amber-300 font-semibold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-500/40">
                  🎁 නොමිලේ ලැබුණු: <strong className="font-mono text-amber-200">+{totalBatchFreeQty.toFixed(2)}</strong> (100% ලාභය: <strong className="font-mono text-amber-200">Rs. {formatLKR(totalBatchFreeProfit)}</strong>)
                </span>
              )}
              <span>මුළු පිරිවැය: <strong className="text-emerald-400 font-mono font-bold">Rs. {formatLKR(totalBatchCost)}</strong></span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                id="commit-restock-batch-main-btn"
                onClick={() => handleCommitRestockBatch(false)}
                className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-5 py-2.5 rounded-xl shadow-lg shadow-emerald-950 flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <div className="flex flex-col text-left leading-tight">
                  <span>✅ තොගයට සුරකින්න (Save to Stock)</span>
                  <span className="text-[10px] font-normal text-emerald-100">අලුතින් සටහන් කළ මිල හා තොග ප්‍රමාණයන් සුරකින්න</span>
                </div>
              </button>

              {!isOfflineStandalone && storeSettings.enableOnlineStore === false && (
                <button
                  type="button"
                  id="commit-restock-batch-and-online-btn"
                  onClick={() => handleCommitRestockBatch(true)}
                  className="w-full sm:w-auto bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-lg shadow-sky-950 flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <div className="flex flex-col text-left leading-tight">
                    <span>🌐 සුරැක Online Store වෙතත් එක් කරන්න</span>
                    <span className="text-[10px] font-normal text-sky-100">ආයතනය Online කර තොගය පළ කරන්න</span>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      )}


      {/* Top Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between shadow-md">
          <div>
            <p className="text-[11px] text-slate-400 font-medium">මුළු භාණ්ඩ (Total Items)</p>
            <h3 className="text-lg sm:text-xl font-bold text-slate-100 mt-0.5">{totalStockItemsCount}</h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center">
            <Boxes className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between shadow-md">
          <div>
            <p className="text-[11px] text-cyan-400 font-medium">විකිණූ විස්තර (Total Sold)</p>
            <h3 className="text-sm sm:text-base font-bold text-cyan-300 mt-0.5">
              {totalItemsSoldQty.toFixed(1)}{' '}
              <span className="text-[10px] text-slate-400 font-normal">
                (Rs. {formatLKR(totalSalesRevenueVal)})
              </span>
            </h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
            <ShoppingCart className="w-4 h-4" />
          </div>
        </div>

        <div
          onClick={() => {
            setStockTab('all');
            setFilterStockStatus(filterStockStatus === 'low' ? 'all' : 'low');
          }}
          className={`bg-slate-900 border rounded-xl p-3 flex items-center justify-between shadow-md cursor-pointer transition-all ${
            filterStockStatus === 'low' && stockTab === 'all' ? 'border-amber-500 bg-amber-950/20' : 'border-slate-800'
          }`}
        >
          <div>
            <p className="text-[11px] text-amber-400 font-medium">අඩු තොග (Low Stock)</p>
            <h3 className="text-lg sm:text-xl font-bold text-amber-400 mt-0.5">{lowStockCount}</h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
            <AlertTriangle className="w-4 h-4" />
          </div>
        </div>

        <div
          onClick={() => {
            setStockTab('all');
            setFilterStockStatus(filterStockStatus === 'out' ? 'all' : 'out');
          }}
          className={`bg-slate-900 border rounded-xl p-3 flex items-center justify-between shadow-md cursor-pointer transition-all ${
            filterStockStatus === 'out' && stockTab === 'all' ? 'border-rose-500 bg-rose-950/20' : 'border-slate-800'
          }`}
        >
          <div>
            <p className="text-[11px] text-rose-400 font-medium">අවසන් වූ තොග (Out)</p>
            <h3 className="text-lg sm:text-xl font-bold text-rose-400 mt-0.5">{outOfStockCount}</h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center">
            <XCircle className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Stock View Tabs: සියලු තොග vs නොමිලේ ලැබී ඉතිරිව ඇති භාණ්ඩ */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-1.5">
        <button
          type="button"
          id="stock-tab-all-btn"
          onClick={() => setStockTab('all')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer border ${
            stockTab === 'all'
              ? 'bg-emerald-600 text-white border-emerald-400/70 shadow-md shadow-emerald-950/50'
              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800'
          }`}
        >
          <Boxes className="w-3.5 h-3.5" />
          <span>සියලු තොග ({items.length})</span>
        </button>

        <button
          type="button"
          id="stock-tab-free-btn"
          onClick={() => setStockTab('free')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer border ${
            stockTab === 'free'
              ? 'bg-amber-600 text-white border-amber-400/70 shadow-md shadow-amber-950/50'
              : 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-amber-500/30'
          }`}
        >
          <span>🎁 නොමිලේ ලැබුණු ඉතිරි තොග ({allFreeStockItems.length})</span>
          {totalFreeStockQty > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-black ${
                stockTab === 'free' ? 'bg-amber-950/80 text-amber-200' : 'bg-amber-950 text-amber-300'
              }`}
            >
              {totalFreeStockQty.toFixed(2)}
            </span>
          )}
        </button>

        {isWholesaleTabEnabled && (
          <button
            type="button"
            id="stock-tab-wholesale-btn"
            onClick={() => setStockTab('wholesale')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer border ${
              stockTab === 'wholesale'
                ? 'bg-sky-600 text-white border-sky-400/70 shadow-md shadow-sky-950/50'
                : 'bg-slate-900 hover:bg-slate-800 text-sky-300 border-sky-500/30'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>තොග විකුණුම් ({wholesaleItemsCount})</span>
          </button>
        )}
      </div>

      {stockTab === 'wholesale' && isWholesaleTabEnabled ? (
        <WholesaleStockTab
          items={items}
          setItems={setItems}
          currentPhone={currentPhone}
        />
      ) : (
      <>
      {/* Action Toolbar & Search */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 shadow-md flex flex-col md:flex-row gap-2.5 items-center justify-between">
        {/* Search */}
        <div className="relative w-full md:w-80">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="අංකය (#1..), බාර්කෝඩ්, නමින් සොයන්න..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 text-slate-100 text-xs pl-8 pr-3 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {/* Category & Status Filter */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="text-xs bg-slate-950 text-slate-200 border border-slate-700 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
          >
            <option value="All">සියලු කාණ්ඩ (All Categories)</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {/* Invalid Letter Barcode / Test Items Removal Button */}
          {itemsWithInvalidBarcodesOrTest.length > 0 && (
            <button
              id="purge-letter-barcodes-btn"
              onClick={handlePurgeLetterBarcodeItems}
              className="bg-rose-600/25 hover:bg-rose-600/40 text-rose-300 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-rose-500/50 flex items-center gap-1.5 transition-colors cursor-pointer animate-pulse"
              title="බාර්කෝඩ් වෙනුවට අකුරු හෝ ටෙස්ට් භාණ්ඩ තොගයෙන් ඉවත් කරන්න"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>වලංගු නොවන / ටෙස්ට් භාණ්ඩ ඉවත් කරන්න ({itemsWithInvalidBarcodesOrTest.length})</span>
            </button>
          )}

          {/* Mobile-Only Scan Button (Hidden on PC) */}
          <button
            id="mobile-stock-scan-btn"
            onClick={() => setIsCameraOpen(true)}
            className="md:hidden bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 shadow-sm shadow-emerald-950 transition-colors cursor-pointer"
            title="දුරකථනයේ කැමරාවෙන් බාර්කෝඩ් ස්කෑන් කරන්න"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Scan</span>
          </button>

          <button
            id="manual-add-item-toolbar-btn"
            onClick={() => {
              const nextNum = items.reduce((max, i) => Math.max(max, i.itemNumber || 0), 0) + 1;
              setFormData({
                itemNumber: nextNum,
                barcode: '',
                nameSinhala: '',
                nameEnglish: '',
                netWeightVolume: '',
                category: 'Meat & Poultry',
                unit: 'kg',
                isWeighed: true,
                buyingPrice: 0,
                sellingPrice: 0,
                wholesalePrice: 0,
                maxDiscountAmount: 0,
                maxDiscountPercent: 0,
                stockQuantity: 10,
                freeQuantity: 0,
                minStockAlert: 5,
                onlineAvailable: true,
              });
              setEditingItem(null);
              setAlsoEnableStoreForOnline(storeSettings.enableOnlineStore === false);
              setAddModalNotice('');
              setHasOldAndNewBatchesInAdd(false);
              setAddOldBatchSellingPrice('');
              setAddOldBatchBuyingPrice('');
              setAddOldBatchQty('');
              setAddNewBatchSellingPrice('');
              setAddNewBatchBuyingPrice('');
              setAddNewBatchQty('');
              setIsAddModalOpen(true);
              setDimLength('');
              setDimWidth('');
              setDimHeight('');
              setIsAddingCategory(false);
              setIsAddingUnit(false);
              setIsAddingSize(false);
            }}
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 shadow-sm shadow-indigo-950 transition-colors cursor-pointer"
            title="අලුත් භාණ්ඩයක් ඇතුළත් කරන්න"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ නව භාණ්ඩයක්</span>
          </button>
        </div>
      </div>

      {/* Stock Table (All Items OR Remaining Free-Issue Stock Items) */}
      {stockTab === 'free' ? (
        <div className="bg-slate-900 border border-amber-500/40 rounded-xl overflow-hidden shadow-xl flex flex-col">
          <div className="px-3 py-2.5 bg-amber-950/35 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-base">🎁</span>
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-amber-300">
                  නොමිලේ ලැබී ඉතිරිව ඇති භාණ්ඩ ලැයිස්තුව
                </h3>
                <p className="text-[10px] text-slate-400">
                  පිරිවැය රු. 0.00 (100% ලාභ ලැබෙන නොමිලේ ලැබුණු ඉතිරි තොග)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <div className="bg-slate-950/90 px-2.5 py-1 rounded-lg border border-amber-500/30">
                <span className="text-[10px] text-slate-400 mr-1.5">මුළු ඉතිරි ප්‍රමාණය:</span>
                <strong className="font-mono text-amber-300">{totalFreeStockQty.toFixed(2)}</strong>
              </div>
              <div className="bg-slate-950/90 px-2.5 py-1 rounded-lg border border-emerald-500/30">
                <span className="text-[10px] text-slate-400 mr-1.5">100% ලාභ වටිනාකම:</span>
                <strong className="font-mono text-emerald-300">Rs. {formatLKR(totalFreeStockProfitValue)}</strong>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto lg:overflow-x-hidden overflow-y-auto max-h-[calc(100vh-260px)] min-h-[340px]">
            <table className="w-full text-left text-xs text-slate-300 border-collapse min-w-[780px] lg:min-w-0">
              <thead className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800 text-[11px] sticky top-0 z-20 shadow-md">
                <tr>
                  <th className="py-2 px-1.5 text-center w-[42px]">#</th>
                  <th className="py-2 px-1.5">බාර්කෝඩ්</th>
                  <th className="py-2 px-2">භාණ්ඩයේ නම</th>
                  <th className="py-2 px-1.5">කාණ්ඩය</th>
                  <th className="py-2 px-1.5 text-center">මුළු පවතින තොගය</th>
                  <th className="py-2 px-2 text-center text-amber-300">🎁 නොමිලේ ඉතිරි ප්‍රමාණය</th>
                  <th className="py-2 px-1.5 text-right">විකුණුම් මිල</th>
                  <th className="py-2 px-2 text-right text-emerald-300">100% ලාභ වටිනාකම</th>
                  <th className="py-2 px-1.5 text-center">ක්‍රියා</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredFreeItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      දැනට නොමිලේ ලැබී ඉතිරිව ඇති භාණ්ඩ නොමැත
                    </td>
                  </tr>
                ) : (
                  filteredFreeItems.map((item) => {
                    const remainingFree = getRemainingFreeQty(item);
                    const freeProfitVal = remainingFree * (Number(item.sellingPrice) || 0);
                    return (
                      <tr key={item.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-2 px-1.5 text-center">
                          <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-mono font-bold text-[11px]">
                            #{item.itemNumber || '-'}
                          </span>
                        </td>
                        <td className="py-2 px-1.5 font-mono font-bold text-emerald-400 text-[11px] whitespace-nowrap">
                          {item.barcode || '—'}
                        </td>
                        <td className="py-2 px-2 max-w-[230px]">
                          <div className="font-semibold text-slate-100 text-xs flex items-center gap-1 flex-wrap leading-snug">
                            <span>{item.nameSinhala}</span>
                            {item.netWeightVolume && (
                              <span className="px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-semibold text-[10px]">
                                ⚖️ {item.netWeightVolume}
                              </span>
                            )}
                          </div>
                          {item.nameEnglish && (
                            <div className="text-[10px] text-slate-400 leading-tight">{item.nameEnglish}</div>
                          )}
                        </td>
                        <td className="py-2 px-1.5">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                            {item.category}
                          </span>
                        </td>
                        <td className="py-2 px-1.5 text-center font-mono text-slate-200 font-bold whitespace-nowrap">
                          {item.isWeighed ? item.stockQuantity.toFixed(2) : item.stockQuantity}{' '}
                          <span className="text-[10px] text-slate-400 font-normal">{item.unit}</span>
                        </td>
                        <td className="py-2 px-2 text-center font-mono whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950/80 border border-amber-500/50 text-amber-300 font-extrabold text-xs">
                            🎁 {item.isWeighed ? remainingFree.toFixed(2) : remainingFree} {item.unit}
                          </span>
                        </td>
                        <td className="py-2 px-1.5 text-right font-mono font-semibold text-slate-100 whitespace-nowrap">
                          Rs. {formatLKR(item.sellingPrice)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-extrabold text-emerald-400 whitespace-nowrap">
                          Rs. {formatLKR(freeProfitVal)}
                        </td>
                        <td className="py-2 px-1.5 text-center">
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingItem(item);
                                setFormData({ ...item });
                                setAlsoEnableStoreForOnline(storeSettings.enableOnlineStore === false && item.onlineAvailable !== false);
                                setAddModalNotice('');
                                setAddStockExistingPriceQty('');
                                setAddStockExistingPriceFreeQty('');
                                setNewPriceReceivedQty('');
                                setNewPriceReceivedFreeQty('');
                              }}
                              className="p-1 px-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              title="භාණ්ඩය සංස්කරණය"
                            >
                              <Edit2 className="w-3 h-3 text-indigo-400" />
                              <span>සංස්කරණය</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setManagingBatchesItem(item)}
                              className="p-1 px-1.5 rounded-md bg-indigo-950/90 hover:bg-indigo-800 text-indigo-300 transition-colors flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              title="තොග කාණ්ඩ"
                            >
                              <Boxes className="w-3 h-3 text-amber-400" />
                              <span>කාණ්ඩ</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenQuickRestock(item)}
                              className="p-1 px-1.5 rounded-md bg-emerald-950/90 hover:bg-emerald-800 text-emerald-300 transition-colors flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              title="තොග එකතු කිරීම"
                            >
                              <Plus className="w-3 h-3 text-emerald-400" />
                              <span>තොග එකතු</span>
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

          <div className="bg-slate-950/95 border-t border-slate-800/90 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
              <span className="font-medium text-slate-300">
                නොමිලේ ඉතිරි භාණ්ඩ: <strong className="text-amber-300 font-mono">{filteredFreeItems.length}</strong>
              </span>
            </div>
            <div>
              මුළු ඉතිරි ප්‍රමාණය: <strong className="text-amber-300 font-mono">{totalFreeStockQty.toFixed(2)}</strong> · 100% ලාභය:{' '}
              <strong className="text-emerald-400 font-mono">Rs. {formatLKR(totalFreeStockProfitValue)}</strong>
            </div>
          </div>
        </div>
      ) : (
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl flex flex-col">
        {/* Table scroll container: fits full width on PC with zero horizontal scrollbar; scrolls cleanly on small mobile screens */}
        <div
          ref={stockTableScrollRef}
          className="overflow-x-auto lg:overflow-x-hidden overflow-y-auto max-h-[calc(100vh-230px)] min-h-[380px]"
        >
          <table className="w-full text-left text-xs text-slate-300 border-collapse min-w-[900px] lg:min-w-0">
            <thead className="bg-slate-950 text-slate-400 font-semibold border-b border-slate-800 text-[11px] sticky top-0 z-20 shadow-md">
              <tr>
                <th className="py-2 px-1.5 text-center w-[38px]">#</th>
                <th className="py-2 px-1.5">බාර්කෝඩ්</th>
                <th className="py-2 px-1.5">භාණ්ඩයේ නම</th>
                <th className="py-2 px-1.5">කාණ්ඩය</th>
                <th className="py-2 px-1.5 text-right">ගැනුම් මිල</th>
                <th className="py-2 px-1.5 text-right">විකුණුම් මිල</th>
                <th className="py-2 px-1 text-right">ලාභය %</th>
                <th className="py-2 px-1.5 text-center">පවතින තොගය</th>
                <th className="py-2 px-1.5 text-right">විකුණුම් විස්තර</th>
                <th className="py-2 px-1 text-center">තත්ත්වය</th>
                <th className="py-2 px-1.5 text-center">ක්‍රියා</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500">
                    භාණ්ඩ හමු නොවීය (No items match search criteria)
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const profitMargin =
                    item.sellingPrice > 0
                      ? Math.round(((item.sellingPrice - item.buyingPrice) / item.sellingPrice) * 100)
                      : 0;
                  const isOut = item.stockQuantity <= 0;
                  const isLow = item.stockQuantity > 0 && item.stockQuantity <= item.minStockAlert;

                  return (
                    <tr key={item.id} className="hover:bg-slate-800/40 transition-colors">
                      {/* Sequential Item Number */}
                      <td className="py-2 px-1.5 text-center">
                        <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-mono font-bold text-[11px]">
                          #{item.itemNumber || '-'}
                        </span>
                      </td>

                      {/* Barcode */}
                      <td className="py-2 px-1.5 font-mono font-bold text-emerald-400 text-[11px] whitespace-nowrap">
                        {item.barcode || '—'}
                      </td>

                      {/* Name */}
                      <td className="py-2 px-2 max-w-[210px]">
                        <div className="font-semibold text-slate-100 text-xs flex items-center gap-1 flex-wrap leading-snug">
                          <span>{item.nameSinhala}</span>
                          {item.netWeightVolume && (
                            <span className="px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 font-semibold text-[10px]">
                              ⚖️ {item.netWeightVolume}
                            </span>
                          )}
                        </div>
                        {item.nameEnglish && (
                          <div className="text-[10px] text-slate-400 leading-tight">{item.nameEnglish}</div>
                        )}
                      </td>

                      {/* Category */}
                      <td className="py-2 px-1.5">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                          {item.category}
                        </span>
                      </td>

                      {/* Buying Price */}
                      <td className="py-2 px-1.5 text-right font-mono text-slate-400 text-[11px] whitespace-nowrap">
                        Rs. {formatLKR(item.buyingPrice)}
                      </td>

                      {/* Selling Price */}
                      <td className="py-2 px-1.5 text-right font-mono text-[11px] whitespace-nowrap">
                        <div className="font-bold text-slate-100 flex items-center justify-end gap-1">
                          <span className="text-[10px] text-slate-400 font-sans">නව:</span>
                          <span>Rs. {formatLKR(item.sellingPrice)}</span>
                        </div>
                        {(() => {
                          const distinct = getDistinctSellingBatches(item);
                          if (distinct.length > 1 && distinct[0].sellingPrice !== item.sellingPrice) {
                            return (
                              <div
                                className="text-[10px] text-amber-300 font-mono font-medium flex items-center justify-end gap-1 mt-0.5"
                                title="පැරණි මිල (Old Price)"
                              >
                                <span className="font-sans text-amber-400/80">පැරණි:</span>
                                <span>Rs. {formatLKR(distinct[0].sellingPrice)}</span>
                              </div>
                            );
                          }
                          return null;
                        })()}
                        {item.wholesalePrice !== undefined && item.wholesalePrice > 0 && (
                          <div
                            className="text-[10px] text-indigo-300 font-mono font-medium flex items-center justify-end gap-1 mt-0.5"
                            title="තොග මිල (Wholesale Price)"
                          >
                            <span className="font-sans text-indigo-400/80">තොග:</span>
                            <span>Rs. {formatLKR(item.wholesalePrice)}</span>
                          </div>
                        )}
                        {(item.maxDiscountPercent || 0) > 0 && (
                          <div
                            className="text-[10px] text-emerald-400 font-sans font-medium flex items-center justify-end gap-1 mt-0.5"
                            title={`ලබාදිය හැකි වට්ටම: Rs. ${formatLKR(item.maxDiscountAmount || 0)} (${item.maxDiscountPercent}%)`}
                          >
                            <Tag className="w-2.5 h-2.5" />
                            <span>වට්ටම {item.maxDiscountPercent}%</span>
                          </div>
                        )}
                      </td>

                      {/* Margin */}
                      <td className="py-2 px-1.5 text-right whitespace-nowrap">
                        <span
                          className={`font-semibold text-xs ${
                            profitMargin >= 15
                              ? 'text-emerald-400'
                              : profitMargin > 0
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {profitMargin}%
                        </span>
                      </td>

                      {/* Stock Quantity */}
                      <td className="py-2 px-1.5 text-center font-mono">
                        <span
                          className={`text-xs font-bold whitespace-nowrap ${
                            isOut ? 'text-rose-400' : isLow ? 'text-amber-400' : 'text-emerald-400'
                          }`}
                        >
                          {item.isWeighed ? item.stockQuantity.toFixed(2) : item.stockQuantity}{' '}
                          <span className="text-[10px] text-slate-400 font-normal">{item.unit}</span>
                        </span>
                        {item.freeQuantity !== undefined && item.freeQuantity > 0 && (
                          <div
                            className="mt-1 flex flex-col items-center justify-center bg-amber-950/70 border border-amber-500/40 rounded px-1.5 py-0.5 cursor-help"
                            title={`නොමිලේ ලැබුණු තොගය: ${item.freeQuantity} ${item.unit} (100% ලාභය: Rs. ${formatLKR(item.freeQuantity * item.sellingPrice)})`}
                          >
                            <span className="text-[10px] font-bold text-amber-300">
                              🎁 නොමිලේ: {item.isWeighed ? item.freeQuantity.toFixed(2) : item.freeQuantity} {item.unit}
                            </span>
                            <span className="text-[9px] text-emerald-400 font-medium">
                              100% ලාභ: Rs. {formatLKR(item.freeQuantity * item.sellingPrice)}
                            </span>
                          </div>
                        )}
                        {item.batches && item.batches.length >= 2 ? (
                          <div className="mt-1 flex flex-col gap-0.5 text-[10px] text-left bg-slate-950/95 p-1 rounded-lg border border-indigo-500/40">
                            <div className="text-[9px] font-sans font-bold text-indigo-300 border-b border-slate-800 pb-0.5 flex justify-between items-center gap-1">
                              <span>පැරණි & නව:</span>
                              <span className="text-emerald-400 font-bold">{item.isWeighed ? item.stockQuantity.toFixed(2) : item.stockQuantity} {item.unit}</span>
                            </div>
                            <div className="flex justify-between items-center gap-1 font-mono text-slate-300 pt-0.5">
                              <span className="text-amber-300">📦 {item.batches[0].quantity}</span>
                              <span className="text-slate-400">@{formatLKR(item.batches[0].sellingPrice)}</span>
                            </div>
                            <div className="flex justify-between items-center gap-1 font-mono text-slate-300">
                              <span className="text-emerald-400">✨ {item.batches[item.batches.length - 1].quantity}</span>
                              <span className="text-slate-400">@{formatLKR(item.batches[item.batches.length - 1].sellingPrice)}</span>
                            </div>
                          </div>
                        ) : item.batches && item.batches.length === 1 ? (
                          <div className="mt-1 text-[10px] text-slate-400 bg-slate-950/80 p-1 rounded border border-slate-800 flex justify-between items-center gap-1 font-mono">
                            <span>{item.batches[0].batchName || 'තොගය'}:</span>
                            <span className="text-emerald-400 font-bold">{item.batches[0].quantity} {item.unit}</span>
                          </div>
                        ) : null}
                      </td>

                      {/* Sales Details (විකුණුම් විස්තර) */}
                      {(() => {
                        const itemStat =
                          itemSalesStats[item.id] ||
                          (item.barcode ? itemSalesStats[item.barcode] : undefined);
                        return (
                          <td className="py-2 px-1.5 text-right whitespace-nowrap">
                            {itemStat && itemStat.totalSold > 0 ? (
                              <div className="flex flex-col items-end">
                                <div className="font-mono font-bold text-cyan-300 text-[11px] flex items-center gap-1">
                                  <ShoppingCart className="w-3 h-3 text-cyan-400 shrink-0" />
                                  <span>
                                    {item.isWeighed
                                      ? itemStat.totalSold.toFixed(2)
                                      : itemStat.totalSold}{' '}
                                    <span className="text-[10px] text-slate-400 font-normal">
                                      {item.unit}
                                    </span>
                                  </span>
                                </div>
                                <div className="text-[10px] text-amber-300 font-mono">
                                  Rs. {formatLKR(itemStat.totalRevenue)}
                                </div>
                                <div className="text-[9px] text-slate-400">
                                  ({itemStat.billsCount} බිල්පත්)
                                </div>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-500 italic">විකිණී නැත (0)</span>
                            )}
                          </td>
                        );
                      })()}

                      {/* Status Badge */}
                      <td className="py-2 px-1.5 text-center whitespace-nowrap">
                        {isOut ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-950 text-rose-300 border border-rose-800 text-[9px] font-semibold">
                            අවසන්
                          </span>
                        ) : isLow ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-800 text-[9px] font-semibold">
                            අඩු
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800 text-[9px] font-semibold">
                            ප්‍රමාණවත්
                          </span>
                        )}
                      </td>

                      {/* Actions (wraps compactly on PC so all buttons are visible without horizontal scrolling) */}
                      <td className="py-2 px-1.5 text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1 max-w-[165px] xl:max-w-[230px] mx-auto">
                          {/* Edit Item */}
                          <button
                            onClick={() => {
                              setEditingItem(item);
                              setFormData({ ...item });
                              setAlsoEnableStoreForOnline(storeSettings.enableOnlineStore === false && item.onlineAvailable !== false);
                              setAddModalNotice('');
                              setAddStockExistingPriceQty('');
                              setAddStockExistingPriceFreeQty('');
                              setNewPriceReceivedQty('');
                              setNewPriceReceivedFreeQty('');
                            }}
                            className="p-1 px-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            title="භාණ්ඩය සංස්කරණය (Edit Item)"
                          >
                            <Edit2 className="w-3 h-3 text-indigo-400" />
                            <span>සංස්කරණය</span>
                          </button>

                          {/* Manage Price Batches / Stock Edit */}
                          <button
                            onClick={() => {
                              setManagingBatchesItem(item);
                            }}
                            className="p-1 px-1.5 rounded-md bg-indigo-950/90 hover:bg-indigo-800 text-indigo-300 transition-colors flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            title="තොග සංස්කරණය (පැරණි හා අලුත් මිල)"
                          >
                            <Boxes className="w-3 h-3 text-amber-400" />
                            <span>කාණ්ඩ</span>
                          </button>

                          {/* Quick Compact Restock Card */}
                          <button
                            onClick={() => handleOpenQuickRestock(item)}
                            className="p-1 px-1.5 rounded-md bg-emerald-950/90 hover:bg-emerald-800 text-emerald-300 transition-colors flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            title="තොග එකතු කිරීම (Add Stock)"
                          >
                            <Plus className="w-3 h-3 text-emerald-400" />
                            <span>තොග එකතු</span>
                          </button>

                          {/* Per-Item Online Store Publish / Toggle (hidden in offline standalone apps) */}
                          {!isOfflineStandalone && (storeSettings.enableOnlineStore !== false ? (
                            <button
                              type="button"
                              onClick={() => {
                                const nextOnline = item.onlineAvailable === false;
                                const updatedItem: Item = {
                                  ...item,
                                  onlineAvailable: nextOnline,
                                  updatedAt: new Date().toISOString(),
                                };
                                const updated = items.map((i) => (i.id === item.id ? updatedItem : i));
                                setItems(updated);
                                saveItems(updated, currentPhone);
                                saveItemInstantly(updatedItem, currentPhone)
                                  .then(() => syncWithServer(currentPhone))
                                  .catch(() => syncWithServer(currentPhone).catch(() => {}));
                                setScanMessage({
                                  type: nextOnline ? 'success' : 'info',
                                  text: nextOnline
                                    ? `🌐 "${item.nameSinhala}" Online Store හි පළ කිරීම සක්‍රීය කෙරිණි!`
                                    : `🔒 "${item.nameSinhala}" Online Store වෙතින් සඟවන ලදී.`,
                                });
                              }}
                              className={`p-1 px-1.5 rounded-md text-[10px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer border transition-colors ${
                                item.onlineAvailable !== false
                                  ? 'bg-sky-950/90 hover:bg-sky-900 text-sky-300 border-sky-700/60'
                                  : 'bg-slate-800 hover:bg-slate-700 text-slate-400 border-slate-700'
                              }`}
                              title={
                                item.onlineAvailable !== false
                                  ? 'Online Store හි දිස්වේ (නතර කිරීමට click කරන්න)'
                                  : 'Online Store හි නොපෙන්වයි (පළ කිරීමට click කරන්න)'
                              }
                            >
                              <ShoppingBag className="w-3 h-3" />
                              <span>{item.onlineAvailable !== false ? 'Online' : 'Hidden'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                const hasPrice =
                                  (Number(item.sellingPrice) || 0) > 0 ||
                                  (Number(item.wholesalePrice) || 0) > 0;
                                const hasQty = (Number(item.stockQuantity) || 0) > 0;
                                if (!hasPrice || !hasQty) {
                                  setEditingItem(item);
                                  setFormData({ ...item, onlineAvailable: true });
                                  setAlsoEnableStoreForOnline(true);
                                  setAddModalNotice(
                                    '⚠️ Online Store හි පළ කිරීමට විකුණුම් මිල (> 0) හා තොග ප්‍රමාණය (> 0) ඇතුළත් කර සුරකින්න.'
                                  );
                                  setAddStockExistingPriceQty('');
                                  setAddStockExistingPriceFreeQty('');
                                  setNewPriceReceivedQty('');
                                  setNewPriceReceivedFreeQty('');
                                  return;
                                }
                                const nowIso = new Date().toISOString();
                                const updatedItem: Item = {
                                  ...item,
                                  onlineAvailable: true,
                                  updatedAt: nowIso,
                                };
                                const updated = items.map((i) => (i.id === item.id ? updatedItem : i));
                                const nextSettings: StoreSettings = {
                                  ...storeSettings,
                                  enableOnlineStore: true,
                                  onlineStoreUpdatedAt: nowIso,
                                };
                                saveStoreSettings(nextSettings, currentPhone);
                                onUpdateStoreSettings?.(nextSettings);
                                setItems(updated);
                                saveItems(updated, currentPhone);
                                await saveItemInstantly(updatedItem, currentPhone).catch(() => false);
                                await toggleStoreOnlineStoreOnServer(true, currentPhone, nextSettings, updated);
                                playScanBeep('success');
                                setScanMessage({
                                  type: 'success',
                                  text: `🌐 "${item.nameSinhala}" සහ ඔබේ ආයතනය Online Store වෙත සාර්ථකව එක් කරන ලදී!`,
                                });
                              }}
                              className="p-1 px-1.5 rounded-md text-[10px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer border transition-colors bg-sky-950/90 hover:bg-sky-800 text-sky-300 border-sky-700/60"
                              title="මෙම භාණ්ඩය සහ ආයතනය Online Store වෙත එක් කරන්න"
                            >
                              <ShoppingBag className="w-3 h-3" />
                              <span>Online එක් කරන්න</span>
                            </button>
                          ))}

                          {/* Delete */}
                          <button
                            onClick={() => handleDeleteItem(item.id, item.nameSinhala)}
                            className="p-1 rounded-md bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                            title="ඉවත් කරන්න (Delete)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

        {/* Status bar (horizontal scroll buttons only shown on mobile screens; hidden on PC) */}
        <div className="bg-slate-950/95 border-t border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-xs text-slate-400 select-none sticky bottom-0 z-10 shadow-lg">
          <div className="flex items-center gap-2 text-[11px]">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="font-medium text-slate-300">
              මුළු තොග භාණ්ඩ: <strong className="text-emerald-400 font-mono">{filteredItems.length}</strong>
            </span>
            <span className="lg:hidden text-slate-600">|</span>
            <span className="lg:hidden text-slate-400 text-[11px]">
              ↔ තිරස්ව බැලීමට
            </span>
          </div>

          <div className="flex lg:hidden items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollStockTable('left')}
              className="bg-slate-800 hover:bg-slate-700 active:bg-slate-900 text-slate-200 text-xs px-2.5 py-1 rounded-md border border-slate-700 flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
              title="වමට Scroll කරන්න"
            >
              <span>◀ වමට</span>
            </button>
            <button
              type="button"
              onClick={() => scrollStockTable('right')}
              className="bg-slate-800 hover:bg-slate-700 active:bg-slate-900 text-slate-200 text-xs px-2.5 py-1 rounded-md border border-slate-700 flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
              title="දකුණට Scroll කරන්න"
            >
              <span>දකුණට ▶</span>
            </button>
          </div>
        </div>
      </div>
      )}
      </>
      )}

      {/* COMPACT QUICK RESTOCK MODAL (FOR EXISTING PRODUCTS) */}
      {quickRestockItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-slate-900 border-2 border-emerald-500/50 rounded-2xl w-full max-w-lg p-4 sm:p-5 shadow-2xl flex flex-col gap-3.5 animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <Boxes className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-base">තොග එකතු කිරීම (Add Stock)</h3>
                  <p className="text-[11px] text-emerald-400 font-semibold">
                    පවතින මිල ගණන් යටතේ සපයන සහ නොමිලේ ලැබෙන තොග එකතු කරන්න
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickRestockItem(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Product Summary Card */}
            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex flex-col gap-1.5">
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-base font-bold text-slate-100">
                    {quickRestockItem.nameSinhala}
                  </div>
                  <div className="text-xs text-slate-400">
                    {quickRestockItem.nameEnglish || '—'}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="font-mono text-xs font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-2 py-0.5 rounded">
                    {quickRestockItem.barcode}
                  </span>
                  <span className="text-[11px] text-amber-300 font-semibold">
                    දැනට පවතින තොගය: {quickRestockItem.stockQuantity.toFixed(2)} {quickRestockItem.unit}
                    {quickRestockItem.freeQuantity ? ` (+නොමිලේ ${quickRestockItem.freeQuantity})` : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Batches with Locked Buying and Selling Prices */}
            {(() => {
              const allBatches = normalizeItemBatches(quickRestockItem);
              // Show batches that still have stock left or all batches if none
              const activeBatches = allBatches.filter(
                (b) => (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0) > 0
              );
              const displayBatches = activeBatches.length > 0 ? activeBatches : allBatches;

              return (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between text-xs text-slate-300 font-semibold px-1">
                    <span className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-400" />
                      <span>මිල කාණ්ඩ ලැයිස්තුව (Price Batches):</span>
                    </span>
                    <span className="text-[11px] text-amber-400/90 flex items-center gap-1 font-medium">
                      <Lock className="w-3 h-3 text-amber-400" />
                      <span>මිල ගණන් වෙනස් කළ නොහැක (Read-Only)</span>
                    </span>
                  </div>

                  <div className="flex flex-col gap-2.5 max-h-[50vh] overflow-y-auto pr-1">
                    {displayBatches.map((batch, idx) => {
                      const input = quickRestockInputs[batch.id] || { addedQty: '', freeQty: '' };

                      return (
                        <div
                          key={batch.id || idx}
                          className="bg-slate-950 border border-slate-800 hover:border-emerald-500/50 rounded-xl p-3 flex flex-col gap-2.5 transition-all shadow-sm"
                        >
                          {/* Batch Badge & Remaining Stock */}
                          <div className="flex items-center justify-between text-xs pb-1.5 border-b border-slate-800/80">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                  idx === 0
                                    ? 'bg-amber-950/70 text-amber-300 border border-amber-800/60'
                                    : 'bg-indigo-950/70 text-indigo-300 border border-indigo-800/60'
                                }`}
                              >
                                {batch.batchName || (idx === 0 ? 'පැරණි තොගය' : `අලුත් තොගය ${String(idx).padStart(2, '0')}`)}
                              </span>
                              <span className="text-slate-400 text-[11px]">
                                වත්මන් ඉතිරි තොගය:{' '}
                                <strong className="text-slate-200 font-mono">
                                  {batch.quantity} {quickRestockItem.unit}
                                </strong>
                                {batch.freeQuantity ? (
                                  <span className="text-emerald-400 text-[10px] ml-1">
                                    (+නොමිලේ: {batch.freeQuantity})
                                  </span>
                                ) : null}
                              </span>
                            </div>
                          </div>

                          {/* Prices Display - Strictly Read Only with Lock Icon */}
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                            {/* Buying Price (ගැනුම් මිල) */}
                            <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2 flex flex-col">
                              <div className="text-[10px] text-slate-400 font-semibold flex items-center justify-between">
                                <span>ගැනුම් මිල</span>
                                <Lock className="w-2.5 h-2.5 text-slate-500" title="වෙනස් කළ නොහැක" />
                              </div>
                              <div className="text-sm font-mono font-bold text-slate-200 mt-0.5">
                                Rs. {formatLKR(batch.buyingPrice)}
                              </div>
                              <span className="text-[9px] text-slate-500">පවතින ගැනුම් මිල (ස්ථාවරයි)</span>
                            </div>

                            {/* Selling Price (සිල්ලර විකුණුම් මිල) */}
                            <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2 flex flex-col">
                              <div className="text-[10px] text-slate-400 font-semibold flex items-center justify-between">
                                <span>සිල්ලර විකුණුම් මිල</span>
                                <Lock className="w-2.5 h-2.5 text-slate-500" title="වෙනස් කළ නොහැක" />
                              </div>
                              <div className="text-sm font-mono font-bold text-emerald-400 mt-0.5">
                                Rs. {formatLKR(batch.sellingPrice)}
                              </div>
                              <span className="text-[9px] text-slate-500">පවතින සිල්ලර මිල</span>
                            </div>

                            {/* Wholesale Selling Price (තොග විකුණුම් මිල) */}
                            <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2 flex flex-col col-span-2 sm:col-span-1">
                              <div className="text-[10px] text-slate-400 font-semibold flex items-center justify-between">
                                <span>තොග විකුණුම් මිල</span>
                                <Lock className="w-2.5 h-2.5 text-slate-500" title="වෙනස් කළ නොහැක" />
                              </div>
                              <div className="text-sm font-mono font-bold text-amber-300 mt-0.5">
                                {Number(batch.wholesalePrice || quickRestockItem.wholesalePrice) > 0
                                  ? `Rs. ${formatLKR(Number(batch.wholesalePrice || quickRestockItem.wholesalePrice))}`
                                  : '—'}
                              </div>
                              <span className="text-[9px] text-slate-500">පවතින තොග මිල</span>
                            </div>
                          </div>

                          {/* Quantity Input Boxes: සපයන තොගය & නොමිලේ ලැබෙන තොගය */}
                          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/60">
                            <div>
                              <label className="text-[11px] font-bold text-emerald-300 block mb-1">
                                සපයන තොගය ({quickRestockItem.unit}):
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0"
                                value={input.addedQty}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQuickRestockInputs((prev) => ({
                                    ...prev,
                                    [batch.id]: {
                                      ...(prev[batch.id] || { addedQty: '', freeQty: '' }),
                                      addedQty: val,
                                    },
                                  }));
                                }}
                                className="w-full bg-slate-900 border border-emerald-500/40 focus:border-emerald-400 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-sm focus:outline-none focus:ring-1 focus:ring-emerald-500 placeholder-slate-600"
                              />
                            </div>

                            <div>
                              <label className="text-[11px] font-bold text-amber-300 block mb-1">
                                🎁 නොමිලේ ලැබෙන තොගය ({quickRestockItem.unit}):
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0"
                                value={input.freeQty}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQuickRestockInputs((prev) => ({
                                    ...prev,
                                    [batch.id]: {
                                      ...(prev[batch.id] || { addedQty: '', freeQty: '' }),
                                      freeQty: val,
                                    },
                                  }));
                                }}
                                className="w-full bg-slate-900 border border-amber-500/40 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-sm focus:outline-none focus:ring-1 focus:ring-amber-500 placeholder-slate-600"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Summary calculation */}
                  {(() => {
                    let sumAdd = 0;
                    let sumFree = 0;
                    let sumCost = 0;
                    allBatches.forEach((b) => {
                      const inp = quickRestockInputs[b.id];
                      if (inp) {
                        const a = parseFloat(inp.addedQty) || 0;
                        const f = parseFloat(inp.freeQty) || 0;
                        sumAdd += a;
                        sumFree += f;
                        sumCost += a * (Number(b.buyingPrice) || 0);
                      }
                    });

                    return (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-xs text-slate-300">
                          <span>එකතු වන මුළු තොගය:</span>
                          <span className="font-mono font-bold text-emerald-400 text-sm">
                            +{sumAdd} {quickRestockItem.unit}
                            {sumFree > 0 && (
                              <span className="text-amber-300 text-xs ml-1">(+නොමිලේ {sumFree})</span>
                            )}
                          </span>
                        </div>
                        {sumCost > 0 && (
                          <div className="flex items-center justify-between text-xs text-slate-400 border-t border-slate-900 pt-1.5">
                            <span>මුළු පිරිවැය (Total Cost):</span>
                            <span className="font-mono font-bold text-slate-200">
                              Rs. {formatLKR(sumCost)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Online Store Item Visibility Toggle */}
                  <label className="bg-sky-950/30 border border-sky-500/40 rounded-xl px-3 py-2 flex items-center justify-between gap-2 cursor-pointer select-none">
                    <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
                      <ShoppingBag className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>Online Store හි පළ කරන්න (Show in Online Store)</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={quickRestockOnlineAvailable}
                      onChange={(e) => setQuickRestockOnlineAvailable(e.target.checked)}
                      className="w-4 h-4 accent-sky-500 cursor-pointer"
                    />
                  </label>

                  {/* Modal Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setQuickRestockItem(null)}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                    >
                      අවලංගු (Cancel)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveQuickRestock(false)}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-emerald-950 flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>✅ තොගය සුරකින්න (Save Stock)</span>
                    </button>
                    {!isOfflineStandalone && storeSettings.enableOnlineStore === false && (
                      <button
                        type="button"
                        id="quick-restock-save-and-online-btn"
                        onClick={() => handleSaveQuickRestock(true)}
                        className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-sky-950 flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>🌐 සුරැක Online Store වෙතත් එක් කරන්න</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Legacy Restock Modal (Disabled) */}
      {false && restockModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-slate-900 border-2 border-emerald-500/50 rounded-2xl w-full max-w-md p-5 sm:p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <Boxes className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-base">තොග එකතු කිරීම හා අලුත් මිල (Restock & New Price)</h3>
                  <p className="text-[11px] text-emerald-400 font-semibold">අලුත් මිල සහ නව තොග ප්‍රමාණයන් සටහන් කරන්න</p>
                </div>
              </div>
              <button
                onClick={() => setRestockModalItem(null)}
                className="text-slate-400 hover:text-white font-bold text-lg"
              >
                ✕
              </button>
            </div>

            {/* Product Summary Card */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex flex-col gap-1.5">
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-base font-bold text-slate-100">
                    {restockModalItem.nameSinhala}
                  </div>
                  <div className="text-xs text-slate-400">{restockModalItem.nameEnglish}</div>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-2 py-0.5 rounded">
                  {restockModalItem.barcode}
                </span>
              </div>

              <div className="flex justify-between items-center text-xs pt-2 border-t border-slate-900">
                <span className="text-slate-400">දැනට පවතින තොගය (Current Stock):</span>
                <strong className="text-amber-400 text-sm font-mono">
                  {restockModalItem.stockQuantity.toFixed(2)} {restockModalItem.unit}
                </strong>
              </div>
            </div>

            {/* Add Quantity Input Grid: Paid and Free */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Paid Quantity */}
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <label className="text-xs text-slate-300 font-semibold block mb-1">
                  එකතු කරන අලුත් තොග ප්‍රමාණය ({restockModalItem.unit}):
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    autoFocus
                    value={restockAmount}
                    onChange={(e) => {
                      const s = e.target.value;
                      if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                      setRestockAmount(s);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleRestock();
                      }
                    }}
                    className="w-full bg-slate-900 text-emerald-300 text-xl font-bold font-mono px-3 py-2 rounded-xl border-2 border-emerald-500/60 focus:outline-none focus:border-emerald-400 text-center"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 uppercase">
                    {restockModalItem.unit}
                  </span>
                </div>
              </div>

              {/* Free Issue Quantity */}
              <div className="bg-amber-950/20 p-3 rounded-xl border border-amber-500/40">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-amber-300 font-semibold flex items-center gap-1">
                    <span>🎁 නොමිලේ (Free Issue):</span>
                  </label>
                  <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-1.5 py-0.2 rounded border border-emerald-800">
                    100% ලාභය
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0"
                    value={restockFreeAmount}
                    onChange={(e) => {
                      const s = e.target.value;
                      if (s.replace(/\D/g, '').length >= 7) return;
                      setRestockFreeAmount(s);
                    }}
                    className="w-full bg-slate-900 text-amber-300 text-xl font-bold font-mono px-3 py-2 rounded-xl border-2 border-amber-500/60 focus:outline-none focus:border-amber-400 text-center placeholder:text-slate-600"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 uppercase">
                    {restockModalItem.unit}
                  </span>
                </div>

                {/* Free Increment Buttons */}
                <div className="grid grid-cols-5 gap-1 mt-2">
                  {[0, 1, 2, 5, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRestockFreeAmount(val.toString())}
                      className="py-1 px-0.5 bg-amber-950/60 hover:bg-amber-900 text-amber-200 text-[10px] font-mono font-bold rounded border border-amber-700/60"
                    >
                      {val === 0 ? '0' : `+${val}`}
                    </button>
                  ))}
                </div>

                {/* 100% profit indicator */}
                {parseFloat(restockFreeAmount) > 0 && (
                  <div className="text-[10px] text-amber-300 font-medium mt-1.5 text-center bg-amber-950/70 py-0.5 rounded border border-amber-500/30">
                    100% ලාභය: <strong className="font-mono text-amber-200 font-bold">Rs. {formatLKR((parseFloat(restockFreeAmount) || 0) * (updatePricesInRestock ? restockSellingPrice : restockModalItem.sellingPrice))}</strong>
                  </div>
                )}
              </div>
            </div>

            {/* Projected Stock Preview */}
            <div className="bg-emerald-950/30 border border-emerald-500/30 p-2.5 rounded-xl flex flex-col sm:flex-row justify-between items-center text-xs gap-1">
              <div className="text-slate-300 font-medium flex items-center gap-1.5 flex-wrap">
                <span>නව මුළු තොගය:</span>
                <span className="text-slate-400 font-mono text-[11px]">
                  (වත්මන්: {restockModalItem.stockQuantity.toFixed(2)} + මිලදීගත්: {(parseFloat(restockAmount) || 0).toFixed(2)}
                  {(parseFloat(restockFreeAmount) || 0) > 0 ? ` + නොමිලේ: ${(parseFloat(restockFreeAmount) || 0).toFixed(2)}` : ''})
                </span>
              </div>
              <span className="text-sm font-bold font-mono text-emerald-300">
                {(
                  restockModalItem.stockQuantity +
                  (parseFloat(restockAmount) || 0) +
                  (parseFloat(restockFreeAmount) || 0)
                ).toFixed(2)}{' '}
                {restockModalItem.unit}
              </span>
            </div>

            {/* Option to also adjust buying/selling prices */}
            <div className="pt-2 border-t border-slate-800 flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-200 flex items-center justify-between">
                <span>🏷️ මිල කාණ්ඩය තෝරන්න (Select Price Option):</span>
                {updatePricesInRestock ? (
                  <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded font-bold">
                    ✨ වෙනස් මිලකට නව කාණ්ඩයක් (New Batch)
                  </span>
                ) : (
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded font-bold">
                    ✓ පැවති මිලටම (Existing Price)
                  </span>
                )}
              </label>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUpdatePricesInRestock(false);
                    setRestockBuyingPrice(restockModalItem.buyingPrice);
                    setRestockSellingPrice(restockModalItem.sellingPrice);
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    !updatePricesInRestock
                      ? 'bg-emerald-950/80 border-emerald-500 ring-2 ring-emerald-500/30 text-emerald-200 shadow-md'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1">
                    <span>✓ පැවති මිලටම</span>
                  </div>
                  <div className="text-[11px] font-mono mt-1 text-slate-300">
                    ගැනුම්: <strong className="text-slate-100">Rs. {formatLKR(restockModalItem.buyingPrice)}</strong>
                  </div>
                  <div className="text-[11px] font-mono text-emerald-400 font-bold">
                    විකුණුම්: Rs. {formatLKR(restockModalItem.sellingPrice)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setUpdatePricesInRestock(true)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    updatePricesInRestock
                      ? 'bg-amber-950/80 border-amber-500 ring-2 ring-amber-500/30 text-amber-200 shadow-md'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1 text-amber-300">
                    <span>✨ වෙනස් මිලකට (New Price)</span>
                  </div>
                  <div className="text-[11px] font-mono mt-1 text-slate-300">
                    ගැනුම්: <strong className="text-slate-100">Rs. {formatLKR(restockBuyingPrice || restockModalItem.buyingPrice)}</strong>
                  </div>
                  <div className="text-[11px] font-mono text-amber-400 font-bold">
                    විකුණුම්: Rs. {formatLKR(restockSellingPrice || restockModalItem.sellingPrice)}
                  </div>
                </button>
              </div>

              {updatePricesInRestock && (() => {
                const restockProfit = Math.round((restockSellingPrice - restockBuyingPrice) * 100) / 100;
                const restockProfitPct = restockBuyingPrice > 0
                  ? Math.round((restockProfit / restockBuyingPrice) * 1000) / 10
                  : (restockSellingPrice > 0 ? 100 : 0);
                const restockMaxAllowedDiscAmt = restockProfit > 0
                  ? Math.round((restockProfit * 0.5) * 100) / 100
                  : 0;
                const restockMaxAllowedDiscPct = restockSellingPrice > 0 && restockMaxAllowedDiscAmt > 0
                  ? Math.round((restockMaxAllowedDiscAmt / restockSellingPrice) * 1000) / 10
                  : 0;

                const handleRestockBuyChange = (val: number) => {
                  setRestockBuyingPrice(val);
                  const newProfit = Math.round((restockSellingPrice - val) * 100) / 100;
                  const newMax = newProfit > 0 ? Math.round((newProfit * 0.5) * 100) / 100 : 0;
                  if (restockMaxDiscountAmount > newMax) {
                    setRestockMaxDiscountAmount(newMax);
                    setRestockMaxDiscountPercent(restockSellingPrice > 0 && newMax > 0 ? Math.round((newMax / restockSellingPrice) * 1000) / 10 : 0);
                  }
                };

                const handleRestockSellChange = (val: number) => {
                  setRestockSellingPrice(val);
                  const newProfit = Math.round((val - restockBuyingPrice) * 100) / 100;
                  const newMax = newProfit > 0 ? Math.round((newProfit * 0.5) * 100) / 100 : 0;
                  let currAmt = restockMaxDiscountAmount;
                  if (currAmt > newMax) {
                    currAmt = newMax;
                    setRestockMaxDiscountAmount(newMax);
                  }
                  setRestockMaxDiscountPercent(val > 0 && currAmt > 0 ? Math.round((currAmt / val) * 1000) / 10 : 0);
                };

                const handleRestockDiscAmtChange = (val: string) => {
                  if (val === '') {
                    setRestockMaxDiscountAmount(0);
                    setRestockMaxDiscountPercent(0);
                    return;
                  }
                  let amt = parseFloat(val) || 0;
                  if (amt < 0) amt = 0;
                  if (amt > restockMaxAllowedDiscAmt) {
                    amt = restockMaxAllowedDiscAmt;
                  }
                  const pct = restockSellingPrice > 0 && amt > 0 ? Math.round((amt / restockSellingPrice) * 1000) / 10 : 0;
                  setRestockMaxDiscountAmount(amt);
                  setRestockMaxDiscountPercent(pct);
                };

                const handleRestockDiscPctChange = (val: string) => {
                  if (val === '') {
                    setRestockMaxDiscountAmount(0);
                    setRestockMaxDiscountPercent(0);
                    return;
                  }
                  let pct = parseFloat(val) || 0;
                  if (pct < 0) pct = 0;
                  let amt = restockSellingPrice > 0 ? Math.round(((restockSellingPrice * pct) / 100) * 100) / 100 : 0;
                  if (amt > restockMaxAllowedDiscAmt) {
                    amt = restockMaxAllowedDiscAmt;
                    pct = restockMaxAllowedDiscPct;
                  }
                  setRestockMaxDiscountPercent(pct);
                  setRestockMaxDiscountAmount(amt);
                };

                return (
                  <div className="flex flex-col gap-2.5 mt-2 bg-slate-950 p-3 rounded-xl border border-slate-800">
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-400 font-semibold">ගැනුම් මිල (Rs.):</label>
                        <input
                          type="number"
                          step="0.01"
                          value={restockBuyingPrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            handleRestockBuyChange(parseFloat(s) || 0);
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-900 text-slate-100 text-xs font-mono p-2 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 font-semibold">විකුණුම් මිල (Rs.):</label>
                        <input
                          type="number"
                          step="0.01"
                          value={restockSellingPrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            handleRestockSellChange(parseFloat(s) || 0);
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-900 text-slate-100 text-xs font-mono font-bold p-2 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-indigo-300 font-semibold">තොග මිල (Rs.):</label>
                        <input
                          type="number"
                          step="0.01"
                          value={restockWholesalePrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return;
                            setRestockWholesalePrice(parseFloat(s) || 0);
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-900 text-indigo-300 text-xs font-mono font-bold p-2 rounded-lg border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                        />
                      </div>
                    </div>

                    {/* Profit analysis card in restock modal */}
                    {(restockBuyingPrice > 0 || restockSellingPrice > 0) && (
                      <div className="bg-slate-900/90 border border-emerald-500/40 rounded-xl p-2.5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
                          <span className="flex items-center gap-1">
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>ලාභ විශ්ලේෂණය (Profit & Margin):</span>
                          </span>
                          <span className="text-[10px] text-amber-400 font-mono">
                            ලාභයෙන් 50% උපරිම: Rs. {formatLKR(restockMaxAllowedDiscAmt)}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="bg-slate-950 p-1.5 rounded-lg border border-slate-800">
                            <div className="text-[10px] text-slate-400">ලාභය</div>
                            <div className="font-mono font-bold text-emerald-400 text-xs">
                              Rs. {formatLKR(restockProfit)}
                            </div>
                          </div>
                          <div className="bg-slate-950 p-1.5 rounded-lg border border-slate-800">
                            <div className="text-[10px] text-slate-400">ලාභ %</div>
                            <div className="font-mono font-bold text-cyan-400 text-xs">
                              {restockProfitPct}%
                            </div>
                          </div>
                          <div className="bg-slate-950 p-1.5 rounded-lg border border-amber-500/30">
                            <div className="text-[10px] text-amber-300">උපරිම වට්ටම</div>
                            <div className="font-mono font-bold text-amber-400 text-xs">
                              Rs. {formatLKR(restockMaxAllowedDiscAmt)}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Allowable Discount in Restock */}
                    <div className="bg-slate-900/90 border border-emerald-500/30 rounded-lg p-2.5 flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-emerald-400">
                        <span className="flex items-center gap-1">
                          <Tag className="w-3.5 h-3.5" />
                          <span>ලබාදිය හැකි වට්ටම (Allowable Discount):</span>
                        </span>
                        {restockMaxDiscountPercent > 0 && (
                          <span className="text-[10px] bg-emerald-950 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded border border-emerald-500/40">
                            {restockMaxDiscountPercent}%
                          </span>
                        )}
                      </div>

                      {/* Quick preset buttons */}
                      {restockMaxAllowedDiscAmt > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              setRestockMaxDiscountAmount(0);
                              setRestockMaxDiscountPercent(0);
                            }}
                            className="px-2 py-0.5 bg-slate-950 hover:bg-slate-800 text-slate-300 text-[10px] font-bold rounded border border-slate-700 cursor-pointer"
                          >
                            0%
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const q = Math.round((restockProfit * 0.25) * 100) / 100;
                              const qPct = restockSellingPrice > 0 ? Math.round((q / restockSellingPrice) * 1000) / 10 : 0;
                              setRestockMaxDiscountAmount(q);
                              setRestockMaxDiscountPercent(qPct);
                            }}
                            className="px-2 py-0.5 bg-slate-950 hover:bg-slate-800 text-cyan-300 text-[10px] font-bold rounded border border-cyan-500/40 cursor-pointer"
                          >
                            25% ලාභය (Rs. {formatLKR(Math.round((restockProfit * 0.25) * 100) / 100)})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestockMaxDiscountAmount(restockMaxAllowedDiscAmt);
                              setRestockMaxDiscountPercent(restockMaxAllowedDiscPct);
                            }}
                            className="px-2 py-0.5 bg-amber-950/80 hover:bg-amber-900 text-amber-300 text-[10px] font-bold rounded border border-amber-500/50 cursor-pointer"
                          >
                            50% ලාභය (Rs. {formatLKR(restockMaxAllowedDiscAmt)})
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-300 font-semibold flex items-center justify-between">
                            <span>වට්ටම් මුදල (Rs.):</span>
                            <span className="text-[9px] text-amber-400 font-mono">Max Rs. {formatLKR(restockMaxAllowedDiscAmt)}</span>
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={restockMaxAllowedDiscAmt}
                            disabled={restockProfit <= 0}
                            value={restockMaxDiscountAmount || ''}
                            onChange={(e) => handleRestockDiscAmtChange(e.target.value)}
                            placeholder="0.00"
                            className="w-full mt-1 bg-slate-950 text-amber-300 text-xs font-mono font-bold p-1.5 rounded-lg border border-slate-700 disabled:opacity-50"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-300 font-semibold flex items-center justify-between">
                            <span>වට්ටම් ප්‍රතිශතය (%):</span>
                            <span className="text-[9px] text-emerald-400 font-mono">Max {restockMaxAllowedDiscPct}%</span>
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            max={restockMaxAllowedDiscPct}
                            disabled={restockProfit <= 0}
                            value={restockMaxDiscountPercent || ''}
                            onChange={(e) => handleRestockDiscPctChange(e.target.value)}
                            placeholder="0%"
                            className="w-full mt-1 bg-slate-950 text-emerald-300 text-xs font-mono font-bold p-1.5 rounded-lg border border-slate-700 disabled:opacity-50"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestockModalItem(null)}
                className="px-3 bg-slate-800 hover:bg-slate-700 text-slate-300 py-3 rounded-xl text-xs font-semibold"
              >
                අවලංගු
              </button>
              <button
                type="button"
                onClick={() => {
                  const addQty = parseFloat(restockAmount) || 0;
                  const freeQty = parseFloat(restockFreeAmount) || 0;
                  if (addQty <= 0 && freeQty <= 0) {
                    alert('කරුණාකර වලංගු මිලදීගත් ප්‍රමාණයක් හෝ නොමිලේ ලැබුණු ප්‍රමාණයක් ඇතුළත් කරන්න.');
                    return;
                  }
                  addItemToRestockBatch(
                    restockModalItem,
                    addQty,
                    false,
                    updatePricesInRestock ? restockBuyingPrice : restockModalItem.buyingPrice,
                    updatePricesInRestock ? restockSellingPrice : restockModalItem.sellingPrice,
                    restockModalItem.barcode,
                    updatePricesInRestock ? restockMaxDiscountAmount : restockModalItem.maxDiscountAmount,
                    updatePricesInRestock ? restockMaxDiscountPercent : restockModalItem.maxDiscountPercent,
                    freeQty,
                    updatePricesInRestock && restockWholesalePrice > 0 ? restockWholesalePrice : restockModalItem.wholesalePrice
                  );
                  setRestockModalItem(null);
                  const freeTxt = freeQty > 0 ? ` [නොමිලේ: +${freeQty}]` : '';
                  setScanMessage({
                    type: 'success',
                    text: `📋 "${restockModalItem.nameSinhala}" (+${addQty} ${restockModalItem.unit}${freeTxt}) ලැබීම් ලැයිස්තුවට (Batch) එක්විය!`,
                  });
                }}
                className="bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
                title="තොග ලැබීම් ලැයිස්තුවට (Batch Queue) එක් කරන්න"
              >
                <ListPlus className="w-4 h-4" />
                <span>ලැබීම් ලැයිස්තුවට</span>
              </button>
              <button
                id="confirm-restock-btn"
                type="button"
                onClick={handleRestock}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-xl text-xs font-bold shadow-lg shadow-emerald-950 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>තොගයට එක්කරන්න</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED EDIT ITEM MODAL (භාණ්ඩය සංස්කරණය - නම, කාණ්ඩය, ඒකකය පමණි) */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-4 sm:p-5 shadow-2xl flex flex-col gap-3.5 animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm sm:text-base">
                    භාණ්ඩය සංස්කරණය (Edit Item)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    භාණ්ඩයේ නම, කාණ්ඩය සහ ඒකකය පමණක් වෙනස් කරන්න
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Read-only Barcode, Stock & Price Summary for Cashier Reference */}
            <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 text-[11px]">බාර්කෝඩ්:</span>
                  <span className="font-mono font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-2 py-0.5 rounded text-xs">
                    {editingItem.barcode}
                  </span>
                </div>
                <div className="text-right flex items-center gap-1.5">
                  <span className="text-slate-400 text-[11px]">වත්මන් තොගය:</span>
                  <span className="font-mono font-bold text-amber-300">
                    {editingItem.stockQuantity} {editingItem.unit}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/80 text-[11px]">
                <span className="text-slate-400">
                  සිල්ලර: <strong className="text-emerald-400 font-mono">Rs. {formatLKR(editingItem.sellingPrice)}</strong>
                  {' · '}
                  තොග: <strong className="text-amber-300 font-mono">{editingItem.wholesalePrice && editingItem.wholesalePrice > 0 ? `Rs. ${formatLKR(editingItem.wholesalePrice)}` : '—'}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = editingItem;
                    setEditingItem(null);
                    setManagingBatchesItem(target);
                  }}
                  className="text-sky-400 hover:text-sky-300 font-bold underline cursor-pointer"
                >
                  මිල / තොග වෙනස් කරන්න
                </button>
              </div>
            </div>

            {/* Form with ONLY Name, Category, and Unit */}
            <form onSubmit={handleSaveItem} className="flex flex-col gap-3">
              {/* Sinhala Name */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-slate-200 font-semibold flex items-center gap-1">
                    <span>භාණ්ඩයේ නම (සිංහලෙන්):</span>
                    <span className="text-rose-400 font-bold">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setAutoSinhalaTyping((prev) => !prev)}
                    className={`text-[10px] px-2 py-0.5 rounded border font-semibold transition-colors cursor-pointer ${
                      autoSinhalaTyping
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                    title="English අකුරු වලින් සිංහලෙන් Type කිරීම සක්‍රීය/අක්‍රීය කරන්න"
                  >
                    {autoSinhalaTyping ? 'Singlish → සිංහල ON' : 'Singlish → සිංහල OFF'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  autoFocus
                  value={formData.nameSinhala || ''}
                  onChange={handleSinhalaNameChange}
                  placeholder={autoSinhalaTyping ? 'English අකුරින් Type කරන්න (උදා: rathu kakulu / sini)' : 'උදා: ෆ්‍රෙෂ් චිකන් / රතු කැකුළු සහල්'}
                  className="w-full mt-1 bg-slate-950 text-slate-100 text-sm px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-indigo-500 placeholder-slate-500"
                />
              </div>

              {/* English Name */}
              <div>
                <label className="text-xs text-slate-300 font-semibold block mb-1">
                  භාණ්ඩයේ නම (English Name):
                </label>
                <input
                  type="text"
                  value={formData.nameEnglish || ''}
                  onChange={(e) => setFormData({ ...formData, nameEnglish: e.target.value })}
                  placeholder="e.g. Fresh Chicken / Red Kekulu Rice"
                  className="w-full bg-slate-950 text-slate-100 text-sm px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-indigo-500 placeholder-slate-500"
                />
              </div>

              {/* Category */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs text-slate-200 font-semibold">
                    කාණ්ඩය (Category):
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddingCategory((prev) => !prev)}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/40 font-bold transition-colors cursor-pointer"
                  >
                    + නව කාණ්ඩයක්
                  </button>
                </div>
                {isAddingCategory && (
                  <div className="mb-2 flex items-center gap-1.5 bg-slate-950 p-1.5 rounded-lg border border-emerald-500/40">
                    <input
                      type="text"
                      value={newCategoryInput}
                      onChange={(e) => setNewCategoryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateCustomCategory();
                        }
                      }}
                      placeholder="උදා: PVC Pipes / Power Tools / Cement"
                      className="flex-1 bg-slate-900 text-slate-100 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleCreateCustomCategory}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded cursor-pointer"
                    >
                      එක් කරන්න
                    </button>
                  </div>
                )}
                {/* Shop-Type Category Group Tabs */}
                <div className="flex flex-wrap items-center gap-1 mb-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryGroupFilter('all')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                      categoryGroupFilter === 'all'
                        ? 'bg-indigo-600 text-white border-indigo-400'
                        : 'bg-slate-950 text-slate-400 border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    සියල්ල
                  </button>
                  {groupedCategories.map((group) => {
                    const shortLabel = group.label.split(' / ')[0];
                    const active = categoryGroupFilter === group.id;
                    return (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => {
                          setCategoryGroupFilter(group.id);
                          if (!group.categories.some((c) => c === formData.category) && group.categories[0]) {
                            setFormData({ ...formData, category: group.categories[0] });
                          }
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-600 text-white border-amber-400'
                            : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-amber-500/60 hover:text-amber-200'
                        }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>
                <select
                  value={formData.category}
                  onChange={(e) =>
                    setFormData({ ...formData, category: e.target.value as ItemCategory })
                  }
                  className="w-full bg-slate-950 text-slate-100 text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-indigo-500"
                >
                  {filteredCategoryGroups.map((group) => (
                    <optgroup
                      key={group.id}
                      label={group.label}
                      className="bg-slate-900 text-amber-300 font-bold"
                    >
                      {group.categories.map((c) => (
                        <option key={c} value={c} className="bg-slate-950 text-slate-100 font-normal">
                          {c}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* Unit */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs text-slate-200 font-semibold">
                    ඒකකය (Unit):
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddingUnit((prev) => !prev)}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-sky-950/70 hover:bg-sky-900 text-sky-300 border border-sky-500/40 font-bold transition-colors cursor-pointer"
                  >
                    + නව ඒකකයක්
                  </button>
                </div>
                {isAddingUnit && (
                  <div className="mb-2 flex flex-col gap-1.5 bg-slate-950 p-2 rounded-lg border border-sky-500/40">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newUnitCodeInput}
                        onChange={(e) => setNewUnitCodeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateCustomUnit();
                          }
                        }}
                        placeholder="ඒකක කේතය (උදා: bundle, yard, sqft)"
                        className="flex-1 bg-slate-900 text-slate-100 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-sky-500"
                      />
                      <input
                        type="text"
                        value={newUnitLabelInput}
                        onChange={(e) => setNewUnitLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateCustomUnit();
                          }
                        }}
                        placeholder="නම (විකල්ප: මිටි)"
                        className="w-28 bg-slate-900 text-slate-100 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        onClick={handleCreateCustomUnit}
                        className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold rounded cursor-pointer shrink-0"
                      >
                        එක් කරන්න
                      </button>
                    </div>
                  </div>
                )}
                <select
                  value={formData.unit}
                  onChange={(e) => {
                    const u = e.target.value as ItemUnit;
                    setFormData({
                      ...formData,
                      unit: u,
                      isWeighed: u === 'kg' || u === 'g',
                    });
                  }}
                  className="w-full bg-slate-950 text-slate-100 text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-indigo-500"
                >
                  {unitOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Weight / Volume / Dimensions (Length, Width, Height, Meter) */}
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-cyan-300 font-semibold">
                    📏 බර / පරිමාව / මිනුම් (දිග, පළල, උස, මීටර්):
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddingSize((prev) => !prev)}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-cyan-950/70 hover:bg-cyan-900 text-cyan-300 border border-cyan-500/40 font-bold transition-colors cursor-pointer"
                  >
                    + නව ප්‍රමාණයක්
                  </button>
                </div>
                <input
                  type="text"
                  value={formData.netWeightVolume || ''}
                  onChange={(e) => setFormData({ ...formData, netWeightVolume: e.target.value })}
                  placeholder="උදා: 400g, 1L, 10m, 4×8ft, 10×4×2 m"
                  className="w-full bg-slate-950 text-cyan-200 text-xs font-semibold px-3 py-2 rounded-xl border border-cyan-800/60 focus:outline-none focus:border-cyan-400"
                />
                <div className="flex flex-wrap items-center gap-1">
                  {DEFAULT_MEASUREMENT_SYMBOLS.map((sym) => {
                    const matchedSuffix = String(formData.netWeightVolume || '')
                      .trim()
                      .match(/(sq\.?\s*ft|kg|ml|cm|mm|ft|in|g|l|m)$/i)?.[1]
                      ?.replace(/\s+/g, '')
                      ?.toLowerCase();
                    const isSelected = matchedSuffix === sym.toLowerCase();
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => applyNetWeightUnitSymbol(sym)}
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-mono font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-600 text-white border-cyan-400 shadow-sm'
                            : 'bg-slate-800 hover:bg-cyan-950 text-slate-200 hover:text-cyan-300 border-slate-700'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-12 gap-1.5 items-center bg-slate-900/90 p-1.5 rounded-lg border border-slate-800">
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">දිග (L):</label>
                    <input
                      type="text"
                      value={dimLength}
                      onChange={(e) => applyDimensionFields(e.target.value, dimWidth, dimHeight, dimUnit)}
                      placeholder="දිග"
                      className="w-full mt-0.5 bg-slate-950 text-slate-100 text-[11px] font-mono px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">පළල (W):</label>
                    <input
                      type="text"
                      value={dimWidth}
                      onChange={(e) => applyDimensionFields(dimLength, e.target.value, dimHeight, dimUnit)}
                      placeholder="පළල"
                      className="w-full mt-0.5 bg-slate-950 text-slate-100 text-[11px] font-mono px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">උස (H):</label>
                    <input
                      type="text"
                      value={dimHeight}
                      onChange={(e) => applyDimensionFields(dimLength, dimWidth, e.target.value, dimUnit)}
                      placeholder="උස"
                      className="w-full mt-0.5 bg-slate-950 text-slate-100 text-[11px] font-mono px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">මිනුම:</label>
                    <select
                      value={dimUnit}
                      onChange={(e) => applyDimensionFields(dimLength, dimWidth, dimHeight, e.target.value)}
                      className="w-full mt-0.5 bg-slate-950 text-cyan-300 text-[11px] font-mono font-bold px-1.5 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    >
                      {DIMENSION_UNITS.map((du) => (
                        <option key={du} value={du}>
                          {du === 'm' ? 'මීටර් (m)' : du === 'ft' ? 'අඩි (ft)' : du === 'in' ? 'අඟල් (in)' : du}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {isAddingSize && (
                  <div className="flex items-center gap-1.5 bg-slate-900 p-1.5 rounded-lg border border-cyan-500/40">
                    <input
                      type="text"
                      value={newSizeInput}
                      onChange={(e) => setNewSizeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateCustomSize();
                        }
                      }}
                      placeholder="නව ප්‍රමාණය (උදා: 6×4×2 m, 15m, 1/2 in)"
                      className="flex-1 bg-slate-950 text-cyan-200 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={handleCreateCustomSize}
                      className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold rounded cursor-pointer"
                    >
                      එක් කරන්න
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1">
                  {sizePresets.map((sz) => {
                    const isCustom = customSizes.some((cs) => cs.toLowerCase() === sz.toLowerCase());
                    const isActive = (formData.netWeightVolume || '').trim().toLowerCase() === sz.toLowerCase();
                    return (
                      <span key={sz} className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => setFormData((prev) => ({ ...prev, netWeightVolume: sz }))}
                          className={`text-[10px] px-1.5 py-0.5 border font-mono font-semibold transition-colors cursor-pointer ${
                            isCustom ? 'rounded-l border-r-0' : 'rounded'
                          } ${
                            isActive
                              ? 'bg-emerald-600 text-white border-emerald-400'
                              : 'bg-slate-800/90 hover:bg-slate-700 text-slate-300 border-slate-700'
                          }`}
                        >
                          {sz}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomSize(sz)}
                            title="මෙම අභිරුචි ප්‍රමාණය ඉවත් කරන්න"
                            className="text-[10px] px-1 py-0.5 rounded-r bg-slate-800 hover:bg-rose-900/80 text-slate-400 hover:text-rose-200 border border-slate-700 cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Online Store Item Visibility & Store Opt-In (hidden in offline standalone apps) */}
              {!isOfflineStandalone && (
                <div className="bg-sky-950/30 border border-sky-500/40 rounded-xl p-2.5 flex flex-col gap-2">
                  <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                    <div className="flex items-center gap-2 text-xs text-sky-200 font-semibold">
                      <ShoppingBag className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>Online Store හි පළ කරන්න (Show in Online Store)</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.onlineAvailable !== false}
                      onChange={(e) => setFormData({ ...formData, onlineAvailable: e.target.checked })}
                      className="w-4 h-4 accent-sky-500 cursor-pointer"
                    />
                  </label>
                  {storeSettings.enableOnlineStore === false && (
                    <label className="flex items-start gap-2 pt-2 border-t border-sky-800/40 cursor-pointer select-none text-[11px] text-amber-200">
                      <input
                        id="also-enable-store-for-online-checkbox"
                        type="checkbox"
                        checked={alsoEnableStoreForOnline}
                        onChange={(e) => setAlsoEnableStoreForOnline(e.target.checked)}
                        className="w-4 h-4 mt-0.5 accent-emerald-500 cursor-pointer shrink-0"
                      />
                      <span>
                        <strong>මෙම ආයතනයද Online Store වෙත සක්‍රීය කරන්න</strong> — (දැනට ඔබේ ආයතනය Private තත්ත්වයේ ඇත. පහත <strong>&quot;සුරැක Online Store වෙතත් එක් කරන්න&quot;</strong> බොත්තමෙන් හෝ මෙය ✓ කිරීමෙන් Online Store හි දිස්වේ.)
                      </span>
                    </label>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  අවලංගු කරන්න
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-950 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>යාවත්කාලීන කරන්න</span>
                </button>
                {!isOfflineStandalone && storeSettings.enableOnlineStore === false && (
                  <button
                    type="button"
                    id="save-edit-item-and-online-btn"
                    onClick={(e) => handleSaveItem(e, true)}
                    className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold shadow-md shadow-sky-950 flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>🌐 සුරැක Online Store වෙතත් එක් කරන්න</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD ITEM MODAL - Positioned to the left side as requested */}
      {(isAddModalOpen && !editingItem) && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-start bg-black/75 backdrop-blur-sm p-3 sm:p-5 sm:pl-6 md:pl-10 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-4 sm:p-5 shadow-2xl flex flex-col gap-3 max-h-[94vh] overflow-y-auto animate-in fade-in slide-in-from-left-4 duration-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm sm:text-base">
                    {editingItem ? 'භාණ්ඩය සංස්කරණය' : 'නව භාණ්ඩයක් තොගයට එක්කරන්න'}
                  </h3>
                  <p className="text-[10px] text-slate-400">Add or Edit Product in Inventory</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsAddModalOpen(false);
                  setEditingItem(null);
                  setAddModalNotice('');
                }}
                className="text-slate-400 hover:text-white font-bold text-base p-1"
              >
                ✕
              </button>
            </div>

            {/* Notice if opened via barcode scan */}
            {addModalNotice && (
              <div className="p-2.5 bg-emerald-950/60 border border-emerald-500/50 rounded-lg text-xs text-emerald-200 font-semibold flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{addModalNotice}</span>
              </div>
            )}

            {/* Current Stock & Sales Overview for Editing Item */}
            {editingItem && (() => {
              const editingStats =
                itemSalesStats[editingItem.id] ||
                (editingItem.barcode ? itemSalesStats[editingItem.barcode] : undefined);
              return (
                <div className="p-3 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950/50 rounded-xl border border-indigo-500/40 shadow-lg flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-300">
                      <Package className="w-4 h-4 text-indigo-400" />
                      <span>වත්මන් පවතින තොගය හා විකුණුම් විස්තර:</span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-900/60 border border-indigo-700/50 text-indigo-200 font-bold">
                      #{editingItem.itemNumber || '-'} {editingItem.barcode}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                      <div className="text-[10px] text-slate-400 font-medium">වත්මන් තොගය</div>
                      <div className="text-sm font-black font-mono text-emerald-400 mt-0.5">
                        {editingItem.isWeighed
                          ? editingItem.stockQuantity.toFixed(2)
                          : editingItem.stockQuantity}{' '}
                        <span className="text-[10px] text-slate-400 font-normal">
                          {editingItem.unit}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                      <div className="text-[10px] text-slate-400 font-medium">මුළු විකිණූ ප්‍රමාණය</div>
                      <div className="text-sm font-black font-mono text-cyan-400 mt-0.5">
                        {editingStats
                          ? (editingItem.isWeighed
                              ? editingStats.totalSold.toFixed(2)
                              : editingStats.totalSold)
                          : 0}{' '}
                        <span className="text-[10px] text-slate-400 font-normal">
                          {editingItem.unit}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                      <div className="text-[10px] text-slate-400 font-medium">විකුණුම් ආදායම</div>
                      <div className="text-sm font-black font-mono text-amber-300 mt-0.5">
                        Rs. {formatLKR(editingStats ? editingStats.totalRevenue : 0)}
                      </div>
                    </div>

                    <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                      <div className="text-[10px] text-slate-400 font-medium">විකුණුම් බිල්පත්</div>
                      <div className="text-sm font-black font-mono text-purple-300 mt-0.5">
                        {editingStats ? editingStats.billsCount : 0} බිල්පත්
                      </div>
                    </div>
                  </div>

                  <div className="text-[10px] text-indigo-300/80 bg-indigo-950/40 p-1.5 rounded border border-indigo-900/50 flex items-center justify-between">
                    <span>🛡️ භාණ්ඩයේ මිල හෝ නම සංශෝධනය කිරීමේදී පැරණි තොගය හෝ විකුණුම් වාර්තා මැකී නොයයි.</span>
                    {editingStats?.lastSoldDate && (
                      <span className="font-mono text-slate-400">
                        අවසන් විකුණුම: {editingStats.lastSoldDate}
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleSaveItem} className="flex flex-col gap-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {/* Sequential Item Number */}
                <div>
                  <label className="text-[11px] text-slate-300 font-semibold">අනු අංකය (#):</label>
                  <input
                    type="number"
                    min="1"
                    value={formData.itemNumber || ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        itemNumber: parseInt(e.target.value, 10) || undefined,
                      })
                    }
                    placeholder="උදා: 1"
                    className="w-full mt-1 bg-slate-950 text-indigo-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Barcode (Optional — Not Required Right Now) */}
                <div>
                  <label className="text-[11px] text-slate-300 font-semibold flex items-center justify-between">
                    <span>බාර්කෝඩ් අංකය (විකල්පයි — දැනට අවශ්‍ය නැත):</span>
                  </label>
                  <input
                    type="text"
                    value={formData.barcode || ''}
                    onChange={(e) => {
                      // Digits on barcode - purely numeric of any length
                      const digitsOnly = e.target.value.replace(/\D/g, '');
                      setFormData({ ...formData, barcode: digitsOnly });
                    }}
                    placeholder="දැනට හිස්ව තැබිය හැක (Optional)"
                    className="w-full mt-1 bg-slate-950 text-emerald-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 placeholder:text-slate-500 placeholder:font-normal"
                  />
                  {formData.barcode && (
                    <div className="text-[10px] text-emerald-400 mt-0.5 font-medium font-mono flex items-center justify-between">
                      <span>✓ බාර්කෝඩ් අංකය: {formData.barcode}</span>
                      <span className="text-slate-400">({formData.barcode.length} digits)</span>
                    </div>
                  )}
                  {!editingItem && formData.barcode && (() => {
                    const clean = formData.barcode.trim();
                    const existing = clean ? items.find((i) => i.barcode.trim() === clean) : undefined;
                    if (!existing) return null;
                    return (
                      <div className="mt-2 p-2 bg-amber-950/50 border border-amber-500/50 rounded-lg text-xs text-amber-200 flex flex-col gap-1">
                        <div className="flex items-center justify-between font-bold text-amber-300">
                          <span>⚠️ මෙම Barcode අංකය දැනටමත් පවතී!</span>
                          <span className="text-[10px] bg-amber-900/60 text-amber-200 px-1.5 py-0.5 rounded font-mono">
                            #{existing.itemNumber}
                          </span>
                        </div>
                        <div className="text-slate-100 font-semibold text-xs">
                          {existing.nameSinhala}
                        </div>
                        <div className="text-[11px] text-slate-300">
                          පැවති මිල: ගැනුම් <strong className="text-slate-100 font-mono">Rs. {formatLKR(existing.buyingPrice)}</strong> | විකුණුම් <strong className="text-amber-300 font-mono">Rs. {formatLKR(existing.sellingPrice)}</strong> (පවතින තොගය: {existing.stockQuantity} {existing.unit})
                        </div>
                        <div className="text-[10px] text-emerald-400 font-medium">
                          💡 මෙම පෝරමය සුරැකූ විට, ඔබ ඇතුළත් කරන ප්‍රමාණය සහ නව මිල මෙම භාණ්ඩයේම නව මිල කාණ්ඩයක් (New Price Batch) ලෙස එකතු වේ!
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Category */}
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <label className="text-[11px] text-slate-300 font-semibold">කාණ්ඩය:</label>
                    <button
                      type="button"
                      onClick={() => setIsAddingCategory((prev) => !prev)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/40 font-bold cursor-pointer"
                      title="නව කාණ්ඩයක් එක් කරන්න"
                    >
                      + නව කාණ්ඩයක්
                    </button>
                  </div>
                  <select
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({ ...formData, category: e.target.value as ItemCategory })
                    }
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                  >
                    {groupedCategories.map((group) => (
                      <optgroup
                        key={group.id}
                        label={group.label}
                        className="bg-slate-900 text-amber-300 font-bold"
                      >
                        {group.categories.map((c) => (
                          <option key={c} value={c} className="bg-slate-950 text-slate-100 font-normal">
                            {c}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>

              {isAddingCategory && (
                <div className="flex items-center gap-1.5 bg-slate-950 p-2 rounded-lg border border-emerald-500/40">
                  <input
                    type="text"
                    value={newCategoryInput}
                    onChange={(e) => setNewCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateCustomCategory();
                      }
                    }}
                    placeholder="නව කාණ්ඩයේ නම (උදා: PVC Pipes / Power Tools / Iron & Steel)"
                    className="flex-1 bg-slate-900 text-slate-100 text-xs px-2.5 py-1.5 rounded border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleCreateCustomCategory}
                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded cursor-pointer shrink-0"
                  >
                    එක් කරන්න
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingCategory(false)}
                    className="px-2 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] rounded cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Sinhala Name */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-300 font-semibold">භාණ්ඩයේ නම (සිංහලෙන්):</label>
                  <button
                    type="button"
                    onClick={() => setAutoSinhalaTyping((prev) => !prev)}
                    className={`text-[10px] px-2 py-0.5 rounded border font-semibold transition-colors cursor-pointer ${
                      autoSinhalaTyping
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                    title="English අකුරු වලින් සිංහලෙන් Type කිරීම සක්‍රීය/අක්‍රීය කරන්න"
                  >
                    {autoSinhalaTyping ? 'Singlish → සිංහල ON' : 'Singlish → සිංහල OFF'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  autoFocus={!editingItem}
                  value={formData.nameSinhala || ''}
                  onChange={handleSinhalaNameChange}
                  placeholder={autoSinhalaTyping ? 'English අකුරින් Type කරන්න (උදා: rathu kakulu / sini)' : 'උදා: ෆ්‍රෙෂ් චිකන් / රතු කැකුළු සහල්'}
                  className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* English Name & Low Stock Alert */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-300 font-semibold">නම (English):</label>
                  <input
                    type="text"
                    value={formData.nameEnglish || ''}
                    onChange={(e) => setFormData({ ...formData, nameEnglish: e.target.value })}
                    placeholder="e.g. Fresh Chicken / Red Kekulu Rice"
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-300 font-semibold">
                    අඩු තොග සීමාව:
                  </label>
                  <input
                    type="number"
                    value={formData.minStockAlert || 5}
                    onChange={(e) =>
                      setFormData({ ...formData, minStockAlert: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Unit & Net Weight / Volume / Dimensions (Hardware + Grocery) */}
              <div className="flex flex-col gap-2 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-12 sm:col-span-5">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-[11px] text-slate-300 font-semibold truncate">ඒකකය (Unit):</label>
                      <button
                        type="button"
                        onClick={() => setIsAddingUnit((prev) => !prev)}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-sky-950/70 hover:bg-sky-900 text-sky-300 border border-sky-500/40 font-bold cursor-pointer shrink-0"
                        title="නව ඒකකයක් එක් කරන්න"
                      >
                        + නව ඒකකයක්
                      </button>
                    </div>
                    <select
                      value={formData.unit}
                      onChange={(e) => {
                        const u = e.target.value as ItemUnit;
                        setFormData({
                          ...formData,
                          unit: u,
                          isWeighed: u === 'kg' || u === 'g',
                        });
                      }}
                      className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-2 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                    >
                      {unitOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-12 sm:col-span-7">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-[11px] text-cyan-300 font-semibold truncate">
                        📏 බර / පරිමාව / මිනුම් (දිග, පළල, උස, මීටර්):
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsAddingSize((prev) => !prev)}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border border-cyan-500/40 font-bold cursor-pointer shrink-0"
                        title="නව කාණ්ඩ/ඒකක ප්‍රමාණයක් එක් කරන්න"
                      >
                        + නව ප්‍රමාණයක්
                      </button>
                    </div>
                    <input
                      type="text"
                      value={formData.netWeightVolume || ''}
                      onChange={(e) => setFormData({ ...formData, netWeightVolume: e.target.value })}
                      placeholder="400g / 1L / 10m / 4×8ft / 10×4×2 m"
                      className="w-full mt-1 bg-slate-950 text-cyan-200 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-cyan-800/60 focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                {/* Inline New Unit Form */}
                {isAddingUnit && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-2 rounded-lg border border-sky-500/40">
                    <input
                      type="text"
                      value={newUnitCodeInput}
                      onChange={(e) => setNewUnitCodeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateCustomUnit();
                        }
                      }}
                      placeholder="ඒකකය (උදා: yard, bundle, liter)"
                      className="flex-1 min-w-[110px] bg-slate-950 text-slate-100 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-sky-500"
                    />
                    <input
                      type="text"
                      value={newUnitLabelInput}
                      onChange={(e) => setNewUnitLabelInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateCustomUnit();
                        }
                      }}
                      placeholder="සිංහල නම (විකල්ප: යාර)"
                      className="w-28 bg-slate-950 text-slate-100 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={handleCreateCustomUnit}
                      className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold rounded cursor-pointer"
                    >
                      එක් කරන්න
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingUnit(false)}
                      className="px-2 py-1 bg-slate-800 text-slate-300 text-[11px] rounded cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {/* Quick Unit Symbols (Weight, Volume, Length/Meter/Hardware) */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-slate-400 mr-0.5">මිනුම් ඒකක:</span>
                  {DEFAULT_MEASUREMENT_SYMBOLS.map((sym) => {
                    const matchedSuffix = String(formData.netWeightVolume || '')
                      .trim()
                      .match(/(sq\.?\s*ft|kg|ml|cm|mm|ft|in|g|l|m)$/i)?.[1]
                      ?.replace(/\s+/g, '')
                      ?.toLowerCase();
                    const isSelected = matchedSuffix === sym.toLowerCase();
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => applyNetWeightUnitSymbol(sym)}
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-mono font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-600 text-white border-cyan-400 shadow-sm'
                            : 'bg-slate-800 hover:bg-cyan-950 text-slate-200 hover:text-cyan-300 border-slate-700'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>

                {/* Dimensions Builder: දිග (Length), පළල (Width), උස (Height), මීටර් (Meter) */}
                <div className="grid grid-cols-12 gap-1.5 items-center bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">දිග (L):</label>
                    <input
                      type="text"
                      value={dimLength}
                      onChange={(e) => applyDimensionFields(e.target.value, dimWidth, dimHeight, dimUnit)}
                      placeholder="දිග"
                      className="w-full mt-0.5 bg-slate-950 text-slate-100 text-[11px] font-mono px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">පළල (W):</label>
                    <input
                      type="text"
                      value={dimWidth}
                      onChange={(e) => applyDimensionFields(dimLength, e.target.value, dimHeight, dimUnit)}
                      placeholder="පළල"
                      className="w-full mt-0.5 bg-slate-950 text-slate-100 text-[11px] font-mono px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">උස (H):</label>
                    <input
                      type="text"
                      value={dimHeight}
                      onChange={(e) => applyDimensionFields(dimLength, dimWidth, e.target.value, dimUnit)}
                      placeholder="උස"
                      className="w-full mt-0.5 bg-slate-950 text-slate-100 text-[11px] font-mono px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-slate-400 block">මිනුම:</label>
                    <select
                      value={dimUnit}
                      onChange={(e) => applyDimensionFields(dimLength, dimWidth, dimHeight, e.target.value)}
                      className="w-full mt-0.5 bg-slate-950 text-cyan-300 text-[11px] font-mono font-bold px-1.5 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    >
                      {DIMENSION_UNITS.map((du) => (
                        <option key={du} value={du}>
                          {du === 'm' ? 'මීටර් (m)' : du === 'ft' ? 'අඩි (ft)' : du === 'in' ? 'අඟල් (in)' : du}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Inline New Size / Measurement Amount Form */}
                {isAddingSize && (
                  <div className="flex items-center gap-1.5 bg-slate-900 p-2 rounded-lg border border-cyan-500/40">
                    <input
                      type="text"
                      value={newSizeInput}
                      onChange={(e) => setNewSizeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateCustomSize();
                        }
                      }}
                      placeholder="නව ප්‍රමාණය (උදා: 6×4×2 m, 15m, 100kg, 1/2 in)"
                      className="flex-1 bg-slate-950 text-cyan-200 text-xs px-2 py-1 rounded border border-slate-700 focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={handleCreateCustomSize}
                      className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold rounded cursor-pointer"
                    >
                      එක් කරන්න
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingSize(false)}
                      className="px-2 py-1 bg-slate-800 text-slate-300 text-[11px] rounded cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {/* Quick Size / Amount Presets */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-slate-400 mr-0.5">ප්‍රමාණ:</span>
                  {sizePresets.map((sz) => {
                    const isCustom = customSizes.some((cs) => cs.toLowerCase() === sz.toLowerCase());
                    const isActive = (formData.netWeightVolume || '').trim().toLowerCase() === sz.toLowerCase();
                    return (
                      <span key={sz} className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => setFormData((prev) => ({ ...prev, netWeightVolume: sz }))}
                          className={`text-[10px] px-1.5 py-0.5 border font-mono font-semibold transition-colors cursor-pointer ${
                            isCustom ? 'rounded-l border-r-0' : 'rounded'
                          } ${
                            isActive
                              ? 'bg-emerald-600 text-white border-emerald-400'
                              : 'bg-slate-800/90 hover:bg-slate-700 text-slate-300 border-slate-700'
                          }`}
                        >
                          {sz}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomSize(sz)}
                            title="මෙම අභිරුචි ප්‍රමාණය ඉවත් කරන්න"
                            className="text-[10px] px-1 py-0.5 rounded-r bg-slate-800 hover:bg-rose-900/80 text-slate-400 hover:text-rose-200 border border-slate-700 cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Prices, Quantity, and Profit Analysis */}
              {(() => {
                const formBuy = Number(formData.buyingPrice) || 0;
                const formSell = Number(formData.sellingPrice) || 0;
                const formProfit = Math.round((formSell - formBuy) * 100) / 100;
                const formProfitPct = formBuy > 0
                  ? Math.round((formProfit / formBuy) * 1000) / 10
                  : (formSell > 0 ? 100 : 0);
                const formMaxAllowedDiscAmt = formProfit > 0
                  ? Math.round((formProfit * 0.5) * 100) / 100
                  : 0;
                const formMaxAllowedDiscPct = formSell > 0 && formMaxAllowedDiscAmt > 0
                  ? Math.round((formMaxAllowedDiscAmt / formSell) * 1000) / 10
                  : 0;

                const handleBuyingChange = (val: number) => {
                  const newProfit = Math.round((formSell - val) * 100) / 100;
                  const newMaxDisc = newProfit > 0 ? Math.round((newProfit * 0.5) * 100) / 100 : 0;
                  let currAmt = Number(formData.maxDiscountAmount) || 0;
                  let currPct = Number(formData.maxDiscountPercent) || 0;
                  if (currAmt > newMaxDisc) {
                    currAmt = newMaxDisc;
                    currPct = formSell > 0 && currAmt > 0 ? Math.round((currAmt / formSell) * 1000) / 10 : 0;
                  }
                  setFormData({
                    ...formData,
                    buyingPrice: val,
                    maxDiscountAmount: currAmt,
                    maxDiscountPercent: currPct,
                  });
                };

                const handleSellingChange = (val: number) => {
                  const newProfit = Math.round((val - formBuy) * 100) / 100;
                  const newMaxDisc = newProfit > 0 ? Math.round((newProfit * 0.5) * 100) / 100 : 0;
                  let currAmt = Number(formData.maxDiscountAmount) || 0;
                  let currPct = Number(formData.maxDiscountPercent) || 0;
                  if (currAmt > newMaxDisc) {
                    currAmt = newMaxDisc;
                  }
                  currPct = val > 0 && currAmt > 0 ? Math.round((currAmt / val) * 1000) / 10 : 0;
                  setFormData({
                    ...formData,
                    sellingPrice: val,
                    maxDiscountAmount: currAmt,
                    maxDiscountPercent: currPct,
                  });
                };

                const isOverLimit =
                  (Number(formData.maxDiscountAmount) || 0) > formMaxAllowedDiscAmt + 0.05 ||
                  (Number(formData.maxDiscountPercent) || 0) > formMaxAllowedDiscPct + 0.05 ||
                  (formMaxAllowedDiscAmt <= 0 && ((Number(formData.maxDiscountAmount) || 0) > 0 || (Number(formData.maxDiscountPercent) || 0) > 0));

                const handleDiscAmountInput = (val: string) => {
                  if (val === '') {
                    setFormData({ ...formData, maxDiscountAmount: 0, maxDiscountPercent: 0 });
                    return;
                  }
                  let amt = parseFloat(val) || 0;
                  if (amt < 0) amt = 0;
                  const pct = formSell > 0 && amt > 0 ? Math.round((amt / formSell) * 1000) / 10 : 0;
                  setFormData({
                    ...formData,
                    maxDiscountAmount: amt,
                    maxDiscountPercent: pct,
                  });
                };

                const handleDiscPercentInput = (val: string) => {
                  if (val === '') {
                    setFormData({ ...formData, maxDiscountAmount: 0, maxDiscountPercent: 0 });
                    return;
                  }
                  let pct = parseFloat(val) || 0;
                  if (pct < 0) pct = 0;
                  const amt = formSell > 0 ? Math.round(((formSell * pct) / 100) * 100) / 100 : 0;
                  setFormData({
                    ...formData,
                    maxDiscountPercent: pct,
                    maxDiscountAmount: amt,
                  });
                };

                return (
                  <>
                    {/* Option to enter both Old Stock Price and New Stock Price when creating a new item */}
                    {!editingItem && (
                      <div className="p-3 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950/60 rounded-xl border border-indigo-500/50 flex flex-col gap-2.5">
                        <label className="flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={hasOldAndNewBatchesInAdd}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setHasOldAndNewBatchesInAdd(checked);
                              if (checked) {
                                setAddOldBatchSellingPrice(formData.sellingPrice || '');
                                setAddOldBatchBuyingPrice(formData.buyingPrice || '');
                                setAddOldBatchQty(formData.stockQuantity || '');
                              }
                            }}
                            className="w-4 h-4 rounded text-indigo-500 focus:ring-indigo-400 bg-slate-900 border-slate-700"
                          />
                          <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
                            <Boxes className="w-4 h-4 text-indigo-400" />
                            <span>මෙම භාණ්ඩයට පැරණි තොග මිල සහ නව තොග මිල (මිල කාණ්ඩ 2 ක්) එකතු කරන්න</span>
                          </div>
                        </label>

                        {hasOldAndNewBatchesInAdd && (
                          <div className="flex flex-col gap-3 pt-2 border-t border-slate-800">
                            {/* Old Stock Box */}
                            <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-700 flex flex-col gap-2">
                              <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                                <span>📦 පැරණි තොගය (Old Stock):</span>
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                <div>
                                  <label className="text-[10px] text-amber-300 font-semibold block mb-0.5">පැරණි විකුණුම් (Rs.):</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={addOldBatchSellingPrice}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddOldBatchSellingPrice(val);
                                    }}
                                    placeholder="උදා: 240.00"
                                    className="w-full bg-slate-950 text-amber-300 font-mono font-bold text-xs px-2 py-1.5 rounded-lg border border-amber-500/50 focus:outline-none focus:border-amber-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-slate-400 font-semibold block mb-0.5">පැරණි ගැනුම් (Rs.):</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={addOldBatchBuyingPrice}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddOldBatchBuyingPrice(val);
                                    }}
                                    placeholder="උදා: 200.00"
                                    className="w-full bg-slate-950 text-slate-200 font-mono text-xs px-2 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-indigo-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-indigo-300 font-semibold block mb-0.5">පැරණි තොග මිල (Rs.):</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={addOldBatchWholesalePrice}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddOldBatchWholesalePrice(val);
                                    }}
                                    placeholder="උදා: 220.00"
                                    className="w-full bg-slate-950 text-indigo-300 font-mono text-xs px-2 py-1.5 rounded-lg border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-emerald-300 font-semibold block mb-0.5">මිලදීගත් තොගය ({formData.unit}):</label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={addOldBatchQty}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddOldBatchQty(val);
                                      setFormData((prev) => ({
                                        ...prev,
                                        stockQuantity: (Number(val) || 0) + (Number(addOldBatchFreeQty) || 0) + (Number(addNewBatchQty) || 0) + (Number(addNewBatchFreeQty) || 0),
                                      }));
                                    }}
                                    placeholder="උදා: 15"
                                    className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-xs px-2 py-1.5 rounded-lg border border-emerald-500/50 focus:outline-none focus:border-emerald-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-amber-300 font-semibold block mb-0.5">නොමිලේ ({formData.unit}):</label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={addOldBatchFreeQty}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddOldBatchFreeQty(val);
                                      setFormData((prev) => ({
                                        ...prev,
                                        stockQuantity: (Number(addOldBatchQty) || 0) + (Number(val) || 0) + (Number(addNewBatchQty) || 0) + (Number(addNewBatchFreeQty) || 0),
                                      }));
                                    }}
                                    placeholder="0"
                                    className="w-full bg-slate-950 text-amber-300 font-mono text-xs px-2 py-1.5 rounded-lg border border-amber-500/50 focus:outline-none focus:border-amber-400"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* New Stock Box */}
                            <div className="p-2.5 rounded-lg bg-indigo-950/40 border border-indigo-600/50 flex flex-col gap-2">
                              <span className="text-[11px] font-bold text-indigo-300 flex items-center gap-1">
                                <span>✨ නව තොගය (New Stock):</span>
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                <div>
                                  <label className="text-[10px] text-amber-300 font-semibold block mb-0.5">නව විකුණුම් (Rs.):</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={addNewBatchSellingPrice}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddNewBatchSellingPrice(val);
                                      if (val !== '') {
                                        setFormData((prev) => ({ ...prev, sellingPrice: Number(val) }));
                                      }
                                    }}
                                    placeholder="උදා: 280.00"
                                    className="w-full bg-slate-950 text-amber-300 font-mono font-bold text-xs px-2 py-1.5 rounded-lg border border-amber-500/50 focus:outline-none focus:border-amber-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-slate-400 font-semibold block mb-0.5">නව ගැනුම් (Rs.):</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={addNewBatchBuyingPrice}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddNewBatchBuyingPrice(val);
                                      if (val !== '') {
                                        setFormData((prev) => ({ ...prev, buyingPrice: Number(val) }));
                                      }
                                    }}
                                    placeholder="උදා: 230.00"
                                    className="w-full bg-slate-950 text-slate-200 font-mono text-xs px-2 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-indigo-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-indigo-300 font-semibold block mb-0.5">නව තොග මිල (Rs.):</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={addNewBatchWholesalePrice}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddNewBatchWholesalePrice(val);
                                      if (val !== '') {
                                        setFormData((prev) => ({ ...prev, wholesalePrice: Number(val) }));
                                      }
                                    }}
                                    placeholder="උදා: 260.00"
                                    className="w-full bg-slate-950 text-indigo-300 font-mono text-xs px-2 py-1.5 rounded-lg border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-emerald-300 font-semibold block mb-0.5">මිලදීගත් තොගය ({formData.unit}):</label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={addNewBatchQty}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddNewBatchQty(val);
                                      setFormData((prev) => ({
                                        ...prev,
                                        stockQuantity: (Number(addOldBatchQty) || 0) + (Number(addOldBatchFreeQty) || 0) + (Number(val) || 0) + (Number(addNewBatchFreeQty) || 0),
                                      }));
                                    }}
                                    placeholder="උදා: 50"
                                    className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-xs px-2 py-1.5 rounded-lg border border-emerald-500/50 focus:outline-none focus:border-emerald-400"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-amber-300 font-semibold block mb-0.5">නොමිලේ ලැබුණ ({formData.unit}):</label>
                                  <input
                                    type="number"
                                    step="any"
                                    value={addNewBatchFreeQty}
                                    onChange={(e) => {
                                      const val = e.target.value === '' ? '' : parseFloat(e.target.value) || 0;
                                      setAddNewBatchFreeQty(val);
                                      setFormData((prev) => ({
                                        ...prev,
                                        stockQuantity: (Number(addOldBatchQty) || 0) + (Number(addOldBatchFreeQty) || 0) + (Number(addNewBatchQty) || 0) + (Number(val) || 0),
                                      }));
                                    }}
                                    placeholder="0"
                                    className="w-full bg-slate-950 text-amber-300 font-mono text-xs px-2 py-1.5 rounded-lg border border-amber-500/50 focus:outline-none focus:border-amber-400"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="p-2 bg-indigo-950/30 rounded-lg border border-indigo-700/40 text-[11px] text-indigo-200 flex justify-between items-center font-mono">
                              <span>මුළු තොගය: <strong>{(Number(addOldBatchQty) || 0) + (Number(addOldBatchFreeQty) || 0) + (Number(addNewBatchQty) || 0) + (Number(addNewBatchFreeQty) || 0)} {formData.unit}</strong></span>
                              <span>කාණ්ඩ 2 ක් සුරැකේ (පැරණි & නව මිල)</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Requirements 1, 3, & 6: Stock Increase & Price Tier Controls for Editing Item */}
                    {editingItem && (() => {
                      const isPriceDifferent = Math.abs((Number(formData.sellingPrice) || 0) - editingItem.sellingPrice) >= 0.01;
                      return (
                        <div className="flex flex-col gap-2.5">
                          {/* Requirement 6: Input box to add stock to existing price: "පවතින මිලට තොගයක් එකතු කරන්න" */}
                          <div className="p-3 bg-gradient-to-r from-emerald-950/70 via-slate-900 to-emerald-950/50 border-2 border-emerald-500/60 rounded-xl shadow-lg flex flex-col gap-2">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                                <Plus className="w-4 h-4 text-emerald-400" />
                                <span>පවතින මිලට තොගයක් එකතු කරන්න (Add Stock at Current Price):</span>
                              </label>
                              <span className="text-[10px] text-emerald-400 font-mono font-bold bg-emerald-950 px-2 py-0.5 rounded border border-emerald-700/60">
                                වත්මන් විකුණුම්: Rs. {formatLKR(editingItem.sellingPrice)} (තොගය: {editingItem.stockQuantity} {editingItem.unit})
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="text-[10px] text-slate-300 font-semibold block mb-0.5">
                                  එකතු කරන තොග ප්‍රමාණය ({formData.unit}):
                                </span>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={addStockExistingPriceQty}
                                  onChange={(e) => setAddStockExistingPriceQty(e.target.value)}
                                  placeholder="උදා: 10"
                                  className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-xs px-2.5 py-1.5 rounded-lg border border-emerald-500/60 focus:outline-none focus:border-emerald-400 placeholder:text-slate-600"
                                />
                              </div>
                              <div>
                                <span className="text-[10px] text-amber-300 font-semibold block mb-0.5">
                                  නොමිලේ ලැබුණ ප්‍රමාණය ({formData.unit}):
                                </span>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={addStockExistingPriceFreeQty}
                                  onChange={(e) => setAddStockExistingPriceFreeQty(e.target.value)}
                                  placeholder="0"
                                  className="w-full bg-slate-950 text-amber-300 font-mono text-xs px-2.5 py-1.5 rounded-lg border border-amber-600/50 focus:outline-none focus:border-amber-400 placeholder:text-slate-600"
                                />
                              </div>
                            </div>

                            {((parseFloat(addStockExistingPriceQty) || 0) > 0 || (parseFloat(addStockExistingPriceFreeQty) || 0) > 0) && (
                              <div className="text-[11px] font-mono text-emerald-300 bg-emerald-950/80 px-2 py-1 rounded border border-emerald-600/60 flex items-center justify-between">
                                <span>නව තොග එකතුව:</span>
                                <strong>
                                  {editingItem.stockQuantity} + {(parseFloat(addStockExistingPriceQty) || 0) + (parseFloat(addStockExistingPriceFreeQty) || 0)} = {editingItem.stockQuantity + (parseFloat(addStockExistingPriceQty) || 0) + (parseFloat(addStockExistingPriceFreeQty) || 0)} {formData.unit}
                                </strong>
                              </div>
                            )}
                          </div>

                          {/* Requirements 1 & 3: New Price Detected Card */}
                          {isPriceDifferent && (
                            <div className="p-3 bg-gradient-to-r from-amber-950/60 via-slate-900 to-indigo-950/60 border-2 border-amber-500/70 rounded-xl shadow-lg flex flex-col gap-2.5 animate-in fade-in duration-200">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                                  <Sparkles className="w-4 h-4 text-amber-400" />
                                  <span>නව මිලකට භාණ්ඩ ලැබීම (New Price Stock Entry)</span>
                                </div>
                                <span className="text-[10px] bg-amber-900/80 text-amber-200 px-2 py-0.5 rounded font-mono font-bold">
                                  නව මිල: Rs. {formatLKR(Number(formData.sellingPrice) || 0)}
                                </span>
                              </div>

                              <div className="text-xs text-slate-300 bg-slate-950/80 p-2 rounded-lg border border-slate-800 flex flex-col gap-1">
                                <div className="flex items-center justify-between">
                                  <span>📦 පැරණි මිල (Old Price):</span>
                                  <strong className="text-amber-300 font-mono">Rs. {formatLKR(editingItem.sellingPrice)}</strong>
                                </div>
                                <div className="flex items-center justify-between">
                                  <span>පැරණි තොගය (Old Stock):</span>
                                  <strong className="text-emerald-400 font-mono">
                                    {editingItem.stockQuantity} {editingItem.unit} (සුරක්ෂිතව තබාගැනේ)
                                  </strong>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="text-[10px] text-amber-300 font-semibold block mb-0.5">
                                    නව මිලට ලැබුණු තොග ප්‍රමාණය ({formData.unit}):
                                  </span>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={newPriceReceivedQty}
                                    onChange={(e) => setNewPriceReceivedQty(e.target.value)}
                                    placeholder="උදා: 20"
                                    className="w-full bg-slate-950 text-amber-300 font-mono font-bold text-xs px-2.5 py-1.5 rounded-lg border border-amber-500/60 focus:outline-none focus:border-amber-400 placeholder:text-slate-600"
                                  />
                                </div>
                                <div>
                                  <span className="text-[10px] text-emerald-300 font-semibold block mb-0.5">
                                    නව තොගයේ නොමිලේ ({formData.unit}):
                                  </span>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={newPriceReceivedFreeQty}
                                    onChange={(e) => setNewPriceReceivedFreeQty(e.target.value)}
                                    placeholder="0"
                                    className="w-full bg-slate-950 text-emerald-300 font-mono text-xs px-2.5 py-1.5 rounded-lg border border-emerald-600/50 focus:outline-none focus:border-emerald-400 placeholder:text-slate-600"
                                  />
                                </div>
                              </div>

                              <div className="p-2 bg-indigo-950/50 border border-indigo-500/40 rounded-lg text-xs font-mono text-indigo-200 flex justify-between items-center">
                                <span>මුළු තොගය (පැරණි + නව එකතුව):</span>
                                <strong className="text-sm font-bold text-emerald-300">
                                  {editingItem.stockQuantity} + {Number(newPriceReceivedQty) || 0} = {editingItem.stockQuantity + (Number(newPriceReceivedQty) || 0)} {editingItem.unit}
                                </strong>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Dedicated Batches Section for Editing Item (පැරණි හා නව මිල කාණ්ඩ කළමනාකරණය) */}
                    {editingItem && (
                      <div className="p-3 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950/70 rounded-xl border border-indigo-500/50 shadow-md flex flex-col gap-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-300">
                            <Boxes className="w-4 h-4 text-indigo-400" />
                            <span>මිල කාණ්ඩ (Price Batches):</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-900/60 border border-indigo-700/50 text-indigo-200 font-bold">
                              වත්මන් විකුණුම්: Rs. {formatLKR(editingItem.sellingPrice)}
                            </span>
                            {editingItem.wholesalePrice !== undefined && editingItem.wholesalePrice > 0 && (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950/80 border border-indigo-600/50 text-indigo-300 font-bold">
                                තොග: Rs. {formatLKR(editingItem.wholesalePrice)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Existing Batches Display */}
                        {editingItem.batches && editingItem.batches.length > 0 ? (
                          <div className="flex flex-col gap-1.5 p-2.5 bg-slate-950/80 rounded-lg border border-slate-800">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] text-slate-300 font-semibold flex items-center gap-1">
                                <span>📦 දැනට පවතින මිල කාණ්ඩ ({editingItem.batches.length}):</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => setManagingBatchesItem(editingItem)}
                                className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-2.5 py-1 rounded-md shadow-sm transition-colors cursor-pointer flex items-center gap-1"
                              >
                                ⚙️ තොග සංස්කරණය (පැරණි හා අලුත් මිල)
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {editingItem.batches.map((b, idx) => (
                                <div
                                  key={b.id || idx}
                                  className="p-2 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-between text-xs"
                                >
                                  <div>
                                    <span className="text-slate-200 font-bold">{b.batchName || `කාණ්ඩය ${idx + 1}`}</span>
                                    <div className="text-[10px] text-slate-400 font-mono">ගැනුම්: Rs. {formatLKR(b.buyingPrice)}</div>
                                    {b.wholesalePrice !== undefined && b.wholesalePrice > 0 && (
                                       <div className="text-[10px] text-indigo-300 font-mono font-semibold">තොග: Rs. {formatLKR(b.wholesalePrice)}</div>
                                     )}
                                  </div>
                                  <div className="text-right">
                                    <span className="text-emerald-400 font-mono font-bold text-sm">Rs. {formatLKR(b.sellingPrice)}</span>
                                    <div className="text-[10px] text-amber-300 font-mono font-bold">ඉතිරි: {b.quantity} {editingItem.unit}</div>
                                    {b.freeQuantity !== undefined && b.freeQuantity > 0 && (
                                      <div className="text-[9px] text-emerald-400 font-mono">නොමිලේ: {b.freeQuantity} {editingItem.unit}</div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="p-2.5 bg-slate-950/80 rounded-lg border border-slate-800/80 flex items-center justify-between text-xs">
                            <div>
                              <span className="text-slate-400">වත්මන් / පැරණි විකුණුම් මිල: </span>
                              <strong className="text-amber-300 font-mono font-bold text-sm">Rs. {formatLKR(editingItem.sellingPrice)}</strong>
                              <span className="text-slate-500 text-[11px] ml-1.5">(ගැනුම්: Rs. {formatLKR(editingItem.buyingPrice)})</span>
                              {editingItem.wholesalePrice !== undefined && editingItem.wholesalePrice > 0 && (
                                <span className="text-indigo-400 text-[11px] ml-1.5">(තොග: Rs. {formatLKR(editingItem.wholesalePrice)})</span>
                              )}
                            </div>
                            <div className="text-right flex items-center gap-2">
                              <div>
                                <span className="text-slate-400 text-[11px]">පැරණි තොගයේ ඉතිරි: </span>
                                <strong className="text-emerald-300 font-mono font-bold text-sm">
                                  {editingItem.stockQuantity} {editingItem.unit}
                                </strong>
                              </div>
                              <button
                                type="button"
                                onClick={() => setManagingBatchesItem(editingItem)}
                                className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-2.5 py-1 rounded-md shadow-sm transition-colors cursor-pointer flex items-center gap-1"
                              >
                                ⚙️ තොග සංස්කරණය (පැරණි හා අලුත් මිල)
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Prices, Wholesale, and Quantity Inputs */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-300 font-semibold flex items-center gap-0.5">
                          <span>ගැනුම් මිල (Rs.):</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={formData.buyingPrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            handleBuyingChange(parseFloat(s) || 0);
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-950 text-slate-100 text-xs font-mono px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-300 font-semibold flex items-center gap-0.5">
                          <span>විකුණුම් මිල (Rs.):</span>
                          <span className="text-red-400 font-bold" title="අනිවාර්යයි">*</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={formData.sellingPrice || ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            handleSellingChange(parseFloat(s) || 0);
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-950 text-emerald-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-indigo-300 font-semibold flex items-center gap-0.5">
                          <span>තොග මිල (Rs.):</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={formData.wholesalePrice !== undefined && formData.wholesalePrice > 0 ? formData.wholesalePrice : ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return;
                            setFormData({
                              ...formData,
                              wholesalePrice: s === '' ? 0 : parseFloat(s) || 0,
                            });
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-950 text-indigo-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-slate-300 font-semibold flex items-center gap-0.5">
                            <span>{editingItem ? 'මුළු තොගය (Total Stock):' : 'මිලදීගත් ප්‍රමාණය (Paid Qty):'}</span>
                            {!editingItem && <span className="text-red-400 font-bold" title="අනිවාර්යයි">*</span>}
                          </label>
                          {editingItem && (
                            <span className="text-[10px] text-emerald-400 font-mono font-bold">
                              ({editingItem.isWeighed ? editingItem.stockQuantity.toFixed(2) : editingItem.stockQuantity})
                            </span>
                          )}
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          required={!editingItem}
                          value={formData.stockQuantity !== undefined ? formData.stockQuantity : ''}
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return; // Prevent barcode scanner injection
                            setFormData({
                              ...formData,
                              stockQuantity: s === '' ? undefined : parseFloat(s) || 0,
                            });
                          }}
                          placeholder="0.00"
                          className="w-full mt-1 bg-slate-950 text-slate-100 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      {/* Free Quantity (නොමිලේ ලැබුණු ප්‍රමාණය) */}
                      <div className="bg-amber-950/20 p-1.5 rounded-lg border border-amber-500/40">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-amber-300 font-semibold flex items-center gap-1">
                            <span>🎁 නොමිලේ (Free Issue):</span>
                          </label>
                          <span className="text-[9px] font-bold text-emerald-400 bg-emerald-950/90 px-1 py-0.2 rounded border border-emerald-800">
                            100% ලාභ
                          </span>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={formData.freeQuantity !== undefined ? formData.freeQuantity : ''}
                          placeholder="0"
                          onChange={(e) => {
                            const s = e.target.value;
                            if (s.replace(/\D/g, '').length >= 7) return;
                            const fVal = s === '' ? undefined : Math.max(0, parseFloat(s) || 0);
                            setFormData({
                              ...formData,
                              freeQuantity: fVal,
                              totalFreeReceived: Math.max(Number(formData.totalFreeReceived) || 0, fVal || 0),
                            });
                          }}
                          className="w-full mt-1 bg-slate-950 text-amber-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-amber-600/50 focus:outline-none focus:border-amber-400 placeholder:text-slate-600"
                        />
                      </div>

                      {!editingItem && (Number(formData.freeQuantity) || 0) > 0 && (
                        <div className="col-span-full p-2 bg-emerald-950/40 border border-emerald-500/40 rounded-lg text-emerald-300 text-xs font-mono flex items-center justify-between">
                          <span>📦 මුළු ආරම්භක තොගය (Paid + Free):</span>
                          <span className="font-bold text-emerald-200">
                            {((Number(formData.stockQuantity) || 0) + (Number(formData.freeQuantity) || 0)).toFixed(2)} {formData.unit || 'pcs'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Real-time Profit & Margin Card (ගැනුම් මිල හා විකුණුම් මිල සටහන් කළ විට ලාභ මුදල හා ප්‍රතිශතය) */}
                    {(formBuy > 0 || formSell > 0) && (
                      <div
                        className={`p-2.5 rounded-xl border flex flex-col gap-2 transition-all ${
                          formProfit > 0
                            ? 'bg-gradient-to-r from-emerald-950/70 via-slate-900 to-emerald-950/40 border-emerald-500/50 text-emerald-300 shadow-md shadow-emerald-950/30'
                            : formProfit === 0
                            ? 'bg-slate-950 border-slate-700 text-slate-300'
                            : 'bg-rose-950/70 border-rose-500/50 text-rose-300 shadow-md shadow-rose-950/30'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-1.5 font-bold">
                            <TrendingUp className="w-4 h-4 text-emerald-400" />
                            <span>ලාභ විශ්ලේෂණය (Profit & Margin Analysis):</span>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                            ගැනුම්: Rs. {formatLKR(formBuy)} | විකුණුම්: Rs. {formatLKR(formSell)}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                            <div className="text-[10px] text-slate-400 font-medium">ලාභ මුදල (Profit)</div>
                            <div
                              className={`text-sm font-black font-mono mt-0.5 ${
                                formProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              Rs. {formatLKR(formProfit)}
                            </div>
                          </div>

                          <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                            <div className="text-[10px] text-slate-400 font-medium">ලාභ ප්‍රතිශතය (%)</div>
                            <div
                              className={`text-sm font-black font-mono mt-0.5 ${
                                formProfitPct >= 0 ? 'text-cyan-400' : 'text-rose-400'
                              }`}
                            >
                              {formProfitPct}%
                            </div>
                          </div>

                          <div className="bg-slate-900/90 p-2 rounded-lg border border-amber-500/40">
                            <div className="text-[10px] text-amber-300 font-medium">ලාභයෙන් 50% (උපරිම වට්ටම)</div>
                            <div className="text-sm font-black font-mono text-amber-400 mt-0.5">
                              Rs. {formatLKR(formMaxAllowedDiscAmt)}
                            </div>
                          </div>
                        </div>

                        {/* Free Quantity 100% Profit Highlight */}
                        {(formData.freeQuantity || 0) > 0 && (
                          <div className="text-[11px] bg-amber-950/60 border border-amber-500/40 rounded-lg p-2 text-amber-300 flex flex-col sm:flex-row items-center justify-between gap-1">
                            <span className="flex items-center gap-1.5">
                              <span>🎁 නොමිලේ ලැබුණු ප්‍රමාණය:</span>
                              <strong className="font-mono text-amber-200 font-bold">
                                {formData.freeQuantity} {formData.unit || ''}
                              </strong>
                              <span className="text-[10px] text-slate-400">(පිරිවැය: රු. 0.00)</span>
                            </span>
                            <span className="font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-700/60">
                              100% ලාභය: <strong className="font-mono text-amber-200">Rs. {formatLKR((formData.freeQuantity || 0) * formSell)}</strong>
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Allowable Discount (ලබාදිය හැකි වට්ටම - ලාභයෙන් 50% සීමාව) */}
                    <div className="bg-slate-950/80 border border-emerald-500/40 rounded-xl p-3 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                          <Tag className="w-4 h-4 text-emerald-400" />
                          <span>ලබාදිය හැකි උපරිම වට්ටම (Allowable Discount Limit)</span>
                        </div>
                        {(formData.maxDiscountPercent || 0) > 0 && (
                          <span className="text-xs bg-emerald-950 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded-full border border-emerald-500/50">
                            {formData.maxDiscountPercent}% (Rs. {formatLKR(Number(formData.maxDiscountAmount) || 0)})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-300 bg-slate-900/80 p-2 rounded-lg border border-slate-800">
                        <span className="text-slate-400">
                          🛡️ වෙළඳසැල් නීතිය: වට්ටම ලාභ මුදලෙන් 50% ඉක්මවා සටහන් කළ නොහැක.
                        </span>
                        <span className="font-mono font-bold text-amber-400 ml-2 whitespace-nowrap">
                          උපරිම: Rs. {formatLKR(formMaxAllowedDiscAmt)} ({formMaxAllowedDiscPct}%)
                        </span>
                      </div>

                      {/* Quick preset buttons */}
                      {formMaxAllowedDiscAmt > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] text-slate-400 font-semibold">ක්ෂණික තේරීම්:</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFormData({ ...formData, maxDiscountAmount: 0, maxDiscountPercent: 0 });
                            }}
                            className="px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-slate-300 text-[10px] font-bold rounded border border-slate-700 cursor-pointer"
                          >
                            0% (වට්ටම් නැත)
                          </button>
                          {(() => {
                            const quarterAmt = Math.round((formProfit * 0.25) * 100) / 100;
                            const quarterPct = formSell > 0 && quarterAmt > 0 ? Math.round((quarterAmt / formSell) * 1000) / 10 : 0;
                            return (
                              <>
                                {quarterPct > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFormData({
                                        ...formData,
                                        maxDiscountAmount: quarterAmt,
                                        maxDiscountPercent: quarterPct,
                                      });
                                    }}
                                    className="px-2 py-0.5 bg-slate-900 hover:bg-slate-800 text-cyan-300 text-[10px] font-bold rounded border border-cyan-500/40 cursor-pointer"
                                  >
                                    {quarterPct}% වට්ටම (Rs. {formatLKR(quarterAmt)})
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFormData({
                                      ...formData,
                                      maxDiscountAmount: formMaxAllowedDiscAmt,
                                      maxDiscountPercent: formMaxAllowedDiscPct,
                                    });
                                  }}
                                  className="px-2 py-0.5 bg-amber-950/80 hover:bg-amber-900 text-amber-300 text-[10px] font-bold rounded border border-amber-500/50 cursor-pointer"
                                >
                                  උපරිම වට්ටම: {formMaxAllowedDiscPct}% (Rs. {formatLKR(formMaxAllowedDiscAmt)})
                                </button>
                              </>
                            );
                          })()}
                        </div>
                      )}

                      {formProfit <= 0 && (formBuy > 0 || formSell > 0) && (
                        <div className="text-[11px] text-amber-300 bg-amber-950/60 p-2 rounded-lg border border-amber-500/40">
                          ⚠️ මෙම භාණ්ඩයේ විකුණුම් මිල ගැනුම් මිලට වඩා වැඩි නොවන බැවින් ලාභයක් නොමැත. එබැවින් වට්ටම් සටහන් කළ නොහැක.
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] text-slate-300 font-semibold flex items-center justify-between">
                            <span>වට්ටම් මුදල (Rs.):</span>
                            <span className="text-[10px] text-amber-400 font-mono">Max Rs. {formatLKR(formMaxAllowedDiscAmt)}</span>
                          </label>
                          <input
                            id="item-form-max-discount-amount"
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={formProfit <= 0}
                            value={formData.maxDiscountAmount || ''}
                            onChange={(e) => handleDiscAmountInput(e.target.value)}
                            placeholder="0.00"
                            className="w-full mt-1 bg-slate-900 text-amber-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-amber-500 disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-300 font-semibold flex items-center justify-between">
                            <span>වට්ටම් ප්‍රතිශතය (%):</span>
                            <span className="text-[10px] text-emerald-400 font-mono">Max {formMaxAllowedDiscPct}%</span>
                          </label>
                          <input
                            id="item-form-max-discount-percent"
                            type="number"
                            step="0.1"
                            min="0"
                            disabled={formProfit <= 0}
                            value={formData.maxDiscountPercent || ''}
                            onChange={(e) => handleDiscPercentInput(e.target.value)}
                            placeholder="0.0%"
                            className="w-full mt-1 bg-slate-900 text-emerald-300 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </div>
                      </div>

                      {/* Exceeds limit warning banner */}
                      {isOverLimit && (
                        <div className="flex items-start gap-2 bg-rose-950/90 border border-rose-500/80 rounded-lg p-2.5 text-rose-200 text-xs font-semibold shadow-md">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                          <div className="flex flex-col gap-1">
                            <span>
                              ⚠️ වට්ටම ලාභයෙන් 50% උපරිම සීමාව ({formMaxAllowedDiscPct}% / Rs. {formatLKR(formMaxAllowedDiscAmt)}) ඉක්මවා ඇත!
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setFormData({
                                  ...formData,
                                  maxDiscountAmount: formMaxAllowedDiscAmt,
                                  maxDiscountPercent: formMaxAllowedDiscPct,
                                });
                              }}
                              className="self-start px-2 py-0.5 bg-rose-900 hover:bg-rose-800 text-rose-100 rounded text-[10px] font-bold border border-rose-500/60 cursor-pointer"
                            >
                              ✓ උපරිම සීමාවට ({formMaxAllowedDiscPct}%) සකසන්න
                            </button>
                          </div>
                        </div>
                      )}

                      {(formData.maxDiscountAmount || 0) > 0 && formSell > 0 && (
                        <div className="text-[11px] text-slate-300 bg-slate-900/60 p-2 rounded-lg flex items-center justify-between border border-slate-800">
                          <span>වට්ටම අඩු කළ පසු විකුණුම් මිල:</span>
                          <span className="font-mono font-bold text-emerald-400">
                            Rs. {formatLKR(Math.max(0, formSell - Number(formData.maxDiscountAmount)))}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Online Store Publishing Control (hidden in offline standalone apps) */}
                    {!isOfflineStandalone && (
                      <div className="bg-sky-950/25 border border-sky-500/40 rounded-xl p-2.5 flex flex-col gap-2">
                        <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                          <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
                            <ShoppingBag className="w-4 h-4 text-sky-400 shrink-0" />
                            <span>Online Store හි පළ කරන්න (Show in Online Store)</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={formData.onlineAvailable !== false}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setFormData({ ...formData, onlineAvailable: checked });
                              if (!checked) {
                                setAlsoEnableStoreForOnline(false);
                              } else if (storeSettings.enableOnlineStore === false) {
                                setAlsoEnableStoreForOnline(true);
                              }
                            }}
                            className="w-4 h-4 accent-sky-500 cursor-pointer"
                          />
                        </label>
                        {storeSettings.enableOnlineStore === false && (
                          <label className="flex items-start gap-2 pt-2 border-t border-sky-800/40 cursor-pointer select-none text-[11px] text-amber-200">
                            <input
                              id="also-enable-store-for-online-checkbox"
                              type="checkbox"
                              checked={alsoEnableStoreForOnline}
                              onChange={(e) => setAlsoEnableStoreForOnline(e.target.checked)}
                              className="w-4 h-4 mt-0.5 accent-emerald-500 cursor-pointer shrink-0"
                            />
                            <span>
                              <strong>මෙම ආයතනයද Online Store වෙත සක්‍රීය කරන්න</strong> — (සුරැකූ වහාම ඔබේ ආයතනය සහ මෙම භාණ්ඩය Online Store හි දිස්වේ. පෞද්ගලිකව තබා ගැනීමට නම් ✓ ඉවත් කරන්න.)
                            </span>
                          </label>
                        )}
                      </div>
                    )}

                    {/* Modal Actions */}
                    <div className="flex flex-col gap-2 pt-2.5 border-t border-slate-800">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddModalOpen(false);
                            setEditingItem(null);
                            setAddModalNotice('');
                          }}
                          className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          අවලංගු කරන්න
                        </button>
                        <button
                          id="save-new-item-submit-btn"
                          type="submit"
                          disabled={isOverLimit}
                          className={`flex-1 py-2 rounded-lg text-xs font-bold shadow-md transition-all ${
                            isOverLimit
                              ? 'bg-rose-950/80 border border-rose-600/60 text-rose-300 cursor-not-allowed opacity-80'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950 cursor-pointer'
                          }`}
                          title={isOverLimit ? 'වට්ටම ලාභයෙන් 50% ඉක්මවා ඇති බැවින් සුරැකිය නොහැක' : ''}
                        >
                          {isOverLimit ? '❌ වට්ටම වැඩියි - සුරැකිය නොහැක' : (editingItem ? 'යාවත්කාලීන කරන්න' : 'තොගයට සුරකින්න')}
                        </button>
                      </div>
                      {!isOfflineStandalone && storeSettings.enableOnlineStore === false && !isOverLimit && (
                        <button
                          id="save-new-item-and-online-btn"
                          type="button"
                          onClick={(e) => handleSaveItem(e, true)}
                          className="w-full py-2.5 rounded-lg text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white shadow-md shadow-sky-950 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <ShoppingBag className="w-4 h-4" />
                          <span>🌐 සුරැක Online Store වෙතත් එක් කරන්න</span>
                        </button>
                      )}
                    </div>
                  </>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* PRICE BATCHES MANAGEMENT MODAL (පැරණි තොග මිල හා නව තොග මිල) */}
      {managingBatchesItem && (
        <BatchManagementModal
          item={managingBatchesItem}
          enableOnlineStore={isOfflineStandalone ? true : storeSettings.enableOnlineStore !== false}
          onSave={(updatedItem, enableStoreOnlineToo) => {
            const shouldActivateStore = Boolean(enableStoreOnlineToo) && storeSettings.enableOnlineStore === false;
            const activatedSettings: StoreSettings | null = shouldActivateStore
              ? {
                  ...storeSettings,
                  enableOnlineStore: true,
                  onlineStoreUpdatedAt: new Date().toISOString(),
                }
              : null;
            if (activatedSettings) {
              saveStoreSettings(activatedSettings, currentPhone);
              if (onUpdateStoreSettings) onUpdateStoreSettings(activatedSettings);
            }
            const updated = items.map((i) => (i.id === updatedItem.id ? updatedItem : i));
            setItems(updated);
            saveItems(updated, currentPhone);
            saveItemInstantly(updatedItem, currentPhone)
              .then(async () => {
                if (activatedSettings) {
                  await toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated);
                } else {
                  await syncWithServer(currentPhone);
                }
              })
              .catch(() => {
                if (activatedSettings) {
                  toggleStoreOnlineStoreOnServer(true, currentPhone, activatedSettings, updated).catch(() => {});
                } else {
                  syncWithServer(currentPhone).catch(() => {});
                }
              });
            if (editingItem && editingItem.id === updatedItem.id) {
              setEditingItem(updatedItem);
              setFormData({ ...updatedItem });
            }
            setManagingBatchesItem(null);
            setScanMessage({
              type: 'success',
              text: activatedSettings
                ? `✅ "${updatedItem.nameSinhala}" සුරැක Online Store වෙතද ප්‍රකාශයට පත් කෙරිණි! (මුළු තොගය: ${updatedItem.stockQuantity} ${updatedItem.unit})`
                : `✅ "${updatedItem.nameSinhala}" හි මිල කාණ්ඩ සාර්ථකව සුරකින ලදී! (මුළු තොගය: ${updatedItem.stockQuantity} ${updatedItem.unit})`,
            });
          }}
          onClose={() => setManagingBatchesItem(null)}
        />
      )}

      {/* CAMERA BARCODE SCANNER MODAL */}
      <CameraScannerModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onScan={(scannedCode) => {
          setIsCameraOpen(false);
          handleProcessBarcode(scannedCode);
        }}
      />

      {/* THERMAL 80mm STOCK REPORT PRINT MODAL (XP-80T) */}
      {isThermalStockReportOpen && (
        <ThermalStockReport
          items={items}
          storeSettings={storeSettings}
          onClose={() => setIsThermalStockReportOpen(false)}
        />
      )}

      {/* FULL DATABASE BACKUP & RESTORE MODAL */}
      {isBackupModalOpen && (
        <BackupRestoreModal
          items={items}
          bills={loadBills()}
          storeSettings={storeSettings}
          onDataRestored={() => {
            // Reload items scoped to active store phone
            const refreshed = loadItems(currentPhone);
            if (refreshed.length > 0) setItems(refreshed);
          }}
          onClose={() => setIsBackupModalOpen(false)}
        />
      )}
    </div>
  );
};
