import { Item, Bill, StoreSettings, CreditCustomer, CreditSettlement, Employee, Supplier, OnlineOrder, OnlineOrderStatus } from '../types';
import {
  loadItems,
  loadBills,
  loadStoreSettings,
  loadCustomers,
  loadCreditSettlements,
  loadSuppliers,
  loadEmployees,
  saveItems,
  saveBills,
  appendBill,
  saveCustomers,
  saveCreditSettlements,
  saveSuppliers,
  saveEmployees,
  saveStoreSettings,
  getActiveStorePhone,
  getEffectiveStorePhone,
  registerStorageChangeSync,
  getDeletedBillIds,
  recordDeletedBillId,
  unrecordDeletedBillId,
  getDeletedItemIds,
  recordDeletedItemId,
  unrecordDeletedItemId,
  cleanPhoneDigits,
  withSuppressedStorageSync,
  hasLettersInBarcode,
  isTestBill,
  isTestItem,
  sanitizeConcatenatedBarcode,
  PRIMARY_STORE_PHONE,
  SHARED_STORE_PHONE,
  loadDeletedBills,
  saveDeletedBills,
  loadPayrolls,
  savePayrolls,
  loadExpenses,
  saveExpenses,
  loadBankTransactions,
  saveBankTransactions,
  loadCustomBanks,
  saveCustomBanks,
  loadSupplierPayments,
  saveSupplierPayments,
  loadOnlineOrders,
  saveOnlineOrders,
  getPendingStoreRegistrations,
  clearPendingStoreRegistration,
  getPendingPasswordSyncs,
  clearPendingPasswordSync,
  saveLocalRegisteredAccount,
  hasSahanyaSettingsLeak,
  sanitizeNonPrimaryStoreSettings,
  stripLeakedSahanyaItems,
  isItemBelongingToStore,
  getCrossStoreLeakedItemSignatures,
  getItemExactSignature,
  isGenericStorePlaceholder,
  isForeignBrandingForStore,
} from './storage';
import { getDeviceId, getSessionInstanceId } from './deviceHelper';
import {
  applyServerPasswordHashToLocal,
  markPasswordPendingSync,
  setStoreLoginUsername,
  getCredentialAuthToken,
  getMasterCredentialAuthToken,
} from './security';
import { pickNewerDeliveryRates } from './deliveryRates';
import { isOfflineStandaloneMode } from './offlineMode';

function filterCrossStoreLocalLeaks(localItems: Item[], serverItems: any[], phone: string): Item[] {
  if (!Array.isArray(localItems) || localItems.length === 0) return [];
  const otherStores = getCrossStoreLeakedItemSignatures(phone);
  if (otherStores.ids.size === 0 && otherStores.sigs.size === 0) return localItems;
  const serverIds = new Set<string>();
  const serverBarcodes = new Set<string>();
  (Array.isArray(serverItems) ? serverItems : []).forEach((it: any) => {
    if (!it) return;
    if (it.id) serverIds.add(String(it.id));
    const bc = String(it.barcode || '').trim().toLowerCase();
    if (bc) serverBarcodes.add(bc);
  });
  return localItems.filter((it) => {
    if (!it) return false;
    const idStr = String(it.id || '').trim();
    const bcStr = String(it.barcode || '').trim().toLowerCase();
    // Always preserve items confirmed to exist on the server for THIS store
    if ((idStr && serverIds.has(idStr)) || (bcStr && serverBarcodes.has(bcStr))) return true;
    // Drop local-only items that match another store's local partition ID or exact signature
    if (idStr && otherStores.ids.has(idStr)) return false;
    const sig = getItemExactSignature(it);
    if (sig && otherStores.sigs.has(sig)) return false;
    return true;
  });
}

function applyUpdatedItemsDeltaLocally(updatedItems: Item[], phone: string): Item[] | null {
  if (!Array.isArray(updatedItems) || updatedItems.length === 0) return null;
  const effectivePhone = getEffectiveStorePhone(phone);
  const deltaById = new Map<string, Item>();
  updatedItems.forEach((it) => {
    if (it && it.id && isItemBelongingToStore(it, effectivePhone)) deltaById.set(it.id, it);
  });
  if (deltaById.size === 0) return null;

  const currentItems = loadItems(effectivePhone);
  let anyChanged = false;
  const nextItems = currentItems.map((it) => {
    const patch = it && it.id ? deltaById.get(it.id) : undefined;
    if (!patch) return it;
    if (
      it.stockQuantity === patch.stockQuantity &&
      it.updatedAt === patch.updatedAt
    ) {
      return it;
    }
    anyChanged = true;
    return { ...it, ...patch, storePhone: effectivePhone };
  });
  if (!anyChanged) return null;
  saveItems(nextItems, effectivePhone);
  return nextItems;
}

function mergeLocalAndServerById<T extends { id?: string }>(localArr: T[], serverArr: any[]): T[] {
  const map = new Map<string, T>();
  (Array.isArray(localArr) ? localArr : []).forEach((item) => {
    if (item && item.id) map.set(item.id, item);
  });
  (Array.isArray(serverArr) ? serverArr : []).forEach((item: any) => {
    if (item && item.id) map.set(item.id, { ...map.get(item.id), ...item });
  });
  return Array.from(map.values());
}

function isUninitializedServerSettings(s: any): boolean {
  if (!s) return true;
  const hasAuth = Boolean(s.ownerName || s.loginUsername || s.passwordHash || s.storePassword || s.adminPin);
  const isPlaceholderName = !s.storeName || s.storeName === 'මගේ වෙළඳසැල';
  return !hasAuth && isPlaceholderName && !s.logoUrl;
}

