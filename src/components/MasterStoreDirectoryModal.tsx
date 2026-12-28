import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  Smartphone,
  Store,
  Boxes,
  Receipt,
  Users,
  Search,
  RefreshCw,
  X,
  ExternalLink,
  Copy,
  Check,
  KeyRound,
  ShieldCheck,
  AlertCircle,
  PhoneCall,
  Calendar,
  Layers,
  TrendingUp,
  Coins,
  ArrowLeft,
  Eye,
  ChevronDown,
  ChevronUp,
  Package,
  Clock,
  UserCheck,
  ShoppingBag,
  ChevronRight,
  Trash2,
  Wifi,
  WifiOff,
  QrCode,
  Share2,
  Send,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  setActiveStorePhone,
  getActiveStorePhone,
  getLocallyDiscoveredStoresForDirectory,
  getPendingStoreRegistrations,
  saveMasterStoresCache,
  loadMasterStoresCache,
  removeAllStoreLocalDataForPhone,
  getPendingPasswordSyncs,
  queuePendingPasswordSync,
  clearPendingPasswordSync,
  saveLocalRegisteredAccount,
  saveStoreSettings,
  isGenericStorePlaceholder,
  loadItems,
  loadStoreSettings,
  isForeignBrandingForStore,
  isMasterLogoPath,
  cleanPhoneDigits,
  PRIMARY_STORE_PHONE,
  SHARED_STORE_PHONE,
} from '../utils/storage';
import { flushPendingStoreRegistrations, flushPendingPasswordSyncs, toggleStoreOnlineStoreOnServer } from '../utils/syncService';
import {
  applyServerPasswordHashToLocal,
  setStoreLoginUsername,
  setStorePassword,
  getMasterCredentialAuthToken,
  saveCredentialAuthToken,
} from '../utils/security';
import { OdMartLogo } from './OdMartLogo';
import { StoreBrandLogo } from './StoreBrandLogo';

export interface RegisteredStoreInfo {
  phone: string;
  displayPhone?: string;
  username?: string;
  loginPassword?: string;
  fileName: string;
  storeName: string;
  address?: string;
  logoUrl?: string;
  isMasterApp?: boolean;
  isRegisteredStore?: boolean;
  itemCount: number;
  totalStockQuantity?: number;
  isOnline?: boolean;
  lastSyncedAt?: string;
  billCount: number;
  customerCount: number;
  employeeCount: number;
  totalSales: number;
  totalProfit?: number;
  totalStockCost?: number;
  totalStockRetail?: number;
  hasCustomPassword: boolean;
  lastActive: string;
  createdDate?: string;
  enableOnlineStore?: boolean;
  enableWholesaleTab?: boolean;
  pendingOnlineOrders?: number;
}

export interface DetailedStoreData {
  phone: string;
  displayPhone?: string;
  username?: string;
  loginPassword?: string;
  storeName: string;
  address?: string;
  logoUrl?: string;
  isMasterApp?: boolean;
  isOnline?: boolean;
  totalStockQuantity?: number;
  lastSyncedAt?: string;
  items: any[];
  bills: any[];
  customers: any[];
  employees: any[];
  totalSales: number;
  totalProfit: number;
  totalStockCost: number;
  totalStockRetail: number;
  settings: any;
  lastActive?: string;
}

interface MasterStoreDirectoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectStore?: (phone: string) => void;
  onOpenOnlineStore?: () => void;
}

