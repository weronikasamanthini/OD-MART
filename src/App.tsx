import React, { useState, useEffect, useRef } from 'react';
import { Item, Bill, StoreSettings, OnlineOrder } from './types';
import { ShoppingBag, Phone, X, Truck, Printer } from 'lucide-react';
import { initBackNavigation, pushBackHandler, removeBackHandler, clearTabBackHandlers } from './utils/backNavigation';
import {
  loadItems,
  loadBills,
  loadStoreSettings,
  saveItems,
  saveStoreSettings,
  getActiveStorePhone,
  getEffectiveStorePhone,
  setActiveStorePhone,
  hasExplicitStorePhone,
  cleanPhoneDigits,
  isMasterStore,
  getAllRegisteredStorePhones,
  scanAndRecoverAllLocalBills,
  purgeAllTestBillsAndItems,
  loadHeldBills,
  loadOnlineOrders,
  getCurrentUser,
  isItemBelongingToStore,
  runOneTimeCrossStoreSanitizer,
} from './utils/storage';
import { syncWithServer, connectRealtimeSync, pushLocalBillsToServer, fetchAndApplyServerDatabase, pollLatestBillsFromServer, pollLatestOnlineOrdersFromServer, flushPendingStoreRegistrations, flushPendingPasswordSyncs, flushPendingOrderStatusUpdates, isOrderHandledLocally, markOrderHandledLocally, saveItemInstantly } from './utils/syncService';
import { playScanBeep, formatLKR } from './utils/barcodeDecoder';
import { isOfflineStandaloneMode } from './utils/offlineMode';
import { isSessionUnlocked, isAdminSessionUnlocked, lockApp, MASTER_DEVELOPER_PHONE } from './utils/security';
import { startAutoBackupScheduler } from './utils/autoBackupService';
import { Navbar } from './components/Navbar';
import { BottomMenu } from './components/BottomMenu';
import { POSBilling } from './components/POSBilling';
import { StockManagement } from './components/StockManagement';
import { SalesHistory } from './components/SalesHistory';
import { BarcodeGenerator } from './components/BarcodeGenerator';
import { StoreSettingsModal } from './components/StoreSettingsModal';
import { ShareSyncModal } from './components/ShareSyncModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { LockScreen } from './components/LockScreen';
import { AdminPinModal } from './components/AdminPinModal';
import { StorePhoneLoginModal } from './components/StorePhoneLoginModal';
import { EmployeeManagementModal } from './components/EmployeeManagementModal';
import { MasterStoreDirectoryModal } from './components/MasterStoreDirectoryModal';
import { MasterExtraServicesModal } from './components/MasterExtraServicesModal';
import { SupplierManagementModal } from './components/SupplierManagementModal';
import { ExpenseManagementModal } from './components/ExpenseManagementModal';
import { IncomeTaxReportModal } from './components/IncomeTaxReportModal';
import { BankTransactionModal } from './components/BankTransactionModal';
import { UpdateNotification } from './components/UpdateNotification';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ShareAppInstallModal } from './components/ShareAppInstallModal';
import { OnlineStoreView } from './components/OnlineStoreView';
import { StoreOnlineOrdersModal } from './components/StoreOnlineOrdersModal';
import { DeliveryRatesModal } from './components/DeliveryRatesModal';
import { SinhalaKeyboard } from './components/SinhalaKeyboard';

function detectStandaloneOnlineStore(): boolean {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const p = (window.location.pathname || '').toLowerCase().replace(/\/+$/, '');
    const h = (window.location.hash || '').toLowerCase();
    return (
      urlParams.get('onlineStore') === '1' ||
      urlParams.get('onlineStore') === 'true' ||
      urlParams.get('online') === '1' ||
      urlParams.get('mode') === 'online-store' ||
      p === '/online-store' ||
      p.endsWith('/online-store') ||
      h.includes('online-store') ||
      h.includes('onlinestore')
    );
  } catch {
    return false;
  }
}