function mergeStoreSettingsSafely(localSettings: StoreSettings, incomingSettings: any, phone?: string): StoreSettings {
  const effPhone = cleanPhoneDigits(phone || '');
  const isNonMaster = Boolean(effPhone && effPhone !== SHARED_STORE_PHONE);
  const safeLocal = isNonMaster
    ? sanitizeNonPrimaryStoreSettings(localSettings, effPhone).settings
    : localSettings;
  if (!incomingSettings) return safeLocal;
  const safeIncoming = isNonMaster
    ? sanitizeNonPrimaryStoreSettings(incomingSettings, effPhone).settings
    : incomingSettings;

  const localHasRealIdentity = Boolean(
    safeLocal.ownerName ||
      safeLocal.loginUsername ||
      safeLocal.passwordHash ||
      safeLocal.storePassword ||
      (safeLocal.storeName && safeLocal.storeName !== 'මගේ වෙළඳසැල')
  );
  if (localHasRealIdentity && isUninitializedServerSettings(safeIncoming)) {
    return safeLocal;
  }
  const merged: StoreSettings = {
    ...safeLocal,
    ...safeIncoming,
  };
  // Preserve non-empty auth/identity/logo fields if incoming dropped them
  if (!merged.ownerName && safeLocal.ownerName) merged.ownerName = safeLocal.ownerName;
  if (!merged.loginUsername && safeLocal.loginUsername) merged.loginUsername = safeLocal.loginUsername;
  if (!merged.passwordHash && safeLocal.passwordHash) merged.passwordHash = safeLocal.passwordHash;
  if (!merged.storePassword && safeLocal.storePassword) merged.storePassword = safeLocal.storePassword;
  if (!merged.adminPin && safeLocal.adminPin) merged.adminPin = safeLocal.adminPin;
  if (
    !merged.logoUrl &&
    safeLocal.logoUrl &&
    safeLocal.logoUrl !== '/sahanya_logo.png' &&
    safeLocal.logoUrl !== '/odmart_logo.svg' &&
    safeLocal.logoUrl !== '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' &&
    safeIncoming.logoUrl === undefined
  ) {
    merged.logoUrl = safeLocal.logoUrl;
  }
  if ((!merged.storeName || merged.storeName === 'මගේ වෙළඳසැල') && safeLocal.storeName && safeLocal.storeName !== 'මගේ වෙළඳසැල') {
    merged.storeName = safeLocal.storeName;
  }
  if ((!merged.storeNameSinhala || merged.storeNameSinhala === 'මගේ වෙළඳසැල') && safeLocal.storeNameSinhala && safeLocal.storeNameSinhala !== 'මගේ වෙළඳසැල') {
    merged.storeNameSinhala = safeLocal.storeNameSinhala;
  }
  if (effPhone === '0761402409') {
    if (!merged.storeName || merged.storeName === 'මගේ වෙළඳසැල' || merged.storeName === 'SAHANYA COOL HOUSE') {
      merged.storeName = 'OD MART';
    }
    if (!merged.storeNameSinhala || merged.storeNameSinhala === 'මගේ වෙළඳසැල' || merged.storeNameSinhala === 'සහන්‍යා කූල් හවුස්') {
      merged.storeNameSinhala = 'OD MART';
    }
    if (!merged.logoUrl || merged.logoUrl === '/sahanya_logo.png' || merged.logoUrl === '/odmart_logo.svg') {
      merged.logoUrl = '/assets/aistudio/image_10ea051__1__2926d5ad.jpg';
    }
  }

  // Respect newer password change across Admin resets / device updates using passwordUpdatedAt
  const localPwdTs = safeLocal.passwordUpdatedAt ? new Date(safeLocal.passwordUpdatedAt).getTime() : 0;
  const incomingPwdTs = safeIncoming.passwordUpdatedAt ? new Date(safeIncoming.passwordUpdatedAt).getTime() : 0;
  const incomingPwd = String(safeIncoming.passwordHash || safeIncoming.storePassword || safeIncoming.adminPin || '').trim();
  const localPwd = String(safeLocal.passwordHash || safeLocal.storePassword || safeLocal.adminPin || '').trim();

  if (safeLocal.passwordCustomChanged || safeIncoming.passwordCustomChanged) {
    merged.passwordCustomChanged = true;
  }

  if (localPwdTs > incomingPwdTs && localPwd) {
    merged.passwordHash = safeLocal.passwordHash;
    merged.storePassword = safeLocal.storePassword;
    merged.adminPin = safeLocal.adminPin;
    merged.passwordUpdatedAt = safeLocal.passwordUpdatedAt;
  } else if (incomingPwd && (incomingPwdTs > 0 || !localPwd)) {
    merged.passwordHash = safeIncoming.passwordHash || incomingPwd;
    merged.storePassword = safeIncoming.storePassword || incomingPwd;
    merged.adminPin = safeIncoming.adminPin || incomingPwd;
    merged.passwordUpdatedAt = safeIncoming.passwordUpdatedAt || safeLocal.passwordUpdatedAt;
    if (effPhone && (safeIncoming.passwordCustomChanged || effPhone !== PRIMARY_STORE_PHONE)) {
      applyServerPasswordHashToLocal(effPhone, incomingPwd, safeIncoming.passwordUpdatedAt);
    }
  }

  const localUserTs = safeLocal.usernameUpdatedAt ? new Date(safeLocal.usernameUpdatedAt).getTime() : 0;
  const incomingUserTs = safeIncoming.usernameUpdatedAt ? new Date(safeIncoming.usernameUpdatedAt).getTime() : 0;
  const pickValidUsername = (raw?: string) => {
    const t = String(raw || '').trim();
    if (!t || isGenericStorePlaceholder(t) || (effPhone && isForeignBrandingForStore(effPhone, t))) return '';
    return t;
  };
  const localUser = pickValidUsername(safeLocal.loginUsername || safeLocal.ownerName);
  const incomingUser = pickValidUsername(safeIncoming.loginUsername || safeIncoming.ownerName);

  if (localUserTs > 0 && (incomingUserTs === 0 || localUserTs > incomingUserTs) && localUser) {
    merged.loginUsername = localUser;
    merged.ownerName = pickValidUsername(safeLocal.ownerName) || localUser;
    merged.usernameUpdatedAt = safeLocal.usernameUpdatedAt;
  } else if (incomingUser && (incomingUserTs > localUserTs || !localUser)) {
    merged.loginUsername = incomingUser;
    merged.ownerName = pickValidUsername(safeIncoming.ownerName) || incomingUser;
    merged.usernameUpdatedAt = safeIncoming.usernameUpdatedAt || safeLocal.usernameUpdatedAt;
    if (effPhone && effPhone !== SHARED_STORE_PHONE) {
      setStoreLoginUsername(incomingUser, effPhone, incomingUserTs > localUserTs);
      const resolvedStoreLabel =
        pickValidUsername(merged.storeNameSinhala) ||
        pickValidUsername(merged.storeName) ||
        incomingUser;
      saveLocalRegisteredAccount({
        storePhone: effPhone,
        ownerName: incomingUser,
        storeName: resolvedStoreLabel,
        displayPhone: merged.displayPhone || '',
        createdAt: new Date().toISOString(),
      });
    }
  }

  const localOnlineTs = safeLocal.onlineStoreUpdatedAt ? new Date(safeLocal.onlineStoreUpdatedAt).getTime() : 0;
  const incomingOnlineTs = safeIncoming.onlineStoreUpdatedAt ? new Date(safeIncoming.onlineStoreUpdatedAt).getTime() : 0;
  if (localOnlineTs > 0 && (incomingOnlineTs === 0 || localOnlineTs > incomingOnlineTs)) {
    merged.enableOnlineStore = safeLocal.enableOnlineStore;
    merged.onlineStoreUpdatedAt = safeLocal.onlineStoreUpdatedAt;
  } else if (typeof safeIncoming.enableOnlineStore === 'boolean') {
    merged.enableOnlineStore = safeIncoming.enableOnlineStore;
    merged.onlineStoreUpdatedAt = safeIncoming.onlineStoreUpdatedAt || safeLocal.onlineStoreUpdatedAt;
  } else if (typeof safeLocal.enableOnlineStore === 'boolean') {
    merged.enableOnlineStore = safeLocal.enableOnlineStore;
    merged.onlineStoreUpdatedAt = safeLocal.onlineStoreUpdatedAt;
  }

  const localWsTs = safeLocal.wholesaleTabUpdatedAt ? new Date(safeLocal.wholesaleTabUpdatedAt).getTime() : 0;
  const incomingWsTs = safeIncoming.wholesaleTabUpdatedAt ? new Date(safeIncoming.wholesaleTabUpdatedAt).getTime() : 0;
  if (localWsTs > 0 && (incomingWsTs === 0 || localWsTs > incomingWsTs)) {
    merged.enableWholesaleTab = Boolean(safeLocal.enableWholesaleTab);
    merged.wholesaleTabUpdatedAt = safeLocal.wholesaleTabUpdatedAt;
  } else if (typeof safeIncoming.enableWholesaleTab === 'boolean') {
    merged.enableWholesaleTab = safeIncoming.enableWholesaleTab;
    merged.wholesaleTabUpdatedAt = safeIncoming.wholesaleTabUpdatedAt || safeLocal.wholesaleTabUpdatedAt;
  } else if (typeof safeLocal.enableWholesaleTab === 'boolean') {
    merged.enableWholesaleTab = safeLocal.enableWholesaleTab;
    merged.wholesaleTabUpdatedAt = safeLocal.wholesaleTabUpdatedAt;
  }

  const pickedDeliveryRates = pickNewerDeliveryRates(safeLocal.deliveryRates, safeIncoming.deliveryRates);
  if (pickedDeliveryRates) {
    merged.deliveryRates = pickedDeliveryRates;
  }

  // Non-destructive merge for bank & QR details: never let stale empty strings wipe out saved bank info
  const localBankTs = safeLocal.bankDetailsUpdatedAt ? new Date(safeLocal.bankDetailsUpdatedAt).getTime() : 0;
  const incomingBankTs = safeIncoming.bankDetailsUpdatedAt ? new Date(safeIncoming.bankDetailsUpdatedAt).getTime() : 0;
  const bankFields: Array<'bankName' | 'bankBranch' | 'bankAccountNumber' | 'bankAccountName' | 'paymentQrUrl'> = [
    'bankName',
    'bankBranch',
    'bankAccountNumber',
    'bankAccountName',
    'paymentQrUrl',
  ];
  for (const field of bankFields) {
    const locVal = String((safeLocal as any)[field] || '').trim();
    const incVal = String((safeIncoming as any)[field] || '').trim();
    if (localBankTs > incomingBankTs && locVal) {
      (merged as any)[field] = locVal;
    } else if (incomingBankTs > localBankTs && incVal) {
      (merged as any)[field] = incVal;
    } else if (localBankTs > 0 && incomingBankTs === 0) {
      (merged as any)[field] = locVal || incVal;
    } else if (incomingBankTs > 0 && localBankTs === 0) {
      (merged as any)[field] = incVal || locVal;
    } else {
      (merged as any)[field] = incVal || locVal;
    }
  }
  if (localBankTs > incomingBankTs && safeLocal.bankDetailsUpdatedAt) {
    merged.bankDetailsUpdatedAt = safeLocal.bankDetailsUpdatedAt;
  } else if (safeIncoming.bankDetailsUpdatedAt || safeLocal.bankDetailsUpdatedAt) {
    merged.bankDetailsUpdatedAt = safeIncoming.bankDetailsUpdatedAt || safeLocal.bankDetailsUpdatedAt;
  }

  // Non-destructive merge for store address & institutional details: once saved, never overwrite with empty/stale/placeholder values
  const localDetailsTs = safeLocal.storeDetailsUpdatedAt ? new Date(safeLocal.storeDetailsUpdatedAt).getTime() : 0;
  const incomingDetailsTs = safeIncoming.storeDetailsUpdatedAt ? new Date(safeIncoming.storeDetailsUpdatedAt).getTime() : 0;
  const isLeakedDeniyayaAddr = (val: string) => {
    if (!val || effPhone === PRIMARY_STORE_PHONE || effPhone === SHARED_STORE_PHONE) return false;
    const low = val.toLowerCase();
    return low.includes('main street, deniyaya') || low.includes('ප්‍රධාන වීදිය, දෙනියාය');
  };
  const isLeakedDeniyayaCity = (val: string) =>
    Boolean(val && effPhone !== PRIMARY_STORE_PHONE && effPhone !== SHARED_STORE_PHONE && val.toUpperCase() === 'DENIYAYA');
  const detailFields: Array<'address' | 'city' | 'displayPhone' | 'whatsapp' | 'tagline' | 'receiptFooter'> = [
    'address',
    'city',
    'displayPhone',
    'whatsapp',
    'tagline',
    'receiptFooter',
  ];
  for (const field of detailFields) {
    const rawLoc = String((safeLocal as any)[field] || '').trim();
    const rawInc = String((safeIncoming as any)[field] || '').trim();
    const locVal =
      field === 'address' && isLeakedDeniyayaAddr(rawLoc)
        ? ''
        : field === 'city' && isLeakedDeniyayaCity(rawLoc)
        ? ''
        : rawLoc;
    const incVal =
      field === 'address' && isLeakedDeniyayaAddr(rawInc)
        ? ''
        : field === 'city' && isLeakedDeniyayaCity(rawInc)
        ? ''
        : rawInc;
    if (localDetailsTs > incomingDetailsTs && locVal) {
      (merged as any)[field] = locVal;
    } else if (incomingDetailsTs > localDetailsTs && incVal) {
      (merged as any)[field] = incVal;
    } else if (locVal && !incVal) {
      (merged as any)[field] = locVal;
    } else if (incVal && !locVal) {
      (merged as any)[field] = incVal;
    } else if (locVal && incVal) {
      (merged as any)[field] = incomingDetailsTs > localDetailsTs ? incVal : locVal;
    }
  }
  const pickProtectedStoreName = (field: 'storeName' | 'storeNameSinhala') => {
    const rawLoc = String((safeLocal as any)[field] || '').trim();
    const rawInc = String((safeIncoming as any)[field] || '').trim();
    const locValid = rawLoc && !isGenericStorePlaceholder(rawLoc) && !(effPhone && isForeignBrandingForStore(effPhone, rawLoc));
    const incValid = rawInc && !isGenericStorePlaceholder(rawInc) && !(effPhone && isForeignBrandingForStore(effPhone, rawInc));
    if (locValid && !incValid) (merged as any)[field] = rawLoc;
    else if (locValid && incValid) (merged as any)[field] = incomingDetailsTs > localDetailsTs ? rawInc : rawLoc;
  };
  pickProtectedStoreName('storeName');
  pickProtectedStoreName('storeNameSinhala');
  if (localDetailsTs > incomingDetailsTs && safeLocal.storeDetailsUpdatedAt) {
    merged.storeDetailsUpdatedAt = safeLocal.storeDetailsUpdatedAt;
  } else if (safeIncoming.storeDetailsUpdatedAt || safeLocal.storeDetailsUpdatedAt) {
    merged.storeDetailsUpdatedAt = safeIncoming.storeDetailsUpdatedAt || safeLocal.storeDetailsUpdatedAt;
  }

  return isNonMaster ? sanitizeNonPrimaryStoreSettings(merged, effPhone).settings : merged;
}

export async function flushPendingStoreRegistrations(): Promise<void> {
  if (isOfflineStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const pending = getPendingStoreRegistrations();
  if (!pending.length) return;
  for (const reg of pending) {
    try {
      const res = await fetch('/api/sync/register-store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reg),
      });
      if (res.ok || res.status === 409) {
        clearPendingStoreRegistration(reg.preferredStoreId);
      }
    } catch {
      // Keep queued if still unreachable
    }
  }
}

export async function flushPendingPasswordSyncs(): Promise<void> {
  if (isOfflineStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const pending = getPendingPasswordSyncs();
  if (!pending.length) return;
  for (const item of pending) {
    const masterTok = getMasterCredentialAuthToken();
    const storeTok = getCredentialAuthToken(item.phone);
    const token = masterTok || storeTok;
    if (!token) {
      // Drop unauthenticated legacy queue entries so stale browser state never overwrites credentials
      clearPendingPasswordSync(item.phone);
      continue;
    }
    try {
      const res = await fetch('/api/sync/set-phone-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phone: item.phone,
          authScope: masterTok ? 'master_directory' : 'store_settings',
          ...(item.password ? { password: item.password } : {}),
          ...(item.loginUsername ? { loginUsername: item.loginUsername } : {}),
          ...(item.ownerName ? { ownerName: item.ownerName } : {}),
          ...(item.storeName ? { storeName: item.storeName } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        if (data.passwordHash) {
          applyServerPasswordHashToLocal(item.phone, data.passwordHash, data.passwordUpdatedAt || item.updatedAt);
        }
        markPasswordPendingSync(item.phone, false);
        clearPendingPasswordSync(item.phone);
      } else if (res.status >= 400 && res.status < 500) {
        clearPendingPasswordSync(item.phone);
      }
    } catch {
      // Keep queued if still unreachable
    }
  }
}

export interface SyncStatus {
  isSyncing: boolean;
  lastSyncedAt: string | null;
  serverOnline: boolean;
  error: string | null;
}

let currentSyncStatus: SyncStatus = {
  isSyncing: false,
  lastSyncedAt: null,
  serverOnline: true,
  error: null,
};

let isApplyingServerUpdate = false;
let syncDebounceTimer: any = null;
let activeEventSource: EventSource | null = null;
const inFlightSyncPromisesByPhone = new Map<string, Promise<any>>();
const pendingResyncPhones = new Set<string>();
const lastProcessedSseTimestampByPhone = new Map<string, number>();

const HANDLED_ONLINE_ORDER_IDS_KEY = 'sahanya_handled_online_order_ids_v1';
const PENDING_ORDER_STATUS_QUEUE_KEY = 'sahanya_pending_order_status_queue_v1';

interface PendingOrderStatusUpdate {
  phone: string;
  orderId: string;
  status?: OnlineOrderStatus;
  convertedBillId?: string;
  markPrinted?: boolean;
  billPrintedAt?: string;
  completedBill?: Bill;
  deviceId: string;
  sessionId: string;
  updatedAt: string;
}

function getHandledOrderIdsSet(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set<string>();
    const raw = localStorage.getItem(HANDLED_ONLINE_ORDER_IDS_KEY);
    if (!raw) return new Set<string>();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set<string>(parsed.filter((x) => typeof x === 'string')) : new Set<string>();
  } catch {
    return new Set<string>();
  }
}

export function isOrderHandledLocally(orderId?: string): boolean {
  if (!orderId) return false;
  return getHandledOrderIdsSet().has(orderId);
}

export function markOrderHandledLocally(orderId?: string): void {
  if (!orderId) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const set = getHandledOrderIdsSet();
    if (set.has(orderId)) return;
    set.add(orderId);
    const trimmed = Array.from(set).slice(-600);
    localStorage.setItem(HANDLED_ONLINE_ORDER_IDS_KEY, JSON.stringify(trimmed));
  } catch {}
}

