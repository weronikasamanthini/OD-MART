import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ShoppingBag,
  Search,
  Store,
  Plus,
  Minus,
  Trash2,
  X,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Phone,
  Truck,
  PackageCheck,
  RefreshCw,
  Download,
  ShoppingCart,
  CreditCard,
  QrCode,
  Printer,
  Camera,
  Lock,
  Check,
  Building2,
  Wifi,
  WifiOff,
  Bike,
  Car,
  Package,
  Loader2,
  Copy,
  Pencil,
  LayoutGrid,
  ImagePlus,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  DeliveryVehicleType,
  Item,
  ItemCategory,
  ItemUnit,
  OnlineCatalogProduct,
  OnlineCatalogStore,
  OnlineOrder,
  OnlineOrderPaymentMethod,
  StoreSettings,
} from '../types';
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
  buildDimensionMeasurementString,
} from '../utils/catalogOptions';
import { formatLKR } from '../utils/barcodeDecoder';
import { useLanguage } from '../context/LanguageContext';
import { getLocalizedItemName, sanitizeToEnglish } from '../utils/bluetoothPrinter';
import {
  calculateDeliveryFee,
  estimateCartWeightKg,
  getDeliveryVehicleLabel,
  getEnabledDeliveryVehicles,
  isWeightBasedDeliveryVehicle,
  pickNewerDeliveryRates,
} from '../utils/deliveryRates';
import {
  cleanPhoneDigits,
  getActiveStorePhone,
  getAllRegisteredStorePhones,
  getDeletedItemIds,
  getEffectiveStorePhone,
  getLocalRegisteredAccounts,
  getLocallyDiscoveredStoresForDirectory,
  getPendingStoreRegistrations,
  getStorageKey,
  hasExplicitStorePhone,
  hasLettersInBarcode,
  isForeignBrandingForStore,
  isItemBelongingToStore,
  isMasterLogoPath,
  isMasterStore,
  isSahanyaBrandingText,
  isSahanyaSeededItemLeak,
  isTestItem,
  loadItems,
  loadMasterStoresCache,
  loadOnlineOrders,
  loadStoreSettings,
  PRIMARY_STORE_PHONE,
  removeAllStoreLocalDataForPhone,
  SHARED_STORE_PHONE,
  saveItems,
  saveOnlineOrders,
  saveStoreSettings,
} from '../utils/storage';
import {
  syncWithServer,
  toggleStoreOnlineStoreOnServer,
  flushPendingStoreRegistrations,
  saveItemInstantly,
  saveItemImagesBatch,
} from '../utils/syncService';
import { CameraScannerModal } from './CameraScannerModal';
import { OdMartLogo } from './OdMartLogo';
import { StoreBrandLogo } from './StoreBrandLogo';
import { OnlineStoreModel2 } from './OnlineStoreModel2';
import { ProductImagePickerModal } from './ProductImagePickerModal';
import {
  buildAutoImageQuery,
  getCachedItemImageAcrossPartitions,
  getEffectiveItemImage,
  getFallbackImageTopic,
  getFallbackProductSvgDataUrl,
  isItemImageManualLocked,
  normalizeProductImageUrl,
  searchProductImagesApi,
  setCachedItemImage,
  setItemImageManualLock,
} from '../utils/productImages';

interface OnlineCartLine {
  product: OnlineCatalogProduct;
  quantity: number;
}

type StorePayChoice = 'card' | 'qr';

interface CardFormState {
  holderName: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
  reference: string;
}

interface QrPayState {
  confirmed: boolean;
  reference: string;
  scannedPayload?: string;
}

function detectCardBrand(cardDigits: string): string {
  if (!cardDigits) return 'Bank Card';
  if (cardDigits.startsWith('4')) return 'Visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(cardDigits)) return 'Mastercard';
  if (/^(34|37)/.test(cardDigits)) return 'Amex';
  return 'Bank Card';
}

function formatCardNumberDisplay(val: string): string {
  const digits = val.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiryDisplay(val: string): string {
  const digits = val.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

interface OnlineStoreViewProps {
  isOpen?: boolean;
  onClose?: () => void;
  isStandalone?: boolean;
  canManageStore?: boolean;
  activeStorePhone?: string;
  storeSettings?: StoreSettings;
  onUpdateStoreSettings?: (updated: StoreSettings) => void;
  onItemsUpdated?: (items: Item[]) => void;
  onOpenStock?: () => void;
  onOpenShopLogin?: () => void;
}

const CART_STORAGE_KEY = 'online_store_cart_v1';
const CATALOG_CACHE_KEY = 'online_store_catalog_cache_v1';

function isPlaceholderOnlineStoreName(raw?: string): boolean {
  const t = String(raw || '').trim();
  return (
    !t ||
    t === 'මගේ වෙළඳසැල' ||
    t.startsWith('වෙළඳසැල (') ||
    t.startsWith('ගබඩාව (') ||
    t.startsWith('Store (') ||
    t.startsWith('Store ')
  );
}

function normOnlineStoreName(s?: Partial<OnlineCatalogStore> | null): string {
  const raw = String(s?.storeNameSinhala || s?.storeName || '').trim();
  if (isPlaceholderOnlineStoreName(raw)) return '';
  return raw.replace(/\s+/g, ' ').toLowerCase();
}

function isVirtual88Phone(p: string): boolean {
  return /^88\d{8}$/.test(p);
}

function areOnlineStoresSameBusiness(a: OnlineCatalogStore, b: OnlineCatalogStore): boolean {
  const idA = cleanPhoneDigits(a?.storePhone);
  const idB = cleanPhoneDigits(b?.storePhone);
  if (!idA || !idB) return false;
  if (idA === idB) return true;
  if (idA === SHARED_STORE_PHONE || idB === SHARED_STORE_PHONE) return false;

  // Two distinct real phone numbers (non-88xx) must never be merged into one store
  if (!isVirtual88Phone(idA) && !isVirtual88Phone(idB)) return false;

  const dispA = cleanPhoneDigits(a?.displayPhone);
  const dispB = cleanPhoneDigits(b?.displayPhone);
  if (dispA.length >= 9 && dispA === idB) return true;
  if (dispB.length >= 9 && dispB === idA) return true;

  const nameA = normOnlineStoreName(a);
  const nameB = normOnlineStoreName(b);

  if (dispA.length >= 9 && dispB.length >= 9 && dispA === dispB) {
    if ((nameA && nameB && nameA === nameB) || !nameA || !nameB) {
      return true;
    }
  }

  if (nameA && nameB && nameA === nameB) {
    const hasRealDispA = dispA.length >= 9 && !isVirtual88Phone(dispA);
    const hasRealDispB = dispB.length >= 9 && !isVirtual88Phone(dispB);
    if (hasRealDispA && hasRealDispB && dispA !== dispB) return false;
    if (!hasRealDispA || !hasRealDispB) {
      return true;
    }
  }

  return false;
}

function pickCleanStoreCatalogText(storePhone: string, ...candidates: any[]): string {
  for (const c of candidates) {
    const str = String(c || '').trim();
    if (!str || isPlaceholderOnlineStoreName(str)) continue;
    if (isForeignBrandingForStore(storePhone, str)) continue;
    return str;
  }
  return '';
}

function sanitizeStoreProductsList(
  storePhone: string,
  prods: OnlineCatalogProduct[],
  forceBySettingsLeak: boolean
): OnlineCatalogProduct[] {
  if (!Array.isArray(prods) || prods.length === 0) return [];
  const normStorePhone = cleanPhoneDigits(storePhone);
  const ownedProds = normStorePhone
    ? prods.filter((p) => {
        const pPhone = cleanPhoneDigits(p?.storePhone);
        return !pPhone || pPhone === normStorePhone;
      })
    : prods;
  if (normStorePhone === PRIMARY_STORE_PHONE) {
    return ownedProds;
  }
  let matchedSeedCount = 0;
  for (const p of ownedProds) {
    if (isSahanyaSeededItemLeak(p, forceBySettingsLeak)) {
      matchedSeedCount += 1;
    }
  }
  if (!forceBySettingsLeak && matchedSeedCount === 0) {
    return ownedProds;
  }
  return ownedProds.filter((p) => !isSahanyaSeededItemLeak(p, forceBySettingsLeak));
}

function deduplicateCatalogStoresAndProducts(
  rawStores: OnlineCatalogStore[],
  rawProducts: OnlineCatalogProduct[]
): { stores: OnlineCatalogStore[]; products: OnlineCatalogProduct[] } {
  const localRegAccounts = getLocalRegisteredAccounts();
  const pendingRegs = getPendingStoreRegistrations();
  const masterCachedStores = loadMasterStoresCache();

  const prodsByStore = new Map<string, OnlineCatalogProduct[]>();
  for (const p of Array.isArray(rawProducts) ? rawProducts : []) {
    if (!p) continue;
    const sp = cleanPhoneDigits(p.storePhone);
    if (!sp) continue;
    const arr = prodsByStore.get(sp) || [];
    arr.push({ ...p, storePhone: sp });
    prodsByStore.set(sp, arr);
  }

  const dedupedStores: OnlineCatalogStore[] = [];
  for (const st of Array.isArray(rawStores) ? rawStores : []) {
    if (!st) continue;
    const stPhone = cleanPhoneDigits(st.storePhone);
    if (!stPhone) continue;
    const isMaster = stPhone === SHARED_STORE_PHONE;
    const isSahanya = stPhone === PRIMARY_STORE_PHONE;
    const isPrimaryOrMaster = isMaster || isSahanya;
    const regAcc = localRegAccounts.find((a) => cleanPhoneDigits(a.storePhone) === stPhone);
    const pendingReg = pendingRegs.find(
      (r) => cleanPhoneDigits(r.phone) === stPhone || cleanPhoneDigits(r.preferredStoreId) === stPhone
    );
    const masterCached = masterCachedStores.find((m) => cleanPhoneDigits(m?.phone) === stPhone);

    const hadSahanyaLeak =
      !isPrimaryOrMaster &&
      (isSahanyaBrandingText(st.storeName) ||
        isSahanyaBrandingText(st.storeNameSinhala) ||
        st.logoUrl === '/sahanya_logo.png' ||
        cleanPhoneDigits(st.displayPhone) === PRIMARY_STORE_PHONE);

    const cleanNameEn =
      isMaster
        ? 'OD MART'
        : pickCleanStoreCatalogText(
            stPhone,
            st.storeName,
            st.storeNameSinhala,
            regAcc?.storeName,
            pendingReg?.storeName,
            masterCached?.storeName,
            regAcc?.ownerName,
            pendingReg?.ownerName
          ) || `වෙළඳසැල (${stPhone})`;
    const cleanNameSi =
      isMaster
        ? 'OD MART'
        : pickCleanStoreCatalogText(
            stPhone,
            st.storeNameSinhala,
            st.storeName,
            regAcc?.storeName,
            pendingReg?.storeName,
            masterCached?.storeName,
            regAcc?.ownerName,
            pendingReg?.ownerName
          ) || cleanNameEn;
    const cleanLogo = isMaster
      ? st.logoUrl && st.logoUrl !== '/sahanya_logo.png' && st.logoUrl !== '/odmart_logo.svg'
        ? st.logoUrl
        : '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
      : isSahanya
      ? st.logoUrl && !isMasterLogoPath(st.logoUrl)
        ? st.logoUrl
        : '/sahanya_logo.png'
      : st.logoUrl && st.logoUrl !== '/sahanya_logo.png' && st.logoUrl !== '/sahanya_logo.svg' && !isMasterLogoPath(st.logoUrl)
      ? st.logoUrl
      : pendingReg?.logoUrl && !isMasterLogoPath(pendingReg.logoUrl) && pendingReg.logoUrl !== '/sahanya_logo.png'
      ? pendingReg.logoUrl
      : '';
    const dispDigits = cleanPhoneDigits(st.displayPhone);
    const hasForeignDisp =
      !isMaster && (dispDigits === SHARED_STORE_PHONE || (!isSahanya && dispDigits === PRIMARY_STORE_PHONE));
    const cleanDisp = hasForeignDisp
      ? regAcc?.displayPhone && !isForeignBrandingForStore(stPhone, regAcc.displayPhone)
        ? regAcc.displayPhone
        : stPhone
      : st.displayPhone || stPhone;

    const normalizedSt: OnlineCatalogStore = {
      ...st,
      storePhone: stPhone,
      storeName: cleanNameEn,
      storeNameSinhala: cleanNameSi,
      displayPhone: cleanDisp,
      logoUrl: cleanLogo,
      tagline: !isMaster && isForeignBrandingForStore(stPhone, st.tagline) ? '' : st.tagline || '',
      address:
        !isPrimaryOrMaster && String(st.address || '').includes('Deniyaya')
          ? ''
          : st.address || '',
    };

    if (hadSahanyaLeak && prodsByStore.has(stPhone)) {
      prodsByStore.set(stPhone, sanitizeStoreProductsList(stPhone, prodsByStore.get(stPhone) || [], true));
    }

    const matchIdx = dedupedStores.findIndex((u) => areOnlineStoresSameBusiness(u, normalizedSt));
    if (matchIdx < 0) {
      dedupedStores.push(normalizedSt);
      continue;
    }

    const existing = dedupedStores[matchIdx];
    const exPhone = cleanPhoneDigits(existing.storePhone);
    const exProds = prodsByStore.get(exPhone) || [];
    const inProds = prodsByStore.get(stPhone) || [];

    const exScore =
      (exPhone === PRIMARY_STORE_PHONE ? 50000 : 0) +
      Math.max(exProds.length, existing.itemCount || 0) * 100 +
      (!isVirtual88Phone(exPhone) ? 20 : 0) +
      (normOnlineStoreName(existing) ? 10 : 0) +
      (existing.logoUrl ? 5 : 0);
    const inScore =
      (stPhone === PRIMARY_STORE_PHONE ? 50000 : 0) +
      Math.max(inProds.length, normalizedSt.itemCount || 0) * 100 +
      (!isVirtual88Phone(stPhone) ? 20 : 0) +
      (normOnlineStoreName(normalizedSt) ? 10 : 0) +
      (normalizedSt.logoUrl ? 5 : 0);

    const primary = inScore > exScore ? normalizedSt : existing;
    const secondary = inScore > exScore ? existing : normalizedSt;
    const winPhone = cleanPhoneDigits(primary.storePhone);
    const losePhone = cleanPhoneDigits(secondary.storePhone);

    const mergedStoreName =
      pickCleanStoreCatalogText(winPhone, primary.storeName, secondary.storeName) ||
      primary.storeName ||
      secondary.storeName;
    const mergedStoreNameSi =
      pickCleanStoreCatalogText(winPhone, primary.storeNameSinhala, secondary.storeNameSinhala, mergedStoreName) ||
      primary.storeNameSinhala ||
      mergedStoreName;
    const dispP = cleanPhoneDigits(primary.displayPhone);
    const dispS = cleanPhoneDigits(secondary.displayPhone);
    const mergedDisp =
      dispP && !isVirtual88Phone(dispP) && !isForeignBrandingForStore(winPhone, dispP)
        ? primary.displayPhone
        : dispS && !isVirtual88Phone(dispS) && !isForeignBrandingForStore(winPhone, dispS)
        ? secondary.displayPhone
        : primary.displayPhone || secondary.displayPhone || winPhone;
    const mergedLogo = primary.logoUrl || secondary.logoUrl || '';
    const mergedAddr = primary.address || secondary.address || '';

    const combinedMap = new Map<string, OnlineCatalogProduct>();
    for (const p of [...(prodsByStore.get(winPhone) || []), ...(prodsByStore.get(losePhone) || [])]) {
      const pKey = String(p.id || p.barcode || p.nameSinhala || Math.random());
      if (!combinedMap.has(pKey)) {
        combinedMap.set(pKey, {
          ...p,
          storePhone: winPhone,
          storeName: mergedStoreName,
          storeNameSinhala: mergedStoreNameSi,
          storeLogoUrl: mergedLogo,
          storeAddress: mergedAddr,
          storePhoneDisplay: mergedDisp,
        });
      }
    }
    prodsByStore.set(winPhone, sanitizeStoreProductsList(winPhone, Array.from(combinedMap.values()), false));
    if (losePhone && losePhone !== winPhone) {
      prodsByStore.delete(losePhone);
    }

    const combinedStockQty = Math.round(
      Array.from(combinedMap.values()).reduce((sum, p) => sum + Math.max(0, Number(p.stockQuantity) || 0), 0) * 1000
    ) / 1000;

    dedupedStores[matchIdx] = {
      ...secondary,
      ...primary,
      storePhone: winPhone,
      storeName: mergedStoreName,
      storeNameSinhala: mergedStoreNameSi,
      displayPhone: mergedDisp,
      whatsapp: primary.whatsapp || secondary.whatsapp || mergedDisp,
      logoUrl: mergedLogo,
      address: mergedAddr,
      city: primary.city || secondary.city || '',
      tagline: primary.tagline || secondary.tagline || '',
      paymentQrUrl: primary.paymentQrUrl || secondary.paymentQrUrl || '',
      bankName: primary.bankName || secondary.bankName || '',
      bankAccountNumber: primary.bankAccountNumber || secondary.bankAccountNumber || '',
      bankAccountName: primary.bankAccountName || secondary.bankAccountName || '',
      bankBranch: primary.bankBranch || secondary.bankBranch || '',
      bankDetailsUpdatedAt: primary.bankDetailsUpdatedAt || secondary.bankDetailsUpdatedAt || '',
      deliveryRates: pickNewerDeliveryRates(primary.deliveryRates, secondary.deliveryRates),
      itemCount: prodsByStore.get(winPhone)?.length ?? combinedMap.size,
      totalStockQuantity:
        combinedStockQty > 0
          ? combinedStockQty
          : Math.max(Number(primary.totalStockQuantity) || 0, Number(secondary.totalStockQuantity) || 0),
      isOnline: primary.isOnline ?? secondary.isOnline,
      lastSyncedAt: primary.lastSyncedAt || secondary.lastSyncedAt,
    };
  }

  const finalProducts: OnlineCatalogProduct[] = [];
  const finalStores = dedupedStores.map((st) => {
    const isEnabled = st.enableOnlineStore !== false;
    const rawStoreProds = isEnabled
      ? sanitizeStoreProductsList(st.storePhone, prodsByStore.get(st.storePhone) || [], false)
      : [];
    const cleanedProds = rawStoreProds.map((p) => ({
      ...p,
      storePhone: st.storePhone,
      storeName: st.storeName,
      storeNameSinhala: st.storeNameSinhala,
      storeLogoUrl: st.logoUrl,
      storeAddress: st.address,
      storePhoneDisplay: st.displayPhone,
    }));
    const computedStockQty =
      Math.round(cleanedProds.reduce((sum, p) => sum + Math.max(0, Number(p.stockQuantity) || 0), 0) * 1000) / 1000;
    finalProducts.push(...cleanedProds);
    return {
      ...st,
      enableOnlineStore: isEnabled,
      itemCount: isEnabled ? cleanedProds.length : 0,
      totalStockQuantity: isEnabled && cleanedProds.length > 0 ? computedStockQty : 0,
    };
  });

  return { stores: finalStores, products: finalProducts };
}

function readCachedCatalog(): { stores: OnlineCatalogStore[]; products: OnlineCatalogProduct[] } {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return deduplicateCatalogStoresAndProducts(
        Array.isArray(parsed?.stores) ? parsed.stores : [],
        Array.isArray(parsed?.products) ? parsed.products : []
      );
    }
  } catch {}
  return { stores: [], products: [] };
}