export const MasterStoreDirectoryModal: React.FC<MasterStoreDirectoryModalProps> = ({
  isOpen,
  onClose,
  onSelectStore,
  onOpenOnlineStore,
}) => {
  const [stores, setStores] = useState<RegisteredStoreInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [copiedCredKey, setCopiedCredKey] = useState<string | null>(null);
  const [resetModalStore, setResetModalStore] = useState<RegisteredStoreInfo | null>(null);
  const [resetUsername, setResetUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [masterAuthPin, setMasterAuthPin] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSaving, setResetSaving] = useState(false);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [showRegisteredCredentialsView, setShowRegisteredCredentialsView] = useState(false);
  const [deleteModalStore, setDeleteModalStore] = useState<RegisteredStoreInfo | null>(null);
  const [deletingStore, setDeletingStore] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [shareModalStore, setShareModalStore] = useState<RegisteredStoreInfo | null>(null);
  const [shareModalMode, setShareModalMode] = useState<'business' | 'online_store'>('business');
  const [shareOriginChoice, setShareOriginChoice] = useState<'dev' | 'public'>('dev');
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  // Deep store inspection state
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [storeDetail, setStoreDetail] = useState<DetailedStoreData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'stock' | 'bills' | 'people'>('overview');
  const [stockSearch, setStockSearch] = useState('');
  const [billSearch, setBillSearch] = useState('');
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isServerReachable, setIsServerReachable] = useState<boolean>(true);

  useEffect(() => {
    const handleOnline = () => setIsBrowserOnline(true);
    const handleOffline = () => {
      setIsBrowserOnline(false);
      setIsServerReachable(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const isStoreCurrentlyOnline = (st?: { phone?: string; isOnline?: boolean } | null): boolean => {
    if (!isBrowserOnline || !isServerReachable || !st) return false;
    if (st.isOnline === true) return true;
    const p = cleanPhoneDigits(st.phone);
    const cur = cleanPhoneDigits(getActiveStorePhone());
    return Boolean(p && cur && p === cur);
  };

  const sanitizeCardPwd = (raw?: string | null): string => {
    const val = String(raw || '').trim();
    if (!val || val.startsWith('enc_')) return '';
    return val;
  };

  const openResetModal = (store: RegisteredStoreInfo) => {
    setResetModalStore(store);
    const preferredUser =
      store.username && !isGenericStorePlaceholder(store.username)
        ? store.username
        : store.storeName && !isGenericStorePlaceholder(store.storeName)
        ? store.storeName
        : store.phone || '';
    setResetUsername(preferredUser.trim());
    setNewPassword(sanitizeCardPwd(store.loginPassword));
    setResetError(null);
    setResetSuccess(null);
    setResetSaving(false);
  };

  const mergeWithLocalStores = (
    baseList: RegisteredStoreInfo[],
    isServerAuthoritative: boolean = false,
    deletedPhonesList: string[] = []
  ): RegisteredStoreInfo[] => {
    const map = new Map<string, RegisteredStoreInfo>();
    const deletedSet = new Set(
      (Array.isArray(deletedPhonesList) ? deletedPhonesList : [])
        .map((dp) => cleanPhoneDigits(dp))
        .filter(Boolean)
    );
    const pendingRegPhones = new Set(
      getPendingStoreRegistrations()
        .map((r) => cleanPhoneDigits(r?.phone || r?.preferredStoreId))
        .filter(Boolean)
    );
    const activeClean = cleanPhoneDigits(getActiveStorePhone());

    for (const s of Array.isArray(baseList) ? baseList : []) {
      const p = cleanPhoneDigits(s?.phone);
      if (!p || deletedSet.has(p)) continue;
      const isMaster = p === SHARED_STORE_PHONE;
      const isSahanya = p === PRIMARY_STORE_PHONE;
      const safeStoreName =
        !isMaster && isForeignBrandingForStore(p, s.storeName) ? `වෙළඳසැල (${p})` : s.storeName;
      const safeLogoUrl = isMaster
        ? s.logoUrl && s.logoUrl !== '/odmart_logo.svg'
          ? s.logoUrl
          : '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
        : isSahanya
        ? s.logoUrl && !isMasterLogoPath(s.logoUrl)
          ? s.logoUrl
          : '/sahanya_logo.png'
        : s.logoUrl && s.logoUrl !== '/sahanya_logo.png' && s.logoUrl !== '/sahanya_logo.svg' && !isMasterLogoPath(s.logoUrl)
        ? s.logoUrl
        : '';
      const cleanPwd = sanitizeCardPwd(s.loginPassword);
      const safeUsername =
        s.username && !isForeignBrandingForStore(p, s.username) && !isGenericStorePlaceholder(s.username)
          ? s.username
          : safeStoreName && !isGenericStorePlaceholder(safeStoreName)
          ? safeStoreName
          : p;
      map.set(p, {
        ...s,
        phone: p,
        storeName: isMaster ? safeStoreName || 'OD MART' : safeStoreName,
        username: safeUsername,
        loginPassword: cleanPwd || undefined,
        logoUrl: safeLogoUrl,
        totalStockQuantity: typeof s.totalStockQuantity === 'number' ? s.totalStockQuantity : 0,
        isOnline: Boolean(s.isOnline),
        isMasterApp: isMaster,
        isRegisteredStore: !isMaster,
      });
    }

    for (const local of getLocallyDiscoveredStoresForDirectory()) {
      const p = cleanPhoneDigits(local?.phone);
      if (!p || deletedSet.has(p)) continue;
      // Preserve every non-deleted store present in local registrations, partitions, pending registrations, or Online Store cache
      void isServerAuthoritative;
      void pendingRegPhones;
      void activeClean;
      const isMaster = p === SHARED_STORE_PHONE;
      const isSahanya = p === PRIMARY_STORE_PHONE;
      const existing = map.get(p);
      const localSafeName =
        !isMaster && isForeignBrandingForStore(p, local.storeName)
          ? `වෙළඳසැල (${p})`
          : local.storeName || `වෙළඳසැල (${p})`;
      const localSafeLogo =
        !isMaster && (isMasterLogoPath(local.logoUrl) || (!isSahanya && local.logoUrl === '/sahanya_logo.png'))
          ? undefined
          : local.logoUrl;
      const localCleanPwd = sanitizeCardPwd(local.loginPassword);
      if (!existing) {
        map.set(p, {
          phone: p,
          displayPhone: local.displayPhone || p,
          username: !isMaster && isForeignBrandingForStore(p, local.username) ? localSafeName : local.username || localSafeName || p,
          loginPassword: localCleanPwd || undefined,
          fileName: `local_${p}`,
          storeName: isMaster ? local.storeName || 'OD MART' : localSafeName,
          address: local.address || '',
          logoUrl: localSafeLogo || (isMaster ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' : isSahanya ? '/sahanya_logo.png' : undefined),
          isMasterApp: isMaster,
          isRegisteredStore: !isMaster,
          itemCount: local.itemCount || 0,
          totalStockQuantity: typeof local.totalStockQuantity === 'number' ? local.totalStockQuantity : 0,
          isOnline: false,
          billCount: local.billCount || 0,
          customerCount: local.customerCount || 0,
          employeeCount: local.employeeCount || 0,
          totalSales: local.totalSales || 0,
          totalProfit: local.totalProfit || 0,
          enableOnlineStore: local.enableOnlineStore !== false,
          hasCustomPassword: Boolean(localCleanPwd),
          lastActive: local.lastActive || new Date().toISOString(),
        });
      } else {
        map.set(p, {
          ...existing,
          displayPhone: existing.displayPhone || local.displayPhone || p,
          username: existing.username || local.username || existing.storeName,
          loginPassword: sanitizeCardPwd(existing.loginPassword) || localCleanPwd || undefined,
          logoUrl: existing.logoUrl || localSafeLogo || (isMaster ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' : undefined),
          isMasterApp: isMaster,
          isRegisteredStore: !isMaster,
          totalStockQuantity:
            existing.itemCount > 0 || (existing.totalStockQuantity || 0) > 0
              ? existing.totalStockQuantity || 0
              : local.totalStockQuantity || 0,
          storeName:
            existing.storeName && !existing.storeName.startsWith('ගබඩාව (') && !existing.storeName.startsWith('වෙළඳසැල (')
              ? existing.storeName
              : localSafeName || existing.storeName,
        });
      }
    }

    for (const ps of getPendingPasswordSyncs()) {
      const p = cleanPhoneDigits(ps.phone);
      if (!p || deletedSet.has(p)) continue;
      const existing = map.get(p);
      if (existing) {
        const psUser = (ps.loginUsername || ps.ownerName || '').trim();
        const psPwd = sanitizeCardPwd(ps.password);
        map.set(p, {
          ...existing,
          ...(psUser ? { username: psUser } : {}),
          ...(psPwd ? { loginPassword: psPwd, hasCustomPassword: true } : {}),
        });
      }
    }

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
    const normDirName = (s?: Partial<RegisteredStoreInfo>): string => {
      const raw = String(s?.storeName || '').trim();
      if (isPlaceholderDirName(raw)) return '';
      return raw.replace(/\s+/g, ' ').toLowerCase();
    };
    const isVirtual88 = (p: string) => /^88\d{8}$/.test(p);

    const deduped: RegisteredStoreInfo[] = [];
    for (const item of map.values()) {
      const idI = cleanPhoneDigits(item.phone);
      const dispI = cleanPhoneDigits(item.displayPhone);
      const nameI = normDirName(item);
      const matchIdx = deduped.findIndex((u) => {
        const idU = cleanPhoneDigits(u.phone);
        if (idU === idI) return true;
        if (idU === SHARED_STORE_PHONE || idI === SHARED_STORE_PHONE) return false;
        if (!isVirtual88(idU) && !isVirtual88(idI)) return false;
        const dispU = cleanPhoneDigits(u.displayPhone);
        if (dispU.length >= 9 && dispU === idI) return true;
        if (dispI.length >= 9 && dispI === idU) return true;
        const nameU = normDirName(u);
        if (dispU.length >= 9 && dispI.length >= 9 && dispU === dispI) {
          if ((nameU && nameI && nameU === nameI) || !nameU || !nameI) {
            return true;
          }
        }
        if (nameU && nameI && nameU === nameI) {
          const realDispU = dispU.length >= 9 && !isVirtual88(dispU);
          const realDispI = dispI.length >= 9 && !isVirtual88(dispI);
          if (realDispU && realDispI && dispU !== dispI) return false;
          if (!realDispU || !realDispI) {
            return true;
          }
        }
        return false;
      });

      if (matchIdx < 0) {
        deduped.push(item);
      } else {
        const prev = deduped[matchIdx];
        const prevId = cleanPhoneDigits(prev.phone);
        const prevScore =
          (prevId === PRIMARY_STORE_PHONE ? 50000 : 0) +
          (prev.itemCount || 0) * 100 +
          (prev.billCount || 0) * 50 +
          (!isVirtual88(prevId) ? 20 : 0) +
          (normDirName(prev) ? 10 : 0);
        const itemScore =
          (idI === PRIMARY_STORE_PHONE ? 50000 : 0) +
          (item.itemCount || 0) * 100 +
          (item.billCount || 0) * 50 +
          (!isVirtual88(idI) ? 20 : 0) +
          (nameI ? 10 : 0);
        const win = itemScore > prevScore ? item : prev;
        const lose = itemScore > prevScore ? prev : item;
        deduped[matchIdx] = {
          ...lose,
          ...win,
          storeName: !isPlaceholderDirName(win.storeName) ? win.storeName : lose.storeName,
          displayPhone: cleanPhoneDigits(win.displayPhone) && !isVirtual88(cleanPhoneDigits(win.displayPhone))
            ? win.displayPhone
            : lose.displayPhone,
          username: win.username || lose.username,
          loginPassword: sanitizeCardPwd(win.loginPassword) || sanitizeCardPwd(lose.loginPassword) || undefined,
          logoUrl: win.logoUrl || lose.logoUrl,
          address: win.address || lose.address,
          itemCount: Math.max(win.itemCount || 0, lose.itemCount || 0),
          totalStockQuantity: Math.max(win.totalStockQuantity || 0, lose.totalStockQuantity || 0),
          isOnline: Boolean(win.isOnline || lose.isOnline),
          billCount: Math.max(win.billCount || 0, lose.billCount || 0),
          totalSales: Math.max(win.totalSales || 0, lose.totalSales || 0),
          totalProfit: Math.max(win.totalProfit || 0, lose.totalProfit || 0),
        };
      }
    }

    return deduped.sort((a, b) => {
      if (a.phone === SHARED_STORE_PHONE && b.phone !== SHARED_STORE_PHONE) return -1;
      if (b.phone === SHARED_STORE_PHONE && a.phone !== SHARED_STORE_PHONE) return 1;
      return new Date(b.lastActive || 0).getTime() - new Date(a.lastActive || 0).getTime();
    });
  };

  const fetchStores = async () => {
    setLoading(true);
    setError(null);

    // Immediately show cached + locally registered/offline stores so nothing disappears offline
    const initialOfflineList = mergeWithLocalStores(loadMasterStoresCache());
    if (initialOfflineList.length > 0) {
      setStores(initialOfflineList);
    }

    try {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        await flushPendingStoreRegistrations().catch(() => {});
        await flushPendingPasswordSyncs().catch(() => {});
      }

      const res = await fetch('/api/master/all-stores?masterPhone=0761402409', {
        cache: 'no-store',
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.stores)) {
        setIsServerReachable(true);
        const deletedList: string[] = Array.isArray(data.deletedPhones)
          ? data.deletedPhones.map((dp: any) => cleanPhoneDigits(dp)).filter(Boolean)
          : [];
        const deletedSet = new Set<string>(deletedList);
        for (const delPhone of deletedSet) {
          removeAllStoreLocalDataForPhone(delPhone);
        }

        const serverPhones = new Set<string>(
          data.stores.map((s: any) => cleanPhoneDigits(s?.phone)).filter(Boolean)
        );
        let merged = mergeWithLocalStores(data.stores, true, deletedList);
        saveMasterStoresCache(merged);
        setStores(merged);

        // Push any genuine unsynced local registered store (not deleted on server) so Online Store & Master Admin stay 1:1
        if (typeof navigator === 'undefined' || navigator.onLine) {
          const missingOnServer = merged.filter(
            (s) =>
              s.phone &&
              !serverPhones.has(cleanPhoneDigits(s.phone)) &&
              !deletedSet.has(cleanPhoneDigits(s.phone))
          );
          if (missingOnServer.length > 0) {
            await Promise.all(
              missingOnServer.map(async (ms) => {
                const targetPhone = cleanPhoneDigits(ms.phone);
                if (targetPhone && targetPhone !== SHARED_STORE_PHONE) {
                  try {
                    await fetch('/api/sync/register-store', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        ownerName: ms.username || ms.storeName,
                        storeName: ms.storeName,
                        phone: ms.displayPhone || targetPhone,
                        preferredStoreId: targetPhone,
                        address: ms.address || '',
                        logoUrl: ms.logoUrl || '',
                        enableOnlineStore: ms.enableOnlineStore !== false,
                        ...(ms.loginPassword ? { password: ms.loginPassword } : {}),
                      }),
                    }).catch(() => {});
                  } catch {}
                }
                await toggleStoreOnlineStoreOnServer(ms.enableOnlineStore !== false, ms.phone, {
                  storeName: ms.storeName,
                  storeNameSinhala: ms.storeName,
                  address: ms.address || '',
                  phone: ms.displayPhone || ms.phone,
                  displayPhone: ms.displayPhone || ms.phone,
                  logoUrl: ms.logoUrl || '',
                  enableOnlineStore: ms.enableOnlineStore !== false,
                } as any).catch(() => {});
              })
            );
            try {
              const refreshRes = await fetch('/api/master/all-stores?masterPhone=0761402409', {
                cache: 'no-store',
              });
              const refreshData = await refreshRes.json();
              if (refreshData?.success && Array.isArray(refreshData.stores)) {
                const nextDeleted: string[] = Array.isArray(refreshData.deletedPhones)
                  ? refreshData.deletedPhones.map((dp: any) => cleanPhoneDigits(dp)).filter(Boolean)
                  : deletedList;
                merged = mergeWithLocalStores(refreshData.stores, true, nextDeleted);
                saveMasterStoresCache(merged);
                setStores(merged);
              }
              if (typeof BroadcastChannel !== 'undefined') {
                const bc = new BroadcastChannel('sahanya_online_orders_bc');
                bc.postMessage({ type: 'catalog_updated' });
                bc.close();
              }
            } catch {}
          }
        }
      } else if (initialOfflineList.length === 0) {
        setIsServerReachable(false);
        setError(data.error || 'දත්ත ලබා ගැනීමට නොහැකි විය.');
      }
    } catch (e: any) {
      console.error('Failed to load master stores:', e);
      setIsServerReachable(false);
      const fallbackList = mergeWithLocalStores(loadMasterStoresCache()).map((s) => ({ ...s, isOnline: false }));
      if (fallbackList.length > 0) {
        setStores(fallbackList);
      } else {
        setError('Server සම්බන්ධතාව බිඳවැටී ඇත. කරුණාකර නැවත උත්සාහ කරන්න.');
      }
    } finally {
      setLoading(false);
    }
  };

  const openStoreDetails = async (phone: string) => {
    setSelectedPhone(phone);
    setDetailLoading(true);
    setDetailError(null);
    setDetailTab('overview');
    setStockSearch('');
    setBillSearch('');
    setExpandedBillId(null);

    try {
      const res = await fetch(`/api/master/store-details?phone=${phone}&masterPhone=0761402409`);
      const data = await res.json();
      if (data.success) {
        setIsServerReachable(true);
        setStoreDetail({
          ...data,
          loginPassword: sanitizeCardPwd(data.loginPassword) || undefined,
        });
      } else {
        const localMatch = stores.find((s) => cleanPhoneDigits(s.phone) === cleanPhoneDigits(phone));
        if (localMatch) {
          const localItems = loadItems(phone);
          const localSettings = loadStoreSettings(phone);
          setStoreDetail({
            phone: localMatch.phone,
            displayPhone: localMatch.displayPhone,
            username: localMatch.username,
            loginPassword: localMatch.loginPassword,
            storeName: localMatch.storeName,
            address: localMatch.address,
            logoUrl: localMatch.logoUrl,
            isMasterApp: localMatch.isMasterApp,
            isOnline: false,
            totalStockQuantity:
              Math.round(localItems.reduce((s, it) => s + Math.max(0, Number(it.stockQuantity) || 0), 0) * 1000) /
              1000 || localMatch.totalStockQuantity || 0,
            items: localItems,
            bills: [],
            customers: [],
            employees: [],
            totalSales: localMatch.totalSales || 0,
            totalProfit: localMatch.totalProfit || 0,
            totalStockCost: localMatch.totalStockCost || 0,
            totalStockRetail: localMatch.totalStockRetail || 0,
            settings: localSettings,
            lastActive: localMatch.lastActive,
          });
        } else {
          setDetailError(data.error || 'මෙම වෙළඳසැලේ විස්තර ලබාගත නොහැකි විය.');
        }
      }
    } catch (err: any) {
      setIsServerReachable(false);
      const localMatch = stores.find((s) => cleanPhoneDigits(s.phone) === cleanPhoneDigits(phone));
      if (localMatch) {
        const localItems = loadItems(phone);
        const localSettings = loadStoreSettings(phone);
        setStoreDetail({
          phone: localMatch.phone,
          displayPhone: localMatch.displayPhone,
          username: localMatch.username,
          loginPassword: localMatch.loginPassword,
          storeName: localMatch.storeName,
          address: localMatch.address,
          logoUrl: localMatch.logoUrl,
          isMasterApp: localMatch.isMasterApp,
          isOnline: false,
          totalStockQuantity:
            Math.round(localItems.reduce((s, it) => s + Math.max(0, Number(it.stockQuantity) || 0), 0) * 1000) /
            1000 || localMatch.totalStockQuantity || 0,
          items: localItems,
          bills: [],
          customers: [],
          employees: [],
          totalSales: localMatch.totalSales || 0,
          totalProfit: localMatch.totalProfit || 0,
          totalStockCost: localMatch.totalStockCost || 0,
          totalStockRetail: localMatch.totalStockRetail || 0,
          settings: localSettings,
          lastActive: localMatch.lastActive,
        });
      } else {
        setDetailError('දත්ත ලබා ගැනීමේ දෝෂයකි: ' + err.message);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchStores();
      setResetModalStore(null);
      setResetUsername('');
      setNewPassword('');
      setResetError(null);
      setResetSaving(false);
      setResetSuccess(null);
      setSelectedPhone(null);
      setStoreDetail(null);
      setShowRegisteredCredentialsView(false);
      setDeleteModalStore(null);
      setDeleteError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const currentActivePhone = getActiveStorePhone();

  const filteredStores = stores.filter((s) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      s.phone.toLowerCase().includes(q) ||
      (s.displayPhone && s.displayPhone.toLowerCase().includes(q)) ||
      (s.username && s.username.toLowerCase().includes(q)) ||
      s.storeName.toLowerCase().includes(q) ||
      (s.address && s.address.toLowerCase().includes(q))
    );
  });

  const registeredStoresCount = stores.filter((s) => cleanPhoneDigits(s.phone) !== SHARED_STORE_PHONE).length;
  const totalItems = stores.reduce((sum, s) => sum + s.itemCount, 0);
  const totalBills = stores.reduce((sum, s) => sum + s.billCount, 0);
  const totalRevenue = stores.reduce((sum, s) => sum + s.totalSales, 0);
  const totalProfitAcrossNetwork = stores.reduce((sum, s) => sum + (s.totalProfit || 0), 0);

  const handleCopy = (phone: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    navigator.clipboard.writeText(phone);
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 2000);
  };

  const handleCopyCredential = (key: string, value: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    navigator.clipboard.writeText(value);
    setCopiedCredKey(key);
    setTimeout(() => setCopiedCredKey(null), 2000);
  };

  const handleSwitchStore = (phone: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveStorePhone(phone);
    if (onSelectStore) {
      onSelectStore(phone);
    }
    onClose();
  };

  const isProtectedDeveloperStore = (phone: string) => {
    const clean = cleanPhoneDigits(phone);
    return clean === SHARED_STORE_PHONE;
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModalStore || resetSaving) return;
    if (isProtectedDeveloperStore(resetModalStore.phone)) {
      setResetError('මෙම ප්‍රධාන පද්ධති ගිණුමේ තොරතුරු වෙනස් කළ නොහැක.');
      return;
    }
    const targetPhone = cleanPhoneDigits(resetModalStore.phone);
    const trimmedUser = resetUsername.trim();
    const trimmedPwd = newPassword.trim();
    const prevUser = (resetModalStore.username || resetModalStore.storeName || '').trim();
    const userChanged = Boolean(trimmedUser && trimmedUser !== prevUser);

    if (!trimmedUser && !trimmedPwd) {
      setResetError('කරුණාකර Username හෝ නව මුරපදය ඇතුළත් කරන්න.');
      return;
    }
    if (trimmedPwd && trimmedPwd.length < 4) {
      setResetError('මුරපදය අවම වශයෙන් අක්ෂර 4 ක්වත් විය යුතුය.');
      return;
    }
    if (trimmedPwd === 'pradeepn' && targetPhone !== PRIMARY_STORE_PHONE) {
      setResetError('කරුණාකර වෙනත් ආරක්ෂිත මුරපදයක් තෝරන්න.');
      return;
    }

    const masterToken = getMasterCredentialAuthToken();
    const trimmedMasterPin = masterAuthPin.trim();
    if (!masterToken && !trimmedMasterPin) {
      setResetError('කරුණාකර Master Admin මුරපදය ඇතුළත් කර තහවුරු කරන්න.');
      return;
    }

    setResetError(null);
    setResetSaving(true);
    const nowIso = new Date().toISOString();

    const applyLocalCredentialState = (
      serverUsername: string,
      serverHash?: string,
      serverUpdatedAt?: string
    ) => {
      const effectiveUsername = serverUsername || (userChanged ? trimmedUser : '') || resetModalStore.username || resetModalStore.storeName;
      if (trimmedPwd) {
        setStorePassword(trimmedPwd, targetPhone);
        if (serverHash) {
          applyServerPasswordHashToLocal(targetPhone, serverHash, serverUpdatedAt || nowIso);
        }
      }
      if (effectiveUsername) {
        setStoreLoginUsername(effectiveUsername, targetPhone, true);
        saveLocalRegisteredAccount({
          storePhone: targetPhone,
          ownerName: effectiveUsername,
          storeName: resetModalStore.storeName || effectiveUsername,
          displayPhone: resetModalStore.displayPhone || targetPhone,
          createdAt: nowIso,
        });
      }
      try {
        const rawLocal = localStorage.getItem(`lanka_pos_settings_v2_p_${targetPhone}`);
        if (rawLocal) {
          const parsedLocal = JSON.parse(rawLocal);
          saveStoreSettings(
            {
              ...parsedLocal,
              ...(effectiveUsername ? { loginUsername: effectiveUsername, ownerName: effectiveUsername, usernameUpdatedAt: nowIso } : {}),
              ...(serverHash
                ? {
                    passwordHash: serverHash,
                    storePassword: serverHash,
                    adminPin: serverHash,
                    passwordUpdatedAt: serverUpdatedAt || nowIso,
                    passwordCustomChanged: true,
                  }
                : {}),
            },
            targetPhone
          );
        }
      } catch {}

      const updatedStores = stores.map((st) =>
        cleanPhoneDigits(st.phone) === targetPhone
          ? {
              ...st,
              username: effectiveUsername,
              ...(trimmedPwd ? { loginPassword: trimmedPwd, hasCustomPassword: true } : {}),
            }
          : st
      );
      setStores(updatedStores);
      saveMasterStoresCache(updatedStores);
      if (storeDetail && cleanPhoneDigits(storeDetail.phone) === targetPhone) {
        setStoreDetail({
          ...storeDetail,
          username: effectiveUsername,
          ...(trimmedPwd ? { loginPassword: trimmedPwd } : {}),
        });
      }
    };

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (masterToken) {
        headers.Authorization = `Bearer ${masterToken}`;
      }
      const res = await fetch('/api/sync/set-phone-password', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: targetPhone,
          authScope: 'master_directory',
          ...(trimmedMasterPin ? { masterPin: trimmedMasterPin } : {}),
          ...(trimmedPwd ? { password: trimmedPwd } : {}),
          ...(trimmedUser ? { loginUsername: trimmedUser, ownerName: trimmedUser } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        if (data.credentialAuthToken) {
          saveCredentialAuthToken(SHARED_STORE_PHONE, data.credentialAuthToken, true);
        }
        clearPendingPasswordSync(targetPhone);
        applyLocalCredentialState(
          data.username || trimmedUser,
          data.passwordHash,
          data.passwordUpdatedAt
        );
        setResetSuccess(`✓ ${resetModalStore.storeName} (${resetModalStore.displayPhone || targetPhone}) හි Username / Password සාර්ථකව සුරැකිණි!`);
        setResetSaving(false);
        setTimeout(() => {
          setResetSuccess(null);
          setResetModalStore(null);
          setResetUsername('');
          setNewPassword('');
          setMasterAuthPin('');
          fetchStores();
        }, 900);
      } else {
        setResetSaving(false);
        setResetError(data?.error || 'Username / Password වෙනස් කිරීම අසාර්ථක විය.');
      }
    } catch {
      if (typeof navigator !== 'undefined' && !navigator.onLine && masterToken) {
        queuePendingPasswordSync({
          phone: targetPhone,
          ...(trimmedPwd ? { password: trimmedPwd } : {}),
          ...(trimmedUser ? { loginUsername: trimmedUser, ownerName: trimmedUser } : {}),
          updatedAt: nowIso,
        });
        applyLocalCredentialState(trimmedUser);
        setResetSuccess('✓ Offline මගින් සුරැකිණි — Online වූ වහාම Server වෙත යවනු ඇත!');
        setResetSaving(false);
        setTimeout(() => {
          setResetSuccess(null);
          setResetModalStore(null);
          setResetUsername('');
          setNewPassword('');
        }, 900);
      } else {
        setResetSaving(false);
        setResetError('Server සම්බන්ධතා දෝෂයකි. කරුණාකර නැවත උත්සාහ කරන්න.');
      }
    }
  };

  const handleDeleteStoreConfirm = async () => {
    if (!deleteModalStore) return;
    const targetPhone = cleanPhoneDigits(deleteModalStore.phone);
    if (!targetPhone || targetPhone === SHARED_STORE_PHONE) {
      setDeleteError('ප්‍රධාන Master Admin ගිණුම ඉවත් කළ නොහැක.');
      return;
    }
    setDeletingStore(true);
    setDeleteError(null);
    try {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        const res = await fetch('/api/master/delete-store', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            masterPhone: SHARED_STORE_PHONE,
            phone: targetPhone,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok && res.status !== 404 && !data?.offline) {
          setDeletingStore(false);
          setDeleteError(data?.error || 'ආයතනය ඉවත් කිරීම අසාර්ථක විය.');
          return;
        }
      }
    } catch {
      // Allow local removal if offline or local-only store
    }

    removeAllStoreLocalDataForPhone(targetPhone);
    const remaining = stores.filter((s) => cleanPhoneDigits(s.phone) !== targetPhone);
    saveMasterStoresCache(remaining);
    setStores(remaining);
    if (cleanPhoneDigits(selectedPhone) === targetPhone) {
      setSelectedPhone(null);
      setStoreDetail(null);
    }
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('sahanya_online_orders_bc');
        bc.postMessage({ type: 'catalog_updated', storePhone: targetPhone });
        bc.close();
      }
    } catch {}
    setDeletingStore(false);
    setDeleteModalStore(null);
  };

  // Detailed view filters
  const filteredStockItems = (storeDetail?.items || []).filter((item: any) => {
    const q = stockSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      (item.name && item.name.toLowerCase().includes(q)) ||
      (item.sinhalaName && item.sinhalaName.toLowerCase().includes(q)) ||
      (item.barcode && item.barcode.toLowerCase().includes(q)) ||
      (item.itemNumber && String(item.itemNumber).includes(q))
    );
  });

  const filteredBills = (storeDetail?.bills || []).filter((b: any) => {
    const q = billSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      (b.billNumber && String(b.billNumber).toLowerCase().includes(q)) ||
      (b.customerName && b.customerName.toLowerCase().includes(q)) ||
      (b.customerPhone && b.customerPhone.toLowerCase().includes(q)) ||
      (b.cashier && b.cashier.toLowerCase().includes(q))
    );
  });

  return (
    <div
      id="master-store-directory-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/90 backdrop-blur-md animate-fadeIn select-none"
    >
      <div className="relative w-full max-w-5xl h-[94vh] bg-slate-900 border-2 border-purple-500/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-slate-100">
        {/* Header */}
        <div className="bg-gradient-to-r from-purple-950 via-indigo-950 to-slate-900 p-4 border-b border-purple-500/40 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {selectedPhone ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedPhone(null);
                  setStoreDetail(null);
                }}
                className="p-2 rounded-xl bg-purple-900/60 hover:bg-purple-800 text-purple-200 flex items-center gap-1.5 text-xs font-semibold border border-purple-500/40 transition-all cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">ආපසු</span>
              </button>
            ) : showRegisteredCredentialsView ? (
              <button
                type="button"
                id="master-registered-back-btn"
                onClick={() => setShowRegisteredCredentialsView(false)}
                className="p-2 rounded-xl bg-purple-900/60 hover:bg-purple-800 text-purple-200 flex items-center gap-1.5 text-xs font-semibold border border-purple-500/40 transition-all cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>ආපසු</span>
              </button>
            ) : (
              <OdMartLogo className="w-10 h-10 rounded-xl shadow-md shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-white truncate">
                  {selectedPhone ? (
                    <span>{storeDetail?.storeName || selectedPhone}</span>
                  ) : showRegisteredCredentialsView ? (
                    <span>ලියාපදිංචි වෙළඳසැල් ({stores.length})</span>
                  ) : (
                    <span>OD MART · සියලු දුරකථන</span>
                  )}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-mono font-bold">
                  Developer Master App · 0761402409
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!selectedPhone && (
              <button
                type="button"
                onClick={fetchStores}
                disabled={loading}
                className="p-2 rounded-xl bg-purple-950/80 hover:bg-purple-900 border border-purple-700/50 text-purple-300 hover:text-white transition-all cursor-pointer disabled:opacity-50"
                title="නැවත ලබා ගන්න (Refresh)"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="වසන්න (Close)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* VIEW 1: SELECTED STORE INSPECTION VIEW */}
        {selectedPhone ? (
          <div className="flex-1 overflow-hidden flex flex-col">
            {detailLoading ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3">
                <RefreshCw className="w-8 h-8 text-purple-400 animate-spin" />
                <p className="text-sm text-purple-200">වෙළඳසැල් දත්ත ලබාගනිමින් පවතී...</p>
              </div>
            ) : detailError ? (
              <div className="p-6 text-center space-y-3">
                <AlertCircle className="w-10 h-10 text-rose-400 mx-auto" />
                <p className="text-sm text-rose-200">{detailError}</p>
                <button
                  type="button"
                  onClick={() => openStoreDetails(selectedPhone)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold"
                >
                  නැවත උත්සාහ කරන්න
                </button>
              </div>
            ) : storeDetail ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                {/* Store Top Bar & KPIs */}
                <div className="p-4 bg-slate-950/80 border-b border-slate-800 shrink-0 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-3 flex-wrap">
                        <StoreBrandLogo
                          storePhone={storeDetail.phone}
                          logoUrl={storeDetail.logoUrl || storeDetail.settings?.logoUrl}
                          storeName={storeDetail.storeName}
                          className="w-11 h-11 rounded-xl shrink-0 shadow-md"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-lg font-bold text-slate-100">{storeDetail.storeName}</h3>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                cleanPhoneDigits(storeDetail.phone) === SHARED_STORE_PHONE
                                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                  : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                              }`}
                            >
                              {cleanPhoneDigits(storeDetail.phone) === SHARED_STORE_PHONE
                                ? 'Developer Master App'
                                : 'ලියාපදිංචි ආයතනය'}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                isStoreCurrentlyOnline(storeDetail)
                                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                  : 'bg-slate-800 border-slate-700 text-slate-300'
                              }`}
                            >
                              {isStoreCurrentlyOnline(storeDetail) ? (
                                <Wifi className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <WifiOff className="w-3 h-3 text-slate-400" />
                              )}
                              <span>{isStoreCurrentlyOnline(storeDetail) ? 'Online' : 'Offline'}</span>
                            </span>
                            <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-indigo-300 font-bold border border-slate-700">
                              {storeDetail.displayPhone || storeDetail.phone}
                            </span>
                          </div>
                          {storeDetail.address && (
                            <p className="text-xs text-slate-400 mt-1">📍 {storeDetail.address}</p>
                          )}
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <div className="px-2.5 py-1 rounded-lg bg-slate-900 border border-indigo-500/40 flex items-center gap-1.5">
                          <span className="text-slate-400 text-[11px]">Username:</span>
                          <span className="font-mono font-bold text-indigo-300">
                            {storeDetail.username || storeDetail.storeName}
                          </span>
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-slate-900 border border-amber-500/40 flex items-center gap-1.5">
                          <span className="text-slate-400 text-[11px]">Password:</span>
                          <span className="font-mono font-bold text-amber-300">
                            {storeDetail.loginPassword || 'Reset මගින් සකසන්න'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSwitchStore(storeDetail.phone)}
                        className="py-1.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 shadow cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>මෙම ගබඩාවට පිවිසෙන්න</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const matched = stores.find((s) => s.phone === storeDetail.phone);
                          setShareModalStore(
                            matched || {
                              phone: storeDetail.phone,
                              displayPhone: storeDetail.displayPhone,
                              storeName: storeDetail.storeName,
                              logoUrl: storeDetail.logoUrl,
                              fileName: '',
                              itemCount: storeDetail.items?.length || 0,
                              billCount: storeDetail.bills?.length || 0,
                              customerCount: storeDetail.customers?.length || 0,
                              employeeCount: storeDetail.employees?.length || 0,
                              totalSales: storeDetail.totalSales || 0,
                              hasCustomPassword: true,
                              lastActive: storeDetail.lastActive || new Date().toISOString(),
                            }
                          );
                          setShareModalMode('business');
                          setCopiedShareLink(false);
                        }}
                        className="py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow cursor-pointer whitespace-nowrap shrink-0"
                        title="QR Code සහ Share Link පෙන්වන්න"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>QR / Link</span>
                      </button>
                      {!isProtectedDeveloperStore(storeDetail.phone) && (
                        <button
                          type="button"
                          onClick={() => {
                            const matched = stores.find((s) => cleanPhoneDigits(s.phone) === cleanPhoneDigits(storeDetail.phone));
                            openResetModal(
                              matched || {
                                phone: storeDetail.phone,
                                displayPhone: storeDetail.displayPhone,
                                username: storeDetail.username,
                                loginPassword: storeDetail.loginPassword,
                                fileName: '',
                                storeName: storeDetail.storeName,
                                logoUrl: storeDetail.logoUrl,
                                itemCount: storeDetail.items?.length || 0,
                                billCount: storeDetail.bills?.length || 0,
                                customerCount: storeDetail.customers?.length || 0,
                                employeeCount: storeDetail.employees?.length || 0,
                                totalSales: storeDetail.totalSales || 0,
                                hasCustomPassword: Boolean(storeDetail.loginPassword),
                                lastActive: storeDetail.lastActive || new Date().toISOString(),
                              }
                            );
                          }}
                          className="py-1.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Username / Password</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4 Primary Financial Cards: Sales, Profit, Stock Cost, Retail Value */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-amber-500/30">
                      <div className="text-slate-400 text-[11px] flex items-center gap-1">
                        <Coins className="w-3.5 h-3.5 text-amber-400" />
                        <span>මුළු විකුණුම් (Sales)</span>
                      </div>
                      <div className="text-base font-bold text-amber-300 font-mono mt-1">
                        රු. {Math.round(storeDetail.totalSales).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{storeDetail.bills.length} බිල්පත්</div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-emerald-500/40 ring-1 ring-emerald-500/20">
                      <div className="text-slate-400 text-[11px] flex items-center gap-1">
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        <span>මුළු ලාභය (Total Profit)</span>
                      </div>
                      <div className="text-base font-bold text-emerald-300 font-mono mt-1">
                        රු. {Math.round(storeDetail.totalProfit).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-emerald-400/80 mt-0.5">
                        {storeDetail.totalSales > 0
                          ? `මාජින්: ${Math.round((storeDetail.totalProfit / storeDetail.totalSales) * 100)}%`
                          : 'ශුද්ධ ලාභය'}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                      <div className="text-slate-400 text-[11px] flex items-center gap-1">
                        <Boxes className="w-3.5 h-3.5 text-indigo-400" />
                        <span>තොග ගැනුම් මිල (Cost)</span>
                      </div>
                      <div className="text-base font-bold text-slate-200 font-mono mt-1">
                        රු. {Math.round(storeDetail.totalStockCost).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 font-mono tabular-nums">
                        වර්ග {storeDetail.items.length} · පවතින තොග:{' '}
                        <strong className="text-emerald-300">
                          {Math.round(
                            (typeof storeDetail.totalStockQuantity === 'number'
                              ? storeDetail.totalStockQuantity
                              : storeDetail.items.reduce(
                                  (sum: number, it: any) => sum + Math.max(0, Number(it.stockQuantity) || 0),
                                  0
                                )) * 100
                          ) / 100}
                        </strong>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                      <div className="text-slate-400 text-[11px] flex items-center gap-1">
                        <Package className="w-3.5 h-3.5 text-sky-400" />
                        <span>විකුණුම් වටිනාකම (Retail)</span>
                      </div>
                      <div className="text-base font-bold text-sky-300 font-mono mt-1">
                        රු. {Math.round(storeDetail.totalStockRetail).toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">අපේක්ෂිත විකුණුම් අගය</div>
                    </div>
                  </div>

                  {/* Tabs */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDetailTab('overview')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        detailTab === 'overview'
                          ? 'bg-purple-600 text-white shadow'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      📊 සාරාංශය (Overview)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('stock')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                        detailTab === 'stock'
                          ? 'bg-purple-600 text-white shadow'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      <Boxes className="w-3.5 h-3.5" />
                      <span>තොග විස්තර ({storeDetail.items.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('bills')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                        detailTab === 'bills'
                          ? 'bg-purple-600 text-white shadow'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>විකුණුම් & බිල්පත් ({storeDetail.bills.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('people')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                        detailTab === 'people'
                          ? 'bg-purple-600 text-white shadow'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>පාරිභෝගිකයින් & සේවකයින්</span>
                    </button>
                  </div>
                </div>

                {/* Tab Content */}
                <div className="flex-1 overflow-y-auto p-4">
                  {/* TAB 1: OVERVIEW */}
                  {detailTab === 'overview' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Stock Summary Box */}
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="font-bold text-sm text-slate-200 flex items-center gap-2">
                              <Boxes className="w-4 h-4 text-emerald-400" />
                              <span>තොග තොරතුරු (Stock Highlights)</span>
                            </h4>
                            <button
                              type="button"
                              onClick={() => setDetailTab('stock')}
                              className="text-xs text-purple-400 hover:underline cursor-pointer"
                            >
                              සියල්ල බලන්න →
                            </button>
                          </div>
                          <div className="space-y-2 text-xs">
                            <div className="flex justify-between py-1.5 border-b border-slate-800/80">
                              <span className="text-slate-400">මුළු අයිතම වර්ග ගණන:</span>
                              <strong className="font-mono text-slate-200">{storeDetail.items.length}</strong>
                            </div>
                            <div className="flex justify-between py-1.5 border-b border-slate-800/80">
                              <span className="text-slate-400">තොග අවසන් වීමට ආසන්න (Low Stock):</span>
                              <strong className="font-mono text-amber-400">
                                {storeDetail.items.filter((i: any) => (i.stockQuantity || 0) <= (i.reorderLevel || 5)).length}
                              </strong>
                            </div>
                            <div className="flex justify-between py-1.5 border-b border-slate-800/80">
                              <span className="text-slate-400">තොග ගැනුම් වටිනාකම:</span>
                              <strong className="font-mono text-slate-200">
                                රු. {Math.round(storeDetail.totalStockCost).toLocaleString()}
                              </strong>
                            </div>
                            <div className="flex justify-between py-1.5">
                              <span className="text-slate-400">විකුණුම් වටිනාකම:</span>
                              <strong className="font-mono text-emerald-300">
                                රු. {Math.round(storeDetail.totalStockRetail).toLocaleString()}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {/* Sales Summary Box */}
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="font-bold text-sm text-slate-200 flex items-center gap-2">
                              <Receipt className="w-4 h-4 text-amber-400" />
                              <span>විකුණුම් සහ ලාභය (Sales & Profit)</span>
                            </h4>
                            <button
                              type="button"
                              onClick={() => setDetailTab('bills')}
                              className="text-xs text-purple-400 hover:underline cursor-pointer"
                            >
                              බිල්පත් බලන්න →
                            </button>
                          </div>
                          <div className="space-y-2 text-xs">
                            <div className="flex justify-between py-1.5 border-b border-slate-800/80">
                              <span className="text-slate-400">නිකුත් කළ මුළු බිල්පත්:</span>
                              <strong className="font-mono text-slate-200">{storeDetail.bills.length}</strong>
                            </div>
                            <div className="flex justify-between py-1.5 border-b border-slate-800/80">
                              <span className="text-slate-400">මුළු විකුණුම් ආදායම:</span>
                              <strong className="font-mono text-amber-300">
                                රු. {Math.round(storeDetail.totalSales).toLocaleString()}
                              </strong>
                            </div>
                            <div className="flex justify-between py-1.5 border-b border-slate-800/80">
                              <span className="text-slate-400">මුළු ශුද්ධ ලාභය:</span>
                              <strong className="font-mono text-emerald-400 text-sm">
                                රු. {Math.round(storeDetail.totalProfit).toLocaleString()}
                              </strong>
                            </div>
                            <div className="flex justify-between py-1.5">
                              <span className="text-slate-400">අවසන් සක්‍රීය වේලාව:</span>
                              <strong className="text-slate-300 text-[11px]">
                                {storeDetail.lastActive ? new Date(storeDetail.lastActive).toLocaleString() : 'නැත'}
                              </strong>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Recent Bills Preview */}
                      <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-sm text-slate-200">මෑතකදී නිකුත් වූ බිල්පත් (Recent Bills)</h4>
                          <button
                            type="button"
                            onClick={() => setDetailTab('bills')}
                            className="text-xs text-purple-400 hover:underline cursor-pointer"
                          >
                            සියලු බිල්පත් ({storeDetail.bills.length}) →
                          </button>
                        </div>
                        {storeDetail.bills.length === 0 ? (
                          <p className="text-xs text-slate-500 py-3 text-center">මෙතෙක් බිල්පත් නිකුත් කර නොමැත.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {storeDetail.bills.slice(0, 5).map((b: any, idx: number) => (
                              <div
                                key={b.id || idx}
                                className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <div className="font-mono font-bold text-slate-200">
                                    {b.billNumber || `Bill #${idx + 1}`}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {b.date ? new Date(b.date).toLocaleDateString() : ''} {b.time || ''} •{' '}
                                    {b.customerName || 'සාමාන්‍ය පාරිභෝගිකයා'}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="font-mono font-bold text-amber-300">
                                    රු. {Number(b.grandTotal || b.total || 0).toLocaleString()}
                                  </div>
                                  <div className="text-[10px] font-mono text-emerald-400 font-semibold">
                                    ලාභය: රු. {Math.round(Number(b.profit || Math.max(0, (b.grandTotal || b.total || 0) - (b.totalCost || 0)))).toLocaleString()}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 2: STOCK ITEMS */}
                  {detailTab === 'stock' && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            placeholder="භාණ්ඩයේ නම, සිංහල නම හෝ Barcode සොයන්න..."
                            value={stockSearch}
                            onChange={(e) => setStockSearch(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-400"
                          />
                        </div>
                        <div className="text-xs text-slate-400 shrink-0">
                          භාණ්ඩ: <strong className="text-purple-300">{filteredStockItems.length}</strong>
                        </div>
                      </div>

                      {filteredStockItems.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">කිසිදු භාණ්ඩයක් හමු නොවීය.</div>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-slate-800">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                              <tr>
                                <th className="p-2.5 font-medium">අංකය / Barcode</th>
                                <th className="p-2.5 font-medium">භාණ්ඩයේ නම</th>
                                <th className="p-2.5 font-medium text-right">තොගය (Qty)</th>
                                <th className="p-2.5 font-medium text-right">ගැනුම් මිල</th>
                                <th className="p-2.5 font-medium text-right">විකුණුම් මිල</th>
                                <th className="p-2.5 font-medium text-right">තොග වටිනාකම</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80">
                              {filteredStockItems.map((item: any, idx: number) => {
                                const qty = Number(item.stockQuantity) || 0;
                                const buy = Number(item.buyingPrice) || 0;
                                const sell = Number(item.sellingPrice) || 0;
                                const val = qty * sell;
                                return (
                                  <tr key={item.id || idx} className="hover:bg-slate-800/40">
                                    <td className="p-2.5 font-mono text-[11px] text-slate-400">
                                      {item.itemNumber || item.barcode || `#${idx + 1}`}
                                    </td>
                                    <td className="p-2.5 font-medium text-slate-200">
                                      <div>{item.sinhalaName || item.name}</div>
                                      {item.sinhalaName && item.name && item.sinhalaName !== item.name && (
                                        <div className="text-[10px] text-slate-400 font-normal">{item.name}</div>
                                      )}
                                    </td>
                                    <td className="p-2.5 text-right font-mono font-bold">
                                      <span
                                        className={
                                          qty <= (item.reorderLevel || 5)
                                            ? 'text-amber-400'
                                            : 'text-emerald-400'
                                        }
                                      >
                                        {qty} {item.unit || ''}
                                      </span>
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-slate-300">
                                      රු. {buy.toLocaleString()}
                                    </td>
                                    <td className="p-2.5 text-right font-mono font-bold text-amber-300">
                                      රු. {sell.toLocaleString()}
                                    </td>
                                    <td className="p-2.5 text-right font-mono text-emerald-300">
                                      රු. {Math.round(val).toLocaleString()}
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

                  {/* TAB 3: BILLS & SALES */}
                  {detailTab === 'bills' && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            placeholder="බිල්පත් අංකය, පාරිභෝගිකයා හෝ කැෂියර් සොයන්න..."
                            value={billSearch}
                            onChange={(e) => setBillSearch(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-purple-400"
                          />
                        </div>
                        <div className="text-xs text-slate-400 shrink-0">
                          බිල්පත්: <strong className="text-purple-300">{filteredBills.length}</strong>
                        </div>
                      </div>

                      {filteredBills.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">කිසිදු බිල්පතක් හමු නොවීය.</div>
                      ) : (
                        <div className="space-y-2">
                          {filteredBills.map((bill: any, idx: number) => {
                            const isExpanded = expandedBillId === (bill.id || String(idx));
                            const profit =
                              typeof bill.profit === 'number'
                                ? bill.profit
                                : Math.max(0, (Number(bill.grandTotal || bill.total) || 0) - (Number(bill.totalCost) || 0));
                            return (
                              <div
                                key={bill.id || idx}
                                className="rounded-xl bg-slate-950/80 border border-slate-800 overflow-hidden text-xs"
                              >
                                <div
                                  onClick={() =>
                                    setExpandedBillId(isExpanded ? null : (bill.id || String(idx)))
                                  }
                                  className="p-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-800/40 transition-colors"
                                >
                                  <div className="flex items-center gap-3">
                                    <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/30">
                                      <Receipt className="w-4 h-4" />
                                    </div>
                                    <div>
                                      <div className="font-mono font-bold text-slate-100">
                                        {bill.billNumber || `Bill #${idx + 1}`}
                                      </div>
                                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                                        <span>
                                          📅 {bill.date ? new Date(bill.date).toLocaleDateString() : ''} {bill.time || ''}
                                        </span>
                                        <span>•</span>
                                        <span>👤 {bill.customerName || 'සාමාන්‍ය පාරිභෝගිකයා'}</span>
                                        {bill.paymentMethod && (
                                          <span className="uppercase text-[9px] px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700">
                                            {bill.paymentMethod}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-4 text-right">
                                    <div>
                                      <div className="font-mono font-bold text-amber-300">
                                        රු. {Number(bill.grandTotal || bill.total || 0).toLocaleString()}
                                      </div>
                                      <div className="font-mono text-[11px] text-emerald-400 font-semibold">
                                        ලාභය: රු. {Math.round(profit).toLocaleString()}
                                      </div>
                                    </div>
                                    {isExpanded ? (
                                      <ChevronUp className="w-4 h-4 text-slate-400" />
                                    ) : (
                                      <ChevronDown className="w-4 h-4 text-slate-400" />
                                    )}
                                  </div>
                                </div>

                                {/* Bill Expanded Item Breakdown */}
                                {isExpanded && Array.isArray(bill.items) && (
                                  <div className="p-3 bg-slate-900/90 border-t border-slate-800/80 space-y-1.5">
                                    <div className="text-[11px] font-bold text-purple-300 mb-1">
                                      බිල්පතේ අයිතම ({bill.items.length} ක්):
                                    </div>
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-[11px]">
                                        <thead className="text-slate-400 border-b border-slate-800">
                                          <tr>
                                            <th className="text-left py-1">භාණ්ඩය</th>
                                            <th className="text-right py-1">ප්‍රමාණය</th>
                                            <th className="text-right py-1">ඒකක මිල</th>
                                            <th className="text-right py-1">එකතුව</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60">
                                          {bill.items.map((it: any, iIdx: number) => (
                                            <tr key={iIdx}>
                                              <td className="py-1 text-slate-200">
                                                {it.sinhalaName || it.name || it.itemName}
                                              </td>
                                              <td className="py-1 text-right font-mono text-slate-300">
                                                {it.quantity}
                                              </td>
                                              <td className="py-1 text-right font-mono text-slate-300">
                                                රු. {Number(it.price || it.unitPrice || 0).toLocaleString()}
                                              </td>
                                              <td className="py-1 text-right font-mono font-bold text-amber-300">
                                                රු. {Number(it.total || (it.quantity * (it.price || 0))).toLocaleString()}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: CUSTOMERS & STAFF */}
                  {detailTab === 'people' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Customers List */}
                      <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-sm text-slate-200 flex items-center gap-2">
                            <Users className="w-4 h-4 text-indigo-400" />
                            <span>පාරිභෝගිකයින් ({storeDetail.customers?.length || 0})</span>
                          </h4>
                        </div>
                        {(!storeDetail.customers || storeDetail.customers.length === 0) ? (
                          <p className="text-xs text-slate-500 text-center py-4">පාරිභෝගිකයින් සටහන් වී නැත.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-72 overflow-y-auto">
                            {storeDetail.customers.map((c: any, cIdx: number) => (
                              <div
                                key={c.id || cIdx}
                                className="p-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <div className="font-bold text-slate-200">{c.name}</div>
                                  <div className="text-[10px] text-slate-400 font-mono">{c.phone || ''}</div>
                                </div>
                                {typeof c.creditBalance === 'number' && c.creditBalance > 0 && (
                                  <div className="text-right font-mono text-[11px] text-rose-400 font-bold">
                                    ණය: රු. {c.creditBalance.toLocaleString()}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Employees List */}
                      <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-sm text-slate-200 flex items-center gap-2">
                            <UserCheck className="w-4 h-4 text-emerald-400" />
                            <span>ලියාපදිංචි සේවකයින් ({storeDetail.employees?.length || 0})</span>
                          </h4>
                        </div>
                        {(!storeDetail.employees || storeDetail.employees.length === 0) ? (
                          <p className="text-xs text-slate-500 text-center py-4">සේවකයින් ලියාපදිංචි කර නැත.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-72 overflow-y-auto">
                            {storeDetail.employees.map((e: any, eIdx: number) => (
                              <div
                                key={e.id || eIdx}
                                className="p-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between text-xs"
                              >
                                <div>
                                  <div className="font-bold text-slate-200">{e.name}</div>
                                  <div className="text-[10px] text-slate-400 capitalize">{e.role || 'cashier'}</div>
                                </div>
                                <div className="text-right">
                                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${e.isActive ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800 text-slate-400'}`}>
                                    {e.isActive ? 'ක්‍රියාකාරී' : 'අක්‍රියයි'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : showRegisteredCredentialsView ? (
          /* VIEW 1B: REGISTERED STORES USERNAME & PASSWORD DIRECTORY */
          <div className="flex-1 overflow-hidden flex flex-col">
            <div className="p-3 sm:p-4 bg-slate-900/95 border-b border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2.5 shrink-0">
              <div className="relative w-full sm:w-96">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="වෙළඳසැල් නම, Username හෝ දුරකථන අංකය සොයන්න..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-400 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-400 self-end sm:self-center">
                ලියාපදිංචි වෙළඳසැල්: <strong className="text-indigo-300">{filteredStores.length}</strong> / {stores.length}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
              {error && (
                <div className="p-3 bg-rose-950/60 border border-rose-500/40 rounded-xl text-xs text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {filteredStores.length === 0 ? (
                <div className="p-10 text-center bg-slate-950/40 border border-dashed border-slate-800 rounded-xl space-y-2">
                  <Store className="w-10 h-10 text-slate-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-300">ලියාපදිංචි වෙළඳසැල් හමු නොවීය.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredStores.map((store) => (
                    <div
                      key={store.phone}
                      id={`registered-store-cred-card-${store.phone}`}
                      className="p-3.5 sm:p-4 rounded-xl bg-slate-950/90 border border-indigo-500/40 space-y-3 shadow-md"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StoreBrandLogo
                            storePhone={store.phone}
                            logoUrl={store.logoUrl}
                            storeName={store.storeName}
                            className="w-10 h-10 rounded-xl shrink-0 shadow"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="font-bold text-sm text-white leading-snug break-words">
                                {store.storeName}
                              </h4>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  cleanPhoneDigits(store.phone) === SHARED_STORE_PHONE
                                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                    : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                                }`}
                              >
                                {cleanPhoneDigits(store.phone) === SHARED_STORE_PHONE
                                  ? 'Developer Master App'
                                  : 'ලියාපදිංචි ආයතනය'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-xs font-mono text-emerald-400 flex-wrap">
                              <span className="inline-flex items-center gap-1">
                                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                                <span>{store.displayPhone || store.phone}</span>
                              </span>
                              {store.displayPhone && store.displayPhone !== store.phone && (
                                <span className="text-[10px] text-slate-500">({store.phone})</span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border font-sans ${
                                  isStoreCurrentlyOnline(store)
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                    : 'bg-slate-800 border-slate-700 text-slate-300'
                                }`}
                              >
                                {isStoreCurrentlyOnline(store) ? (
                                  <Wifi className="w-2.5 h-2.5 text-emerald-400" />
                                ) : (
                                  <WifiOff className="w-2.5 h-2.5 text-slate-400" />
                                )}
                                <span>{isStoreCurrentlyOnline(store) ? 'Online' : 'Offline'}</span>
                              </span>
                              <span className="text-[10px] text-slate-400 tabular-nums font-sans">
                                · පවතින තොග: <strong className="text-slate-200">{Math.round((store.totalStockQuantity || 0) * 100) / 100}</strong>
                              </span>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleSwitchStore(store.phone, e)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>පිවිසෙන්න</span>
                        </button>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-900 border border-purple-500/30 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400 font-semibold shrink-0">Username:</span>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-bold text-sm text-indigo-300 truncate">
                              {store.username || store.storeName}
                            </span>
                            <button
                              type="button"
                              onClick={(e) =>
                                handleCopyCredential(`reg-user-${store.phone}`, store.username || store.storeName, e)
                              }
                              className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
                              title="Username Copy කරන්න"
                            >
                              {copiedCredKey === `reg-user-${store.phone}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80">
                          <span className="text-slate-400 font-semibold shrink-0">Password:</span>
                          <div className="flex items-center gap-1.5 min-w-0">
                            {store.loginPassword ? (
                              <>
                                <span className="font-mono font-bold text-sm text-amber-300 truncate">
                                  {store.loginPassword}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) =>
                                    handleCopyCredential(`reg-pwd-${store.phone}`, store.loginPassword || '', e)
                                  }
                                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
                                  title="Password Copy කරන්න"
                                >
                                  {copiedCredKey === `reg-pwd-${store.phone}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            ) : isProtectedDeveloperStore(store.phone) ? (
                              <span className="text-[11px] font-semibold text-slate-400">
                                පද්ධති මුරපදය (වෙනස් නොවේ)
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openResetModal(store)}
                                className="px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-bold hover:bg-amber-500/30 cursor-pointer"
                              >
                                Username / Password සකසන්න
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openStoreDetails(store.phone)}
                          className="text-xs text-purple-300 hover:text-purple-200 font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>විස්තර</span>
                        </button>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            id={`share-qr-registered-store-btn-${store.phone}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setShareModalStore(store);
                              setShareModalMode('business');
                              setCopiedShareLink(false);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            title="QR Code සහ Link මගින් Share කරන්න"
                          >
                            <QrCode className="w-3 h-3" />
                            <span>QR / Link</span>
                          </button>
                          {!isProtectedDeveloperStore(store.phone) && (
                            <button
                              type="button"
                              onClick={() => openResetModal(store)}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Edit / Reset</span>
                            </button>
                          )}
                          {cleanPhoneDigits(store.phone) !== SHARED_STORE_PHONE && (
                            <button
                              type="button"
                              id={`delete-registered-store-cred-btn-${store.phone}`}
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteModalStore(store);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-500/40 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              title="මෙම ලියාපදිංචි ආයතනය ඉවත් කරන්න"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>ඉවත් කරන්න</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* VIEW 2: ALL REGISTERED STORES DIRECTORY CARDS GRID */
          <div className="flex-1 overflow-hidden flex flex-col">
            {/* Stats Grid across all stores */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-4 bg-slate-950/60 border-b border-slate-800 text-xs shrink-0">
              <button
                type="button"
                id="master-registered-stores-btn"
                onClick={() => setShowRegisteredCredentialsView(true)}
                className="p-3 rounded-xl bg-indigo-950/70 hover:bg-indigo-900/80 border-2 border-indigo-500/60 hover:border-indigo-400 flex items-center justify-between gap-2 text-left transition-all shadow-md cursor-pointer active:scale-[0.98]"
                title="ලියාපදිංචි වෙළඳසැල් වල Username සහ Password බලන්න"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 shrink-0">
                    <Store className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-indigo-200 font-bold text-[11px] truncate">ලියාපදිංචි වෙළඳසැල්</div>
                    <div className="text-sm font-extrabold text-white">{stores.length} ක්</div>
                    <div className="text-[10px] text-indigo-300/90 font-semibold truncate">
                      {stores.length > registeredStoresCount
                        ? `වෙළඳසැල් ${registeredStoresCount} + Master App`
                        : 'Username / Password'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-indigo-300 shrink-0" />
              </button>

              <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-3">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  <Boxes className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-400 text-[11px]">මුළු අයිතම (Items)</div>
                  <div className="text-sm font-bold text-emerald-300">{totalItems.toLocaleString()}</div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-400 text-[11px]">ජාලයේ මුළු විකුණුම්</div>
                  <div className="text-sm font-bold text-amber-300 font-mono">
                    රු. {Math.round(totalRevenue).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-900/90 border border-emerald-500/30 flex items-center gap-3">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-400 text-[11px]">ජාලයේ මුළු ලාභය</div>
                  <div className="text-sm font-bold text-emerald-300 font-mono">
                    රු. {Math.round(totalProfitAcrossNetwork).toLocaleString()}
                  </div>
                </div>
              </div>
            </div>

            {/* Search & Actions Toolbar */}
            <div className="p-4 bg-slate-900/95 border-b border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <div className="relative w-full sm:w-96">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="දුරකථන අංකය හෝ වෙළඳසැල් නම සොයන්න..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-purple-400 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-400 self-end sm:self-center">
                පෙන්වන්නේ: <strong className="text-purple-300">{filteredStores.length}</strong> / {stores.length}
              </div>
            </div>

            {/* Store Cards Grid */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {error && (
                <div className="p-3 bg-rose-950/60 border border-rose-500/40 rounded-xl text-xs text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {filteredStores.length === 0 ? (
                <div className="p-12 text-center bg-slate-950/40 border border-dashed border-slate-800 rounded-xl space-y-2">
                  <Smartphone className="w-10 h-10 text-slate-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-300">කිසිදු දුරකථන අංකයක් හමු නොවීය.</p>
                  <p className="text-xs text-slate-500">
                    නව දුරකථන අංකයකින් App එකට ලොග් වූ වහාම එම දත්ත ගබඩාව මෙහි ස්වයංක්‍රීයව ලියාපදිංචි වේ.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredStores.map((store) => {
                    const isActiveCurrent = currentActivePhone === store.phone;
                    const profit = store.totalProfit || 0;
                    return (
                      <div
                        key={store.phone}
                        onClick={() => openStoreDetails(store.phone)}
                        className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 cursor-pointer group ${
                          isActiveCurrent
                            ? 'bg-purple-950/30 border-purple-500/60 shadow-lg shadow-purple-950/20 ring-1 ring-purple-500/40'
                            : 'bg-slate-950/80 border-slate-800 hover:border-purple-500/50 hover:bg-slate-900/90'
                        }`}
                      >
                        <div>
                          {/* Top Row: Logo + Store Name + Role + Phone + Status Badges */}
                          <div className="flex items-start justify-between gap-2.5 mb-2">
                            <div className="flex items-center gap-3 min-w-0">
                              <StoreBrandLogo
                                storePhone={store.phone}
                                logoUrl={store.logoUrl}
                                storeName={store.storeName}
                                className="w-11 h-11 rounded-xl shrink-0 shadow-md"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h4 className="font-bold text-sm text-slate-100 group-hover:text-purple-200 transition-colors leading-snug truncate">
                                    {store.storeName}
                                  </h4>
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                                      cleanPhoneDigits(store.phone) === SHARED_STORE_PHONE
                                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                        : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-300'
                                    }`}
                                  >
                                    {cleanPhoneDigits(store.phone) === SHARED_STORE_PHONE
                                      ? 'Developer Master App'
                                      : 'ලියාපදිංචි ආයතනය'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="font-mono font-bold text-xs text-emerald-400 tracking-wider">
                                    {store.displayPhone || store.phone}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopy(store.phone, e)}
                                    className="p-0.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                    title="දුරකථන අංකය Copy කරන්න"
                                  >
                                    {copiedPhone === store.phone ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  isStoreCurrentlyOnline(store)
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                    : 'bg-slate-800 border-slate-700 text-slate-300'
                                }`}
                              >
                                {isStoreCurrentlyOnline(store) ? (
                                  <Wifi className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <WifiOff className="w-3 h-3 text-slate-400" />
                                )}
                                <span>{isStoreCurrentlyOnline(store) ? 'Online' : 'Offline'}</span>
                              </span>
                              {store.enableOnlineStore && (
                                <span className="text-[10px] font-bold text-sky-400 flex items-center gap-1">
                                  <ShoppingBag className="w-3 h-3" />
                                  <span>Store</span>
                                  {store.pendingOnlineOrders ? ` (${store.pendingOnlineOrders})` : ''}
                                </span>
                              )}
                              {isActiveCurrent && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-900/70 border border-purple-500/50 text-purple-300">
                                  ක්‍රියාකාරී
                                </span>
                              )}
                              <span className="text-[10px] text-purple-400 group-hover:underline flex items-center gap-0.5">
                                <Eye className="w-3 h-3" />
                                <span>විස්තර</span>
                              </span>
                            </div>
                          </div>

                          {store.address && (
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              📍 {store.address}
                            </p>
                          )}

                          {/* Store Login Credentials: Username & Password */}
                          <div
                            className="mt-2.5 p-2.5 rounded-xl bg-slate-900/95 border border-purple-500/30 space-y-1.5 text-[11px]"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400 shrink-0">Username:</span>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-mono font-bold text-indigo-300 truncate">
                                  {store.username || store.storeName}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) =>
                                    handleCopyCredential(`user-${store.phone}`, store.username || store.storeName, e)
                                  }
                                  className="p-0.5 text-slate-400 hover:text-white cursor-pointer shrink-0"
                                  title="Username Copy කරන්න"
                                >
                                  {copiedCredKey === `user-${store.phone}` ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400 shrink-0">Password:</span>
                              <div className="flex items-center gap-1.5 min-w-0">
                                {store.loginPassword ? (
                                  <>
                                    <span className="font-mono font-bold text-amber-300 truncate">
                                      {store.loginPassword}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        handleCopyCredential(`pwd-${store.phone}`, store.loginPassword || '', e)
                                      }
                                      className="p-0.5 text-slate-400 hover:text-white cursor-pointer shrink-0"
                                      title="Password Copy කරන්න"
                                    >
                                      {copiedCredKey === `pwd-${store.phone}` ? (
                                        <Check className="w-3 h-3 text-emerald-400" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                    </button>
                                  </>
                                ) : isProtectedDeveloperStore(store.phone) ? (
                                  <span className="text-[10px] text-slate-400 font-semibold">
                                    පද්ධති මුරපදය
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openResetModal(store);
                                    }}
                                    className="text-[10px] text-amber-400 hover:underline font-semibold cursor-pointer"
                                  >
                                    Reset මගින් නව Password සකසන්න
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 4 Metrics Bar: Stock Qty, Bills, Sales, Profit */}
                          <div className="grid grid-cols-4 gap-1.5 mt-2.5 pt-2.5 border-t border-slate-800/80 text-[11px]">
                            <div className="bg-slate-900/80 p-1.5 rounded-lg text-center">
                              <div className="text-slate-400 text-[10px]">පවතින තොග</div>
                              <div className="font-bold text-emerald-400 font-mono tabular-nums text-xs leading-tight">
                                {(Math.round((store.totalStockQuantity || 0) * 100) / 100).toLocaleString()}
                              </div>
                              <div className="text-[9px] text-slate-400 font-mono tabular-nums">
                                ({store.itemCount} වර්ග)
                              </div>
                            </div>
                            <div className="bg-slate-900/80 p-1.5 rounded-lg text-center">
                              <div className="text-slate-400 text-[10px]">බිල්පත්</div>
                              <div className="font-bold text-sky-400 font-mono">{store.billCount}</div>
                            </div>
                            <div className="bg-slate-900/80 p-1.5 rounded-lg text-center">
                              <div className="text-slate-400 text-[10px]">විකුණුම්</div>
                              <div className="font-bold text-amber-400 font-mono text-[10px] truncate">
                                රු. {Math.round(store.totalSales).toLocaleString()}
                              </div>
                            </div>
                            <div className="bg-slate-900/80 p-1.5 rounded-lg text-center border border-emerald-500/30">
                              <div className="text-emerald-400 text-[10px] font-semibold">ලාභය</div>
                              <div className="font-bold text-emerald-300 font-mono text-[10px] truncate">
                                රු. {Math.round(profit).toLocaleString()}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-slate-400 mt-2">
                            <span>
                              {store.displayPhone && store.displayPhone !== store.phone
                                ? `දුරකථන: ${store.displayPhone}`
                                : `මුරපදය: ${store.hasCustomPassword ? '✓ සකසා ඇත' : 'මුල් මුරපදය'}`}
                            </span>
                            <span className="truncate max-w-[140px]">
                              ක්‍රියාකාරී: {new Date(store.lastActive).toLocaleDateString()}
                            </span>
                          </div>
                        </div>

                        {/* Action buttons on card */}
                        <div
                          className="flex items-center gap-2 pt-2 border-t border-slate-800"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openStoreDetails(store.phone);
                            }}
                            className="flex-1 py-1.5 px-2 rounded-xl bg-purple-900/80 hover:bg-purple-800 text-purple-200 font-bold text-xs flex items-center justify-center gap-1 transition-all border border-purple-600/40 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>තොග / බිල් / ලාභය</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleSwitchStore(store.phone, e)}
                            className="py-1.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer"
                            title="මෙම වෙළඳසැලට මාරු වන්න"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">පිවිසෙන්න</span>
                          </button>

                          <button
                            type="button"
                            id={`share-qr-store-card-btn-${store.phone}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setShareModalStore(store);
                              setShareModalMode('business');
                              setCopiedShareLink(false);
                            }}
                            className="py-1.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1 transition-all shadow-sm cursor-pointer whitespace-nowrap shrink-0"
                            title="මෙම ආයතනය Share කිරීමට QR Code සහ Link පෙන්වන්න"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>QR / Link</span>
                          </button>

                          {!isProtectedDeveloperStore(store.phone) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openResetModal(store);
                              }}
                              className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                              title="Username / මුරපදය වෙනස් කරන්න"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <a
                            href={`tel:${store.phone}`}
                            onClick={(e) => e.stopPropagation()}
                            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors shrink-0"
                            title="ඇමතුමක් ගන්න"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                          </a>

                          {cleanPhoneDigits(store.phone) !== SHARED_STORE_PHONE && (
                            <button
                              type="button"
                              id={`delete-registered-store-btn-${store.phone}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteError(null);
                                setDeleteModalStore(store);
                              }}
                              className="p-1.5 rounded-xl bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-500/40 transition-colors cursor-pointer shrink-0"
                              title="ලියාපදිංචි ආයතනය ඉවත් කරන්න"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer info */}
        <div className="p-3 bg-slate-950 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between gap-2 shrink-0">
          <span className="font-mono text-emerald-300/90">OD MART · Developer Master App · 0761402409</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
          >
            වසන්න
          </button>
        </div>
      </div>

      {/* Sub-modal: Edit / Reset Username & Password for a Store */}
      {resetModalStore && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => !resetSaving && setResetModalStore(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-slate-900 border-2 border-amber-500/60 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
                <KeyRound className="w-4 h-4" />
                <span>Username සහ Password සැකසීම</span>
              </div>
              <button
                type="button"
                disabled={resetSaving}
                onClick={() => setResetModalStore(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-300">
              වෙළඳසැල: <strong>{resetModalStore.storeName}</strong>
              <div className="font-mono text-emerald-400 mt-0.5">
                දුරකථන: {resetModalStore.displayPhone || resetModalStore.phone}
              </div>
            </div>

            {resetSuccess ? (
              <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-xs font-bold text-center">
                {resetSuccess}
              </div>
            ) : (
              <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-indigo-300 mb-1">
                    පරිශීලක නාමය (Username)
                  </label>
                  <input
                    type="text"
                    placeholder="පරිශීලක නාමය ඇතුළත් කරන්න"
                    value={resetUsername}
                    onChange={(e) => {
                      setResetUsername(e.target.value);
                      if (resetError) setResetError(null);
                    }}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-400 rounded-xl px-3 py-2 text-xs font-mono text-indigo-300 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-amber-300 mb-1">
                    නව මුරපදය / PIN (අවම අක්ෂර 4)
                  </label>
                  <input
                    type="text"
                    placeholder="නව මුරපදය ඇතුළත් කරන්න"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (resetError) setResetError(null);
                    }}
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl px-3 py-2 text-xs font-mono text-amber-300 focus:outline-none"
                  />
                </div>
                {!getMasterCredentialAuthToken() && (
                  <div>
                    <label className="block text-xs font-semibold text-emerald-300 mb-1">
                      Master Admin මුරපදය තහවුරු කරන්න
                    </label>
                    <input
                      type="password"
                      placeholder="Master Admin මුරපදය..."
                      value={masterAuthPin}
                      onChange={(e) => {
                        setMasterAuthPin(e.target.value);
                        if (resetError) setResetError(null);
                      }}
                      className="w-full bg-slate-950 border border-emerald-500/40 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono text-emerald-200 focus:outline-none"
                    />
                  </div>
                )}
                {resetError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-[11px]">
                    {resetError}
                  </div>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={resetSaving}
                    onClick={() => setResetModalStore(null)}
                    className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    අවලංගු කරන්න
                  </button>
                  <button
                    type="submit"
                    disabled={resetSaving}
                    className="flex-1 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {resetSaving ? 'සුරැකෙමින්...' : 'සුරකින්න'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Sub-modal: Confirm Removal of Registered Store */}
      {deleteModalStore && (
        <div
          id="master-delete-store-confirm-modal"
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          onClick={() => !deletingStore && setDeleteModalStore(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-slate-900 border-2 border-rose-500/60 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
                <Trash2 className="w-4 h-4" />
                <span>ලියාපදිංචි ආයතනය ඉවත් කරන්නද?</span>
              </div>
              <button
                type="button"
                disabled={deletingStore}
                onClick={() => setDeleteModalStore(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs text-slate-300">
              <div>
                ආයතනය: <strong className="text-white">{deleteModalStore.storeName}</strong>
              </div>
              <div className="font-mono text-emerald-400">
                දුරකථන / ID: {deleteModalStore.displayPhone || deleteModalStore.phone}
              </div>
              <p className="text-[11px] text-rose-300/90 pt-1 leading-relaxed">
                මෙම ආයතනය සහ එහි සියලු දත්ත (තොග, බිල්පත් සහ ගිණුම් තොරතුරු) ලැයිස්තුවෙන් සම්පූර්ණයෙන්ම ඉවත් වේ.
              </p>
            </div>

            {deleteError && (
              <div className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs">
                {deleteError}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={deletingStore}
                onClick={() => setDeleteModalStore(null)}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-semibold cursor-pointer disabled:opacity-50"
              >
                අවලංගු කරන්න
              </button>
              <button
                type="button"
                id="confirm-delete-registered-store-btn"
                disabled={deletingStore}
                onClick={handleDeleteStoreConfirm}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {deletingStore ? 'ඉවත් කරමින්...' : 'ඔව්, ඉවත් කරන්න'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal: Share Store via QR Code & Link */}
      {shareModalStore && (() => {
        const rawOrigin = typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '';
        const publicSharedOrigin = rawOrigin.replace('://ais-dev-', '://ais-pre-');
        const isDevOrigin = rawOrigin.includes('://ais-dev-');
        let originToUse =
          isDevOrigin && shareOriginChoice === 'public' && publicSharedOrigin
            ? publicSharedOrigin
            : rawOrigin || publicSharedOrigin;
        try {
          const mode = localStorage.getItem('sahanya_share_origin_mode_v2');
          if (mode === 'custom') {
            const saved = localStorage.getItem('sahanya_custom_share_url_v2');
            if (saved && saved.startsWith('http')) originToUse = saved.replace(/\/+$/, '');
          }
        } catch {}

        const storeParams = new URLSearchParams();
        storeParams.set('store', shareModalStore.phone);
        if (shareModalStore.storeName && shareModalStore.storeName !== 'මගේ වෙළඳසැල') {
          storeParams.set('storeName', shareModalStore.storeName);
        }
        const businessAppUrl = `${originToUse}/?${storeParams.toString()}`;
        const directOnlineUrl = `${originToUse}/online-store?store=${encodeURIComponent(shareModalStore.phone)}`;
        const activeShareUrl = shareModalMode === 'business' ? businessAppUrl : directOnlineUrl;
        const shareDisplayPhone = shareModalStore.displayPhone || shareModalStore.phone;

        const waDigits = cleanPhoneDigits(shareDisplayPhone);
        const waIntl =
          waDigits.startsWith('0') && waDigits.length === 10 ? '94' + waDigits.slice(1) : waDigits;
        const waMessage =
          shareModalMode === 'business'
            ? `*${shareModalStore.storeName}* (${shareDisplayPhone}) — POS App පිවිසුම:\n${businessAppUrl}`
            : `*${shareModalStore.storeName}* (${shareDisplayPhone}) — Online Store:\n${directOnlineUrl}`;
        const waHref = waIntl
          ? `https://wa.me/${waIntl}?text=${encodeURIComponent(waMessage)}`
          : `https://wa.me/?text=${encodeURIComponent(waMessage)}`;

        const handleCopyShareUrl = async () => {
          try {
            await navigator.clipboard.writeText(activeShareUrl);
          } catch {
            const ta = document.createElement('textarea');
            ta.value = activeShareUrl;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
          }
          setCopiedShareLink(true);
          setTimeout(() => setCopiedShareLink(false), 2500);
        };

        return (
          <div
            id="master-store-share-qr-modal"
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
            onClick={() => setShareModalStore(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-slate-900 border-2 border-emerald-500/60 p-5 shadow-2xl space-y-4 text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <StoreBrandLogo
                    storePhone={shareModalStore.phone}
                    logoUrl={shareModalStore.logoUrl}
                    storeName={shareModalStore.storeName}
                    className="w-9 h-9 rounded-lg shrink-0"
                  />
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-white truncate">
                      {shareModalStore.storeName}
                    </h4>
                    <div className="text-xs font-mono text-emerald-400">
                      {shareDisplayPhone}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShareModalStore(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
                  aria-label="වසන්න"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Share Mode Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 border border-slate-800 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setShareModalMode('business');
                    setCopiedShareLink(false);
                  }}
                  className={`py-2 px-3 rounded-lg font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    shareModalMode === 'business'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ආයතන App (POS)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShareModalMode('online_store');
                    setCopiedShareLink(false);
                  }}
                  className={`py-2 px-3 rounded-lg font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    shareModalMode === 'online_store'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Online Store ලින්ක්
                </button>
              </div>

              {isDevOrigin && (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 border border-slate-800 rounded-xl text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setShareOriginChoice('dev');
                      setCopiedShareLink(false);
                    }}
                    className={`py-1.5 px-2 rounded-lg font-bold transition-colors cursor-pointer ${
                      shareOriginChoice === 'dev'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Test Link (වත්මන් App)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShareOriginChoice('public');
                      setCopiedShareLink(false);
                    }}
                    className={`py-1.5 px-2 rounded-lg font-bold transition-colors cursor-pointer ${
                      shareOriginChoice === 'public'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Public Link (Publish කළ පසු)
                  </button>
                </div>
              )}

              {/* QR Code Display */}
              <div className="flex flex-col items-center justify-center gap-2.5 py-2">
                <div className="p-3 bg-white rounded-2xl shadow-lg border-4 border-emerald-500/30">
                  <QRCodeSVG value={activeShareUrl} size={184} level="Q" includeMargin={false} />
                </div>
                <p className="text-[11px] text-slate-400 text-center">
                  {shareModalMode === 'business'
                    ? 'මෙම QR කේතය Scan කර හෝ පහත Link එකෙන් අදාළ ආයතනයේ POS App එකට පිවිසෙන්න.'
                    : 'පාරිභෝගිකයන්ට මෙම ආයතනයේ Online Store වෙත පිවිසීමට QR කේතය හෝ Link එක ලබා දෙන්න.'}
                </p>
              </div>

              {/* Link Input + Copy + WhatsApp */}
              <div className="space-y-2.5">
                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={activeShareUrl}
                    onClick={(e) => e.currentTarget.select()}
                    className="flex-1 bg-transparent text-xs font-mono text-emerald-300 focus:outline-none truncate"
                  />
                  <button
                    type="button"
                    id="master-share-copy-link-btn"
                    onClick={handleCopyShareUrl}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedShareLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">Copy විය</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>WhatsApp යවන්න</span>
                  </a>
                  <button
                    type="button"
                    onClick={async () => {
                      if (typeof navigator !== 'undefined' && navigator.share) {
                        try {
                          await navigator.share({
                            title: shareModalStore.storeName,
                            text: waMessage,
                            url: activeShareUrl,
                          });
                          return;
                        } catch {}
                      }
                      await handleCopyShareUrl();
                    }}
                    className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share Link</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