function loadPendingOrderStatusQueue(): PendingOrderStatusUpdate[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PENDING_ORDER_STATUS_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingOrderStatusQueue(queue: PendingOrderStatusUpdate[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PENDING_ORDER_STATUS_QUEUE_KEY, JSON.stringify(queue.slice(-200)));
  } catch {}
}

function getOrderStatusRank(status?: OnlineOrderStatus | string): number {
  if (status === 'completed' || status === 'cancelled') return 2;
  if (status === 'confirmed') return 1;
  return 0;
}

function enqueuePendingOrderStatusUpdate(entry: PendingOrderStatusUpdate): void {
  const queue = loadPendingOrderStatusQueue();
  const idx = queue.findIndex(
    (q) => q && q.orderId === entry.orderId && cleanPhoneDigits(q.phone) === cleanPhoneDigits(entry.phone)
  );
  if (idx >= 0) {
    const prev = queue[idx];
    const prevRank = getOrderStatusRank(prev.status);
    const nextRank = getOrderStatusRank(entry.status);
    queue[idx] = {
      ...prev,
      ...entry,
      status: nextRank >= prevRank ? entry.status || prev.status : prev.status,
      markPrinted: Boolean(prev.markPrinted || entry.markPrinted),
      billPrintedAt: entry.billPrintedAt || prev.billPrintedAt,
      convertedBillId: entry.convertedBillId || prev.convertedBillId,
      completedBill: entry.completedBill || prev.completedBill,
    };
  } else {
    queue.push(entry);
  }
  savePendingOrderStatusQueue(queue);
}

function removePendingOrderStatusUpdate(phone: string, orderId: string): void {
  const cleanP = cleanPhoneDigits(phone);
  const queue = loadPendingOrderStatusQueue();
  const next = queue.filter((q) => !(q && q.orderId === orderId && cleanPhoneDigits(q.phone) === cleanP));
  if (next.length !== queue.length) {
    savePendingOrderStatusQueue(next);
  }
}

export function mergeAndSaveIncomingOrders(
  incomingOrders: OnlineOrder[],
  targetPhone?: string,
  options?: { notifyOnNewPending?: boolean; forceSave?: boolean }
): { orders: OnlineOrder[]; newPendingOrders: OnlineOrder[]; changed: boolean } {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const effectivePhone = getEffectiveStorePhone(phone);
  const existing = loadOnlineOrders(phone);
  const handledSet = getHandledOrderIdsSet();
  const prevMap = new Map<string, OnlineOrder>();
  existing.forEach((o) => {
    if (o && o.id) {
      prevMap.set(o.id, o);
      if (o.status !== 'pending') handledSet.add(o.id);
    }
  });

  const mergedMap = new Map<string, OnlineOrder>();
  existing.forEach((o) => {
    if (o && o.id) mergedMap.set(o.id, o);
  });

  let newlyHandledIds = false;
  (Array.isArray(incomingOrders) ? incomingOrders : []).forEach((inc) => {
    if (!inc || !inc.id) return;
    if (inc.status !== 'pending' && !handledSet.has(inc.id)) {
      handledSet.add(inc.id);
      newlyHandledIds = true;
    }
    const prev = mergedMap.get(inc.id);
    if (!prev) {
      mergedMap.set(inc.id, inc);
      return;
    }
    const prevRank = getOrderStatusRank(prev.status);
    const incRank = getOrderStatusRank(inc.status);
    const prevTs = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
    const incTs = inc.updatedAt ? new Date(inc.updatedAt).getTime() : 0;

    // Never allow a lower-rank local or incoming status (e.g. stale 'pending') to revert a progressed status ('confirmed'/'completed'/'cancelled').
    if (prevRank > incRank || (prevRank === incRank && prevTs > 0 && incTs > 0 && prevTs > incTs && prev.status !== inc.status)) {
      return;
    }
    mergedMap.set(inc.id, {
      ...prev,
      ...inc,
      confirmedByDeviceId: inc.confirmedByDeviceId || prev.confirmedByDeviceId,
      confirmedBySessionId: inc.confirmedBySessionId || prev.confirmedBySessionId,
      billPrintedAt: inc.billPrintedAt || prev.billPrintedAt,
      convertedBillId: inc.convertedBillId || prev.convertedBillId,
    });
  });

  if (newlyHandledIds) {
    try {
      localStorage.setItem(HANDLED_ONLINE_ORDER_IDS_KEY, JSON.stringify(Array.from(handledSet).slice(-600)));
    } catch {}
  }

  const merged = Array.from(mergedMap.values()).sort((a: OnlineOrder, b: OnlineOrder) => {
    const ta = new Date(a?.createdAt || a?.date || 0).getTime();
    const tb = new Date(b?.createdAt || b?.date || 0).getTime();
    return tb - ta;
  });

  const newPendingOrders = merged.filter(
    (o) => o && o.id && o.status === 'pending' && !prevMap.has(o.id) && !handledSet.has(o.id)
  );

  const changed =
    Boolean(options?.forceSave) ||
    merged.length !== existing.length ||
    merged.some((o) => {
      const prev = prevMap.get(o.id);
      return (
        !prev ||
        prev.status !== o.status ||
        prev.updatedAt !== o.updatedAt ||
        prev.confirmedByDeviceId !== o.confirmedByDeviceId ||
        prev.confirmedBySessionId !== o.confirmedBySessionId ||
        prev.billPrintedAt !== o.billPrintedAt
      );
    });

  if (changed) {
    withSuppressedStorageSync(() => {
      // saveOnlineOrders already dispatches 'sahanya_online_orders_updated'
      saveOnlineOrders(merged, phone);
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('sahanya_data_synced', {
          detail: { orders: merged, phone, immediate: true },
        })
      );
    }
  }

  if (
    typeof window !== 'undefined' &&
    options?.notifyOnNewPending !== false &&
    newPendingOrders.length > 0
  ) {
    window.dispatchEvent(
      new CustomEvent('sahanya_new_online_order_arrived', {
        detail: {
          order: newPendingOrders[0],
          newOrders: newPendingOrders,
          orders: merged,
          phone: effectivePhone,
        },
      })
    );
  }

  return { orders: merged, newPendingOrders, changed };
}

// Hook up automatic push on any local database write (user edits items, issues bills locally)
registerStorageChangeSync(() => {
  triggerSyncToServer(400);
});

type SyncListener = (status: SyncStatus) => void;
const listeners = new Set<SyncListener>();

export function subscribeSyncStatus(listener: SyncListener): () => void {
  listeners.add(listener);
  listener(currentSyncStatus);
  return () => {
    listeners.delete(listener);
  };
}

function updateStatus(updates: Partial<SyncStatus>) {
  currentSyncStatus = { ...currentSyncStatus, ...updates };
  listeners.forEach((fn) => fn(currentSyncStatus));
}

/**
 * Triggers background sync to server when local changes are made (stock, items, bills)
 * Debounced to prevent flood during rapid scanning or typing
 */
export function triggerSyncToServer(delayMs: number = 400, phoneOverride?: string) {
  if (isApplyingServerUpdate) return;
  const targetPhone = phoneOverride || getActiveStorePhone();
  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    if (!isApplyingServerUpdate) {
      syncWithServer(targetPhone).catch(() => {});
    }
  }, delayMs);
}

/**
 * Connects to the real-time Server-Sent Events (SSE) stream
 * Allows instant cross-device updates across PCs and phones logged in with the same store phone
 */
