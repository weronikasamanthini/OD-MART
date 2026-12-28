import * as XLSX from 'xlsx';
import { Item, Bill, DeletedBill, StoreSettings, CreditCustomer, CreditSettlement, PaymentMethod, Employee, Supplier, SupplierPaymentRecord, ExpenseRecord, BankTransactionRecord, BankTransactionType, CustomBankRecord, HeldBill, DraftCartData, PayrollPaymentRecord, OnlineOrder } from '../types';
import { INITIAL_ITEMS, DEFAULT_STORE_SETTINGS, DEFAULT_MASTER_SETTINGS, SAHANYA_STORE_SETTINGS } from '../data/initialCatalog';
import { saveCompressed, loadCompressed } from './compression';
import { getDeviceTerminalCode } from './deviceHelper';

const ITEMS_STORAGE_KEY = 'lanka_pos_items_v2';
const BILLS_STORAGE_KEY = 'lanka_pos_bills_v2';
const SETTINGS_STORAGE_KEY = 'lanka_pos_settings_v2';
const CUSTOMERS_STORAGE_KEY = 'lanka_pos_customers_v2';
const SETTLEMENTS_STORAGE_KEY = 'lanka_pos_settlements_v2';
const EMPLOYEES_STORAGE_KEY = 'lanka_pos_employees_v2';
const PAYROLLS_STORAGE_KEY = 'lanka_pos_payrolls_v1';
const SUPPLIERS_STORAGE_KEY = 'lanka_pos_suppliers_v1';
const SUPPLIER_PAYMENTS_STORAGE_KEY = 'lanka_pos_supplier_payments_v1';
const EXPENSES_STORAGE_KEY = 'lanka_pos_expenses_v1';
const BANK_TRANSACTIONS_STORAGE_KEY = 'lanka_pos_bank_transactions_v1';
const CUSTOM_BANKS_STORAGE_KEY = 'lanka_pos_custom_banks_v1';
const HELD_BILLS_STORAGE_KEY = 'lanka_pos_held_bills_v1';
const DRAFT_CART_STORAGE_KEY = 'lanka_pos_draft_cart_v1';
const ONLINE_ORDERS_STORAGE_KEY = 'lanka_pos_online_orders_v1';
const CURRENT_USER_KEY = 'lanka_pos_current_user';
const VAULT_STORAGE_KEY = 'lanka_pos_vault_items_backup';
export const ACTIVE_STORE_PHONE_KEY = 'lanka_pos_active_store_phone';

export const PRIMARY_STORE_PHONE = '0777535270'; // Registered store: Sahanya Cool House
export const SHARED_STORE_PHONE = '0761402409';  // Developer Master App: OD MART
export const MASTER_DEVELOPER_PHONE = SHARED_STORE_PHONE;

export function cleanPhoneDigits(raw: string | null | undefined): string {
  if (!raw) return '';
  let digits = String(raw).replace(/[^0-9]/g, '');
  if (digits.startsWith('0094') && digits.length === 13) {
    digits = '0' + digits.substring(4);
  } else if (digits.startsWith('94') && digits.length === 11) {
    digits = '0' + digits.substring(2);
  } else if (digits.length === 9) {
    digits = '0' + digits;
  }
  return digits;
}

/**
 * Resolves the effective store phone partition.
 * Falls back to getActiveStorePhone() when empty so Master App defaults to 0761402409 (OD MART)
 * while existing 0777535270 (Sahanya Cool House) partitions remain completely preserved.
 */
export function getEffectiveStorePhone(phoneOverride?: string | null): string {
  const p = cleanPhoneDigits(phoneOverride);
  if (p) return p;
  const active = cleanPhoneDigits(getActiveStorePhone());
  return active || SHARED_STORE_PHONE;
}

export function isMasterStore(phoneOverride?: string | null): boolean {
  return getEffectiveStorePhone(phoneOverride) === SHARED_STORE_PHONE;
}

export function isPrimaryStore(phoneOverride?: string | null): boolean {
  return getEffectiveStorePhone(phoneOverride) === PRIMARY_STORE_PHONE;
}

/**
 * Returns currently active store phone or defaults to OD MART Master App (0761402409)
 * while preserving any existing Sahanya Cool House (0777535270) local sessions.
 */
export function getActiveStorePhone(): string {
  try {
    const saved = cleanPhoneDigits(localStorage.getItem(ACTIVE_STORE_PHONE_KEY));
    // One-time migration: switch legacy pre-OD-MART default (0777535270) on root URL to OD MART (0761402409)
    // without touching any 0777535270 stock/bills partitions or explicit ?store= links.
    const migratedFlagKey = 'lanka_pos_odmart_master_migrated_v1';
    if (!localStorage.getItem(migratedFlagKey)) {
      localStorage.setItem(migratedFlagKey, '1');
      let urlHasStoreParam = false;
      try {
        urlHasStoreParam = Boolean(cleanPhoneDigits(new URLSearchParams(window.location.search).get('store')));
      } catch {}
      if (!urlHasStoreParam && saved === PRIMARY_STORE_PHONE) {
        localStorage.setItem(ACTIVE_STORE_PHONE_KEY, SHARED_STORE_PHONE);
        return SHARED_STORE_PHONE;
      }
    }
    if (saved) return saved;
    const rawSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      const parsedPhone = cleanPhoneDigits(parsed?.phone);
      if (parsedPhone && parsedPhone !== PRIMARY_STORE_PHONE) return parsedPhone;
    }
    return SHARED_STORE_PHONE;
  } catch {
    return SHARED_STORE_PHONE;
  }
}

/**
 * Checks if user has explicitly entered and confirmed a store phone on this device
 */
export function hasExplicitStorePhone(): boolean {
  try {
    return !!localStorage.getItem(ACTIVE_STORE_PHONE_KEY);
  } catch {
    return false;
  }
}

/**
 * Sets active store phone for complete database isolation across devices
 */
export function setActiveStorePhone(phone: string): void {
  try {
    const clean = cleanPhoneDigits(phone);
    if (clean) {
      localStorage.setItem(ACTIVE_STORE_PHONE_KEY, clean);
    } else {
      localStorage.removeItem(ACTIVE_STORE_PHONE_KEY);
    }
    window.dispatchEvent(new CustomEvent('sahanya_store_phone_changed', { detail: { phone: clean } }));
  } catch (e) {
    console.error('Failed to set active store phone:', e);
  }
}

/**
 * Generates phone-isolated storage keys.
 * Each phone number gets its own completely isolated partition.
 */
export function getStorageKey(baseKey: string, phoneOverride?: string | null): string {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  if (effectivePhone) {
    return `${baseKey}_p_${effectivePhone}`;
  }
  return baseKey;
}

/**
 * Returns all locally detected store phone partitions
 */
export function getAllRegisteredStorePhones(): string[] {
  try {
    const phones = new Set<string>();
    const active = getActiveStorePhone();
    if (active) phones.add(active);

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.includes('_p_')) {
        const match = key.match(/_p_(\d+)/);
        if (match && match[1]) {
          phones.add(match[1]);
        }
      } else if (
        key.startsWith('sahanya_login_pwd_') ||
        key.startsWith('sahanya_login_username_') ||
        key.startsWith('sahanya_pwd_')
      ) {
        const match = key.match(/_(\d{9,13})$/);
        if (match && match[1]) {
          phones.add(match[1]);
        }
      }
    }
    return Array.from(phones);
  } catch {
    return [];
  }
}

export interface LocalRegisteredAccount {
  storePhone: string;
  ownerName: string;
  storeName: string;
  usernameLower: string;
  storeNameLower: string;
  displayPhone?: string;
  createdAt: string;
}

const LOCAL_REGISTERED_ACCOUNTS_KEY = 'sahanya_registered_accounts_v1';
const PENDING_STORE_REGISTRATIONS_KEY = 'sahanya_pending_store_registrations_v1';