export default function App() {
  // Phone-Partitioned Database Isolation State: check ?store= URL parameter first
  const initialStorePhone = () => {
    runOneTimeCrossStoreSanitizer();
    try {
      if (!detectStandaloneOnlineStore()) {
        const urlParams = new URLSearchParams(window.location.search);
        const storeParam = cleanPhoneDigits(urlParams.get('store'));
        if (storeParam) {
          setActiveStorePhone(storeParam);
          return storeParam;
        }
      }
    } catch {}
    return getActiveStorePhone();
  };

  const [activeStorePhone, setActiveStorePhoneState] = useState<string>(initialStorePhone);
  const activeStorePhoneRef = useRef<string>(activeStorePhone);
  activeStorePhoneRef.current = activeStorePhone;

  const [items, setItems] = useState<Item[]>(() => loadItems(initialStorePhone()));
  const [bills, setBills] = useState<Bill[]>(() => loadBills(initialStorePhone()));
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => loadStoreSettings(initialStorePhone()));
  const [activeTab, setActiveTab] = useState<'pos' | 'stock' | 'history' | 'barcode'>('pos');
  const [isPosModel2Active, setIsPosModel2Active] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pos_dashboard_model_v1') === 'grid';
    } catch {
      return false;
    }
  });
  const [pendingScanCode, setPendingScanCode] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isShareAppOpen, setIsShareAppOpen] = useState(false);

  useEffect(() => {
    const syncModel = (ev?: Event) => {
      const detail = (ev as CustomEvent | undefined)?.detail;
      if (detail?.model === 'grid' || detail?.model === 'classic') {
        setIsPosModel2Active(detail.model === 'grid');
        return;
      }
      try {
        setIsPosModel2Active(localStorage.getItem('pos_dashboard_model_v1') === 'grid');
      } catch {}
    };
    window.addEventListener('sahanya_pos_dashboard_model_changed', syncModel);
    window.addEventListener('storage', syncModel);
    return () => {
      window.removeEventListener('sahanya_pos_dashboard_model_changed', syncModel);
      window.removeEventListener('storage', syncModel);
    };
  }, []);
  const handleTogglePosModel = () => {
    const next: 'classic' | 'grid' = isPosModel2Active ? 'classic' : 'grid';
    setIsPosModel2Active(next === 'grid');
    try {
      localStorage.setItem('pos_dashboard_model_v1', next);
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent('sahanya_pos_dashboard_model_changed', { detail: { model: next } }));
    } catch {}
  };
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isEmployeesOpen, setIsEmployeesOpen] = useState(false);
  const [isSuppliersOpen, setIsSuppliersOpen] = useState(false);
  const [isExpensesOpen, setIsExpensesOpen] = useState(false);
  const [isIncomeTaxOpen, setIsIncomeTaxOpen] = useState(false);
  const [isBankTransactionsOpen, setIsBankTransactionsOpen] = useState(false);
  const isOfflineStandalone = isOfflineStandaloneMode();
  const isStandaloneOnlineStore = !isOfflineStandalone && detectStandaloneOnlineStore();
  const [isMasterDirectoryOpen, setIsMasterDirectoryOpen] = useState(false);
  const [isMasterExtraServicesOpen, setIsMasterExtraServicesOpen] = useState(false);
  const [isOnlineStoreOpen, setIsOnlineStoreOpen] = useState(false);
  const [isOnlineOrdersOpen, setIsOnlineOrdersOpen] = useState(false);
  const [isDeliveryRatesOpen, setIsDeliveryRatesOpen] = useState(false);
  const [isSinhalaKeyboardOpen, setIsSinhalaKeyboardOpen] = useState(false);
  const [initialPrintOrderId, setInitialPrintOrderId] = useState<string | null>(null);
  const [incomingOnlineOrderAlert, setIncomingOnlineOrderAlert] = useState<OnlineOrder | null>(null);
  const acknowledgedOrderAlertIdsRef = useRef<Set<string>>((() => {
    const merged = new Set<string>();
    try {
      const rawLocal = localStorage.getItem('sahanya_acked_order_alerts');
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (Array.isArray(parsed)) parsed.forEach((x) => typeof x === 'string' && merged.add(x));
      }
      const rawSess = sessionStorage.getItem('sahanya_acked_order_alerts');
      if (rawSess) {
        const parsed = JSON.parse(rawSess);
        if (Array.isArray(parsed)) parsed.forEach((x) => typeof x === 'string' && merged.add(x));
      }
    } catch {}
    return merged;
  })());
  const markOrderAlertAcknowledged = (orderId?: string) => {
    if (!orderId) return;
    acknowledgedOrderAlertIdsRef.current.add(orderId);
    const serialized = JSON.stringify(Array.from(acknowledgedOrderAlertIdsRef.current).slice(-300));
    try {
      sessionStorage.setItem('sahanya_acked_order_alerts', serialized);
      localStorage.setItem('sahanya_acked_order_alerts', serialized);
    } catch {}
  };
  const [heldBillsCount, setHeldBillsCount] = useState<number>(() => loadHeldBills(initialStorePhone()).length);
  const [pendingOnlineOrdersCount, setPendingOnlineOrdersCount] = useState<number>(
    () =>
      loadOnlineOrders(initialStorePhone()).filter(
        (o) => o && o.status === 'pending' && !isOrderHandledLocally(o.id)
      ).length
  );
  const [isBottomMenuOpen, setIsBottomMenuOpen] = useState(false);
  const [isTabOpenedFromMenu, setIsTabOpenedFromMenu] = useState(false);
  const tabOpenedFromMenuRef = useRef<boolean>(false);
  const modalOpenedFromMenuRef = useRef<boolean>(false);

  const prevTabRef = useRef<'pos' | 'stock' | 'history' | 'barcode'>('pos');
  const isTabBackRef = useRef<boolean>(false);

  const markOpenedFromMenu = (kind: 'tab' | 'modal') => {
    if (kind === 'tab') {
      tabOpenedFromMenuRef.current = true;
      setIsTabOpenedFromMenu(true);
      modalOpenedFromMenuRef.current = false;
    } else {
      modalOpenedFromMenuRef.current = true;
    }
  };

  const clearTabOpenedFromMenu = () => {
    tabOpenedFromMenuRef.current = false;
    setIsTabOpenedFromMenu(false);
  };

  const clearModalOpenedFromMenu = () => {
    modalOpenedFromMenuRef.current = false;
  };

  const handleReturnFromTabToMenuOrPos = () => {
    clearTabBackHandlers();
    isTabBackRef.current = true;
    setActiveTab('pos');
    if (tabOpenedFromMenuRef.current) {
      clearTabOpenedFromMenu();
      setIsBottomMenuOpen(true);
    }
  };

  const handleBackToPosFromMenu = () => {
    clearTabBackHandlers();
    clearTabOpenedFromMenu();
    clearModalOpenedFromMenu();
    isTabBackRef.current = true;
    setIsBottomMenuOpen(false);
    setActiveTab('pos');
  };

  const closeModalMenuAware = (closeModalFn: () => void) => {
    closeModalFn();
    if (modalOpenedFromMenuRef.current) {
      clearModalOpenedFromMenu();
      setIsBottomMenuOpen(true);
    }
  };

  // Sync document title, PWA manifest, favicon, and Apple touch icon dynamically per store (or OD MART Master)
  useEffect(() => {
    if (isStandaloneOnlineStore) {
      document.title = 'Online Store - භාණ්ඩ මිලදී ගන්න';
      const manifestLinks = document.querySelectorAll('link[rel="manifest"]');
      manifestLinks.forEach((link) => {
        link.setAttribute('href', '/online-manifest.webmanifest');
      });
      return;
    }

    const cleanP = cleanPhoneDigits(activeStorePhone) || MASTER_DEVELOPER_PHONE;
    const isMaster = isMasterStore(cleanP);
    const brandName = isMaster
      ? 'OD MART'
      : (storeSettings?.storeNameSinhala && storeSettings.storeNameSinhala !== 'මගේ වෙළඳසැල'
          ? storeSettings.storeNameSinhala
          : '') ||
        (storeSettings?.storeName && storeSettings.storeName !== 'මගේ වෙළඳසැල'
          ? storeSettings.storeName
          : '') ||
        cleanP;
    const shortName = brandName.length > 12 ? brandName.slice(0, 12).trim() : brandName;

    // Lightweight version tag so browser notices store name or logo updates immediately
    const rawKey = `${brandName}:${(storeSettings?.logoUrl || '').slice(0, 80)}`;
    let hash = 0;
    for (let i = 0; i < rawKey.length; i++) {
      hash = (hash * 31 + rawKey.charCodeAt(i)) | 0;
    }
    const vTag = Math.abs(hash).toString(36);

    document.title = brandName;

    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', shortName);

    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', brandName);

    const manifestHref = isMaster
      ? `/api/pwa/manifest.webmanifest?store=${MASTER_DEVELOPER_PHONE}&v=odmart1`
      : `/api/pwa/manifest.webmanifest?store=${encodeURIComponent(cleanP)}&name=${encodeURIComponent(brandName)}&v=${vTag}`;
    const manifestLinks = document.querySelectorAll('link[rel="manifest"]');
    if (manifestLinks.length > 0) {
      manifestLinks.forEach((link) => {
        link.setAttribute('href', manifestHref);
      });
    } else {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = manifestHref;
      document.head.appendChild(link);
    }

    const iconHref = isMaster
      ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
      : storeSettings?.logoUrl || `/api/pwa/icon/${encodeURIComponent(cleanP)}?size=192&v=${vTag}`;
    const touchHref = isMaster
      ? '/apple-touch-icon.png'
      : storeSettings?.logoUrl || `/api/pwa/icon/${encodeURIComponent(cleanP)}?size=512&v=${vTag}`;

    const iconLink = document.querySelector('link[rel="icon"]');
    if (iconLink) iconLink.setAttribute('href', iconHref);

    const appleIconLink = document.querySelector('link[rel="apple-touch-icon"]');
    if (appleIconLink) appleIconLink.setAttribute('href', touchHref);
  }, [
    isStandaloneOnlineStore,
    activeStorePhone,
    storeSettings?.storeName,
    storeSettings?.storeNameSinhala,
    storeSettings?.logoUrl,
  ]);

  // Initialize mobile/browser hardware back button listener
  useEffect(() => {
    return initBackNavigation(() => {
      // If stack is empty and user isn't on POS, navigate back to Menu (if opened from Menu) or POS
      setActiveTab((curr) => {
        if (curr !== 'pos') {
          isTabBackRef.current = true;
          if (tabOpenedFromMenuRef.current) {
            clearTabOpenedFromMenu();
            setIsBottomMenuOpen(true);
          }
          return 'pos';
        }
        return curr;
      });
    });
  }, []);

  // Track tab changes so pressing Back returns to Menu (if opened from Menu) or previous tab
  useEffect(() => {
    const prevTab = prevTabRef.current;
    if (activeTab !== prevTab) {
      if (isTabBackRef.current) {
        isTabBackRef.current = false;
      } else {
        pushBackHandler(
          `tab-nav-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          () => {
            isTabBackRef.current = true;
            if (tabOpenedFromMenuRef.current) {
              clearTabOpenedFromMenu();
              setActiveTab('pos');
              setIsBottomMenuOpen(true);
            } else {
              setActiveTab(prevTab);
            }
          },
          true
        );
      }
      prevTabRef.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    const syncHeldCount = () => {
      setHeldBillsCount(loadHeldBills(activeStorePhone).length);
    };
    const syncOnlineOrdersCount = () => {
      if (isOfflineStandalone) {
        setPendingOnlineOrdersCount(0);
        setIncomingOnlineOrderAlert(null);
        return;
      }
      const orders = loadOnlineOrders(activeStorePhone);
      orders.forEach((o) => {
        if (o && o.id && o.status !== 'pending') {
          markOrderHandledLocally(o.id);
          markOrderAlertAcknowledged(o.id);
        }
      });
      const pendingOrders = orders.filter(
        (o) => o && o.status === 'pending' && !isOrderHandledLocally(o.id)
      );
      setPendingOnlineOrdersCount(pendingOrders.length);
      setIncomingOnlineOrderAlert((curr) => {
        if (curr) {
          const stillPending = pendingOrders.find((o) => o.id === curr.id);
          if (!stillPending) return null;
          return stillPending;
        }
        const firstUnacked = pendingOrders.find((o) => !acknowledgedOrderAlertIdsRef.current.has(o.id));
        return firstUnacked || null;
      });
    };
    const handleNewOnlineOrderArrived = (e: Event) => {
      if (isOfflineStandalone) return;
      const detail = (e as CustomEvent).detail;
      const targetPhone = detail?.phone;
      if (targetPhone && getEffectiveStorePhone(targetPhone) !== getEffectiveStorePhone(activeStorePhone)) {
        return;
      }
      const orders = loadOnlineOrders(activeStorePhone);
      orders.forEach((o) => {
        if (o && o.id && o.status !== 'pending') {
          markOrderHandledLocally(o.id);
          markOrderAlertAcknowledged(o.id);
        }
      });
      const pendingOrders = orders.filter(
        (o) => o && o.status === 'pending' && !isOrderHandledLocally(o.id)
      );
      setPendingOnlineOrdersCount(pendingOrders.length);
      const candidateId: string | undefined = detail?.order?.id;
      const newestOrder: OnlineOrder | undefined = candidateId
        ? pendingOrders.find((o) => o.id === candidateId)
        : pendingOrders[0];
      if (
        newestOrder &&
        newestOrder.status === 'pending' &&
        !isOrderHandledLocally(newestOrder.id) &&
        !acknowledgedOrderAlertIdsRef.current.has(newestOrder.id)
      ) {
        setIncomingOnlineOrderAlert(newestOrder);
        try {
          playScanBeep('success');
        } catch {}
      }
    };
    const handleFocusRefresh = () => {
      if (isOfflineStandalone) return;
      syncOnlineOrdersCount();
      flushPendingOrderStatusUpdates(activeStorePhone).catch(() => {});
      pollLatestOnlineOrdersFromServer(activeStorePhone).catch(() => {});
    };
    syncHeldCount();
    syncOnlineOrdersCount();
    const handleHeldUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && typeof detail.count === 'number') {
        setHeldBillsCount(detail.count);
      } else {
        syncHeldCount();
      }
    };
    window.addEventListener('sahanya_held_bills_updated', handleHeldUpdate);
    window.addEventListener('sahanya_store_phone_changed', syncHeldCount);
    window.addEventListener('sahanya_data_synced', syncHeldCount);
    if (!isOfflineStandalone) {
      window.addEventListener('sahanya_online_orders_updated', syncOnlineOrdersCount);
      window.addEventListener('sahanya_new_online_order_arrived', handleNewOnlineOrderArrived);
      window.addEventListener('sahanya_store_phone_changed', syncOnlineOrdersCount);
      window.addEventListener('sahanya_data_synced', syncOnlineOrdersCount);
      window.addEventListener('storage', syncOnlineOrdersCount);
      window.addEventListener('focus', handleFocusRefresh);
    }
    return () => {
      window.removeEventListener('sahanya_held_bills_updated', handleHeldUpdate);
      window.removeEventListener('sahanya_store_phone_changed', syncHeldCount);
      window.removeEventListener('sahanya_data_synced', syncHeldCount);
      if (!isOfflineStandalone) {
        window.removeEventListener('sahanya_online_orders_updated', syncOnlineOrdersCount);
        window.removeEventListener('sahanya_new_online_order_arrived', handleNewOnlineOrderArrived);
        window.removeEventListener('sahanya_store_phone_changed', syncOnlineOrdersCount);
        window.removeEventListener('sahanya_data_synced', syncOnlineOrdersCount);
        window.removeEventListener('storage', syncOnlineOrdersCount);
        window.removeEventListener('focus', handleFocusRefresh);
      }
    };
  }, [activeStorePhone]);
  
  // URL check for ?store=077... (from QR code or copied share link)
  const [expectedStorePhone, setExpectedStorePhone] = useState<string | undefined>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const storeParam = urlParams.get('store');
      return cleanPhoneDigits(storeParam) || undefined;
    } catch {
      return undefined;
    }
  });

  const [expectedStoreName] = useState<string | undefined>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const nameParam = urlParams.get('storeName');
      return nameParam ? nameParam.trim() : undefined;
    } catch {
      return undefined;
    }
  });

  const [expectedStorePassword, setExpectedStorePassword] = useState<string | undefined>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const pwdParam = urlParams.get('pwd') || urlParams.get('password') || urlParams.get('pass');
      return pwdParam ? String(pwdParam).trim() : undefined;
    } catch {
      return undefined;
    }
  });

  const [storeModalInitialMode, setStoreModalInitialMode] = useState<'login' | 'register' | 'install_first'>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const storeParam = cleanPhoneDigits(urlParams.get('store'));
      if (!storeParam && (urlParams.get('register') === '1' || urlParams.get('install') === '1')) {
        return 'install_first';
      }
    } catch {}
    return 'login';
  });

  const [isStorePhoneLoginOpen, setIsStorePhoneLoginOpen] = useState<boolean>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const storeParam = urlParams.get('store');
      const cleanUrl = cleanPhoneDigits(storeParam);
      if (cleanUrl) return true; // Arrived via share link/QR -> must confirm phone number to enter database
      if (urlParams.get('register') === '1' || urlParams.get('install') === '1') return true;
      return !hasExplicitStorePhone();
    } catch {
      return false;
    }
  });

  const [canDismissStoreLogin, setCanDismissStoreLogin] = useState<boolean>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const storeParam = urlParams.get('store');
      if (cleanPhoneDigits(storeParam)) return false;
      return hasExplicitStorePhone();
    } catch {
      return true;
    }
  });

  // Security session states
  const [isAppUnlocked, setIsAppUnlocked] = useState<boolean>(() => isSessionUnlocked());
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(() => isAdminSessionUnlocked());
  const [adminPinPrompt, setAdminPinPrompt] = useState<{
    targetName: string;
    mode: 'phone_password' | 'fixed_8888';
    action: () => void;
  } | null>(null);

  const currentUser = getCurrentUser();
  const isMasterAdminAccount =
    cleanPhoneDigits(activeStorePhone) === MASTER_DEVELOPER_PHONE ||
    cleanPhoneDigits(currentUser?.phone) === MASTER_DEVELOPER_PHONE ||
    (currentUser?.name || '').toLowerCase() === 'od mart (master admin)' ||
    (currentUser?.name || '').toLowerCase().includes('od mart');

  const isDeveloperPreview =
    typeof window !== 'undefined' &&
    (window.location.origin.includes('://ais-dev-') ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');
  const canShareAppOnLogin = isMasterAdminAccount || isDeveloperPreview;

  const lowStockCount = items.filter((i) => i.stockQuantity <= i.minStockAlert).length;

  const handleLockApp = () => {
    lockApp();
    clearTabOpenedFromMenu();
    clearModalOpenedFromMenu();
    setIsBottomMenuOpen(false);
    setIsAppUnlocked(false);
    setIsAdminUnlocked(false);
    setIsSettingsOpen(false);
    setIsShareOpen(false);
    setIsShareAppOpen(false);
    setIsBackupOpen(false);
    setAdminPinPrompt(null);
  };

  // Register back handlers for all app-level modals so Back button returns to Menu (if opened from Menu) or closes modal
  useEffect(() => {
    if (isSettingsOpen) pushBackHandler('modal-settings', () => closeModalMenuAware(() => handleCloseSettings(false)));
    else removeBackHandler('modal-settings');
  }, [isSettingsOpen]);

  useEffect(() => {
    if (isShareOpen) pushBackHandler('modal-share', () => closeModalMenuAware(() => handleCloseShare()));
    else removeBackHandler('modal-share');
  }, [isShareOpen]);

  useEffect(() => {
    if (isShareAppOpen) pushBackHandler('modal-share-app', () => closeModalMenuAware(() => setIsShareAppOpen(false)));
    else removeBackHandler('modal-share-app');
  }, [isShareAppOpen]);

  useEffect(() => {
    if (isBackupOpen) pushBackHandler('modal-backup', () => closeModalMenuAware(() => setIsBackupOpen(false)));
    else removeBackHandler('modal-backup');
  }, [isBackupOpen]);

  useEffect(() => {
    if (isEmployeesOpen) pushBackHandler('modal-employees', () => closeModalMenuAware(() => setIsEmployeesOpen(false)));
    else removeBackHandler('modal-employees');
  }, [isEmployeesOpen]);

  useEffect(() => {
    if (isSuppliersOpen) pushBackHandler('modal-suppliers', () => closeModalMenuAware(() => setIsSuppliersOpen(false)));
    else removeBackHandler('modal-suppliers');
  }, [isSuppliersOpen]);

  useEffect(() => {
    if (isExpensesOpen) pushBackHandler('modal-expenses', () => closeModalMenuAware(() => setIsExpensesOpen(false)));
    else removeBackHandler('modal-expenses');
  }, [isExpensesOpen]);

  useEffect(() => {
    if (isIncomeTaxOpen) pushBackHandler('modal-income-tax', () => closeModalMenuAware(() => setIsIncomeTaxOpen(false)));
    else removeBackHandler('modal-income-tax');
  }, [isIncomeTaxOpen]);

  useEffect(() => {
    if (isBankTransactionsOpen) pushBackHandler('modal-bank', () => closeModalMenuAware(() => setIsBankTransactionsOpen(false)));
    else removeBackHandler('modal-bank');
  }, [isBankTransactionsOpen]);

  useEffect(() => {
    if (isMasterDirectoryOpen) pushBackHandler('modal-master-dir', () => setIsMasterDirectoryOpen(false));
    else removeBackHandler('modal-master-dir');
  }, [isMasterDirectoryOpen]);

  useEffect(() => {
    if (isMasterExtraServicesOpen) {
      pushBackHandler('modal-master-extra-services', () =>
        closeModalMenuAware(() => setIsMasterExtraServicesOpen(false))
      );
    } else {
      removeBackHandler('modal-master-extra-services');
    }
  }, [isMasterExtraServicesOpen]);

  useEffect(() => {
    if (isOnlineStoreOpen) pushBackHandler('modal-online-store', () => closeModalMenuAware(() => setIsOnlineStoreOpen(false)));
    else removeBackHandler('modal-online-store');
  }, [isOnlineStoreOpen]);

  useEffect(() => {
    if (isOnlineOrdersOpen) {
      pushBackHandler('modal-online-orders', () =>
        closeModalMenuAware(() => {
          setIsOnlineOrdersOpen(false);
          setInitialPrintOrderId(null);
        })
      );
    } else {
      removeBackHandler('modal-online-orders');
    }
  }, [isOnlineOrdersOpen]);

  useEffect(() => {
    if (isDeliveryRatesOpen) {
      pushBackHandler('modal-delivery-rates', () =>
        closeModalMenuAware(() => setIsDeliveryRatesOpen(false))
      );
    } else {
      removeBackHandler('modal-delivery-rates');
    }
  }, [isDeliveryRatesOpen]);

  useEffect(() => {
    if (adminPinPrompt) pushBackHandler('modal-admin-pin', () => setAdminPinPrompt(null));
    else removeBackHandler('modal-admin-pin');
  }, [adminPinPrompt]);

  useEffect(() => {
    if (isStorePhoneLoginOpen && canDismissStoreLogin) {
      pushBackHandler('modal-store-login', () => setIsStorePhoneLoginOpen(false));
    } else {
      removeBackHandler('modal-store-login');
    }
  }, [isStorePhoneLoginOpen, canDismissStoreLogin]);

  // Sync state from storage periodically or on window focus (strictly locked to activeStorePhoneRef!)
  const refreshAllData = (phoneOverride?: string) => {
    const currentActive = getEffectiveStorePhone(activeStorePhoneRef.current || getActiveStorePhone());
    const targetPhone = phoneOverride ? getEffectiveStorePhone(phoneOverride) : currentActive;
    // Never let a stale async fetch from a previous store overwrite the currently active store's React state
    if (targetPhone !== currentActive) return;
    setItems(loadItems(targetPhone));
    setBills(loadBills(targetPhone));
    setStoreSettings(loadStoreSettings(targetPhone));
  };

  useEffect(() => {
    if (isStandaloneOnlineStore) return;
    let cancelled = false;
    const effectPhone = getEffectiveStorePhone(activeStorePhone);
    activeStorePhoneRef.current = effectPhone;

    // Immediately reload isolated store state whenever activeStorePhone changes
    setItems(loadItems(effectPhone));
    setBills(loadBills(effectPhone));
    setStoreSettings(loadStoreSettings(effectPhone));

    // Run background storage recovery and cleanup non-blockingly so app startup is instant
    const bgTimer = setTimeout(() => {
      if (cancelled) return;
      try {
        purgeAllTestBillsAndItems(effectPhone);
      } catch {}

      try {
        const { recoveredCount, allBills } = scanAndRecoverAllLocalBills(effectPhone);
        if (!cancelled && activeStorePhoneRef.current === effectPhone && allBills.length > 0) {
          setBills(allBills);
          if (!isOfflineStandalone) {
            pushLocalBillsToServer(allBills, effectPhone).catch(() => {});
          }
        }
      } catch {}
    }, 250);

    // 2. Instantly fetch authoritative server database & sync when online (skipped in 100% offline standalone mode)
    const isOnlineNow = !isOfflineStandalone && (typeof navigator === 'undefined' || navigator.onLine);
    if (isOnlineNow) {
      flushPendingStoreRegistrations().catch(() => {});
      flushPendingPasswordSyncs().catch(() => {});

      fetchAndApplyServerDatabase(effectPhone)
        .then((ok) => {
          if (!cancelled && ok) refreshAllData(effectPhone);
        })
        .catch(() => {})
        .finally(() => {
          if (cancelled) return;
          syncWithServer(effectPhone)
            .then((res) => {
              if (!cancelled && res.success) {
                refreshAllData(effectPhone);
              }
            })
            .catch(() => {});
        });
    }

    // Establish real-time live SSE connection across all devices with this store phone
    let disconnectSSE = isOnlineNow ? connectRealtimeSync(effectPhone) : () => {};

    // Start Daily 19:00 Sri Lanka Time Auto-Backup Scheduler Heartbeat
    const stopBackupScheduler = startAutoBackupScheduler();

    const handleWakeUp = () => {
      if (cancelled) return;
      const p = getEffectiveStorePhone(activeStorePhoneRef.current || effectPhone);
      if (p !== effectPhone) return;
      refreshAllData(p);
      if (typeof navigator === 'undefined' || navigator.onLine) {
        pollLatestBillsFromServer(p).catch(() => {});
        if (!isOfflineStandalone) {
          pollLatestOnlineOrdersFromServer(p).catch(() => {});
        }
        fetchAndApplyServerDatabase(p)
          .then((ok) => {
            if (!cancelled && ok) refreshAllData(p);
          })
          .catch(() => {});
      }
    };
    const handleBackOnline = () => {
      if (cancelled) return;
      const p = getEffectiveStorePhone(activeStorePhoneRef.current || effectPhone);
      if (p !== effectPhone) return;
      flushPendingStoreRegistrations().catch(() => {});
      flushPendingPasswordSyncs().catch(() => {});
      if (!isOfflineStandalone) {
        flushPendingOrderStatusUpdates(p).catch(() => {});
      }
      if (disconnectSSE) disconnectSSE();
      disconnectSSE = connectRealtimeSync(p);
      syncWithServer(p)
        .then((res) => {
          if (!cancelled && res.success) refreshAllData(p);
        })
        .catch(() => {});
      if (!isOfflineStandalone) {
        pollLatestOnlineOrdersFromServer(p).catch(() => {});
      }
    };
    window.addEventListener('focus', handleWakeUp);
    window.addEventListener('online', handleBackOnline);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleWakeUp();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let syncDebounceTimer: any = null;
    const handleDataSyncedEvent = (e: any) => {
      if (cancelled) return;
      const syncedPhone = e.detail?.phone;
      if (syncedPhone && getEffectiveStorePhone(syncedPhone) !== effectPhone) {
        return;
      }
      if (getEffectiveStorePhone(activeStorePhoneRef.current) !== effectPhone) {
        return;
      }
      if (e.detail?.bills && Array.isArray(e.detail.bills)) {
        setBills(e.detail.bills);
      }
      if (e.detail?.items && Array.isArray(e.detail.items)) {
        setItems(e.detail.items.filter((it: any) => isItemBelongingToStore(it, effectPhone)));
      }
      if (e.detail?.settings) {
        setStoreSettings(e.detail.settings);
      } else {
        setStoreSettings(loadStoreSettings(effectPhone));
      }
      if (e.detail?.immediate) {
        return;
      }
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      syncDebounceTimer = setTimeout(() => {
        if (!cancelled) refreshAllData(effectPhone);
      }, 50);
    };
    window.addEventListener('sahanya_data_synced', handleDataSyncedEvent);

    const handlePhoneChanged = (e: any) => {
      if (cancelled) return;
      const p = getEffectiveStorePhone(e.detail?.phone || getActiveStorePhone());
      activeStorePhoneRef.current = p;
      setActiveStorePhoneState(p);
      setItems(loadItems(p));
      setBills(loadBills(p));
      setStoreSettings(loadStoreSettings(p));
    };
    window.addEventListener('sahanya_store_phone_changed', handlePhoneChanged);

    const handleLockedEvent = () => {
      setIsAppUnlocked(false);
      setIsAdminUnlocked(false);
    };
    window.addEventListener('sahanya_app_locked', handleLockedEvent);

    const handleOpenForgotEvent = () => {
      setIsStorePhoneLoginOpen(true);
      setCanDismissStoreLogin(true);
    };
    window.addEventListener('sahanya_open_forgot_password', handleOpenForgotEvent);

    return () => {
      cancelled = true;
      clearTimeout(bgTimer);
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      stopBackupScheduler();
      if (disconnectSSE) disconnectSSE();
      window.removeEventListener('focus', handleWakeUp);
      window.removeEventListener('online', handleBackOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('sahanya_data_synced', handleDataSyncedEvent);
      window.removeEventListener('sahanya_store_phone_changed', handlePhoneChanged);
      window.removeEventListener('sahanya_app_locked', handleLockedEvent);
      window.removeEventListener('sahanya_open_forgot_password', handleOpenForgotEvent);
    };
  }, [activeStorePhone]);

  const handleStorePhoneSuccess = (phone: string, isAdmin: boolean = false) => {
    const cleanTarget = getEffectiveStorePhone(phone);
    activeStorePhoneRef.current = cleanTarget;
    setActiveStorePhone(cleanTarget);
    setActiveStorePhoneState(cleanTarget);
    setActiveTab('pos');
    clearTabOpenedFromMenu();
    clearModalOpenedFromMenu();
    setIsBottomMenuOpen(false);
    setIsStorePhoneLoginOpen(false);
    setIsAppUnlocked(true);
    if (isAdmin) {
      setIsAdminUnlocked(true);
    }
    refreshAllData(cleanTarget);
    queueMicrotask(() => {
      try {
        purgeAllTestBillsAndItems(cleanTarget);
      } catch {}
    });
  };

  const handleOpenStorePhoneModal = () => {
    setStoreModalInitialMode('login');
    setExpectedStorePhone(undefined);
    setExpectedStorePassword(undefined);
    setCanDismissStoreLogin(true);
    setIsStorePhoneLoginOpen(true);
  };

  const handleDismissStorePhoneModal = () => {
    if (canDismissStoreLogin) {
      setIsStorePhoneLoginOpen(false);
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('register') || url.searchParams.has('install')) {
          url.searchParams.delete('register');
          url.searchParams.delete('install');
          window.history.replaceState({}, document.title, url.pathname + url.search);
        }
      } catch {}
    }
  };

  // Helper to prompt for the password of the active store login phone
  const promptPhonePassword = (targetName: string, action: () => void) => {
    setAdminPinPrompt({
      targetName,
      mode: 'phone_password',
      action,
    });
  };

  // Helper to prompt strictly for the 8888 system password (Data Transfer & System Settings)
  const promptFixed8888 = (targetName: string, action: () => void) => {
    setAdminPinPrompt({
      targetName,
      mode: 'fixed_8888',
      action,
    });
  };

  // 1. Stock Management (තොග බැලීම) - directly open without password prompt
  const handleOpenStock = (fromMenu: boolean = false) => {
    if (!fromMenu) clearTabOpenedFromMenu();
    setActiveTab('stock');
  };

  // 2. Sales Bills / Invoices (විකුණුම් බිල්පත් බැලීම) - directly open without password prompt
  const handleOpenHistory = (fromMenu: boolean = false) => {
    if (!fromMenu) clearTabOpenedFromMenu();
    const activePhone = activeStorePhone || getActiveStorePhone();
    setBills((prev) => {
      const stored = loadBills(activePhone);
      const map = new Map<string, Bill>();
      stored.forEach((b) => {
        if (b && b.id) map.set(b.id, b);
      });
      prev.forEach((b) => {
        if (b && b.id && !map.has(b.id)) map.set(b.id, b);
      });
      return Array.from(map.values());
    });
    setActiveTab('history');
    fetchAndApplyServerDatabase(activePhone)
      .then(() => {
        setBills((prev) => {
          const stored = loadBills(activePhone);
          const map = new Map<string, Bill>();
          stored.forEach((b) => {
            if (b && b.id) map.set(b.id, b);
          });
          prev.forEach((b) => {
            if (b && b.id && !map.has(b.id)) map.set(b.id, b);
          });
          return Array.from(map.values());
        });
      })
      .catch(() => {});
  };

  // 3. Suppliers (තොග සපයන ආයතන / සැපයුම්කරුවන්) - requires username + password
  const handleOpenSuppliers = () => {
    clearModalOpenedFromMenu();
    promptPhonePassword('සැපයුම්කරුවන් (Suppliers)', () => {
      setIsSuppliersOpen(true);
    });
  };

  // Bank Transactions (බැංකු ගනුදෙනු) - requires username + password
  const handleOpenBankTransactions = () => {
    clearModalOpenedFromMenu();
    promptPhonePassword('බැංකු ගනුදෙනු (Bank Transactions)', () => {
      setIsBankTransactionsOpen(true);
    });
  };

  // 4. Backup & Restore (දත්ත උපස්ථ) - directly open without password prompt
  const handleOpenBackup = () => {
    setIsBackupOpen(true);
  };

  // 5. Employees & Admin (සේවකයින් හා ප්‍රධාන පරිපාලක) - directly open without password prompt
  const handleOpenEmployees = () => {
    setIsEmployeesOpen(true);
  };

  // 6. System Settings (පද්ධති සැකසුම්) - strictly requires admin password (admin murapadaya thiyanna)
  const handleOpenSettings = () => {
    clearModalOpenedFromMenu();
    promptFixed8888('පද්ධති සැකසුම් (Settings)', () => {
      setIsSettingsOpen(true);
    });
  };

  // 7. Data Transfer & QR (දත්ත හුවමාරුව) - Admin account only
  const handleOpenShare = () => {
    setIsShareOpen(true);
  };

  const handleCloseSettings = (lockSystem?: boolean) => {
    setIsSettingsOpen(false);
    setIsAdminUnlocked(false);
    // Only lock app if user explicitly requested system lock
    if (lockSystem === true) {
      handleLockApp();
    }
  };

  const handleCloseShare = () => {
    setIsShareOpen(false);
    setIsAdminUnlocked(false);
  };

  // Global cross-tab hardware barcode scanner listener
  useEffect(() => {
    if (!isAppUnlocked) return;
    let scanBuffer = '';
    let lastKeyTime = Date.now();
    let charTimes: number[] = [];

    const handleAppLevelScan = (e: KeyboardEvent) => {
      if (activeTab === 'pos' || activeTab === 'stock') return;

      const target = e.target as HTMLElement | null;
      if (target?.id === 'stock-barcode-input' || target?.id === 'batch-restock-input') {
        return;
      }

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      if (timeDiff > 260) {
        scanBuffer = '';
        charTimes = [];
      }

      if (e.key === 'Enter') {
        const trimmed = scanBuffer.trim();
        const avgInterval = charTimes.length > 1
          ? (charTimes[charTimes.length - 1] - charTimes[0]) / (charTimes.length - 1)
          : 999;
        const isRapidScan = charTimes.length >= 3 && avgInterval < 85;

        if (trimmed.length >= 1 && isRapidScan) {
          e.preventDefault();
          e.stopPropagation();
          setActiveTab('pos');
          setPendingScanCode(trimmed);
          scanBuffer = '';
          charTimes = [];
          return;
        }
        scanBuffer = '';
        charTimes = [];
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        scanBuffer += e.key;
        charTimes.push(now);
      }
    };

    window.addEventListener('keydown', handleAppLevelScan, { capture: true });
    return () => window.removeEventListener('keydown', handleAppLevelScan, { capture: true });
  }, [activeTab, isAppUnlocked]);

  // Keyboard shortcut helpers
  useEffect(() => {
    if (!isAppUnlocked) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl + L or Alt + L to lock screen
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleLockApp();
        return;
      }

      if (e.key === 'F1') {
        if (activeTab !== 'pos') {
          e.preventDefault();
          clearTabOpenedFromMenu();
          setActiveTab('pos');
        }
      } else if (e.key === 'F2') {
        e.preventDefault();
        handleOpenStock(false);
      } else if (e.key === 'F3') {
        e.preventDefault();
        handleOpenHistory(false);
      } else if (e.key === 'F4') {
        e.preventDefault();
        clearTabOpenedFromMenu();
        setActiveTab('barcode');
      } else if (e.key === 'F5') {
        // If Ctrl, Alt, or Meta is pressed (e.g. Ctrl + F5 for browser refresh), do NOT show backup modal!
        if (e.ctrlKey || e.metaKey || e.altKey) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        clearModalOpenedFromMenu();
        handleOpenBackup();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [activeTab, isAppUnlocked]);

  // Standalone Online Store PWA App (bypasses POS LockScreen & store login completely; disabled in offline standalone apps)
  if (!isOfflineStandalone && isStandaloneOnlineStore) {
    return <OnlineStoreView isStandalone={true} />;
  }

  // If app is locked, render ONLY the secure LockScreen
  if (!isAppUnlocked) {
    return (
      <>
        <LockScreen
          storeSettings={storeSettings}
          onUnlocked={(isAdmin) => {
            const latestPhone = getEffectiveStorePhone(getActiveStorePhone());
            activeStorePhoneRef.current = latestPhone;
            if (latestPhone && latestPhone !== activeStorePhone) {
              setActiveStorePhoneState(latestPhone);
              setActiveTab('pos');
              clearTabOpenedFromMenu();
              clearModalOpenedFromMenu();
            }
            refreshAllData(latestPhone);
            if (!isOfflineStandalone) {
              pollLatestOnlineOrdersFromServer(latestPhone).catch(() => {});
            }
            setIsAppUnlocked(true);
            if (isAdmin) {
              setIsAdminUnlocked(true);
            }
          }}
          onForgotPassword={() => {
            setStoreModalInitialMode('login');
            setExpectedStorePhone(undefined);
            setExpectedStorePassword(undefined);
            setCanDismissStoreLogin(true);
            setIsStorePhoneLoginOpen(true);
          }}
          onSwitchStorePhone={() => {
            setStoreModalInitialMode('login');
            setExpectedStorePhone(undefined);
            setExpectedStorePassword(undefined);
            setCanDismissStoreLogin(true);
            setIsStorePhoneLoginOpen(true);
          }}
          onRegisterNewStore={() => {
            setStoreModalInitialMode('register');
            setExpectedStorePhone(undefined);
            setExpectedStorePassword(undefined);
            setCanDismissStoreLogin(true);
            setIsStorePhoneLoginOpen(true);
          }}
          onShareApp={canShareAppOnLogin ? () => setIsShareAppOpen(true) : undefined}
          onOpenOnlineStore={isOfflineStandalone ? undefined : () => setIsOnlineStoreOpen(true)}
        />
        {/* Phone-Partitioned Database Login Modal */}
        <StorePhoneLoginModal
          isOpen={isStorePhoneLoginOpen}
          expectedPhone={expectedStorePhone}
          expectedStoreName={expectedStoreName}
          expectedPassword={expectedStorePassword}
          initialMode={storeModalInitialMode}
          canDismiss={canDismissStoreLogin}
          onSuccess={handleStorePhoneSuccess}
          onClose={handleDismissStorePhoneModal}
          onShareApp={canShareAppOnLogin ? () => setIsShareAppOpen(true) : undefined}
        />
        <ShareAppInstallModal
          isOpen={isShareAppOpen}
          onClose={() => setIsShareAppOpen(false)}
          activeStorePhone={activeStorePhone}
          storeSettings={storeSettings}
        />
        {!isOfflineStandalone && isOnlineStoreOpen && (
          <OnlineStoreView
            isOpen={isOnlineStoreOpen}
            onClose={() => setIsOnlineStoreOpen(false)}
            isStandalone={false}
            canManageStore={false}
            activeStorePhone={activeStorePhone}
            storeSettings={storeSettings}
            onUpdateStoreSettings={(updated) => setStoreSettings(updated)}
            onOpenShopLogin={() => {
              setIsOnlineStoreOpen(false);
              setStoreModalInitialMode('login');
              setExpectedStorePhone(undefined);
              setExpectedStorePassword(undefined);
              setCanDismissStoreLogin(true);
              setIsStorePhoneLoginOpen(true);
            }}
          />
        )}
        <SinhalaKeyboard
          isOpen={isSinhalaKeyboardOpen}
          onOpen={() => setIsSinhalaKeyboardOpen(true)}
          onClose={() => setIsSinhalaKeyboardOpen(false)}
          showFloatingTrigger={false}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Top App Bar (Branding & Store Info) */}
      <Navbar
        activeTab={activeTab}
        storeSettings={storeSettings}
        bills={bills}
        items={items}
        onLock={handleLockApp}
        activeStorePhone={activeStorePhone}
        onOpenStorePhone={handleOpenStorePhoneModal}
        onOpenEmployees={() => {
          clearModalOpenedFromMenu();
          handleOpenEmployees();
        }}
        onOpenSuppliers={handleOpenSuppliers}
        onOpenExpenses={() => {
          clearModalOpenedFromMenu();
          setIsExpensesOpen(true);
        }}
        onOpenBankTransactions={handleOpenBankTransactions}
        isPosModel2Active={isPosModel2Active}
        onTogglePosModel={handleTogglePosModel}
        onOpenShareApp={
          isMasterAdminAccount
            ? () => {
                clearModalOpenedFromMenu();
                setIsShareAppOpen(true);
              }
            : undefined
        }
        onOpenOnlineStore={
          isOfflineStandalone
            ? undefined
            : () => {
                clearModalOpenedFromMenu();
                setIsOnlineStoreOpen(true);
              }
        }
        onOpenOnlineOrders={
          isOfflineStandalone
            ? undefined
            : () => {
                clearModalOpenedFromMenu();
                setIsOnlineOrdersOpen(true);
              }
        }
        pendingOnlineOrdersCount={isOfflineStandalone ? 0 : pendingOnlineOrdersCount}
        onBackToPos={handleReturnFromTabToMenuOrPos}
        backLabel={isTabOpenedFromMenu ? 'ආපසු Menu' : undefined}
        heldBillsCount={heldBillsCount}
        onOpenAddItemsToBill={
          isPosModel2Active
            ? undefined
            : () => {
                if (activeTab === 'pos') {
                  window.dispatchEvent(
                    new CustomEvent('sahanya_pos_open_add_items', {
                      detail: { forceOpen: false },
                    })
                  );
                } else {
                  clearTabOpenedFromMenu();
                  setActiveTab('pos');
                  requestAnimationFrame(() => {
                    window.dispatchEvent(
                      new CustomEvent('sahanya_pos_open_add_items', {
                        detail: { forceOpen: true },
                      })
                    );
                  });
                }
              }
        }
        onNextBill={() => {
          clearTabOpenedFromMenu();
          setActiveTab('pos');
          setTimeout(() => window.dispatchEvent(new CustomEvent('sahanya_pos_next_bill')), 20);
        }}
        onOpenHeldBills={() => {
          clearTabOpenedFromMenu();
          setActiveTab('pos');
          setTimeout(() => window.dispatchEvent(new CustomEvent('sahanya_pos_open_held_bills')), 20);
        }}
        onOpenDebtSupplierPayments={() => {
          clearTabOpenedFromMenu();
          setActiveTab('pos');
          setTimeout(() => window.dispatchEvent(new CustomEvent('sahanya_pos_open_debt_supplier')), 20);
        }}
        onOpenCameraScan={() => {
          clearTabOpenedFromMenu();
          setActiveTab('pos');
          setTimeout(() => window.dispatchEvent(new CustomEvent('sahanya_pos_open_camera_scan')), 20);
        }}
        isSinhalaKeyboardOpen={isSinhalaKeyboardOpen}
        onToggleSinhalaKeyboard={() => setIsSinhalaKeyboardOpen((prev) => !prev)}
      />

      {/* Live Incoming Online Order Alert Banner (Instant notification in the registered shop; disabled in offline standalone apps) */}
      {!isOfflineStandalone && incomingOnlineOrderAlert && !isOnlineOrdersOpen && !isOnlineStoreOpen && (
        <div
          id="live-incoming-online-order-alert"
          className="no-print fixed top-16 right-3 sm:right-5 left-3 sm:left-auto z-[45] sm:w-[400px] bg-slate-900 border-2 border-orange-400 rounded-2xl shadow-2xl shadow-black/90 p-3.5 text-slate-100"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-orange-500 text-slate-950 flex items-center justify-center shrink-0 animate-bounce shadow">
                <ShoppingBag className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-extrabold text-orange-300">
                    නව Online ඇණවුමක් ලැබී ඇත!
                  </span>
                  <span className="font-mono text-[11px] font-bold text-emerald-300">
                    {incomingOnlineOrderAlert.orderNumber}
                  </span>
                </div>
                <div className="text-xs font-bold text-white truncate mt-0.5">
                  {incomingOnlineOrderAlert.customerName} ·{' '}
                  <span className="font-mono text-sky-300">
                    <Phone className="w-3 h-3 inline mr-0.5" />
                    {incomingOnlineOrderAlert.customerPhone}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-2 flex-wrap">
                  <span>භාණ්ඩ {incomingOnlineOrderAlert.items?.length || 0}</span>
                  <span>·</span>
                  <span className="font-mono font-bold text-emerald-400">
                    Rs. {formatLKR(incomingOnlineOrderAlert.totalAmount)}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Truck className="w-3 h-3" />
                    {incomingOnlineOrderAlert.fulfillmentMethod === 'pickup' ? 'Pickup' : 'Delivery'}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              id="live-order-dismiss-btn"
              onClick={() => {
                markOrderAlertAcknowledged(incomingOnlineOrderAlert.id);
                setIncomingOnlineOrderAlert(null);
              }}
              className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer shrink-0"
              title="වසන්න"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              id="live-order-open-btn"
              onClick={() => {
                clearModalOpenedFromMenu();
                markOrderAlertAcknowledged(incomingOnlineOrderAlert.id);
                setIncomingOnlineOrderAlert(null);
                setIsOnlineOrdersOpen(true);
              }}
              className="flex-1 py-2 px-3 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-extrabold shadow cursor-pointer transition-colors"
            >
              ඇණවුම බලන්න / බිල් ({pendingOnlineOrdersCount})
            </button>
            <button
              type="button"
              id="live-order-print-btn"
              onClick={() => {
                clearModalOpenedFromMenu();
                const orderId = incomingOnlineOrderAlert.id;
                markOrderAlertAcknowledged(orderId);
                setIncomingOnlineOrderAlert(null);
                setInitialPrintOrderId(orderId);
                setIsOnlineOrdersOpen(true);
              }}
              className="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>බිල Print</span>
            </button>
            <button
              type="button"
              onClick={() => {
                markOrderAlertAcknowledged(incomingOnlineOrderAlert.id);
                setIncomingOnlineOrderAlert(null);
              }}
              className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              පසුව
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 overflow-x-hidden">
        <div className={activeTab === 'pos' ? 'block h-full' : 'hidden'}>
          <POSBilling
            key={`pos-${activeStorePhone}`}
            items={items}
            setItems={setItems}
            storeSettings={storeSettings}
            bills={bills}
            setBills={setBills}
            pendingScanCode={pendingScanCode}
            onClearPendingScanCode={() => setPendingScanCode(null)}
            onViewHistory={() => handleOpenHistory(false)}
            activeStorePhone={activeStorePhone}
            isPosActive={
              activeTab === 'pos' &&
              isAppUnlocked &&
              !isStandaloneOnlineStore &&
              !isBottomMenuOpen &&
              !isSettingsOpen &&
              !isShareOpen &&
              !isShareAppOpen &&
              !isBackupOpen &&
              !isEmployeesOpen &&
              !isSuppliersOpen &&
              !isExpensesOpen &&
              !isIncomeTaxOpen &&
              !isBankTransactionsOpen &&
              !isMasterDirectoryOpen &&
              !isMasterExtraServicesOpen &&
              !isOnlineStoreOpen &&
              !isOnlineOrdersOpen &&
              !isDeliveryRatesOpen &&
              !isStorePhoneLoginOpen &&
              !adminPinPrompt
            }
          />
        </div>

        {activeTab === 'stock' && (
          <StockManagement
            key={`stock-${activeStorePhone}`}
            items={items}
            setItems={setItems}
            storeSettings={storeSettings}
            onUpdateStoreSettings={(updated) => setStoreSettings(updated)}
            onOpenSuppliers={handleOpenSuppliers}
            onOpenOnlineOrders={
              isOfflineStandalone
                ? undefined
                : () => {
                    clearModalOpenedFromMenu();
                    setIsOnlineOrdersOpen(true);
                  }
            }
            pendingOnlineOrdersCount={isOfflineStandalone ? 0 : pendingOnlineOrdersCount}
            onOpenOnlineStore={
              isOfflineStandalone
                ? undefined
                : () => {
                    clearModalOpenedFromMenu();
                    setIsOnlineStoreOpen(true);
                  }
            }
            activeStorePhone={activeStorePhone}
            onBackToPos={handleReturnFromTabToMenuOrPos}
            backLabel={isTabOpenedFromMenu ? 'ආපසු මෙනුවට (Back to Menu)' : undefined}
          />
        )}

        {activeTab === 'history' && (
          <SalesHistory
            key={`history-${activeStorePhone}`}
            bills={bills}
            setBills={setBills}
            items={items}
            setItems={setItems}
            activeStorePhone={activeStorePhone}
            onBackToPos={handleReturnFromTabToMenuOrPos}
            backLabel={isTabOpenedFromMenu ? 'ආපසු Menu' : undefined}
          />
        )}

        {activeTab === 'barcode' && (
          <BarcodeGenerator
            key={`barcode-${activeStorePhone}`}
            items={items}
            storeName={storeSettings.storeNameSinhala || storeSettings.storeName}
            storeSettings={storeSettings}
            activeStorePhone={activeStorePhone}
            onUpdateStoreSettings={(updated) => setStoreSettings(updated)}
            onAddItem={(newItem) => {
              const updated = [newItem, ...items];
              setItems(updated);
              saveItems(updated, activeStorePhone);
              saveItemInstantly(newItem, activeStorePhone)
                .then(() => syncWithServer(activeStorePhone))
                .catch(() => syncWithServer(activeStorePhone).catch(() => {}));
            }}
            onUpdateItem={(updatedItem) => {
              const updated = items.map((i) => (i.id === updatedItem.id ? updatedItem : i));
              setItems(updated);
              saveItems(updated, activeStorePhone);
              saveItemInstantly(updatedItem, activeStorePhone)
                .then(() => syncWithServer(activeStorePhone))
                .catch(() => syncWithServer(activeStorePhone).catch(() => {}));
            }}
            onBackToPos={handleReturnFromTabToMenuOrPos}
            backLabel={isTabOpenedFromMenu ? 'ආපසු මෙනුවට (Back to Menu)' : undefined}
          />
        )}
      </main>

      {/* Bottom Left Menu Button (Shows the buttons on click + Lock) */}
      <BottomMenu
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOpen={isBottomMenuOpen}
        onOpenChange={setIsBottomMenuOpen}
        onItemOpenedFromMenu={markOpenedFromMenu}
        onBackToPos={handleBackToPosFromMenu}
        onSelectTab={(tab) => {
          if (tab === 'stock') {
            handleOpenStock(true);
          } else if (tab === 'history') {
            handleOpenHistory(true);
          } else if (tab === 'pos') {
            handleBackToPosFromMenu();
          } else {
            setActiveTab(tab);
          }
        }}
        lowStockCount={lowStockCount}
        bills={bills}
        activeStorePhone={activeStorePhone}
        storeSettings={storeSettings}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenShare={isMasterAdminAccount ? handleOpenShare : undefined}
        onOpenShareApp={isMasterAdminAccount ? () => setIsShareAppOpen(true) : undefined}
        onOpenMasterDirectory={isMasterAdminAccount ? () => setIsMasterDirectoryOpen(true) : undefined}
        onOpenMasterExtraServices={isMasterAdminAccount ? () => setIsMasterExtraServicesOpen(true) : undefined}
        onOpenBackup={handleOpenBackup}
        onOpenEmployees={handleOpenEmployees}
        onOpenSuppliers={() => setIsSuppliersOpen(true)}
        onOpenExpenses={() => setIsExpensesOpen(true)}
        onOpenIncomeTax={() => setIsIncomeTaxOpen(true)}
        onOpenBankTransactions={() => setIsBankTransactionsOpen(true)}
        onOpenOnlineStore={isOfflineStandalone ? undefined : () => setIsOnlineStoreOpen(true)}
        onOpenOnlineOrders={isOfflineStandalone ? undefined : () => setIsOnlineOrdersOpen(true)}
        onOpenDeliveryRates={isOfflineStandalone ? undefined : () => setIsDeliveryRatesOpen(true)}
        pendingOnlineOrdersCount={isOfflineStandalone ? 0 : pendingOnlineOrdersCount}
        onLockApp={handleLockApp}
        onBeforeOpen={(proceed) => promptPhonePassword('පද්ධති මෙනුව (Menu)', proceed)}
      />

      {/* Security PIN Prompt Modal (Protected with Username + Password) */}
      {adminPinPrompt && (
        <AdminPinModal
          targetName={adminPinPrompt.targetName}
          mode={adminPinPrompt.mode}
          phone={activeStorePhone}
          onSuccess={() => {
            const act = adminPinPrompt.action;
            setAdminPinPrompt(null);
            act();
          }}
          onClose={() => setAdminPinPrompt(null)}
        />
      )}

      {/* Modals */}
      {isEmployeesOpen && (
        <EmployeeManagementModal
          isOpen={isEmployeesOpen}
          onClose={() => closeModalMenuAware(() => setIsEmployeesOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsEmployeesOpen(false))}
          onAdminPinChanged={() => refreshAllData()}
          activeStorePhone={activeStorePhone}
        />
      )}
      {isSuppliersOpen && (
        <SupplierManagementModal
          isOpen={isSuppliersOpen}
          onClose={() => closeModalMenuAware(() => setIsSuppliersOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsSuppliersOpen(false))}
          activeStorePhone={activeStorePhone}
        />
      )}
      {isExpensesOpen && (
        <ExpenseManagementModal
          isOpen={isExpensesOpen}
          onClose={() => closeModalMenuAware(() => setIsExpensesOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsExpensesOpen(false))}
          activeStorePhone={activeStorePhone}
        />
      )}
      {isIncomeTaxOpen && (
        <IncomeTaxReportModal
          isOpen={isIncomeTaxOpen}
          onClose={() => closeModalMenuAware(() => setIsIncomeTaxOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsIncomeTaxOpen(false))}
          activeStorePhone={activeStorePhone}
          bills={bills}
          storeSettings={storeSettings}
        />
      )}
      {isBankTransactionsOpen && (
        <BankTransactionModal
          isOpen={isBankTransactionsOpen}
          onClose={() => closeModalMenuAware(() => setIsBankTransactionsOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsBankTransactionsOpen(false))}
          activeStorePhone={activeStorePhone}
        />
      )}
      {isSettingsOpen && (
        <StoreSettingsModal
          key={`settings-${activeStorePhone}`}
          activeStorePhone={activeStorePhone}
          settings={storeSettings}
          onSave={(newSettings) => setStoreSettings(newSettings)}
          onClose={(lockSystem) => {
            if (lockSystem === true) {
              handleCloseSettings(true);
            } else {
              closeModalMenuAware(() => handleCloseSettings(false));
            }
          }}
          onBackToPos={() => closeModalMenuAware(() => handleCloseSettings(false))}
          backLabel={modalOpenedFromMenuRef.current ? 'ආපසු Menu' : undefined}
        />
      )}

      {isShareOpen && (
        <ShareSyncModal
          onClose={() => closeModalMenuAware(handleCloseShare)}
          onBackToPos={() => closeModalMenuAware(handleCloseShare)}
          onDataImported={() => refreshAllData()}
          onOpenShareAppInstall={
            isMasterAdminAccount
              ? () => {
                  setIsShareOpen(false);
                  setIsShareAppOpen(true);
                }
              : undefined
          }
        />
      )}

      <ShareAppInstallModal
        isOpen={isShareAppOpen}
        onClose={() => closeModalMenuAware(() => setIsShareAppOpen(false))}
        onBackToPos={() => closeModalMenuAware(() => setIsShareAppOpen(false))}
        activeStorePhone={activeStorePhone}
        storeSettings={storeSettings}
      />

      {isBackupOpen && (
        <BackupRestoreModal
          items={items}
          bills={bills}
          storeSettings={storeSettings}
          onDataRestored={() => refreshAllData()}
          onClose={() => closeModalMenuAware(() => setIsBackupOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsBackupOpen(false))}
        />
      )}

      {/* Phone-Partitioned Database Login Modal */}
      <StorePhoneLoginModal
        isOpen={isStorePhoneLoginOpen}
        expectedPhone={expectedStorePhone}
        expectedStoreName={expectedStoreName}
        expectedPassword={expectedStorePassword}
        initialMode={storeModalInitialMode}
        canDismiss={canDismissStoreLogin}
        onSuccess={handleStorePhoneSuccess}
        onClose={handleDismissStorePhoneModal}
        onShareApp={isMasterAdminAccount ? () => setIsShareAppOpen(true) : undefined}
      />

      {/* Master Developer Directory Modal (0761402409) */}
      <MasterStoreDirectoryModal
        isOpen={isMasterDirectoryOpen}
        onClose={() => closeModalMenuAware(() => setIsMasterDirectoryOpen(false))}
        onSelectStore={(selectedPhone) => {
          setIsMasterDirectoryOpen(false);
          handleStorePhoneSuccess(selectedPhone, true);
        }}
        onOpenOnlineStore={
          isOfflineStandalone
            ? undefined
            : () => {
                clearModalOpenedFromMenu();
                setIsOnlineStoreOpen(true);
              }
        }
      />

      {isMasterExtraServicesOpen && (
        <MasterExtraServicesModal
          isOpen={isMasterExtraServicesOpen}
          onClose={() => closeModalMenuAware(() => setIsMasterExtraServicesOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsMasterExtraServicesOpen(false))}
        />
      )}

      {/* Online Marketplace Overlay (opened from POS header "Online මිලදී ගන්න"; disabled in offline standalone apps) */}
      {!isOfflineStandalone && isOnlineStoreOpen && (
        <OnlineStoreView
          isOpen={isOnlineStoreOpen}
          onClose={() => {
            closeModalMenuAware(() => {
              setIsOnlineStoreOpen(false);
            });
            pollLatestOnlineOrdersFromServer(activeStorePhone).catch(() => {});
          }}
          isStandalone={false}
          canManageStore={true}
          activeStorePhone={activeStorePhone}
          storeSettings={storeSettings}
          onUpdateStoreSettings={(updated) => setStoreSettings(updated)}
          onItemsUpdated={(updated) => setItems(updated)}
          onOpenStock={() => {
            clearModalOpenedFromMenu();
            setIsOnlineStoreOpen(false);
            handleOpenStock(false);
          }}
        />
      )}

      {/* Store Incoming Online Orders Inbox Modal (disabled in offline standalone apps) */}
      {!isOfflineStandalone && (
        <StoreOnlineOrdersModal
          isOpen={isOnlineOrdersOpen}
          onClose={() =>
            closeModalMenuAware(() => {
              setIsOnlineOrdersOpen(false);
              setInitialPrintOrderId(null);
            })
          }
          onBackToPos={() =>
            closeModalMenuAware(() => {
              setIsOnlineOrdersOpen(false);
              setInitialPrintOrderId(null);
            })
          }
          activeStorePhone={activeStorePhone}
          storeSettings={storeSettings}
          storeItems={items}
          billsCount={bills.length}
          onUpdateStoreSettings={(updated) => {
            saveStoreSettings(updated, activeStorePhone);
            setStoreSettings(updated);
          }}
          onDataUpdated={() => refreshAllData(activeStorePhone)}
          initialPrintOrderId={initialPrintOrderId}
          onClearInitialPrintOrderId={() => setInitialPrintOrderId(null)}
        />
      )}

      {/* Online Delivery Transport Rates Configuration Modal (disabled in offline standalone apps) */}
      {!isOfflineStandalone && (
        <DeliveryRatesModal
          isOpen={isDeliveryRatesOpen}
          settings={storeSettings}
          activeStorePhone={activeStorePhone}
          onSave={(updated) => setStoreSettings(updated)}
          onClose={() => closeModalMenuAware(() => setIsDeliveryRatesOpen(false))}
          onBackToPos={() => closeModalMenuAware(() => setIsDeliveryRatesOpen(false))}
          backLabel={modalOpenedFromMenuRef.current ? 'ආපසු Menu' : undefined}
        />
      )}

      {/* PWA & Service Worker Automatic Update Banner (hidden in 100% Offline Standalone EXE/APK mode) */}
      {!isOfflineStandalone && <UpdateNotification />}
      {!isOfflineStandalone && <OfflineIndicator />}

      {/* Global Sinhala On-Screen Keyboard */}
      <SinhalaKeyboard
        isOpen={isSinhalaKeyboardOpen}
        onOpen={() => setIsSinhalaKeyboardOpen(true)}
        onClose={() => setIsSinhalaKeyboardOpen(false)}
        showFloatingTrigger={false}
      />
    </div>
  );
}