export function connectRealtimeSync(phoneOverride?: string): () => void {
  const phone = phoneOverride || getActiveStorePhone();
  const cleanPhone = cleanPhoneDigits(phone);

  if (activeEventSource) {
    try {
      activeEventSource.close();
    } catch {}
    activeEventSource = null;
  }

  if (!cleanPhone || typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }

  if (isOfflineStandaloneMode()) {
    updateStatus({ isSyncing: false, serverOnline: false, error: null });
    return () => {};
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    updateStatus({ serverOnline: false });
    return () => {};
  }

  const url = `/api/sync/stream?phone=${encodeURIComponent(cleanPhone)}`;
  const es = new EventSource(url);
  activeEventSource = es;

  es.onopen = () => {
    updateStatus({ serverOnline: true, error: null });
    pollLatestOnlineOrdersFromServer(cleanPhone).catch(() => {});
  };

  es.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (!payload || !payload.type) return;

      const activeEffectivePhone = getEffectiveStorePhone(cleanPhone);
      const payloadCleanPhone = cleanPhoneDigits(payload.phone);
      const payloadEffectivePhone = payloadCleanPhone ? getEffectiveStorePhone(payloadCleanPhone) : '';
      const orderDisplayMatch =
        (payload.type === 'order_created' || payload.type === 'order_updated') &&
        (cleanPhoneDigits(payload?.order?.storePhoneDisplay) === activeEffectivePhone ||
          cleanPhoneDigits(payload?.order?.storePhone) === activeEffectivePhone);

      // Strict store isolation: never ingest SSE snapshots from another phone (e.g. 0777535270 Sahanya into 0712897184)
      if (payloadEffectivePhone && activeEffectivePhone !== payloadEffectivePhone && !orderDisplayMatch) {
        return;
      }
      if (!payloadEffectivePhone && !orderDisplayMatch && payload.type === 'database_updated') {
        return;
      }

      // 1. Instant Bill Created Broadcast (< 2 KB) - 0-latency display across all devices
      if (payload.type === 'bill_created' && payload.bill) {
        const incomingBill = payload.bill;
        isApplyingServerUpdate = true;
        try {
          withSuppressedStorageSync(() => {
            unrecordDeletedBillId(incomingBill.id, cleanPhone);
            appendBill(incomingBill, cleanPhone);

            // Deduct stock locally for sold items so inventory counts match instantly
            if (Array.isArray(incomingBill.items) && incomingBill.items.length > 0) {
              const currentItems = loadItems(cleanPhone);
              const itemMap = new Map<string, Item>();
              currentItems.forEach((it) => {
                if (it && it.id) itemMap.set(it.id, it);
                const bc = (it.barcode || '').trim().toLowerCase();
                if (bc) itemMap.set(`bc:${bc}`, it);
              });

              incomingBill.items.forEach((ci: any) => {
                const itemKey = ci.item?.id;
                let targetItem = itemKey ? itemMap.get(itemKey) : undefined;
                if (!targetItem && ci.item?.barcode) {
                  const bc = String(ci.item.barcode).trim().toLowerCase();
                  targetItem = itemMap.get(`bc:${bc}`);
                }
                if (targetItem) {
                  const qtySold = Number(ci.quantity) || 0;
                  targetItem.stockQuantity = Math.max(
                    0,
                    Math.round(((Number(targetItem.stockQuantity) || 0) - qtySold) * 1000) / 1000
                  );
                }
              });
              saveItems(currentItems, cleanPhone);
            }
          });

          const updatedBills = loadBills(cleanPhone);
          const updatedItems = loadItems(cleanPhone);

          updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });

          window.dispatchEvent(
            new CustomEvent('sahanya_data_synced', {
              detail: { bills: updatedBills, items: updatedItems, phone: cleanPhone, immediate: true },
            })
          );
          window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
        } finally {
          setTimeout(() => {
            isApplyingServerUpdate = false;
          }, 100);
        }
        return;
      }

      // 2. Instant Bill Deleted Broadcast
      if (payload.type === 'bill_deleted') {
        isApplyingServerUpdate = true;
        try {
          withSuppressedStorageSync(() => {
            if (payload.clearAll) {
              saveBills([], cleanPhone);
            } else if (payload.billId) {
              recordDeletedBillId(payload.billId, cleanPhone);
              const currentBills = loadBills(cleanPhone).filter((b) => b && b.id !== payload.billId);
              saveBills(currentBills, cleanPhone);
            }
          });

          const updatedBills = loadBills(cleanPhone);
          window.dispatchEvent(
            new CustomEvent('sahanya_data_synced', {
              detail: { bills: updatedBills, phone: cleanPhone, immediate: true },
            })
          );
          window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
        } finally {
          setTimeout(() => {
            isApplyingServerUpdate = false;
          }, 100);
        }
        return;
      }

      // 3. Instant Bill Restored Broadcast
      if (payload.type === 'bill_restored') {
        isApplyingServerUpdate = true;
        try {
          withSuppressedStorageSync(() => {
            if (Array.isArray(payload.restoredBills)) {
              payload.restoredBills.forEach((b: any) => {
                if (b && b.id) {
                  unrecordDeletedBillId(b.id, cleanPhone);
                  appendBill(b, cleanPhone);
                }
              });
            }
          });

          const updatedBills = loadBills(cleanPhone);
          window.dispatchEvent(
            new CustomEvent('sahanya_data_synced', {
              detail: { bills: updatedBills, phone: cleanPhone, immediate: true },
            })
          );
          window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
        } finally {
          setTimeout(() => {
            isApplyingServerUpdate = false;
          }, 100);
        }
        return;
      }

      // 3b. Instant Online Order Created / Updated Broadcast (with optional compact updatedItems/bill sync)
      if ((payload.type === 'order_created' || payload.type === 'order_updated') && payload.order) {
        const incomingOrder = payload.order as OnlineOrder;
        isApplyingServerUpdate = true;
        try {
          let patchedItems: Item[] | null = null;
          withSuppressedStorageSync(() => {
            if (Array.isArray(payload.updatedItems) && payload.updatedItems.length > 0) {
              patchedItems = applyUpdatedItemsDeltaLocally(payload.updatedItems, cleanPhone);
            } else if (Array.isArray(payload.items) && payload.items.length > 0) {
              saveItems(payload.items, cleanPhone);
              patchedItems = payload.items;
            }
            if (payload.bill && payload.bill.id) {
              const existingBills = loadBills(cleanPhone);
              if (!existingBills.some((b) => b && b.id === payload.bill.id)) {
                appendBill(payload.bill, cleanPhone);
              }
            }
          });
          mergeAndSaveIncomingOrders([incomingOrder], cleanPhone, {
            notifyOnNewPending: payload.type === 'order_created' && incomingOrder.status === 'pending',
            forceSave: true,
          });
          if (patchedItems || payload.bill) {
            window.dispatchEvent(
              new CustomEvent('sahanya_data_synced', {
                detail: {
                  ...(patchedItems ? { items: patchedItems } : {}),
                  ...(payload.bill ? { bills: loadBills(cleanPhone) } : {}),
                  orders: loadOnlineOrders(cleanPhone),
                  phone: cleanPhone,
                  immediate: true,
                },
              })
            );
          }
          updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
        } finally {
          setTimeout(() => {
            isApplyingServerUpdate = false;
          }, 100);
        }
        return;
      }

      // 4. Full Database Update
      if (payload && payload.type === 'database_updated' && payload.data) {
        // Prevent reprocessing out-of-order timestamps per store
        const tsKey = getEffectiveStorePhone(cleanPhone);
        const prevTs = lastProcessedSseTimestampByPhone.get(tsKey) || 0;
        if (payload.timestamp && payload.timestamp < prevTs) {
          return;
        }
        lastProcessedSseTimestampByPhone.set(tsKey, payload.timestamp || Date.now());

        const { items, bills, customers, settlements, suppliers, employees, payrolls, expenses, bankTransactions, customBanks, supplierPayments, orders, settings, deletedBillIds, deletedItemIds, deletedBills } = payload.data;
        isApplyingServerUpdate = true;
        try {
          withSuppressedStorageSync(() => {
            if (Array.isArray(deletedBillIds)) {
              deletedBillIds.forEach((id: string) => recordDeletedBillId(id, cleanPhone));
            }
            if (Array.isArray(deletedItemIds)) {
              deletedItemIds.forEach((id: string) => recordDeletedItemId(id, undefined, cleanPhone));
            }
            if (Array.isArray(deletedBills)) {
              const localDel = loadDeletedBills(cleanPhone);
              const delMap = new Map<string, any>();
              localDel.forEach((b) => delMap.set(b.id, b));
              deletedBills.forEach((b: any) => {
                if (b && b.id) delMap.set(b.id, b);
              });
              saveDeletedBills(Array.from(delMap.values()), cleanPhone);
            }
            if (Array.isArray(items)) {
              // Server is authoritative for active items: Un-record any active item from local deletion registry!
              items.forEach((it: any) => {
                if (!it) return;
                if (it.id) unrecordDeletedItemId(it.id, it.barcode, cleanPhone);
                const bc = (it.barcode || '').trim().toLowerCase();
                if (bc) unrecordDeletedItemId(undefined, bc, cleanPhone);
              });

              const currentDeletedItems = new Set(getDeletedItemIds(cleanPhone));
              // Ensure server active items are NEVER considered deleted
              items.forEach((it: any) => {
                if (!it) return;
                if (it.id) currentDeletedItems.delete(it.id);
                const bc = (it.barcode || '').trim().toLowerCase();
                if (bc) {
                  currentDeletedItems.delete(bc);
                  currentDeletedItems.delete(`bc:${bc}`);
                }
              });

              const localItems = filterCrossStoreLocalLeaks(loadItems(cleanPhone), items, cleanPhone);
              const itemMap = new Map<string, Item>();

              // Seed with local items (except deleted, foreign store items, test items, and letter barcodes)
              localItems.forEach((it) => {
                if (!it || !isItemBelongingToStore(it, cleanPhone) || hasLettersInBarcode(it.barcode) || isTestItem(it)) return;
                if (it.id && currentDeletedItems.has(it.id)) return;
                const bc = (it.barcode || '').trim().toLowerCase();
                if (bc && (currentDeletedItems.has(bc) || currentDeletedItems.has(`bc:${bc}`))) return;
                const key = bc ? `bc:${bc}` : `id:${it.id}`;
                itemMap.set(key, { ...it, barcode: sanitizeConcatenatedBarcode(it.barcode), storePhone: activeEffectivePhone });
              });

              // Merge server items (authoritative active inventory, strictly belonging to this store)
              items.forEach((it: any) => {
                if (!it || !isItemBelongingToStore(it, cleanPhone) || hasLettersInBarcode(it.barcode) || isTestItem(it)) return;
                const cleanedBc = sanitizeConcatenatedBarcode(it.barcode);
                const bc = (cleanedBc || '').trim().toLowerCase();
                const key = bc ? `bc:${bc}` : `id:${it.id}`;
                const itemObj = { ...it, barcode: cleanedBc, storePhone: activeEffectivePhone };
                const prev = itemMap.get(key);
                if (!prev) {
                  itemMap.set(key, itemObj);
                } else {
                  const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
                  const serverTime = it.updatedAt ? new Date(it.updatedAt).getTime() : 0;
                  // If local item was updated at or after server item, keep local prices, stock & batches
                  if (prevTime >= serverTime - 2000) {
                    itemMap.set(key, {
                      ...itemObj,
                      ...prev,
                      stockQuantity: typeof prev.stockQuantity === 'number' ? prev.stockQuantity : it.stockQuantity,
                      batches: prev.batches && prev.batches.length > 0 ? prev.batches : it.batches,
                    });
                  } else {
                    itemMap.set(key, {
                      ...prev,
                      ...itemObj,
                      stockQuantity: typeof it.stockQuantity === 'number' ? it.stockQuantity : prev.stockQuantity,
                      batches: it.batches && it.batches.length > 0 ? it.batches : prev.batches,
                    });
                  }
                }
              });

              const combinedItems = stripLeakedSahanyaItems(
                Array.from(itemMap.values()),
                cleanPhone,
                hasSahanyaSettingsLeak(settings, cleanPhone)
              ).items;
              saveItems(combinedItems, cleanPhone);
            }
            if (Array.isArray(bills)) {
              // Active bills sent by server take full precedence and are never filtered out
              bills.forEach((b: any) => {
                if (b && b.id && !isTestBill(b)) unrecordDeletedBillId(b.id, cleanPhone);
              });
              const currentDeleted = new Set(getDeletedBillIds(cleanPhone));
              // Safe non-destructive merge: preserve local bills and union with server bills
              const localBills = loadBills(cleanPhone);
              const billMap = new Map<string, Bill>();
              localBills.forEach((b) => {
                if (b && b.id && !currentDeleted.has(b.id) && !isTestBill(b)) {
                  billMap.set(b.id, b);
                }
              });
              bills.forEach((b: any) => {
                if (b && b.id && !isTestBill(b)) {
                  const bPhone = cleanPhoneDigits(b.storePhone || b.storeSettings?.phone);
                  if (bPhone && getEffectiveStorePhone(bPhone) !== getEffectiveStorePhone(cleanPhone)) return;
                  b.storePhone = cleanPhone;
                  if (b.storeSettings) b.storeSettings.phone = cleanPhone;
                  billMap.set(b.id, b);
                }
              });
              const combined = Array.from(billMap.values());
              saveBills(combined, cleanPhone);

              // If local device had bills that the server didn't have, push them to server!
              const serverIdSet = new Set(bills.map((b: any) => b.id));
              const hasUnsynced = localBills.some((b) => b && b.id && !serverIdSet.has(b.id));
              if (hasUnsynced && !currentSyncStatus.isSyncing) {
                setTimeout(() => {
                  pushLocalBillsToServer(combined, cleanPhone).catch(() => {});
                }, 1500);
              }
            }
            if (Array.isArray(customers)) {
              saveCustomers(customers, cleanPhone);
            }
            if (Array.isArray(settlements)) {
              saveCreditSettlements(settlements, cleanPhone);
            }
            if (Array.isArray(suppliers)) {
              saveSuppliers(suppliers, cleanPhone);
            }
            if (Array.isArray(employees)) {
              saveEmployees(employees, cleanPhone);
            }
            if (Array.isArray(payrolls) && payrolls.length > 0) {
              savePayrolls(mergeLocalAndServerById(loadPayrolls(cleanPhone), payrolls), cleanPhone);
            }
            if (Array.isArray(expenses) && expenses.length > 0) {
              saveExpenses(mergeLocalAndServerById(loadExpenses(cleanPhone), expenses), cleanPhone);
            }
            if (Array.isArray(bankTransactions) && bankTransactions.length > 0) {
              saveBankTransactions(mergeLocalAndServerById(loadBankTransactions(cleanPhone), bankTransactions), cleanPhone);
            }
            if (Array.isArray(customBanks) && customBanks.length > 0) {
              saveCustomBanks(mergeLocalAndServerById(loadCustomBanks(cleanPhone), customBanks), cleanPhone);
            }
            if (Array.isArray(supplierPayments) && supplierPayments.length > 0) {
              saveSupplierPayments(mergeLocalAndServerById(loadSupplierPayments(cleanPhone), supplierPayments), cleanPhone);
            }
            if (Array.isArray(orders)) {
              mergeAndSaveIncomingOrders(orders, cleanPhone, { notifyOnNewPending: true });
            }
            if (settings) {
              saveStoreSettings(mergeStoreSettingsSafely(loadStoreSettings(cleanPhone), settings, cleanPhone), cleanPhone);
            }
          });

          const now = new Date().toISOString();
          updateStatus({
            lastSyncedAt: now,
            serverOnline: true,
            error: null,
          });

          // Instantly notify React components to refresh UI
          const mergedSettings = loadStoreSettings(cleanPhone);
          const mergedOrders = loadOnlineOrders(cleanPhone);
          window.dispatchEvent(
            new CustomEvent('sahanya_data_synced', {
              detail: { items, bills, orders: mergedOrders, settings: mergedSettings, phone: cleanPhone, timestamp: payload.timestamp },
            })
          );
        } finally {
          setTimeout(() => {
            isApplyingServerUpdate = false;
          }, 200);
        }
      }
    } catch (err) {
      console.warn('Failed to parse SSE sync payload:', err);
    }
  };

  es.onerror = () => {
    // If connection drops, EventSource automatically tries to reconnect
    updateStatus({ serverOnline: false });
    // Run an immediate poll so bills & online orders are not missed while reconnecting
    pollLatestBillsFromServer(cleanPhone).catch(() => {});
    pollLatestOnlineOrdersFromServer(cleanPhone).catch(() => {});
  };

  // Instant cross-tab BroadcastChannel listener (0ms delivery when Online Store or another tab places/updates an order)
  let orderBc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      orderBc = new BroadcastChannel('sahanya_online_orders_bc');
      orderBc.onmessage = (ev) => {
        const msg = ev?.data;
        if (!msg) return;
        const activeEff = getEffectiveStorePhone(cleanPhone);
        const matchesPhone = (o?: OnlineOrder, msgPhone?: string) => {
          if (msgPhone && getEffectiveStorePhone(msgPhone) === activeEff) return true;
          if (!o) return false;
          const oEff = getEffectiveStorePhone(o.storePhone);
          const oDisp = cleanPhoneDigits(o.storePhoneDisplay);
          return oEff === activeEff || (oDisp && oDisp === activeEff);
        };

        if (msg.type === 'orders_placed' && Array.isArray(msg.orders)) {
          const matching = msg.orders.filter((o: OnlineOrder) => matchesPhone(o, msg.phone));
          if (matching.length > 0) {
            isApplyingServerUpdate = true;
            try {
              mergeAndSaveIncomingOrders(matching, cleanPhone, { notifyOnNewPending: true, forceSave: true });
            } finally {
              setTimeout(() => {
                isApplyingServerUpdate = false;
              }, 100);
            }
          }
        } else if (msg.type === 'order_updated' && msg.order && matchesPhone(msg.order, msg.phone)) {
          isApplyingServerUpdate = true;
          try {
            mergeAndSaveIncomingOrders([msg.order], cleanPhone, { notifyOnNewPending: false, forceSave: true });
          } finally {
            setTimeout(() => {
              isApplyingServerUpdate = false;
            }, 100);
          }
        }
      };
    } catch {}
  }

  // High-frequency background polling fallback (every 2.5 seconds)
  // Ensures bills & online orders created on other devices/tabs ALWAYS arrive even if SSE is sleeping or blocked
  const pollInterval = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    pollLatestBillsFromServer(cleanPhone).catch(() => {});
    pollLatestOnlineOrdersFromServer(cleanPhone).catch(() => {});
  }, 2500);

  return () => {
    clearInterval(pollInterval);
    if (orderBc) {
      try {
        orderBc.close();
      } catch {}
    }
    try {
      es.close();
    } catch {}
    if (activeEventSource === es) {
      activeEventSource = null;
    }
  };
}