export function getLocalRegisteredAccounts(): LocalRegisteredAccount[] {
  try {
    const raw = localStorage.getItem(LOCAL_REGISTERED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalRegisteredAccount(account: Omit<LocalRegisteredAccount, 'usernameLower' | 'storeNameLower'>): void {
  try {
    const list = getLocalRegisteredAccounts();
    const cleanPhone = cleanPhoneDigits(account.storePhone);
    if (!cleanPhone) return;
    const prev = list.find((a) => cleanPhoneDigits(a.storePhone) === cleanPhone);
    const isMaster = cleanPhone === SHARED_STORE_PHONE;
    const isPrimary = cleanPhone === PRIMARY_STORE_PHONE;
    const safeIncomingOwner =
      account.ownerName && !isForeignBrandingForStore(cleanPhone, account.ownerName)
        ? String(account.ownerName).trim()
        : '';
    const safePrevOwner =
      prev?.ownerName && !isForeignBrandingForStore(cleanPhone, prev.ownerName)
        ? String(prev.ownerName).trim()
        : '';
    const safeIncomingStore =
      account.storeName && !isForeignBrandingForStore(cleanPhone, account.storeName)
        ? String(account.storeName).trim()
        : '';
    const safePrevStore =
      prev?.storeName && !isForeignBrandingForStore(cleanPhone, prev.storeName)
        ? String(prev.storeName).trim()
        : '';
    const resolvedOwner = String(
      safeIncomingOwner || safePrevOwner || safeIncomingStore || safePrevStore || (isMaster ? 'OD MART' : isPrimary ? PRIMARY_STORE_PHONE : `වෙළඳසැල (${cleanPhone})`)
    ).trim();
    const resolvedStore = String(safeIncomingStore || safePrevStore || resolvedOwner).trim();
    const rawIncDisp = cleanPhoneDigits(account.displayPhone);
    const cleanIncomingDisp =
      rawIncDisp && (isMaster || rawIncDisp !== SHARED_STORE_PHONE) && (isPrimary || isMaster || rawIncDisp !== PRIMARY_STORE_PHONE)
        ? rawIncDisp
        : '';
    const rawPrevDisp = cleanPhoneDigits(prev?.displayPhone);
    const cleanPrevDisp =
      rawPrevDisp && (isMaster || rawPrevDisp !== SHARED_STORE_PHONE) && (isPrimary || isMaster || rawPrevDisp !== PRIMARY_STORE_PHONE)
        ? rawPrevDisp
        : '';
    const resolvedDisplayPhone =
      cleanIncomingDisp ||
      (!isForeignBrandingForStore(cleanPhone, account.displayPhone) ? account.displayPhone : '') ||
      cleanPrevDisp ||
      (!isForeignBrandingForStore(cleanPhone, prev?.displayPhone) ? prev?.displayPhone : '') ||
      '';
    const usernameLower = (resolvedOwner || resolvedStore).toLowerCase();
    const storeNameLower = (resolvedStore || resolvedOwner).toLowerCase();
    const record: LocalRegisteredAccount = {
      ...prev,
      ...account,
      storePhone: cleanPhone,
      ownerName: resolvedOwner,
      storeName: resolvedStore,
      displayPhone: resolvedDisplayPhone,
      usernameLower,
      storeNameLower,
    };
    const isVirtual88 = (p: string) => /^88\d{8}$/.test(p);
    const filtered = list.filter((a) => {
      const aPhone = cleanPhoneDigits(a.storePhone);
      if (!aPhone || aPhone === cleanPhone) return false;
      const aDisp = cleanPhoneDigits(a.displayPhone);
      if (cleanIncomingDisp && aDisp === cleanIncomingDisp && isVirtual88(aPhone) && !isVirtual88(cleanPhone)) {
        return false;
      }
      if (cleanIncomingDisp && aPhone === cleanIncomingDisp && isVirtual88(cleanPhone)) {
        return false;
      }
      return true;
    });
    filtered.push(record);
    localStorage.setItem(LOCAL_REGISTERED_ACCOUNTS_KEY, JSON.stringify(filtered));
  } catch (e) {
    console.error('Failed to save local registered account:', e);
  }
}

export function findLocalRegisteredAccount(usernameOrPhone: string): LocalRegisteredAccount | null {
  const raw = (usernameOrPhone || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const digits = cleanPhoneDigits(raw);
  const list = getLocalRegisteredAccounts();
  return (
    list.find(
      (a) =>
        (digits && cleanPhoneDigits(a.storePhone) === digits) ||
        (digits && a.displayPhone && cleanPhoneDigits(a.displayPhone) === digits) ||
        a.usernameLower === lower ||
        a.storeNameLower === lower ||
        a.ownerName.trim().toLowerCase() === lower ||
        a.storeName.trim().toLowerCase() === lower
    ) || null
  );
}

export interface PendingStoreRegistration {
  ownerName: string;
  storeName: string;
  phone: string;
  address: string;
  logoUrl?: string;
  enableOnlineStore?: boolean;
  onlineStoreUpdatedAt?: string;
  password: string;
  preferredStoreId: string;
  createdAt: string;
}

export function getPendingStoreRegistrations(): PendingStoreRegistration[] {
  try {
    const raw = localStorage.getItem(PENDING_STORE_REGISTRATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function queuePendingStoreRegistration(reg: PendingStoreRegistration): void {
  try {
    const list = getPendingStoreRegistrations().filter((r) => r.preferredStoreId !== reg.preferredStoreId);
    list.push(reg);
    localStorage.setItem(PENDING_STORE_REGISTRATIONS_KEY, JSON.stringify(list));
  } catch {}
}

export function clearPendingStoreRegistration(preferredStoreId: string): void {
  try {
    const cleanTarget = cleanPhoneDigits(preferredStoreId);
    const list = getPendingStoreRegistrations().filter(
      (r) =>
        r.preferredStoreId !== preferredStoreId &&
        (!cleanTarget || (cleanPhoneDigits(r.preferredStoreId) !== cleanTarget && cleanPhoneDigits(r.phone) !== cleanTarget))
    );
    localStorage.setItem(PENDING_STORE_REGISTRATIONS_KEY, JSON.stringify(list));
  } catch {}
}

export interface PendingPasswordSync {
  phone: string;
  password?: string;
  loginUsername?: string;
  ownerName?: string;
  storeName?: string;
  updatedAt: string;
}

const PENDING_PASSWORD_SYNCS_KEY = 'sahanya_pending_password_syncs_v1';

export function getPendingPasswordSyncs(): PendingPasswordSync[] {
  try {
    const raw = localStorage.getItem(PENDING_PASSWORD_SYNCS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function queuePendingPasswordSync(entry: PendingPasswordSync): void {
  try {
    const cleanP = cleanPhoneDigits(entry.phone);
    if (!cleanP) return;
    const prev = getPendingPasswordSyncs().find((x) => cleanPhoneDigits(x.phone) === cleanP);
    const list = getPendingPasswordSyncs().filter((x) => cleanPhoneDigits(x.phone) !== cleanP);
    list.push({
      ...prev,
      ...entry,
      phone: cleanP,
      password: entry.password && !String(entry.password).startsWith('enc_') ? entry.password : prev?.password,
      loginUsername: entry.loginUsername || prev?.loginUsername,
      ownerName: entry.ownerName || prev?.ownerName,
      storeName: entry.storeName || prev?.storeName,
      updatedAt: entry.updatedAt || new Date().toISOString(),
    });
    localStorage.setItem(PENDING_PASSWORD_SYNCS_KEY, JSON.stringify(list));
  } catch {}
}

export function clearPendingPasswordSync(phone: string): void {
  try {
    const cleanTarget = cleanPhoneDigits(phone);
    if (!cleanTarget) return;
    const list = getPendingPasswordSyncs().filter((x) => cleanPhoneDigits(x.phone) !== cleanTarget);
    localStorage.setItem(PENDING_PASSWORD_SYNCS_KEY, JSON.stringify(list));
  } catch {}
}

export function removeLocalRegisteredAccount(storePhone: string): void {
  try {
    const cleanTarget = cleanPhoneDigits(storePhone);
    if (!cleanTarget) return;
    const list = getLocalRegisteredAccounts().filter(
      (a) => cleanPhoneDigits(a.storePhone) !== cleanTarget
    );
    localStorage.setItem(LOCAL_REGISTERED_ACCOUNTS_KEY, JSON.stringify(list));
  } catch {}
}

const MASTER_STORES_CACHE_KEY = 'sahanya_master_stores_cache_v1';

export function saveMasterStoresCache(stores: any[]): void {
  try {
    if (Array.isArray(stores)) {
      localStorage.setItem(MASTER_STORES_CACHE_KEY, JSON.stringify(stores));
    }
  } catch {}
}

export function loadMasterStoresCache(): any[] {
  try {
    const raw = localStorage.getItem(MASTER_STORES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((s) =>
      s && typeof s.loginPassword === 'string' && s.loginPassword.trim().startsWith('enc_')
        ? { ...s, loginPassword: '' }
        : s
    );
  } catch {
    return [];
  }
}

export function removeFromMasterStoresCache(storePhone: string): void {
  try {
    const cleanTarget = cleanPhoneDigits(storePhone);
    if (!cleanTarget) return;
    const cached = loadMasterStoresCache().filter(
      (s) => cleanPhoneDigits(s?.phone) !== cleanTarget
    );
    saveMasterStoresCache(cached);
  } catch {}
}

export function removeAllStoreLocalDataForPhone(storePhone: string): void {
  try {
    const cleanTarget = cleanPhoneDigits(storePhone);
    if (!cleanTarget || cleanTarget === SHARED_STORE_PHONE) return;
    removeLocalRegisteredAccount(cleanTarget);
    clearPendingStoreRegistration(cleanTarget);
    clearPendingPasswordSync(cleanTarget);
    removeFromMasterStoresCache(cleanTarget);

    const suffix = `_p_${cleanTarget}`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.endsWith(suffix) ||
        k === `sahanya_login_pwd_${cleanTarget}` ||
        k === `sahanya_pwd_${cleanTarget}` ||
        k === `sahanya_pwd_custom_${cleanTarget}` ||
        k === `sahanya_pwd_pending_sync_${cleanTarget}` ||
        k === `sahanya_login_username_${cleanTarget}`
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });

    if (getActiveStorePhone() === cleanTarget) {
      setActiveStorePhone(SHARED_STORE_PHONE);
    }
  } catch (e) {
    console.error('Failed to clean local store data:', e);
  }
}

export function getLocallyDiscoveredStoresForDirectory(): any[] {
  try {
    const map = new Map<string, any>();

    const sanitizeReadablePwd = (raw?: string | null): string => {
      const val = String(raw || '').trim();
      if (!val || val.startsWith('enc_')) return '';
      return val;
    };

    const upsert = (phone: string, patch: any) => {
      const p = cleanPhoneDigits(phone);
      if (!p) return;
      const isMaster = p === SHARED_STORE_PHONE;
      const isPrimary = p === PRIMARY_STORE_PHONE;
      const cleanPatchName =
        patch.storeName && !isForeignBrandingForStore(p, patch.storeName) && !isGenericStorePlaceholder(patch.storeName)
          ? patch.storeName
          : undefined;
      const cleanPatchUser =
        patch.username && !isForeignBrandingForStore(p, patch.username) && !isGenericStorePlaceholder(patch.username)
          ? patch.username
          : undefined;
      const cleanPatchDisp =
        patch.displayPhone && !isForeignBrandingForStore(p, patch.displayPhone)
          ? patch.displayPhone
          : undefined;
      const cleanPatchLogo =
        patch.logoUrl !== undefined &&
        (isMaster || !isMasterLogoPath(patch.logoUrl)) &&
        (isPrimary || (patch.logoUrl !== '/sahanya_logo.png' && patch.logoUrl !== '/sahanya_logo.svg'))
          ? patch.logoUrl
          : undefined;
      const cleanPatchPwd = sanitizeReadablePwd(patch.loginPassword);
      const prev = map.get(p) || {};
      const safePrevName =
        prev.storeName && !isForeignBrandingForStore(p, prev.storeName) ? prev.storeName : undefined;
      const safePrevUser =
        prev.username && !isForeignBrandingForStore(p, prev.username) ? prev.username : undefined;
      map.set(p, {
        ...prev,
        ...patch,
        phone: p,
        displayPhone: cleanPatchDisp || (prev.displayPhone && !isForeignBrandingForStore(p, prev.displayPhone) ? prev.displayPhone : '') || p,
        username: cleanPatchUser || safePrevUser || cleanPatchName || safePrevName || p,
        storeName: cleanPatchName || safePrevName || `වෙළඳසැල (${p})`,
        logoUrl:
          cleanPatchLogo !== undefined
            ? cleanPatchLogo
            : prev.logoUrl !== undefined && (isMaster || !isMasterLogoPath(prev.logoUrl)) && (isPrimary || prev.logoUrl !== '/sahanya_logo.png')
            ? prev.logoUrl
            : isMaster
            ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
            : isPrimary
            ? '/sahanya_logo.png'
            : '',
        isMasterApp: isMaster,
        isRegisteredStore: !isMaster,
        loginPassword: cleanPatchPwd || sanitizeReadablePwd(prev.loginPassword) || '',
        itemCount: typeof patch.itemCount === 'number' ? patch.itemCount : prev.itemCount || 0,
        totalStockQuantity:
          typeof patch.totalStockQuantity === 'number'
            ? patch.totalStockQuantity
            : prev.totalStockQuantity || 0,
        billCount: typeof patch.billCount === 'number' ? patch.billCount : prev.billCount || 0,
        customerCount: typeof patch.customerCount === 'number' ? patch.customerCount : prev.customerCount || 0,
        employeeCount: typeof patch.employeeCount === 'number' ? patch.employeeCount : prev.employeeCount || 0,
        totalSales: typeof patch.totalSales === 'number' ? patch.totalSales : prev.totalSales || 0,
        totalProfit: typeof patch.totalProfit === 'number' ? patch.totalProfit : prev.totalProfit || 0,
        enableOnlineStore: patch.enableOnlineStore !== undefined ? patch.enableOnlineStore : (prev.enableOnlineStore !== false),
        hasCustomPassword: Boolean(cleanPatchPwd || sanitizeReadablePwd(prev.loginPassword) || patch.hasCustomPassword || prev.hasCustomPassword),
        lastActive: patch.lastActive || prev.lastActive || new Date().toISOString(),
      });
    };

    // Always ensure Sahanya Cool House (0777535270) is present as a registered store
    upsert(PRIMARY_STORE_PHONE, {
      displayPhone: PRIMARY_STORE_PHONE,
      storeName: 'සහන්‍යා කූල් හවුස් (SAHANYA COOL HOUSE)',
      username: PRIMARY_STORE_PHONE,
      logoUrl: '/sahanya_logo.png',
    });

    // 1. Local registered accounts list
    for (const acc of getLocalRegisteredAccounts()) {
      const p = cleanPhoneDigits(acc.storePhone);
      if (!p) continue;
      let savedPwd = '';
      try {
        savedPwd = sanitizeReadablePwd(localStorage.getItem(`sahanya_login_pwd_${p}`));
      } catch {}
      upsert(p, {
        displayPhone: acc.displayPhone || p,
        storeName: acc.storeName || acc.ownerName,
        username: acc.ownerName || acc.storeName,
        loginPassword: savedPwd,
        lastActive: acc.createdAt,
      });
    }

    // 2. Pending offline store registrations
    for (const pending of getPendingStoreRegistrations()) {
      const p = cleanPhoneDigits(pending.phone || pending.preferredStoreId);
      if (!p) continue;
      upsert(p, {
        displayPhone: pending.phone || p,
        storeName: pending.storeName || pending.ownerName,
        username: pending.ownerName || pending.storeName,
        address: pending.address || '',
        logoUrl: pending.logoUrl || '',
        loginPassword: sanitizeReadablePwd(pending.password),
        enableOnlineStore: pending.enableOnlineStore !== false,
        lastActive: pending.createdAt,
      });
    }

    // 2b. Pending offline password / username changes not yet pushed to server
    for (const ps of getPendingPasswordSyncs()) {
      const p = cleanPhoneDigits(ps.phone);
      if (!p) continue;
      upsert(p, {
        ...(ps.storeName ? { storeName: ps.storeName } : {}),
        ...(ps.loginUsername || ps.ownerName ? { username: ps.loginUsername || ps.ownerName } : {}),
        ...(ps.password ? { loginPassword: sanitizeReadablePwd(ps.password), hasCustomPassword: true } : {}),
        lastActive: ps.updatedAt,
      });
    }

    // 3. Local partitioned settings/passwords in localStorage
    for (const p of getAllRegisteredStorePhones()) {
      const cleanP = cleanPhoneDigits(p);
      if (!cleanP) continue;
      try {
        const rawSettings = localStorage.getItem(`${SETTINGS_STORAGE_KEY}_p_${cleanP}`);
        const rawParsed = rawSettings ? JSON.parse(rawSettings) : null;
        const s =
          rawParsed && cleanP !== SHARED_STORE_PHONE
            ? sanitizeNonPrimaryStoreSettings(rawParsed, cleanP).settings
            : rawParsed;
        const savedPwd = sanitizeReadablePwd(localStorage.getItem(`sahanya_login_pwd_${cleanP}`));
        const savedUser =
          localStorage.getItem(`sahanya_login_username_${cleanP}`) ||
          localStorage.getItem(`sahanya_login_username_v2_p_${cleanP}`) ||
          '';
        const itemsKey = `${ITEMS_STORAGE_KEY}_p_${cleanP}`;
        const hasLocalItemsPartition = localStorage.getItem(itemsKey) !== null;
        const localItemsList = hasLocalItemsPartition ? loadItems(cleanP) : [];
        const validLocalItems = localItemsList.filter((it) => it && !isTestItem(it) && !hasLettersInBarcode(it.barcode));
        const localStockQtyTotal =
          Math.round(
            validLocalItems.reduce((sum, it) => sum + Math.max(0, Number(it.stockQuantity) || 0), 0) * 1000
          ) / 1000;
        if (s || savedPwd || savedUser || validLocalItems.length > 0) {
          const candSi = s?.storeNameSinhala && !isGenericStorePlaceholder(s.storeNameSinhala) ? s.storeNameSinhala : '';
          const candEn = s?.storeName && !isGenericStorePlaceholder(s.storeName) ? s.storeName : '';
          const sName =
            cleanP === SHARED_STORE_PHONE
              ? 'OD MART'
              : (candSi && !isForeignBrandingForStore(cleanP, candSi) ? candSi : '') ||
                (candEn && !isForeignBrandingForStore(cleanP, candEn) ? candEn : '') ||
                (s?.ownerName && !isForeignBrandingForStore(cleanP, s.ownerName) ? s.ownerName : '') ||
                '';
          const cleanSavedUser = savedUser && !isForeignBrandingForStore(cleanP, savedUser) ? savedUser : '';
          if (sName || savedPwd || cleanSavedUser || validLocalItems.length > 0) {
            upsert(cleanP, {
              displayPhone: s?.displayPhone || s?.phone || cleanP,
              storeName: sName || `වෙළඳසැල (${cleanP})`,
              username:
                cleanP === SHARED_STORE_PHONE
                  ? 'OD MART (Samantha)'
                  : cleanSavedUser || s?.loginUsername || s?.ownerName || sName || cleanP,
              address: s?.address || '',
              logoUrl: s?.logoUrl,
              loginPassword: savedPwd,
              enableOnlineStore: s?.enableOnlineStore !== false,
              ...(hasLocalItemsPartition
                ? { itemCount: validLocalItems.length, totalStockQuantity: localStockQtyTotal }
                : {}),
            });
          }
        }
      } catch {}
    }

    // 4. Online Store cached catalog stores (ensures stores visible in Online Store also appear in Master Admin & Sync)
    try {
      const rawOnlineCatalog = localStorage.getItem('online_store_catalog_cache_v1');
      if (rawOnlineCatalog) {
        const parsedCat = JSON.parse(rawOnlineCatalog);
        if (parsedCat && Array.isArray(parsedCat.stores)) {
          for (const st of parsedCat.stores) {
            const p = cleanPhoneDigits(st?.storePhone);
            if (!p) continue;
            upsert(p, {
              displayPhone: st?.displayPhone || p,
              storeName: st?.storeNameSinhala || st?.storeName,
              username: st?.storeName || st?.storeNameSinhala || p,
              address: st?.address || '',
              logoUrl: st?.logoUrl || '',
              enableOnlineStore: st?.enableOnlineStore !== false,
              ...(typeof st?.itemCount === 'number' ? { itemCount: st.itemCount } : {}),
              ...(typeof st?.totalStockQuantity === 'number' ? { totalStockQuantity: st.totalStockQuantity } : {}),
              lastActive: st?.lastSyncedAt || undefined,
            });
          }
        }
      }
    } catch {}

    const isPlaceholderDirName = (raw?: string): boolean => {
      const t = String(raw || '').trim();
      return (
        !t ||
        t === 'මගේ වෙළඳසැල' ||
        t.startsWith('වෙළඳසැල (') ||
        t.startsWith('ගබඩාව (') ||
        t.startsWith('Store (')
      );
    };
    const normDirName = (s: any): string => {
      const raw = String(s?.storeName || '').trim();
      if (isPlaceholderDirName(raw)) return '';
      return raw.replace(/\s+/g, ' ').toLowerCase();
    };
    const isVirtual88 = (p: string) => /^88\d{8}$/.test(p);

    const deduped: any[] = [];
    for (const s of map.values()) {
      const idS = cleanPhoneDigits(s.phone);
      const dispS = cleanPhoneDigits(s.displayPhone);
      const nameS = normDirName(s);
      const matchIdx = deduped.findIndex((u) => {
        const idU = cleanPhoneDigits(u.phone);
        if (idU === idS) return true;
        if (idU === SHARED_STORE_PHONE || idS === SHARED_STORE_PHONE) return false;
        if (!isVirtual88(idU) && !isVirtual88(idS)) return false;
        const dispU = cleanPhoneDigits(u.displayPhone);
        if (dispU.length >= 9 && dispU === idS) return true;
        if (dispS.length >= 9 && dispS === idU) return true;
        const nameU = normDirName(u);
        if (dispU.length >= 9 && dispS.length >= 9 && dispU === dispS) {
          if ((nameU && nameS && nameU === nameS) || !nameU || !nameS) {
            return true;
          }
        }
        if (nameU && nameS && nameU === nameS) {
          const realDispU = dispU.length >= 9 && !isVirtual88(dispU);
          const realDispS = dispS.length >= 9 && !isVirtual88(dispS);
          if (realDispU && realDispS && dispU !== dispS) return false;
          if (!realDispU || !realDispS) return true;
        }
        return false;
      });
      if (matchIdx < 0) {
        deduped.push(s);
      } else {
        const prev = deduped[matchIdx];
        const prevId = cleanPhoneDigits(prev.phone);
        const preferIncoming =
          (idS === PRIMARY_STORE_PHONE && prevId !== PRIMARY_STORE_PHONE) ||
          (isVirtual88(prevId) && !isVirtual88(idS)) ||
          ((s.itemCount || 0) > (prev.itemCount || 0));
        const win = preferIncoming ? s : prev;
        const lose = preferIncoming ? prev : s;
        deduped[matchIdx] = {
          ...lose,
          ...win,
          storeName: !isPlaceholderDirName(win.storeName) ? win.storeName : lose.storeName,
          displayPhone: cleanPhoneDigits(win.displayPhone) && !isVirtual88(cleanPhoneDigits(win.displayPhone))
            ? win.displayPhone
            : lose.displayPhone,
          username: win.username || lose.username,
          loginPassword: win.loginPassword || lose.loginPassword,
          logoUrl: win.logoUrl || lose.logoUrl,
          address: win.address || lose.address,
        };
      }
    }

    return deduped;
  } catch {
    return [];
  }
}

export function ensureSequentialItemNumbers(items: Item[]): Item[] {
  // If items already have unique positive item numbers, preserve them without resetting
  const hasValidNumbers =
    items.length > 0 &&
    items.every((i) => typeof i.itemNumber === 'number' && i.itemNumber > 0);
  if (hasValidNumbers) {
    const set = new Set(items.map((i) => i.itemNumber));
    if (set.size === items.length) {
      return items;
    }
  }
  return items.map((item, idx) => ({
    ...item,
    itemNumber: item.itemNumber && item.itemNumber > 0 ? item.itemNumber : idx + 1,
  }));
}

export function renumberAllItems(items: Item[], phoneOverride?: string | null): Item[] {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  const updated = items
    .filter((item) => isItemBelongingToStore(item, effectivePhone))
    .map((item, idx) => ({
      ...item,
      itemNumber: idx + 1,
      storePhone: effectivePhone,
    }));
  try {
    const key = getStorageKey(ITEMS_STORAGE_KEY, effectivePhone);
    saveCompressed(key, JSON.stringify(updated));
    if (isPrimaryStore(effectivePhone) && key !== ITEMS_STORAGE_KEY) {
      saveCompressed(ITEMS_STORAGE_KEY, JSON.stringify(updated));
    }
    notifyStorageChanged();
  } catch (e) {
    console.error('Failed to save renumbered items to storage:', e);
  }
  return updated;
}

// Storage change listener to trigger instant server push
let onStorageChangeCallback: (() => void) | null = null;
let suppressSyncNotification = false;

export function registerStorageChangeSync(cb: () => void) {
  onStorageChangeCallback = cb;
}

/**
 * Executes a callback while suppressing any outgoing sync triggers.
 * Used when saving items, bills, and settings received from the server.
 */
export function withSuppressedStorageSync<T>(fn: () => T): T {
  const previous = suppressSyncNotification;
  suppressSyncNotification = true;
  try {
    return fn();
  } finally {
    suppressSyncNotification = previous;
  }
}

export function notifyStorageChanged() {
  try {
    if (!suppressSyncNotification && onStorageChangeCallback) {
      onStorageChangeCallback();
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
    }
  } catch (e) {
    console.warn('Storage change notification error:', e);
  }
}

const SAHANYA_SEED_NAME_BY_BC_OR_ID = new Map<string, string>(
  INITIAL_ITEMS.flatMap((it) => {
    const entries: [string, string][] = [];
    const nm = String(it?.nameSinhala || '').trim().toLowerCase();
    if (!nm) return entries;
    if (it.id) entries.push([String(it.id), nm]);
    if (it.barcode) entries.push([String(it.barcode).trim().toLowerCase(), nm]);
    return entries;
  })
);

export function isSahanyaBrandingText(raw?: string | null): boolean {
  const low = String(raw || '').trim().toLowerCase();
  if (!low) return false;
  return low.includes('sahanya') || low.includes('සහන්‍යා') || low.includes(PRIMARY_STORE_PHONE);
}

export function isMasterBrandingText(raw?: string | null): boolean {
  const low = String(raw || '').trim().toLowerCase();
  if (!low) return false;
  return (
    low.includes('od mart') ||
    low.includes('od mard') ||
    low.includes('odmart') ||
    low.includes('developer master pos') ||
    low.includes(SHARED_STORE_PHONE)
  );
}

export function isMasterLogoPath(url?: string | null): boolean {
  const u = String(url || '').trim();
  return u === '/odmart_logo.svg' || u === '/assets/aistudio/image_10ea051__1__2926d5ad.jpg';
}

export function isForeignBrandingForStore(phone?: string | null, raw?: string | null): boolean {
  const eff = cleanPhoneDigits(phone);
  if (eff === SHARED_STORE_PHONE) return isSahanyaBrandingText(raw);
  if (eff === PRIMARY_STORE_PHONE) return isMasterBrandingText(raw);
  return isSahanyaBrandingText(raw) || isMasterBrandingText(raw);
}

export function isGenericStorePlaceholder(raw?: string | null): boolean {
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

export function hasSahanyaSettingsLeak(settings: any, phone?: string | null): boolean {
  const eff = cleanPhoneDigits(phone);
  if (!settings || eff === PRIMARY_STORE_PHONE || eff === SHARED_STORE_PHONE) return false;
  const sPhone = cleanPhoneDigits(settings.phone);
  const dPhone = cleanPhoneDigits(settings.displayPhone);
  const addr = String(settings.address || '').toLowerCase();
  return (
    isSahanyaBrandingText(settings.storeName) ||
    isSahanyaBrandingText(settings.storeNameSinhala) ||
    isSahanyaBrandingText(settings.ownerName) ||
    isSahanyaBrandingText(settings.loginUsername) ||
    addr.includes('main street, deniyaya') ||
    addr.includes('ප්‍රධාන වීදිය, දෙනියාය') ||
    String(settings.logoUrl || '').trim() === '/sahanya_logo.png' ||
    sPhone === PRIMARY_STORE_PHONE ||
    dPhone === PRIMARY_STORE_PHONE
  );
}

export function hasMasterSettingsLeak(settings: any, phone?: string | null): boolean {
  const eff = cleanPhoneDigits(phone);
  if (!settings || eff === SHARED_STORE_PHONE) return false;
  const sPhone = cleanPhoneDigits(settings.phone);
  const dPhone = cleanPhoneDigits(settings.displayPhone);
  const waPhone = cleanPhoneDigits(settings.whatsapp);
  return (
    isMasterBrandingText(settings.storeName) ||
    isMasterBrandingText(settings.storeNameSinhala) ||
    isMasterBrandingText(settings.ownerName) ||
    isMasterBrandingText(settings.loginUsername) ||
    isMasterBrandingText(settings.tagline) ||
    settings.cashierName === 'OD MART Admin' ||
    isMasterLogoPath(settings.logoUrl) ||
    sPhone === SHARED_STORE_PHONE ||
    dPhone === SHARED_STORE_PHONE ||
    waPhone === SHARED_STORE_PHONE
  );
}

export function hasForeignSettingsLeak(settings: any, phone?: string | null): boolean {
  return hasSahanyaSettingsLeak(settings, phone) || hasMasterSettingsLeak(settings, phone);
}

export function sanitizeNonPrimaryStoreSettings<T extends Partial<StoreSettings>>(
  settings: T,
  phoneOverride?: string | null
): { settings: T; changed: boolean; hadLeak: boolean } {
  const eff = cleanPhoneDigits(phoneOverride);
  if (!settings || !eff || eff === SHARED_STORE_PHONE) {
    return { settings, changed: false, hadLeak: false };
  }
  const isSahanya = eff === PRIMARY_STORE_PHONE;
  const hadLeak = hasSahanyaSettingsLeak(settings, eff);
  let changed = false;
  const next: any = { ...settings };

  const regAcc = findLocalRegisteredAccount(eff);
  const pendingReg = getPendingStoreRegistrations().find(
    (r) => cleanPhoneDigits(r.phone) === eff || cleanPhoneDigits(r.preferredStoreId) === eff
  );
  const masterCached = loadMasterStoresCache().find((m) => cleanPhoneDigits(m?.phone) === eff);
  const pickClean = (...cands: any[]): string => {
    for (const c of cands) {
      const s = String(c || '').trim();
      if (!s || isGenericStorePlaceholder(s) || isForeignBrandingForStore(eff, s)) continue;
      return s;
    }
    return '';
  };

  if (isForeignBrandingForStore(eff, next.storeNameSinhala) || !next.storeNameSinhala || isGenericStorePlaceholder(next.storeNameSinhala)) {
    const healed =
      pickClean(
        next.storeName,
        pendingReg?.storeName,
        regAcc?.storeName,
        masterCached?.storeName,
        next.loginUsername,
        next.ownerName,
        pendingReg?.ownerName,
        regAcc?.ownerName
      ) || (isSahanya ? 'සහන්‍යා කූල් හවුස්' : `වෙළඳසැල (${eff})`);
    if (next.storeNameSinhala !== healed) {
      next.storeNameSinhala = healed;
      changed = true;
    }
  }
  if (isForeignBrandingForStore(eff, next.storeName) || !next.storeName || isGenericStorePlaceholder(next.storeName)) {
    const healed =
      pickClean(
        next.storeNameSinhala,
        pendingReg?.storeName,
        regAcc?.storeName,
        masterCached?.storeName,
        next.ownerName,
        next.loginUsername,
        pendingReg?.ownerName,
        regAcc?.ownerName
      ) ||
      (isSahanya ? 'SAHANYA COOL HOUSE' : next.storeNameSinhala) ||
      `වෙළඳසැල (${eff})`;
    if (next.storeName !== healed) {
      next.storeName = healed;
      changed = true;
    }
  }
  if (isForeignBrandingForStore(eff, next.ownerName)) {
    next.ownerName =
      pickClean(pendingReg?.ownerName, regAcc?.ownerName, masterCached?.username, next.storeName, next.storeNameSinhala) ||
      (isSahanya ? PRIMARY_STORE_PHONE : `වෙළඳසැල (${eff})`);
    changed = true;
  }
  if (isForeignBrandingForStore(eff, next.loginUsername)) {
    next.loginUsername =
      pickClean(pendingReg?.ownerName, regAcc?.ownerName, masterCached?.username, next.ownerName, next.storeName) ||
      (isSahanya ? PRIMARY_STORE_PHONE : `වෙළඳසැල (${eff})`);
    changed = true;
  }
  if (!isSahanya) {
    const addrStr = String(next.address || '');
    if (addrStr.includes('Main Street, Deniyaya') || addrStr.includes('ප්‍රධාන වීදිය, දෙනියාය')) {
      next.address = pendingReg?.address || '';
      changed = true;
    }
    if (String(next.city || '').trim().toUpperCase() === 'DENIYAYA') {
      next.city = '';
      changed = true;
    }
    if (isSahanyaBrandingText(next.tagline) || String(next.tagline || '').includes('නැවුම් මස් සහ')) {
      next.tagline = '';
      changed = true;
    }
  }
  if (isMasterBrandingText(next.tagline)) {
    next.tagline = '';
    changed = true;
  }
  const logoTrim = String(next.logoUrl || '').trim();
  if (isMasterLogoPath(logoTrim) || (!isSahanya && (logoTrim === '/sahanya_logo.png' || logoTrim === '/sahanya_logo.svg'))) {
    next.logoUrl = isSahanya ? '/sahanya_logo.png' : pendingReg?.logoUrl || '';
    changed = true;
  }
  const sPhone = cleanPhoneDigits(next.phone);
  if (!next.phone || sPhone === SHARED_STORE_PHONE || (!isSahanya && sPhone === PRIMARY_STORE_PHONE)) {
    next.phone = eff;
    changed = true;
  }
  const dPhone = cleanPhoneDigits(next.displayPhone);
  if (dPhone === SHARED_STORE_PHONE || (!isSahanya && dPhone === PRIMARY_STORE_PHONE)) {
    const regDisp = cleanPhoneDigits(regAcc?.displayPhone);
    next.displayPhone =
      regAcc?.displayPhone && regDisp !== SHARED_STORE_PHONE && (isSahanya || regDisp !== PRIMARY_STORE_PHONE)
        ? regAcc.displayPhone
        : eff;
    changed = true;
  }
  const waPhone = cleanPhoneDigits(next.whatsapp);
  if (waPhone === SHARED_STORE_PHONE || (!isSahanya && waPhone === PRIMARY_STORE_PHONE)) {
    next.whatsapp = next.displayPhone || eff;
    changed = true;
  }
  if (next.cashierName === 'OD MART Admin' || (!isSahanya && next.cashierName === 'Sahanya Cashier')) {
    next.cashierName = next.ownerName || 'Cashier';
    changed = true;
  }

  return { settings: next as T, changed, hadLeak };
}

export function isSahanyaSeededItemLeak(it: any, forceBySettingsLeak = false): boolean {
  if (!it) return false;
  const id = String(it.id || '').trim();
  const bc = String(it.barcode || '').trim().toLowerCase();
  const nm = String(it.nameSinhala || '').trim().toLowerCase();
  const isSeededId = id.startsWith('item-202609') || id.startsWith('item-202610');
  if (isSeededId) {
    const refBcNm = bc ? SAHANYA_SEED_NAME_BY_BC_OR_ID.get(bc) : undefined;
    const refIdNm = id ? SAHANYA_SEED_NAME_BY_BC_OR_ID.get(id) : undefined;
    if ((refBcNm && nm && nm.includes(refBcNm.slice(0, 6))) || (refIdNm && nm && refIdNm === nm)) {
      return true;
    }
  }
  if (forceBySettingsLeak && bc && SAHANYA_SEED_NAME_BY_BC_OR_ID.has(bc)) {
    const refNm = SAHANYA_SEED_NAME_BY_BC_OR_ID.get(bc);
    if (refNm && nm === refNm) {
      return true;
    }
  }
  return false;
}

/**
 * Strict ownership check: if an item explicitly carries a storePhone,
 * it must match the target store partition. Untagged legacy items are kept
 * inside whichever partition they already belong to.
 */
export function isItemBelongingToStore(item: any, phoneOverride?: string | null): boolean {
  if (!item || typeof item !== 'object') return false;
  const eff = getEffectiveStorePhone(phoneOverride);
  const rawPhone = item.storePhone || item.spPhone;
  const itemPhone = cleanPhoneDigits(rawPhone);
  if (!itemPhone) return true;
  return itemPhone === eff;
}

export function getItemExactSignature(item: any): string {
  if (!item || typeof item !== 'object') return '';
  const bc = String(item.barcode || '').trim().toLowerCase();
  const ns = String(item.nameSinhala || '').trim().toLowerCase();
  const ne = String(item.nameEnglish || '').trim().toLowerCase();
  const sp = Number(item.sellingPrice) || 0;
  if (!bc && !ns && !ne) return '';
  return `${bc}::${ns}::${ne}::${sp.toFixed(2)}`;
}

export function getCrossStoreLeakedItemSignatures(targetPhone?: string | null): {
  ids: Set<string>;
  sigs: Set<string>;
} {
  const eff = getEffectiveStorePhone(targetPhone);
  const ids = new Set<string>();
  const sigs = new Set<string>();
  try {
    const prefix = `${ITEMS_STORAGE_KEY}_p_`;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const otherPhone = cleanPhoneDigits(k.slice(prefix.length));
      if (!otherPhone || otherPhone === eff) continue;
      const raw = loadCompressed(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const it of parsed) {
        if (!it || typeof it !== 'object') continue;
        // Skip items whose explicit owner is actually targetPhone
        const explicitOwner = cleanPhoneDigits(it.storePhone || it.spPhone);
        if (explicitOwner && explicitOwner === eff) continue;
        // Only treat items explicitly tagged to otherPhone OR non-legacy unique IDs as foreign ownership proof
        const idStr = String(it.id || '').trim();
        const isLegacySeed = idStr.startsWith('item-202609') || idStr.startsWith('item-202610');
        if (explicitOwner === otherPhone || !isLegacySeed) {
          if (idStr) ids.add(idStr);
          const sig = getItemExactSignature(it);
          if (sig) sigs.add(sig);
        }
      }
    }
  } catch {}
  return { ids, sigs };
}

export function runOneTimeCrossStoreSanitizer(): void {
  try {
    const flagKey = 'lanka_pos_isolation_sanitized_v2_9_22';
    if (localStorage.getItem(flagKey) === '1') return;

    const prefix = `${ITEMS_STORAGE_KEY}_p_`;
    const itemKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) itemKeys.push(k);
    }

    // Collect items strictly belonging to each partition and remove foreign-tagged / leaked Sahanya items
    for (const k of itemKeys) {
      const phone = cleanPhoneDigits(k.slice(prefix.length));
      if (!phone) continue;
      const raw = loadCompressed(k);
      if (!raw) continue;
      let parsed: any[];
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!Array.isArray(parsed)) continue;

      let changed = false;
      let cleaned = parsed.filter((it: any) => {
        if (!it || typeof it !== 'object') {
          changed = true;
          return false;
        }
        if (!isItemBelongingToStore(it, phone)) {
          changed = true;
          return false;
        }
        return true;
      });

      if (phone !== PRIMARY_STORE_PHONE) {
        const res = stripLeakedSahanyaItems(cleaned, phone, false);
        if (res.stripped) {
          cleaned = res.items;
          changed = true;
        }
      }

      if (changed) {
        saveCompressed(k, JSON.stringify(cleaned));
      }
    }

    // Remove legacy unpartitioned items key once primary partition already exists so it can never cross-leak
    if (localStorage.getItem(`${ITEMS_STORAGE_KEY}_p_${PRIMARY_STORE_PHONE}`)) {
      localStorage.removeItem(ITEMS_STORAGE_KEY);
    }

    // Clear stale global online store catalog cache so it refreshes cleanly per store
    localStorage.removeItem('online_store_catalog_cache_v1');

    // Clear legacy global image cache keys if any remain
    localStorage.removeItem('pos_item_image_cache_v1');
    localStorage.removeItem('pos_item_image_tried_v2');

    localStorage.setItem(flagKey, '1');
  } catch {}
}

export function stripLeakedSahanyaItems(
  items: Item[],
  phoneOverride?: string | null,
  forceBySettingsLeak = false
): { items: Item[]; stripped: boolean } {
  const eff = getEffectiveStorePhone(phoneOverride);
  if (!Array.isArray(items) || items.length === 0) {
    return { items: Array.isArray(items) ? items : [], stripped: false };
  }
  // Always strip items explicitly stamped with a different store's phone
  const ownItems = items.filter((it) => isItemBelongingToStore(it, eff));
  const foreignStripped = ownItems.length !== items.length;
  // Only PRIMARY_STORE_PHONE (0777535270 Sahanya Cool House) owns the Sahanya seeded catalog
  if (eff === PRIMARY_STORE_PHONE) {
    return { items: ownItems, stripped: foreignStripped };
  }
  let matchedCount = 0;
  for (const it of ownItems) {
    if (isSahanyaSeededItemLeak(it, forceBySettingsLeak)) {
      matchedCount += 1;
    }
  }
  if (matchedCount === 0) {
    return { items: ownItems, stripped: foreignStripped };
  }
  const cleaned = ownItems.filter((it) => !isSahanyaSeededItemLeak(it, forceBySettingsLeak));
  return { items: cleaned, stripped: foreignStripped || cleaned.length !== ownItems.length };
}

/**
 * Load items from local storage, with fallback to initial items.
 * If vault contains additional custom items, they are safely preserved.
 */
export function loadItems(phoneOverride?: string | null): Item[] {
  try {
    const effectivePhone = getEffectiveStorePhone(phoneOverride);
    const isPrimary = effectivePhone === PRIMARY_STORE_PHONE;
    const isMaster = effectivePhone === SHARED_STORE_PHONE;
    const key = getStorageKey(ITEMS_STORAGE_KEY, effectivePhone);
    let raw = loadCompressed(key);
    
    // Only primary store (0777535270) inherits unpartitioned default catalog (strictly filtered for ownership)
    if (!raw) {
      if (isPrimary) {
        const defaultRaw = loadCompressed(ITEMS_STORAGE_KEY);
        if (defaultRaw) {
          try {
            const defParsed = JSON.parse(defaultRaw);
            if (Array.isArray(defParsed)) {
              const safeDef = defParsed.filter((it: any) => it && isItemBelongingToStore(it, PRIMARY_STORE_PHONE));
              raw = JSON.stringify(safeDef);
              saveCompressed(key, raw);
            }
          } catch {}
        }
        if (!raw) {
          // Return default catalog without triggering saveItems/push to server
          return ensureSequentialItemNumbers(INITIAL_ITEMS);
        }
      } else {
        // Other phone numbers start with empty stock list - strictly isolated!
        return [];
      }
    }

    if (!raw) {
      return isPrimary ? ensureSequentialItemNumbers(INITIAL_ITEMS) : [];
    }

    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const filtered = parsed.filter((item: any) => {
        if (!item) return false;
        // Strict store ownership check: never show items explicitly owned by another store
        if (!isItemBelongingToStore(item, effectivePhone)) return false;
        // Purge items where barcode contains letters instead of digits or test items
        if (item.barcode && hasLettersInBarcode(item.barcode)) return false;
        if (isTestItem(item)) return false;
        return true;
      }).map((it: any) => sanitizeDelmoItem(it));

      const removedForeign = parsed.some((it: any) => it && !isItemBelongingToStore(it, effectivePhone));
      let finalItems = filtered;
      if (!isPrimary) {
        let settingsHadLeak = false;
        if (!isMaster) {
          try {
            const sKey = getStorageKey(SETTINGS_STORAGE_KEY, effectivePhone);
            const sRaw = localStorage.getItem(sKey);
            if (sRaw) {
              settingsHadLeak = hasSahanyaSettingsLeak(JSON.parse(sRaw), effectivePhone);
            }
          } catch {}
        }
        const stripRes = stripLeakedSahanyaItems(filtered, effectivePhone, settingsHadLeak);
        if (stripRes.stripped || removedForeign) {
          finalItems = stripRes.items;
          try {
            saveCompressed(key, JSON.stringify(finalItems));
          } catch {}
        }
      } else if (removedForeign) {
        try {
          saveCompressed(key, JSON.stringify(finalItems));
        } catch {}
      }

      // Fast bulk unrecord only if there are deleted records registered
      unrecordDeletedItemIdsBulk(finalItems, effectivePhone);
      return ensureSequentialItemNumbers(finalItems);
    }
    return isPrimary ? ensureSequentialItemNumbers(INITIAL_ITEMS.map((it) => sanitizeDelmoItem(it))) : [];
  } catch (e) {
    console.error('Failed to load items from storage:', e);
    return isPrimaryStore(phoneOverride) ? ensureSequentialItemNumbers(INITIAL_ITEMS) : [];
  }
}

/**
 * Detects if a barcode contains letters (English or Sinhala characters) instead of pure numeric digits.
 */
export function hasLettersInBarcode(barcode?: string | null): boolean {
  if (!barcode) return false;
  const str = String(barcode).trim();
  if (!str) return false;
  // Contains English letters (A-Z, a-z) or Sinhala letters (\u0D80-\u0DFF) or non-digit chars
  return /[a-zA-Z\u0D80-\u0DFF]/.test(str) || !/^\d+$/.test(str.replace(/[\s-]/g, ''));
}

/**
 * Detects and cleans up concatenated barcodes (e.g. 2026090120260901 -> 20260901)
 */
export function sanitizeConcatenatedBarcode(barcode?: string | null): string {
  if (!barcode) return '';
  let str = String(barcode).trim().replace(/[\x00-\x1F\x7F]/g, '');
  if (!str) return '';
  if (str.length === 16 && str.substring(0, 8) === str.substring(8)) {
    return str.substring(0, 8);
  }
  if (str.length === 24 && str.substring(0, 12) === str.substring(12)) {
    return str.substring(0, 12);
  }
  if (str.length === 26 && str.substring(0, 13) === str.substring(13)) {
    return str.substring(0, 13);
  }
  return str;
}

/**
 * Automatically corrects Delmege to Delmo across items.
 * User requirement: "thoga wala athi delmeg delmo lesa sakasanna"
 */
export function sanitizeDelmoItem(item: any): any {
  if (!item || typeof item !== 'object') return item;
  let nameE = item.nameEnglish || '';
  let nameS = item.nameSinhala || '';
  if (/delmege|delmeg/i.test(nameE) || item.id === 'item-20260902' || item.barcode === '20260902') {
    nameE = nameE.replace(/delmege|delmeg/gi, 'Delmo');
    if (!nameE.toLowerCase().includes('delmo')) nameE = 'Delmo Chicken';
  }
  if (/ඩෙල්මේජ්/.test(nameS) || item.id === 'item-20260902' || item.barcode === '20260902') {
    nameS = nameS.replace(/ඩෙල්මේජ්/g, 'ඩෙල්මෝ');
    if (!nameS.includes('ඩෙල්මෝ')) nameS = 'ඩෙල්මෝ';
  }
  return {
    ...item,
    nameEnglish: nameE,
    nameSinhala: nameS,
  };
}

/**
 * Detects whether a bill has negative profit, abnormally huge numbers, or corrupted test values.
 * User requirement:
 * "Wikunum bill wala athi wishala anka pramanayakin uth bill ha labaya negetive lakuna athi bill iwath karanna"
 */
export function isCorruptOrNegativeProfitBill(b: any): boolean {
  if (!b) return true;
  if (isTestBill(b)) return true;

  const grandTotal = Number(b.grandTotal ?? b.total ?? b.subtotal ?? 0);
  const subtotal = Number(b.subtotal ?? b.grandTotal ?? 0);

  if (
    !isFinite(grandTotal) ||
    !isFinite(subtotal) ||
    isNaN(grandTotal) ||
    isNaN(subtotal)
  ) {
    return true;
  }

  // Corrupted/mock data with astronomical numbers
  if (grandTotal > 50000000 || subtotal > 50000000) {
    return true;
  }

  return false;
}

/**
 * Strict helper to detect test bills. Only matches mock/seed test IDs.
 * Real sales bills are NEVER considered test bills.
 */
export function isTestBill(b: any): boolean {
  if (!b) return true;
  const id = String(b.id || '').toLowerCase().trim();
  const inv = String(b.invoiceNumber || '').toLowerCase().trim();

  return (
    id === 'test-seed-bill' ||
    id === 'sample-bill-1' ||
    id === 'sample-bill-2' ||
    id === 'bill-test-sample' ||
    id.startsWith('test-') ||
    id.includes('test-bill') ||
    id.includes('bill-test') ||
    id.includes('test-check') ||
    id.includes('test-user') ||
    inv === 'inv-test-001' ||
    inv === 'sample-001' ||
    inv.startsWith('test-') ||
    inv.includes('test-')
  );
}

/**
 * Strict helper to detect test stock items
 */
export function isTestItem(it: any): boolean {
  if (!it) return false;
  const id = String(it.id || '').toLowerCase();
  const bc = String(it.barcode || '').trim();
  const nameS = String(it.nameSinhala || '').toLowerCase();
  const nameE = String(it.nameEnglish || '').toLowerCase();
  if (id === 'test-item-price-check' || id.includes('test-check') || id.includes('test-item') || id.includes('test_item')) return true;
  if (bc === '999999999999') return true;
  if (nameS.includes('ටෙස්ට්') || nameS.includes('test item') || nameE.includes('test item')) return true;
  return false;
}

/**
 * Saves items and non-destructively updates the storage vault so custom added items
 * are NEVER lost even when the app updates or re-initializes.
 * Strictly purges items where the barcode contains letters instead of numbers or test items.
 */
export function saveItems(items: Item[], phoneOverride?: string | null): Item[] {
  try {
    const effectivePhone = getEffectiveStorePhone(phoneOverride);
    const isPrimary = effectivePhone === PRIMARY_STORE_PHONE;
    // Strictly drop any item explicitly stamped with a different store's phone (do not record as deleted in this store)
    const ownItems = (Array.isArray(items) ? items : []).filter((item) =>
      isItemBelongingToStore(item, effectivePhone)
    );
    // For non-primary stores (including OD MART), also prevent Sahanya seeded catalog leaks from being saved
    const leakClean = isPrimary ? ownItems : stripLeakedSahanyaItems(ownItems, effectivePhone, false).items;

    // Record any invalid letter-barcoded items or test items as deleted so they do not sync back
    const invalidItems = leakClean.filter((item) => hasLettersInBarcode(item?.barcode) || isTestItem(item));
    invalidItems.forEach((inv) => {
      if (inv.id) recordDeletedItemId(inv.id, inv.barcode, effectivePhone);
    });

    // Sanitize items (trim barcodes, fix concatenated barcodes, Delmo names, stamp storePhone, and purge invalid items)
    const sanitized = leakClean
      .filter((item) => !hasLettersInBarcode(item?.barcode) && !isTestItem(item))
      .map((item) => sanitizeDelmoItem({
        ...item,
        barcode: sanitizeConcatenatedBarcode(item.barcode),
        nameSinhala: (item.nameSinhala || '').trim(),
        nameEnglish: (item.nameEnglish || '').trim(),
        storePhone: effectivePhone,
      }));

    const validated = ensureSequentialItemNumbers(sanitized);
    // When saving or updating items, ensure active items are not treated as deleted
    unrecordDeletedItemIdsBulk(validated, effectivePhone);

    const key = getStorageKey(ITEMS_STORAGE_KEY, effectivePhone);
    saveCompressed(key, JSON.stringify(validated));

    // Update phone-partitioned permanent vault backup so stores NEVER share a vault
    updateVaultBackup(validated, effectivePhone);
    notifyStorageChanged();

    return validated;
  } catch (e) {
    console.error('Failed to save items to storage:', e);
    return items;
  }
}

/**
 * Removes all items from inventory and backup vault that have letters in their barcode.
 * Registers their IDs in deletedItemIds and saves the clean inventory.
 */
export function removeItemsWithLetterBarcodes(
  currentItems: Item[],
  phoneOverride?: string | null
): {
  updated: Item[];
  removedItems: Item[];
} {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  const removedItems = currentItems.filter((i) => hasLettersInBarcode(i.barcode));
  if (removedItems.length === 0) {
    return { updated: currentItems, removedItems: [] };
  }

  // Register all removed items in deletedItemIds so they are never synced or restored
  removedItems.forEach((item) => {
    recordDeletedItemId(item.id, item.barcode, effectivePhone);
  });

  const remaining = currentItems.filter((i) => !hasLettersInBarcode(i.barcode));
  const updated = ensureSequentialItemNumbers(remaining);

  saveItems(updated, effectivePhone);

  // Also clean the permanent backup vault
  try {
    const rawVault = localStorage.getItem(VAULT_STORAGE_KEY);
    if (rawVault) {
      const parsedVault: Item[] = JSON.parse(rawVault);
      const cleanVault = parsedVault.filter((i) => !hasLettersInBarcode(i.barcode));
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(cleanVault));
    }
  } catch (e) {
    console.warn('Failed to clean vault of letter barcodes:', e);
  }

  return { updated, removedItems };
}

/**
 * Removes all test bills, test items, and items with corrupted/concatenated barcodes.
 * Ensures they are permanently marked deleted so they NEVER return!
 */
export function purgeAllTestBillsAndItems(phoneOverride?: string | null): {
  removedBillsCount: number;
  removedItemsCount: number;
} {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);

  // 1. Clean bills
  const currentBills = loadBills(effectivePhone);
  const testBills = currentBills.filter((b) => isTestBill(b));
  testBills.forEach((b) => {
    if (b.id) recordDeletedBillId(b.id, effectivePhone);
  });
  const cleanBills = currentBills.filter((b) => !isTestBill(b));
  if (testBills.length > 0) {
    saveBills(cleanBills, effectivePhone);
  }

  // 2. Clean items
  const currentItems = loadItems(effectivePhone);
  const testItems = currentItems.filter((it) => isTestItem(it) || hasLettersInBarcode(it.barcode));
  testItems.forEach((it) => {
    recordDeletedItemId(it.id, it.barcode, effectivePhone);
  });
  const cleanItems = currentItems.filter((it) => !isTestItem(it) && !hasLettersInBarcode(it.barcode));
  if (testItems.length > 0) {
    saveItems(cleanItems, effectivePhone);
  }

  return {
    removedBillsCount: testBills.length,
    removedItemsCount: testItems.length,
  };
}

/**
 * Purges all bills with abnormally huge numbers or negative profit from local storage,
 * registers their IDs in deletedBillIds to prevent resync, and returns remaining clean bills.
 * User requirement:
 * "Wikunum bill wala athi wishala anka pramanayakin uth bill ha labaya negetive lakuna athi bill iwath karanna"
 */
export function purgeCorruptAndNegativeProfitBills(phoneOverride?: string | null): {
  removedBillsCount: number;
  remainingCount: number;
} {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  const currentBills = loadBills(effectivePhone);
  const badBills = currentBills.filter((b) => isCorruptOrNegativeProfitBill(b));
  badBills.forEach((b) => {
    if (b.id) {
      recordDeletedBill(b, false, 'corrupt_or_negative_profit', effectivePhone);
    }
  });
  const cleanBills = currentBills.filter((b) => !isCorruptOrNegativeProfitBill(b));
  if (badBills.length > 0) {
    saveBills(cleanBills, effectivePhone);
  }
  return {
    removedBillsCount: badBills.length,
    remainingCount: cleanBills.length,
  };
}

/**
 * Maintains a permanent phone-isolated local backup vault of all items ever added to this store
 */
function updateVaultBackup(currentItems: Item[], phoneOverride?: string | null) {
  try {
    const eff = getEffectiveStorePhone(phoneOverride);
    const vaultKey = `${VAULT_STORAGE_KEY}_p_${eff}`;
    const rawVault = loadCompressed(vaultKey) || localStorage.getItem(vaultKey);
    const existingVault: Item[] = rawVault ? JSON.parse(rawVault) : [];
    const map = new Map<string, Item>();

    // Add existing vault items (strictly owned by this store, excluding any invalid letter barcodes)
    existingVault.forEach((item) => {
      if (!item || !isItemBelongingToStore(item, eff) || hasLettersInBarcode(item.barcode)) return;
      const key = (item.barcode || '').trim().toLowerCase() || item.id;
      if (key) map.set(key, { ...item, storePhone: eff });
    });

    // Merge current items (excluding any invalid letter barcodes)
    currentItems.forEach((item) => {
      if (!item || !isItemBelongingToStore(item, eff) || hasLettersInBarcode(item.barcode)) return;
      const key = (item.barcode || '').trim().toLowerCase() || item.id;
      if (key) {
        const prev = map.get(key);
        map.set(key, {
          ...prev,
          ...item,
          storePhone: eff,
          stockQuantity: typeof item.stockQuantity === 'number' ? item.stockQuantity : (prev ? prev.stockQuantity : 0),
        });
      }
    });

    saveCompressed(vaultKey, JSON.stringify(Array.from(map.values())));
  } catch (e) {
    console.warn('Failed to update vault backup:', e);
  }
}

/**
 * Returns all items stored in the phone-isolated backup vault
 */
export function getVaultItems(phoneOverride?: string | null): Item[] {
  try {
    const eff = getEffectiveStorePhone(phoneOverride);
    const vaultKey = `${VAULT_STORAGE_KEY}_p_${eff}`;
    const raw = loadCompressed(vaultKey) || (eff === PRIMARY_STORE_PHONE ? loadCompressed(VAULT_STORAGE_KEY) : null);
    if (!raw) return [];
    const parsed: Item[] = JSON.parse(raw);
    return parsed.filter((item) => item && isItemBelongingToStore(item, eff) && !hasLettersInBarcode(item.barcode));
  } catch {
    return [];
  }
}

export function getMissingCatalogItems(currentItems: Item[], phoneOverride?: string | null): Item[] {
  if (!isPrimaryStore(phoneOverride)) {
    return [];
  }
  const existingBarcodes = new Set(
    currentItems.map((i) => (i.barcode || '').trim().toLowerCase()).filter(Boolean)
  );
  const existingIds = new Set(currentItems.map((i) => i.id));
  
  // Check both initial catalog and vault (excluding any letter barcodes)
  const vaultItems = getVaultItems(phoneOverride).filter((item) => !hasLettersInBarcode(item.barcode));
  const allCandidates = [...INITIAL_ITEMS, ...vaultItems].filter((item) => !hasLettersInBarcode(item.barcode));

  const missingMap = new Map<string, Item>();
  allCandidates.forEach((cand) => {
    if (!cand) return;
    if (hasLettersInBarcode(cand.barcode)) return;
    const bc = (cand.barcode || '').trim().toLowerCase();
    if (bc) {
      if (!existingBarcodes.has(bc) && !existingIds.has(cand.id)) {
        missingMap.set(bc, cand);
      }
    } else if (cand.id && !existingIds.has(cand.id)) {
      missingMap.set(cand.id, cand);
    }
  });

  return Array.from(missingMap.values());
}

export function restoreMissingCatalogItems(
  currentItems: Item[],
  phoneOverride?: string | null
): {
  updated: Item[];
  addedItems: Item[];
} {
  if (!isPrimaryStore(phoneOverride)) {
    return { updated: currentItems, addedItems: [] };
  }
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  const missing = getMissingCatalogItems(currentItems, effectivePhone);
  if (missing.length === 0) {
    return { updated: currentItems, addedItems: [] };
  }

  // Clear these restored items from deletedItemIds registry so they are NEVER blocked
  missing.forEach((item) => {
    unrecordDeletedItemId(item.id, item.barcode, effectivePhone);
  });

  const updated = ensureSequentialItemNumbers([...currentItems, ...missing]);
  saveItems(updated, effectivePhone);
  updateVaultBackup(updated);
  return { updated, addedItems: missing };
}

export function getBillTimestamp(bill: Bill | any): number {
  if (!bill) return 0;
  // 1. Precise epoch millisecond from bill.id if created via Date.now() (e.g. bill-1726190000123)
  if (bill.id && typeof bill.id === 'string' && bill.id.startsWith('bill-')) {
    const numPart = parseInt(bill.id.replace('bill-', ''), 10);
    if (!isNaN(numPart) && numPart > 1000000000000) return numPart;
  }
  // 2. Exact ISO createdAt timestamp if present
  if (bill.createdAt) {
    const parsed = new Date(bill.createdAt).getTime();
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  // 3. Date + Time parsing (handling both YYYY-MM-DD and DD/MM/YYYY formats)
  if (bill.date) {
    let dateStr = String(bill.date).trim();
    const dmyMatch = dateStr.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmyMatch) {
      dateStr = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    }
    const timeStr = bill.time ? String(bill.time).trim() : '00:00:00';
    const combined = `${dateStr}T${timeStr}`;
    const parsed = new Date(combined).getTime();
    if (!isNaN(parsed) && parsed > 0) return parsed;

    const parsedDateOnly = new Date(dateStr).getTime();
    if (!isNaN(parsedDateOnly) && parsedDateOnly > 0) return parsedDateOnly;
  }
  return 0;
}

export function sortBillsDescending(bills: Bill[]): Bill[] {
  return [...bills].sort((a, b) => {
    const tsA = getBillTimestamp(a);
    const tsB = getBillTimestamp(b);
    if (tsB !== tsA) return tsB - tsA;
    // Secondary sort: invoice number numeric descending (e.g. INV-0042 > INV-0041)
    const numA = parseInt(String(a.invoiceNumber || '').replace(/\D/g, ''), 10) || 0;
    const numB = parseInt(String(b.invoiceNumber || '').replace(/\D/g, ''), 10) || 0;
    if (numB !== numA) return numB - numA;
    return (b.invoiceNumber || '').localeCompare(a.invoiceNumber || '', undefined, { numeric: true });
  });
}

/**
 * Automatically generates a unique, standard numeric barcode (> 8 digits, e.g. 10-digit) for a new item.
 * Guarantees no collision with any existing item's barcode in inventory.
 */
export function generateNextBarcode(items: Item[]): string {
  const existing = new Set<string>();
  items.forEach((i) => {
    const bc = (i.barcode || '').trim();
    if (bc) existing.add(bc);
  });

  // Generate a 10-digit barcode starting with 2026 (strictly > 8 digits as required)
  let highestNum = 2026000000;
  existing.forEach((bc) => {
    if (/^2026\d{6}$/.test(bc)) {
      const val = parseInt(bc, 10);
      if (val > highestNum) highestNum = val;
    }
  });

  let candidate = highestNum + 1;
  while (existing.has(String(candidate))) {
    candidate++;
  }
  return String(candidate);
}

export function loadBills(phoneOverride?: string | null): Bill[] {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const isPrimary = isPrimaryStore(targetPhone);
    const key = getStorageKey(BILLS_STORAGE_KEY, targetPhone);
    const billMap = new Map<string, Bill>();

    const deletedIds = new Set(getDeletedBillIds(targetPhone));

    const addValidBills = (rawString: string | null) => {
      if (!rawString) return;
      try {
        const parsed = JSON.parse(rawString);
        if (Array.isArray(parsed)) {
          parsed.forEach((b: any) => {
            if (
              b &&
              b.id &&
              !deletedIds.has(b.id) &&
              !isTestBill(b)
            ) {
              // PHONE ISOLATION: Skip only if explicitly tagged with a different store phone
              const billPhone = cleanPhoneDigits(b.storePhone || b.storeSettings?.phone);
              let activeDisp = '';
              let activeSettingsPhone = '';
              try {
                const rawSet = localStorage.getItem(getStorageKey(SETTINGS_STORAGE_KEY, targetPhone));
                if (rawSet) {
                  const pSet = JSON.parse(rawSet);
                  activeDisp = cleanPhoneDigits(pSet?.displayPhone);
                  activeSettingsPhone = cleanPhoneDigits(pSet?.phone);
                }
              } catch {}
              const matchesSelfVariant =
                !billPhone ||
                getEffectiveStorePhone(billPhone) === getEffectiveStorePhone(targetPhone) ||
                (activeDisp && billPhone === activeDisp) ||
                (activeSettingsPhone && billPhone === activeSettingsPhone);
              if (!matchesSelfVariant) {
                return;
              }
              b.storePhone = targetPhone;
              if (b.storeSettings) b.storeSettings.phone = targetPhone;
              if (b.date) {
                b.date = normalizeDateOnly(b.date);
              }
              billMap.set(b.id, b);
            } else if (b && b.id && isTestBill(b)) {
              deletedIds.add(b.id);
              recordDeletedBillId(b.id, targetPhone);
            }
          });
        }
      } catch {}
    };

    // 1. Load active key
    addValidBills(loadCompressed(key));

    // 2. If primary store, also load from default key if different
    if (isPrimary && key !== BILLS_STORAGE_KEY) {
      addValidBills(loadCompressed(BILLS_STORAGE_KEY));
    }

    const valid = Array.from(billMap.values());
    return sortBillsDescending(valid);
  } catch (e) {
    console.error('Failed to load bills from storage:', e);
    return [];
  }
}

/**
 * Scans all available localStorage keys (including previous partitions and auto-backup history)
 * to recover any bills that might have been stored on this device.
 */
export function scanAndRecoverAllLocalBills(phoneOverride?: string | null): { recoveredCount: number; allBills: Bill[] } {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const deletedIds = new Set(getDeletedBillIds(targetPhone));
    const billMap = new Map<string, Bill>();
    const current = loadBills(targetPhone);
    current.forEach((b) => {
      if (b && b.id && !deletedIds.has(b.id) && !isTestBill(b)) {
        if (b.date) b.date = normalizeDateOnly(b.date);
        billMap.set(b.id, b);
      }
    });

    const candidateExtract = (obj: any) => {
      if (!obj) return;
      const list: any[] = Array.isArray(obj)
        ? obj
        : Array.isArray(obj?.bills)
        ? obj.bills
        : [];
      list.forEach((b: any) => {
        if (
          b &&
          b.id &&
          !deletedIds.has(b.id) &&
          !isTestBill(b) &&
          (b.invoiceNumber || b.items) &&
          !String(b.id).toLowerCase().includes('sample') &&
          !String(b.invoiceNumber || '').toLowerCase().includes('sample')
        ) {
          // PHONE ISOLATION: Skip only if explicitly tagged with a different store phone
          const billPhone = cleanPhoneDigits(b.storePhone || b.storeSettings?.phone);
          if (billPhone && getEffectiveStorePhone(billPhone) !== getEffectiveStorePhone(targetPhone)) {
            return;
          }
          b.storePhone = targetPhone;
          if (b.storeSettings) b.storeSettings.phone = targetPhone;
          if (b.date) b.date = normalizeDateOnly(b.date);
          billMap.set(b.id, b);
        } else if (b && b.id && isTestBill(b)) {
          deletedIds.add(b.id);
          recordDeletedBillId(b.id, targetPhone);
        }
      });
    };

    // Scan only keys in localStorage that belong strictly to targetPhone
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;

      // Strict phone ownership check:
      if (k.includes('_p_')) {
        // Must match this targetPhone
        if (!k.includes(`_p_${targetPhone}`)) {
          continue; // Belongs to a different phone number! Skip completely!
        }
      } else {
        // Unpartitioned legacy keys belong solely to primary store (0777535270)
        if (targetPhone !== PRIMARY_STORE_PHONE) {
          continue; // Skip for any other phone number!
        }
      }

      try {
        const raw = loadCompressed(k) || localStorage.getItem(k);
        if (raw && raw.length > 20) {
          if (
            k.startsWith(BILLS_STORAGE_KEY) ||
            k.includes('bills') ||
            k.includes('backup') ||
            raw.includes('INV-') ||
            raw.includes('invoiceNumber')
          ) {
            const parsed = JSON.parse(raw);
            candidateExtract(parsed);
          }
        }
      } catch {}
    }

    // Scan auto-backup history strictly for this targetPhone
    try {
      const backupHistoryKey = getStorageKey('sahanya_daily_auto_backups_history', targetPhone);
      const rawHistory = localStorage.getItem(backupHistoryKey) || (targetPhone === PRIMARY_STORE_PHONE ? localStorage.getItem('sahanya_daily_auto_backups_history') : null);
      if (rawHistory) {
        const history = JSON.parse(rawHistory);
        if (Array.isArray(history)) {
          history.forEach((rec: any) => {
            if (rec && rec.dataJson) {
              try {
                const parsedData = JSON.parse(rec.dataJson);
                const backupPhone = cleanPhoneDigits(parsedData?.settings?.phone);
                if (targetPhone === PRIMARY_STORE_PHONE) {
                  if (backupPhone && backupPhone !== PRIMARY_STORE_PHONE) return;
                } else {
                  if (!backupPhone || backupPhone !== targetPhone) return;
                }
                candidateExtract(parsedData);
              } catch {}
            }
          });
        }
      }
    } catch {}

    const allBills = sortBillsDescending(Array.from(billMap.values()));
    const recoveredCount = allBills.length - current.length;
    saveBills(allBills, targetPhone);
    return { recoveredCount: Math.max(0, recoveredCount), allBills };
  } catch (e) {
    console.error('Failed to scan and recover bills:', e);
    return { recoveredCount: 0, allBills: loadBills() };
  }
}