function parseNumSafe(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const n = Number(val.replace(/,/g, '').trim());
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function getEffectiveLocalStockQty(it: any): number {
  if (!it) return 0;
  const rawStockVal = it.stockQuantity;
  const hasExplicitStock =
    rawStockVal !== undefined &&
    rawStockVal !== null &&
    String(rawStockVal).trim() !== '';
  let qty = hasExplicitStock ? parseNumSafe(rawStockVal) : 0;
  if (qty <= 0 && Array.isArray(it.batches) && it.batches.length > 0) {
    qty = it.batches.reduce(
      (s: number, b: any) => s + parseNumSafe(b?.quantity) + parseNumSafe(b?.freeQuantity),
      0
    );
  }
  if (qty <= 0 && parseNumSafe(it.freeQuantity) > 0) {
    qty = parseNumSafe(it.freeQuantity);
  }
  return Math.max(0, Math.round(qty * 1000) / 1000);
}

function hasLocalPartitionSettings(phone: string): boolean {
  try {
    return (
      localStorage.getItem(getStorageKey('lanka_pos_settings_v2', phone)) !== null ||
      localStorage.getItem(getStorageKey('lanka_pos_items_v2', phone)) !== null
    );
  } catch {
    return false;
  }
}

function mergeCatalogWithLocalStores(
  serverStores: OnlineCatalogStore[],
  serverProducts: OnlineCatalogProduct[],
  activeStoreOverride?: string,
  isServerAuthoritative: boolean = false,
  deletedPhonesList: string[] = [],
  ownerSettingsOverride?: StoreSettings
): { stores: OnlineCatalogStore[]; products: OnlineCatalogProduct[] } {
  const deletedSet = new Set<string>(
    (Array.isArray(deletedPhonesList) ? deletedPhonesList : [])
      .map((dp) => cleanPhoneDigits(dp))
      .filter(Boolean)
  );
  const storeMap = new Map<string, OnlineCatalogStore>();
  const productsByStore = new Map<string, OnlineCatalogProduct[]>();

  for (const st of serverStores) {
    if (!st) continue;
    const norm = cleanPhoneDigits(st.storePhone);
    if (!norm || deletedSet.has(norm)) continue;
    storeMap.set(norm, { ...st, storePhone: norm });
    if (!productsByStore.has(norm)) productsByStore.set(norm, []);
  }

  for (const p of serverProducts) {
    if (!p) continue;
    const norm = cleanPhoneDigits(p.storePhone);
    if (!norm || deletedSet.has(norm)) continue;
    const arr = productsByStore.get(norm) || [];
    arr.push({ ...p, storePhone: norm });
    productsByStore.set(norm, arr);
  }

  const localRegAccounts = getLocalRegisteredAccounts();
  const pendingRegs = getPendingStoreRegistrations();
  const masterCachedStores = loadMasterStoresCache();
  const locallyDiscoveredStores = getLocallyDiscoveredStoresForDirectory();
  const candidatePhones = new Set<string>();
  if (activeStoreOverride) {
    const eff = cleanPhoneDigits(activeStoreOverride);
    if (eff) candidatePhones.add(eff);
  }
  getAllRegisteredStorePhones().forEach((p) => {
    const eff = cleanPhoneDigits(p);
    if (eff) candidatePhones.add(eff);
  });
  localRegAccounts.forEach((acc) => {
    const eff = cleanPhoneDigits(acc?.storePhone);
    if (eff) candidatePhones.add(eff);
  });
  pendingRegs.forEach((reg) => {
    const eff = cleanPhoneDigits(reg?.phone) || cleanPhoneDigits(reg?.preferredStoreId);
    if (eff) candidatePhones.add(eff);
  });
  masterCachedStores.forEach((ms) => {
    const eff = cleanPhoneDigits(ms?.phone);
    if (!eff) return;
    candidatePhones.add(eff);
  });
  locallyDiscoveredStores.forEach((ld) => {
    const eff = cleanPhoneDigits(ld?.phone);
    if (!eff) return;
    candidatePhones.add(eff);
  });

  const activeClean = cleanPhoneDigits(activeStoreOverride || getActiveStorePhone());
  for (const phone of candidatePhones) {
    if (deletedSet.has(phone)) continue;
    const hasPartition = hasLocalPartitionSettings(phone);
    const regAcc = localRegAccounts.find((a) => cleanPhoneDigits(a.storePhone) === phone);
    const pendingReg = pendingRegs.find(
      (r) => cleanPhoneDigits(r.phone) === phone || cleanPhoneDigits(r.preferredStoreId) === phone
    );
    const masterCached = masterCachedStores.find((m) => cleanPhoneDigits(m?.phone) === phone);
    const localDisc = locallyDiscoveredStores.find((ld) => cleanPhoneDigits(ld?.phone) === phone);
    if (!hasPartition && !regAcc && !pendingReg && !masterCached && !localDisc) continue;

    // Preserve genuine non-deleted local registered accounts & partitions; only drop stale orphan cache entries when server is authoritative
    if (isServerAuthoritative && !storeMap.has(phone) && !pendingReg && !hasPartition && !regAcc && phone !== activeClean) {
      continue;
    }

    const storedLocalSettings = hasPartition ? loadStoreSettings(phone) : undefined;
    const localSettings: StoreSettings | undefined =
      ownerSettingsOverride && phone === activeClean
        ? { ...(storedLocalSettings || ({} as StoreSettings)), ...ownerSettingsOverride }
        : storedLocalSettings;
    const serverStore = storeMap.get(phone);
    const isOnlineStoreEnabled = localSettings?.onlineStoreUpdatedAt
      ? localSettings.enableOnlineStore !== false
      : serverStore?.enableOnlineStore !== undefined
      ? serverStore.enableOnlineStore !== false
      : localSettings
      ? localSettings.enableOnlineStore !== false
      : masterCached?.enableOnlineStore !== undefined
      ? masterCached.enableOnlineStore !== false
      : localDisc?.enableOnlineStore !== false;

    const localRawItems = hasPartition ? loadItems(phone) : [];
    const deletedLocalIds = hasPartition ? new Set(getDeletedItemIds(phone)) : new Set<string>();
    const localOrders = hasPartition ? loadOnlineOrders(phone) : [];

    const isPrimaryOrMaster = phone === PRIMARY_STORE_PHONE || phone === SHARED_STORE_PHONE;
    const isSahanya = phone === PRIMARY_STORE_PHONE;
    const isMaster = phone === SHARED_STORE_PHONE;
    const storeNameSinhala =
      (isMaster ? 'OD MART' : '') ||
      pickCleanStoreCatalogText(
        phone,
        localSettings?.storeNameSinhala,
        serverStore?.storeNameSinhala,
        localSettings?.storeName,
        serverStore?.storeName,
        regAcc?.storeName,
        pendingReg?.storeName,
        masterCached?.storeName,
        localDisc?.storeName,
        localSettings?.ownerName,
        localSettings?.loginUsername,
        regAcc?.ownerName,
        pendingReg?.ownerName
      ) ||
      `වෙළඳසැල (${phone})`;
    const storeName =
      (isMaster ? 'OD MART' : '') ||
      pickCleanStoreCatalogText(
        phone,
        localSettings?.storeName,
        serverStore?.storeName,
        storeNameSinhala
      ) ||
      storeNameSinhala;
    const rawDisplayPhone = String(
      localSettings?.displayPhone ||
        serverStore?.displayPhone ||
        masterCached?.displayPhone ||
        localSettings?.phone ||
        regAcc?.displayPhone ||
        pendingReg?.phone ||
        phone
    ).trim();
    const dispDigits = cleanPhoneDigits(rawDisplayPhone);
    const displayPhone =
      !isMaster && (dispDigits === SHARED_STORE_PHONE || (!isSahanya && dispDigits === PRIMARY_STORE_PHONE))
        ? regAcc?.displayPhone && !isForeignBrandingForStore(phone, regAcc.displayPhone)
          ? regAcc.displayPhone
          : phone
        : rawDisplayPhone;
    const rawLocalLogo = localSettings?.logoUrl || pendingReg?.logoUrl || masterCached?.logoUrl || '';
    const safeLocalLogo =
      rawLocalLogo &&
      (isMaster || !isMasterLogoPath(rawLocalLogo)) &&
      (isSahanya || (rawLocalLogo !== '/sahanya_logo.png' && rawLocalLogo !== '/sahanya_logo.svg'))
        ? rawLocalLogo
        : '';
    const safeServerLogo =
      serverStore?.logoUrl &&
      (isMaster || !isMasterLogoPath(serverStore.logoUrl)) &&
      (isSahanya || (serverStore.logoUrl !== '/sahanya_logo.png' && serverStore.logoUrl !== '/sahanya_logo.svg'))
        ? serverStore.logoUrl
        : '';
    const logoUrl =
      safeLocalLogo ||
      safeServerLogo ||
      (isSahanya ? '/sahanya_logo.png' : isMaster ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' : '');
    const localDetTs = localSettings?.storeDetailsUpdatedAt ? new Date(localSettings.storeDetailsUpdatedAt).getTime() : 0;
    const serverDetTs = serverStore?.storeDetailsUpdatedAt ? new Date(serverStore.storeDetailsUpdatedAt).getTime() : 0;
    const stripLeakedAddr = (val: any): string => {
      const s = String(val || '').trim();
      if (!s) return '';
      if (!isPrimaryOrMaster) {
        const low = s.toLowerCase();
        if (low.includes('main street, deniyaya') || low.includes('ප්‍රධාන වීදිය, දෙනියාය')) return '';
      }
      return s;
    };
    const locAddrClean = stripLeakedAddr(localSettings?.address);
    const srvAddrClean = stripLeakedAddr(serverStore?.address);
    const address =
      serverDetTs > localDetTs && srvAddrClean
        ? srvAddrClean
        : localDetTs > serverDetTs && locAddrClean
        ? locAddrClean
        : locAddrClean || srvAddrClean || stripLeakedAddr(pendingReg?.address) || stripLeakedAddr(masterCached?.address) || '';

    const localEligibleProducts: OnlineCatalogProduct[] = [];
    for (const it of localRawItems) {
      if (!it || isTestItem(it) || hasLettersInBarcode(it.barcode)) continue;
      if (!isItemBelongingToStore(it, phone)) continue;
      if (it.id && deletedLocalIds.has(String(it.id))) continue;
      const bcLower = String(it.barcode || '').trim().toLowerCase();
      if (bcLower && (deletedLocalIds.has(bcLower) || deletedLocalIds.has(`bc:${bcLower}`))) continue;
      if (it.onlineAvailable === false) continue;

      const actualStockQty = getEffectiveLocalStockQty(it);
      let sellingPrice = parseNumSafe(it.sellingPrice);
      let wholesalePrice = parseNumSafe(it.wholesalePrice);
      if (Array.isArray(it.batches) && it.batches.length > 0) {
        if (sellingPrice <= 0) {
          const activeBatch =
            it.batches.find(
              (b) =>
                parseNumSafe(b?.sellingPrice) > 0 &&
                parseNumSafe(b?.quantity) + parseNumSafe(b?.freeQuantity) > 0
            ) || it.batches.find((b) => parseNumSafe(b?.sellingPrice) > 0);
          if (activeBatch) sellingPrice = parseNumSafe(activeBatch.sellingPrice);
        }
        if (wholesalePrice <= 0) {
          const activeWBatch =
            it.batches.find(
              (b) =>
                parseNumSafe(b?.wholesalePrice) > 0 &&
                parseNumSafe(b?.quantity) + parseNumSafe(b?.freeQuantity) > 0
            ) || it.batches.find((b) => parseNumSafe(b?.wholesalePrice) > 0);
          if (activeWBatch) wholesalePrice = parseNumSafe(activeWBatch.wholesalePrice);
        }
      }
      if (actualStockQty <= 0 || (sellingPrice <= 0 && wholesalePrice <= 0)) continue;

      let pendingReserved = 0;
      for (const ord of localOrders) {
        if (!ord || ord.status !== 'pending' || !Array.isArray(ord.items)) continue;
        for (const oi of ord.items) {
          if (
            (oi.itemId && it.id && String(oi.itemId) === String(it.id)) ||
            (oi.barcode && it.barcode && String(oi.barcode) === String(it.barcode))
          ) {
            pendingReserved += Math.max(0, Number(oi.quantity) || 0);
          }
        }
      }
      const availableToOrder = Math.max(0, Math.round((actualStockQty - pendingReserved) * 1000) / 1000);
      const isStoreWholesaleActive = Boolean(localSettings?.enableWholesaleTab ?? serverStore?.enableWholesaleTab);
      const cleanWholesaleTiers = Array.isArray(it.wholesaleTiers)
        ? it.wholesaleTiers
            .map((t: any) => ({
              id: String(t?.id || `tier-${Math.random().toString(36).slice(2, 7)}`),
              minQty: parseNumSafe(t?.minQty),
              unitPrice: parseNumSafe(t?.unitPrice),
            }))
            .filter((t) => t.minQty > 0 && t.unitPrice > 0)
            .sort((a, b) => a.minQty - b.minQty)
        : [];
      const itemParticipatesInWholesale =
        it.wholesaleEnabled === true ||
        (it.wholesaleEnabled !== false &&
          (wholesalePrice > 0 || cleanWholesaleTiers.length > 0));

      localEligibleProducts.push({
        id: String(it.id),
        storePhone: phone,
        storeName: storeName || storeNameSinhala,
        storeNameSinhala: storeNameSinhala || storeName,
        storeLogoUrl: logoUrl,
        storeAddress: address,
        storePhoneDisplay: displayPhone,
        barcode: String(it.barcode || ''),
        nameSinhala: String(it.nameSinhala || it.nameEnglish || 'භාණ්ඩය').trim(),
        nameEnglish: String(it.nameEnglish || '').trim(),
        category: String(it.category || 'Groceries & Other'),
        unit: String(it.unit || 'pcs'),
        netWeightVolume: it.netWeightVolume ? String(it.netWeightVolume) : undefined,
        isWeighed: Boolean(it.isWeighed),
        sellingPrice: Math.max(0, sellingPrice),
        wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
        wholesaleEnabled: isStoreWholesaleActive ? Boolean(itemParticipatesInWholesale) : false,
        wholesaleTiers:
          isStoreWholesaleActive && itemParticipatesInWholesale && cleanWholesaleTiers.length > 0
            ? cleanWholesaleTiers
            : undefined,
        stockQuantity: availableToOrder,
        actualStockQuantity: actualStockQty,
        reservedPendingQuantity: pendingReserved,
        imageUrl: getEffectiveItemImage(it, phone) || undefined,
      });
    }

    const serverLeakDetected = Boolean(
      !isPrimaryOrMaster &&
        serverStore &&
        (isSahanyaBrandingText(serverStore.storeName) ||
          isSahanyaBrandingText(serverStore.storeNameSinhala) ||
          serverStore.logoUrl === '/sahanya_logo.png')
    );
    const existingServerProds = sanitizeStoreProductsList(
      phone,
      productsByStore.get(phone) || [],
      serverLeakDetected
    );
    // Trust server products whenever the server has products for this store;
    // fall back to local eligible items if the store is missing on server OR server returned 0 items
    // while this device already has valid local stock waiting to sync.
    const mergedStoreProds = !isOnlineStoreEnabled
      ? []
      : existingServerProds.length > 0
      ? existingServerProds
      : localEligibleProducts;
    const cleanFinalProds = mergedStoreProds.map((p) => {
      const serverImg = normalizeProductImageUrl(p.imageUrl) || undefined;
      const enrichedImg =
        serverImg ||
        getEffectiveItemImage(
          {
            id: p.id,
            barcode: p.barcode,
            nameSinhala: p.nameSinhala,
            nameEnglish: p.nameEnglish,
            imageUrl: p.imageUrl,
          },
          phone
        ) ||
        undefined;
      return {
        ...p,
        storePhone: phone,
        storeName: storeName || storeNameSinhala,
        storeNameSinhala: storeNameSinhala || storeName,
        storeLogoUrl: logoUrl,
        storeAddress: address,
        storePhoneDisplay: displayPhone,
        ...(enrichedImg ? { imageUrl: enrichedImg } : {}),
      };
    });
    productsByStore.set(phone, cleanFinalProds);

    const storeStockQty =
      Math.round(cleanFinalProds.reduce((sum, p) => sum + Math.max(0, Number(p.stockQuantity) || 0), 0) * 1000) /
      1000;
    const fallbackTotalStock = !isOnlineStoreEnabled
      ? 0
      : serverStore
      ? Math.max(0, Number(serverStore.totalStockQuantity) || 0)
      : Math.max(
          Number(masterCached?.totalStockQuantity) || 0,
          Number(localDisc?.totalStockQuantity) || 0
        );
    const resolvedIsOnline =
      typeof serverStore?.isOnline === 'boolean'
        ? serverStore.isOnline
        : typeof masterCached?.isOnline === 'boolean'
        ? masterCached.isOnline
        : false;

    if (!serverStore) {
      storeMap.set(phone, {
        storePhone: phone,
        storeName: storeName || storeNameSinhala,
        storeNameSinhala: storeNameSinhala || storeName,
        address,
        city: String(localSettings?.city || '').trim(),
        displayPhone,
        whatsapp: String(localSettings?.whatsapp || displayPhone).trim(),
        logoUrl,
        tagline: String(localSettings?.tagline || '').trim(),
        itemCount: !isOnlineStoreEnabled
          ? 0
          : cleanFinalProds.length > 0
          ? cleanFinalProds.length
          : Number(masterCached?.itemCount) || Number(localDisc?.itemCount) || 0,
        totalStockQuantity: !isOnlineStoreEnabled
          ? 0
          : cleanFinalProds.length > 0
          ? storeStockQty
          : fallbackTotalStock,
        enableOnlineStore: isOnlineStoreEnabled,
        enableWholesaleTab: Boolean(localSettings?.enableWholesaleTab),
        isOnline: resolvedIsOnline,
        lastSyncedAt: masterCached?.lastActive || localDisc?.lastActive,
        paymentQrUrl: typeof localSettings?.paymentQrUrl === 'string' ? localSettings.paymentQrUrl : '',
        bankName: String(localSettings?.bankName || '').trim(),
        bankAccountNumber: String(localSettings?.bankAccountNumber || '').trim(),
        bankAccountName: String(localSettings?.bankAccountName || '').trim(),
        bankBranch: String(localSettings?.bankBranch || '').trim(),
        bankDetailsUpdatedAt: String(localSettings?.bankDetailsUpdatedAt || '').trim(),
        acceptsCardPayments: localSettings?.acceptsCardPayments !== false,
        acceptsQrPayments: localSettings?.acceptsQrPayments !== false,
        deliveryRates: localSettings?.deliveryRates,
      });
    } else {
      const serverBankTs = serverStore.bankDetailsUpdatedAt ? new Date(serverStore.bankDetailsUpdatedAt).getTime() : 0;
      const localBankTs = localSettings?.bankDetailsUpdatedAt ? new Date(localSettings.bankDetailsUpdatedAt).getTime() : 0;
      const pickBankField = (srvVal?: string, locVal?: string): string => {
        const sv = String(srvVal || '').trim();
        const lv = String(locVal || '').trim();
        if (localBankTs > serverBankTs && lv) return lv;
        if (serverBankTs > localBankTs && sv) return sv;
        return sv || lv;
      };
      storeMap.set(phone, {
        ...serverStore,
        storeName: storeName || serverStore.storeName,
        storeNameSinhala: storeNameSinhala || serverStore.storeNameSinhala,
        displayPhone: displayPhone || serverStore.displayPhone,
        logoUrl: logoUrl || serverStore.logoUrl,
        address: address || serverStore.address,
        paymentQrUrl: pickBankField(serverStore.paymentQrUrl, localSettings?.paymentQrUrl),
        bankName: pickBankField(serverStore.bankName, localSettings?.bankName),
        bankAccountNumber: pickBankField(serverStore.bankAccountNumber, localSettings?.bankAccountNumber),
        bankAccountName: pickBankField(serverStore.bankAccountName, localSettings?.bankAccountName),
        bankBranch: pickBankField(serverStore.bankBranch, localSettings?.bankBranch),
        bankDetailsUpdatedAt:
          localBankTs > serverBankTs
            ? localSettings?.bankDetailsUpdatedAt
            : serverStore.bankDetailsUpdatedAt || localSettings?.bankDetailsUpdatedAt,
        storeDetailsUpdatedAt:
          localDetTs > serverDetTs
            ? localSettings?.storeDetailsUpdatedAt
            : serverStore.storeDetailsUpdatedAt || localSettings?.storeDetailsUpdatedAt,
        enableOnlineStore: isOnlineStoreEnabled,
        enableWholesaleTab: Boolean(serverStore.enableWholesaleTab ?? localSettings?.enableWholesaleTab),
        itemCount: isOnlineStoreEnabled ? cleanFinalProds.length : 0,
        totalStockQuantity: isOnlineStoreEnabled && cleanFinalProds.length > 0 ? storeStockQty : 0,
        isOnline: resolvedIsOnline,
        lastSyncedAt: serverStore.lastSyncedAt || masterCached?.lastActive,
        deliveryRates: pickNewerDeliveryRates(serverStore.deliveryRates, localSettings?.deliveryRates),
      });
    }
  }

  const mergedProducts: OnlineCatalogProduct[] = [];
  const mergedStores = Array.from(storeMap.values()).map((st) => {
    const prods = productsByStore.get(st.storePhone) || [];
    const totalQty =
      Math.round(prods.reduce((sum, p) => sum + Math.max(0, Number(p.stockQuantity) || 0), 0) * 1000) / 1000;
    mergedProducts.push(...prods);
    return {
      ...st,
      itemCount: prods.length > 0 ? prods.length : st.itemCount || 0,
      totalStockQuantity: prods.length > 0 ? totalQty : st.totalStockQuantity || 0,
    };
  });

  return deduplicateCatalogStoresAndProducts(mergedStores, mergedProducts);
}

const ONLINE_CATEGORY_OPTIONS: ItemCategory[] = DEFAULT_ITEM_CATEGORIES;

const ONLINE_UNIT_OPTIONS: UnitOption[] = DEFAULT_ITEM_UNITS;

export const OnlineStoreView: React.FC<OnlineStoreViewProps> = ({
  isOpen = true,
  onClose,
  isStandalone = false,
  canManageStore = false,
  activeStorePhone,
  storeSettings,
  onUpdateStoreSettings,
  onItemsUpdated,
  onOpenStock,
  onOpenShopLogin,
}) => {
  const { language } = useLanguage();
  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';
  const [storeModel, setStoreModel] = useState<'grid' | 'classic'>(() => {
    try {
      return localStorage.getItem('online_store_model_v1') === 'classic' ? 'classic' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const switchStoreModel = (next: 'grid' | 'classic') => {
    setStoreModel(next);
    try {
      localStorage.setItem('online_store_model_v1', next);
    } catch {}
  };
  const initialCatalog = useMemo(() => readCachedCatalog(), []);
  const [stores, setStores] = useState<OnlineCatalogStore[]>(initialCatalog.stores);
  const [products, setProducts] = useState<OnlineCatalogProduct[]>(initialCatalog.products);
  const [loading, setLoading] = useState<boolean>(
    initialCatalog.stores.length === 0 && initialCatalog.products.length === 0
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isServerReachable, setIsServerReachable] = useState<boolean>(true);

  const storesCountRef = useRef(initialCatalog.stores.length);
  const productsCountRef = useRef(initialCatalog.products.length);
  const fetchSeqRef = useRef(0);
  storesCountRef.current = stores.length;
  productsCountRef.current = products.length;

  const [selectedStorePhone, setSelectedStorePhone] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('store') || params.get('shop');
      const cleaned = cleanPhoneDigits(raw);
      if (cleaned) return cleaned;
    } catch {}
    if (!isStandalone && activeStorePhone) {
      const cleanedActive = cleanPhoneDigits(activeStorePhone);
      if (cleanedActive) return cleanedActive;
    }
    return 'ALL';
  });
  useEffect(() => {
    if (isStandalone || !isOpen || !activeStorePhone) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (cleanPhoneDigits(params.get('store') || params.get('shop'))) return;
    } catch {}
    const cleanedActive = cleanPhoneDigits(activeStorePhone);
    if (cleanedActive) setSelectedStorePhone(cleanedActive);
  }, [isStandalone, isOpen, activeStorePhone]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [cart, setCart] = useState<OnlineCartLine[]>(() => {
    try {
      const raw = sessionStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Checkout form state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [fulfillmentMethod, setFulfillmentMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [orderNotes, setOrderNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingStorePhone, setSubmittingStorePhone] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [brokenModel1Urls, setBrokenModel1Urls] = useState<Record<string, boolean>>({});
  const [confirmedOrders, setConfirmedOrders] = useState<OnlineOrder[] | null>(null);

  // Per-store independent payment states (Card details live strictly in memory — NEVER persisted)
  const [paymentMethodByStore, setPaymentMethodByStore] = useState<Record<string, StorePayChoice>>({});
  const [cardFormsByStore, setCardFormsByStore] = useState<Record<string, CardFormState>>({});
  const [qrPayByStore, setQrPayByStore] = useState<Record<string, QrPayState>>({});
  const [qrDisplayModeByStore, setQrDisplayModeByStore] = useState<Record<string, 'uploaded' | 'generated'>>({});
  const [activeQrScannerStorePhone, setActiveQrScannerStorePhone] = useState<string | null>(null);
  const [printingCustomerOrder, setPrintingCustomerOrder] = useState<OnlineOrder | null>(null);
  const [copiedAccountStorePhone, setCopiedAccountStorePhone] = useState<string | null>(null);
  const [editingBankForStorePhone, setEditingBankForStorePhone] = useState<string | null>(null);
  const [inlineBankForm, setInlineBankForm] = useState({
    bankName: '',
    bankBranch: '',
    bankAccountNumber: '',
    bankAccountName: '',
  });
  const [savingInlineBank, setSavingInlineBank] = useState(false);
  const [inlineBankError, setInlineBankError] = useState<string | null>(null);

  // Per-store delivery transport vehicle, auto-estimated distance & courier weight selection
  const [deliveryVehicleByStore, setDeliveryVehicleByStore] = useState<Record<string, DeliveryVehicleType>>({});
  const [deliveryDistanceByStore, setDeliveryDistanceByStore] = useState<Record<string, string>>({});
  const [deliveryWeightByStore, setDeliveryWeightByStore] = useState<Record<string, string>>({});
  const [distanceEstimateMetaByStore, setDistanceEstimateMetaByStore] = useState<
    Record<
      string,
      {
        status: 'idle' | 'loading' | 'estimated' | 'manual' | 'missing_store_address' | 'not_found';
        distanceKm?: number;
        matchedStorePlace?: string;
        matchedCustomerPlace?: string;
      }
    >
  >({});
  const manualDistanceAddrRef = useRef<Record<string, string>>({});

  // Optional standalone PWA install prompt
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [enablingMyStore, setEnablingMyStore] = useState(false);
  const [enableFeedback, setEnableFeedback] = useState<string | null>(null);

  // Owner quick add product (barcode-free) modal state
  const [isAddProductModalOpen, setIsAddProductModalOpen] = useState(false);
  const [newProdNameSi, setNewProdNameSi] = useState('');
  const [newProdNameEn, setNewProdNameEn] = useState('');
  const [newProdNetWeight, setNewProdNetWeight] = useState('');
  const [newProdRetailPrice, setNewProdRetailPrice] = useState('');
  const [newProdWholesalePrice, setNewProdWholesalePrice] = useState('');
  const [newProdStockQty, setNewProdStockQty] = useState('10');
  const [newProdUnit, setNewProdUnit] = useState<ItemUnit>('pcs');
  const [newProdCategory, setNewProdCategory] = useState<ItemCategory>('Groceries & Other');
  const [newProdImageUrl, setNewProdImageUrl] = useState<string | null>(null);
  const [pickingForAddProduct, setPickingForAddProduct] = useState(false);
  const [editingImageProduct, setEditingImageProduct] = useState<OnlineCatalogProduct | null>(null);
  const [autoFetchingOnlineImages, setAutoFetchingOnlineImages] = useState(false);
  const [autoFetchOnlineProgress, setAutoFetchOnlineProgress] = useState<{ done: number; total: number } | null>(null);
  const autoFetchOnlineRunRef = useRef(false);
  const syncedOnlineCachedKeysRef = useRef<Set<string>>(new Set());
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [addProductError, setAddProductError] = useState<string | null>(null);
  const [onlineCustomCategories, setOnlineCustomCategories] = useState<string[]>(() =>
    loadCustomCategories(activeStorePhone)
  );
  const [onlineCustomUnits, setOnlineCustomUnits] = useState<UnitOption[]>(() =>
    loadCustomUnits(activeStorePhone)
  );
  const [onlineCustomSizes, setOnlineCustomSizes] = useState<string[]>(() =>
    loadCustomSizes(activeStorePhone)
  );
  const [showOnlineNewCat, setShowOnlineNewCat] = useState(false);
  const [onlineNewCatVal, setOnlineNewCatVal] = useState('');
  const [showOnlineNewUnit, setShowOnlineNewUnit] = useState(false);
  const [onlineNewUnitCode, setOnlineNewUnitCode] = useState('');
  const [onlineNewUnitLabel, setOnlineNewUnitLabel] = useState('');
  const [showOnlineNewSize, setShowOnlineNewSize] = useState(false);
  const [onlineNewSizeVal, setOnlineNewSizeVal] = useState('');
  const [onlineDimL, setOnlineDimL] = useState('');
  const [onlineDimW, setOnlineDimW] = useState('');
  const [onlineDimH, setOnlineDimH] = useState('');
  const [onlineDimU, setOnlineDimU] = useState('m');

  useEffect(() => {
    if (!isStandalone) return;
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, [isStandalone]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {}
  }, [cart]);

  // Sync cart items against latest server catalog stock (actual stock minus unconfirmed pending orders)
  useEffect(() => {
    if (products.length === 0) return;
    setCart((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      let clampedNames: string[] = [];
      const next: OnlineCartLine[] = [];

      for (const line of prev) {
        const latest = products.find(
          (p) => p.storePhone === line.product.storePhone && p.id === line.product.id
        );
        if (!latest) {
          next.push(line);
          continue;
        }
        const maxAvail = Math.max(0, Number(latest.stockQuantity) || 0);
        if (maxAvail <= 0) {
          changed = true;
          clampedNames.push(getLocalizedItemName(latest, language));
          continue;
        }
        const clampedQty = Math.min(maxAvail, line.quantity);
        if (
          clampedQty !== line.quantity ||
          latest.stockQuantity !== line.product.stockQuantity ||
          latest.reservedPendingQuantity !== line.product.reservedPendingQuantity
        ) {
          changed = true;
          if (clampedQty < line.quantity) clampedNames.push(getLocalizedItemName(latest, language));
          next.push({ product: latest, quantity: clampedQty });
        } else {
          next.push(line);
        }
      }

      if (clampedNames.length > 0) {
        setStockWarning(
          `⚠️ පවතින තොග සීමාව අනුව (${clampedNames.join(', ')}) ප්‍රමාණය යාවත්කාලීන කරන ලදී.`
        );
      }
      return changed ? next : prev;
    });
  }, [products]);

  const fetchCatalog = useCallback(
    async (flushLocalFirst: boolean = false, background?: boolean) => {
      const silentBackground =
        background ?? (storesCountRef.current > 0 || productsCountRef.current > 0);

      // Immediately seed with cached + local stores/items if nothing displayed yet so UI is never blank
      if (storesCountRef.current === 0 && productsCountRef.current === 0) {
        const cached = readCachedCatalog();
        const localSeed = mergeCatalogWithLocalStores(
          cached.stores,
          cached.products,
          activeStorePhone,
          false,
          [],
          storeSettings
        );
        if (localSeed.stores.length > 0 || localSeed.products.length > 0) {
          setStores(localSeed.stores);
          setProducts(localSeed.products);
          setLoading(false);
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = readCachedCatalog();
        const offlineMerged = mergeCatalogWithLocalStores(
          cached.stores.map((s) => ({ ...s, isOnline: false })),
          cached.products,
          activeStorePhone,
          false,
          [],
          storeSettings
        );
        setIsBrowserOnline(false);
        setIsServerReachable(false);
        if (offlineMerged.stores.length > 0 || offlineMerged.products.length > 0) {
          setStores(offlineMerged.stores);
          setProducts(offlineMerged.products);
        }
        setError(null);
        setLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (silentBackground) {
        setIsRefreshing(true);
      } else if (storesCountRef.current === 0 && productsCountRef.current === 0) {
        setLoading(true);
        setError(null);
      }
      const mySeq = ++fetchSeqRef.current;

      // Flush pending registrations and sync ONLY the currently active shop in background (never push stale other-store localStorage partitions)
      if (flushLocalFirst && (typeof navigator === 'undefined' || navigator.onLine)) {
        void (async () => {
          try {
            await flushPendingStoreRegistrations();

            if (activeStorePhone || hasExplicitStorePhone()) {
              const effActive = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());
              if (effActive && hasLocalPartitionSettings(effActive)) {
                await syncWithServer(effActive);
              }
            }

            // Silently pull fresh catalog once background sync finishes
            const bgRes = await fetch('/api/online-store/catalog', {
              cache: 'no-store',
              headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
            });
            const bgData = await bgRes.json();
            if (bgData?.success) {
              setIsServerReachable(true);
              if (Array.isArray(bgData.deletedPhones)) {
                bgData.deletedPhones.forEach((dp: any) => {
                  const cp = cleanPhoneDigits(dp);
                  if (cp) removeAllStoreLocalDataForPhone(cp);
                });
              }
              const rawBgStores: OnlineCatalogStore[] = Array.isArray(bgData.stores) ? bgData.stores : [];
              const rawBgProducts: OnlineCatalogProduct[] = Array.isArray(bgData.products) ? bgData.products : [];
              const bgDeleted: string[] = Array.isArray(bgData.deletedPhones) ? bgData.deletedPhones : [];
              const mergedBg = mergeCatalogWithLocalStores(
                rawBgStores,
                rawBgProducts,
                activeStorePhone,
                true,
                bgDeleted,
                storeSettings
              );
              setStores(mergedBg.stores);
              setProducts(mergedBg.products);
              try {
                localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(mergedBg));
              } catch {}
            }
          } catch {}
        })();
      }

      try {
        const res = await fetch('/api/online-store/catalog', {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
        });
        const data = await res.json();
        if (mySeq !== fetchSeqRef.current) return;
        if (data?.success) {
          setIsServerReachable(true);
          if (Array.isArray(data.deletedPhones)) {
            data.deletedPhones.forEach((dp: any) => {
              const cp = cleanPhoneDigits(dp);
              if (cp) removeAllStoreLocalDataForPhone(cp);
            });
          }
          const rawStores: OnlineCatalogStore[] = Array.isArray(data.stores) ? data.stores : [];
          const rawProducts: OnlineCatalogProduct[] = Array.isArray(data.products) ? data.products : [];
          const deletedArr: string[] = Array.isArray(data.deletedPhones) ? data.deletedPhones : [];
          const merged = mergeCatalogWithLocalStores(
            rawStores,
            rawProducts,
            activeStorePhone,
            true,
            deletedArr,
            storeSettings
          );
          setStores(merged.stores);
          setProducts(merged.products);
          setError(null);
          try {
            localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(merged));
          } catch {}
          setSelectedStorePhone((prev) => {
            if (prev === 'ALL') return 'ALL';
            const normPrev = cleanPhoneDigits(prev);
            const matched =
              merged.stores.find(
                (s) => s.storePhone === prev || cleanPhoneDigits(s.storePhone) === normPrev
              ) ||
              merged.stores.find((s) => cleanPhoneDigits(s.displayPhone) === normPrev);
            return matched ? matched.storePhone : prev;
          });
        } else {
          setIsServerReachable(false);
          const cached = readCachedCatalog();
          const localFallback = mergeCatalogWithLocalStores(
            cached.stores.map((s) => ({ ...s, isOnline: false })),
            cached.products,
            activeStorePhone,
            false,
            [],
            storeSettings
          );
          if (localFallback.stores.length > 0) {
            setStores(localFallback.stores);
            setProducts(localFallback.products);
            setError(null);
          } else if (!silentBackground) {
            setError(data?.error || 'භාණ්ඩ ලැයිස්තුව ලබාගැනීමට නොහැකි විය.');
          }
        }
      } catch {
        setIsServerReachable(false);
        const cached = readCachedCatalog();
        const localFallback = mergeCatalogWithLocalStores(
          cached.stores.map((s) => ({ ...s, isOnline: false })),
          cached.products,
          activeStorePhone,
          false,
          [],
          storeSettings
        );
        if (localFallback.stores.length > 0) {
          setStores(localFallback.stores);
          setProducts(localFallback.products);
          setError(null);
        } else if (!silentBackground) {
          setError('සර්වර් සම්බන්ධතාවය පරීක්ෂා කරන්න.');
        }
      } finally {
        if (mySeq === fetchSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [activeStorePhone, storeSettings]
  );

  useEffect(() => {
    const onBrowserOnline = () => setIsBrowserOnline(true);
    const onBrowserOffline = () => {
      setIsBrowserOnline(false);
      setIsServerReachable(false);
    };
    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('offline', onBrowserOffline);
    return () => {
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('offline', onBrowserOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen && !isStandalone) return;
    void fetchCatalog(!isStandalone);

    const handleInstantRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchCatalog(false, true);
    };
    const handleStorageRefresh = (ev: StorageEvent) => {
      if (!ev.key || ev.key === CATALOG_CACHE_KEY) return;
      if (
        ev.key.includes('items') ||
        ev.key.includes('online_orders') ||
        ev.key.includes('settings')
      ) {
        void fetchCatalog(false, true);
      }
    };

    window.addEventListener('focus', handleInstantRefresh);
    window.addEventListener('online', handleInstantRefresh);
    window.addEventListener('offline', handleInstantRefresh);
    document.addEventListener('visibilitychange', handleInstantRefresh);
    window.addEventListener('sahanya_data_synced', handleInstantRefresh);
    window.addEventListener('sahanya_local_data_changed', handleInstantRefresh);
    window.addEventListener('sahanya_online_orders_updated', handleInstantRefresh);
    window.addEventListener('sahanya_new_online_order_arrived', handleInstantRefresh);
    window.addEventListener('storage', handleStorageRefresh);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sahanya_online_orders_bc');
        bc.onmessage = (ev) => {
          const t = ev?.data?.type;
          if (t === 'orders_placed' || t === 'order_updated' || t === 'catalog_updated') {
            void fetchCatalog(false, true);
          }
        };
      } catch {}
    }

    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connectStream = () => {
      if (closed || typeof EventSource === 'undefined') return;
      try {
        es = new EventSource('/api/online-store/stream');
        es.onmessage = (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            if (payload?.type === 'catalog_updated') {
              void fetchCatalog(false, true);
            }
          } catch {}
        };
        es.onerror = () => {
          try {
            es?.close();
          } catch {}
          es = null;
          if (!closed && !reconnectTimer) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              connectStream();
            }, 2000);
          }
        };
      } catch {}
    };
    connectStream();

    // Lightweight fallback poll so storefront stays fresh even behind sleep/proxy idle drops
    const fallbackPoll = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchCatalog(false, true);
    }, 3500);

    return () => {
      closed = true;
      window.removeEventListener('focus', handleInstantRefresh);
      window.removeEventListener('online', handleInstantRefresh);
      window.removeEventListener('offline', handleInstantRefresh);
      document.removeEventListener('visibilitychange', handleInstantRefresh);
      window.removeEventListener('sahanya_data_synced', handleInstantRefresh);
      window.removeEventListener('sahanya_local_data_changed', handleInstantRefresh);
      window.removeEventListener('sahanya_online_orders_updated', handleInstantRefresh);
      window.removeEventListener('sahanya_new_online_order_arrived', handleInstantRefresh);
      window.removeEventListener('storage', handleStorageRefresh);
      clearInterval(fallbackPoll);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      if (es) {
        try {
          es.close();
        } catch {}
      }
    };
  }, [isOpen, isStandalone, activeStorePhone, fetchCatalog]);

  useEffect(() => {
    if (isCartOpen) {
      void fetchCatalog(false, true);
    }
  }, [isCartOpen, fetchCatalog]);

  const selectedStoreObj = useMemo(() => {
    if (selectedStorePhone === 'ALL') return null;
    const norm = cleanPhoneDigits(selectedStorePhone);
    return (
      stores.find(
        (s) => s.storePhone === selectedStorePhone || (norm && cleanPhoneDigits(s.storePhone) === norm)
      ) ||
      stores.find((s) => norm && cleanPhoneDigits(s.displayPhone) === norm) ||
      null
    );
  }, [stores, selectedStorePhone]);

  const canonicalSelectedStorePhone = useMemo(() => {
    if (selectedStorePhone === 'ALL') return 'ALL';
    if (selectedStoreObj?.storePhone) return cleanPhoneDigits(selectedStoreObj.storePhone) || selectedStoreObj.storePhone;
    return cleanPhoneDigits(selectedStorePhone) || selectedStorePhone;
  }, [selectedStorePhone, selectedStoreObj]);

  const productMatchesSelectedStore = useCallback(
    (p: OnlineCatalogProduct): boolean => {
      if (canonicalSelectedStorePhone === 'ALL') return true;
      const prodPhone = cleanPhoneDigits(p.storePhone) || p.storePhone;
      return Boolean(prodPhone && prodPhone === canonicalSelectedStorePhone);
    },
    [canonicalSelectedStorePhone]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (!productMatchesSelectedStore(p)) return;
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products, productMatchesSelectedStore]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!productMatchesSelectedStore(p)) return false;
      if (selectedCategory !== 'ALL' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        (p.nameSinhala || '').toLowerCase().includes(q) ||
        (p.nameEnglish || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.storeName || '').toLowerCase().includes(q) ||
        (p.storeNameSinhala || '').toLowerCase().includes(q) ||
        (p.storePhone || '').toLowerCase().includes(q) ||
        (p.storePhoneDisplay || '').toLowerCase().includes(q)
      );
    });
  }, [products, productMatchesSelectedStore, selectedCategory, searchQuery]);

  const storeByPhoneMap = useMemo(() => {
    const map = new Map<string, OnlineCatalogStore>();
    stores.forEach((st) => {
      const k = cleanPhoneDigits(st.storePhone) || st.storePhone;
      if (k) map.set(k, st);
    });
    return map;
  }, [stores]);

  const isStoreCurrentlyOnline = useCallback(
    (st?: OnlineCatalogStore | null): boolean => {
      if (!isBrowserOnline || !isServerReachable) return false;
      if (!st) return false;
      if (st.isOnline === true) return true;
      const activeClean = cleanPhoneDigits(activeStorePhone);
      if (activeClean && cleanPhoneDigits(st.storePhone) === activeClean) return true;
      return false;
    },
    [isBrowserOnline, isServerReachable, activeStorePhone]
  );

  if (!isOpen && !isStandalone) return null;

  const currentPhone = !isStandalone && onUpdateStoreSettings ? cleanPhoneDigits(activeStorePhone || getActiveStorePhone()) : '';
  const effectiveOwnerSettings = currentPhone ? storeSettings || loadStoreSettings(currentPhone) : undefined;
  const isOwnerSession = Boolean(!isStandalone && canManageStore && onUpdateStoreSettings && currentPhone && effectiveOwnerSettings);
  const myStoreIsOnline = effectiveOwnerSettings?.enableOnlineStore !== false;
  const myValidLocalItems = isOwnerSession
    ? loadItems(currentPhone).filter((it) => it && !isTestItem(it) && !hasLettersInBarcode(it.barcode))
    : [];
  const myEligibleItemCount = myValidLocalItems.filter((it) => {
    if (it.onlineAvailable === false) return false;
    const qty = getEffectiveLocalStockQty(it);
    let price = parseNumSafe(it.sellingPrice);
    let wholesale = parseNumSafe(it.wholesalePrice);
    if (Array.isArray(it.batches) && it.batches.length > 0) {
      if (price <= 0) {
        const activeBatch =
          it.batches.find((b) => parseNumSafe(b?.sellingPrice) > 0 && parseNumSafe(b?.quantity) + parseNumSafe(b?.freeQuantity) > 0) ||
          it.batches.find((b) => parseNumSafe(b?.sellingPrice) > 0);
        if (activeBatch) price = parseNumSafe(activeBatch.sellingPrice);
      }
      if (wholesale <= 0) {
        const activeWholesaleBatch =
          it.batches.find((b) => parseNumSafe(b?.wholesalePrice) > 0 && parseNumSafe(b?.quantity) + parseNumSafe(b?.freeQuantity) > 0) ||
          it.batches.find((b) => parseNumSafe(b?.wholesalePrice) > 0);
        if (activeWholesaleBatch) wholesale = parseNumSafe(activeWholesaleBatch.wholesalePrice);
      }
    }
    return qty > 0 && (price > 0 || wholesale > 0);
  }).length;
  const myStoreDisplayName =
    effectiveOwnerSettings?.storeNameSinhala || effectiveOwnerSettings?.storeName || currentPhone;

  const handleEnableMyStoreForOnline = async () => {
    if (!isOwnerSession || !effectiveOwnerSettings || enablingMyStore) return;
    setEnablingMyStore(true);
    setEnableFeedback(null);
    try {
      const nextSettings: StoreSettings = {
        ...effectiveOwnerSettings,
        enableOnlineStore: true,
        onlineStoreUpdatedAt: new Date().toISOString(),
      };
      saveStoreSettings(nextSettings, currentPhone);
      onUpdateStoreSettings?.(nextSettings);
      const res = await toggleStoreOnlineStoreOnServer(true, currentPhone, nextSettings);
      if (res.success) {
        const count = res.publishedItemCount ?? myEligibleItemCount;
        setEnableFeedback(
          count > 0
            ? '✓ Online Store සක්‍රීය කෙරිණි!'
            : '✓ Online Store සක්‍රීය කෙරිණි! තොග කළමනාකරණයෙන් මිල (> 0) සහ තොග (> 0) ඇති භාණ්ඩ එක් කළ පසු මෙහි දිස්වේ.'
        );
        await fetchCatalog(false);
      } else {
        setEnableFeedback('⚠️ සර්වර් වෙත සම්බන්ධ වීමට නොහැකි විය. නැවත උත්සාහ කරන්න.');
      }
    } finally {
      setEnablingMyStore(false);
    }
  };

  const openAddProductModal = () => {
    setNewProdNameSi('');
    setNewProdNameEn('');
    setNewProdNetWeight('');
    setNewProdRetailPrice('');
    setNewProdWholesalePrice('');
    setNewProdStockQty('10');
    setNewProdUnit('pcs');
    setNewProdCategory('Groceries & Other');
    setNewProdImageUrl(null);
    setPickingForAddProduct(false);
    setAddProductError(null);
    setOnlineCustomCategories(loadCustomCategories(currentPhone));
    setOnlineCustomUnits(loadCustomUnits(currentPhone));
    setOnlineCustomSizes(loadCustomSizes(currentPhone));
    setShowOnlineNewCat(false);
    setShowOnlineNewUnit(false);
    setShowOnlineNewSize(false);
    setOnlineDimL('');
    setOnlineDimW('');
    setOnlineDimH('');
    setIsAddProductModalOpen(true);
  };

  const toPickerItemFromProduct = (p: OnlineCatalogProduct): Item => ({
    id: p.id,
    barcode: p.barcode || '',
    nameSinhala: p.nameSinhala,
    nameEnglish: p.nameEnglish,
    category: (p.category || 'Groceries & Other') as ItemCategory,
    unit: (p.unit || 'pcs') as ItemUnit,
    isWeighed: Boolean(p.isWeighed),
    buyingPrice: 0,
    sellingPrice: p.sellingPrice,
    stockQuantity: p.stockQuantity,
    minStockAlert: 5,
    imageUrl: p.imageUrl,
    storePhone: p.storePhone,
    updatedAt: new Date().toISOString(),
  });

  const isOwnOnlineProduct = (p: OnlineCatalogProduct) =>
    isOwnerSession &&
    Boolean(cleanPhoneDigits(currentPhone)) &&
    (isMasterStore(currentPhone) || cleanPhoneDigits(p.storePhone) === cleanPhoneDigits(currentPhone));

  const handleSaveOnlineProductImage = async (target: OnlineCatalogProduct, newUrl: string | null) => {
    const prodPhone = cleanPhoneDigits(target.storePhone) || cleanPhoneDigits(currentPhone) || currentPhone;
    const normalizedUrl = normalizeProductImageUrl(newUrl);
    const nowIso = new Date().toISOString();
    setItemImageManualLock(target.id, target.barcode, Boolean(normalizedUrl), prodPhone);
    setCachedItemImage(target.id, target.barcode, normalizedUrl, prodPhone);
    if (cleanPhoneDigits(currentPhone) && cleanPhoneDigits(currentPhone) !== prodPhone) {
      setCachedItemImage(target.id, target.barcode, normalizedUrl, currentPhone);
    }

    if (normalizedUrl) {
      setBrokenModel1Urls((prev) => {
        if (!prev[normalizedUrl]) return prev;
        const copy = { ...prev };
        delete copy[normalizedUrl];
        return copy;
      });
    }

    setProducts((prev) =>
      prev.map((p) => {
        const sameStore = cleanPhoneDigits(p.storePhone) === cleanPhoneDigits(prodPhone);
        const sameItem = p.id === target.id || (Boolean(target.barcode) && p.barcode === target.barcode);
        if (!sameStore || !sameItem) return p;
        const copy = { ...p };
        if (normalizedUrl) copy.imageUrl = normalizedUrl;
        else delete copy.imageUrl;
        return copy;
      })
    );

    const localList = loadItems(prodPhone);
    if (localList.length > 0) {
      const updatedLocal = localList.map((it) => {
        if (it.id === target.id || (Boolean(target.barcode) && it.barcode === target.barcode)) {
          const copy: Item = { ...it, storePhone: prodPhone, updatedAt: nowIso };
          if (normalizedUrl) copy.imageUrl = normalizedUrl;
          else delete copy.imageUrl;
          return copy;
        }
        return it;
      });
      const saved = saveItems(updatedLocal, prodPhone);
      if (cleanPhoneDigits(prodPhone) === cleanPhoneDigits(currentPhone)) {
        onItemsUpdated?.(saved);
      }
    }

    await saveItemImagesBatch(
      [{ id: target.id, barcode: target.barcode, imageUrl: normalizedUrl }],
      prodPhone
    ).catch(() => false);
    setEnableFeedback(
      normalizedUrl
        ? `✓ "${target.nameSinhala}" පින්තූරය Online Store වෙත සුරකින ලදී!`
        : `✓ "${target.nameSinhala}" පින්තූරය ඉවත් කරන ලදී.`
    );
  };

  const handleAutoFetchOnlineStoreImages = async () => {
    if (!isOwnerSession || autoFetchOnlineRunRef.current) return;
    const ownerClean = cleanPhoneDigits(currentPhone);
    if (!ownerClean) return;
    const canManageAll = isMasterStore(currentPhone);
    const ownMissing = filteredProducts
      .filter((p) => {
        const prodPhone = cleanPhoneDigits(p.storePhone);
        if (!canManageAll && prodPhone !== ownerClean) return false;
        if (isItemImageManualLocked(p.id, p.barcode, prodPhone || ownerClean)) return false;
        const direct = normalizeProductImageUrl(p.imageUrl);
        if (direct && !brokenModel1Urls[direct]) return false;
        const cached = getCachedItemImageAcrossPartitions(p.id, p.barcode, prodPhone || ownerClean);
        if (cached && !brokenModel1Urls[cached]) return false;
        return true;
      })
      .slice(0, 60);

    if (ownMissing.length === 0) {
      setEnableFeedback('✓ ඔබේ ආයතනයේ සියලු භාණ්ඩ සඳහා පින්තූර දැනටමත් ඇත.');
      return;
    }

    autoFetchOnlineRunRef.current = true;
    setAutoFetchingOnlineImages(true);
    setAutoFetchOnlineProgress({ done: 0, total: ownMissing.length });

    let done = 0;
    let cursor = 0;
    const foundByStore = new Map<string, Array<{ id?: string; barcode?: string; imageUrl: string | null }>>();
    const foundByStoreAndId = new Map<string, string>();
    const CONCURRENCY = 3;

    const worker = async () => {
      while (autoFetchOnlineRunRef.current) {
        const idx = cursor++;
        if (idx >= ownMissing.length) break;
        const p = ownMissing[idx];
        const targetPhone = cleanPhoneDigits(p.storePhone) || ownerClean;
        if (isItemImageManualLocked(p.id, p.barcode, targetPhone)) {
          done += 1;
          setAutoFetchOnlineProgress({ done, total: ownMissing.length });
          continue;
        }
        const fakeItem = toPickerItemFromProduct(p);
        const q = buildAutoImageQuery(fakeItem);
        const fb = getFallbackImageTopic(fakeItem);
        const cands = await searchProductImagesApi(q, p.barcode, fb);
        const url = normalizeProductImageUrl(cands[0]?.url);
        if (url && !isItemImageManualLocked(p.id, p.barcode, targetPhone)) {
          setCachedItemImage(p.id, p.barcode, url, targetPhone);
          const arr = foundByStore.get(targetPhone) || [];
          arr.push({ id: p.id, barcode: p.barcode, imageUrl: url });
          foundByStore.set(targetPhone, arr);
          foundByStoreAndId.set(`${targetPhone}::${p.id}`, url);
        }
        done += 1;
        setAutoFetchOnlineProgress({ done, total: ownMissing.length });
        await new Promise((r) => setTimeout(r, 60));
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ownMissing.length) }, () => worker()));
      if (foundByStoreAndId.size > 0) {
        setProducts((prev) =>
          prev.map((p) => {
            const pPhone = cleanPhoneDigits(p.storePhone) || ownerClean;
            const url = foundByStoreAndId.get(`${pPhone}::${p.id}`);
            return url ? { ...p, imageUrl: url } : p;
          })
        );
        const nowIso = new Date().toISOString();
        for (const [targetPhone, batch] of foundByStore.entries()) {
          const localList = loadItems(targetPhone);
          if (localList.length > 0) {
            const updatedLocal = localList.map((it) => {
              const url = foundByStoreAndId.get(`${targetPhone}::${it.id}`);
              return url ? { ...it, imageUrl: url, updatedAt: nowIso } : it;
            });
            const saved = saveItems(updatedLocal, targetPhone);
            if (targetPhone === ownerClean) {
              onItemsUpdated?.(saved);
            }
          }
          await saveItemImagesBatch(batch, targetPhone).catch(() => false);
        }
        setEnableFeedback(`✓ භාණ්ඩ ${foundByStoreAndId.size} කට ස්වයංක්‍රීයව පින්තූර එක් කර Online Store වෙත සුරකින ලදී!`);
      } else {
        setEnableFeedback('ගැලපෙන පින්තූර සොයාගත නොහැකි විය. භාණ්ඩයේ Edit (✎) බොත්තමෙන් Upload කරන්න.');
      }
    } finally {
      autoFetchOnlineRunRef.current = false;
      setAutoFetchingOnlineImages(false);
      setTimeout(() => setAutoFetchOnlineProgress(null), 1500);
    }
  };

  // Backfill any locally cached or local-item-list product image URLs across partitions
  // and sync them permanently to each product's real owning store on the server DB.
  useEffect(() => {
    if (!isOwnerSession || products.length === 0) return;
    const ownerClean = cleanPhoneDigits(currentPhone);
    if (!ownerClean) return;
    const canManageAll = isMasterStore(currentPhone);

    // Index local item-list images once per store phone involved
    const localImgCache = new Map<string, { byId: Map<string, string>; byBc: Map<string, string> }>();
    const getLocalIndex = (phone: string) => {
      const existing = localImgCache.get(phone);
      if (existing) return existing;
      const byId = new Map<string, string>();
      const byBc = new Map<string, string>();
      try {
        const list = loadItems(phone);
        for (const it of list) {
          const url = normalizeProductImageUrl(it?.imageUrl);
          if (!url) continue;
          if (it.id) byId.set(it.id, url);
          const bc = String(it.barcode || '').trim().toLowerCase();
          if (bc.length >= 4) byBc.set(bc, url);
        }
      } catch {
        // ignore read error
      }
      const index = { byId, byBc };
      localImgCache.set(phone, index);
      return index;
    };

    const ownerIdx = getLocalIndex(ownerClean);
    const batchesByStore = new Map<string, Array<{ id?: string; barcode?: string; imageUrl: string | null }>>();
    const patchMap = new Map<string, string>();

    for (const p of products) {
      const prodPhone = cleanPhoneDigits(p.storePhone);
      if (!prodPhone) continue;
      if (!canManageAll && prodPhone !== ownerClean) continue;
      if (normalizeProductImageUrl(p.imageUrl)) continue;

      const bc = String(p.barcode || '').trim().toLowerCase();
      const prodIdx = prodPhone === ownerClean ? ownerIdx : getLocalIndex(prodPhone);
      const resolvedUrl =
        getCachedItemImageAcrossPartitions(p.id, p.barcode, prodPhone) ||
        prodIdx.byId.get(p.id) ||
        (bc.length >= 4 ? prodIdx.byBc.get(bc) : undefined) ||
        ownerIdx.byId.get(p.id) ||
        (bc.length >= 4 ? ownerIdx.byBc.get(bc) : undefined) ||
        null;

      if (!resolvedUrl) continue;
      const syncKey = `${prodPhone}::${p.id}::${resolvedUrl}`;
      if (syncedOnlineCachedKeysRef.current.has(syncKey)) continue;
      syncedOnlineCachedKeysRef.current.add(syncKey);

      const batch = batchesByStore.get(prodPhone) || [];
      batch.push({ id: p.id, barcode: p.barcode, imageUrl: resolvedUrl });
      batchesByStore.set(prodPhone, batch);
      patchMap.set(`${prodPhone}::${p.id}`, resolvedUrl);
      setCachedItemImage(p.id, p.barcode, resolvedUrl, prodPhone);
    }

    if (patchMap.size > 0) {
      setProducts((prev) =>
        prev.map((p) => {
          const prodPhone = cleanPhoneDigits(p.storePhone);
          const url = patchMap.get(`${prodPhone}::${p.id}`);
          return url && !normalizeProductImageUrl(p.imageUrl) ? { ...p, imageUrl: url } : p;
        })
      );
      for (const [targetStorePhone, batch] of batchesByStore.entries()) {
        if (batch.length > 0) {
          void saveItemImagesBatch(batch, targetStorePhone);
        }
      }
    }
  }, [isOwnerSession, currentPhone, products]);

  const handleAddOnlineProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerSession || !effectiveOwnerSettings || isSavingProduct) return;
    setAddProductError(null);

    const nameSi = newProdNameSi.trim();
    if (!nameSi) {
      setAddProductError('කරුණාකර භාණ්ඩයේ නම ඇතුළත් කරන්න.');
      return;
    }

    const retailPrice = parseFloat(newProdRetailPrice) || 0;
    const wholesalePrice = parseFloat(newProdWholesalePrice) || 0;
    if (retailPrice <= 0 && wholesalePrice <= 0) {
      setAddProductError('කරුණාකර සිල්ලර මිල හෝ තොග මිල (Rs.) ඇතුළත් කරන්න.');
      return;
    }

    const stockQty = parseFloat(newProdStockQty) || 0;
    if (stockQty <= 0) {
      setAddProductError('කරුණාකර පවතින තොග ප්‍රමාණය (> 0) ඇතුළත් කරන්න.');
      return;
    }

    setIsSavingProduct(true);
    try {
      const nowIso = new Date().toISOString();
      const existingItems = loadItems(currentPhone);
      const nextNum = existingItems.reduce((max, i) => Math.max(max, i.itemNumber || 0), 0) + 1;
      const newItem: Item = {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        itemNumber: nextNum,
        barcode: '',
        nameSinhala: nameSi,
        nameEnglish: newProdNameEn.trim(),
        netWeightVolume: newProdNetWeight.trim() || undefined,
        category: newProdCategory,
        unit: newProdUnit,
        isWeighed: newProdUnit === 'kg' || newProdUnit === 'g',
        buyingPrice: 0,
        sellingPrice: retailPrice,
        wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
        batches: [
          {
            id: `batch-${Date.now()}`,
            batchName: 'ආරම්භක තොගය',
            createdAt: nowIso,
            buyingPrice: 0,
            sellingPrice: retailPrice,
            wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
            quantity: stockQty,
            freeQuantity: 0,
          },
        ],
        maxDiscountAmount: 0,
        maxDiscountPercent: 0,
        stockQuantity: stockQty,
        freeQuantity: 0,
        totalFreeReceived: 0,
        minStockAlert: 5,
        ...(newProdImageUrl ? { imageUrl: newProdImageUrl } : {}),
        onlineAvailable: true,
        updatedAt: nowIso,
      };
      if (newProdImageUrl) {
        setCachedItemImage(newItem.id, newItem.barcode, newProdImageUrl, currentPhone);
        setItemImageManualLock(newItem.id, newItem.barcode, true, currentPhone);
      }

      const nextSettings: StoreSettings = {
        ...effectiveOwnerSettings,
        enableOnlineStore: true,
        onlineStoreUpdatedAt: nowIso,
      };
      saveStoreSettings(nextSettings, currentPhone);
      onUpdateStoreSettings?.(nextSettings);

      const savedList = saveItems([newItem, ...existingItems], currentPhone);
      onItemsUpdated?.(savedList);

      await saveItemInstantly(newItem, currentPhone).catch(() => false);
      const publishRes = await toggleStoreOnlineStoreOnServer(true, currentPhone, nextSettings, savedList);

      setSelectedStorePhone((prev) => (prev === 'ALL' ? 'ALL' : currentPhone));
      setSelectedCategory('ALL');
      setSearchQuery('');
      setNewProdImageUrl(null);
      setIsAddProductModalOpen(false);
      setEnableFeedback(
        publishRes.success
          ? `✓ "${newItem.nameSinhala}" භාණ්ඩය Online Store වෙත සාර්ථකව එක් කරන ලදී!`
          : `✓ "${newItem.nameSinhala}" දේශීයව සුරකින ලදී (සර්වර් සමමුහුර්තකරණය පරීක්ෂා කරන්න).`
      );
      await fetchCatalog(false);
    } finally {
      setIsSavingProduct(false);
    }
  };

  const getProductPricingDetails = (p: OnlineCatalogProduct, qty: number = 1) => {
    const regularPrice =
      p.sellingPrice > 0 ? p.sellingPrice : p.wholesalePrice && p.wholesalePrice > 0 ? p.wholesalePrice : 0;
    const ownerStore = stores.find(
      (s) =>
        s.storePhone === p.storePhone ||
        cleanPhoneDigits(s.storePhone) === cleanPhoneDigits(p.storePhone) ||
        cleanPhoneDigits(s.displayPhone) === cleanPhoneDigits(p.storePhone)
    );
    const sortedTiers = Array.isArray(p.wholesaleTiers)
      ? [...p.wholesaleTiers]
          .filter((t) => Number(t.minQty) > 0 && Number(t.unitPrice) > 0)
          .sort((a, b) => Number(a.minQty) - Number(b.minQty))
      : [];
    const isWholesaleActive =
      Boolean(ownerStore?.enableWholesaleTab) &&
      sortedTiers.length > 0 &&
      p.wholesaleEnabled !== false;

    const matchedTier =
      isWholesaleActive && qty > 0
        ? [...sortedTiers].reverse().find((t) => qty >= Number(t.minQty))
        : undefined;
    const activePrice = matchedTier
      ? Math.round(Number(matchedTier.unitPrice) * 100) / 100
      : regularPrice;

    return {
      activePrice,
      regularPrice,
      matchedTier,
      sortedTiers,
      isWholesaleActive,
    };
  };

  const getProductEffectivePrice = (p: OnlineCatalogProduct, qty: number = 1): number =>
    getProductPricingDetails(p, qty).activePrice;

  const getCartKey = (storePhone: string, id: string) => `${storePhone}__${id}`;

  const getCartQuantity = (storePhone: string, itemId: string): number => {
    const found = cart.find(
      (line) => line.product.storePhone === storePhone && line.product.id === itemId
    );
    return found ? found.quantity : 0;
  };

  const setCartQtyExact = (product: OnlineCatalogProduct, targetQty: number) => {
    const prodLabel = getLocalizedItemName(product, language);
    const avail = Math.max(0, Number(product.stockQuantity) || 0);
    if (avail <= 0) {
      setStockWarning(`⚠️ "${prodLabel}" සඳහා දැනට තොග අවසන්ව ඇත.`);
      return;
    }
    const clampedQty = Math.min(avail, Math.max(product.isWeighed ? 0.25 : 1, Math.round(targetQty * 1000) / 1000));
    if (targetQty > avail) {
      setStockWarning(`⚠️ "${prodLabel}" සඳහා ඇණවුම් කළ හැකි උපරිම සීමාව ${avail} ${product.unit} කි.`);
    } else {
      setStockWarning(null);
    }
    setCart((prev) => {
      const idx = prev.findIndex(
        (line) => line.product.storePhone === product.storePhone && line.product.id === product.id
      );
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], product, quantity: clampedQty };
        return copy;
      }
      return [...prev, { product, quantity: clampedQty }];
    });
    setConfirmedOrders(null);
  };

  const addToCart = (product: OnlineCatalogProduct) => {
    const prodLabel = getLocalizedItemName(product, language);
    const avail = Math.max(0, Number(product.stockQuantity) || 0);
    if (avail <= 0) {
      setStockWarning(
        `⚠️ "${prodLabel}" සඳහා දැනට තොග අවසන්ව ඇත.`
      );
      return;
    }
    const currentInCart = getCartQuantity(product.storePhone, product.id);
    if (currentInCart >= avail) {
      setStockWarning(
        `⚠️ "${prodLabel}" සඳහා ඇණවුම් කළ හැකි උපරිම සීමාවට ළඟා වී ඇත.`
      );
      return;
    }
    setStockWarning(null);
    const step = product.isWeighed ? 0.5 : 1;
    setCart((prev) => {
      const idx = prev.findIndex(
        (line) => line.product.storePhone === product.storePhone && line.product.id === product.id
      );
      if (idx >= 0) {
        const nextQty = Math.min(
          avail,
          Math.round((prev[idx].quantity + step) * 1000) / 1000
        );
        const copy = [...prev];
        copy[idx] = { ...copy[idx], product, quantity: nextQty };
        return copy;
      }
      const initialQty = Math.min(avail, step);
      return [...prev, { product, quantity: initialQty }];
    });
    setConfirmedOrders(null);
  };

  const updateCartQty = (storePhone: string, itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.product.storePhone === storePhone && line.product.id === itemId) {
            const avail = Math.max(0, Number(line.product.stockQuantity) || 0);
            const next = Math.round((line.quantity + delta) * 1000) / 1000;
            if (next <= 0) return null;
            if (delta > 0 && line.quantity >= avail) {
              setStockWarning(
                `⚠️ "${getLocalizedItemName(line.product, language)}" සඳහා ඇණවුම් කළ හැකි උපරිම සීමාවට ළඟා වී ඇත.`
              );
              return line;
            }
            setStockWarning(null);
            return {
              ...line,
              quantity: Math.min(avail, next),
            };
          }
          return line;
        })
        .filter(Boolean) as OnlineCartLine[]
    );
  };

  const removeCartLine = (storePhone: string, itemId: string) => {
    setCart((prev) =>
      prev.filter(
        (line) => !(line.product.storePhone === storePhone && line.product.id === itemId)
      )
    );
  };

  const cartItemCount = cart.length;
  const cartTotalAmount = cart.reduce(
    (sum, line) => sum + getProductEffectivePrice(line.product, line.quantity) * line.quantity,
    0
  );

  // Group cart items by registered store phone so each shop has an isolated payable bill
  const groupedCartByStore = useMemo(() => {
    const map = new Map<
      string,
      {
        storePhone: string;
        storePhoneDisplay: string;
        storeName: string;
        storeInfo?: OnlineCatalogStore;
        lines: OnlineCartLine[];
        subtotal: number;
      }
    >();
    cart.forEach((line) => {
      const sp = line.product.storePhone;
      const spDisplay = line.product.storePhoneDisplay || sp;
      const sName = line.product.storeNameSinhala || line.product.storeName;
      if (!map.has(sp)) {
        const normSp = cleanPhoneDigits(sp);
        const normDisp = cleanPhoneDigits(spDisplay);
        const normLineName = String(sName || '').trim().replace(/\s+/g, ' ').toLowerCase();
        const rawStoreInfo =
          stores.find(
            (s) =>
              s.storePhone === sp ||
              (normSp && (cleanPhoneDigits(s.storePhone) === normSp || cleanPhoneDigits(s.displayPhone) === normSp)) ||
              (normDisp && (cleanPhoneDigits(s.storePhone) === normDisp || cleanPhoneDigits(s.displayPhone) === normDisp))
          ) ||
          stores.find(
            (s) =>
              normLineName &&
              [s.storeNameSinhala, s.storeName].some(
                (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase() === normLineName
              )
          );
        const activeOwnerPhone = cleanPhoneDigits(activeStorePhone || '');
        const liveOwnerSettings =
          !isStandalone && activeOwnerPhone && (normSp === activeOwnerPhone || normDisp === activeOwnerPhone)
            ? storeSettings || loadStoreSettings(activeOwnerPhone)
            : undefined;
        const rawBankTs = rawStoreInfo?.bankDetailsUpdatedAt ? new Date(rawStoreInfo.bankDetailsUpdatedAt).getTime() : 0;
        const liveBankTs = liveOwnerSettings?.bankDetailsUpdatedAt
          ? new Date(liveOwnerSettings.bankDetailsUpdatedAt).getTime()
          : 0;
        const pickField = (rVal?: string, lVal?: string) => {
          const rv = String(rVal || '').trim();
          const lv = String(lVal || '').trim();
          if (liveBankTs > rawBankTs && lv) return lv;
          if (rawBankTs > liveBankTs && rv) return rv;
          return rv || lv;
        };
        const storeInfo: OnlineCatalogStore | undefined = rawStoreInfo
          ? liveOwnerSettings
            ? {
                ...rawStoreInfo,
                bankName: pickField(rawStoreInfo.bankName, liveOwnerSettings.bankName),
                bankBranch: pickField(rawStoreInfo.bankBranch, liveOwnerSettings.bankBranch),
                bankAccountNumber: pickField(rawStoreInfo.bankAccountNumber, liveOwnerSettings.bankAccountNumber),
                bankAccountName: pickField(rawStoreInfo.bankAccountName, liveOwnerSettings.bankAccountName),
              }
            : rawStoreInfo
          : liveOwnerSettings
          ? {
              storePhone: normSp || sp,
              storeName: liveOwnerSettings.storeName || sName,
              storeNameSinhala: liveOwnerSettings.storeNameSinhala || sName,
              address: liveOwnerSettings.address || '',
              city: liveOwnerSettings.city || '',
              displayPhone: spDisplay,
              itemCount: 0,
              bankName: String(liveOwnerSettings.bankName || '').trim(),
              bankBranch: String(liveOwnerSettings.bankBranch || '').trim(),
              bankAccountNumber: String(liveOwnerSettings.bankAccountNumber || '').trim(),
              bankAccountName: String(liveOwnerSettings.bankAccountName || '').trim(),
              bankDetailsUpdatedAt: liveOwnerSettings.bankDetailsUpdatedAt,
            }
          : undefined;
        map.set(sp, {
          storePhone: sp,
          storePhoneDisplay: spDisplay,
          storeName: sName,
          storeInfo,
          lines: [],
          subtotal: 0,
        });
      }
      const group = map.get(sp)!;
      group.lines.push(line);
      group.subtotal += getProductEffectivePrice(line.product, line.quantity) * line.quantity;
    });
    return Array.from(map.values());
  }, [cart, stores, isStandalone, activeStorePhone, storeSettings]);

  const [distanceRefreshTick, setDistanceRefreshTick] = useState(0);

  // Auto-estimate delivery distance (KM) from store address & customer address when entering address at checkout
  useEffect(() => {
    if (!isCartOpen || fulfillmentMethod !== 'delivery') return;
    const trimmedCustAddr = customerAddress.trim();
    if (trimmedCustAddr.length < 2 || groupedCartByStore.length === 0) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      groupedCartByStore.forEach(async (group) => {
        const sp = group.storePhone;
        if (manualDistanceAddrRef.current[sp] === trimmedCustAddr) return;

        setDistanceEstimateMetaByStore((prev) => ({
          ...prev,
          [sp]: { ...(prev[sp] || {}), status: 'loading' },
        }));

        try {
          const res = await fetch('/api/online-store/estimate-distance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              storePhone: sp,
              storeAddress: group.storeInfo?.address || '',
              storeCity: group.storeInfo?.city || '',
              customerAddress: trimmedCustAddr,
            }),
          });
          const data = await res.json().catch(() => null);
          if (cancelled) return;
          if (data?.success && data.estimated && typeof data.distanceKm === 'number' && data.distanceKm >= 1) {
            setDeliveryDistanceByStore((prev) => ({
              ...prev,
              [sp]: String(data.distanceKm),
            }));
            setDistanceEstimateMetaByStore((prev) => ({
              ...prev,
              [sp]: {
                status: 'estimated',
                distanceKm: data.distanceKm,
                matchedStorePlace: data.matchedStorePlace,
                matchedCustomerPlace: data.matchedCustomerPlace,
              },
            }));
          } else {
            setDistanceEstimateMetaByStore((prev) => ({
              ...prev,
              [sp]: {
                status:
                  data?.reason === 'missing_store_address'
                    ? 'missing_store_address'
                    : 'not_found',
                matchedStorePlace: data?.matchedStorePlace,
                matchedCustomerPlace: data?.matchedCustomerPlace,
              },
            }));
          }
        } catch {
          if (!cancelled) {
            setDistanceEstimateMetaByStore((prev) => ({
              ...prev,
              [sp]: { status: 'not_found' },
            }));
          }
        }
      });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isCartOpen, fulfillmentMethod, customerAddress, groupedCartByStore, distanceRefreshTick]);

  const getStoreDeliveryDetails = (
    group: { storePhone: string; storeInfo?: OnlineCatalogStore; lines: OnlineCartLine[]; subtotal: number }
  ) => {
    const enabledVehicles = getEnabledDeliveryVehicles(group.storeInfo?.deliveryRates);
    const chosenVehicleRaw = deliveryVehicleByStore[group.storePhone];
    const activeEntry =
      enabledVehicles.find((v) => v.vehicle === chosenVehicleRaw) ||
      enabledVehicles[0] ||
      null;
    const isCourier = isWeightBasedDeliveryVehicle(activeEntry?.vehicle);
    const autoCartWeightKg = estimateCartWeightKg(group.lines);
    const rawWeightStr = deliveryWeightByStore[group.storePhone] ?? String(autoCartWeightKg);
    const weightKg = Math.max(1, Math.round((parseFloat(rawWeightStr) || autoCartWeightKg || 1) * 10) / 10);
    const rawDistStr = deliveryDistanceByStore[group.storePhone] ?? '1';
    const distanceKm = Math.max(1, parseFloat(rawDistStr) || 1);
    const deliveryFee =
      fulfillmentMethod === 'delivery' && activeEntry
        ? calculateDeliveryFee(activeEntry.rate, isCourier ? weightKg : distanceKm)
        : 0;
    const grandTotal = Math.round((group.subtotal + deliveryFee) * 100) / 100;
    return {
      enabledVehicles,
      selectedVehicle: activeEntry?.vehicle,
      selectedRate: activeEntry?.rate,
      isCourier,
      rawDistStr,
      distanceKm,
      rawWeightStr,
      weightKg,
      autoCartWeightKg,
      deliveryFee,
      grandTotal,
    };
  };

  const cartDeliveryTotal = useMemo(
    () =>
      groupedCartByStore.reduce(
        (sum, group) => sum + getStoreDeliveryDetails(group).deliveryFee,
        0
      ),
    [groupedCartByStore, fulfillmentMethod, deliveryVehicleByStore, deliveryDistanceByStore, deliveryWeightByStore]
  );

  const cartGrandTotalAmount = Math.round((cartTotalAmount + cartDeliveryTotal) * 100) / 100;

  const buildStoreQrPayload = (
    group: { storePhone: string; storePhoneDisplay: string; storeName: string; storeInfo?: OnlineCatalogStore; subtotal: number },
    payableAmount?: number
  ) => {
    const finalAmt = typeof payableAmount === 'number' ? payableAmount : group.subtotal;
    const bank = group.storeInfo?.bankName || '';
    const branch = group.storeInfo?.bankBranch || '';
    const acc = group.storeInfo?.bankAccountNumber || '';
    const accName = group.storeInfo?.bankAccountName || group.storeName;
    return [
      'SAHANYA-PAY',
      `STORE:${group.storeName}`,
      `PHONE:${group.storePhoneDisplay}`,
      ...(bank ? [`BANK:${bank}`] : []),
      ...(branch ? [`BRANCH:${branch}`] : []),
      ...(acc ? [`ACC:${acc}`] : []),
      `NAME:${accName}`,
      `AMOUNT:LKR ${finalAmt.toFixed(2)}`,
    ].join('|');
  };

  const getStorePayChoice = (storePhone: string, storeInfo?: OnlineCatalogStore): StorePayChoice => {
    const saved = paymentMethodByStore[storePhone];
    if (saved === 'card' || saved === 'qr') return saved;
    return storeInfo?.acceptsCardPayments === false && storeInfo?.acceptsQrPayments !== false ? 'qr' : 'card';
  };

  const getCardForm = (storePhone: string): CardFormState =>
    cardFormsByStore[storePhone] || { holderName: '', cardNumber: '', expiry: '', cvv: '', reference: '' };

  const getQrState = (storePhone: string): QrPayState =>
    qrPayByStore[storePhone] || { confirmed: false, reference: '' };

  const updateCardField = (storePhone: string, field: keyof CardFormState, value: string) => {
    setCardFormsByStore((prev) => {
      const current = prev[storePhone] || { holderName: '', cardNumber: '', expiry: '', cvv: '', reference: '' };
      return { ...prev, [storePhone]: { ...current, [field]: value } };
    });
  };

  const updateQrField = (storePhone: string, patch: Partial<QrPayState>) => {
    setQrPayByStore((prev) => {
      const current = prev[storePhone] || { confirmed: false, reference: '' };
      return { ...prev, [storePhone]: { ...current, ...patch } };
    });
  };

  const handleCopyBankAccount = (storePhone: string, accNo: string) => {
    if (!accNo) return;
    try {
      navigator.clipboard?.writeText(accNo);
      setCopiedAccountStorePhone(storePhone);
      setTimeout(() => {
        setCopiedAccountStorePhone((prev) => (prev === storePhone ? null : prev));
      }, 2000);
    } catch {}
  };

  const handleOpenInlineBankEditor = (storePhone: string, info?: OnlineCatalogStore) => {
    setInlineBankError(null);
    setInlineBankForm({
      bankName: String(info?.bankName || '').trim(),
      bankBranch: String(info?.bankBranch || '').trim(),
      bankAccountNumber: String(info?.bankAccountNumber || '').trim(),
      bankAccountName: String(info?.bankAccountName || '').trim(),
    });
    setEditingBankForStorePhone(storePhone);
  };

  const handleSaveInlineBankDetails = async (targetStorePhone: string) => {
    if (savingInlineBank) return;
    const cleanTarget = cleanPhoneDigits(targetStorePhone);
    if (!cleanTarget) return;
    const bankName = inlineBankForm.bankName.trim();
    const bankBranch = inlineBankForm.bankBranch.trim();
    const bankAccountNumber = inlineBankForm.bankAccountNumber.trim();
    const bankAccountName = inlineBankForm.bankAccountName.trim();
    if (!bankName && !bankBranch && !bankAccountNumber && !bankAccountName) {
      setInlineBankError('කරුණාකර අවම වශයෙන් බැංකු ගිණුම් විස්තර ඇතුළත් කරන්න.');
      return;
    }
    setSavingInlineBank(true);
    setInlineBankError(null);
    try {
      const nowIso = new Date().toISOString();
      const baseSettings = loadStoreSettings(cleanTarget);
      const updatedSettings: StoreSettings = {
        ...baseSettings,
        bankName,
        bankBranch,
        bankAccountNumber,
        bankAccountName,
        bankDetailsUpdatedAt: nowIso,
      };
      saveStoreSettings(updatedSettings, cleanTarget);
      if (cleanTarget === currentPhone && onUpdateStoreSettings) {
        onUpdateStoreSettings(updatedSettings);
      }
      setStores((prev) =>
        prev.map((st) =>
          cleanPhoneDigits(st.storePhone) === cleanTarget
            ? {
                ...st,
                bankName,
                bankBranch,
                bankAccountNumber,
                bankAccountName,
                bankDetailsUpdatedAt: nowIso,
              }
            : st
        )
      );
      await toggleStoreOnlineStoreOnServer(
        updatedSettings.enableOnlineStore !== false,
        cleanTarget,
        updatedSettings
      ).catch(() => {});
      await syncWithServer(cleanTarget).catch(() => {});
      setEditingBankForStorePhone(null);
      void fetchCatalog(false, true);
    } catch {
      setInlineBankError('බැංකු විස්තර සුරැකීමේදී දෝෂයක් ඇති විය.');
    } finally {
      setSavingInlineBank(false);
    }
  };

  const formatOnlinePaymentMethodLabel = (
    pm?: OnlineOrderPaymentMethod | string,
    cardBrand?: string,
    cardLast4?: string
  ) => {
    if (pm === 'card') {
      const cardTag = [cardBrand, cardLast4 ? `**** ${cardLast4}` : ''].filter(Boolean).join(' ');
      return cardTag ? `බැංකු කාඩ්පත (${cardTag})` : 'බැංකු කාඩ්පත (Card)';
    }
    if (pm === 'qr') return 'QR Code Scan ගෙවීම';
    if (pm === 'pickup_cash') return 'වෙළඳසැලෙන් ලබාගැනීමේදී මුදල්';
    return 'භාණ්ඩ ලැබුණු පසු මුදල් (Cash on Delivery)';
  };

  const handlePrintCustomerOrder = (order: OnlineOrder) => {
    setPrintingCustomerOrder(order);
    document.body.classList.remove('paper-58mm', 'paper-80mm', 'paper-auto', 'paper-a4');
    document.body.classList.add('paper-80mm');
    const cleanup = () => {
      document.body.classList.remove('paper-58mm', 'paper-80mm', 'paper-auto', 'paper-a4');
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      try {
        window.print();
      } finally {
        setTimeout(cleanup, 1200);
      }
    }, 80);
  };

  const submitOrdersForStores = async (
    targetGroups: typeof groupedCartByStore,
    isSingleStoreBill: boolean
  ) => {
    setSubmitError(null);
    if (!customerName.trim()) {
      setSubmitError('කරුණාකර ඔබේ නම ඇතුළත් කරන්න.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 9) {
      setSubmitError('කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න.');
      return;
    }
    if (fulfillmentMethod === 'delivery' && !customerAddress.trim()) {
      setSubmitError('කරුණාකර බෙදාහැරීමේ ලිපිනය ඇතුළත් කරන්න.');
      return;
    }
    if (targetGroups.length === 0) {
      setSubmitError('කරුණාකර මිලදී ගැනීමට භාණ්ඩ තෝරන්න.');
      return;
    }

    // Validate independent per-store payment details
    const paymentByStore: Record<
      string,
      {
        paymentMethod: OnlineOrderPaymentMethod;
        paymentStatus: 'paid' | 'pending';
        cardLast4?: string;
        cardBrand?: string;
        paymentReference?: string;
      }
    > = {};

    for (const grp of targetGroups) {
      const choice = getStorePayChoice(grp.storePhone, grp.storeInfo);
      if (choice === 'qr') {
        const qp = getQrState(grp.storePhone);
        const hasRef = qp.reference.trim().length >= 3 || Boolean(qp.scannedPayload);
        if (!qp.confirmed && !hasRef) {
          setSubmitError(
            `${grp.storeName} බිල්පත සඳහා QR Code එක Scan කර හෝ ගෙවීම් යොමු අංකය ඇතුළත් කර "QR මඟින් ගෙවීමි" තහවුරු කරන්න.`
          );
          return;
        }
        const rawRef = qp.reference.trim() || qp.scannedPayload?.slice(0, 40) || `QR-${Date.now().toString().slice(-6)}`;
        paymentByStore[grp.storePhone] = {
          paymentMethod: 'qr',
          paymentStatus: 'paid',
          paymentReference: rawRef.slice(0, 64),
        };
      } else {
        const cf = getCardForm(grp.storePhone);
        const cardDigits = cf.cardNumber.replace(/\D/g, '');
        const expMatch = cf.expiry.trim().match(/^(\d{2})\/(\d{2})$/);
        const expMonth = expMatch ? parseInt(expMatch[1], 10) : 0;
        const cvvDigits = cf.cvv.replace(/\D/g, '');
        const manualRef = cf.reference.trim();
        const hasCardInputs = Boolean(
          cf.holderName.trim() || cardDigits.length > 0 || cf.expiry.trim() || cvvDigits.length > 0
        );

        if (!hasCardInputs && manualRef.length >= 3) {
          paymentByStore[grp.storePhone] = {
            paymentMethod: 'card',
            paymentStatus: 'paid',
            paymentReference: manualRef.slice(0, 64),
          };
        } else {
          if (cf.holderName.trim().length < 2) {
            setSubmitError(
              `${grp.storeName} බිල්පත සඳහා කාඩ්පත් හිමියාගේ නම හෝ ගෙවීම් යොමු අංකය (Reference / Slip No.) ඇතුළත් කරන්න.`
            );
            return;
          }
          if (cardDigits.length < 13 || cardDigits.length > 19) {
            setSubmitError(`${grp.storeName} බිල්පත සඳහා වලංගු බැංකු කාඩ්පත් අංකයක් (ඉලක්කම් 13-16) ඇතුළත් කරන්න.`);
            return;
          }
          if (!expMatch || expMonth < 1 || expMonth > 12) {
            setSubmitError(`${grp.storeName} බිල්පත සඳහා කාඩ්පත කල් ඉකුත්වන දිනය (MM/YY) නිවැරදිව ඇතුළත් කරන්න.`);
            return;
          }
          if (cvvDigits.length < 3 || cvvDigits.length > 4) {
            setSubmitError(`${grp.storeName} බිල්පත සඳහා CVV අංකය (ඉලක්කම් 3-4) ඇතුළත් කරන්න.`);
            return;
          }

          const last4 = cardDigits.slice(-4);
          const brand = detectCardBrand(cardDigits);
          const ref = manualRef ? manualRef.slice(0, 64) : `CARD-${brand.toUpperCase()}-${last4}-${Date.now().toString().slice(-4)}`;
          paymentByStore[grp.storePhone] = {
            paymentMethod: 'card',
            paymentStatus: 'paid',
            cardLast4: last4,
            cardBrand: brand,
            paymentReference: ref,
          };
        }
      }
    }

    if (isSingleStoreBill) {
      setSubmittingStorePhone(targetGroups[0].storePhone);
    } else {
      setIsSubmitting(true);
    }

    try {
      const targetLines = targetGroups.flatMap((g) => g.lines);
      const deliveryByStore: Record<
        string,
        { vehicle?: DeliveryVehicleType; distanceKm?: number; weightKg?: number; deliveryFee: number }
      > = {};
      for (const grp of targetGroups) {
        const dInfo = getStoreDeliveryDetails(grp);
        if (fulfillmentMethod === 'delivery' && dInfo.selectedVehicle) {
          deliveryByStore[grp.storePhone] = dInfo.isCourier
            ? {
                vehicle: dInfo.selectedVehicle,
                weightKg: dInfo.weightKg,
                deliveryFee: dInfo.deliveryFee,
              }
            : {
                vehicle: dInfo.selectedVehicle,
                distanceKm: dInfo.distanceKm,
                deliveryFee: dInfo.deliveryFee,
              };
        }
      }
      const payload = {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        fulfillmentMethod,
        notes: orderNotes.trim(),
        paymentByStore,
        deliveryByStore,
        items: targetLines.map((line) => ({
          storePhone: line.product.storePhone,
          itemId: line.product.id,
          barcode: line.product.barcode,
          nameSinhala: line.product.nameSinhala,
          nameEnglish: line.product.nameEnglish,
          unit: line.product.unit,
          isWeighed: line.product.isWeighed,
          unitPrice: getProductEffectivePrice(line.product, line.quantity),
          quantity: line.quantity,
        })),
      };

      const res = await fetch('/api/online-store/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setSubmitError(data?.error || 'ඇණවුම යැවීමට නොහැකි විය. නැවත උත්සාහ කරන්න.');
        await fetchCatalog(false);
      } else {
        const placedOrders: OnlineOrder[] = Array.isArray(data.orders) ? data.orders : [];
        const targetPhoneSet = new Set<string>(targetGroups.map((g) => g.storePhone));

        // Clear raw card digits/CVV immediately from component memory
        setCardFormsByStore((prev) => {
          const next = { ...prev };
          targetPhoneSet.forEach((sp: string) => delete next[sp]);
          return next;
        });
        setQrPayByStore((prev) => {
          const next = { ...prev };
          targetPhoneSet.forEach((sp: string) => delete next[sp]);
          return next;
        });

        // Optimistically update remaining available stock locally for instant re-shopping
        const orderedQtyByKey = new Map<string, number>();
        for (const line of targetLines) {
          const key = `${line.product.storePhone}__${line.product.id}`;
          orderedQtyByKey.set(key, (orderedQtyByKey.get(key) || 0) + line.quantity);
        }
        setProducts((prevProducts) => {
          const updatedProducts = prevProducts.map((p) => {
            const key = `${p.storePhone}__${p.id}`;
            const orderedQty = orderedQtyByKey.get(key);
            if (!orderedQty) return p;
            const nextStock = Math.max(0, Math.round((p.stockQuantity - orderedQty) * 1000) / 1000);
            const nextReserved = Math.round(((p.reservedPendingQuantity || 0) + orderedQty) * 1000) / 1000;
            return {
              ...p,
              stockQuantity: nextStock,
              reservedPendingQuantity: nextReserved,
            };
          });
          try {
            localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ stores, products: updatedProducts }));
          } catch {}
          return updatedProducts;
        });

        const remainingCartLines = isSingleStoreBill
          ? cart.filter((line) => !targetPhoneSet.has(line.product.storePhone))
          : [];
        setConfirmedOrders(placedOrders);
        setCart(remainingCartLines);
        if (!isSingleStoreBill) {
          setOrderNotes('');
        }
        // Return immediately to Online Store catalog to continue shopping right away
        if (remainingCartLines.length === 0) {
          setIsCartOpen(false);
        }

        // Instant same-browser / in-app delivery to target shop(s) with 0ms delay
        try {
          for (const ord of placedOrders) {
            if (!ord || !ord.storePhone) continue;
            const existing = loadOnlineOrders(ord.storePhone);
            const filtered = existing.filter((o) => o && o.id !== ord.id);
            saveOnlineOrders([ord, ...filtered], ord.storePhone);
            window.dispatchEvent(
              new CustomEvent('sahanya_new_online_order_arrived', {
                detail: { order: ord, newOrders: [ord], orders: [ord, ...filtered], phone: ord.storePhone },
              })
            );
          }
          if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('sahanya_online_orders_bc');
            bc.postMessage({ type: 'orders_placed', orders: placedOrders });
            bc.postMessage({ type: 'catalog_updated' });
            bc.close();
          }
        } catch {}
        void fetchCatalog(false, true);
      }
    } catch {
      setSubmitError('අන්තර්ජාල සම්බන්ධතාවය පරීක්ෂා කරන්න.');
    } finally {
      setIsSubmitting(false);
      setSubmittingStorePhone(null);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitOrdersForStores(groupedCartByStore, false);
  };

  const handlePlaceSingleStoreOrder = async (storePhone: string) => {
    const group = groupedCartByStore.find((g) => g.storePhone === storePhone);
    if (!group) return;
    await submitOrdersForStores([group], true);
  };

  const handleInstallStandalone = async () => {
    if (!deferredInstallPrompt) return;
    try {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      setDeferredInstallPrompt(null);
    } catch {}
  };

  const containerClass =
    storeModel === 'grid'
      ? isStandalone
        ? 'min-h-screen bg-white text-neutral-800 flex flex-col font-sans'
        : 'fixed inset-0 z-50 bg-white text-neutral-800 flex flex-col font-sans overflow-hidden'
      : isStandalone
      ? 'min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans'
      : 'fixed inset-0 z-50 bg-slate-950 text-slate-100 flex flex-col font-sans overflow-hidden';

  return (
    <div id="online-store-view" className={containerClass}>
      {storeModel === 'grid' ? (
        <OnlineStoreModel2
          isStandalone={isStandalone}
          isSi={isSi}
          language={language}
          stores={stores}
          products={products}
          filteredProducts={filteredProducts}
          categories={categories}
          selectedStorePhone={selectedStorePhone}
          canonicalSelectedStorePhone={canonicalSelectedStorePhone}
          selectedStoreObj={selectedStoreObj}
          selectedCategory={selectedCategory}
          searchQuery={searchQuery}
          loading={loading}
          isRefreshing={isRefreshing}
          error={error}
          isBrowserOnline={isBrowserOnline}
          isServerReachable={isServerReachable}
          isOwnerSession={isOwnerSession}
          ownerStorePhone={currentPhone}
          canManageAllStoreImages={isOwnerSession && isMasterStore(currentPhone)}
          myStoreIsOnline={myStoreIsOnline}
          myStoreDisplayName={myStoreDisplayName}
          myEligibleItemCount={myEligibleItemCount}
          myValidLocalItemsCount={myValidLocalItems.length}
          enablingMyStore={enablingMyStore}
          enableFeedback={enableFeedback}
          stockWarning={stockWarning}
          confirmedOrders={confirmedOrders}
          isCartOpen={isCartOpen}
          cart={cart}
          cartItemCount={cartItemCount}
          cartTotalAmount={cartTotalAmount}
          groupedCartByStore={groupedCartByStore}
          storeByPhoneMap={storeByPhoneMap}
          deferredInstallPrompt={deferredInstallPrompt}
          onClose={onClose}
          onSwitchToModel1={() => switchStoreModel('classic')}
          onOpenAddProductModal={openAddProductModal}
          onEditProductImage={(prod) => setEditingImageProduct(prod)}
          onAutoFetchImages={() => void handleAutoFetchOnlineStoreImages()}
          autoFetchingImages={autoFetchingOnlineImages}
          autoFetchProgress={autoFetchOnlineProgress}
          onOpenStock={onOpenStock}
          onOpenShopLogin={onOpenShopLogin}
          onEnableMyStore={handleEnableMyStoreForOnline}
          onRefresh={() => fetchCatalog(!isStandalone, stores.length > 0 || products.length > 0)}
          onInstallStandalone={handleInstallStandalone}
          onOpenCart={() => setIsCartOpen(true)}
          onClearConfirmedOrders={() => setConfirmedOrders(null)}
          onPrintCustomerOrder={handlePrintCustomerOrder}
          onSearchChange={setSearchQuery}
          onSelectStore={setSelectedStorePhone}
          onSelectCategory={setSelectedCategory}
          onDismissStockWarning={() => setStockWarning(null)}
          onAddToCart={addToCart}
          onUpdateCartQty={updateCartQty}
          onSetCartQtyExact={setCartQtyExact}
          getCartKey={getCartKey}
          getCartQuantity={getCartQuantity}
          getProductPricingDetails={getProductPricingDetails}
          isStoreCurrentlyOnline={isStoreCurrentlyOnline}
        />
      ) : (
      <>
      {/* Top Bar (3 clean zones: Brand · Quick Controls · Primary Cart CTA) */}
      <header className="bg-slate-950 border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-3 min-w-0">
            {!isStandalone && onClose && (
              <button
                type="button"
                id="online-store-back-btn"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>ආපසු POS වෙත</span>
              </button>
            )}
            <div className="flex items-center gap-2.5 min-w-0">
              <OdMartLogo className="w-9 h-9 rounded-xl shadow shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="text-sm sm:text-base font-extrabold tracking-tight text-white whitespace-nowrap truncate">
                  OD MART
                </div>
                <div className="text-[11px] font-semibold text-emerald-400 whitespace-nowrap truncate">
                  Online Store
                </div>
              </div>
            </div>
          </div>

          {/* Zone 2: Minimal store count text summary on desktop */}
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-400 whitespace-nowrap">
            <span>ලියාපදිංචි වෙළඳසැල් {stores.length}</span>
            <span aria-hidden="true">·</span>
            <span>භාණ්ඩ {products.length}</span>
          </div>

          {/* Zone 3: Owner Add + Refresh + Cart CTA */}
          <div className="flex items-center gap-2 shrink-0">
            {isOwnerSession && (
              <button
                type="button"
                id="online-store-add-product-btn"
                onClick={openAddProductModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>භාණ්ඩයක් එක් කරන්න</span>
              </button>
            )}

            {isStandalone && deferredInstallPrompt && (
              <button
                type="button"
                onClick={handleInstallStandalone}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              id="online-store-switch-model2-btn"
              onClick={() => switchStoreModel('grid')}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-lg bg-white hover:bg-orange-50 border border-neutral-300 text-neutral-900 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              title="සුදු Grid Online Store ආකෘතියට මාරු වන්න (Model 2)"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-orange-600" />
              <span className="hidden sm:inline">Model 2</span>
            </button>

            <button
              type="button"
              id="online-store-refresh-btn"
              onClick={() => fetchCatalog(!isStandalone, stores.length > 0 || products.length > 0)}
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 active:scale-95 border border-slate-800 text-slate-300 cursor-pointer transition-transform"
              title="නැවත පූරණය කරන්න"
            >
              <RefreshCw className={`w-4 h-4 ${loading || isRefreshing ? 'animate-spin text-emerald-400' : ''}`} />
            </button>

            <button
              type="button"
              id="online-store-cart-btn"
              onClick={() => setIsCartOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>කූඩය ({cartItemCount})</span>
              {cartTotalAmount > 0 && (
                <span className="hidden sm:inline font-mono tabular-nums border-l border-emerald-400/50 pl-2">
                  Rs. {formatLKR(cartTotalAmount)}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Storefront Body */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* Quick Non-Blocking Order Submitted Confirmation Banner (allows immediate re-shopping) */}
          {confirmedOrders && confirmedOrders.length > 0 && !isCartOpen && (
            <div
              id="online-store-order-success-banner"
              className="bg-emerald-950/75 border border-emerald-500/60 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-bold text-white">
                    ✓ ඇණවුම සාර්ථකව යවන ලදී! නැවත භාණ්ඩ මිලදී ගත හැක.
                  </div>
                  <div className="text-xs text-emerald-200 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {confirmedOrders.map((ord) => (
                      <span key={ord.id} className="font-mono">
                        {ord.storeName} ({ord.orderNumber} · Rs. {formatLKR(ord.totalAmount)})
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {confirmedOrders.map((ord) => (
                  <button
                    key={`print-${ord.id}`}
                    type="button"
                    onClick={() => handlePrintCustomerOrder(ord)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{confirmedOrders.length > 1 ? `${ord.orderNumber} Print` : 'බිල්පත Print'}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setConfirmedOrders(null)}
                  className="p-1.5 rounded-lg bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 cursor-pointer"
                  aria-label="වසන්න"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Offline / Reconnecting Informational Strip (keeps all cached stores & stocks visible) */}
          {(!isBrowserOnline || !isServerReachable) && (
            <div
              id="online-store-offline-banner"
              className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-200"
            >
              <div className="flex items-center gap-2 min-w-0">
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  <strong>Offline මාදිලිය</strong> — වෙළඳසැල් Off-line සිටියත් ලියාපදිංචි වෙළඳසැල් ({stores.length}) පෙන්වයි.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void fetchCatalog(false, false)}
                className="px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold shrink-0 cursor-pointer"
              >
                නැවත පරීක්ෂා කරන්න
              </button>
            </div>
          )}

          {/* Search & Filter Toolbar */}
          <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
              <div className="space-y-0.5">
                <h2 className="text-lg sm:text-xl font-bold text-white">
                  ලියාපදිංචි ආයතන වල භාණ්ඩ Online මිලදී ගන්න
                </h2>
                <p className="text-xs text-slate-400">
                  ඔබ ඇණවුම් කරන සෑම භාණ්ඩයක්ම එම ආයතනයේම ඇණවුම් ලැයිස්තුවට සෘජුවම යොමු කෙරේ.
                </p>
              </div>

              <div className="relative w-full md:w-96">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="online-store-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="භාණ්ඩයේ නම, බාර්කෝඩ් හෝ ආයතනය සොයන්න..."
                  className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg pl-10 pr-9 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Store Filter Segmented Buttons */}
            {stores.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-xs font-semibold text-slate-400">
                  ලියාපදිංචි වෙළඳසැල් සහ Online/Offline තත්ත්වය:
                </div>
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStorePhone('ALL');
                      setSelectedCategory('ALL');
                    }}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selectedStorePhone === 'ALL'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    සියලු වෙළඳසැල් ({stores.length})
                  </button>

                  {stores.map((st) => {
                    const active =
                      canonicalSelectedStorePhone !== 'ALL' &&
                      canonicalSelectedStorePhone === (cleanPhoneDigits(st.storePhone) || st.storePhone);
                    const phoneLabel = st.displayPhone || st.storePhone;
                    const storeOnline = isStoreCurrentlyOnline(st);
                    return (
                      <button
                        key={st.storePhone}
                        type="button"
                        onClick={() => {
                          setSelectedStorePhone(st.storePhone);
                          setSelectedCategory('ALL');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <StoreBrandLogo
                          storePhone={st.storePhone}
                          logoUrl={st.logoUrl}
                          storeName={st.storeNameSinhala || st.storeName}
                          className="w-6 h-6 rounded-md shrink-0"
                        />
                        <span className="flex flex-col items-start leading-tight text-left">
                          <span className="flex items-center gap-1.5">
                            <span>{st.storeNameSinhala || st.storeName}</span>
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                storeOnline
                                  ? active
                                    ? 'bg-emerald-800/80 text-emerald-100'
                                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : active
                                  ? 'bg-slate-900/60 text-slate-200'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {storeOnline ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
                              <span>{storeOnline ? 'Online' : 'Offline'}</span>
                            </span>
                          </span>
                          <span className={`text-[10px] font-mono tabular-nums ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                            <span className={active ? 'text-emerald-100' : 'text-emerald-400'}>📞 {phoneLabel}</span>
                            {' · '}
                            <span
                              className={
                                active
                                  ? 'text-red-600 bg-white/95 px-1.5 py-0.5 rounded font-extrabold'
                                  : 'text-red-500 font-bold'
                              }
                            >
                              භාණ්ඩ වර්ග {st.itemCount}
                            </span>
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Category Filter Buttons */}
            {categories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedCategory === 'ALL'
                      ? 'bg-slate-100 text-slate-950'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  සියලු වර්ග
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      selectedCategory === cat
                        ? 'bg-slate-100 text-slate-950'
                        : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Owner Store Quick Opt-In / Readiness Bar when viewing Online Store inside POS */}
          {isOwnerSession && (!myStoreIsOnline || myEligibleItemCount === 0 || enableFeedback) && (
            <section className="rounded-xl border border-sky-500/40 bg-slate-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs sm:text-sm font-bold text-slate-100">
                  {enableFeedback
                    ? enableFeedback
                    : !myStoreIsOnline
                    ? `ඔබේ ආයතනය (${myStoreDisplayName}) තවමත් Online Store සඳහා සක්‍රීය කර නැත`
                    : `ඔබේ ආයතනය (${myStoreDisplayName}) Online Store හි සක්‍රීයයි — නමුත් පළ වූ භාණ්ඩ 0 කි`}
                </div>
                {!enableFeedback && (
                  <p className="text-xs text-slate-400">
                    {!myStoreIsOnline
                      ? myEligibleItemCount > 0
                        ? `ඔබේ තොග ලැයිස්තුවේ විකුණුම් මිල හා තොග ඇති භාණ්ඩ ${myEligibleItemCount} ක් Online Store හි පළ කිරීමට සූදානම්ය.`
                        : 'ඔබේ ආයතනය Online Store සඳහා සක්‍රීය කර, තොග කළමනාකරණයෙන් මිල හා තොග ඇති භාණ්ඩ එක් කරන්න.'
                      : `මුළු තොග භාණ්ඩ ${myValidLocalItems.length} කින් විකුණුම් මිල (> 0) සහ තොග (> 0) ඇති භාණ්ඩ 0 කි.`}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  id="online-store-banner-add-product-btn"
                  onClick={openAddProductModal}
                  className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>භාණ්ඩයක් එක් කරන්න</span>
                </button>
                {onOpenStock && (!myStoreIsOnline ? myEligibleItemCount === 0 : myEligibleItemCount === 0) && (
                  <button
                    type="button"
                    id="online-store-open-stock-btn"
                    onClick={onOpenStock}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    තොග කළමනාකරණයට යන්න
                  </button>
                )}
                {!myStoreIsOnline && (
                  <button
                    type="button"
                    id="online-store-enable-my-store-btn"
                    disabled={enablingMyStore}
                    onClick={handleEnableMyStoreForOnline}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {enablingMyStore
                      ? 'සක්‍රීය කරමින්...'
                      : myEligibleItemCount > 0
                      ? `මගේ භාණ්ඩ (${myEligibleItemCount}) Online එක් කරන්න`
                      : 'මගේ ආයතනය Online Store සක්‍රීය කරන්න'}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Selected Registered Store Banner — confirms ONLY that shop's items are shown */}
          {selectedStorePhone !== 'ALL' && selectedStoreObj && (
            <section
              id="selected-store-banner"
              className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                {selectedStoreObj.logoUrl ? (
                  <img
                    src={selectedStoreObj.logoUrl}
                    alt={selectedStoreObj.storeNameSinhala}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-lg object-contain bg-white p-1 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
                    <Store className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-white truncate">
                      {selectedStoreObj.storeNameSinhala || selectedStoreObj.storeName}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                        isStoreCurrentlyOnline(selectedStoreObj)
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {isStoreCurrentlyOnline(selectedStoreObj) ? (
                        <Wifi className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <WifiOff className="w-3 h-3 text-slate-400" />
                      )}
                      <span>{isStoreCurrentlyOnline(selectedStoreObj) ? 'Online' : 'Offline'}</span>
                    </span>
                    <span className="text-[11px] font-mono text-emerald-300">
                      📞 {selectedStoreObj.displayPhone || selectedStoreObj.storePhone}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span className="font-mono tabular-nums text-red-500 font-bold">
                      භාණ්ඩ වර්ග {filteredProducts.length}
                    </span>
                    {selectedStoreObj.address && (
                      <span className="text-slate-400">· {selectedStoreObj.address}</span>
                    )}
                    {selectedStoreObj.bankName && (
                      <span className="text-sky-300">· {selectedStoreObj.bankName}</span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                id="selected-store-show-all-btn"
                onClick={() => {
                  setSelectedStorePhone('ALL');
                  setSelectedCategory('ALL');
                }}
                className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                සියලු ආයතන පෙන්වන්න
              </button>
            </section>
          )}

          {stockWarning && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-950/60 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-200">
              <span>{stockWarning}</span>
              <button
                type="button"
                onClick={() => setStockWarning(null)}
                className="text-amber-300 hover:text-white font-bold cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
          )}

          {/* Product Grid */}
          {loading ? (
            <div className="py-20 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin mx-auto" />
              <p className="text-sm text-slate-400">Online භාණ්ඩ ලැයිස්තුව පූරණය වෙමින් පවතී...</p>
            </div>
          ) : error ? (
            <div className="p-6 rounded-xl bg-rose-950/50 border border-rose-500/40 text-center space-y-3">
              <p className="text-sm text-rose-200">{error}</p>
              <button
                type="button"
                onClick={() => fetchCatalog(!isStandalone)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white cursor-pointer"
              >
                නැවත උත්සාහ කරන්න
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-14 px-5 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-4 max-w-xl mx-auto">
              <Store className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-100">
                {stores.length === 0
                  ? 'තවමත් කිසිදු ආයතනයක් Online Store හි ලියාපදිංචි වී නැත'
                  : selectedStoreObj && selectedStoreObj.itemCount === 0
                  ? `මෙම ආයතනය (${selectedStoreObj.storeNameSinhala || selectedStoreObj.storeName}) සඳහා තවමත් Online භාණ්ඩ එක් කර නැත`
                  : products.length === 0
                  ? 'ලියාපදිංචි ආයතන වල විකිණීමට තොග භාණ්ඩ තවම එක් කර නැත'
                  : 'සෙවුමට ගැළපෙන භාණ්ඩ හමු නොවීය'}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {stores.length === 0
                  ? 'ආයතනයේ තොග කළමනාකරණය තුළ විකුණුම් මිල හා තොග ඇති භාණ්ඩ එක් කළ විගස ස්වයංක්‍රීයව මෙහි දිස්වේ.'
                  : selectedStoreObj && selectedStoreObj.itemCount === 0
                  ? `ලියාපදිංචි දුරකථන අංකය: ${selectedStoreObj.displayPhone || selectedStoreObj.storePhone} · මෙම ආයතනයේ විකුණුම් මිල (> 0) සහ තොග (> 0) ඇති භාණ්ඩ එක් කළ විගස මෙහි පළ වේ.`
                  : products.length === 0
                  ? 'අදාළ ආයතනයේ තොග කළමනාකරණය තුළ විකුණුම් මිල (> 0) සහ තොග ප්‍රමාණය (> 0) ඇති භාණ්ඩ එක් කළ විගස මෙහි පළ වේ.'
                  : 'වෙනත් වචනයක් හෝ වෙනත් ආයතනයක් තෝරා බලන්න.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                {isOwnerSession && (
                  <button
                    type="button"
                    id="online-store-empty-add-product-btn"
                    onClick={openAddProductModal}
                    className="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ භාණ්ඩයක් එක් කරන්න</span>
                  </button>
                )}
                {isOwnerSession && !myStoreIsOnline && (
                  <button
                    type="button"
                    onClick={handleEnableMyStoreForOnline}
                    disabled={enablingMyStore}
                    className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                  >
                    {enablingMyStore
                      ? 'සක්‍රීය කරමින්...'
                      : myEligibleItemCount > 0
                      ? `${myStoreDisplayName} හි භාණ්ඩ (${myEligibleItemCount}) දැන් Online Store වෙත එක් කරන්න`
                      : `${myStoreDisplayName} Online Store වෙත දැන් සක්‍රීය කරන්න`}
                  </button>
                )}
                {isOwnerSession && myStoreIsOnline && myEligibleItemCount === 0 && onOpenStock && (
                  <button
                    type="button"
                    onClick={onOpenStock}
                    className="px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                  >
                    තොග කළමනාකරණයෙන් භාණ්ඩ එක් කරන්න
                  </button>
                )}
                {!isOwnerSession && onOpenShopLogin && (
                  <button
                    type="button"
                    id="online-store-empty-shop-login-btn"
                    onClick={onOpenShopLogin}
                    className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>වෙළඳසැලට පිවිස භාණ්ඩ එක් කරන්න</span>
                  </button>
                )}
                {!isOwnerSession && isStandalone && !onOpenShopLogin && (
                  <a
                    href="/?register=1"
                    className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>වෙළඳසැල ලියාපදිංචි කර භාණ්ඩ එක් කරන්න</span>
                  </a>
                )}
                <button
                  type="button"
                  id="online-store-empty-refresh-btn"
                  onClick={() => fetchCatalog(!isStandalone)}
                  className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>යාවත්කාලීන කරන්න (Refresh)</span>
                </button>
              </div>
            </div>
          ) : (
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredProducts.map((product) => {
                const inCartQty = getCartQuantity(product.storePhone, product.id);
                const ownerStore = storeByPhoneMap.get(cleanPhoneDigits(product.storePhone) || product.storePhone);
                const ownerOnline = isStoreCurrentlyOnline(ownerStore);
                return (
                  <article
                    key={getCartKey(product.storePhone, product.id)}
                    className="bg-slate-900 border border-slate-800 hover:border-emerald-500/50 rounded-xl p-4 flex flex-col justify-between gap-3 transition-transform duration-150 hover:-translate-y-0.5"
                  >
                    <div className="space-y-2.5">
                      {/* Store attribution kicker (shop name + registered phone number + Online/Offline) */}
                      <div className="flex items-start justify-between gap-2 text-xs text-slate-400">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {product.storeLogoUrl ? (
                            <img
                              src={product.storeLogoUrl}
                              alt={product.storeNameSinhala}
                              referrerPolicy="no-referrer"
                              className="w-5 h-5 rounded object-contain bg-white shrink-0"
                            />
                          ) : (
                            <Store className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-200 leading-tight">
                              {product.storeNameSinhala || product.storeName}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-emerald-400 leading-tight">
                              📞 {product.storePhoneDisplay || product.storePhone}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                              ownerOnline
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-slate-800 border-slate-700 text-slate-300'
                            }`}
                          >
                            {ownerOnline ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
                            <span>{ownerOnline ? 'Online' : 'Offline'}</span>
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {product.category}
                          </span>
                        </div>
                      </div>

                      {/* Product Thumbnail Image (matches POS Model 2 product images) */}
                      {(() => {
                        const directImg = normalizeProductImageUrl(product.imageUrl);
                        const effectiveImg =
                          directImg && !brokenModel1Urls[directImg]
                            ? directImg
                            : (() => {
                                const cached = getEffectiveItemImage(
                                  {
                                    id: product.id,
                                    barcode: product.barcode,
                                    nameSinhala: product.nameSinhala,
                                    nameEnglish: product.nameEnglish,
                                    imageUrl: product.imageUrl,
                                  },
                                  product.storePhone
                                );
                                return cached && !brokenModel1Urls[cached] ? cached : null;
                              })();
                        const displaySrc =
                          effectiveImg ||
                          getFallbackProductSvgDataUrl({
                            nameSinhala: product.nameSinhala,
                            nameEnglish: product.nameEnglish,
                            category: product.category as ItemCategory,
                          });
                        return (
                          <div className="relative w-full h-36 rounded-lg bg-white border border-slate-700/60 flex items-center justify-center p-2 overflow-hidden">
                            <img
                              src={displaySrc}
                              alt={getLocalizedItemName(product, language)}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              onError={() => {
                                if (effectiveImg && !brokenModel1Urls[effectiveImg]) {
                                  setBrokenModel1Urls((prev) => ({ ...prev, [effectiveImg]: true }));
                                }
                              }}
                              className="w-full h-full object-contain"
                            />
                            {isOwnOnlineProduct(product) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingImageProduct(product);
                                }}
                                title="පින්තූරය එක් කරන්න / වෙනස් කරන්න (Edit Image)"
                                className="absolute top-1.5 right-1.5 z-10 w-7 h-7 rounded-md bg-white/95 border border-neutral-300 text-neutral-700 hover:text-orange-600 hover:border-orange-400 flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {/* Product title */}
                      <div>
                        <h3 className="text-base font-semibold text-white leading-snug line-clamp-2">
                          {getLocalizedItemName(product, language)}
                        </h3>
                        {product.netWeightVolume && (
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {product.netWeightVolume}
                          </p>
                        )}
                      </div>

                      {/* Price & Quantity-Based Wholesale Tiers */}
                      {(() => {
                        const evalQty = inCartQty > 0 ? inCartQty : 1;
                        const pricing = getProductPricingDetails(product, evalQty);
                        return (
                          <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[11px] font-medium text-slate-400">
                                {pricing.matchedTier
                                  ? `තොග මිල (${pricing.matchedTier.minQty}+)`
                                  : 'මිල (Price)'}
                              </span>
                              <div className="text-right font-mono tabular-nums">
                                {pricing.activePrice > 0 ? (
                                  <div className="flex items-baseline justify-end gap-1.5 flex-wrap">
                                    {pricing.matchedTier &&
                                      pricing.regularPrice > pricing.activePrice && (
                                        <span className="text-xs text-slate-500 line-through">
                                          Rs. {formatLKR(pricing.regularPrice)}
                                        </span>
                                      )}
                                    <span>
                                      <span className="text-base font-bold text-emerald-400">
                                        Rs. {formatLKR(pricing.activePrice)}
                                      </span>
                                      <span className="text-[11px] text-slate-400 ml-1">
                                        / {product.unit}
                                      </span>
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-500">—</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-slate-400">
                                {isSi ? 'පවතින තොගය:' : 'Stock:'}
                              </span>
                              <span
                                className={`font-mono tabular-nums font-bold ${
                                  product.stockQuantity <= 0
                                    ? 'text-rose-400'
                                    : product.stockQuantity <= 5
                                    ? 'text-amber-300'
                                    : 'text-cyan-300'
                                }`}
                              >
                                {product.isWeighed
                                  ? Number(product.stockQuantity || 0).toFixed(3).replace(/\.?0+$/, '')
                                  : Math.round(Number(product.stockQuantity || 0) * 1000) / 1000}{' '}
                                {product.unit}
                              </span>
                            </div>

                            {pricing.isWholesaleActive && pricing.sortedTiers.length > 0 && (
                              <div className="rounded-lg bg-slate-950/90 border border-slate-800 p-2 space-y-1">
                                <div className="text-[10px] font-semibold text-amber-300">
                                  ප්‍රමාණය අනුව තොග මිල:
                                </div>
                                <div className="divide-y divide-slate-800/70">
                                  {pricing.sortedTiers.map((tier) => {
                                    const isTierMatched =
                                      inCartQty > 0 &&
                                      pricing.matchedTier?.id === tier.id &&
                                      pricing.matchedTier?.minQty === tier.minQty;
                                    const canSelectTier = product.stockQuantity >= tier.minQty;
                                    return (
                                      <button
                                        key={tier.id || tier.minQty}
                                        type="button"
                                        disabled={!canSelectTier}
                                        onClick={() => setCartQtyExact(product, tier.minQty)}
                                        className={`w-full py-1 px-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums rounded transition-colors ${
                                          isTierMatched
                                            ? 'bg-emerald-950/70 text-emerald-300 font-bold'
                                            : canSelectTier
                                            ? 'text-slate-300 hover:bg-slate-900 cursor-pointer'
                                            : 'text-slate-600 cursor-not-allowed'
                                        }`}
                                        title={
                                          canSelectTier
                                            ? `${tier.minQty}+ ${product.unit} මිලදීගැනීමට ක්ලික් කරන්න`
                                            : 'පවතින තොග ප්‍රමාණය ප්‍රමාණවත් නොවේ'
                                        }
                                      >
                                        <span>
                                          {tier.minQty}+ {product.unit}
                                        </span>
                                        <span className="font-bold text-amber-300">
                                          Rs. {formatLKR(tier.unitPrice)}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Add to Cart / Quantity Controls */}
                    {inCartQty > 0 ? (
                      <div className="flex items-center justify-between gap-2 bg-slate-950 border border-emerald-500/50 rounded-lg p-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartQty(
                              product.storePhone,
                              product.id,
                              product.isWeighed ? -0.25 : -1
                            )
                          }
                          className="w-9 h-9 rounded-md bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                          aria-label="අඩු කරන්න"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <div className="text-center font-mono tabular-nums text-xs font-bold text-emerald-300">
                          {inCartQty} {product.unit}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateCartQty(
                              product.storePhone,
                              product.id,
                              product.isWeighed ? 0.25 : 1
                            )
                          }
                          disabled={inCartQty >= product.stockQuantity}
                          className="w-9 h-9 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                          aria-label="වැඩි කරන්න"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    ) : product.stockQuantity <= 0 ? (
                      <button
                        type="button"
                        disabled
                        className="w-full py-2.5 px-4 rounded-lg bg-slate-800 text-rose-300 border border-rose-500/30 text-xs font-bold flex items-center justify-center gap-1.5 cursor-not-allowed opacity-80"
                      >
                        <span>තොග අවසන් (තහවුරු නොකළ ඇණවුම්)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => addToCart(product)}
                        className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>මිලදී ගන්න (Add)</span>
                      </button>
                    )}
                  </article>
                );
              })}
            </section>
          )}
        </div>
      </div>

      {/* Mobile Floating Cart Summary Bar when items exist */}
      {cartItemCount > 0 && !isCartOpen && (
        <div className="sm:hidden border-t border-slate-800 bg-slate-950 p-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-between cursor-pointer"
          >
            <span>කූඩය බලන්න ({cartItemCount} භාණ්ඩ)</span>
            <span className="font-mono tabular-nums">Rs. {formatLKR(cartTotalAmount)}</span>
          </button>
        </div>
      )}
      </>
      )}

      {/* Slide-Over Cart & Multi-Store Separate Bills Checkout Drawer */}
      {isCartOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 flex justify-end"
          onClick={() => setIsCartOpen(false)}
        >
          <aside
            className="w-full max-w-lg bg-slate-900 border-l border-slate-800 h-full flex flex-col text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">
                  {cart.length === 0 && confirmedOrders && confirmedOrders.length > 0
                    ? `වෙන් කළ බිල්පත් (${confirmedOrders.length})`
                    : `මිලදී ගැනීමේ කූඩය (${cartItemCount})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                aria-label="වසන්න"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {cart.length === 0 && confirmedOrders && confirmedOrders.length > 0 ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-center space-y-2">
                    <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                    <h4 className="text-base font-bold text-white">
                      ඔබගේ ඇණවුම සාර්ථකව යොමු කෙරිණි!
                    </h4>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      සෑම ආයතනයකටම වෙන වෙනම බිල්පත් ලෙස ඇණවුම සජීවීව ලැබී ඇත. ඔබට පහතින් එක් එක් ආයතනයේ බිල්පත Print කරගත හැක.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {confirmedOrders.map((ord, idx) => (
                      <div
                        key={ord.id}
                        className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-800">
                          <div>
                            <div className="text-[11px] font-bold text-emerald-400">
                              බිල්පත #{idx + 1} · {ord.orderNumber}
                            </div>
                            <div className="font-bold text-sm text-white">{ord.storeName}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              📞 {ord.storePhoneDisplay || ord.storePhone}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-mono font-bold text-emerald-400 tabular-nums">
                              Rs. {formatLKR(ord.totalAmount)}
                            </div>
                            <div
                              className={`text-[11px] font-bold ${
                                ord.paymentStatus === 'paid' ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              {ord.paymentStatus === 'paid' ? '✓ ගෙවා ඇත (Paid)' : 'ලැබුණු පසු ගෙවීම'}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1 text-[11px] text-slate-300">
                          {ord.items.map((it, i) => (
                            <div key={`${ord.id}-${i}`} className="flex justify-between gap-2">
                              <span className="truncate">
                                {getLocalizedItemName(it, language)} × {it.quantity} {it.unit}
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                Rs. {formatLKR(it.lineTotal)}
                              </span>
                            </div>
                          ))}
                          {(ord.deliveryFee || 0) > 0 && (
                            <div className="flex justify-between gap-2 text-amber-300 pt-1 border-t border-slate-800/60">
                              <span className="truncate">
                                🚚 {isSi ? 'ප්‍රවාහන ගාස්තුව' : 'Delivery'} ({getDeliveryVehicleLabel(ord.deliveryVehicle, language)}
                                {ord.deliveryVehicle === 'courier' && ord.deliveryWeightKg
                                  ? ` · ${ord.deliveryWeightKg} kg`
                                  : ord.deliveryDistanceKm
                                  ? ` · ${ord.deliveryDistanceKm} km`
                                  : ''}
                                )
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                Rs. {formatLKR(ord.deliveryFee || 0)}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="text-slate-400">
                            <div>
                              ගෙවීම් ක්‍රමය:{' '}
                              <span className="text-slate-200 font-semibold">
                                {formatOnlinePaymentMethodLabel(ord.paymentMethod, ord.cardBrand, ord.cardLast4)}
                              </span>
                            </div>
                            {ord.paymentReference && (
                              <div className="font-mono text-slate-400">
                                Ref: {ord.paymentReference}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handlePrintCustomerOrder(ord)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 text-emerald-400" />
                            <span>බිල්පත Print</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedOrders(null);
                      setIsCartOpen(false);
                    }}
                    className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    තවත් භාණ්ඩ බලන්න
                  </button>
                </div>
              ) : cart.length === 0 ? (
                <div className="py-16 text-center space-y-3">
                  <ShoppingBag className="w-10 h-10 text-slate-600 mx-auto" />
                  <p className="text-sm text-slate-400">ඔබගේ කූඩය දැනට හිස්ය.</p>
                </div>
              ) : (
                <>
                  {/* Already paid individual shop bills during this checkout session */}
                  {confirmedOrders && confirmedOrders.length > 0 && (
                    <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 space-y-2 text-xs">
                      <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>දැනටමත් ගෙවා යොමු කළ බිල්පත් ({confirmedOrders.length})</span>
                      </div>
                      <div className="space-y-1.5">
                        {confirmedOrders.map((ord) => (
                          <div
                            key={ord.id}
                            className="flex items-center justify-between gap-2 bg-slate-950/80 px-2.5 py-2 rounded-lg border border-slate-800"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{ord.storeName}</div>
                              <div className="text-[10px] font-mono text-emerald-400">
                                {ord.orderNumber} · Rs. {formatLKR(ord.totalAmount)} ·{' '}
                                {formatOnlinePaymentMethodLabel(ord.paymentMethod, ord.cardBrand, ord.cardLast4)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handlePrintCustomerOrder(ord)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <Printer className="w-3 h-3 text-emerald-400" />
                              <span>Print</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {groupedCartByStore.length > 1 && (
                    <div className="p-3 rounded-xl bg-sky-950/40 border border-sky-500/30 text-xs text-sky-200 leading-relaxed">
                      ඔබ ආයතන <strong>{groupedCartByStore.length}</strong> කින් භාණ්ඩ තෝරාගෙන ඇත. සෑම ආයතනයකටම වෙන වෙනම බිල්පත් ({groupedCartByStore.length}) පහතින් සකසා ඇති අතර එක් එක් බිල්පතට වෙනම කාඩ්පත් හෝ QR Scan ගෙවීම් තෝරා ගෙවිය හැක.
                    </div>
                  )}

                  {/* Customer Info Form (used for single or multi-bill checkout) */}
                  <form id="online-store-checkout-form" onSubmit={handlePlaceOrder} className="space-y-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                    <h4 className="text-sm font-bold text-white">ඇණවුම්කරුගේ තොරතුරු</h4>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFulfillmentMethod('delivery')}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer ${
                          fulfillmentMethod === 'delivery'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-900 text-slate-300 border-slate-800'
                        }`}
                      >
                        <Truck className="w-3.5 h-3.5" />
                        <span>Delivery (ගෙදරටම)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillmentMethod('pickup')}
                        className={`py-2 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer ${
                          fulfillmentMethod === 'pickup'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-900 text-slate-300 border-slate-800'
                        }`}
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Pickup (වෙළඳසැලෙන්)</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">ඔබේ නම *</label>
                        <input
                          id="checkout-customer-name"
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="උදා: කමල් පෙරේරා"
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-slate-300 mb-1 flex items-center gap-1">
                          <Phone className="w-3 h-3 text-emerald-400" />
                          <span>දුරකථන අංකය *</span>
                        </label>
                        <input
                          id="checkout-customer-phone"
                          type="tel"
                          required
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="උදා: 0771234567"
                          className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-300 mb-1 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-400" />
                        <span>
                          ලිපිනය {fulfillmentMethod === 'delivery' ? '*' : '(විකල්ප)'}
                        </span>
                      </label>
                      <textarea
                        id="checkout-customer-address"
                        rows={2}
                        required={fulfillmentMethod === 'delivery'}
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        placeholder={
                          isSi
                            ? 'බෙදාහැරීමේ ලිපිනය සහ නගරය ඇතුළත් කරන්න (උදා: නො. 12, මාතර / කොටපොල / කොළඹ)...'
                            : 'Enter delivery address & town (e.g. No. 12, Matara / Colombo)...'
                        }
                        className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                      />

                      {/* Live Auto-Distance Preview Box right under Customer Address */}
                      {fulfillmentMethod === 'delivery' && groupedCartByStore.length > 0 && (
                        <div
                          id="checkout-auto-distance-summary"
                          className="mt-2 rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-2 space-y-1 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-300 flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                              <span>
                                {isSi
                                  ? 'ආයතනයේ ලිපිනය අනුව ස්වයංක්‍රීය දුර (KM):'
                                  : 'Auto-calculated Distance from Store:'}
                              </span>
                            </span>
                            {customerAddress.trim().length >= 2 && (
                              <button
                                type="button"
                                onClick={() => {
                                  manualDistanceAddrRef.current = {};
                                  setDistanceRefreshTick((t) => t + 1);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] border border-slate-700 cursor-pointer shrink-0"
                              >
                                <RefreshCw className="w-2.5 h-2.5" />
                                <span>{isSi ? 'නැවත ගණනය' : 'Recalc'}</span>
                              </button>
                            )}
                          </div>

                          {!customerAddress.trim() ? (
                            <div className="text-[10px] text-slate-400">
                              {isSi
                                ? '📍 ඉහත ඔබේ ලිපිනය (නගරය සමඟ) ඇතුළත් කළ විගස අදාළ ආයතනයේ සිට දුර ස්වයංක්‍රීයව ගණනය වේ.'
                                : '📍 Enter your delivery town/address above to auto-calculate distance from the shop.'}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {groupedCartByStore.map((grp) => {
                                const meta = distanceEstimateMetaByStore[grp.storePhone];
                                const shopAddr = [grp.storeInfo?.address, grp.storeInfo?.city]
                                  .filter(Boolean)
                                  .join(', ');
                                return (
                                  <div
                                    key={grp.storePhone}
                                    className="flex flex-wrap items-center justify-between gap-1 text-[10px] bg-slate-950/70 rounded px-2 py-1 border border-slate-800/80"
                                  >
                                    <span className="text-slate-300 truncate max-w-[65%]">
                                      <strong className="text-white">{grp.storeName}</strong>
                                      {shopAddr ? ` (${shopAddr})` : ''}
                                    </span>
                                    {meta?.status === 'loading' ? (
                                      <span className="text-sky-300 flex items-center gap-1 font-semibold">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        {isSi ? 'ගණනය වෙමින්...' : 'Calculating...'}
                                      </span>
                                    ) : meta?.status === 'estimated' && meta.distanceKm ? (
                                      <span className="text-emerald-300 font-mono font-bold">
                                        ✓ {meta.distanceKm} km
                                        {meta.matchedStorePlace && meta.matchedCustomerPlace
                                          ? ` (${meta.matchedStorePlace} → ${meta.matchedCustomerPlace})`
                                          : ''}
                                      </span>
                                    ) : meta?.status === 'missing_store_address' ? (
                                      <span className="text-amber-300">
                                        {isSi
                                          ? '⚠️ ආයතනයේ ලිපිනය සැකසී නැත (පහතින් KM තෝරන්න)'
                                          : '⚠️ Shop address not set (enter KM below)'}
                                      </span>
                                    ) : meta?.status === 'manual' ? (
                                      <span className="text-amber-300 font-mono font-semibold">
                                        {deliveryDistanceByStore[grp.storePhone] || 1} km (Manual)
                                      </span>
                                    ) : meta?.status === 'not_found' ? (
                                      <span className="text-amber-300/90">
                                        {isSi
                                          ? 'ℹ️ නගරයේ නම ඇතුළත් කරන්න හෝ පහතින් KM තෝරන්න'
                                          : 'ℹ️ Include main town name or select KM below'}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">
                                        {isSi ? 'ගණනය සූදානම්...' : 'Ready...'}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs text-slate-300 mb-1">විශේෂ සටහන් (විකල්ප)</label>
                      <input
                        type="text"
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        placeholder="උදා: සවස 4 න් පසු..."
                        className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                  </form>

                  {/* Separate Payable Bills per Registered Business */}
                  <div className="space-y-4">
                    {groupedCartByStore.map((group, idx) => {
                      const payChoice = getStorePayChoice(group.storePhone, group.storeInfo);
                      const cardForm = getCardForm(group.storePhone);
                      const qrState = getQrState(group.storePhone);
                      const cardDigits = cardForm.cardNumber.replace(/\D/g, '');
                      const detectedBrand = detectCardBrand(cardDigits);
                      const hasUploadedQr = Boolean(group.storeInfo?.paymentQrUrl);
                      const qrDisplayMode =
                        qrDisplayModeByStore[group.storePhone] || (hasUploadedQr ? 'uploaded' : 'generated');
                      const acceptsCard = group.storeInfo?.acceptsCardPayments !== false;
                      const acceptsQr = group.storeInfo?.acceptsQrPayments !== false;
                      const isThisStoreSubmitting = submittingStorePhone === group.storePhone;
                      const deliveryDetails = getStoreDeliveryDetails(group);
                      const billPayableTotal = deliveryDetails.grandTotal;

                      return (
                        <div
                          key={group.storePhone}
                          className="border border-slate-700 rounded-xl overflow-hidden bg-slate-950 shadow-lg"
                        >
                          {/* Separate Bill Header */}
                          <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 font-bold text-[10px] shrink-0">
                                බිල්පත #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold text-white truncate">{group.storeName}</div>
                                <div className="text-[10px] font-mono text-emerald-400">
                                  📞 {group.storePhoneDisplay}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-mono tabular-nums text-emerald-300 text-sm font-bold block">
                                Rs. {formatLKR(billPayableTotal)}
                              </span>
                              {deliveryDetails.deliveryFee > 0 && (
                                <span className="text-[10px] text-amber-300 font-mono">
                                  (+Rs. {formatLKR(deliveryDetails.deliveryFee)} ප්‍රවාහනය)
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Items inside this Store's Bill */}
                          <div className="divide-y divide-slate-800/80">
                            {group.lines.map((line) => {
                              const linePricing = getProductPricingDetails(line.product, line.quantity);
                              return (
                                <div
                                  key={getCartKey(line.product.storePhone, line.product.id)}
                                  className="p-3 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-white truncate">
                                      {getLocalizedItemName(line.product, language)}
                                    </div>
                                    <div className="text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                                      <span>
                                        Rs. {formatLKR(linePricing.activePrice)} × {line.quantity}{' '}
                                        {line.product.unit}
                                      </span>
                                      {linePricing.matchedTier && (
                                        <span className="text-amber-300 font-semibold">
                                          ({linePricing.matchedTier.minQty}+ තොග මිල)
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateCartQty(
                                        line.product.storePhone,
                                        line.product.id,
                                        line.product.isWeighed ? -0.25 : -1
                                      )
                                    }
                                    className="w-7 h-7 rounded bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="w-12 text-center font-mono tabular-nums text-slate-100 font-semibold">
                                    {line.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={line.quantity >= line.product.stockQuantity}
                                    onClick={() =>
                                      updateCartQty(
                                        line.product.storePhone,
                                        line.product.id,
                                        line.product.isWeighed ? 0.25 : 1
                                      )
                                    }
                                    className="w-7 h-7 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      removeCartLine(line.product.storePhone, line.product.id)
                                    }
                                    className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                                    title="ඉවත් කරන්න"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              );
                            })}
                          </div>

                          {/* Delivery Transport Fee Selection (Before Payment) */}
                          {fulfillmentMethod === 'delivery' && (
                            <div
                              id={`delivery-fee-selector-${group.storePhone}`}
                              className="p-3 bg-slate-950/90 border-t border-slate-800 space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                                  <Truck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                  <span>
                                    {isSi
                                      ? 'ප්‍රවාහන ගාස්තු තෝරන්න (ගෙවීමට පෙර):'
                                      : 'Select Transport Fee (Before Payment):'}
                                  </span>
                                </span>
                                <span className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                                  {deliveryDetails.deliveryFee > 0
                                    ? `+Rs. ${formatLKR(deliveryDetails.deliveryFee)}`
                                    : 'Rs. 0.00'}
                                </span>
                              </div>

                                {deliveryDetails.enabledVehicles.length > 0 ? (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {deliveryDetails.enabledVehicles.map(({ vehicle, rate }) => {
                                      const isSelected = deliveryDetails.selectedVehicle === vehicle;
                                      const isCourierOpt = isWeightBasedDeliveryVehicle(vehicle);
                                      const VIcon =
                                        vehicle === 'motorcycle'
                                          ? Bike
                                          : vehicle === 'threewheeler'
                                          ? Car
                                          : vehicle === 'courier'
                                          ? Package
                                          : Truck;
                                      return (
                                        <button
                                          key={vehicle}
                                          type="button"
                                          id={`select-vehicle-${group.storePhone}-${vehicle}`}
                                          onClick={() =>
                                            setDeliveryVehicleByStore((prev) => ({
                                              ...prev,
                                              [group.storePhone]: vehicle,
                                            }))
                                          }
                                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer flex flex-col gap-0.5 ${
                                            isSelected
                                              ? isCourierOpt
                                                ? 'bg-violet-600/25 border-violet-400 text-white shadow'
                                                : 'bg-amber-600/25 border-amber-400 text-white shadow'
                                              : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                          }`}
                                        >
                                          <div className="flex items-center gap-1.5 text-[11px] font-bold">
                                            <VIcon
                                              className={`w-3.5 h-3.5 shrink-0 ${
                                                isCourierOpt ? 'text-violet-300' : 'text-amber-300'
                                              }`}
                                            />
                                            <span className="truncate">
                                              {getDeliveryVehicleLabel(vehicle, language)}
                                            </span>
                                          </div>
                                          <div className="text-[10px] font-mono text-slate-400 leading-tight">
                                            {isCourierOpt
                                              ? `1kg: ${formatLKR(rate.firstKmRate)} | +1kg: ${formatLKR(rate.additionalKmRate)}`
                                              : `1km: ${formatLKR(rate.firstKmRate)} | +km: ${formatLKR(rate.additionalKmRate)}`}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {deliveryDetails.isCourier ? (
                                    /* Courier Weight (KG) Input */
                                    <div className="bg-slate-900/90 border border-violet-500/30 rounded-lg p-2 space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="text-[11px] text-violet-200 flex items-center gap-1.5 font-semibold">
                                          <Package className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                                          <span>
                                            {isSi ? 'ඇණවුමේ බර (කි.ග්‍රෑ. / KG):' : 'Parcel Weight (KG):'}
                                          </span>
                                        </label>
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          {[1, 2, 3, 5, 10].map((kgPreset) => (
                                            <button
                                              key={kgPreset}
                                              type="button"
                                              onClick={() =>
                                                setDeliveryWeightByStore((prev) => ({
                                                  ...prev,
                                                  [group.storePhone]: String(kgPreset),
                                                }))
                                              }
                                              className={`px-2 py-1 rounded text-[10px] font-mono font-bold border cursor-pointer ${
                                                Math.abs(deliveryDetails.weightKg - kgPreset) < 0.01
                                                  ? 'bg-violet-600 text-white border-violet-400'
                                                  : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                                              }`}
                                            >
                                              {kgPreset}kg
                                            </button>
                                          ))}
                                          <input
                                            id={`delivery-weight-kg-${group.storePhone}`}
                                            type="number"
                                            min="1"
                                            step="0.5"
                                            value={deliveryDetails.rawWeightStr}
                                            onChange={(e) =>
                                              setDeliveryWeightByStore((prev) => ({
                                                ...prev,
                                                [group.storePhone]: e.target.value,
                                              }))
                                            }
                                            className="w-16 bg-slate-950 border border-slate-700 focus:border-violet-400 rounded px-2 py-1 text-xs font-mono font-bold text-white text-center focus:outline-none"
                                          />
                                        </div>
                                      </div>
                                      <div className="text-[10px] text-violet-300/90">
                                        {isSi
                                          ? `📦 ඇණවුම් භාණ්ඩ අනුව ඇස්තමේන්තු බර: ${deliveryDetails.autoCartWeightKg} kg (පළමු 1kg + වැඩිවන සෑම 1kg සඳහා)`
                                          : `📦 Estimated order weight: ${deliveryDetails.autoCartWeightKg} kg (1st kg + additional per kg)`}
                                      </div>
                                    </div>
                                  ) : (
                                    /* Auto-calculated + Editable Distance (KM) Input */
                                    <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2 space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="text-[11px] text-slate-300 flex items-center gap-1.5 font-semibold">
                                          <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                                          <span>{isSi ? 'දුර (කි.මී. / KM):' : 'Distance (KM):'}</span>
                                        </label>
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          {[1, 2, 3, 5, 10].map((kmPreset) => (
                                            <button
                                              key={kmPreset}
                                              type="button"
                                              onClick={() => {
                                                manualDistanceAddrRef.current[group.storePhone] =
                                                  customerAddress.trim();
                                                setDeliveryDistanceByStore((prev) => ({
                                                  ...prev,
                                                  [group.storePhone]: String(kmPreset),
                                                }));
                                                setDistanceEstimateMetaByStore((prev) => ({
                                                  ...prev,
                                                  [group.storePhone]: { status: 'manual' },
                                                }));
                                              }}
                                              className={`px-2 py-1 rounded text-[10px] font-mono font-bold border cursor-pointer ${
                                                Math.abs(deliveryDetails.distanceKm - kmPreset) < 0.01
                                                  ? 'bg-emerald-600 text-white border-emerald-400'
                                                  : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                                              }`}
                                            >
                                              {kmPreset}km
                                            </button>
                                          ))}
                                          <input
                                            id={`delivery-distance-km-${group.storePhone}`}
                                            type="number"
                                            min="1"
                                            step="0.5"
                                            value={deliveryDetails.rawDistStr}
                                            onChange={(e) => {
                                              manualDistanceAddrRef.current[group.storePhone] =
                                                customerAddress.trim();
                                              setDeliveryDistanceByStore((prev) => ({
                                                ...prev,
                                                [group.storePhone]: e.target.value,
                                              }));
                                              setDistanceEstimateMetaByStore((prev) => ({
                                                ...prev,
                                                [group.storePhone]: { status: 'manual' },
                                              }));
                                            }}
                                            className="w-16 bg-slate-950 border border-slate-700 focus:border-amber-400 rounded px-2 py-1 text-xs font-mono font-bold text-white text-center focus:outline-none"
                                          />
                                        </div>
                                      </div>

                                      {/* Auto Distance Calculation Status */}
                                      {(() => {
                                        const distMeta = distanceEstimateMetaByStore[group.storePhone];
                                        if (distMeta?.status === 'loading') {
                                          return (
                                            <div className="flex items-center gap-1.5 text-[10px] text-sky-300">
                                              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                              <span>
                                                {isSi
                                                  ? 'ආයතනයේ ලිපිනය අනුව දුර ස්වයංක්‍රීයව ගණනය කරමින්...'
                                                  : 'Calculating distance from shop address...'}
                                              </span>
                                            </div>
                                          );
                                        }
                                        if (distMeta?.status === 'estimated') {
                                          const routeTag =
                                            distMeta.matchedStorePlace && distMeta.matchedCustomerPlace
                                              ? ` (${distMeta.matchedStorePlace} → ${distMeta.matchedCustomerPlace})`
                                              : '';
                                          return (
                                            <div className="text-[10px] text-emerald-300 font-medium">
                                              {isSi
                                                ? `📍 ලිපිනය අනුව ස්වයංක්‍රීය දුර: ${distMeta.distanceKm} km${routeTag}`
                                                : `📍 Auto-calculated distance: ${distMeta.distanceKm} km${routeTag}`}
                                            </div>
                                          );
                                        }
                                        if (distMeta?.status === 'missing_store_address') {
                                          return (
                                            <div className="text-[10px] text-amber-300/90">
                                              {isSi
                                                ? 'ℹ️ වෙළඳසැලේ ලිපිනය සඳහන් කර නොමැති බැවින් කරුණාකර දුර (KM) අතින් තෝරන්න.'
                                                : 'ℹ️ Store address not set; please enter distance (KM) manually.'}
                                            </div>
                                          );
                                        }
                                        if (distMeta?.status === 'not_found') {
                                          return (
                                            <div className="text-[10px] text-amber-300/90">
                                              {isSi
                                                ? 'ℹ️ ඇතුළත් කළ ලිපිනයේ නගරය හඳුනාගැනීමට අපහසු විය — ප්‍රධාන නගරයේ නම එක් කරන්න හෝ දුර (KM) තෝරන්න.'
                                                : 'ℹ️ Could not match town name — include main town in address or select KM manually.'}
                                            </div>
                                          );
                                        }
                                        if (group.storeInfo?.address && !customerAddress.trim()) {
                                          return (
                                            <div className="text-[10px] text-slate-400">
                                              {isSi
                                                ? `📍 ඉහත ලිපිනය ඇතුළත් කළ විට (${group.storeInfo.address}) සිට දුර ස්වයංක්‍රීයව ගණනය වේ.`
                                                : `📍 Enter your delivery address above to auto-calculate distance from ${group.storeInfo.address}.`}
                                            </div>
                                          );
                                        }
                                        return null;
                                      })()}
                                    </div>
                                  )}

                                  <div className="bg-slate-900/70 rounded-lg px-2.5 py-2 border border-slate-800/80 text-[11px] space-y-1">
                                    <div className="flex justify-between text-slate-400">
                                      <span>{isSi ? 'භාණ්ඩ එකතුව:' : 'Items Subtotal:'}</span>
                                      <span className="font-mono">Rs. {formatLKR(group.subtotal)}</span>
                                    </div>
                                    <div className="flex justify-between text-amber-300">
                                      <span>
                                        {isSi ? 'ප්‍රවාහන ගාස්තුව' : 'Transport Fee'} (
                                        {getDeliveryVehicleLabel(deliveryDetails.selectedVehicle, language)} ·{' '}
                                        {deliveryDetails.isCourier
                                          ? `${deliveryDetails.weightKg} kg`
                                          : `${deliveryDetails.distanceKm} km`}
                                        ):
                                      </span>
                                      <span className="font-mono font-semibold">
                                        Rs. {formatLKR(deliveryDetails.deliveryFee)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between text-emerald-300 font-bold pt-1 border-t border-slate-800">
                                      <span>{isSi ? 'මුළු ගෙවිය යුතු මුදල:' : 'Total Payable:'}</span>
                                      <span className="font-mono">Rs. {formatLKR(billPayableTotal)}</span>
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <div className="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-lg px-2.5 py-2">
                                  {isSi
                                    ? 'මෙම ආයතනය තවමත් ප්‍රවාහන ගාස්තු සකසා නොමැත (ප්‍රවාහන ගාස්තුව: Rs. 0.00).'
                                    : 'This store has not configured delivery rates (Delivery fee: Rs. 0.00).'}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Per-Store Payment Method Picker */}
                          <div className="p-3 bg-slate-900/60 border-t border-slate-800 space-y-3">
                            <div className="text-[11px] font-bold text-slate-300">
                              මෙම ආයතනයට මුදල් ගෙවන ක්‍රමය (බිල්පත #{idx + 1}):
                            </div>

                            <div className={`grid ${acceptsCard && acceptsQr ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                              {acceptsCard && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentMethodByStore((prev) => ({ ...prev, [group.storePhone]: 'card' }))
                                  }
                                  className={`py-2 px-2 rounded-lg text-[11px] font-bold border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                                    payChoice === 'card'
                                      ? 'bg-sky-600 text-white border-sky-400'
                                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                                  }`}
                                >
                                  <CreditCard className="w-4 h-4" />
                                  <span>බැංකු කාඩ්</span>
                                </button>
                              )}

                              {acceptsQr && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentMethodByStore((prev) => ({ ...prev, [group.storePhone]: 'qr' }))
                                  }
                                  className={`py-2 px-2 rounded-lg text-[11px] font-bold border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                                    payChoice === 'qr'
                                      ? 'bg-indigo-600 text-white border-indigo-400'
                                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                                  }`}
                                >
                                  <QrCode className="w-4 h-4" />
                                  <span>QR Scan</span>
                                </button>
                              )}
                            </div>

                            {/* Bank Card Input Panel */}
                            {payChoice === 'card' && (
                              <div className="p-3 rounded-xl bg-slate-950 border border-sky-500/40 space-y-2.5 text-xs">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-bold text-sky-300 flex items-center gap-1">
                                    <CreditCard className="w-3.5 h-3.5" />
                                    බැංකු කාඩ්පත් ගෙවීම ({detectedBrand})
                                  </span>
                                  <span className="font-mono font-bold text-white">
                                    Rs. {formatLKR(billPayableTotal)}
                                  </span>
                                </div>

                                {/* Store Bank Account Details (Bank, Branch, Account Number, Account Holder Name) */}
                                <div className="p-2.5 rounded-lg bg-slate-900 border border-sky-500/30 text-[11px] space-y-2 text-slate-300">
                                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                                    <div className="text-[10.5px] font-bold text-sky-300 uppercase tracking-wide flex items-center gap-1">
                                      <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                      <span>වෙළඳසැලේ බැංකු ගිණුම් විස්තර</span>
                                    </div>
                                    {canManageStore &&
                                      !isStandalone &&
                                      (cleanPhoneDigits(group.storePhone) === currentPhone ||
                                        currentPhone === SHARED_STORE_PHONE) && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            editingBankForStorePhone === group.storePhone
                                              ? setEditingBankForStorePhone(null)
                                              : handleOpenInlineBankEditor(group.storePhone, group.storeInfo)
                                          }
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-600/20 hover:bg-sky-600/40 border border-sky-500/40 text-sky-200 text-[10px] font-semibold cursor-pointer"
                                        >
                                          <Pencil className="w-2.5 h-2.5" />
                                          <span>
                                            {editingBankForStorePhone === group.storePhone
                                              ? 'වසන්න'
                                              : 'විස්තර සකසන්න'}
                                          </span>
                                        </button>
                                      )}
                                  </div>

                                  {editingBankForStorePhone === group.storePhone ? (
                                    <div className="space-y-2 pt-0.5">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <div>
                                          <label className="block text-[10px] text-slate-400 mb-0.5">
                                            බැංකුවේ නම (Bank)
                                          </label>
                                          <input
                                            type="text"
                                            value={inlineBankForm.bankName}
                                            onChange={(e) =>
                                              setInlineBankForm((p) => ({ ...p, bankName: e.target.value }))
                                            }
                                            placeholder="BOC / Sampath / Commercial"
                                            className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded px-2 py-1 text-[11px] text-white focus:outline-none"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] text-slate-400 mb-0.5">
                                            ශාඛාව (Branch)
                                          </label>
                                          <input
                                            type="text"
                                            value={inlineBankForm.bankBranch}
                                            onChange={(e) =>
                                              setInlineBankForm((p) => ({ ...p, bankBranch: e.target.value }))
                                            }
                                            placeholder="උදා: Deniyaya / Matara"
                                            className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded px-2 py-1 text-[11px] text-white focus:outline-none"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] text-slate-400 mb-0.5">
                                            ගිණුම් අංකය (Account No)
                                          </label>
                                          <input
                                            type="text"
                                            value={inlineBankForm.bankAccountNumber}
                                            onChange={(e) =>
                                              setInlineBankForm((p) => ({
                                                ...p,
                                                bankAccountNumber: e.target.value,
                                              }))
                                            }
                                            placeholder="0012345678"
                                            className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded px-2 py-1 text-[11px] font-mono text-white focus:outline-none"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] text-slate-400 mb-0.5">
                                            ගිණුම් හිමියාගේ නම (Account Name)
                                          </label>
                                          <input
                                            type="text"
                                            value={inlineBankForm.bankAccountName}
                                            onChange={(e) =>
                                              setInlineBankForm((p) => ({
                                                ...p,
                                                bankAccountName: e.target.value,
                                              }))
                                            }
                                            placeholder="ගිණුම් හිමියාගේ නම"
                                            className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded px-2 py-1 text-[11px] text-white focus:outline-none"
                                          />
                                        </div>
                                      </div>
                                      {inlineBankError && (
                                        <div className="text-[10px] text-rose-300">{inlineBankError}</div>
                                      )}
                                      <div className="flex justify-end gap-2">
                                        <button
                                          type="button"
                                          onClick={() => setEditingBankForStorePhone(null)}
                                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-semibold cursor-pointer"
                                        >
                                          අවලංගු කරන්න
                                        </button>
                                        <button
                                          type="button"
                                          disabled={savingInlineBank}
                                          onClick={() => void handleSaveInlineBankDetails(group.storePhone)}
                                          className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                        >
                                          <Check className="w-3 h-3" />
                                          <span>{savingInlineBank ? 'සුරැකෙමින්...' : 'සුරකින්න'}</span>
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-1 gap-1 pt-0.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-400">බැංකුව:</span>
                                        <span
                                          className={
                                            group.storeInfo?.bankName
                                              ? 'text-white font-semibold text-right'
                                              : 'text-amber-300/80 text-[10px] text-right'
                                          }
                                        >
                                          {group.storeInfo?.bankName || 'ඇතුළත් කර නැත'}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-400">ශාඛාව (Branch):</span>
                                        <span
                                          className={
                                            group.storeInfo?.bankBranch
                                              ? 'text-white font-semibold text-right'
                                              : 'text-amber-300/80 text-[10px] text-right'
                                          }
                                        >
                                          {group.storeInfo?.bankBranch || 'ඇතුළත් කර නැත'}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-400">ගිණුම් අංකය:</span>
                                        {group.storeInfo?.bankAccountNumber ? (
                                          <div className="flex items-center gap-1.5">
                                            <span className="font-mono text-emerald-300 font-bold">
                                              {group.storeInfo.bankAccountNumber}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleCopyBankAccount(
                                                  group.storePhone,
                                                  group.storeInfo!.bankAccountNumber!
                                                )
                                              }
                                              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[9.5px] inline-flex items-center gap-1 cursor-pointer"
                                              title="ගිණුම් අංකය Copy කරන්න"
                                            >
                                              {copiedAccountStorePhone === group.storePhone ? (
                                                <>
                                                  <Check className="w-2.5 h-2.5 text-emerald-400" />
                                                  <span className="text-emerald-300">Copied</span>
                                                </>
                                              ) : (
                                                <>
                                                  <Copy className="w-2.5 h-2.5" />
                                                  <span>Copy</span>
                                                </>
                                              )}
                                            </button>
                                          </div>
                                        ) : (
                                          <span className="text-amber-300/80 text-[10px]">ඇතුළත් කර නැත</span>
                                        )}
                                      </div>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-400">ගිණුම් හිමියාගේ නම:</span>
                                        <span
                                          className={
                                            group.storeInfo?.bankAccountName
                                              ? 'text-white font-semibold text-right'
                                              : 'text-amber-300/80 text-[10px] text-right'
                                          }
                                        >
                                          {group.storeInfo?.bankAccountName || 'ඇතුළත් කර නැත'}
                                        </span>
                                      </div>
                                      {!group.storeInfo?.bankName &&
                                        !group.storeInfo?.bankBranch &&
                                        !group.storeInfo?.bankAccountNumber &&
                                        !group.storeInfo?.bankAccountName && (
                                          <div className="mt-1 pt-1 border-t border-slate-800/80 text-[10px] text-amber-300/90">
                                            {canManageStore &&
                                            !isStandalone &&
                                            (cleanPhoneDigits(group.storePhone) === currentPhone ||
                                              currentPhone === SHARED_STORE_PHONE)
                                              ? 'ඉහත "විස්තර සකසන්න" හෝ Menu → ආයතන තොරතුරු තුළින් බැංකු ගිණුම් විස්තර ඇතුළත් කරන්න.'
                                              : `වෙළඳසැලේ බැංකු විස්තර තවම ඇතුළත් කර නොමැත (දුරකථන: ${group.storePhoneDisplay}).`}
                                          </div>
                                        )}
                                    </div>
                                  )}
                                </div>

                                <div>
                                  <label className="block text-[11px] text-slate-400 mb-1">
                                    කාඩ්පත් හිමියාගේ නම
                                  </label>
                                  <input
                                    type="text"
                                    value={cardForm.holderName}
                                    onChange={(e) =>
                                      updateCardField(group.storePhone, 'holderName', e.target.value)
                                    }
                                    placeholder="K. PERERA"
                                    className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] text-slate-400 mb-1">
                                    කාඩ්පත් අංකය
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="off"
                                    value={cardForm.cardNumber}
                                    onChange={(e) =>
                                      updateCardField(
                                        group.storePhone,
                                        'cardNumber',
                                        formatCardNumberDisplay(e.target.value)
                                      )
                                    }
                                    placeholder="4532 •••• •••• 1234"
                                    className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                                  />
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">
                                      කල් ඉකුත්වීම (MM/YY)
                                    </label>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      autoComplete="off"
                                      value={cardForm.expiry}
                                      onChange={(e) =>
                                        updateCardField(
                                          group.storePhone,
                                          'expiry',
                                          formatExpiryDisplay(e.target.value)
                                        )
                                      }
                                      placeholder="08/28"
                                      className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-400 mb-1">
                                      CVV
                                    </label>
                                    <input
                                      type="password"
                                      inputMode="numeric"
                                      maxLength={4}
                                      autoComplete="off"
                                      value={cardForm.cvv}
                                      onChange={(e) =>
                                        updateCardField(
                                          group.storePhone,
                                          'cvv',
                                          e.target.value.replace(/\D/g, '').slice(0, 4)
                                        )
                                      }
                                      placeholder="123"
                                      className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="block text-[11px] text-sky-300 font-semibold mb-1">
                                    ගෙවීම් යොමු අංකය (Reference / Slip No.)
                                  </label>
                                  <input
                                    id={`card-ref-${group.storePhone}`}
                                    type="text"
                                    value={cardForm.reference}
                                    onChange={(e) =>
                                      updateCardField(group.storePhone, 'reference', e.target.value)
                                    }
                                    placeholder="උදා: SLIP-123456 / REF-7890"
                                    className="w-full bg-slate-900 border border-sky-500/40 focus:border-sky-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                  <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
                                  <span>ඔබගේ සම්පූර්ණ කාඩ්පත් අංක හෝ CVV සුරැකෙන්නේ නැත (අවසන් ඉලක්කම් 4 පමණි).</span>
                                </div>
                              </div>
                            )}

                            {/* Store QR Code Display & QR Camera Scan Panel */}
                            {payChoice === 'qr' && (
                              <div className="p-3 rounded-xl bg-slate-950 border border-indigo-500/40 space-y-3 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-indigo-300 flex items-center gap-1">
                                    <QrCode className="w-3.5 h-3.5" />
                                    {group.storeName} QR ගෙවීම
                                  </span>
                                  <span className="font-mono font-bold text-white">
                                    Rs. {formatLKR(billPayableTotal)}
                                  </span>
                                </div>

                                {(group.storeInfo?.bankName || group.storeInfo?.bankBranch || group.storeInfo?.bankAccountNumber || group.storeInfo?.bankAccountName) && (
                                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] space-y-0.5 text-slate-300">
                                    {group.storeInfo.bankName && (
                                      <div className="flex items-center gap-1 font-semibold text-white">
                                        <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                        <span>{group.storeInfo.bankName}</span>
                                      </div>
                                    )}
                                    {group.storeInfo.bankBranch && (
                                      <div className="text-slate-300">
                                        ශාඛාව (Branch): {group.storeInfo.bankBranch}
                                      </div>
                                    )}
                                    {group.storeInfo.bankAccountNumber && (
                                      <div className="flex items-center justify-between gap-2 font-mono text-emerald-300">
                                        <span>ගිණුම් අංකය: {group.storeInfo.bankAccountNumber}</span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCopyBankAccount(
                                              group.storePhone,
                                              group.storeInfo!.bankAccountNumber!
                                            )
                                          }
                                          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[9.5px] inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          {copiedAccountStorePhone === group.storePhone ? (
                                            <Check className="w-2.5 h-2.5 text-emerald-400" />
                                          ) : (
                                            <Copy className="w-2.5 h-2.5" />
                                          )}
                                          <span>{copiedAccountStorePhone === group.storePhone ? 'Copied' : 'Copy'}</span>
                                        </button>
                                      </div>
                                    )}
                                    {group.storeInfo.bankAccountName && (
                                      <div className="text-slate-400">
                                        ගිණුම් හිමියාගේ නම: {group.storeInfo.bankAccountName}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* High-contrast White QR Box so phone banking/QR apps scan accurately */}
                                <div className="flex flex-col items-center gap-2 bg-white p-3 rounded-xl">
                                  {hasUploadedQr && qrDisplayMode === 'uploaded' ? (
                                    <img
                                      src={group.storeInfo!.paymentQrUrl}
                                      alt={`${group.storeName} QR Code`}
                                      className="w-40 h-40 object-contain"
                                    />
                                  ) : (
                                    <QRCodeSVG
                                      value={buildStoreQrPayload(group, billPayableTotal)}
                                      size={152}
                                      level="M"
                                      includeMargin={false}
                                    />
                                  )}
                                  <div className="text-[11px] font-bold text-slate-900 text-center">
                                    {group.storeName} · Rs. {formatLKR(billPayableTotal)}
                                  </div>
                                </div>

                                {hasUploadedQr && (
                                  <div className="flex justify-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setQrDisplayModeByStore((prev) => ({
                                          ...prev,
                                          [group.storePhone]:
                                            qrDisplayMode === 'uploaded' ? 'generated' : 'uploaded',
                                        }))
                                      }
                                      className="text-[11px] text-indigo-300 hover:underline cursor-pointer"
                                    >
                                      {qrDisplayMode === 'uploaded'
                                        ? 'මුදල සමඟ ස්වයංක්‍රීය බිල් QR පෙන්වන්න'
                                        : 'ආයතනයේ බැංකු QR ඡායාරූපය පෙන්වන්න'}
                                    </button>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setActiveQrScannerStorePhone(group.storePhone)}
                                    className="flex-1 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Camera className="w-3.5 h-3.5" />
                                    <span>QR Code Scan කරන්න</span>
                                  </button>
                                </div>

                                {qrState.scannedPayload && (
                                  <div className="p-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-[11px] text-emerald-300 break-all">
                                    ✓ Scan කළ QR කේතය: <span className="font-mono">{qrState.scannedPayload}</span>
                                  </div>
                                )}

                                <div>
                                  <label className="block text-[11px] text-slate-400 mb-1">
                                    QR ගෙවීම් යොමු අංකය (Reference / Slip No.)
                                  </label>
                                  <input
                                    type="text"
                                    value={qrState.reference}
                                    onChange={(e) =>
                                      updateQrField(group.storePhone, { reference: e.target.value })
                                    }
                                    placeholder="උදා: QR123456 හෝ Scan කළ විට ස්වයංක්‍රීයව එක්වේ"
                                    className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                                  />
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQrField(group.storePhone, { confirmed: !qrState.confirmed })
                                  }
                                  className={`w-full py-2 px-3 rounded-lg text-[11px] font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                                    qrState.confirmed
                                      ? 'bg-emerald-600 text-white border-emerald-400'
                                      : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-indigo-400'
                                  }`}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    {qrState.confirmed
                                      ? `✓ QR මඟින් Rs. ${formatLKR(billPayableTotal)} ගෙවූ බව තහවුරුයි`
                                      : `මම QR මඟින් Rs. ${formatLKR(billPayableTotal)} ගෙවීමි`}
                                  </span>
                                </button>
                              </div>
                            )}

                            {/* Separate Per-Store Individual Bill Pay CTA when buying from 2+ shops */}
                            {groupedCartByStore.length > 1 && (
                              <button
                                type="button"
                                disabled={isSubmitting || Boolean(submittingStorePhone)}
                                onClick={() => handlePlaceSingleStoreOrder(group.storePhone)}
                                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-emerald-600 border border-slate-700 hover:border-emerald-400 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isThisStoreSubmitting
                                  ? `බිල්පත #${idx + 1} යවමින්...`
                                  : `බිල්පත #${idx + 1} පමණක් ගෙවා ඇණවුම් කරන්න (Rs. ${formatLKR(billPayableTotal)})`}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {stockWarning && (
                    <div className="p-3 rounded-lg bg-amber-950/70 border border-amber-500/40 text-xs text-amber-200">
                      {stockWarning}
                    </div>
                  )}

                  {submitError && (
                    <div className="p-3 rounded-lg bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200">
                      {submitError}
                    </div>
                  )}
                </>
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-4 border-t border-slate-800 bg-slate-950 space-y-2.5">
                {cartDeliveryTotal > 0 && (
                  <div className="space-y-1 text-xs border-b border-slate-800 pb-2">
                    <div className="flex items-center justify-between text-slate-400">
                      <span>{isSi ? 'භාණ්ඩ එකතුව:' : 'Items Subtotal:'}</span>
                      <span className="font-mono tabular-nums">Rs. {formatLKR(cartTotalAmount)}</span>
                    </div>
                    <div className="flex items-center justify-between text-amber-300">
                      <span>{isSi ? 'ප්‍රවාහන ගාස්තුව:' : 'Delivery Charges:'}</span>
                      <span className="font-mono tabular-nums">+Rs. {formatLKR(cartDeliveryTotal)}</span>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">
                    මුළු එකතුව ({groupedCartByStore.length} වෙනම බිල්පත්):
                  </span>
                  <span className="text-lg font-bold text-emerald-400 font-mono tabular-nums">
                    Rs. {formatLKR(cartGrandTotalAmount)}
                  </span>
                </div>
                <button
                  type="submit"
                  form="online-store-checkout-form"
                  disabled={isSubmitting || Boolean(submittingStorePhone)}
                  id="online-store-place-order-btn"
                  className="w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold cursor-pointer transition-colors"
                >
                  {isSubmitting
                    ? 'ඇණවුම් යවමින් පවතී...'
                    : groupedCartByStore.length > 1
                    ? `සියලු බිල්පත් (${groupedCartByStore.length}) ගෙවා ඇණවුම් කරන්න (Rs. ${formatLKR(cartGrandTotalAmount)})`
                    : `බිල්පත ගෙවා ඇණවුම් කරන්න (Rs. ${formatLKR(cartGrandTotalAmount)})`}
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Owner Barcode-Free Quick Add Product Modal */}
      {isOwnerSession && isAddProductModalOpen && (
        <div
          id="online-store-add-product-modal"
          className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setIsAddProductModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4 text-slate-100 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-bold text-white">Online Store වෙත භාණ්ඩයක් එක් කරන්න</h3>
                <p className="text-[11px] text-slate-400">
                  {myStoreDisplayName} · බාර්කෝඩ් අංකයක් දැනට අවශ්‍ය නොවේ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddProductModalOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form id="online-store-add-product-form" onSubmit={handleAddOnlineProduct} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  භාණ්ඩයේ නම (සිංහලෙන්) *
                </label>
                <input
                  id="online-add-name-si"
                  type="text"
                  required
                  autoFocus
                  value={newProdNameSi}
                  onChange={(e) => setNewProdNameSi(e.target.value)}
                  placeholder="උදා: රතු කැකුළු සහල් / සීනි 1kg"
                  className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    English නම (විකල්ප)
                  </label>
                  <input
                    id="online-add-name-en"
                    type="text"
                    value={newProdNameEn}
                    onChange={(e) => setNewProdNameEn(e.target.value)}
                    placeholder="e.g. Red Rice / PVC Pipe"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-cyan-300">
                      බර / පරිමාව / මිනුම් (දිග, පළල, උස, මීටර්)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowOnlineNewSize((prev) => !prev)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border border-cyan-500/40 font-bold cursor-pointer shrink-0"
                    >
                      + නව ප්‍රමාණයක්
                    </button>
                  </div>
                  <input
                    id="online-add-weight"
                    type="text"
                    value={newProdNetWeight}
                    onChange={(e) => setNewProdNetWeight(e.target.value)}
                    placeholder="උදා: 1kg, 10m, 4×8ft, 10×4×2 m"
                    className="w-full bg-slate-950 border border-cyan-800/60 focus:border-cyan-400 rounded-lg px-3 py-2 text-xs text-cyan-200 focus:outline-none"
                  />
                </div>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2 space-y-2">
                <div className="flex flex-wrap items-center gap-1">
                  {DEFAULT_MEASUREMENT_SYMBOLS.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => {
                        const base = newProdNetWeight.trim().replace(/\s*(sq\.?\s*ft|kg|ml|cm|mm|ft|in|g|l|m)$/i, '').trim();
                        setNewProdNetWeight(base ? `${base}${sym}` : sym);
                      }}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-cyan-950 text-slate-200 hover:text-cyan-300 border border-slate-700 font-mono font-bold cursor-pointer"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  <input
                    type="text"
                    value={onlineDimL}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOnlineDimL(val);
                      const built = buildDimensionMeasurementString(val, onlineDimW, onlineDimH, onlineDimU);
                      if (built) setNewProdNetWeight(built);
                    }}
                    placeholder="දිග (L)"
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    type="text"
                    value={onlineDimW}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOnlineDimW(val);
                      const built = buildDimensionMeasurementString(onlineDimL, val, onlineDimH, onlineDimU);
                      if (built) setNewProdNetWeight(built);
                    }}
                    placeholder="පළල (W)"
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    type="text"
                    value={onlineDimH}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOnlineDimH(val);
                      const built = buildDimensionMeasurementString(onlineDimL, onlineDimW, val, onlineDimU);
                      if (built) setNewProdNetWeight(built);
                    }}
                    placeholder="උස (H)"
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                  <select
                    value={onlineDimU}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOnlineDimU(val);
                      const built = buildDimensionMeasurementString(onlineDimL, onlineDimW, onlineDimH, val);
                      if (built) setNewProdNetWeight(built);
                    }}
                    className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-cyan-300 font-mono font-bold focus:outline-none focus:border-cyan-500"
                  >
                    {DIMENSION_UNITS.map((du) => (
                      <option key={du} value={du}>
                        {du}
                      </option>
                    ))}
                  </select>
                </div>
                {showOnlineNewSize && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={onlineNewSizeVal}
                      onChange={(e) => setOnlineNewSizeVal(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const trimmed = onlineNewSizeVal.trim();
                          if (!trimmed) return;
                          setOnlineCustomSizes(saveCustomSize(trimmed, currentPhone));
                          setNewProdNetWeight(trimmed);
                          setOnlineNewSizeVal('');
                          setShowOnlineNewSize(false);
                        }
                      }}
                      placeholder="නව ප්‍රමාණය (උදා: 6×4ft, 15m)"
                      className="flex-1 bg-slate-900 border border-cyan-500/40 rounded px-2 py-1 text-xs text-cyan-200 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = onlineNewSizeVal.trim();
                        if (!trimmed) return;
                        setOnlineCustomSizes(saveCustomSize(trimmed, currentPhone));
                        setNewProdNetWeight(trimmed);
                        setOnlineNewSizeVal('');
                        setShowOnlineNewSize(false);
                      }}
                      className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      එක් කරන්න
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  {Array.from(new Set([...DEFAULT_SIZE_PRESETS, ...onlineCustomSizes])).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setNewProdNetWeight(sz)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-mono cursor-pointer"
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-emerald-300 mb-1">
                    සිල්ලර විකුණුම් මිල (Rs.) *
                  </label>
                  <input
                    id="online-add-retail-price"
                    type="number"
                    step="0.01"
                    min="0"
                    value={newProdRetailPrice}
                    onChange={(e) => setNewProdRetailPrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-3 py-2 text-xs font-mono font-bold text-emerald-300 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-amber-300 mb-1">
                    තොග විකුණුම් මිල (Rs.)
                  </label>
                  <input
                    id="online-add-wholesale-price"
                    type="number"
                    step="0.01"
                    min="0"
                    value={newProdWholesalePrice}
                    onChange={(e) => setNewProdWholesalePrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-lg px-3 py-2 text-xs font-mono font-bold text-amber-300 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    තොග ප්‍රමාණය *
                  </label>
                  <input
                    id="online-add-stock-qty"
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    value={newProdStockQty}
                    onChange={(e) => setNewProdStockQty(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-2 text-xs font-mono font-bold text-white focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-slate-300">
                      ඒකකය
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowOnlineNewUnit((prev) => !prev)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-sky-950/70 hover:bg-sky-900 text-sky-300 border border-sky-500/40 font-bold cursor-pointer"
                    >
                      + නව ඒකකයක්
                    </button>
                  </div>
                  <select
                    id="online-add-unit"
                    value={newProdUnit}
                    onChange={(e) => setNewProdUnit(e.target.value as ItemUnit)}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-2 py-2 text-xs text-white focus:outline-none"
                  >
                    {[
                      ...ONLINE_UNIT_OPTIONS,
                      ...onlineCustomUnits.filter(
                        (cu) => !ONLINE_UNIT_OPTIONS.some((ou) => ou.value.toLowerCase() === cu.value.toLowerCase())
                      ),
                    ].map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-slate-300">
                      කාණ්ඩය
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowOnlineNewCat((prev) => !prev)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/40 font-bold cursor-pointer"
                    >
                      + නව කාණ්ඩයක්
                    </button>
                  </div>
                  <select
                    id="online-add-category"
                    value={newProdCategory}
                    onChange={(e) => setNewProdCategory(e.target.value as ItemCategory)}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-2 py-2 text-xs text-white focus:outline-none"
                  >
                    {Array.from(new Set([...ONLINE_CATEGORY_OPTIONS, ...onlineCustomCategories])).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {showOnlineNewUnit && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-950 p-2 rounded-lg border border-sky-500/40">
                  <input
                    type="text"
                    value={onlineNewUnitCode}
                    onChange={(e) => setOnlineNewUnitCode(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const code = onlineNewUnitCode.trim();
                        if (!code) return;
                        const res = saveCustomUnit(code, onlineNewUnitLabel.trim(), currentPhone);
                        setOnlineCustomUnits(res.units);
                        if (res.addedValue) setNewProdUnit(res.addedValue as ItemUnit);
                        setOnlineNewUnitCode('');
                        setOnlineNewUnitLabel('');
                        setShowOnlineNewUnit(false);
                      }
                    }}
                    placeholder="ඒකකය (උදා: yard, bundle)"
                    className="flex-1 min-w-[100px] bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <input
                    type="text"
                    value={onlineNewUnitLabel}
                    onChange={(e) => setOnlineNewUnitLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const code = onlineNewUnitCode.trim();
                        if (!code) return;
                        const res = saveCustomUnit(code, onlineNewUnitLabel.trim(), currentPhone);
                        setOnlineCustomUnits(res.units);
                        if (res.addedValue) setNewProdUnit(res.addedValue as ItemUnit);
                        setOnlineNewUnitCode('');
                        setOnlineNewUnitLabel('');
                        setShowOnlineNewUnit(false);
                      }
                    }}
                    placeholder="නම (විකල්ප)"
                    className="w-24 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const code = onlineNewUnitCode.trim();
                      if (!code) return;
                      const res = saveCustomUnit(code, onlineNewUnitLabel.trim(), currentPhone);
                      setOnlineCustomUnits(res.units);
                      if (res.addedValue) setNewProdUnit(res.addedValue as ItemUnit);
                      setOnlineNewUnitCode('');
                      setOnlineNewUnitLabel('');
                      setShowOnlineNewUnit(false);
                    }}
                    className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    එක් කරන්න
                  </button>
                </div>
              )}

              {showOnlineNewCat && (
                <div className="flex items-center gap-1.5 bg-slate-950 p-2 rounded-lg border border-emerald-500/40">
                  <input
                    type="text"
                    value={onlineNewCatVal}
                    onChange={(e) => setOnlineNewCatVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const trimmed = onlineNewCatVal.trim();
                        if (!trimmed) return;
                        setOnlineCustomCategories(saveCustomCategory(trimmed, currentPhone));
                        setNewProdCategory(trimmed);
                        setOnlineNewCatVal('');
                        setShowOnlineNewCat(false);
                      }
                    }}
                    placeholder="නව කාණ්ඩයේ නම (උදා: PVC Pipes)"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = onlineNewCatVal.trim();
                      if (!trimmed) return;
                      setOnlineCustomCategories(saveCustomCategory(trimmed, currentPhone));
                      setNewProdCategory(trimmed);
                      setOnlineNewCatVal('');
                      setShowOnlineNewCat(false);
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    එක් කරන්න
                  </button>
                </div>
              )}

              {/* Product Image Picker */}
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-3">
                <div className="w-14 h-14 rounded-lg bg-white border border-slate-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
                  {newProdImageUrl ? (
                    <img
                      src={newProdImageUrl}
                      alt={newProdNameSi || 'Product'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ImagePlus className="w-6 h-6 text-neutral-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-slate-200">
                    භාණ්ඩයේ පින්තූරය (Product Image)
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      id="online-add-pick-image-btn"
                      onClick={() => setPickingForAddProduct(true)}
                      className="px-2.5 py-1 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{newProdImageUrl ? 'වෙනස් කරන්න' : 'Upload / Search'}</span>
                    </button>
                    {newProdImageUrl && (
                      <button
                        type="button"
                        onClick={() => setNewProdImageUrl(null)}
                        className="px-2 py-1 rounded-md bg-slate-800 hover:bg-rose-950 text-rose-300 text-[11px] font-semibold cursor-pointer"
                      >
                        ඉවත් කරන්න
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-400">
                සටහන: මෙහි භාණ්ඩ එක් කිරීමේදී බාර්කෝඩ් අංකයක් අවශ්‍ය නොවේ. සුරැකූ විගස ඔබේ ආයතනය හා භාණ්ඩය Online Store හි දිස්වේ.
              </div>

              {addProductError && (
                <div className="p-2.5 rounded-lg bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200">
                  {addProductError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddProductModalOpen(false)}
                  className="flex-1 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  අවලංගු කරන්න
                </button>
                <button
                  type="submit"
                  id="online-add-submit-btn"
                  disabled={isSavingProduct}
                  className="flex-1 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {isSavingProduct ? 'සුරකිමින්...' : 'Online Store වෙත එක් කරන්න'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Image Picker Modal (Edit existing online store item image) */}
      {editingImageProduct && (
        <ProductImagePickerModal
          item={toPickerItemFromProduct(editingImageProduct)}
          onSaveImage={(_item, newUrl) => {
            void handleSaveOnlineProductImage(editingImageProduct, newUrl);
            setEditingImageProduct(null);
          }}
          onClose={() => setEditingImageProduct(null)}
        />
      )}

      {/* Product Image Picker Modal (Pick image when adding a new product in Online Store) */}
      {pickingForAddProduct && (
        <ProductImagePickerModal
          item={{
            id: 'new-online-prod',
            barcode: '',
            nameSinhala: newProdNameSi.trim() || 'භාණ්ඩය',
            nameEnglish: newProdNameEn.trim(),
            category: newProdCategory,
            unit: newProdUnit,
            isWeighed: newProdUnit === 'kg' || newProdUnit === 'g',
            buyingPrice: 0,
            sellingPrice: parseFloat(newProdRetailPrice) || 0,
            stockQuantity: parseFloat(newProdStockQty) || 0,
            minStockAlert: 5,
            imageUrl: newProdImageUrl || undefined,
            updatedAt: new Date().toISOString(),
          }}
          onSaveImage={(_item, newUrl) => {
            setNewProdImageUrl(newUrl);
            setPickingForAddProduct(false);
          }}
          onClose={() => setPickingForAddProduct(false)}
        />
      )}

      {/* QR Camera Scanner Modal for scanning shop QR codes */}
      <CameraScannerModal
        isOpen={Boolean(activeQrScannerStorePhone)}
        onClose={() => setActiveQrScannerStorePhone(null)}
        onScan={(decodedText) => {
          if (!activeQrScannerStorePhone) return;
          updateQrField(activeQrScannerStorePhone, {
            scannedPayload: decodedText,
            reference: decodedText.slice(0, 48),
            confirmed: true,
          });
          setActiveQrScannerStorePhone(null);
        }}
      />

      {/* Hidden 80mm Printable Customer Order Receipt */}
      {printingCustomerOrder && (
        <div
          id="online-customer-receipt-print"
          className="hidden print:block bg-white text-black p-2"
        >
          <div className="text-center border-b border-black pb-1.5 mb-1.5">
            <div className="font-bold text-sm">
              {isSi
                ? printingCustomerOrder.storeName
                : sanitizeToEnglish(printingCustomerOrder.storeName, printingCustomerOrder.storeName)}
            </div>
            <div className="text-[11px] font-mono">
              {isSi ? 'දුරකථන:' : 'TP:'} {printingCustomerOrder.storePhoneDisplay || printingCustomerOrder.storePhone}
            </div>
            <div className="text-[11px] font-bold mt-0.5">
              {isSi ? 'Online ඇණවුම් රිසිට්පත' : 'ONLINE ORDER RECEIPT'}
            </div>
          </div>
          <div className="text-[11px] space-y-0.5 border-b border-dashed border-black pb-1.5 mb-1.5">
            <div className="flex justify-between">
              <span>{isSi ? 'ඇණවුම් අංකය:' : 'Order No:'}</span>
              <span className="font-mono font-bold">{printingCustomerOrder.orderNumber}</span>
            </div>
            <div className="flex justify-between">
              <span>{isSi ? 'දිනය:' : 'Date:'}</span>
              <span>
                {printingCustomerOrder.date} {printingCustomerOrder.time}
              </span>
            </div>
            <div>
              {isSi ? 'පාරිභෝගිකයා:' : 'Customer:'}{' '}
              {isSi
                ? printingCustomerOrder.customerName
                : sanitizeToEnglish(printingCustomerOrder.customerName, printingCustomerOrder.customerName)}
            </div>
            <div>
              {isSi ? 'දුරකථන:' : 'Phone:'} {printingCustomerOrder.customerPhone}
            </div>
            {printingCustomerOrder.customerAddress && (
              <div>
                {isSi ? 'ලිපිනය:' : 'Address:'}{' '}
                {isSi
                  ? printingCustomerOrder.customerAddress
                  : sanitizeToEnglish(printingCustomerOrder.customerAddress, printingCustomerOrder.customerAddress)}
              </div>
            )}
          </div>
          <div className="space-y-1 border-b border-black pb-1.5 mb-1.5 text-[11px]">
            {printingCustomerOrder.items.map((it, i) => {
              const itemName = getLocalizedItemName(
                it,
                language,
                isSi ? `භාණ්ඩය #${i + 1}` : `ITEM #${i + 1}`
              );
              return (
                <div key={i}>
                  <div className="font-semibold">
                    {i + 1}. {itemName}
                  </div>
                  <div className="flex justify-between font-mono">
                    <span>
                      {it.quantity} {it.unit} x {formatLKR(it.unitPrice)}
                    </span>
                    <span className="font-bold">
                      {cur} {formatLKR(it.lineTotal)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {(printingCustomerOrder.deliveryFee || 0) > 0 && (
            <div className="space-y-0.5 text-[11px] border-b border-dashed border-black pb-1 mb-1">
              <div className="flex justify-between">
                <span>{isSi ? 'භාණ්ඩ එකතුව:' : 'Items Subtotal:'}</span>
                <span className="font-mono">
                  {cur}{' '}
                  {formatLKR(
                    printingCustomerOrder.itemsSubtotal ??
                      Math.max(0, printingCustomerOrder.totalAmount - (printingCustomerOrder.deliveryFee || 0))
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span>
                  {isSi ? 'ප්‍රවාහන ගාස්තුව' : 'Delivery'} (
                  {getDeliveryVehicleLabel(printingCustomerOrder.deliveryVehicle, language)}
                  {printingCustomerOrder.deliveryVehicle === 'courier' && printingCustomerOrder.deliveryWeightKg
                    ? ` ${printingCustomerOrder.deliveryWeightKg}kg`
                    : printingCustomerOrder.deliveryDistanceKm
                    ? ` ${printingCustomerOrder.deliveryDistanceKm}km`
                    : ''}
                  ):
                </span>
                <span className="font-mono">
                  {cur} {formatLKR(printingCustomerOrder.deliveryFee || 0)}
                </span>
              </div>
            </div>
          )}
          <div className="flex justify-between font-bold text-sm border-b border-dashed border-black pb-1 mb-1">
            <span>{isSi ? 'මුළු එකතුව:' : 'TOTAL:'}</span>
            <span className="font-mono">
              {cur} {formatLKR(printingCustomerOrder.totalAmount)}
            </span>
          </div>
          <div className="text-[11px] space-y-0.5">
            <div>
              {isSi ? 'ගෙවීම් ක්‍රමය:' : 'Payment:'}{' '}
              {formatOnlinePaymentMethodLabel(
                printingCustomerOrder.paymentMethod,
                printingCustomerOrder.cardBrand,
                printingCustomerOrder.cardLast4
              )}
            </div>
            <div>
              {isSi ? 'තත්ත්වය:' : 'Status:'}{' '}
              <strong>
                {isSi
                  ? printingCustomerOrder.paymentStatus === 'paid'
                    ? 'ගෙවා ඇත'
                    : 'භාණ්ඩ ලැබුණු පසු ගෙවීම'
                  : printingCustomerOrder.paymentStatus === 'paid'
                  ? 'PAID'
                  : 'PAY ON DELIVERY'}
              </strong>
            </div>
            {printingCustomerOrder.paymentReference && (
              <div className="font-mono">
                {isSi ? 'යොමුව:' : 'Ref:'} {printingCustomerOrder.paymentReference}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