/**
 * Fast lightweight poll for newly placed Online Orders on the backend server.
 * Immediately updates local storage and fires notification events if new pending orders arrived.
 */
let isFlushingOrderStatuses = false;

export async function flushPendingOrderStatusUpdates(targetPhone?: string): Promise<void> {
  if (isFlushingOrderStatuses) return;
  if (isOfflineStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const queue = loadPendingOrderStatusQueue();
  if (queue.length === 0) return;

  const filterPhone = targetPhone ? cleanPhoneDigits(targetPhone) : '';
  const targets = filterPhone
    ? queue.filter((q) => cleanPhoneDigits(q.phone) === filterPhone)
    : queue;
  if (targets.length === 0) return;

  isFlushingOrderStatuses = true;
  try {
    for (const entry of targets) {
      try {
        const res = await fetch('/api/online-store/order-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: entry.phone,
            orderId: entry.orderId,
            deviceId: entry.deviceId,
            sessionId: entry.sessionId,
            ...(entry.status ? { status: entry.status } : {}),
            ...(entry.convertedBillId ? { convertedBillId: entry.convertedBillId } : {}),
            ...(entry.markPrinted ? { markPrinted: true } : {}),
            ...(entry.billPrintedAt ? { billPrintedAt: entry.billPrintedAt } : {}),
            ...(entry.completedBill ? { completedBill: entry.completedBill } : {}),
          }),
        });
        if (!res.ok) {
          if (res.status === 404 || res.status === 400) {
            removePendingOrderStatusUpdate(entry.phone, entry.orderId);
          }
          continue;
        }
        const data = await res.json();
        if (data?.success && data.order) {
          removePendingOrderStatusUpdate(entry.phone, entry.orderId);
          mergeAndSaveIncomingOrders([data.order], entry.phone, {
            notifyOnNewPending: false,
            forceSave: true,
          });
        }
      } catch {
        // Keep queued for next retry
      }
    }
  } finally {
    isFlushingOrderStatuses = false;
  }
}

export async function pollLatestOnlineOrdersFromServer(targetPhone?: string): Promise<OnlineOrder[]> {
  if (isOfflineStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) return [];
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  if (!phone) return [];

  try {
    await flushPendingOrderStatusUpdates(phone);
    const res = await fetch(`/api/online-store/store-orders?phone=${encodeURIComponent(phone)}&_t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
    });
    if (!res.ok) return loadOnlineOrders(phone);
    const data = await res.json();
    if (!data || !data.success || !Array.isArray(data.orders)) return loadOnlineOrders(phone);

    const { orders } = mergeAndSaveIncomingOrders(data.orders, phone, { notifyOnNewPending: true });
    return orders;
  } catch {
    return loadOnlineOrders(phone);
  }
}

/**
 * Fast lightweight poll for newly created bills on the backend server.
 * Merges any newly discovered bills immediately and notifies UI with zero delay.
 */
export async function pollLatestBillsFromServer(targetPhone?: string): Promise<boolean> {
  if (isOfflineStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) return false;
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  if (!phone) return false;

  try {
    const res = await fetch(`/api/sync/latest-bills?phone=${encodeURIComponent(phone)}&limit=25`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data || !data.success || !Array.isArray(data.bills)) return false;

    const currentBills = loadBills(phone);
    const currentIdSet = new Set(currentBills.map((b) => b.id));
    const newBills = data.bills.filter((b: any) => b && b.id && !currentIdSet.has(b.id) && !isTestBill(b));

    if (newBills.length > 0) {
      withSuppressedStorageSync(() => {
        newBills.forEach((b: any) => {
          unrecordDeletedBillId(b.id, phone);
          appendBill(b, phone);
        });
      });

      const updatedBills = loadBills(phone);
      const updatedItems = loadItems(phone);

      window.dispatchEvent(
        new CustomEvent('sahanya_data_synced', {
          detail: { bills: updatedBills, items: updatedItems, phone, immediate: true },
        })
      );
      window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
      return true;
    }
    return false;
  } catch (err) {
    return false;
  }
}

/**
 * Instantly fetches and applies the authoritative server database for a given phone number.
 * Ensures that on any other phone or PC, all stock items, bills, customers, settings, and suppliers
 * are loaded directly from the server database without delay!
 */
export async function fetchAndApplyServerDatabase(targetPhone?: string): Promise<boolean> {
  if (isOfflineStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) return false;
  const phone = (targetPhone || getActiveStorePhone() || '').replace(/[^0-9]/g, '');
  if (!phone) return false;

  try {
    const res = await fetch(`/api/sync/store?phone=${encodeURIComponent(phone)}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-store, no-cache' },
    });
    if (!res.ok) return false;
    const json = await res.json();
    if (!json || !json.success || !json.data) return false;
    if (json.phone && cleanPhoneDigits(json.phone) !== phone) {
      return false;
    }

    const { items, bills, settings, customers, settlements, suppliers, employees, payrolls, expenses, bankTransactions, customBanks, supplierPayments, orders, deletedBillIds, deletedItemIds, deletedBills } = json.data;
    const serverHadLeak = hasSahanyaSettingsLeak(settings, phone);

    withSuppressedStorageSync(() => {
      if (Array.isArray(deletedItemIds)) {
        deletedItemIds.forEach((id: string) => recordDeletedItemId(id, undefined, phone));
      }
      if (Array.isArray(deletedBills)) {
        const localDel = loadDeletedBills(phone);
        const delMap = new Map<string, any>();
        localDel.forEach((b) => delMap.set(b.id, b));
        deletedBills.forEach((b: any) => {
          if (b && b.id) delMap.set(b.id, b);
        });
        saveDeletedBills(Array.from(delMap.values()), phone);
      }
      if (Array.isArray(items)) {
        const localItems = filterCrossStoreLocalLeaks(loadItems(phone), items, phone);
        const itemMap = new Map<string, Item>();
        localItems.forEach((it) => {
          if (!it || !isItemBelongingToStore(it, phone) || hasLettersInBarcode(it.barcode) || isTestItem(it)) return;
          const bc = (it.barcode || '').trim().toLowerCase();
          const key = bc ? `bc:${bc}` : `id:${it.id}`;
          itemMap.set(key, { ...it, barcode: sanitizeConcatenatedBarcode(it.barcode), storePhone: phone });
        });

        items.forEach((it: any) => {
          if (!it || !isItemBelongingToStore(it, phone) || hasLettersInBarcode(it.barcode) || isTestItem(it)) return;
          const cleanedBc = sanitizeConcatenatedBarcode(it.barcode);
          const bc = (cleanedBc || '').trim().toLowerCase();
          const key = bc ? `bc:${bc}` : `id:${it.id}`;
          const itemObj = { ...it, barcode: cleanedBc, storePhone: phone };
          const prev = itemMap.get(key);
          if (!prev) {
            itemMap.set(key, itemObj);
          } else {
            const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
            const serverTime = it.updatedAt ? new Date(it.updatedAt).getTime() : 0;
            if (prevTime >= serverTime - 2000) {
              itemMap.set(key, {
                ...itemObj,
                ...prev,
                stockQuantity: typeof prev.stockQuantity === 'number' ? prev.stockQuantity : it.stockQuantity,
                batches: prev.batches && prev.batches.length > 0 ? prev.batches : it.batches,
              });
            } else {
              itemMap.set(key, {
                ...prev,
                ...itemObj,
                stockQuantity: typeof it.stockQuantity === 'number' ? it.stockQuantity : prev.stockQuantity,
                batches: it.batches && it.batches.length > 0 ? it.batches : prev.batches,
              });
            }
          }
        });
        const cleanMerged = stripLeakedSahanyaItems(Array.from(itemMap.values()), phone, serverHadLeak).items;
        saveItems(cleanMerged, phone);
      }
      if (Array.isArray(bills)) {
        bills.forEach((b: any) => {
          if (b && b.id && !isTestBill(b)) unrecordDeletedBillId(b.id, phone);
        });
        const currentDeleted = new Set(getDeletedBillIds(phone));
        // Safe non-destructive merge: preserve local bills and union with server bills
        const localBills = loadBills(phone);
        const billMap = new Map<string, Bill>();
        localBills.forEach((b) => {
          if (b && b.id && !currentDeleted.has(b.id) && !isTestBill(b)) {
            billMap.set(b.id, b);
          }
        });
        bills.forEach((b: any) => {
          if (b && b.id && !isTestBill(b)) {
            const bPhone = cleanPhoneDigits(b.storePhone || b.storeSettings?.phone);
            if (bPhone && getEffectiveStorePhone(bPhone) !== getEffectiveStorePhone(phone)) return;
            b.storePhone = phone;
            if (b.storeSettings) b.storeSettings.phone = phone;
            billMap.set(b.id, b);
          }
        });
        const combined = Array.from(billMap.values());
        saveBills(combined, phone);

        // If local device had bills that the server didn't have, push them to server!
        const serverIdSet = new Set(bills.map((b: any) => b.id));
        const hasUnsynced = localBills.some((b) => b && b.id && !serverIdSet.has(b.id));
        if (hasUnsynced && !currentSyncStatus.isSyncing) {
          setTimeout(() => {
            pushLocalBillsToServer(combined, phone).catch(() => {});
          }, 800);
        }
      }
      if (Array.isArray(customers)) {
        saveCustomers(customers, phone);
      }
      if (Array.isArray(settlements)) {
        saveCreditSettlements(settlements, phone);
      }
      if (Array.isArray(suppliers)) {
        saveSuppliers(suppliers, phone);
      }
      if (Array.isArray(employees)) {
        saveEmployees(employees, phone);
      }
      if (Array.isArray(payrolls) && payrolls.length > 0) {
        savePayrolls(mergeLocalAndServerById(loadPayrolls(phone), payrolls), phone);
      }
      if (Array.isArray(expenses) && expenses.length > 0) {
        saveExpenses(mergeLocalAndServerById(loadExpenses(phone), expenses), phone);
      }
      if (Array.isArray(bankTransactions) && bankTransactions.length > 0) {
        saveBankTransactions(mergeLocalAndServerById(loadBankTransactions(phone), bankTransactions), phone);
      }
      if (Array.isArray(customBanks) && customBanks.length > 0) {
        saveCustomBanks(mergeLocalAndServerById(loadCustomBanks(phone), customBanks), phone);
      }
      if (Array.isArray(supplierPayments) && supplierPayments.length > 0) {
        saveSupplierPayments(mergeLocalAndServerById(loadSupplierPayments(phone), supplierPayments), phone);
      }
      if (Array.isArray(orders)) {
        mergeAndSaveIncomingOrders(orders, phone, { notifyOnNewPending: true });
      }
      if (settings) {
        saveStoreSettings(mergeStoreSettingsSafely(loadStoreSettings(phone), settings, phone), phone);
      }
    });

    updateStatus({
      lastSyncedAt: new Date().toISOString(),
      serverOnline: true,
      error: null,
    });

    // Notify React components to immediately re-render with loaded server data
    const finalBills = loadBills(phone);
    const finalItems = loadItems(phone);
    const finalSettings = loadStoreSettings(phone);
    const finalOrders = loadOnlineOrders(phone);
    window.dispatchEvent(
      new CustomEvent('sahanya_data_synced', {
        detail: { items: finalItems, bills: finalBills, orders: finalOrders, settings: finalSettings, phone, immediate: true },
      })
    );

    return true;
  } catch (err) {
    console.warn(`Failed to fetch database for phone ${phone}:`, err);
    return false;
  }
}