const DELETED_BILLS_STORAGE_KEY = 'lanka_pos_deleted_bill_ids';
const DELETED_BILLS_DATA_KEY = 'lanka_pos_deleted_bills_data';
const DELETED_ITEMS_STORAGE_KEY = 'lanka_pos_deleted_item_ids';

export function getDeletedBillIds(phoneOverride?: string | null): string[] {
  try {
    const key = getStorageKey(DELETED_BILLS_STORAGE_KEY, phoneOverride);
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordDeletedBillId(billId: string, phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DELETED_BILLS_STORAGE_KEY, phoneOverride);
    const current = getDeletedBillIds(phoneOverride);
    if (!current.includes(billId)) {
      current.push(billId);
      localStorage.setItem(key, JSON.stringify(current));
    }
  } catch (e) {
    console.error('Failed to record deleted bill id:', e);
  }
}

export function unrecordDeletedBillId(billId: string, phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DELETED_BILLS_STORAGE_KEY, phoneOverride);
    const current = getDeletedBillIds(phoneOverride);
    const filtered = current.filter((id) => id !== billId);
    if (filtered.length !== current.length) {
      localStorage.setItem(key, JSON.stringify(filtered));
    }
  } catch (e) {
    console.error('Failed to unrecord deleted bill id:', e);
  }
}

export function clearDeletedBillIds(phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DELETED_BILLS_STORAGE_KEY, phoneOverride);
    localStorage.removeItem(key);
  } catch {}
}

/**
 * Loads the archive of deleted bills for the given store phone.
 * User requirement: "Iwathkala billpath wenama penwanna ema bill awashanam yali wikunum bill walata ekathu karanna hadanna"
 */
export function loadDeletedBills(phoneOverride?: string | null): DeletedBill[] {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const isPrimary = isPrimaryStore(targetPhone);
    const key = getStorageKey(DELETED_BILLS_DATA_KEY, targetPhone);
    let raw = loadCompressed(key) || localStorage.getItem(key);
    let parsed: any = null;
    if (raw) {
      try { parsed = JSON.parse(raw); } catch {}
    }
    if ((!parsed || !Array.isArray(parsed) || parsed.length === 0) && isPrimary && key !== DELETED_BILLS_DATA_KEY) {
      const defRaw = loadCompressed(DELETED_BILLS_DATA_KEY) || localStorage.getItem(DELETED_BILLS_DATA_KEY);
      if (defRaw) {
        try { parsed = JSON.parse(defRaw); } catch {}
      }
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => {
      const timeA = new Date(a.deletedAt || a.date || 0).getTime();
      const timeB = new Date(b.deletedAt || b.date || 0).getTime();
      return timeB - timeA;
    });
  } catch {
    return [];
  }
}

export function saveDeletedBills(deletedBills: DeletedBill[], phoneOverride?: string | null): void {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const isPrimary = isPrimaryStore(targetPhone);
    const key = getStorageKey(DELETED_BILLS_DATA_KEY, targetPhone);
    const dataStr = JSON.stringify(deletedBills);
    saveCompressed(key, dataStr);
    if (isPrimary && key !== DELETED_BILLS_DATA_KEY) {
      saveCompressed(DELETED_BILLS_DATA_KEY, dataStr);
    }
    notifyStorageChanged();
  } catch (e) {
    console.error('Failed to save deleted bills archive:', e);
  }
}

export function recordDeletedBill(
  bill: Bill,
  stockRestored: boolean = true,
  reason?: string,
  phoneOverride?: string | null
): void {
  try {
    if (!bill || !bill.id) return;
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    recordDeletedBillId(bill.id, targetPhone);

    const currentDeleted = loadDeletedBills(targetPhone);
    const existingIndex = currentDeleted.findIndex((b) => b.id === bill.id);
    const entry: DeletedBill = {
      ...bill,
      storePhone: targetPhone,
      deletedAt: new Date().toISOString(),
      deletedReason: reason || 'manual_delete',
      stockRestored,
    };

    if (existingIndex >= 0) {
      currentDeleted[existingIndex] = entry;
    } else {
      currentDeleted.unshift(entry);
    }
    saveDeletedBills(currentDeleted, targetPhone);
  } catch (e) {
    console.error('Failed to record deleted bill archive:', e);
  }
}

export function permanentlyDeleteBill(billId: string, phoneOverride?: string | null): DeletedBill[] {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const current = loadDeletedBills(targetPhone);
    const updated = current.filter((b) => b.id !== billId);
    saveDeletedBills(updated, targetPhone);
    recordDeletedBillId(billId, targetPhone);
    return updated;
  } catch {
    return [];
  }
}

export function clearAllDeletedBills(phoneOverride?: string | null): void {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const current = loadDeletedBills(targetPhone);
    current.forEach((b) => {
      if (b && b.id) recordDeletedBillId(b.id, targetPhone);
    });
    saveDeletedBills([], targetPhone);
  } catch {}
}

/**
 * Restores a deleted bill back into active sales bills.
 * User requirement: "ema bill awashanam yali wikunum bill walata ekathu karanna hadanna"
 */
export function restoreBillLocally(
  billId: string,
  deductStock: boolean = true,
  phoneOverride?: string | null
): { bills: Bill[]; items: Item[]; restoredBill: Bill | null } {
  const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
  const deletedBills = loadDeletedBills(targetPhone);
  const targetBill = deletedBills.find((b) => b.id === billId);

  if (!targetBill) {
    return { bills: loadBills(targetPhone), items: loadItems(targetPhone), restoredBill: null };
  }

  // 1. Remove from deleted bills archive and unrecord from deletedBillIds
  const updatedDeleted = deletedBills.filter((b) => b.id !== billId);
  saveDeletedBills(updatedDeleted, targetPhone);
  unrecordDeletedBillId(billId, targetPhone);

  // 2. Normalize and sanitize bill profit / numbers before re-inserting
  const grandTotal = Number(targetBill.grandTotal || 0);
  const totalCost = Number(targetBill.totalCost || 0);
  const sanitizedBill: Bill = {
    ...targetBill,
    storePhone: targetPhone,
    profit: Math.max(0, grandTotal - totalCost),
  };

  // 3. Deduct stock if requested
  let updatedItems = loadItems(targetPhone);
  if (deductStock && Array.isArray(sanitizedBill.items)) {
    updatedItems = updatedItems.map((invItem) => {
      const match = sanitizedBill.items.find(
        (ci) => ci.item?.id === invItem.id || (Boolean(invItem.barcode) && ci.item?.barcode === invItem.barcode)
      );
      if (match) {
        const qtyToDeduct = Number(match.quantity) || 0;
        return {
          ...invItem,
          stockQuantity: Math.max(0, Number(((Number(invItem.stockQuantity) || 0) - qtyToDeduct).toFixed(3))),
          updatedAt: new Date().toISOString(),
        };
      }
      return invItem;
    });
    saveItems(updatedItems, targetPhone);
  }

  // 4. Add back to active bills
  const currentBills = loadBills(targetPhone);
  const newBillsList = sortBillsDescending([sanitizedBill, ...currentBills.filter((b) => b.id !== billId)]);
  saveBills(newBillsList, targetPhone);

  notifyStorageChanged();
  return { bills: newBillsList, items: updatedItems, restoredBill: sanitizedBill };
}

/**
 * Restores ALL deleted bills back into active sales bills.
 */
export function restoreAllDeletedBills(
  deductStock: boolean = false,
  phoneOverride?: string | null
): { bills: Bill[]; count: number } {
  const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
  const deletedBills = loadDeletedBills(targetPhone);
  if (deletedBills.length === 0) {
    return { bills: loadBills(targetPhone), count: 0 };
  }

  let currentBills = loadBills(targetPhone);
  let count = 0;

  deletedBills.forEach((b) => {
    unrecordDeletedBillId(b.id, targetPhone);
    const grandTotal = Number(b.grandTotal || 0);
    const totalCost = Number(b.totalCost || 0);
    const sanitized: Bill = {
      ...b,
      storePhone: targetPhone,
      profit: Math.max(0, grandTotal - totalCost),
    };
    currentBills = [sanitized, ...currentBills.filter((cb) => cb.id !== b.id)];
    count++;
  });

  saveDeletedBills([], targetPhone);
  const sorted = sortBillsDescending(currentBills);
  saveBills(sorted, targetPhone);
  notifyStorageChanged();

  return { bills: sorted, count };
}

export function getDeletedItemIds(phoneOverride?: string | null): string[] {
  try {
    const key = getStorageKey(DELETED_ITEMS_STORAGE_KEY, phoneOverride);
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordDeletedItemId(itemId: string, barcode?: string, phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DELETED_ITEMS_STORAGE_KEY, phoneOverride);
    const current = getDeletedItemIds(phoneOverride);
    let changed = false;
    if (itemId && !current.includes(itemId)) {
      current.push(itemId);
      changed = true;
    }
    if (barcode) {
      const cleanBc = barcode.trim().toLowerCase();
      if (cleanBc && !current.includes(cleanBc)) {
        current.push(cleanBc);
        changed = true;
      }
      const bcPref = `bc:${cleanBc}`;
      if (cleanBc && !current.includes(bcPref)) {
        current.push(bcPref);
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(key, JSON.stringify(current));
    }
  } catch (e) {
    console.error('Failed to record deleted item id:', e);
  }
}

export function unrecordDeletedItemId(itemId: string, barcode?: string, phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DELETED_ITEMS_STORAGE_KEY, phoneOverride);
    const current = getDeletedItemIds(phoneOverride);
    const toRemove = new Set<string>();
    if (itemId) toRemove.add(itemId);
    if (barcode) {
      const cleanBc = barcode.trim().toLowerCase();
      if (cleanBc) {
        toRemove.add(cleanBc);
        toRemove.add(`bc:${cleanBc}`);
      }
    }
    const updated = current.filter((id) => !toRemove.has(id));
    if (updated.length !== current.length) {
      localStorage.setItem(key, JSON.stringify(updated));
    }
  } catch (e) {
    console.error('Failed to unrecord deleted item id:', e);
  }
}

/**
 * Fast bulk unrecord of active items from deleted records in a single synchronous pass.
 * Returns immediately in 0ms if no deleted records are stored.
 */
export function unrecordDeletedItemIdsBulk(
  itemsList: Array<{ id?: string; barcode?: string }>,
  phoneOverride?: string | null
): void {
  try {
    const key = getStorageKey(DELETED_ITEMS_STORAGE_KEY, phoneOverride);
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const current: string[] = JSON.parse(raw);
    if (!Array.isArray(current) || current.length === 0) return;

    const toRemove = new Set<string>();
    for (let i = 0; i < itemsList.length; i++) {
      const it = itemsList[i];
      if (it.id) toRemove.add(it.id);
      if (it.barcode) {
        const cleanBc = it.barcode.trim().toLowerCase();
        if (cleanBc) {
          toRemove.add(cleanBc);
          toRemove.add(`bc:${cleanBc}`);
        }
      }
    }

    const updated = current.filter((id) => !toRemove.has(id));
    if (updated.length !== current.length) {
      localStorage.setItem(key, JSON.stringify(updated));
    }
  } catch (e) {
    console.error('Failed to bulk unrecord deleted item ids:', e);
  }
}

/**
 * Held Bills (රඳවා තැබූ බිල්පත්) Persistence
 */
export function loadHeldBills(phoneOverride?: string | null): HeldBill[] {
  try {
    const key = getStorageKey(HELD_BILLS_STORAGE_KEY, phoneOverride);
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load held bills:', e);
    return [];
  }
}

export function saveHeldBills(bills: HeldBill[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(HELD_BILLS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(bills));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_held_bills_updated', { detail: { count: bills.length, bills } }));
  } catch (e) {
    console.error('Failed to save held bills:', e);
  }
}

/**
 * In-progress POS draft bill auto-save & recovery across tabs, navigation, or reloads
 */
export function saveDraftCart(draft: DraftCartData, phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DRAFT_CART_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(draft));
  } catch (e) {
    console.warn('Failed to save draft cart:', e);
  }
}

export function loadDraftCart(phoneOverride?: string | null): DraftCartData | null {
  try {
    const key = getStorageKey(DRAFT_CART_STORAGE_KEY, phoneOverride);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearDraftCart(phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DRAFT_CART_STORAGE_KEY, phoneOverride);
    localStorage.removeItem(key);
  } catch {}
}

export function clearDeletedItemIds(phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(DELETED_ITEMS_STORAGE_KEY, phoneOverride);
    localStorage.removeItem(key);
  } catch {}
}

/**
 * Permanently deletes an item from local storage, registers its ID in deletedItemIds
 * and triggers immediate server deletion & broadcast.
 */
export function deleteItemLocally(itemId: string, phoneOverride?: string | null): Item[] {
  const current = loadItems(phoneOverride);
  const target = current.find((i) => i.id === itemId);
  if (target) {
    recordDeletedItemId(target.id, target.barcode, phoneOverride);
  } else {
    recordDeletedItemId(itemId, undefined, phoneOverride);
  }
  const updated = current.filter((i) => i.id !== itemId);
  saveItems(updated, phoneOverride);
  return updated;
}

/**
 * Updates a single item locally with a fresh timestamp and saves
 */
export function updateItemLocally(updatedItem: Item, phoneOverride?: string | null): Item[] {
  const effectivePhone = getEffectiveStorePhone(phoneOverride);
  const current = loadItems(effectivePhone);
  const updated = current.map((i) =>
    i.id === updatedItem.id
      ? {
          ...updatedItem,
          storePhone: effectivePhone,
          updatedAt: new Date().toISOString(),
        }
      : i
  );
  saveItems(updated, effectivePhone);
  return updated;
}

/**
 * Deletes a bill locally, optionally restoring its items to stock
 */
export function deleteBillLocally(
  billId: string,
  restoreStock: boolean = true,
  phoneOverride?: string | null
): { bills: Bill[]; items: Item[]; deletedBills: DeletedBill[] } {
  const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
  const currentBills = loadBills(targetPhone);
  const deletingBill = currentBills.find((b) => b.id === billId);

  if (deletingBill) {
    recordDeletedBill(deletingBill, restoreStock, 'manual_delete', targetPhone);
  } else {
    recordDeletedBillId(billId, targetPhone);
  }

  let updatedItems: Item[] = [];
  if (restoreStock && deletingBill && Array.isArray(deletingBill.items)) {
    const currentItems = loadItems(targetPhone);
    updatedItems = currentItems.map((invItem) => {
      const match = deletingBill.items.find(
        (ci) => ci.item.id === invItem.id || (ci.item.barcode && ci.item.barcode === invItem.barcode)
      );
      if (match) {
        return {
          ...invItem,
          stockQuantity: Number(((Number(invItem.stockQuantity) || 0) + Number(match.quantity)).toFixed(3)),
          updatedAt: new Date().toISOString(),
        };
      }
      return invItem;
    });
    saveItems(updatedItems, targetPhone);
  } else {
    updatedItems = loadItems(targetPhone);
  }

  const updatedBills = currentBills.filter((b) => b.id !== billId);
  saveBills(updatedBills, targetPhone);
  const updatedDeleted = loadDeletedBills(targetPhone);
  return { bills: updatedBills, items: updatedItems, deletedBills: updatedDeleted };
}

/**
 * Updates an existing bill in local storage (e.g. edited customer, payment method, notes)
 */
export function updateBillLocally(updatedBill: Bill): Bill[] {
  const current = loadBills();
  const updated = current.map((b) => (b.id === updatedBill.id ? updatedBill : b));
  saveBills(updated);
  return updated;
}

export function clearAllBillsLocally(phoneOverride?: string | null): void {
  const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
  const current = loadBills(targetPhone);
  current.forEach((b) => {
    if (b && b.id) {
      recordDeletedBill(b, false, 'cleared_all', targetPhone);
    }
  });
  saveBills([], targetPhone);
}

export function compactBillStoreSettings(
  settings: Partial<StoreSettings> | undefined | null,
  fallbackPhone?: string | null
): StoreSettings {
  const targetPhone = cleanPhoneDigits(fallbackPhone || settings?.phone || getActiveStorePhone());
  const src: any = settings || {};
  const safeUrl = (v: any) => {
    const str = typeof v === 'string' ? v.trim() : '';
    if (!str || str.startsWith('data:') || str.length > 350) return '';
    return str;
  };
  return {
    storeName: src.storeName || '',
    storeNameSinhala: src.storeNameSinhala || src.storeName || '',
    tagline: src.tagline || '',
    address: src.address || '',
    city: src.city || '',
    phone: targetPhone || src.phone || '',
    displayPhone: src.displayPhone || '',
    whatsapp: src.whatsapp || '',
    email: src.email || '',
    logoUrl: safeUrl(src.logoUrl),
    paymentQrUrl: safeUrl(src.paymentQrUrl),
    receiptHeader: src.receiptHeader || '',
    receiptFooter: src.receiptFooter || '',
    currencySymbol: src.currencySymbol || 'Rs.',
    printerWidth: src.printerWidth || '80mm',
    taxRate: Number(src.taxRate) || 0,
    defaultDiscount: Number(src.defaultDiscount) || 0,
    cashierName: src.cashierName || '',
    bankName: src.bankName || '',
    bankAccountNumber: src.bankAccountNumber || '',
    bankAccountName: src.bankAccountName || '',
    bankBranch: src.bankBranch || '',
    deviceTerminalCode: src.deviceTerminalCode || '',
  } as StoreSettings;
}

export function saveBills(bills: Bill[], phoneOverride?: string | null): void {
  try {
    const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
    const isPrimary = isPrimaryStore(targetPhone);
    const key = getStorageKey(BILLS_STORAGE_KEY, targetPhone);
    // Strictly filter out any test bills, strip heavy base64 media & secrets, and ensure bill is tagged with targetPhone
    const baseSettings = compactBillStoreSettings(loadStoreSettings(targetPhone), targetPhone);
    const cleanBills: Bill[] = bills
      .filter((b) => {
        if (isTestBill(b)) {
          if (b && b.id) recordDeletedBillId(b.id, targetPhone);
          return false;
        }
        return true;
      })
      .map((b) => ({
        ...b,
        storePhone: targetPhone,
        storeSettings: compactBillStoreSettings(
          {
            ...baseSettings,
            ...(b.storeSettings || {}),
            phone: targetPhone,
          },
          targetPhone
        ),
      }));
    const sorted = sortBillsDescending(cleanBills);
    const serialized = JSON.stringify(sorted);
    saveCompressed(key, serialized);
    // Only duplicate to legacy unpartitioned key when small so we never double-fill localStorage quota
    if (isPrimary && key !== BILLS_STORAGE_KEY) {
      if (serialized.length < 400000) {
        saveCompressed(BILLS_STORAGE_KEY, serialized);
      } else {
        try {
          localStorage.removeItem(BILLS_STORAGE_KEY);
        } catch {}
      }
    }
    // If any saved bill had its ID mistakenly marked deleted, unrecord it
    sorted.forEach((b) => {
      if (b && b.id && !isTestBill(b)) {
        unrecordDeletedBillId(b.id, targetPhone);
      }
    });
    notifyStorageChanged();
  } catch (e) {
    console.error('Failed to save bills to storage:', e);
  }
}

export function appendBill(bill: Bill, phoneOverride?: string | null): void {
  if (!bill || !bill.id || isTestBill(bill)) {
    return;
  }
  const targetPhone = cleanPhoneDigits(phoneOverride || getActiveStorePhone());
  bill.storePhone = targetPhone;
  unrecordDeletedBillId(bill.id, targetPhone);
  const baseSettings = compactBillStoreSettings(loadStoreSettings(targetPhone), targetPhone);
  bill.storeSettings = compactBillStoreSettings(
    {
      ...baseSettings,
      ...(bill.storeSettings || {}),
      phone: targetPhone,
    },
    targetPhone
  );
  // Calculate reliable profit (selling price total - buying cost total)
  if (typeof bill.totalCost === 'number' && !isNaN(bill.totalCost) && bill.totalCost >= 0) {
    bill.profit = Math.max(0, Math.round((bill.grandTotal - bill.totalCost) * 100) / 100);
  } else {
    bill.profit = Math.max(0, Number(bill.profit || 0));
  }
  // Automatically enforce authentic Sri Lanka Date & Time zone (Asia/Colombo)
  // even if the user's computer clock has an incorrect date or time
  const slNow = getSriLankaDateTime();
  if (bill.date) {
    bill.date = normalizeDateOnly(bill.date);
  }
  if (!bill.date || typeof bill.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(bill.date)) {
    bill.date = slNow.dateStr;
    bill.time = slNow.timeStr;
  }
  if (!bill.time || typeof bill.time !== 'string') {
    bill.time = slNow.timeStr;
  }
  if (!bill.createdAt) {
    bill.createdAt = `${bill.date}T${bill.time}+05:30`;
  }
  const current = loadBills(targetPhone);
  // Filter out any duplicate if same ID
  const deduped = current.filter((b) => b.id !== bill.id);
  const updated = sortBillsDescending([bill, ...deduped]);
  saveBills(updated, targetPhone);
}