/**
 * Triggers bidirectional smart merge with backend server for specific store phone
 * Saves all newly added items, bills and updates seamlessly!
 */
export async function syncWithServer(phoneOverride?: string): Promise<{
  success: boolean;
  itemsAdded?: number;
  billsAdded?: number;
  totalItems?: number;
  phone?: string;
}> {
  const phone = cleanPhoneDigits(phoneOverride || getActiveStorePhone() || '');
  if (!phone) {
    return { success: false, itemsAdded: 0, phone: '' };
  }
  if (isOfflineStandaloneMode()) {
    updateStatus({ isSyncing: false, serverOnline: false, error: null });
    return { success: false, itemsAdded: 0, phone };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    updateStatus({ isSyncing: false, serverOnline: false });
    return { success: false, itemsAdded: 0, phone };
  }
  const existingPromise = inFlightSyncPromisesByPhone.get(phone);
  if (existingPromise) {
    pendingResyncPhones.add(phone);
    await existingPromise.catch(() => {});
    if (pendingResyncPhones.has(phone)) {
      pendingResyncPhones.delete(phone);
      return syncWithServer(phoneOverride);
    }
    return existingPromise;
  }

  const syncPromise = (async () => {
    updateStatus({ isSyncing: true, error: null });

    try {
      const rawLocalSettings = loadStoreSettings(phone);
      const localLeakState = sanitizeNonPrimaryStoreSettings(rawLocalSettings, phone);
      const localSettings = localLeakState.settings;
      const localItems = stripLeakedSahanyaItems(
        loadItems(phone)
          .filter((it) => !isTestItem(it) && !hasLettersInBarcode(it.barcode))
          .map((it) => ({ ...it, barcode: sanitizeConcatenatedBarcode(it.barcode) })),
        phone,
        localLeakState.hadLeak
      ).items;
      const localBills = loadBills(phone).filter((b) => !isTestBill(b));
      const localCustomers = loadCustomers(phone);
      const localSettlements = loadCreditSettlements(phone);
      const localSuppliers = loadSuppliers(phone);
      const localEmployees = loadEmployees(phone);
      const localPayrolls = loadPayrolls(phone);
      const localExpenses = loadExpenses(phone);
      const localBankTransactions = loadBankTransactions(phone);
      const localCustomBanks = loadCustomBanks(phone);
      const localSupplierPayments = loadSupplierPayments(phone);
      const localOrders = loadOnlineOrders(phone);
      const localDeletedBillIds = getDeletedBillIds(phone);
      const localDeletedItemIds = getDeletedItemIds(phone);

      await flushPendingStoreRegistrations();
      await flushPendingPasswordSyncs();

      const response = await fetch('/api/sync/merge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phone,
          items: localItems,
          bills: localBills,
          settings: localSettings,
          customers: localCustomers,
          settlements: localSettlements,
          suppliers: localSuppliers,
          employees: localEmployees,
          payrolls: localPayrolls,
          expenses: localExpenses,
          bankTransactions: localBankTransactions,
          customBanks: localCustomBanks,
          supplierPayments: localSupplierPayments,
          orders: localOrders,
          deletedBillIds: localDeletedBillIds,
          deletedItemIds: localDeletedItemIds,
          deletedBills: loadDeletedBills(phone),
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
      }

      const resData = await response.json();
      if (!resData.success || !resData.data) {
        throw new Error(resData.error || 'Invalid server response');
      }
      if (resData.phone && cleanPhoneDigits(resData.phone) !== phone) {
        throw new Error('Store partition mismatch from server');
      }

      const { items, bills, customers, settlements, suppliers, settings, employees, payrolls, expenses, bankTransactions, customBanks, supplierPayments, orders, deletedBillIds, deletedItemIds, deletedBills } = resData.data;
      const responseHadLeak = hasSahanyaSettingsLeak(settings, phone) || localLeakState.hadLeak;

      isApplyingServerUpdate = true;
      let itemsAdded = 0;
      try {
        withSuppressedStorageSync(() => {
          if (Array.isArray(deletedBillIds)) {
            deletedBillIds.forEach((id: string) => recordDeletedBillId(id, phone));
          }
          if (Array.isArray(deletedItemIds)) {
            deletedItemIds.forEach((id: string) => recordDeletedItemId(id, undefined, phone));
          }
          if (Array.isArray(deletedBills)) {
            const localDel = loadDeletedBills(phone);
            const delMap = new Map<string, any>();
            localDel.forEach((b) => delMap.set(b.id, b));
            deletedBills.forEach((b: any) => {
              if (b && b.id) delMap.set(b.id, b);
            });
            saveDeletedBills(Array.from(delMap.values()), phone);
          }

          if (Array.isArray(items)) {
            // Un-record active items sent by server so restoration is never undone
            items.forEach((it: any) => {
              if (!it) return;
              if (it.id) unrecordDeletedItemId(it.id, it.barcode, phone);
              const bc = (it.barcode || '').trim().toLowerCase();
              if (bc) unrecordDeletedItemId(undefined, bc, phone);
            });

            const currentDeletedItems = new Set(getDeletedItemIds(phone));
            items.forEach((it: any) => {
              if (!it) return;
              if (it.id) currentDeletedItems.delete(it.id);
              const bc = (it.barcode || '').trim().toLowerCase();
              if (bc) {
                currentDeletedItems.delete(bc);
                currentDeletedItems.delete(`bc:${bc}`);
              }
            });

            const currentLocalItems = filterCrossStoreLocalLeaks(loadItems(phone), items, phone);
            const itemMap = new Map<string, Item>();

            currentLocalItems.forEach((it) => {
              if (!it || !isItemBelongingToStore(it, phone) || hasLettersInBarcode(it.barcode)) return;
              if (it.id && currentDeletedItems.has(it.id)) return;
              const bc = (it.barcode || '').trim().toLowerCase();
              if (bc && (currentDeletedItems.has(bc) || currentDeletedItems.has(`bc:${bc}`))) return;
              const key = bc ? `bc:${bc}` : `id:${it.id}`;
              itemMap.set(key, { ...it, storePhone: phone });
            });

            items.forEach((it: any) => {
              if (!it || !isItemBelongingToStore(it, phone) || hasLettersInBarcode(it.barcode)) return;
              const bc = (it.barcode || '').trim().toLowerCase();
              const key = bc ? `bc:${bc}` : `id:${it.id}`;
              const stampedIt = { ...it, storePhone: phone };
              const prev = itemMap.get(key);
              if (!prev) {
                itemMap.set(key, stampedIt);
              } else {
                const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
                const serverTime = it.updatedAt ? new Date(it.updatedAt).getTime() : 0;
                // If local item was updated at or after server item, keep local prices, stock & batches
                if (prevTime >= serverTime - 2000) {
                  itemMap.set(key, {
                    ...it,
                    ...prev,
                    stockQuantity: typeof prev.stockQuantity === 'number' ? prev.stockQuantity : it.stockQuantity,
                    batches: prev.batches && prev.batches.length > 0 ? prev.batches : it.batches,
                  });
                } else {
                  itemMap.set(key, {
                    ...prev,
                    ...it,
                    stockQuantity: typeof it.stockQuantity === 'number' ? it.stockQuantity : prev.stockQuantity,
                    batches: it.batches && it.batches.length > 0 ? it.batches : prev.batches,
                  });
                }
              }
            });

            const mergedItems = stripLeakedSahanyaItems(
              Array.from(itemMap.values()),
              phone,
              responseHadLeak
            ).items;
            itemsAdded = Math.max(0, mergedItems.length - currentLocalItems.length);
            saveItems(mergedItems, phone);
          }
          if (Array.isArray(bills)) {
            bills.forEach((b: any) => {
              if (b && b.id) unrecordDeletedBillId(b.id, phone);
            });
            const currentDeleted = new Set(getDeletedBillIds(phone));
            // Safe non-destructive merge with local bills
            const localBills = loadBills(phone);
            const billMap = new Map<string, Bill>();
            localBills.forEach((b) => {
              if (b && b.id && !currentDeleted.has(b.id)) {
                billMap.set(b.id, b);
              }
            });
            bills.forEach((b: any) => {
              if (b && b.id) {
                billMap.set(b.id, b);
              }
            });
            saveBills(Array.from(billMap.values()), phone);
          }
          if (Array.isArray(customers)) {
            saveCustomers(customers, phone);
          }
          if (Array.isArray(settlements)) {
            saveCreditSettlements(settlements, phone);
          }
          if (Array.isArray(suppliers)) {
            saveSuppliers(suppliers, phone);
          }
          if (Array.isArray(employees)) {
            saveEmployees(employees, phone);
          }
          if (Array.isArray(payrolls) && payrolls.length > 0) {
            savePayrolls(mergeLocalAndServerById(loadPayrolls(phone), payrolls), phone);
          }
          if (Array.isArray(expenses) && expenses.length > 0) {
            saveExpenses(mergeLocalAndServerById(loadExpenses(phone), expenses), phone);
          }
          if (Array.isArray(bankTransactions) && bankTransactions.length > 0) {
            saveBankTransactions(mergeLocalAndServerById(loadBankTransactions(phone), bankTransactions), phone);
          }
          if (Array.isArray(customBanks) && customBanks.length > 0) {
            saveCustomBanks(mergeLocalAndServerById(loadCustomBanks(phone), customBanks), phone);
          }
          if (Array.isArray(supplierPayments) && supplierPayments.length > 0) {
            saveSupplierPayments(mergeLocalAndServerById(loadSupplierPayments(phone), supplierPayments), phone);
          }
          if (Array.isArray(orders)) {
            mergeAndSaveIncomingOrders(orders, phone, { notifyOnNewPending: true });
          }
          if (settings) {
            saveStoreSettings(mergeStoreSettingsSafely(loadStoreSettings(phone), settings, phone), phone);
            markPasswordPendingSync(phone, false);
          }
        });
      } finally {
        setTimeout(() => {
          isApplyingServerUpdate = false;
        }, 200);
      }

      const now = new Date().toISOString();
      updateStatus({
        isSyncing: false,
        serverOnline: true,
        lastSyncedAt: now,
        error: null,
      });

      // Notify other components via custom event
      const mergedLocalSettings = loadStoreSettings(phone);
      const mergedLocalOrders = loadOnlineOrders(phone);
      window.dispatchEvent(new CustomEvent('sahanya_data_synced', { detail: { items, bills, orders: mergedLocalOrders, settings: mergedLocalSettings, phone } }));

      return {
        success: true,
        itemsAdded,
        totalItems: items ? items.length : localItems.length,
        phone,
      };
    } catch (err: any) {
      console.warn('Server sync failed (running offline mode):', err);
      updateStatus({
        isSyncing: false,
        serverOnline: false,
        error: err.message || 'Offline',
      });
      return {
        success: false,
        itemsAdded: 0,
        phone,
      };
    } finally {
      inFlightSyncPromisesByPhone.delete(phone);
    }
  })();

  inFlightSyncPromisesByPhone.set(phone, syncPromise);
  return syncPromise;
}