export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('94') && digits.length === 11) {
    return '0' + digits.substring(2);
  }
  return digits;
}

export function loadCustomers(phoneOverride?: string | null): CreditCustomer[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(CUSTOMERS_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== CUSTOMERS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(CUSTOMERS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) {
      // Auto-extract customers from existing bills if available
      const bills = loadBills(phoneOverride);
      const extractedMap = new Map<string, CreditCustomer>();
      bills.forEach((b) => {
        if (b.customerPhone) {
          const norm = normalizePhone(b.customerPhone);
          if (norm && !extractedMap.has(norm)) {
            extractedMap.set(norm, {
              id: 'cust-' + norm,
              phone: norm,
              name: b.customerName || 'පාරිභෝගිකයා',
              address: b.customerAddress || '',
              createdAt: b.date || new Date().toISOString(),
              updatedAt: b.date || new Date().toISOString(),
            });
          }
        }
      });
      const initialCustomers = Array.from(extractedMap.values());
      if (initialCustomers.length > 0) {
        saveCustomers(initialCustomers, phoneOverride);
        return initialCustomers;
      }
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load customers from storage:', e);
    return [];
  }
}

export function saveCustomers(customers: CreditCustomer[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(CUSTOMERS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(customers));
    notifyStorageChanged();
  } catch (e) {
    console.error('Failed to save customers to storage:', e);
  }
}

export function findCustomerByPhone(phone: string, customersList?: CreditCustomer[]): CreditCustomer | undefined {
  const norm = normalizePhone(phone);
  if (!norm || norm.length < 5) return undefined;
  const list = customersList || loadCustomers();
  return list.find((c) => normalizePhone(c.phone) === norm);
}

export function saveOrUpdateCustomer(
  data: { phone: string; name: string; address?: string },
  phoneOverride?: string | null
): CreditCustomer {
  const norm = normalizePhone(data.phone);
  const current = loadCustomers(phoneOverride);
  const existingIdx = current.findIndex((c) => normalizePhone(c.phone) === norm);
  const now = new Date().toISOString();

  if (existingIdx >= 0) {
    const updatedCustomer: CreditCustomer = {
      ...current[existingIdx],
      name: data.name.trim() || current[existingIdx].name,
      address: data.address !== undefined ? data.address.trim() : current[existingIdx].address,
      updatedAt: now,
    };
    current[existingIdx] = updatedCustomer;
    saveCustomers(current, phoneOverride);
    return updatedCustomer;
  } else {
    const newCustomer: CreditCustomer = {
      id: 'cust-' + Date.now(),
      phone: norm || data.phone.trim(),
      name: data.name.trim() || 'පාරිභෝගිකයා',
      address: (data.address || '').trim(),
      createdAt: now,
      updatedAt: now,
    };
    const updated = [newCustomer, ...current];
    saveCustomers(updated, phoneOverride);
    return newCustomer;
  }
}

export function getCustomerCreditBalance(phone: string, billsList?: Bill[]): {
  previousBalance: number;
  unpaidBills: Bill[];
  settledBills: Bill[];
  totalCreditBillsCount: number;
} {
  const norm = normalizePhone(phone);
  if (!norm) {
    return { previousBalance: 0, unpaidBills: [], settledBills: [], totalCreditBillsCount: 0 };
  }

  const bills = billsList || loadBills();
  const customerCreditBills = bills.filter(
    (b) => b.paymentMethod === 'credit' && normalizePhone(b.customerPhone || '') === norm
  );

  const unpaidBills = customerCreditBills.filter((b) => !b.isCreditSettled);
  const settledBills = customerCreditBills.filter((b) => b.isCreditSettled);
  const previousBalance = unpaidBills.reduce((sum, b) => sum + (b.grandTotal || 0), 0);

  return {
    previousBalance,
    unpaidBills,
    settledBills,
    totalCreditBillsCount: customerCreditBills.length,
  };
}

export function settleBillCredit(billId: string, isSettled: boolean = true): Bill[] {
  const bills = loadBills();
  const updated = bills.map((b) => {
    if (b.id === billId) {
      return {
        ...b,
        isCreditSettled: isSettled,
        settledAt: isSettled ? new Date().toISOString() : undefined,
      };
    }
    return b;
  });
  saveBills(updated);
  return updated;
}

export function generateSettlementReceiptNumber(existingSettlementsCount: number): string {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const seq = String(existingSettlementsCount + 1).padStart(4, '0');
  return `RCP-${yyyy}${mm}${dd}-${seq}`;
}

export function loadCreditSettlements(phoneOverride?: string | null): CreditSettlement[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(SETTLEMENTS_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== SETTLEMENTS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(SETTLEMENTS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load credit settlements:', e);
    return [];
  }
}

export function saveCreditSettlements(settlements: CreditSettlement[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(SETTLEMENTS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(settlements));
  } catch (e) {
    console.error('Failed to save credit settlements:', e);
  }
}

export function recordCreditSettlement(settlement: CreditSettlement): void {
  const current = loadCreditSettlements();
  const updated = [settlement, ...current];
  saveCreditSettlements(updated);
}

export function processCreditPayment(params: {
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  billId?: string; // If settling a specific bill
  amountPaid: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  cashierName?: string;
  billsList?: Bill[];
}): { updatedBills: Bill[]; settlement: CreditSettlement } {
  const currentBills = params.billsList && params.billsList.length > 0 ? params.billsList : loadBills();
  const storeSettings = loadStoreSettings();
  const settlements = loadCreditSettlements();
  const receiptNumber = generateSettlementReceiptNumber(settlements.length);
  const { dateStr, timeStr, isoSL } = getSriLankaDateTime();

  const norm = normalizePhone(params.customerPhone || '');
  const settledBillIds: string[] = [];
  let invoiceRef: string | undefined = undefined;

  let totalPreviousDue = 0;

  const matchesDebtorBill = (b: Bill) => {
    if (b.paymentMethod !== 'credit' || b.isCreditSettled) return false;
    const bNorm = normalizePhone(b.customerPhone || '');
    if (norm) return bNorm === norm;
    return !bNorm && (b.customerName || '').trim().toLowerCase() === (params.customerName || '').trim().toLowerCase();
  };

  if (params.billId) {
    // Settling a specific bill
    const targetBill = currentBills.find((b) => b.id === params.billId);
    if (targetBill) {
      invoiceRef = targetBill.invoiceNumber;
      totalPreviousDue = targetBill.grandTotal;
    }
  } else {
    // Settling for customer across all unpaid credit bills
    const customerUnpaidBills = currentBills.filter(matchesDebtorBill);
    totalPreviousDue = customerUnpaidBills.reduce((sum, b) => sum + b.grandTotal, 0);
  }

  // Calculate remaining balance
  const remainingBalance = Math.max(0, totalPreviousDue - params.amountPaid);

  // Update bills
  let amountLeftToAllocate = params.amountPaid;
  const updatedBills = currentBills.map((b) => {
    // Specific bill settlement
    if (params.billId && b.id === params.billId) {
      settledBillIds.push(b.id);
      return {
        ...b,
        isCreditSettled: params.amountPaid >= b.grandTotal,
        settledAt: isoSL,
        settledAmount: params.amountPaid,
        settlementMethod: params.paymentMethod,
        settlementReceiptNumber: receiptNumber,
      };
    }

    // Customer wide settlement (oldest first or any unpaid)
    if (!params.billId && matchesDebtorBill(b)) {
      if (amountLeftToAllocate >= b.grandTotal) {
        amountLeftToAllocate -= b.grandTotal;
        settledBillIds.push(b.id);
        return {
          ...b,
          isCreditSettled: true,
          settledAt: isoSL,
          settledAmount: b.grandTotal,
          settlementMethod: params.paymentMethod,
          settlementReceiptNumber: receiptNumber,
        };
      }
    }

    return b;
  });

  saveBills(updatedBills);

  const settlement: CreditSettlement = {
    id: 'settle-' + Date.now(),
    receiptNumber,
    date: dateStr,
    time: timeStr,
    customerName: params.customerName || 'පාරිභෝගිකයා',
    customerPhone: params.customerPhone,
    customerAddress: params.customerAddress,
    billId: params.billId,
    invoiceNumber: invoiceRef,
    previousCreditBalance: totalPreviousDue,
    amountPaid: params.amountPaid,
    remainingBalance,
    paymentMethod: params.paymentMethod,
    notes: params.notes,
    cashierName: params.cashierName || storeSettings.cashierName || 'Cashier 01',
    storeSettings,
    settledBillIds,
  };

  recordCreditSettlement(settlement);

  return { updatedBills, settlement };
}

/**
 * Loads registered employees for the active store phone
 */
export function loadEmployees(phoneOverride?: string | null): Employee[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(EMPLOYEES_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== EMPLOYEES_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(EMPLOYEES_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load employees:', e);
    return [];
  }
}

/**
 * Saves employees for the active store phone
 */
export function saveEmployees(employees: Employee[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(EMPLOYEES_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(employees));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_employees_updated', { detail: employees }));
  } catch (e) {
    console.error('Failed to save employees:', e);
  }
}

/**
 * Adds or updates an employee
 */
export function saveOrUpdateEmployee(data: {
  id?: string;
  name: string;
  phone: string;
  role: 'admin' | 'cashier' | 'manager' | 'staff';
  pin: string;
  isActive: boolean;
  basicSalary?: number;
  epfNumber?: string;
  notes?: string;
}): Employee {
  const current = loadEmployees();
  const now = new Date().toISOString();

  if (data.id) {
    const idx = current.findIndex((e) => e.id === data.id);
    if (idx >= 0) {
      const updated: Employee = {
        ...current[idx],
        name: data.name.trim(),
        phone: data.phone.trim(),
        role: data.role,
        pin: data.pin.trim(),
        isActive: data.isActive,
        basicSalary: typeof data.basicSalary === 'number' ? data.basicSalary : current[idx].basicSalary,
        epfNumber: data.epfNumber !== undefined ? data.epfNumber.trim() : current[idx].epfNumber,
        notes: data.notes?.trim(),
      };
      current[idx] = updated;
      saveEmployees(current);
      return updated;
    }
  }

  const newEmp: Employee = {
    id: 'emp-' + Date.now(),
    name: data.name.trim(),
    phone: data.phone.trim(),
    role: data.role,
    pin: data.pin.trim(),
    isActive: data.isActive,
    basicSalary: typeof data.basicSalary === 'number' ? data.basicSalary : 0,
    epfNumber: data.epfNumber?.trim() || '',
    notes: data.notes?.trim(),
    createdAt: now,
  };

  const updatedList = [newEmp, ...current];
  saveEmployees(updatedList);
  return newEmp;
}

/**
 * Deletes an employee by ID
 */
export function deleteEmployee(id: string): void {
  const current = loadEmployees();
  const updated = current.filter((e) => e.id !== id);
  saveEmployees(updated);
}

/**
 * Loads payroll (salary & advance) payment records for active store phone
 */
export function loadPayrolls(phoneOverride?: string | null): PayrollPaymentRecord[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(PAYROLLS_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== PAYROLLS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(PAYROLLS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load payrolls:', e);
    return [];
  }
}

/**
 * Saves payroll payment records for active store phone
 */
export function savePayrolls(payrolls: PayrollPaymentRecord[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(PAYROLLS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(payrolls));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_payrolls_updated', { detail: payrolls }));
  } catch (e) {
    console.error('Failed to save payrolls:', e);
  }
}

/**
 * Generates sequential pay slip number (e.g. PAY-20261119-001)
 */
export function generateNextPaySlipNumber(phoneOverride?: string | null): string {
  const dateStr = getSriLankaDateTime().dateStr.replace(/-/g, '');
  const list = loadPayrolls(phoneOverride);
  const todayCount = list.filter((p) => (p.slipNumber || '').startsWith(`PAY-${dateStr}`)).length;
  return `PAY-${dateStr}-${String(todayCount + 1).padStart(3, '0')}`;
}

/**
 * Adds or updates a payroll record
 */
export function saveOrUpdatePayroll(
  record: PayrollPaymentRecord,
  phoneOverride?: string | null
): PayrollPaymentRecord {
  const current = loadPayrolls(phoneOverride);
  const idx = current.findIndex((p) => p.id === record.id);
  if (idx >= 0) {
    current[idx] = record;
    savePayrolls(current, phoneOverride);
    return record;
  }
  const updated = [record, ...current];
  savePayrolls(updated, phoneOverride);
  return record;
}

/**
 * Deletes a payroll record (and its linked expense & bank transaction if present)
 */
export function deletePayroll(id: string, phoneOverride?: string | null): void {
  const current = loadPayrolls(phoneOverride);
  const target = current.find((p) => p.id === id);
  const updated = current.filter((p) => p.id !== id);
  savePayrolls(updated, phoneOverride);

  if (target?.linkedExpenseId) {
    deleteExpense(target.linkedExpenseId, phoneOverride);
  } else if (target?.linkedBankTxId) {
    deleteBankTransaction(target.linkedBankTxId, phoneOverride);
  }
}

/**
 * Loads stock suppliers / wholesale distributors for active store phone
 */
export function loadSuppliers(phoneOverride?: string | null): Supplier[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(SUPPLIERS_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== SUPPLIERS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(SUPPLIERS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load suppliers:', e);
    return [];
  }
}

/**
 * Saves stock suppliers for active store phone
 */
export function saveSuppliers(suppliers: Supplier[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(SUPPLIERS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(suppliers));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_suppliers_updated', { detail: suppliers }));
  } catch (e) {
    console.error('Failed to save suppliers:', e);
  }
}

/**
 * Adds or updates a stock supplier
 */
export function saveOrUpdateSupplier(
  data: {
    id?: string;
    name: string;
    contactPerson?: string;
    phone: string;
    whatsapp?: string;
    address?: string;
    categories?: string;
    outstandingBalance?: number;
    bankAccountDetails?: string;
    notes?: string;
  },
  phoneOverride?: string | null
): Supplier {
  const current = loadSuppliers(phoneOverride);
  const now = new Date().toISOString();

  if (data.id) {
    const idx = current.findIndex((s) => s.id === data.id);
    if (idx >= 0) {
      const updated: Supplier = {
        ...current[idx],
        name: data.name.trim(),
        contactPerson: data.contactPerson?.trim() || '',
        phone: data.phone.trim(),
        whatsapp: data.whatsapp?.trim() || '',
        address: data.address?.trim() || '',
        categories: data.categories?.trim() || '',
        outstandingBalance: typeof data.outstandingBalance === 'number' ? data.outstandingBalance : current[idx].outstandingBalance,
        bankAccountDetails: data.bankAccountDetails?.trim() || '',
        notes: data.notes?.trim() || '',
        updatedAt: now,
      };
      current[idx] = updated;
      saveSuppliers(current, phoneOverride);
      return updated;
    }
  }

  const newSupplier: Supplier = {
    id: 'sup-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    name: data.name.trim(),
    contactPerson: data.contactPerson?.trim() || '',
    phone: data.phone.trim(),
    whatsapp: data.whatsapp?.trim() || '',
    address: data.address?.trim() || '',
    categories: data.categories?.trim() || '',
    outstandingBalance: Number(data.outstandingBalance) || 0,
    bankAccountDetails: data.bankAccountDetails?.trim() || '',
    notes: data.notes?.trim() || '',
    createdAt: now,
    updatedAt: now,
  };

  const updatedList = [newSupplier, ...current];
  saveSuppliers(updatedList, phoneOverride);
  return newSupplier;
}

/**
 * Deletes a supplier by ID
 */
export function deleteSupplier(id: string, phoneOverride?: string | null): void {
  const current = loadSuppliers(phoneOverride);
  const updated = current.filter((s) => s.id !== id);
  saveSuppliers(updated, phoneOverride);
}

/**
 * Loads supplier payment records for active store phone
 */
export function loadSupplierPayments(phoneOverride?: string | null): SupplierPaymentRecord[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(SUPPLIER_PAYMENTS_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== SUPPLIER_PAYMENTS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(SUPPLIER_PAYMENTS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load supplier payments:', e);
    return [];
  }
}

/**
 * Saves supplier payment records for active store phone
 */
export function saveSupplierPayments(payments: SupplierPaymentRecord[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(SUPPLIER_PAYMENTS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(payments));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_supplier_payments_updated', { detail: payments }));
  } catch (e) {
    console.error('Failed to save supplier payments:', e);
  }
}

export function generateSupplierVoucherNumber(existingCount: number): string {
  const { dateStr } = getSriLankaDateTime();
  const datePart = dateStr.replace(/-/g, '');
  const seq = String(existingCount + 1).padStart(4, '0');
  return `SUP-${datePart}-${seq}`;
}

export function processSupplierPayment(
  params: {
    supplierId?: string;
    supplierName: string;
    supplierPhone?: string;
    supplierAddress?: string;
    billNumber?: string;
    previousBalance?: number;
    amountPaid: number;
    paymentMethod: PaymentMethod;
    notes?: string;
    cashierName?: string;
  },
  phoneOverride?: string | null
): { payment: SupplierPaymentRecord; updatedSuppliers: Supplier[] } {
  const storeSettings = loadStoreSettings(phoneOverride);
  const existingPayments = loadSupplierPayments(phoneOverride);
  const voucherNumber = generateSupplierVoucherNumber(existingPayments.length);
  const { dateStr, timeStr } = getSriLankaDateTime();
  const currentSuppliers = loadSuppliers(phoneOverride);

  const normParamPhone = normalizePhone(params.supplierPhone || '');
  let matchedIdx = -1;
  if (params.supplierId) {
    matchedIdx = currentSuppliers.findIndex((s) => s.id === params.supplierId);
  }
  if (matchedIdx < 0 && normParamPhone) {
    matchedIdx = currentSuppliers.findIndex((s) => normalizePhone(s.phone || '') === normParamPhone);
  }

  let prevBalance = typeof params.previousBalance === 'number' ? params.previousBalance : 0;
  let updatedSuppliers = [...currentSuppliers];

  if (matchedIdx >= 0) {
    const sup = currentSuppliers[matchedIdx];
    prevBalance = typeof params.previousBalance === 'number' && params.previousBalance > 0
      ? params.previousBalance
      : Number(sup.outstandingBalance) || 0;
    const newOutstanding = Math.max(0, (Number(sup.outstandingBalance) || 0) - params.amountPaid);
    updatedSuppliers[matchedIdx] = {
      ...sup,
      outstandingBalance: newOutstanding,
      updatedAt: new Date().toISOString(),
    };
    saveSuppliers(updatedSuppliers, phoneOverride);
  }

  const remainingBalance = Math.max(0, prevBalance - params.amountPaid);

  const payment: SupplierPaymentRecord = {
    id: 'suppay-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    voucherNumber,
    date: dateStr,
    time: timeStr,
    supplierId: matchedIdx >= 0 ? updatedSuppliers[matchedIdx].id : params.supplierId,
    supplierName: (params.supplierName || (matchedIdx >= 0 ? updatedSuppliers[matchedIdx].name : 'සැපයුම්කරු')).trim(),
    supplierPhone: (params.supplierPhone || (matchedIdx >= 0 ? updatedSuppliers[matchedIdx].phone : '')).trim(),
    supplierAddress: (params.supplierAddress || (matchedIdx >= 0 ? updatedSuppliers[matchedIdx].address : '') || '').trim(),
    billNumber: params.billNumber?.trim() || undefined,
    previousBalance: prevBalance,
    amountPaid: params.amountPaid,
    remainingBalance,
    paymentMethod: params.paymentMethod,
    notes: params.notes?.trim() || undefined,
    cashierName: params.cashierName || storeSettings.cashierName || 'Cashier 01',
    storeSettings,
  };

  saveSupplierPayments([payment, ...existingPayments], phoneOverride);
  return { payment, updatedSuppliers };
}

/**
 * Loads store expenses for active store phone
 */
export function loadExpenses(phoneOverride?: string | null): ExpenseRecord[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(EXPENSES_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== EXPENSES_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(EXPENSES_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load expenses:', e);
    return [];
  }
}

/**
 * Saves store expenses for active store phone
 */
export function saveExpenses(expenses: ExpenseRecord[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(EXPENSES_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(expenses));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_expenses_updated', { detail: expenses }));
  } catch (e) {
    console.error('Failed to save expenses:', e);
  }
}

/**
 * Adds or updates a store expense
 */
export function saveOrUpdateExpense(
  data: Partial<ExpenseRecord> & { amount: number; category: string; paymentMethod: PaymentMethod },
  phoneOverride?: string | null
): ExpenseRecord {
  const current = loadExpenses(phoneOverride);
  const now = new Date().toISOString();
  const slDateTime = getSriLankaDateTime();

  if (data.id) {
    const idx = current.findIndex((e) => e.id === data.id);
    if (idx >= 0) {
      const updated: ExpenseRecord = {
        ...current[idx],
        ...data,
      };
      current[idx] = updated;
      saveExpenses(current, phoneOverride);
      return updated;
    }
  }

  const newExpense: ExpenseRecord = {
    id: data.id || 'exp-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    date: data.date || slDateTime.dateStr,
    time: data.time || slDateTime.timeStr,
    category: data.category,
    amount: Number(data.amount) || 0,
    paymentMethod: data.paymentMethod || 'cash',
    cashSource: data.cashSource,
    bankName: data.bankName?.trim() || '',
    cardDetails: data.cardDetails?.trim() || '',
    chequeNumber: data.chequeNumber?.trim() || '',
    linkedBankTxId: data.linkedBankTxId || '',
    linkedPayrollId: data.linkedPayrollId || '',
    recipient: data.recipient?.trim() || '',
    notes: data.notes?.trim() || '',
    recordedBy: data.recordedBy || getCurrentUser().name || 'Admin',
    createdAt: now,
  };

  const updatedList = [newExpense, ...current];
  saveExpenses(updatedList, phoneOverride);
  return newExpense;
}

/**
 * Deletes an expense by ID (and any linked bank transaction)
 */
export function deleteExpense(id: string, phoneOverride?: string | null): void {
  const current = loadExpenses(phoneOverride);
  const target = current.find((e) => e.id === id);
  const updated = current.filter((e) => e.id !== id);
  saveExpenses(updated, phoneOverride);

  if (target?.linkedBankTxId) {
    deleteBankTransaction(target.linkedBankTxId, phoneOverride);
  }
}

export const DEFAULT_SRI_LANKAN_BANKS = [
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

/**
 * Loads bank transactions for active store phone
 */
export function loadBankTransactions(phoneOverride?: string | null): BankTransactionRecord[] {
  try {
    const isPrimary = isPrimaryStore(phoneOverride);
    const key = getStorageKey(BANK_TRANSACTIONS_STORAGE_KEY, phoneOverride);
    let raw = localStorage.getItem(key);
    if (!raw && isPrimary && key !== BANK_TRANSACTIONS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(BANK_TRANSACTIONS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load bank transactions:', e);
    return [];
  }
}

/**
 * Saves bank transactions for active store phone
 */
export function saveBankTransactions(transactions: BankTransactionRecord[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(BANK_TRANSACTIONS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(transactions));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_bank_transactions_updated', { detail: transactions }));
  } catch (e) {
    console.error('Failed to save bank transactions:', e);
  }
}

/**
 * Adds or updates a bank transaction
 */
export function saveOrUpdateBankTransaction(
  data: Partial<BankTransactionRecord> & { bankName: string; type: BankTransactionType; amount: number },
  phoneOverride?: string | null
): BankTransactionRecord {
  const current = loadBankTransactions(phoneOverride);
  const now = new Date().toISOString();
  const slDateTime = getSriLankaDateTime();

  if (data.id) {
    const idx = current.findIndex((b) => b.id === data.id);
    if (idx >= 0) {
      const updated: BankTransactionRecord = {
        ...current[idx],
        ...data,
      };
      current[idx] = updated;
      saveBankTransactions(current, phoneOverride);
      return updated;
    }
  }

  const newTx: BankTransactionRecord = {
    id: data.id || 'btx-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    date: data.date || slDateTime.dateStr,
    time: data.time || slDateTime.timeStr,
    bankName: data.bankName.trim(),
    toBankName: data.toBankName?.trim() || '',
    chequeAction: data.chequeAction,
    paymentSource: data.paymentSource || 'manual',
    linkedExpenseId: data.linkedExpenseId || '',
    accountNumber: data.accountNumber?.trim() || '',
    accountName: data.accountName?.trim() || '',
    type: data.type,
    amount: Number(data.amount) || 0,
    reference: data.reference?.trim() || '',
    notes: data.notes?.trim() || '',
    recordedBy: data.recordedBy || getCurrentUser().name || 'Admin',
    createdAt: now,
  };

  const updatedList = [newTx, ...current];
  saveBankTransactions(updatedList, phoneOverride);
  return newTx;
}

/**
 * Deletes a bank transaction by ID
 */
export function deleteBankTransaction(id: string, phoneOverride?: string | null): void {
  const current = loadBankTransactions(phoneOverride);
  const updated = current.filter((b) => b.id !== id);
  saveBankTransactions(updated, phoneOverride);
}

/**
 * Loads user-added custom banks for active store phone
 */
export function loadCustomBanks(phoneOverride?: string | null): CustomBankRecord[] {
  try {
    const key = getStorageKey(CUSTOM_BANKS_STORAGE_KEY, phoneOverride);
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load custom banks:', e);
    return [];
  }
}

/**
 * Saves custom banks for active store phone
 */
export function saveCustomBanks(banks: CustomBankRecord[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(CUSTOM_BANKS_STORAGE_KEY, phoneOverride);
    localStorage.setItem(key, JSON.stringify(banks));
    notifyStorageChanged();
    window.dispatchEvent(new CustomEvent('sahanya_custom_banks_updated', { detail: banks }));
  } catch (e) {
    console.error('Failed to save custom banks:', e);
  }
}

/**
 * Adds a new custom bank
 */
export function addCustomBank(
  name: string,
  accountNumber?: string,
  phoneOverride?: string | null
): CustomBankRecord {
  const cleanName = name.trim();
  const current = loadCustomBanks(phoneOverride);
  const existing = current.find(
    (b) => b.short.toLowerCase() === cleanName.toLowerCase() || b.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (existing) return existing;

  const newBank: CustomBankRecord = {
    id: 'bank-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
    name: cleanName,
    short: cleanName,
    accountNumber: accountNumber?.trim() || '',
    createdAt: new Date().toISOString(),
  };
  saveCustomBanks([newBank, ...current], phoneOverride);
  return newBank;
}

/**
 * Deletes a custom bank by ID
 */
export function deleteCustomBank(id: string, phoneOverride?: string | null): void {
  const current = loadCustomBanks(phoneOverride);
  const updated = current.filter((b) => b.id !== id);
  saveCustomBanks(updated, phoneOverride);
}

/**
 * Loads isolated Online Orders for a specific registered store phone
 */
export function loadOnlineOrders(phoneOverride?: string | null): OnlineOrder[] {
  try {
    const key = getStorageKey(ONLINE_ORDERS_STORAGE_KEY, phoneOverride);
    const raw = loadCompressed(key) || localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...parsed].sort((a: OnlineOrder, b: OnlineOrder) => {
      const ta = new Date(a.createdAt || a.date || 0).getTime();
      const tb = new Date(b.createdAt || b.date || 0).getTime();
      return tb - ta;
    });
  } catch (e) {
    console.error('Failed to load online orders:', e);
    return [];
  }
}

/**
 * Saves isolated Online Orders for a specific registered store phone
 */
export function saveOnlineOrders(orders: OnlineOrder[], phoneOverride?: string | null): void {
  try {
    const key = getStorageKey(ONLINE_ORDERS_STORAGE_KEY, phoneOverride);
    const sorted = [...(Array.isArray(orders) ? orders : [])].sort((a, b) => {
      const ta = new Date(a.createdAt || a.date || 0).getTime();
      const tb = new Date(b.createdAt || b.date || 0).getTime();
      return tb - ta;
    });
    saveCompressed(key, JSON.stringify(sorted));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sahanya_online_orders_updated', { detail: { orders: sorted, phone: getEffectiveStorePhone(phoneOverride) } }));
    }
  } catch (e) {
    console.error('Failed to save online orders:', e);
  }
}



export interface CurrentUser {
  name: string;
  role: string;
  phone?: string;
  employeeId?: string;
}

export function getCurrentUser(): CurrentUser {
  try {
    const raw = sessionStorage.getItem(CURRENT_USER_KEY) || localStorage.getItem(CURRENT_USER_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { name: 'ප්‍රධාන පරිපාලක (Admin)', role: 'admin' };
}

export function setCurrentUser(user: CurrentUser): void {
  try {
    const data = JSON.stringify(user);
    sessionStorage.setItem(CURRENT_USER_KEY, data);
    localStorage.setItem(CURRENT_USER_KEY, data);
  } catch (e) {
    console.error('Failed to set current user:', e);
  }
}

export function clearCurrentUser(): void {
  try {
    sessionStorage.removeItem(CURRENT_USER_KEY);
    localStorage.removeItem(CURRENT_USER_KEY);
  } catch {}
}

export function loadStoreSettings(phoneOverride?: string | null): StoreSettings {
  try {
    const effectivePhone = getEffectiveStorePhone(phoneOverride);
    const isMaster = effectivePhone === SHARED_STORE_PHONE;
    const isPrimary = effectivePhone === PRIMARY_STORE_PHONE;
    const key = getStorageKey(SETTINGS_STORAGE_KEY, effectivePhone);
    let raw = localStorage.getItem(key);

    if (!raw && isPrimary && key !== SETTINGS_STORAGE_KEY) {
      const defaultRaw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (defaultRaw) {
        raw = defaultRaw;
        localStorage.setItem(key, defaultRaw);
      }
    }

    if (!raw) {
      if (isMaster) {
        saveStoreSettings(DEFAULT_MASTER_SETTINGS, effectivePhone);
        return DEFAULT_MASTER_SETTINGS;
      }
      if (isPrimary) {
        saveStoreSettings(SAHANYA_STORE_SETTINGS, effectivePhone);
        return SAHANYA_STORE_SETTINGS;
      }
      const otherSettings: StoreSettings = {
        ...DEFAULT_STORE_SETTINGS,
        storeName: 'මගේ වෙළඳසැල',
        storeNameSinhala: 'මගේ වෙළඳසැල',
        address: '',
        phone: effectivePhone,
        whatsapp: effectivePhone,
        logoUrl: '',
      };
      saveStoreSettings(otherSettings, effectivePhone);
      return otherSettings;
    }

    const parsed = JSON.parse(raw);

    if (isMaster) {
      const hasPlaceholderOrSahanya =
        !parsed.storeName ||
        parsed.storeName === 'මගේ වෙළඳසැල' ||
        parsed.storeName === 'SAHANYA COOL HOUSE' ||
        parsed.storeNameSinhala === 'සහන්‍යා කූල් හවුස්' ||
        parsed.logoUrl === '/sahanya_logo.png' ||
        parsed.logoUrl === '/odmart_logo.svg' ||
        !parsed.logoUrl;
      if (hasPlaceholderOrSahanya) {
        const updated: StoreSettings = {
          ...DEFAULT_MASTER_SETTINGS,
          ...parsed,
          storeName: 'OD MART',
          storeNameSinhala: 'OD MART',
          tagline: parsed.tagline && !parsed.tagline.includes('නැවුම් මස්') ? parsed.tagline : DEFAULT_MASTER_SETTINGS.tagline,
          address: parsed.address && !parsed.address.includes('Deniyaya') ? parsed.address : '',
          city: parsed.city === 'DENIYAYA' ? '' : parsed.city || '',
          phone: SHARED_STORE_PHONE,
          displayPhone: SHARED_STORE_PHONE,
          ownerName: 'OD MART',
          loginUsername: 'OD MART',
          logoUrl:
            parsed.logoUrl && parsed.logoUrl !== '/sahanya_logo.png' && parsed.logoUrl !== '/odmart_logo.svg'
              ? parsed.logoUrl
              : '/assets/aistudio/image_10ea051__1__2926d5ad.jpg',
        };
        saveStoreSettings(updated, effectivePhone);
        return updated;
      }
      return {
        ...DEFAULT_MASTER_SETTINGS,
        ...parsed,
        phone: parsed.phone || SHARED_STORE_PHONE,
        logoUrl:
          parsed.logoUrl && parsed.logoUrl !== '/sahanya_logo.png' && parsed.logoUrl !== '/odmart_logo.svg'
            ? parsed.logoUrl
            : '/assets/aistudio/image_10ea051__1__2926d5ad.jpg',
      };
    }

    if (isPrimary) {
      if (
        !parsed.storeName ||
        parsed.storeName === 'LANKA SUPER & MEAT CENTER' ||
        parsed.storeName === 'මගේ වෙළඳසැල' ||
        parsed.address?.includes('කුරුණෑගල') ||
        parsed.phone?.includes('123 4567') ||
        parsed.phone?.includes('041 227 3456')
      ) {
        const updated = {
          ...SAHANYA_STORE_SETTINGS,
          ...parsed,
          storeName: 'SAHANYA COOL HOUSE',
          storeNameSinhala: 'සහන්‍යා කූල් හවුස්',
          address: 'ප්‍රධාන වීදිය, දෙනියාය (Main Street, Deniyaya)',
          phone: '0777535270',
          displayPhone: '0777535270',
          whatsapp: '94777535270',
          logoUrl: parsed.logoUrl || '/sahanya_logo.png',
        };
        saveStoreSettings(updated, effectivePhone);
        return updated;
      }
      const primaryMerged = {
        ...SAHANYA_STORE_SETTINGS,
        ...parsed,
        phone: parsed.phone || PRIMARY_STORE_PHONE,
        logoUrl:
          parsed.logoUrl && !isMasterLogoPath(parsed.logoUrl)
            ? parsed.logoUrl
            : parsed.logoUrl !== undefined && !isMasterLogoPath(parsed.logoUrl)
            ? parsed.logoUrl
            : '/sahanya_logo.png',
      };
      const primarySan = sanitizeNonPrimaryStoreSettings(primaryMerged, effectivePhone);
      if (primarySan.changed) {
        try {
          localStorage.setItem(key, JSON.stringify(primarySan.settings));
        } catch {}
      }
      return primarySan.settings;
    }

    const mergedRaw: StoreSettings = {
      ...DEFAULT_STORE_SETTINGS,
      ...parsed,
      phone: parsed.phone || effectivePhone,
      logoUrl:
        parsed.logoUrl &&
        parsed.logoUrl !== '/sahanya_logo.png' &&
        parsed.logoUrl !== '/sahanya_logo.svg' &&
        !isMasterLogoPath(parsed.logoUrl)
          ? parsed.logoUrl
          : '',
    };
    const { settings: sanitized, changed } = sanitizeNonPrimaryStoreSettings(mergedRaw, effectivePhone);
    if (changed) {
      try {
        localStorage.setItem(key, JSON.stringify(sanitized));
      } catch {}
    }
    return sanitized;
  } catch (e) {
    console.error('Failed to load settings:', e);
    if (isMasterStore(phoneOverride)) return DEFAULT_MASTER_SETTINGS;
    if (isPrimaryStore(phoneOverride)) return SAHANYA_STORE_SETTINGS;
    const eff = getEffectiveStorePhone(phoneOverride);
    return {
      ...DEFAULT_STORE_SETTINGS,
      storeName: 'මගේ වෙළඳසැල',
      storeNameSinhala: 'මගේ වෙළඳසැල',
      address: '',
      phone: eff,
      displayPhone: eff,
      whatsapp: eff,
      logoUrl: '',
    };
  }
}

export function saveStoreSettings(settings: StoreSettings, phoneOverride?: string | null): void {
  try {
    const effectivePhone = getEffectiveStorePhone(phoneOverride);
    const key = getStorageKey(SETTINGS_STORAGE_KEY, effectivePhone);
    let nextToSave: StoreSettings = settings;
    try {
      const existingRaw = localStorage.getItem(key);
      if (existingRaw) {
        const existing = JSON.parse(existingRaw) as Partial<StoreSettings>;
        const exDetTs = existing.storeDetailsUpdatedAt ? new Date(existing.storeDetailsUpdatedAt).getTime() : 0;
        const inDetTs = settings.storeDetailsUpdatedAt ? new Date(settings.storeDetailsUpdatedAt).getTime() : 0;
        const isNonPrimary = effectivePhone !== PRIMARY_STORE_PHONE && effectivePhone !== SHARED_STORE_PHONE;
        const mergedProtected: any = { ...settings };
        for (const dKey of ['address', 'city', 'displayPhone', 'whatsapp', 'tagline', 'receiptFooter'] as const) {
          let exVal = String((existing as any)[dKey] || '').trim();
          let inVal = String((settings as any)[dKey] || '').trim();
          if (isNonPrimary && dKey === 'address') {
            if (exVal.toLowerCase().includes('main street, deniyaya') || exVal.toLowerCase().includes('ප්‍රධාන වීදිය, දෙනියාය')) exVal = '';
            if (inVal.toLowerCase().includes('main street, deniyaya') || inVal.toLowerCase().includes('ප්‍රධාන වීදිය, දෙනියාය')) inVal = '';
          }
          if (isNonPrimary && dKey === 'city') {
            if (exVal.toUpperCase() === 'DENIYAYA') exVal = '';
            if (inVal.toUpperCase() === 'DENIYAYA') inVal = '';
          }
          if (exDetTs > inDetTs && exVal) {
            mergedProtected[dKey] = exVal;
          } else if (exVal && !inVal && !(inDetTs > exDetTs)) {
            mergedProtected[dKey] = exVal;
          }
        }
        if (exDetTs > inDetTs && existing.storeDetailsUpdatedAt) {
          mergedProtected.storeDetailsUpdatedAt = existing.storeDetailsUpdatedAt;
        } else if (!mergedProtected.storeDetailsUpdatedAt && existing.storeDetailsUpdatedAt) {
          mergedProtected.storeDetailsUpdatedAt = existing.storeDetailsUpdatedAt;
        }
        nextToSave = mergedProtected;
      }
    } catch {}
    const toSave =
      effectivePhone !== SHARED_STORE_PHONE
        ? sanitizeNonPrimaryStoreSettings(nextToSave, effectivePhone).settings
        : nextToSave;
    localStorage.setItem(key, JSON.stringify(toSave));
    notifyStorageChanged();
  } catch (e) {
    console.error('Failed to save settings:', e);
  }
}

// Authoritative Time Sync Engine:
// Automatically syncs with the server's authoritative atomic time so that
// even if the user's computer/device date or time is wrong, bills are always
// saved with the true Sri Lanka date & time zone (Asia/Colombo, UTC+5:30).

let serverTimeBaseUtc: number | null = null;
let serverTimeCalibratedPerfMs: number = 0;

export function calibrateServerTime(serverTimestampUtc: number): void {
  if (typeof serverTimestampUtc === 'number' && !isNaN(serverTimestampUtc) && serverTimestampUtc > 0) {
    serverTimeBaseUtc = serverTimestampUtc;
    serverTimeCalibratedPerfMs = typeof performance !== 'undefined' ? performance.now() : 0;
    try {
      localStorage.setItem('sl_last_server_time_utc', String(serverTimestampUtc));
      localStorage.setItem('sl_last_server_calibrated_at', String(Date.now()));
    } catch {}
  }
}

export function getAuthoritativeNow(): Date {
  if (serverTimeBaseUtc !== null && typeof performance !== 'undefined') {
    const elapsed = performance.now() - serverTimeCalibratedPerfMs;
    return new Date(serverTimeBaseUtc + elapsed);
  }
  // Try recovery from last saved calibration if device clock is skewed
  try {
    const savedUtc = localStorage.getItem('sl_last_server_time_utc');
    const savedAt = localStorage.getItem('sl_last_server_calibrated_at');
    if (savedUtc && savedAt) {
      const utcNum = Number(savedUtc);
      const atNum = Number(savedAt);
      if (!isNaN(utcNum) && !isNaN(atNum)) {
        const clientElapsed = Date.now() - atNum;
        if (clientElapsed >= 0 && clientElapsed < 7 * 86400 * 1000) {
          return new Date(utcNum + clientElapsed);
        }
      }
    }
  } catch {}
  return new Date();
}

export async function syncAuthoritativeSriLankaTime(): Promise<void> {
  try {
    const res = await fetch('/api/server-time');
    if (res.ok) {
      const json = await res.json();
      if (json && json.serverTimeUtc) {
        calibrateServerTime(json.serverTimeUtc);
      }
    }
  } catch {}
}

// Automatically trigger initial time calibration in browser environments
if (typeof window !== 'undefined') {
  setTimeout(() => {
    syncAuthoritativeSriLankaTime().catch(() => {});
  }, 100);
  setInterval(() => {
    syncAuthoritativeSriLankaTime().catch(() => {});
  }, 5 * 60 * 1000);
}

/**
 * Normalizes any date string (YYYY-MM-DD, YYYY.MM.DD, DD/MM/YYYY, DD.MM.YYYY, etc.) to clean YYYY-MM-DD.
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

export function getSriLankaDateTime(dateInput?: Date | string | number): {
  dateStr: string;
  timeStr: string;
  timeStr12: string;
  isoSL: string;
  displayFormatted: string;
} {
  const d = dateInput ? new Date(dateInput) : getAuthoritativeNow();
  try {
    const formatterDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const dateStr = formatterDate.format(d); // "YYYY-MM-DD"

    const formatterTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const timeStr = formatterTime.format(d); // "HH:MM:SS"

    const formatterTime12 = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Colombo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const timeStr12 = formatterTime12.format(d);

    return {
      dateStr,
      timeStr,
      timeStr12,
      isoSL: `${dateStr}T${timeStr}+05:30`,
      displayFormatted: `${dateStr} ${timeStr12}`,
    };
  } catch {
    const utcTime = d.getTime() + d.getTimezoneOffset() * 60000;
    const slTime = new Date(utcTime + 330 * 60000);
    const yyyy = slTime.getFullYear();
    const mm = String(slTime.getMonth() + 1).padStart(2, '0');
    const dd = String(slTime.getDate()).padStart(2, '0');
    const hh = String(slTime.getHours()).padStart(2, '0');
    const min = String(slTime.getMinutes()).padStart(2, '0');
    const ss = String(slTime.getSeconds()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const timeStr = `${hh}:${min}:${ss}`;
    return {
      dateStr,
      timeStr,
      timeStr12: timeStr,
      isoSL: `${dateStr}T${timeStr}+05:30`,
      displayFormatted: `${dateStr} ${timeStr}`,
    };
  }
}

export function generateInvoiceNumber(
  existingBillsCount?: number,
  phoneOverride?: string | null,
  customTerminalCode?: string
): string {
  const { dateStr } = getSriLankaDateTime();
  const dateFormatted = dateStr.replace(/-/g, '');
  const terminal = (customTerminalCode || getDeviceTerminalCode() || 'D1').trim().toUpperCase();

  let count = typeof existingBillsCount === 'number' && existingBillsCount >= 0 ? existingBillsCount : -1;
  if (count < 0) {
    try {
      const allBills = loadBills(phoneOverride);
      // Count today's bills for this specific terminal/device
      const todayTerminalBills = allBills.filter(
        (b) =>
          b &&
          normalizeDateOnly(b.date) === dateStr &&
          (b.terminalCode === terminal || (b.invoiceNumber && b.invoiceNumber.includes(`-${terminal}-`)))
      );
      count = todayTerminalBills.length;
    } catch {
      count = 0;
    }
  }
  const seq = String(count + 1).padStart(4, '0');
  return `INV-${dateFormatted}-${terminal}-${seq}`;
}

export function exportFullBackup(targetPhone?: string): string {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const data = {
    app: 'Lanka POS & Barcode Scale System',
    backupType: 'full_backup',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    storePhone: phone,
    settings: loadStoreSettings(phone),
    items: loadItems(phone),
    bills: loadBills(phone),
    customers: loadCustomers(phone),
    settlements: loadCreditSettlements(phone),
    suppliers: loadSuppliers(phone),
    supplierPayments: loadSupplierPayments(phone),
    employees: loadEmployees(phone),
    payrolls: loadPayrolls(phone),
    expenses: loadExpenses(phone),
    bankTransactions: loadBankTransactions(phone),
  };
  return JSON.stringify(data, null, 2);
}

export function exportStockBackup(targetPhone?: string): string {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const data = {
    app: 'Lanka POS & Barcode Scale System',
    backupType: 'stock_report',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    storePhone: phone,
    items: loadItems(phone),
  };
  return JSON.stringify(data, null, 2);
}

export function exportSalesBackup(targetPhone?: string): string {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const data = {
    app: 'Lanka POS & Barcode Scale System',
    backupType: 'sales_report',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    storePhone: phone,
    bills: loadBills(phone),
  };
  return JSON.stringify(data, null, 2);
}

function detectCsvDelimiter(csvText: string): ',' | ';' | '\t' {
  const firstLine = (csvText.split(/\r?\n/)[0] || '').trim();
  const countOutsideQuotes = (delim: string) => {
    let count = 0;
    let inQ = false;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch === delim) count++;
    }
    return count;
  };
  const commas = countOutsideQuotes(',');
  const semis = countOutsideQuotes(';');
  const tabs = countOutsideQuotes('\t');
  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function parseCsvMatrix(csvText: string): string[][] {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(cleanText);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        if (cleanText[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function normalizeUnitFromCell(rawUnit: unknown): Item['unit'] {
  const u = String(rawUnit ?? 'pcs').trim().toLowerCase();
  if (u === 'kg' || u.includes('kilo')) return 'kg';
  if (u === 'g' || u === 'gr' || u.includes('gram')) return 'g';
  if (u === 'l' || u === 'lt' || u === 'ltr' || u.includes('liter') || u.includes('litre')) return 'L';
  if (u === 'ml') return 'ml';
  if (u === 'packet' || u === 'pkt' || u === 'pac') return 'packet';
  if (u === 'bottle' || u === 'btl') return 'bottle';
  return 'pcs';
}

function normalizeBarcodeFromCell(rawVal: unknown): string {
  if (rawVal === null || rawVal === undefined) return '';
  if (typeof rawVal === 'number') {
    if (!Number.isFinite(rawVal) || rawVal <= 0) return '';
    return String(Math.trunc(rawVal));
  }
  const s = String(rawVal).trim();
  if (!s) return '';
  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n) && n > 0) return String(Math.trunc(n));
  }
  if (hasLettersInBarcode(s)) return '';
  return s;
}

function parseExcelNumber(rawVal: unknown, fallback = 0): number {
  if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : fallback;
  const cleaned = String(rawVal ?? '')
    .replace(/rs\.?|lkr|,/gi, '')
    .trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function formatExcelDateCell(rawVal: unknown, fallbackDate: string): string {
  if (typeof rawVal === 'number' && rawVal > 20000 && rawVal < 100000) {
    try {
      const dc = XLSX.SSF.parse_date_code(rawVal);
      if (dc && dc.y && dc.m && dc.d) {
        return `${dc.y}-${String(dc.m).padStart(2, '0')}-${String(dc.d).padStart(2, '0')}`;
      }
    } catch {}
  }
  const s = String(rawVal ?? '').trim();
  return s || fallbackDate;
}

function formatExcelTimeCell(rawVal: unknown): string {
  if (typeof rawVal === 'number' && rawVal >= 0 && rawVal < 1) {
    const totalSeconds = Math.round(rawVal * 86400);
    const hh = String(Math.floor(totalSeconds / 3600) % 24).padStart(2, '0');
    const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const ss = String(totalSeconds % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  const s = String(rawVal ?? '').trim();
  return s || '00:00:00';
}

export function rowsToStockItems(rows: unknown[][]): { success: boolean; items: Item[]; error?: string } {
  if (!Array.isArray(rows) || rows.length < 2) {
    return { success: false, items: [], error: 'වලංගු තොග වගුවක් (CSV / Excel) නොවේ.' };
  }
  // Find the header row within the first 5 non-empty rows (handles Excel title banners)
  let headerIdx = 0;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const candidate = (rows[i] || []).map((h) => String(h ?? '').toLowerCase().trim());
    const hasStockCol = candidate.some((h) =>
      ['barcode', 'name sinhala', 'name english', 'item name', 'selling price', 'current stock', 'නම', 'තොග', 'බාර්කෝඩ්'].some(
        (k) => h === k || h.includes(k)
      )
    );
    if (hasStockCol) {
      headerIdx = i;
      headers = candidate;
      break;
    }
  }
  if (headers.length === 0) {
    headers = (rows[0] || []).map((h) => String(h ?? '').toLowerCase().trim());
  }

  const findCol = (...needles: string[]) =>
    headers.findIndex((h) => needles.some((n) => h === n || h.includes(n)));

  const colBarcode = findCol('barcode', 'බාර්කෝඩ්', 'item code', 'sku');
  const colNameSi = findCol('name sinhala', 'sinhala', 'නම', 'item name', 'product name');
  const colNameEn = findCol('name english', 'english');
  const colFallbackName = colNameSi < 0 ? findCol('name', 'product', 'item', 'භාණ්ඩ') : -1;
  const colCategory = findCol('category', 'වර්ගය');
  const colUnit = findCol('unit', 'ඒකකය');
  const colNetWeight = findCol('net weight', 'volume', 'පරිමාව');
  const colWeighed = findCol('is weighed', 'weighed');
  const colBuying = findCol('buying price', 'buying', 'cost price', 'cost', 'ගැනුම්');
  const colSelling = findCol('selling price', 'selling', 'retail price', 'retail', 'විකුණුම්');
  const colWholesale = findCol('wholesale price', 'wholesale', 'තොග මිල');
  const colStock = findCol('current stock', 'stockquantity', 'stock qty', 'stock', 'quantity', 'qty', 'තොග');
  const colFreeQty = findCol('free qty', 'free quantity', 'bonus', 'නොමිලේ');
  const colMinStock = findCol('min stock', 'minstock', 'reorder');

  if (colNameSi < 0 && colNameEn < 0 && colFallbackName < 0 && colBarcode < 0) {
    return { success: false, items: [], error: 'මෙම ගොනුවේ තොග වාර්තා තීරු (Columns) හඳුනාගත නොහැක.' };
  }

  const parsedItems: Item[] = [];
  const nowIso = new Date().toISOString();
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cols = rows[r] || [];
    const bc = colBarcode >= 0 ? normalizeBarcodeFromCell(cols[colBarcode]) : '';
    const primaryNameCol = colNameSi >= 0 ? colNameSi : colFallbackName;
    const nameSi = primaryNameCol >= 0 ? String(cols[primaryNameCol] ?? '').trim() : '';
    const nameEn = colNameEn >= 0 ? String(cols[colNameEn] ?? '').trim() : '';
    if (!nameSi && !nameEn && !bc) continue;

    const unit = normalizeUnitFromCell(colUnit >= 0 ? cols[colUnit] : 'pcs');
    const weighedRaw = colWeighed >= 0 ? String(cols[colWeighed] ?? '').toLowerCase() : '';
    const isWeighed = weighedRaw === 'yes' || weighedRaw === 'true' || unit === 'kg' || unit === 'g';
    const buyingPrice = Math.max(0, parseExcelNumber(colBuying >= 0 ? cols[colBuying] : 0, 0));
    const sellingPrice = Math.max(0, parseExcelNumber(colSelling >= 0 ? cols[colSelling] : 0, 0));
    const wholesalePrice = colWholesale >= 0 ? Math.max(0, parseExcelNumber(cols[colWholesale], 0)) : 0;
    const stockQuantity = Math.max(0, parseExcelNumber(colStock >= 0 ? cols[colStock] : 0, 0));
    const freeQuantity = colFreeQty >= 0 ? Math.max(0, parseExcelNumber(cols[colFreeQty], 0)) : 0;
    const minStockAlert = Math.max(0, parseExcelNumber(colMinStock >= 0 ? cols[colMinStock] : 5, 5));
    const netWeightVolume = colNetWeight >= 0 ? String(cols[colNetWeight] ?? '').trim() : '';

    parsedItems.push({
      id: `item-${bc || Date.now()}-${r}`,
      barcode: bc,
      nameSinhala: nameSi || nameEn || `භාණ්ඩය ${r}`,
      nameEnglish: nameEn || nameSi || `Item ${r}`,
      category: (String((colCategory >= 0 ? cols[colCategory] : '') || 'Groceries & Other').trim() || 'Groceries & Other') as Item['category'],
      unit,
      ...(netWeightVolume ? { netWeightVolume } : {}),
      isWeighed,
      buyingPrice,
      sellingPrice,
      ...(wholesalePrice > 0 ? { wholesalePrice } : {}),
      stockQuantity,
      ...(freeQuantity > 0 ? { freeQuantity } : {}),
      minStockAlert,
      batches:
        stockQuantity > 0 || freeQuantity > 0 || sellingPrice > 0
          ? [
              {
                id: `batch-${Date.now()}-${r}`,
                batchName: 'ආරම්භක තොගය',
                createdAt: nowIso,
                buyingPrice,
                sellingPrice,
                ...(wholesalePrice > 0 ? { wholesalePrice } : {}),
                quantity: stockQuantity,
                freeQuantity,
              },
            ]
          : undefined,
      updatedAt: nowIso,
    });
  }

  if (parsedItems.length === 0) {
    return { success: false, items: [], error: 'ගොනුවෙන් වලංගු භාණ්ඩ කිසිවක් හමු නොවීය.' };
  }
  return { success: true, items: parsedItems };
}

export function rowsToSalesBills(
  rows: unknown[][],
  targetPhone?: string
): { success: boolean; bills: Bill[]; totalRevenue: number; error?: string } {
  if (!Array.isArray(rows) || rows.length < 2) {
    return { success: false, bills: [], totalRevenue: 0, error: 'වලංගු විකුණුම් වගුවක් (CSV / Excel) නොවේ.' };
  }
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const fallbackStoreSettings = loadStoreSettings(phone);

  let headerIdx = 0;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const candidate = (rows[i] || []).map((h) => String(h ?? '').toLowerCase().trim());
    const hasSalesCol = candidate.some((h) =>
      ['invoice number', 'invoice', 'grand total', 'grandtotal', 'payment method', 'බිල්පත්'].some(
        (k) => h === k || h.includes(k)
      )
    );
    if (hasSalesCol) {
      headerIdx = i;
      headers = candidate;
      break;
    }
  }
  if (headers.length === 0) {
    headers = (rows[0] || []).map((h) => String(h ?? '').toLowerCase().trim());
  }

  const findCol = (...needles: string[]) =>
    headers.findIndex((h) => needles.some((n) => h === n || h.includes(n)));

  const colInv = findCol('invoice number', 'invoice', 'bill no', 'බිල්පත්');
  const colDate = findCol('date', 'දිනය');
  const colTime = findCol('time', 'වේලාව');
  const colCashier = findCol('cashier', 'කැෂියර්');
  const colCustName = findCol('customer name', 'customer');
  const colCustPhone = findCol('customer phone', 'phone');
  const colSubtotal = findCol('subtotal', 'sub total');
  const colDiscount = findCol('discount', 'වට්ටම්');
  const colTax = findCol('tax', 'බදු');
  const colGrand = findCol('grand total', 'grandtotal', 'total amount', 'total', 'මුළු');
  const colProfit = findCol('profit', 'ලාභය');
  const colMethod = findCol('payment method', 'payment', 'ගෙවීම්');

  if (colInv < 0 && colGrand < 0) {
    return { success: false, bills: [], totalRevenue: 0, error: 'මෙම ගොනුව විකුණුම් වාර්තාවක් (Sales Report) නොවේ.' };
  }

  const normalizePayMethod = (val: string): Bill['paymentMethod'] => {
    const low = val.trim().toLowerCase();
    if (low === 'card') return 'card';
    if (low === 'credit') return 'credit';
    if (low === 'qr' || low === 'online') return 'online';
    if (low === 'cheque') return 'cheque';
    return 'cash';
  };

  const todayStr = new Date().toISOString().split('T')[0];
  const parsedBills: Bill[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cols = rows[r] || [];
    const inv = String(colInv >= 0 ? cols[colInv] ?? '' : `INV-IMP-${r}`).trim();
    if (!inv) continue;
    const dateStr = colDate >= 0 ? formatExcelDateCell(cols[colDate], todayStr) : todayStr;
    const timeStr = colTime >= 0 ? formatExcelTimeCell(cols[colTime]) : '00:00:00';
    const subtotal = parseExcelNumber(colSubtotal >= 0 ? cols[colSubtotal] : 0, 0);
    const discountTotal = parseExcelNumber(colDiscount >= 0 ? cols[colDiscount] : 0, 0);
    const taxTotal = parseExcelNumber(colTax >= 0 ? cols[colTax] : 0, 0);
    const grandTotal = parseExcelNumber(colGrand >= 0 ? cols[colGrand] : subtotal, 0);
    const profit = parseExcelNumber(colProfit >= 0 ? cols[colProfit] : 0, 0);
    const totalCost = Math.max(0, grandTotal - profit);
    const parsedTs = Date.parse(`${dateStr} ${timeStr}`) || Date.parse(dateStr) || Date.now() - r;

    parsedBills.push({
      id: `bill-csv-${inv.replace(/[^a-zA-Z0-9_-]/g, '')}-${dateStr}`,
      invoiceNumber: inv,
      date: dateStr,
      time: timeStr,
      createdAt: new Date(isNaN(parsedTs) ? Date.now() : parsedTs).toISOString(),
      cashierName: (colCashier >= 0 ? String(cols[colCashier] ?? '').trim() : 'Admin') || 'Admin',
      customerName: colCustName >= 0 && cols[colCustName] ? String(cols[colCustName]).trim() : undefined,
      customerPhone: colCustPhone >= 0 && cols[colCustPhone] ? String(cols[colCustPhone]).trim() : undefined,
      items: [],
      subtotal: subtotal || grandTotal,
      discountTotal,
      discountPercent: 0,
      taxTotal,
      grandTotal,
      totalCost,
      profit,
      paymentMethod: normalizePayMethod(colMethod >= 0 ? String(cols[colMethod] ?? 'cash') : 'cash'),
      cashTendered: grandTotal,
      changeDue: 0,
      storePhone: phone || undefined,
      storeSettings: fallbackStoreSettings,
    });
  }

  if (parsedBills.length === 0) {
    return { success: false, bills: [], totalRevenue: 0, error: 'ගොනුවෙන් වලංගු විකුණුම් බිල්පත් කිසිවක් හමු නොවීය.' };
  }
  const totalRevenue = parsedBills.reduce((s, b) => s + (b.grandTotal || 0), 0);
  return { success: true, bills: parsedBills, totalRevenue };
}

function stripInstitutionalFieldsFromItem(raw: any, catalogOnly = false): Item {
  const bc = normalizeBarcodeFromCell(raw?.barcode);
  const nameSi = String(raw?.nameSinhala || raw?.name || raw?.nameEnglish || '').trim();
  const nameEn = String(raw?.nameEnglish || raw?.nameSinhala || raw?.name || '').trim();
  const nowIso = new Date().toISOString();
  const buyingPrice = Math.max(0, parseExcelNumber(raw?.buyingPrice, 0));
  const sellingPrice = Math.max(0, parseExcelNumber(raw?.sellingPrice, 0));
  const wholesalePrice = raw?.wholesalePrice !== undefined ? Math.max(0, parseExcelNumber(raw.wholesalePrice, 0)) : undefined;
  const maxDiscountAmount = raw?.maxDiscountAmount !== undefined ? Math.max(0, parseExcelNumber(raw.maxDiscountAmount, 0)) : undefined;
  const maxDiscountPercent = raw?.maxDiscountPercent !== undefined ? Math.max(0, parseExcelNumber(raw.maxDiscountPercent, 0)) : undefined;
  const wholesaleTiers = Array.isArray(raw?.wholesaleTiers)
    ? raw.wholesaleTiers
        .filter((t: any) => t && Number(t.minQty) > 0 && Number(t.price) > 0)
        .map((t: any) => ({
          minQty: Number(t.minQty),
          ...(t.maxQty !== undefined && t.maxQty !== null && Number(t.maxQty) > 0 ? { maxQty: Number(t.maxQty) } : {}),
          price: Number(t.price),
        }))
    : undefined;

  const base: Item = {
    id: String(raw?.id || `item-${bc || Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
    barcode: bc,
    nameSinhala: nameSi || nameEn || 'භාණ්ඩය',
    nameEnglish: nameEn || nameSi || 'Item',
    category: (raw?.category || 'Groceries & Other') as Item['category'],
    unit: normalizeUnitFromCell(raw?.unit),
    ...(raw?.netWeightVolume ? { netWeightVolume: String(raw.netWeightVolume).trim() } : {}),
    isWeighed: Boolean(raw?.isWeighed),
    buyingPrice,
    sellingPrice,
    ...(wholesalePrice !== undefined && wholesalePrice > 0 ? { wholesalePrice } : {}),
    ...(typeof raw?.wholesaleEnabled === 'boolean' ? { wholesaleEnabled: raw.wholesaleEnabled } : {}),
    ...(wholesaleTiers && wholesaleTiers.length > 0 ? { wholesaleTiers } : {}),
    ...(maxDiscountAmount !== undefined && maxDiscountAmount > 0 ? { maxDiscountAmount } : {}),
    ...(maxDiscountPercent !== undefined && maxDiscountPercent > 0 ? { maxDiscountPercent } : {}),
    ...(raw?.imageUrl && typeof raw.imageUrl === 'string' && !raw.imageUrl.includes('sahanya_logo') ? { imageUrl: raw.imageUrl } : {}),
    stockQuantity: catalogOnly ? 0 : Math.max(0, parseExcelNumber(raw?.stockQuantity, 0)),
    minStockAlert: Math.max(0, parseExcelNumber(raw?.minStockAlert, 5)),
    updatedAt: nowIso,
  };

  if (!catalogOnly) {
    if (raw?.freeQuantity !== undefined) {
      const fq = Math.max(0, parseExcelNumber(raw.freeQuantity, 0));
      if (fq > 0) base.freeQuantity = fq;
    }
    if (Array.isArray(raw?.batches) && raw.batches.length > 0) {
      base.batches = raw.batches
        .filter((b: any) => b && typeof b === 'object')
        .map((b: any, bIdx: number) => ({
          id: String(b.id || `batch-${Date.now()}-${bIdx}`),
          batchName: String(b.batchName || 'ආරම්භක තොගය'),
          createdAt: String(b.createdAt || nowIso),
          buyingPrice: Math.max(0, parseExcelNumber(b.buyingPrice, buyingPrice)),
          sellingPrice: Math.max(0, parseExcelNumber(b.sellingPrice, sellingPrice)),
          ...(b.wholesalePrice !== undefined && Number(b.wholesalePrice) > 0 ? { wholesalePrice: Number(b.wholesalePrice) } : {}),
          quantity: Math.max(0, parseExcelNumber(b.quantity, 0)),
          freeQuantity: Math.max(0, parseExcelNumber(b.freeQuantity, 0)),
          ...(b.expiryDate ? { expiryDate: String(b.expiryDate) } : {}),
        }));
    }
  }
  return base;
}

export function detectCrossStoreBackup(data: any, targetPhone?: string): boolean {
  if (!data || typeof data !== 'object') return false;
  const activePhone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const srcPhone = cleanPhoneDigits(data.storePhone || data.settings?.phone || data.settings?.displayPhone);
  if (srcPhone && activePhone && srcPhone !== activePhone) {
    return true;
  }
  const activeSettings = loadStoreSettings(activePhone);
  const srcName = String(data.settings?.storeNameSinhala || data.settings?.storeName || '').trim().toLowerCase();
  const actNameSi = String(activeSettings?.storeNameSinhala || '').trim().toLowerCase();
  const actNameEn = String(activeSettings?.storeName || '').trim().toLowerCase();
  const isRealName = (n: string) =>
    Boolean(n && !isGenericStorePlaceholder(n) && !n.startsWith('වෙළඳසැල ('));
  if (!srcPhone && isRealName(srcName) && (isRealName(actNameSi) || isRealName(actNameEn))) {
    if (srcName !== actNameSi && srcName !== actNameEn) {
      return true;
    }
  }
  return false;
}

export function parseStockReportContent(
  rawContent: string,
  targetPhone?: string
): { success: boolean; items: Item[]; error?: string; isCrossStore?: boolean; sourceStoreName?: string } {
  const trimmed = (rawContent || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { success: false, items: [], error: 'ගොනුව හිස්ය.' };
  }

  // Try JSON first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawItems = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
        ? parsed.items
        : Array.isArray(parsed?.stock)
        ? parsed.stock
        : null;
      if (!rawItems) {
        return { success: false, items: [], error: 'මෙම JSON ගොනුවේ තොග (items) දත්ත හමු නොවීය.' };
      }
      const isCrossStore = !Array.isArray(parsed) && detectCrossStoreBackup(parsed, targetPhone);
      const sourceStoreName = !Array.isArray(parsed)
        ? String(parsed?.settings?.storeNameSinhala || parsed?.settings?.storeName || '').trim() || undefined
        : undefined;
      const normalized: Item[] = [];
      rawItems.forEach((raw: any, idx: number) => {
        if (!raw || typeof raw !== 'object') return;
        const bc = normalizeBarcodeFromCell(raw.barcode);
        const nameSi = String(raw.nameSinhala || raw.name || raw.nameEnglish || '').trim();
        const nameEn = String(raw.nameEnglish || raw.nameSinhala || raw.name || '').trim();
        if (!nameSi && !nameEn && !bc) return;
        const sanitized = stripInstitutionalFieldsFromItem(raw, isCrossStore);
        if (!raw.id) sanitized.id = `item-${bc || Date.now()}-${idx}`;
        normalized.push(sanitized);
      });
      if (normalized.length === 0) {
        return { success: false, items: [], error: 'වලංගු භාණ්ඩ දත්ත හමු නොවීය.' };
      }
      return { success: true, items: normalized, isCrossStore, sourceStoreName };
    } catch {
      return { success: false, items: [], error: 'JSON ගොනුව කියවීමේ දෝෂයකි.' };
    }
  }

  return rowsToStockItems(parseCsvMatrix(trimmed));
}

export function parseStockWorkbookBuffer(
  buffer: ArrayBuffer
): { success: boolean; items: Item[]; sheetName?: string; error?: string } {
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    if (!wb.SheetNames.length) {
      return { success: false, items: [], error: 'Excel ගොනුවේ පත්‍රිකා (Sheets) කිසිවක් නොමැත.' };
    }
    const orderedSheets = [...wb.SheetNames].sort((a, b) => {
      const score = (name: string) => {
        const l = name.toLowerCase();
        if (l.includes('stock') || l.includes('inventory') || l.includes('item')) return 0;
        return 1;
      };
      return score(a) - score(b);
    });

    for (const sName of orderedSheets) {
      const sheet = wb.Sheets[sName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
      const res = rowsToStockItems(rows);
      if (res.success && res.items.length > 0) {
        return { success: true, items: res.items, sheetName: sName };
      }
    }
    return { success: false, items: [], error: 'Excel ගොනුවෙන් වලංගු තොග දත්ත හඳුනාගත නොහැක.' };
  } catch {
    return { success: false, items: [], error: 'Excel ගොනුව කියවීමේ දෝෂයකි (.xlsx / .xls).' };
  }
}

export function parseSalesWorkbookBuffer(
  buffer: ArrayBuffer,
  targetPhone?: string
): { success: boolean; bills: Bill[]; totalRevenue: number; sheetName?: string; error?: string } {
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    if (!wb.SheetNames.length) {
      return { success: false, bills: [], totalRevenue: 0, error: 'Excel ගොනුවේ පත්‍රිකා (Sheets) කිසිවක් නොමැත.' };
    }
    const orderedSheets = [...wb.SheetNames].sort((a, b) => {
      const score = (name: string) => {
        const l = name.toLowerCase();
        if (l.includes('sale') || l.includes('bill') || l.includes('invoice')) return 0;
        return 1;
      };
      return score(a) - score(b);
    });

    for (const sName of orderedSheets) {
      const sheet = wb.Sheets[sName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
      const res = rowsToSalesBills(rows, targetPhone);
      if (res.success && res.bills.length > 0) {
        return { success: true, bills: res.bills, totalRevenue: res.totalRevenue, sheetName: sName };
      }
    }
    return { success: false, bills: [], totalRevenue: 0, error: 'Excel ගොනුවෙන් වලංගු විකුණුම් දත්ත හඳුනාගත නොහැක.' };
  } catch {
    return { success: false, bills: [], totalRevenue: 0, error: 'Excel ගොනුව කියවීමේ දෝෂයකි (.xlsx / .xls).' };
  }
}

export function parseExcelBackupWorkbookBuffer(
  buffer: ArrayBuffer,
  targetPhone?: string
): { success: boolean; items: Item[]; bills: Bill[]; error?: string } {
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    let items: Item[] = [];
    let bills: Bill[] = [];
    for (const sName of wb.SheetNames) {
      const sheet = wb.Sheets[sName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
      if (items.length === 0) {
        const stockRes = rowsToStockItems(rows);
        if (stockRes.success && stockRes.items.length > 0) {
          items = stockRes.items;
          continue;
        }
      }
      if (bills.length === 0) {
        const salesRes = rowsToSalesBills(rows, targetPhone);
        if (salesRes.success && salesRes.bills.length > 0) {
          bills = salesRes.bills;
        }
      }
    }
    if (items.length === 0 && bills.length === 0) {
      return { success: false, items: [], bills: [], error: 'Excel ගොනුවේ වලංගු තොග හෝ විකුණුම් දත්ත හමු නොවීය.' };
    }
    return { success: true, items, bills };
  } catch {
    return { success: false, items: [], bills: [], error: 'Excel ගොනුව කියවීමේ දෝෂයකි.' };
  }
}

export function importParsedStockItems(
  parsedItems: Item[],
  mode: 'merge' | 'replace' = 'merge',
  targetPhone?: string,
  options?: { catalogOnly?: boolean }
): { success: boolean; message: string; importedCount: number; totalCount: number; items?: Item[] } {
  if (!Array.isArray(parsedItems) || parsedItems.length === 0) {
    return { success: false, message: 'ආනයනය කිරීමට වලංගු භාණ්ඩ නොමැත.', importedCount: 0, totalCount: 0 };
  }
  const catalogOnly = Boolean(options?.catalogOnly);
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  let finalItems: Item[] = [];
  let addedCount = 0;

  // Never allow cross-store catalog imports to wipe out the active store's stock
  const effectiveMode: 'merge' | 'replace' = catalogOnly ? 'merge' : mode;

  if (effectiveMode === 'replace') {
    finalItems = parsedItems.map((rawIt) => {
      const it = stripInstitutionalFieldsFromItem(rawIt, false);
      if (it.id) unrecordDeletedItemId(it.id, it.barcode, phone);
      const bc = (it.barcode || '').trim().toLowerCase();
      if (bc) unrecordDeletedItemId(undefined, bc, phone);
      return it;
    });
    addedCount = finalItems.length;
  } else {
    const currentItems = loadItems(phone);
    const itemMap = new Map<string, Item>();
    currentItems.forEach((it) => {
      const bc = (it.barcode || '').trim().toLowerCase();
      itemMap.set(bc || it.id, it);
    });

    parsedItems.forEach((rawInItem) => {
      const inItem = stripInstitutionalFieldsFromItem(rawInItem, catalogOnly);
      if (inItem.id) unrecordDeletedItemId(inItem.id, inItem.barcode, phone);
      const bc = (inItem.barcode || '').trim().toLowerCase();
      if (bc) unrecordDeletedItemId(undefined, bc, phone);

      const key = bc || inItem.id;
      const existing =
        itemMap.get(key) ||
        (inItem.id ? Array.from(itemMap.values()).find((x) => x.id === inItem.id) : undefined) ||
        (!bc && inItem.nameSinhala
          ? Array.from(itemMap.values()).find(
              (x) => (x.nameSinhala || '').trim().toLowerCase() === inItem.nameSinhala.trim().toLowerCase()
            )
          : undefined);
      if (!existing) {
        itemMap.set(key, inItem);
        addedCount++;
      } else {
        itemMap.set(bc || existing.id, {
          ...existing,
          nameSinhala: inItem.nameSinhala || existing.nameSinhala,
          nameEnglish: inItem.nameEnglish || existing.nameEnglish,
          category: inItem.category || existing.category,
          unit: inItem.unit || existing.unit,
          ...(inItem.netWeightVolume ? { netWeightVolume: inItem.netWeightVolume } : {}),
          isWeighed: typeof inItem.isWeighed === 'boolean' ? inItem.isWeighed : existing.isWeighed,
          buyingPrice: inItem.buyingPrice > 0 ? inItem.buyingPrice : existing.buyingPrice,
          sellingPrice: inItem.sellingPrice > 0 ? inItem.sellingPrice : existing.sellingPrice,
          ...(inItem.wholesalePrice && inItem.wholesalePrice > 0 ? { wholesalePrice: inItem.wholesalePrice } : {}),
          ...(typeof inItem.wholesaleEnabled === 'boolean' ? { wholesaleEnabled: inItem.wholesaleEnabled } : {}),
          ...(inItem.wholesaleTiers && inItem.wholesaleTiers.length > 0 ? { wholesaleTiers: inItem.wholesaleTiers } : {}),
          ...(inItem.maxDiscountAmount && inItem.maxDiscountAmount > 0 ? { maxDiscountAmount: inItem.maxDiscountAmount } : {}),
          ...(inItem.maxDiscountPercent && inItem.maxDiscountPercent > 0 ? { maxDiscountPercent: inItem.maxDiscountPercent } : {}),
          stockQuantity: catalogOnly
            ? existing.stockQuantity
            : Math.max(existing.stockQuantity || 0, inItem.stockQuantity || 0),
          ...(catalogOnly
            ? {}
            : {
                ...(inItem.freeQuantity !== undefined ? { freeQuantity: Math.max(existing.freeQuantity || 0, inItem.freeQuantity || 0) } : {}),
                ...(inItem.batches && inItem.batches.length > 0 ? { batches: inItem.batches } : {}),
              }),
          updatedAt: new Date().toISOString(),
        });
      }
    });
    finalItems = Array.from(itemMap.values());
  }

  saveItems(finalItems, phone);
  return {
    success: true,
    importedCount: parsedItems.length,
    totalCount: finalItems.length,
    items: finalItems,
    message: catalogOnly
      ? `✓ වෙනත් ආයතනයකින් භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය විය (නව: ${addedCount}, මුළු භාණ්ඩ: ${finalItems.length}) — ආයතනික තොරතුරු ඇතුළත් කර නොමැත.`
      : effectiveMode === 'replace'
      ? `✓ තොග වාර්තාව සම්පූර්ණයෙන් ප්‍රතිස්ථාපනය විය (මුළු භාණ්ඩ: ${finalItems.length})`
      : `✓ තොග වාර්තාව සාර්ථකව ඒකාබද්ධ විය (නව: ${addedCount}, මුළු භාණ්ඩ: ${finalItems.length})`,
  };
}

export function importStockBackupData(
  rawContent: string,
  mode: 'merge' | 'replace' = 'merge',
  targetPhone?: string
): { success: boolean; message: string; importedCount: number; totalCount: number; items?: Item[] } {
  const parsed = parseStockReportContent(rawContent, targetPhone);
  if (!parsed.success) {
    return { success: false, message: parsed.error || 'තොග දත්ත කියවීමට නොහැක.', importedCount: 0, totalCount: 0 };
  }
  return importParsedStockItems(parsed.items, mode, targetPhone, {
    catalogOnly: Boolean(parsed.isCrossStore),
  });
}

export function parseSalesReportContent(
  rawContent: string,
  targetPhone?: string
): { success: boolean; bills: Bill[]; totalRevenue: number; error?: string } {
  const trimmed = (rawContent || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { success: false, bills: [], totalRevenue: 0, error: 'ගොනුව හිස්ය.' };
  }
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());

  const fallbackStoreSettings = loadStoreSettings(phone);
  const normalizePayMethod = (val: string): Bill['paymentMethod'] => {
    const low = val.trim().toLowerCase();
    if (low === 'card') return 'card';
    if (low === 'credit') return 'credit';
    if (low === 'qr' || low === 'online') return 'online';
    if (low === 'cheque') return 'cheque';
    return 'cash';
  };

  // Try JSON first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawBills = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.bills)
        ? parsed.bills
        : Array.isArray(parsed?.sales)
        ? parsed.sales
        : null;
      if (!rawBills) {
        return { success: false, bills: [], totalRevenue: 0, error: 'මෙම JSON ගොනුවේ විකුණුම් බිල්පත් (bills) දත්ත හමු නොවීය.' };
      }
      const normalized: Bill[] = [];
      rawBills.forEach((raw: any, idx: number) => {
        if (!raw || typeof raw !== 'object' || isTestBill(raw)) return;
        const inv = String(raw.invoiceNumber || `INV-IMP-${idx + 1}`).trim();
        const dateStr = String(raw.date || new Date().toISOString().split('T')[0]).trim();
        const timeStr = String(raw.time || '00:00:00').trim();
        const parsedTs =
          Number(raw.timestamp) ||
          Date.parse(`${dateStr}T${timeStr.replace(/\s*(AM|PM)$/i, '')}`) ||
          Date.now();
        const createdIso = raw.createdAt || new Date(isNaN(parsedTs) ? Date.now() : parsedTs).toISOString();
        const subtotal = Number(raw.subtotal ?? raw.grandTotal ?? 0) || 0;
        const discountTotal = Number(raw.discountTotal ?? 0) || 0;
        const taxTotal = Number(raw.taxTotal ?? 0) || 0;
        const grandTotal = Number(raw.grandTotal ?? subtotal) || 0;
        const totalCost = Number(raw.totalCost ?? 0) || 0;
        const profit =
          typeof raw.profit === 'number'
            ? raw.profit
            : Math.max(0, grandTotal - totalCost);

        normalized.push({
          ...raw,
          id: String(raw.id || `bill-${inv}-${idx}`),
          invoiceNumber: inv,
          date: dateStr,
          time: timeStr,
          createdAt: createdIso,
          cashierName: String(raw.cashierName || 'Admin'),
          items: Array.isArray(raw.items) ? raw.items : [],
          subtotal,
          discountTotal,
          discountPercent: Number(raw.discountPercent ?? 0) || 0,
          taxTotal,
          grandTotal,
          totalCost,
          profit,
          paymentMethod: normalizePayMethod(String(raw.paymentMethod || 'cash')),
          cashTendered: Number(raw.cashTendered ?? raw.amountPaid ?? grandTotal) || 0,
          changeDue: Number(raw.changeDue ?? 0) || 0,
          storePhone: phone || raw.storePhone,
          storeSettings: raw.storeSettings || fallbackStoreSettings,
        });
      });
      if (normalized.length === 0) {
        return { success: false, bills: [], totalRevenue: 0, error: 'වලංගු විකුණුම් බිල්පත් හමු නොවීය.' };
      }
      const totalRevenue = normalized.reduce((s, b) => s + (b.grandTotal || 0), 0);
      return { success: true, bills: normalized, totalRevenue };
    } catch {
      return { success: false, bills: [], totalRevenue: 0, error: 'JSON ගොනුව කියවීමේ දෝෂයකි.' };
    }
  }

  return rowsToSalesBills(parseCsvMatrix(trimmed), targetPhone);
}

export function importParsedSalesBills(
  parsedBills: Bill[],
  mode: 'merge' | 'replace' = 'merge',
  targetPhone?: string
): { success: boolean; message: string; importedCount: number; totalCount: number; bills?: Bill[] } {
  if (!Array.isArray(parsedBills) || parsedBills.length === 0) {
    return { success: false, message: 'ආනයනය කිරීමට වලංගු විකුණුම් බිල්පත් නොමැත.', importedCount: 0, totalCount: 0 };
  }
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  let finalBills: Bill[] = [];
  let addedCount = 0;

  if (mode === 'replace') {
    finalBills = parsedBills.map((b) => {
      if (b.id) unrecordDeletedBillId(b.id, phone);
      return b;
    });
    addedCount = finalBills.length;
  } else {
    const currentBills = loadBills(phone);
    const byId = new Map<string, Bill>();
    const invoiceKeyToId = new Map<string, string>();
    currentBills.forEach((b) => {
      if (!b || !b.id) return;
      byId.set(b.id, b);
      if (b.invoiceNumber) {
        invoiceKeyToId.set(`${b.invoiceNumber}__${b.date || ''}`, b.id);
      }
    });

    parsedBills.forEach((b) => {
      if (!b || !b.id) return;
      unrecordDeletedBillId(b.id, phone);
      const existingByInv = b.invoiceNumber ? invoiceKeyToId.get(`${b.invoiceNumber}__${b.date || ''}`) : undefined;
      const targetKey = byId.has(b.id) ? b.id : existingByInv || b.id;
      const existing = byId.get(targetKey);
      if (!existing) {
        byId.set(targetKey, b);
        if (b.invoiceNumber) invoiceKeyToId.set(`${b.invoiceNumber}__${b.date || ''}`, targetKey);
        addedCount++;
      } else {
        byId.set(targetKey, {
          ...existing,
          ...b,
          id: existing.id,
          items: Array.isArray(b.items) && b.items.length > 0 ? b.items : existing.items,
        });
      }
    });
    finalBills = Array.from(byId.values()).sort((a, b) => {
      const ta = Date.parse(a.createdAt || `${a.date} ${a.time}`) || 0;
      const tb = Date.parse(b.createdAt || `${b.date} ${b.time}`) || 0;
      return tb - ta;
    });
  }

  saveBills(finalBills, phone);
  return {
    success: true,
    importedCount: parsedBills.length,
    totalCount: finalBills.length,
    bills: finalBills,
    message:
      mode === 'replace'
        ? `✓ විකුණුම් වාර්තාව සම්පූර්ණයෙන් ප්‍රතිස්ථාපනය විය (මුළු බිල්පත්: ${finalBills.length})`
        : `✓ විකුණුම් වාර්තාව සාර්ථකව ඒකාබද්ධ විය (නව බිල්පත්: ${addedCount}, මුළු: ${finalBills.length})`,
  };
}

export function importSalesBackupData(
  rawContent: string,
  mode: 'merge' | 'replace' = 'merge',
  targetPhone?: string
): { success: boolean; message: string; importedCount: number; totalCount: number; bills?: Bill[] } {
  const parsed = parseSalesReportContent(rawContent, targetPhone);
  if (!parsed.success) {
    return { success: false, message: parsed.error || 'විකුණුම් දත්ත කියවීමට නොහැක.', importedCount: 0, totalCount: 0 };
  }
  return importParsedSalesBills(parsed.bills, mode, targetPhone);
}

function buildStockWorksheet(itemsList: Item[]): XLSX.WorkSheet {
  const rows = itemsList.map((i) => ({
    Barcode: String(i.barcode || ''),
    'Name Sinhala': i.nameSinhala || '',
    'Name English': i.nameEnglish || '',
    Category: i.category || 'Groceries & Other',
    Unit: i.unit || 'pcs',
    'Net Weight': i.netWeightVolume || '',
    'Is Weighed': i.isWeighed ? 'Yes' : 'No',
    'Buying Price (LKR)': Number((Number(i.buyingPrice) || 0).toFixed(2)),
    'Selling Price (LKR)': Number((Number(i.sellingPrice) || 0).toFixed(2)),
    'Wholesale Price (LKR)': Number((Number(i.wholesalePrice) || 0).toFixed(2)),
    'Current Stock': Number((Number(i.stockQuantity) || 0).toFixed(3)),
    'Free Qty': Number((Number(i.freeQuantity) || 0).toFixed(3)),
    'Min Stock Alert': i.minStockAlert ?? 5,
    'Stock Valuation Cost': Number(((Number(i.stockQuantity) || 0) * (Number(i.buyingPrice) || 0)).toFixed(2)),
    'Stock Valuation Selling': Number(((Number(i.stockQuantity) || 0) * (Number(i.sellingPrice) || 0)).toFixed(2)),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  // Keep barcode cells formatted explicitly as text so Excel never converts long barcodes to scientific notation
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let r = 1; r <= range.e.r; r++) {
    const addr = XLSX.utils.encode_cell({ r, c: 0 });
    if (ws[addr]) {
      ws[addr].t = 's';
      ws[addr].z = '@';
    }
  }
  return ws;
}

function buildSalesWorksheet(billsList: Bill[]): XLSX.WorkSheet {
  const rows = billsList.map((b) => ({
    'Invoice Number': b.invoiceNumber || '',
    Date: b.date || '',
    Time: b.time || '',
    Cashier: b.cashierName || 'Admin',
    'Customer Name': b.customerName || '',
    'Customer Phone': b.customerPhone || '',
    'Items Count': Array.isArray(b.items) ? b.items.length : 0,
    Subtotal: Number((Number(b.subtotal) || 0).toFixed(2)),
    Discount: Number((Number(b.discountTotal) || 0).toFixed(2)),
    Tax: Number((Number(b.taxTotal) || 0).toFixed(2)),
    'Grand Total': Number((Number(b.grandTotal) || 0).toFixed(2)),
    Profit: Number((Number(b.profit) || 0).toFixed(2)),
    'Payment Method': b.paymentMethod || 'cash',
  }));
  return XLSX.utils.json_to_sheet(rows);
}

export function exportStockExcelBuffer(itemsList?: Item[], targetPhone?: string): ArrayBuffer {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const list = itemsList || loadItems(phone);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildStockWorksheet(list), 'Stock');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function exportSalesExcelBuffer(billsList?: Bill[], targetPhone?: string): ArrayBuffer {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const list = billsList || loadBills(phone);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSalesWorksheet(list), 'Sales');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function exportFullExcelBuffer(targetPhone?: string): ArrayBuffer {
  const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildStockWorksheet(loadItems(phone)), 'Stock');
  XLSX.utils.book_append_sheet(wb, buildSalesWorksheet(loadBills(phone)), 'Sales');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export function importFullBackup(
  jsonString: string,
  targetPhone?: string,
  options?: { catalogOnly?: boolean; preserveSettings?: boolean }
): { success: boolean; message: string; addedItemsCount?: number; isCrossStore?: boolean } {
  try {
    const phone = cleanPhoneDigits(targetPhone || getActiveStorePhone());
    const data = JSON.parse(jsonString);
    if (!data.items || !Array.isArray(data.items)) {
      return { success: false, message: 'වලංගු නොවන උපස්ථ ගොනුවකි (Invalid backup structure)' };
    }

    const isCrossStore = Boolean(options?.catalogOnly) || detectCrossStoreBackup(data, phone);
    const catalogOnly = isCrossStore;

    // Smart merge items: Protect existing items and add all newly incoming items
    const currentItems = loadItems(phone);
    const itemMap = new Map<string, Item>();

    currentItems.forEach((item) => {
      const bc = (item.barcode || '').trim().toLowerCase();
      if (bc) itemMap.set(bc, item);
      else itemMap.set(item.id, item);
    });

    let addedItemsCount = 0;
    data.items.forEach((rawInItem: Item) => {
      if (!rawInItem || hasLettersInBarcode(rawInItem.barcode)) return;

      const inItem = stripInstitutionalFieldsFromItem(rawInItem, catalogOnly);
      // Restored items must be unrecorded from deleted items registry
      if (inItem.id) unrecordDeletedItemId(inItem.id, inItem.barcode, phone);
      const bc = (inItem.barcode || '').trim().toLowerCase();
      if (bc) unrecordDeletedItemId(undefined, bc, phone);

      const existing = bc
        ? itemMap.get(bc)
        : itemMap.get(inItem.id) ||
          (inItem.nameSinhala
            ? Array.from(itemMap.values()).find(
                (x) => (x.nameSinhala || '').trim().toLowerCase() === inItem.nameSinhala.trim().toLowerCase()
              )
            : undefined);

      if (!existing) {
        // Brand new item from backup/shared device (for cross-store: names & prices only, stock = 0, no foreign store/supplier details)
        itemMap.set(bc || inItem.id, inItem);
        addedItemsCount++;
      } else if (catalogOnly) {
        // Cross-store catalog import: update ONLY name & pricing info; keep active store's stock/batches/id untouched
        itemMap.set(bc || existing.id, {
          ...existing,
          nameSinhala: inItem.nameSinhala || existing.nameSinhala,
          nameEnglish: inItem.nameEnglish || existing.nameEnglish,
          category: inItem.category || existing.category,
          unit: inItem.unit || existing.unit,
          ...(inItem.netWeightVolume ? { netWeightVolume: inItem.netWeightVolume } : {}),
          isWeighed: typeof inItem.isWeighed === 'boolean' ? inItem.isWeighed : existing.isWeighed,
          buyingPrice: inItem.buyingPrice > 0 ? inItem.buyingPrice : existing.buyingPrice,
          sellingPrice: inItem.sellingPrice > 0 ? inItem.sellingPrice : existing.sellingPrice,
          ...(inItem.wholesalePrice && inItem.wholesalePrice > 0 ? { wholesalePrice: inItem.wholesalePrice } : {}),
          ...(typeof inItem.wholesaleEnabled === 'boolean' ? { wholesaleEnabled: inItem.wholesaleEnabled } : {}),
          ...(inItem.wholesaleTiers && inItem.wholesaleTiers.length > 0 ? { wholesaleTiers: inItem.wholesaleTiers } : {}),
          ...(inItem.maxDiscountAmount && inItem.maxDiscountAmount > 0 ? { maxDiscountAmount: inItem.maxDiscountAmount } : {}),
          ...(inItem.maxDiscountPercent && inItem.maxDiscountPercent > 0 ? { maxDiscountPercent: inItem.maxDiscountPercent } : {}),
          updatedAt: new Date().toISOString(),
        });
      } else {
        // Same-store merge without losing stock
        const mergedStock = Math.max(existing.stockQuantity, inItem.stockQuantity || 0);
        itemMap.set(bc || inItem.id, {
          ...existing,
          ...inItem,
          id: existing.id,
          stockQuantity: mergedStock,
          buyingPrice: inItem.buyingPrice > 0 ? inItem.buyingPrice : existing.buyingPrice,
          sellingPrice: inItem.sellingPrice > 0 ? inItem.sellingPrice : existing.sellingPrice,
        });
      }
    });

    const mergedItems = Array.from(itemMap.values());
    saveItems(mergedItems, phone);

    // Strictly skip ALL institutional records when importing another store's backup/product list
    if (isCrossStore) {
      return {
        success: true,
        addedItemsCount,
        isCrossStore: true,
        message: `වෙනත් ආයතනයකින් භාණ්ඩ නම් හා මිල ගණන් පමණක් ආනයනය විය (නව: ${addedItemsCount}, මුළු භාණ්ඩ: ${mergedItems.length}). එම ආයතනයේ නම, ලිපිනය, බැංකු තොරතුරු, බිල්පත් හෝ ගනුදෙනුකරුවන් ඇතුළත් කර නොමැත.`,
      };
    }

    // Merge bills by ID (preserve all sales from all sources)
    if (data.bills && Array.isArray(data.bills)) {
      const currentBills = loadBills(phone);
      const billMap = new Map<string, Bill>();
      currentBills.forEach((b) => billMap.set(b.id, b));
      data.bills.forEach((b: Bill) => {
        if (b.id) {
          unrecordDeletedBillId(b.id, phone);
          billMap.set(b.id, b);
        }
      });
      saveBills(Array.from(billMap.values()), phone);
    }

    // Merge customers
    if (data.customers && Array.isArray(data.customers)) {
      const currentCusts = loadCustomers(phone);
      const custMap = new Map<string, CreditCustomer>();
      currentCusts.forEach((c) => custMap.set(c.phone || c.id, c));
      data.customers.forEach((c: CreditCustomer) => {
        const key = c.phone || c.id;
        if (key) custMap.set(key, { ...custMap.get(key), ...c });
      });
      saveCustomers(Array.from(custMap.values()), phone);
    }

    // Merge settlements
    if (data.settlements && Array.isArray(data.settlements)) {
      const currentSets = loadCreditSettlements(phone);
      const setMap = new Map<string, CreditSettlement>();
      currentSets.forEach((s) => setMap.set(s.id, s));
      data.settlements.forEach((s: CreditSettlement) => {
        if (s.id) setMap.set(s.id, { ...setMap.get(s.id), ...s });
      });
      saveCreditSettlements(Array.from(setMap.values()), phone);
    }

    // Merge suppliers
    if (data.suppliers && Array.isArray(data.suppliers)) {
      const currentSups = loadSuppliers(phone);
      const supMap = new Map<string, Supplier>();
      currentSups.forEach((s) => supMap.set(s.id, s));
      data.suppliers.forEach((s: Supplier) => {
        if (s.id) supMap.set(s.id, { ...supMap.get(s.id), ...s });
      });
      saveSuppliers(Array.from(supMap.values()), phone);
    }

    // Merge supplier payments
    if (data.supplierPayments && Array.isArray(data.supplierPayments)) {
      const currentSp = loadSupplierPayments(phone);
      const spMap = new Map<string, SupplierPaymentRecord>();
      currentSp.forEach((p) => spMap.set(p.id, p));
      data.supplierPayments.forEach((p: SupplierPaymentRecord) => {
        if (p.id) spMap.set(p.id, { ...spMap.get(p.id), ...p });
      });
      saveSupplierPayments(Array.from(spMap.values()), phone);
    }

    // Merge employees
    if (data.employees && Array.isArray(data.employees)) {
      const currentEmps = loadEmployees(phone);
      const empMap = new Map<string, Employee>();
      currentEmps.forEach((e) => empMap.set(e.id, e));
      data.employees.forEach((e: Employee) => {
        if (e.id) empMap.set(e.id, { ...empMap.get(e.id), ...e });
      });
      saveEmployees(Array.from(empMap.values()), phone);
    }

    // Merge payrolls
    if (data.payrolls && Array.isArray(data.payrolls)) {
      const currentPayrolls = loadPayrolls(phone);
      const payMap = new Map<string, PayrollPaymentRecord>();
      currentPayrolls.forEach((p) => payMap.set(p.id, p));
      data.payrolls.forEach((p: PayrollPaymentRecord) => {
        if (p.id) payMap.set(p.id, { ...payMap.get(p.id), ...p });
      });
      savePayrolls(Array.from(payMap.values()), phone);
    }

    // Merge expenses
    if (data.expenses && Array.isArray(data.expenses)) {
      const currentExps = loadExpenses(phone);
      const expMap = new Map<string, ExpenseRecord>();
      currentExps.forEach((e) => expMap.set(e.id, e));
      data.expenses.forEach((e: ExpenseRecord) => {
        if (e.id) expMap.set(e.id, { ...expMap.get(e.id), ...e });
      });
      saveExpenses(Array.from(expMap.values()), phone);
    }

    // Merge bank transactions
    if (data.bankTransactions && Array.isArray(data.bankTransactions)) {
      const currentBank = loadBankTransactions(phone);
      const bMap = new Map<string, BankTransactionRecord>();
      currentBank.forEach((b) => bMap.set(b.id, b));
      data.bankTransactions.forEach((b: BankTransactionRecord) => {
        if (b.id) bMap.set(b.id, { ...bMap.get(b.id), ...b });
      });
      saveBankTransactions(Array.from(bMap.values()), phone);
    }

    if (data.settings && !options?.preserveSettings) {
      // Non-destructively merge same-store settings so saved address, bank info, and credentials are never wiped
      const currentSettings = loadStoreSettings(phone);
      const curDetTs = currentSettings.storeDetailsUpdatedAt ? new Date(currentSettings.storeDetailsUpdatedAt).getTime() : 0;
      const inDetTs = data.settings.storeDetailsUpdatedAt ? new Date(data.settings.storeDetailsUpdatedAt).getTime() : 0;
      const curBankTs = currentSettings.bankDetailsUpdatedAt ? new Date(currentSettings.bankDetailsUpdatedAt).getTime() : 0;
      const inBankTs = data.settings.bankDetailsUpdatedAt ? new Date(data.settings.bankDetailsUpdatedAt).getTime() : 0;
      const merged: StoreSettings = {
        ...currentSettings,
        ...data.settings,
      };
      for (const k of ['address', 'city', 'displayPhone', 'whatsapp', 'tagline', 'receiptFooter'] as const) {
        const curVal = String((currentSettings as any)[k] || '').trim();
        const inVal = String((data.settings as any)[k] || '').trim();
        if ((curDetTs > inDetTs && curVal) || (curVal && !inVal)) {
          (merged as any)[k] = curVal;
        }
      }
      if (curDetTs > inDetTs && currentSettings.storeDetailsUpdatedAt) {
        merged.storeDetailsUpdatedAt = currentSettings.storeDetailsUpdatedAt;
      }
      for (const k of ['bankName', 'bankBranch', 'bankAccountNumber', 'bankAccountName', 'paymentQrUrl'] as const) {
        const curVal = String((currentSettings as any)[k] || '').trim();
        const inVal = String((data.settings as any)[k] || '').trim();
        if ((curBankTs > inBankTs && curVal) || (curVal && !inVal)) {
          (merged as any)[k] = curVal;
        }
      }
      if (curBankTs > inBankTs && currentSettings.bankDetailsUpdatedAt) {
        merged.bankDetailsUpdatedAt = currentSettings.bankDetailsUpdatedAt;
      }
      if (currentSettings.passwordHash) merged.passwordHash = currentSettings.passwordHash;
      if (currentSettings.storePassword) merged.storePassword = currentSettings.storePassword;
      if (currentSettings.adminPin) merged.adminPin = currentSettings.adminPin;
      if (currentSettings.loginUsername && !isGenericStorePlaceholder(currentSettings.loginUsername)) {
        merged.loginUsername = currentSettings.loginUsername;
      }
      if (currentSettings.ownerName && !isGenericStorePlaceholder(currentSettings.ownerName)) {
        merged.ownerName = currentSettings.ownerName;
      }
      saveStoreSettings(merged, phone);
    }

    return {
      success: true,
      addedItemsCount,
      isCrossStore: false,
      message: `දත්ත සාර්ථකව ඒකාබද්ධ කර ප්‍රතිසාධනය කරන ලදී (මුළු භාණ්ඩ: ${mergedItems.length})`,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: `දෝෂයකි: ${errMsg}` };
  }
}