/**
 * Direct fetch of database for a specific phone number
 */
export async function fetchStoreByPhone(phone: string): Promise<{
  success: boolean;
  data?: any;
  phone?: string;
  error?: string;
}> {
  try {
    const clean = phone.replace(/[^0-9]/g, '');
    const res = await fetch(`/api/sync/store?phone=${clean}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const resData = await res.json();
    return resData;
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Quick direct sync QR code payload generator
 * For direct Phone <-> PC transfer without internet
 */
export function generateDirectSyncPayload(phoneOverride?: string): string {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  const items = loadItems(effectivePhone);
  const payload = {
    t: 'SAHANYA_SYNC_V1',
    storePhone: effectivePhone,
    timestamp: Date.now(),
    items: items.map((i) => ({
      b: i.barcode,
      n: i.nameSinhala,
      e: i.nameEnglish || '',
      c: i.category,
      u: i.unit,
      w: i.isWeighed ? 1 : 0,
      bp: i.buyingPrice,
      sp: i.sellingPrice,
      q: i.stockQuantity,
      ma: i.maxDiscountAmount || 0,
      mp: i.maxDiscountPercent || 0,
      num: i.itemNumber,
      spPhone: effectivePhone,
    })),
  };
  return JSON.stringify(payload);
}

/**
 * Merges a direct sync payload (from QR code or paste) strictly within the same store partition
 */
export function applyDirectSyncPayload(jsonString: string, phoneOverride?: string): {
  success: boolean;
  addedCount: number;
  updatedCount: number;
  message: string;
} {
  try {
    const effectivePhone = getEffectiveStorePhone(phoneOverride);
    const raw = JSON.parse(jsonString);
    if (!raw || (!raw.items && !Array.isArray(raw))) {
      return { success: false, addedCount: 0, updatedCount: 0, message: 'වලංගු නොවන Sync දත්ත ආකෘතියකි.' };
    }
    const payloadPhone = !Array.isArray(raw) ? cleanPhoneDigits(raw.storePhone) : '';
    if (payloadPhone && payloadPhone !== effectivePhone) {
      return {
        success: false,
        addedCount: 0,
        updatedCount: 0,
        message: `මෙම Sync කේතය වෙනත් ආයතනයකට (${payloadPhone}) අයත් වේ. ආයතන දත්ත මිශ්‍ර කිරීම වැළැක්වීම සඳහා ආනයනය නවතන ලදී.`,
      };
    }

    const incomingRawList: any[] = Array.isArray(raw) ? raw : (raw.items || []);
    const current = loadItems(effectivePhone);
    const itemMap = new Map<string, Item>();

    current.forEach((i) => {
      const bc = (i.barcode || '').trim().toLowerCase();
      if (bc) itemMap.set(bc, i);
      else itemMap.set(i.id, i);
    });

    let addedCount = 0;
    let updatedCount = 0;

    incomingRawList.forEach((rawItem: any) => {
      const rawItemPhone = cleanPhoneDigits(rawItem?.storePhone || rawItem?.spPhone);
      if (rawItemPhone && rawItemPhone !== effectivePhone) return;
      // Support both short compressed keys and normal keys
      const barcode = ((rawItem.b || rawItem.barcode || '') + '').trim();
      const nameSinhala = rawItem.n || rawItem.nameSinhala || '';
      const nameEnglish = rawItem.e || rawItem.nameEnglish || '';
      const unit = rawItem.u || rawItem.unit || 'kg';
      const category = rawItem.c || rawItem.category || 'Meat & Poultry';
      const isWeighed = rawItem.w === 1 || rawItem.isWeighed === true;
      const buyingPrice = Number(rawItem.bp ?? rawItem.buyingPrice) || 0;
      const sellingPrice = Number(rawItem.sp ?? rawItem.sellingPrice) || 0;
      const stockQuantity = Number(rawItem.q ?? rawItem.stockQuantity) || 0;
      const maxDiscountAmount = Number(rawItem.ma ?? rawItem.maxDiscountAmount) || 0;
      const maxDiscountPercent = Number(rawItem.mp ?? rawItem.maxDiscountPercent) || 0;
      const itemNumber = Number(rawItem.num ?? rawItem.itemNumber) || undefined;

      const lookupKey = barcode.toLowerCase();
      const existing = itemMap.get(lookupKey);

      if (!existing) {
        // Brand new item!
        const newItem: Item = {
          id: rawItem.id || 'sync-item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
          itemNumber: itemNumber || (current.length + addedCount + 1),
          barcode,
          nameSinhala: nameSinhala || 'භාණ්ඩය',
          nameEnglish,
          category,
          unit,
          isWeighed,
          buyingPrice,
          sellingPrice,
          stockQuantity,
          maxDiscountAmount,
          maxDiscountPercent,
          minStockAlert: 5,
          storePhone: effectivePhone,
          updatedAt: new Date().toISOString(),
        };
        itemMap.set(lookupKey, newItem);
        addedCount++;
      } else {
        // Existing: protect stock
        const mergedStock = Math.max(existing.stockQuantity, stockQuantity);
        itemMap.set(lookupKey, {
          ...existing,
          stockQuantity: mergedStock,
          buyingPrice: buyingPrice > 0 ? buyingPrice : existing.buyingPrice,
          sellingPrice: sellingPrice > 0 ? sellingPrice : existing.sellingPrice,
          nameSinhala: nameSinhala || existing.nameSinhala,
          storePhone: effectivePhone,
          updatedAt: new Date().toISOString(),
        });
        updatedCount++;
      }
    });

    const mergedList = Array.from(itemMap.values()).map((it, idx) => ({
      ...it,
      itemNumber: it.itemNumber && it.itemNumber > 0 ? it.itemNumber : idx + 1,
      storePhone: effectivePhone,
    }));

    saveItems(mergedList, effectivePhone);
    // Push merged data to backend server too
    syncWithServer(effectivePhone).catch(() => {});

    return {
      success: true,
      addedCount,
      updatedCount,
      message: `සාර්ථකයි! නව භාණ්ඩ ${addedCount} ක් එකතු විය, භාණ්ඩ ${updatedCount} ක් යාවත්කාලීන විය.`,
    };
  } catch (err: any) {
    return {
      success: false,
      addedCount: 0,
      updatedCount: 0,
      message: `දෝෂයකි: ${err.message || 'Unknown error'}`,
    };
  }
}

/**
 * Permanently delete a bill or clear all bills on the backend server, with updated items stock
 */
export async function deleteBillOnServer(
  billId?: string,
  clearAll: boolean = false,
  updatedItems?: Item[],
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    if (!phone) return true;

    const response = await fetch('/api/sync/delete-bill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, billId, clearAll, updatedItems }),
    });
    const resData = await response.json();
    return Boolean(resData.success);
  } catch (err) {
    console.warn('Failed to delete bill on server:', err);
    return false;
  }
}

/**
 * Permanently delete an item on the backend server and broadcast deletion to all connected devices
 */
export async function deleteItemOnServer(itemId: string, barcode?: string, targetPhone?: string): Promise<boolean> {
  try {
    const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
    if (!phone) return true;

    const response = await fetch('/api/sync/delete-item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, itemId, barcode }),
    });
    const resData = await response.json();
    return Boolean(resData.success);
  } catch (err) {
    console.warn('Failed to delete item on server:', err);
    return false;
  }
}

/**
 * Instantly saves a newly issued bill and updated inventory directly to the server database.
 * Broadcasts in real-time to all connected devices.
 */
export async function saveBillInstantly(bill: Bill, updatedItems?: Item[], targetPhone?: string): Promise<boolean> {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  bill.storePhone = phone;
  if (!bill.storeSettings) {
    bill.storeSettings = loadStoreSettings(phone);
  }
  bill.storeSettings.phone = phone;
  if (isOfflineStandaloneMode()) {
    return false;
  }

  // Retry up to 3 times to ensure the bill is persisted to server
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const safeUpdatedItems = Array.isArray(updatedItems)
        ? updatedItems
            .filter((it) => isItemBelongingToStore(it, phone))
            .map((it) => ({ ...it, storePhone: phone }))
        : undefined;
      const response = await fetch('/api/sync/save-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          bill,
          updatedItems: safeUpdatedItems,
        }),
      });
      if (response.ok) {
        const resData = await response.json();
        if (resData?.success) {
          updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
          window.dispatchEvent(
            new CustomEvent('sahanya_data_synced', {
              detail: { bills: loadBills(phone), phone },
            })
          );
          return true;
        }
      }
    } catch (err) {
      console.warn(`Instant bill save attempt ${attempt} failed:`, err);
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  // Fallback: recover all local bills to server so this bill is never lost
  const currentBills = loadBills(phone);
  pushLocalBillsToServer([bill, ...currentBills], phone).catch(() => {});
  return false;
}

/**
 * Instantly saves an item (added or edited) directly to the server database.
 * Broadcasts in real-time to all connected devices.
 */
export async function saveItemInstantly(item: Item, targetPhone?: string): Promise<boolean> {
  if (isOfflineStandaloneMode()) return false;
  try {
    const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
    if (!phone || !isItemBelongingToStore(item, phone)) {
      return false;
    }
    const stampedItem: Item = { ...item, storePhone: phone };
    const response = await fetch('/api/sync/save-item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        item: stampedItem,
      }),
    });
    const resData = await response.json();
    if (resData?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Instant item save server call failed:', err);
    return false;
  }
}

/**
 * Batch-saves item images to the server database so Model 2 product images appear in Online Stores across all devices.
 */
export async function saveItemImagesBatch(
  images: Array<{ id?: string; barcode?: string; imageUrl: string | null }>,
  targetPhone?: string
): Promise<boolean> {
  if (isOfflineStandaloneMode() || !Array.isArray(images) || images.length === 0) return false;
  try {
    const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
    if (!phone) return false;
    const response = await fetch('/api/sync/save-item-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        images,
      }),
    });
    const resData = await response.json();
    if (resData?.success) {
      if ((resData.updatedCount || 0) > 0) {
        updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      }
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Batch item image sync failed:', err);
    return false;
  }
}

/**
 * Instantly saves an entire items list (e.g. after restock or batch import) directly to server database.
 */
export async function saveAllItemsInstantly(items: Item[], targetPhone?: string): Promise<boolean> {
  if (isOfflineStandaloneMode()) return false;
  try {
    const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
    if (!phone) return false;
    const stampedItems = stripLeakedSahanyaItems(
      (Array.isArray(items) ? items : []).filter((it) => isItemBelongingToStore(it, phone)),
      phone,
      false
    ).items.map((it) => ({ ...it, storePhone: phone }));
    const response = await fetch('/api/sync/save-all-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        items: stampedItems,
      }),
    });
    const resData = await response.json();
    if (resData?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Instant items save server call failed:', err);
    return false;
  }
}

/**
 * Pushes all locally stored bills (or provided bills) to the server database.
 * Forcibly un-deletes them and broadcasts in real-time to all connected devices.
 */
export async function pushLocalBillsToServer(
  billsToPush?: Bill[],
  targetPhone?: string
): Promise<{ success: boolean; newlyAdded?: number; totalBills?: number }> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const bills = billsToPush || loadBills(phone);
    if (!bills || bills.length === 0) return { success: true, newlyAdded: 0, totalBills: 0 };
    const res = await fetch('/api/sync/recover-bills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, bills }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return { success: true, newlyAdded: data.newlyAdded, totalBills: data.totalBills };
    }
    return { success: false };
  } catch (err: any) {
    console.warn('Failed to push local bills to server:', err);
    return { success: false };
  }
}/**
 * Requests server to purge any items containing letter barcodes for this phone number.
 */
export async function purgeLetterBarcodeItemsFromServer(
  targetPhone?: string
): Promise<{ success: boolean; purgedCount?: number; remainingCount?: number }> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/purge-letter-barcodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return { success: true, purgedCount: data.purgedCount, remainingCount: data.remainingCount };
    }
    return { success: false };
  } catch (err: any) {
    console.warn('Failed to purge letter barcodes from server:', err);
    return { success: false };
  }
}

/**
 * Instantly broadcasts customer updates to all devices of this store phone
 */
export async function saveCustomersInstantly(
  customers: CreditCustomer[],
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/save-customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, customers }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Failed to instantly save customers to server:', err);
    return false;
  }
}

/**
 * Instantly broadcasts a debt settlement and updated bills to all devices of this store phone
 */
export async function saveSettlementInstantly(
  settlement: CreditSettlement,
  updatedBills?: Bill[],
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/save-settlement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, settlement, updatedBills }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Failed to instantly save settlement to server:', err);
    return false;
  }
}

/**
 * Instantly broadcasts suppliers (තොග සපයන ආයතන) to all devices of this store phone
 */
export async function saveSuppliersInstantly(
  suppliers: Supplier[],
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/save-suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, suppliers }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Failed to instantly save suppliers to server:', err);
    return false;
  }
}

/**
 * Deletes a supplier and broadcasts deletion to all devices of this store phone
 */
export async function deleteSupplierOnServer(
  supplierId: string,
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/delete-supplier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, id: supplierId }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Failed to delete supplier on server:', err);
    return false;
  }
}

/**
 * Restores a deleted bill on the server and broadcasts update to all devices
 * User requirement: "Iwathkala billpath wenama penwanna ema bill awashanam yali wikunum bill walata ekathu karanna hadanna"
 */
export async function restoreBillOnServer(
  billId: string,
  deductStock: boolean = true,
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/restore-bill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, billId, deductStock }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Failed to restore bill on server:', err);
    return false;
  }
}

/**
 * Permanently removes a bill from the trash on the server
 */
export async function permanentDeleteBillOnServer(
  billId: string,
  targetPhone?: string
): Promise<boolean> {
  try {
    const phone = targetPhone || getActiveStorePhone();
    const res = await fetch('/api/sync/permanent-delete-bill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, billId }),
    });
    const data = await res.json();
    if (data?.success) {
      updateStatus({ lastSyncedAt: new Date().toISOString(), serverOnline: true, error: null });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Failed to permanently delete bill on server:', err);
    return false;
  }
}

/**
 * Toggles whether the store's stock list is published to the shared multi-store Online Store.
 * Atomically syncs current store settings & items so registered stores' items appear immediately.
 */
export async function toggleStoreOnlineStoreOnServer(
  enableOnlineStore: boolean,
  targetPhone?: string,
  settingsOverride?: StoreSettings,
  itemsOverride?: Item[]
): Promise<{
  success: boolean;
  enableOnlineStore?: boolean;
  publishedItemCount?: number;
  totalItemCount?: number;
}> {
  try {
    const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
    if (!phone) return { success: false };

    await flushPendingStoreRegistrations().catch(() => {});

    const stamp = settingsOverride?.onlineStoreUpdatedAt || new Date().toISOString();
    const rawCurrentSettings: StoreSettings = settingsOverride
      ? { ...loadStoreSettings(phone), ...settingsOverride, enableOnlineStore, onlineStoreUpdatedAt: stamp }
      : { ...loadStoreSettings(phone), enableOnlineStore, onlineStoreUpdatedAt: stamp };
    const cleanState = sanitizeNonPrimaryStoreSettings(rawCurrentSettings, phone);
    const currentSettings = cleanState.settings;

    withSuppressedStorageSync(() => {
      saveStoreSettings(currentSettings, phone);
    });

    const sourceItems = Array.isArray(itemsOverride) ? itemsOverride : loadItems(phone);
    const localItems = stripLeakedSahanyaItems(
      sourceItems
        .filter((it) => it && !isTestItem(it) && !hasLettersInBarcode(it.barcode))
        .map((it) => ({ ...it, barcode: sanitizeConcatenatedBarcode(it.barcode) })),
      phone,
      cleanState.hadLeak
    ).items;
    const localDeletedItemIds = getDeletedItemIds(phone);

    const res = await fetch('/api/online-store/toggle-store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        enableOnlineStore,
        settings: currentSettings,
        items: localItems,
        deletedItemIds: localDeletedItemIds,
      }),
    });
    const data = await res.json();
    if (data?.success) {
      const canonicalSettings = data.settings
        ? mergeStoreSettingsSafely(currentSettings, data.settings, phone)
        : currentSettings;
      withSuppressedStorageSync(() => {
        saveStoreSettings(canonicalSettings, phone);
      });
      window.dispatchEvent(
        new CustomEvent('sahanya_data_synced', {
          detail: { settings: canonicalSettings, phone, immediate: true },
        })
      );
    }
    return {
      success: Boolean(data?.success),
      enableOnlineStore: data?.enableOnlineStore,
      publishedItemCount: typeof data?.publishedItemCount === 'number' ? data.publishedItemCount : undefined,
      totalItemCount: typeof data?.totalItemCount === 'number' ? data.totalItemCount : undefined,
    };
  } catch (err) {
    console.warn('Failed to toggle online store status on server:', err);
    return { success: false };
  }
}

/**
 * Developer Master Admin toggle for showing/hiding the "තොග විකුණුම්" (Wholesale Sales) tab
 * inside Stock Management for a specific store or ALL stores.
 */
export async function toggleStoreWholesaleOnServer(
  enableWholesaleTab: boolean,
  targetPhone: string | 'ALL',
  masterPhone: string
): Promise<{
  success: boolean;
  enableWholesaleTab?: boolean;
  updatedPhones?: string[];
  wholesaleTabUpdatedAt?: string;
}> {
  try {
    const res = await fetch('/api/master/toggle-wholesale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        masterPhone: cleanPhoneDigits(masterPhone),
        targetPhone: targetPhone === 'ALL' ? 'ALL' : cleanPhoneDigits(targetPhone),
        enableWholesaleTab: Boolean(enableWholesaleTab),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      return { success: false };
    }

    const activePhone = cleanPhoneDigits(getActiveStorePhone());
    const stamp = data.wholesaleTabUpdatedAt || new Date().toISOString();
    const affectedPhones: string[] =
      targetPhone === 'ALL'
        ? Array.isArray(data.updatedPhones)
          ? data.updatedPhones
          : [activePhone]
        : [cleanPhoneDigits(targetPhone)];

    for (const p of affectedPhones) {
      if (!p) continue;
      const cur = loadStoreSettings(p);
      const nextSettings: StoreSettings = {
        ...cur,
        enableWholesaleTab: Boolean(enableWholesaleTab),
        wholesaleTabUpdatedAt: stamp,
      };
      withSuppressedStorageSync(() => {
        saveStoreSettings(nextSettings, p);
      });
      if (p === activePhone) {
        window.dispatchEvent(
          new CustomEvent('sahanya_data_synced', {
            detail: { settings: nextSettings, phone: p, immediate: true },
          })
        );
      }
    }

    return {
      success: true,
      enableWholesaleTab: Boolean(data.enableWholesaleTab),
      updatedPhones: data.updatedPhones,
      wholesaleTabUpdatedAt: stamp,
    };
  } catch (err) {
    console.warn('Failed to toggle wholesale tab status on server:', err);
    return { success: false };
  }
}

/**
 * Fetches online orders specifically for the logged-in registered store
 */
export async function fetchStoreOnlineOrders(targetPhone?: string): Promise<OnlineOrder[]> {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  if (!phone) return [];
  try {
    await flushPendingOrderStatusUpdates(phone);
    const res = await fetch(`/api/online-store/store-orders?phone=${encodeURIComponent(phone)}&_t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
    });
    const data = await res.json();
    if (data?.success && Array.isArray(data.orders)) {
      const { orders } = mergeAndSaveIncomingOrders(data.orders, phone, { notifyOnNewPending: true });
      return orders;
    }
  } catch (err) {
    console.warn('Failed to fetch online orders from server:', err);
  }
  return loadOnlineOrders(phone);
}

/**
 * Updates online order status for a specific store on server and locally
 * Automatically queues the update for background retry if offline or the request fails.
 */
export async function updateOnlineOrderStatusOnServer(
  orderId: string,
  status?: OnlineOrderStatus,
  convertedBillId?: string,
  targetPhone?: string,
  options?: { markPrinted?: boolean; billPrintedAt?: string; completedBill?: Bill }
): Promise<OnlineOrder | null> {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const deviceId = getDeviceId();
  const sessionId = getSessionInstanceId();
  const nowIso = new Date().toISOString();

  if (status && status !== 'pending') {
    markOrderHandledLocally(orderId);
  }

  const queueEntry: PendingOrderStatusUpdate = {
    phone,
    orderId,
    deviceId,
    sessionId,
    updatedAt: nowIso,
    ...(status ? { status } : {}),
    ...(convertedBillId ? { convertedBillId } : {}),
    ...(options?.markPrinted ? { markPrinted: true } : {}),
    ...(options?.billPrintedAt ? { billPrintedAt: options.billPrintedAt } : {}),
    ...(options?.completedBill ? { completedBill: options.completedBill } : {}),
  };

  try {
    const res = await fetch('/api/online-store/order-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone,
        orderId,
        deviceId,
        sessionId,
        ...(status ? { status } : {}),
        ...(convertedBillId ? { convertedBillId } : {}),
        ...(options?.markPrinted ? { markPrinted: true } : {}),
        ...(options?.billPrintedAt ? { billPrintedAt: options.billPrintedAt } : {}),
        ...(options?.completedBill ? { completedBill: options.completedBill } : {}),
      }),
    });
    if (!res.ok) {
      if (res.status !== 404 && res.status !== 400) {
        enqueuePendingOrderStatusUpdate(queueEntry);
      }
      return null;
    }
    const data = await res.json();
    if (data?.success && data.order) {
      removePendingOrderStatusUpdate(phone, orderId);
      if (data.order.status && data.order.status !== 'pending') {
        markOrderHandledLocally(orderId);
      }
      withSuppressedStorageSync(() => {
        if (Array.isArray(data.updatedItems) && data.updatedItems.length > 0) {
          applyUpdatedItemsDeltaLocally(data.updatedItems, phone);
        } else if (Array.isArray(data.items) && data.items.length > 0) {
          saveItems(data.items, phone);
        }
        if (data.bill && data.bill.id) {
          const currentBills = loadBills(phone);
          if (!currentBills.some((b) => b && b.id === data.bill.id)) {
            appendBill(data.bill, phone);
          }
        }
      });
      mergeAndSaveIncomingOrders([data.order], phone, {
        notifyOnNewPending: false,
        forceSave: true,
      });
      return data.order;
    }
    enqueuePendingOrderStatusUpdate(queueEntry);
  } catch (err) {
    console.warn('Failed to update order status on server (queued for retry):', err);
    enqueuePendingOrderStatusUpdate(queueEntry);
  }
  return null;
}

