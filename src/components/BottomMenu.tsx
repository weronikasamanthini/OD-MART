import React, { useState, useEffect } from 'react';
import { Bill, StoreSettings } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { useLanguage } from '../context/LanguageContext';
import { getSriLankaDateTime, normalizeDateOnly, getActiveStorePhone, isMasterStore, cleanPhoneDigits, loadStoreSettings } from '../utils/storage';
import { pushBackHandler, removeBackHandler } from '../utils/backNavigation';
import { PWAInstallButton } from './PWAInstallButton';
import { StoreBrandLogo } from './StoreBrandLogo';
import { OfflinePatchModal } from './OfflinePatchModal';
import { isOfflineStandaloneMode } from '../utils/offlineMode';
import {
  Menu,
  X,
  ArrowLeft,
  ShoppingCart,
  Boxes,
  Receipt,
  Tag,
  QrCode,
  HardDrive,
  Globe,
  Users,
  Truck,
  Wallet,
  Landmark,
  Share2,
  ShoppingBag,
  PackageCheck,
  Store,
  ShieldAlert,
  FileSpreadsheet,
  Briefcase,
  Bike,
  PackagePlus,
} from 'lucide-react';

interface BottomMenuProps {
  activeTab: 'pos' | 'stock' | 'history' | 'barcode';
  setActiveTab: (tab: 'pos' | 'stock' | 'history' | 'barcode') => void;
  onSelectTab?: (tab: 'pos' | 'stock' | 'history' | 'barcode') => void;
  lowStockCount: number;
  bills?: Bill[];
  activeStorePhone?: string;
  storeSettings?: StoreSettings;
  onOpenSettings?: () => void;
  onOpenShare?: () => void;
  onOpenShareApp?: () => void;
  onOpenMasterDirectory?: () => void;
  onOpenMasterExtraServices?: () => void;
  onOpenBackup: () => void;
  onOpenEmployees?: () => void;
  onOpenSuppliers?: () => void;
  onOpenExpenses?: () => void;
  onOpenIncomeTax?: () => void;
  onOpenBankTransactions?: () => void;
  onOpenOnlineStore?: () => void;
  onOpenOnlineOrders?: () => void;
  onOpenDeliveryRates?: () => void;
  pendingOnlineOrdersCount?: number;
  onLockApp?: () => void;
  onBeforeOpen?: (proceed: () => void) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onItemOpenedFromMenu?: (kind: 'tab' | 'modal') => void;
  onBackToPos?: () => void;
}

export const BottomMenu: React.FC<BottomMenuProps> = ({
  activeTab,
  setActiveTab,
  onSelectTab,
  lowStockCount,
  bills = [],
  activeStorePhone,
  storeSettings,
  onOpenSettings,
  onOpenShare,
  onOpenShareApp,
  onOpenMasterDirectory,
  onOpenMasterExtraServices,
  onOpenBackup,
  onOpenEmployees,
  onOpenSuppliers,
  onOpenExpenses,
  onOpenIncomeTax,
  onOpenBankTransactions,
  onOpenOnlineStore,
  onOpenOnlineOrders,
  onOpenDeliveryRates,
  pendingOnlineOrdersCount = 0,
  onBeforeOpen,
  isOpen: controlledIsOpen,
  onOpenChange,
  onItemOpenedFromMenu,
  onBackToPos,
}) => {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [isPatchModalOpen, setIsPatchModalOpen] = useState(false);
  const isOfflineStandalone = isOfflineStandaloneMode();
  const isControlled = typeof controlledIsOpen === 'boolean';
  const isOpen = isControlled ? controlledIsOpen : internalIsOpen;
  const setIsOpen = (open: boolean) => {
    if (!isControlled) setInternalIsOpen(open);
    onOpenChange?.(open);
  };
  const { language, setLanguage, t } = useLanguage();
  const resolvedPhone = cleanPhoneDigits(activeStorePhone || getActiveStorePhone());
  const resolvedSettings = storeSettings || loadStoreSettings(resolvedPhone);
  const isMaster = isMasterStore(resolvedPhone);

  const handleBackToPosFromMenu = () => {
    setIsOpen(false);
    if (onBackToPos) {
      onBackToPos();
    } else if (onSelectTab) {
      onSelectTab('pos');
    } else {
      setActiveTab('pos');
    }
  };

  const handleSelectTab = (tab: 'pos' | 'stock' | 'history' | 'barcode') => {
    if (tab === 'pos') {
      handleBackToPosFromMenu();
      return;
    }
    onItemOpenedFromMenu?.('tab');
    if (onSelectTab) {
      onSelectTab(tab);
    } else {
      setActiveTab(tab);
    }
    setIsOpen(false);
  };

  const handleOpenModalFromMenu = (fn?: () => void) => {
    if (!fn) return;
    onItemOpenedFromMenu?.('modal');
    setIsOpen(false);
    fn();
  };

  const todayStr = getSriLankaDateTime().dateStr;
  const todaysBills = bills.filter((b) => normalizeDateOnly(b.date) === todayStr);
  const todaysSalesTotal = todaysBills.reduce((acc, b) => acc + (Number(b.grandTotal) || 0), 0);

  // Close menu on Escape key & register phone back button handler
  useEffect(() => {
    if (isOpen) {
      pushBackHandler('bottom-menu', () => handleBackToPosFromMenu());
    } else {
      removeBackHandler('bottom-menu');
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleBackToPosFromMenu();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      removeBackHandler('bottom-menu');
    };
  }, [isOpen]);

  return (
    <div className="fixed bottom-3 left-3 z-50 no-print">
      {/* Dim backdrop when menu is open */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-xs z-40 transition-opacity"
          onClick={handleBackToPosFromMenu}
        />
      )}

      {/* Phone-Icon App Launcher: Full screen on phones (3 icons per row), inside a centered card on PC */}
      {isOpen && (
        <div
          id="app-bottom-popup-menu"
          className="fixed inset-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 z-50 sm:w-[500px] md:w-[540px] sm:max-h-[88vh] bg-slate-900 sm:border-2 sm:border-slate-700/90 sm:rounded-3xl shadow-2xl shadow-black/90 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200"
        >
          {/* Card Header with Back-to-POS Button, Language Switch & Close */}
          <div className="flex items-center justify-between px-3 sm:px-4 py-3 bg-slate-950/90 border-b border-slate-800 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                id="menu-back-to-pos-btn"
                onClick={() => handleSelectTab('pos')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-md shadow-emerald-950/60 transition-all cursor-pointer active:scale-95 shrink-0"
                title={language === 'si' ? 'ආපසු POS වෙත යන්න' : 'Back to POS'}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{language === 'si' ? 'ආපසු POS' : 'Back to POS'}</span>
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-slate-900 border border-slate-700/80 flex items-center justify-center overflow-hidden p-0.5 shrink-0">
                  <StoreBrandLogo
                    storePhone={resolvedPhone}
                    logoUrl={resolvedSettings?.logoUrl}
                    storeName={resolvedSettings?.storeNameSinhala || resolvedSettings?.storeName}
                    className="w-full h-full"
                    iconClassName="w-4 h-4 text-emerald-400"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold text-white tracking-tight truncate leading-tight">
                    {isMaster
                      ? 'OD MART'
                      : resolvedSettings?.storeNameSinhala || resolvedSettings?.storeName || t('menuTitle')}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate leading-tight">
                    {isMaster ? 'Developer Master App · 0761402409' : `${resolvedSettings?.displayPhone || resolvedPhone}`}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-900 border border-slate-700/80 rounded-xl p-0.5">
                <Globe className="w-3.5 h-3.5 text-emerald-400 ml-1.5 mr-0.5" />
                <button
                  type="button"
                  onClick={() => setLanguage('si')}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    language === 'si'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  සිංහල
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    language === 'en'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                onClick={handleBackToPosFromMenu}
                className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title="වසන්න (Close)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Phone-style App Icon Grid: 3 icons per row across full screen on phone (grid-cols-3), 4 per row inside PC card (sm:grid-cols-4) */}
          <div className="flex-1 p-5 sm:p-5 overflow-y-auto grid grid-cols-3 sm:grid-cols-4 gap-4 content-start">
            {/* 1. POS Billing */}
            <button
              id="menu-btn-pos"
              type="button"
              onClick={() => handleSelectTab('pos')}
              className={`group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                activeTab === 'pos'
                  ? 'bg-emerald-500/15 ring-2 ring-emerald-400/80'
                  : 'hover:bg-slate-800/70'
              }`}
            >
              <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                <ShoppingCart className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                {t('posTab')}
              </span>
            </button>

            {/* 2. Stock Management */}
            <button
              id="menu-btn-stock"
              type="button"
              onClick={() => handleSelectTab('stock')}
              className={`group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                activeTab === 'stock'
                  ? 'bg-sky-500/15 ring-2 ring-sky-400/80'
                  : 'hover:bg-slate-800/70'
              }`}
            >
              <div className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                <Boxes className="w-6 h-6 sm:w-7 sm:h-7" />
                {lowStockCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center border-2 border-slate-900 shadow">
                    {lowStockCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                {t('stockTab')}
              </span>
            </button>

            {/* 3. Sales Invoices */}
            <button
              id="menu-btn-invoices"
              type="button"
              onClick={() => handleSelectTab('history')}
              className={`group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                activeTab === 'history'
                  ? 'bg-violet-500/15 ring-2 ring-violet-400/80'
                  : 'hover:bg-slate-800/70'
              }`}
            >
              <div className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                <Receipt className="w-6 h-6 sm:w-7 sm:h-7" />
                {todaysBills.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-black flex items-center justify-center border-2 border-slate-900 shadow">
                    {todaysBills.length}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                {t('historyTab')}
              </span>
            </button>

            {/* 4. Barcode Stickers */}
            <button
              id="menu-btn-barcodes"
              type="button"
              onClick={() => handleSelectTab('barcode')}
              className={`group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                activeTab === 'barcode'
                  ? 'bg-amber-500/15 ring-2 ring-amber-400/80'
                  : 'hover:bg-slate-800/70'
              }`}
            >
              <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                <Tag className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                {t('barcodeTab')}
              </span>
            </button>

            {/* 5. Phone QR (Admin Account Only) */}
            {onOpenShare && (
              <button
                id="menu-btn-phone-qr"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenShare)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <QrCode className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {t('shareTab')}
                </span>
              </button>
            )}

            {/* 6. Data Backup */}
            <button
              id="menu-btn-backup"
              type="button"
              onClick={() => handleOpenModalFromMenu(onOpenBackup)}
              className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
            >
              <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                <HardDrive className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                {t('backupTab')}
              </span>
            </button>

            {/* 7. Employees (සේවකයින්) */}
            {onOpenEmployees && (
              <button
                id="menu-btn-employees"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenEmployees)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="සේවකයින් ලියාපදිංචිය, පඩි, අත්තිකාරම්, EPF/ETF හා Pay Slip"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-800 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Users className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'සේවකයින්' : 'Employees'}
                </span>
              </button>
            )}

            {/* 8. Suppliers */}
            {onOpenSuppliers && (
              <button
                id="menu-btn-suppliers"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenSuppliers)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="තොග සපයන ආයතන / සැපයුම්කරුවන්"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-cyan-500 to-sky-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Truck className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'සැපයුම්කරුවන්' : 'Suppliers'}
                </span>
              </button>
            )}

            {/* 9. Store Expenses */}
            {onOpenExpenses && (
              <button
                id="menu-btn-expenses"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenExpenses)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="ආයතනයේ දෛනික මෙහෙයුම් වියදම්"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Wallet className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'ආයතනයේ වියදම්' : 'Expenses'}
                </span>
              </button>
            )}

            {/* 9b. Income Tax & Income/Expense Statement */}
            {onOpenIncomeTax && (
              <button
                id="menu-btn-income-tax"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenIncomeTax)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="ආදායම් බදු ගෙවීම සහ ආදායම්/වියදම් ලැයිස්තුව Print"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-500 to-rose-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <FileSpreadsheet className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'ආදායම් බදු / ලැයිස්තු' : 'Income Tax'}
                </span>
              </button>
            )}

            {/* 10. Bank Transactions */}
            {onOpenBankTransactions && (
              <button
                id="menu-btn-bank-transactions"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenBankTransactions)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="බැංකු තැන්පතු, ආපසු ගැනීම් හා චෙක්පත්"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-800 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Landmark className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'බැංකු ගනුදෙනු' : 'Bank'}
                </span>
              </button>
            )}

            {/* 11. Online Store (Buy from Opted-In Stores) */}
            {onOpenOnlineStore && (
              <button
                id="menu-btn-online-store"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenOnlineStore)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="Online Store වෙතින් භාණ්ඩ මිලදී ගන්න"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <ShoppingBag className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'Online මිලදී ගන්න' : 'Online Store'}
                </span>
              </button>
            )}

            {/* 12. Store Online Orders */}
            {onOpenOnlineOrders && (
              <button
                id="menu-btn-online-orders"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenOnlineOrders)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="ආයතනයට ලැබුණු Online ඇණවුම්"
              >
                <div className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <PackageCheck className="w-6 h-6 sm:w-7 sm:h-7" />
                  {pendingOnlineOrdersCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center border-2 border-slate-900 shadow">
                      {pendingOnlineOrdersCount}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'Online ඇණවුම්' : 'Online Orders'}
                </span>
              </button>
            )}

            {/* 12b. Online Delivery Transport Rates */}
            {onOpenDeliveryRates && (
              <button
                id="menu-btn-delivery-rates"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenDeliveryRates)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title={
                  language === 'si'
                    ? 'Online මිලදීගැනීම් සඳහා ප්‍රවාහන ගාස්තු සැකසීම (මෝටර් සයිකල්, ත්‍රීරෝද රථ, ලොරි, කුරියර් සේවාව)'
                    : 'Configure Online Delivery Transport & Courier Rates'
                }
              >
                <div className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-orange-500 to-rose-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Bike className="w-6 h-6 sm:w-7 sm:h-7" />
                  <span className="absolute -top-1.5 -right-2 px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[9px] font-black border-2 border-slate-900 shadow leading-none">
                    {language === 'si' ? 'කුරියර්' : 'KG'}
                  </span>
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'ප්‍රවාහන හා කුරියර් ගාස්තු' : 'Delivery & Courier'}
                </span>
              </button>
            )}

            {/* 13. Share App Install Link (Admin Account Only) */}
            {onOpenShareApp && (
              <button
                id="menu-btn-share-app"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenShareApp)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="අන් අයට App එක Install කරගැනීමට Share කරන්න"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Share2 className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'App Share කරන්න' : 'Share App'}
                </span>
              </button>
            )}

            {/* 13b. Lightweight Offline Patch Update (Offline PC EXE & Android APK only) */}
            {isOfflineStandalone && (
              <button
                id="menu-btn-offline-patch-update"
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsPatchModalOpen(true);
                }}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title={
                  language === 'si'
                    ? 'කුඩා Patch ZIP file එකෙන් App එක update කරන්න (~1–2 MB)'
                    : 'Update app using a small Patch ZIP (~1–2 MB)'
                }
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <PackagePlus className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'Patch Update' : 'Patch Update'}
                </span>
              </button>
            )}

            {/* 14. Edit Store Registration & Profile Info */}
            {onOpenSettings && (
              <button
                id="menu-btn-store-profile"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenSettings)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="ආයතනය ලියාපදිංචි කිරීමේ තොරතුරු සංස්කරණය (Edit Store Registration Info)"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Store className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'ආයතන තොරතුරු' : 'Store Info'}
                </span>
              </button>
            )}

            {/* 15. All Registered Stores & Credentials Directory (Admin Account Only) */}
            {onOpenMasterDirectory && (
              <button
                id="menu-btn-master-directory"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenMasterDirectory)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="ලියාපදිංචි සියලු ආයතන, දුරකථන, Username සහ Password බැලීම"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-800 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <ShieldAlert className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'සියලු දුරකථන' : 'All Stores'}
                </span>
              </button>
            )}

            {/* 15b. Developer Master Admin Extra Services */}
            {onOpenMasterExtraServices && (
              <button
                id="menu-btn-master-extra-services"
                type="button"
                onClick={() => handleOpenModalFromMenu(onOpenMasterExtraServices)}
                className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
                title="OD MART සංවර්ධක අමතර සේවා සහ ආයතන පාලන මෙවලම්"
              >
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-800 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Briefcase className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
                  {language === 'si' ? 'අමතර සේවා' : 'Extra Services'}
                </span>
              </button>
            )}

            {/* 16. Install Offline App (Hidden automatically once installed) */}
            <PWAInstallButton
              variant="menu-tile"
              onTriggered={() => setIsOpen(false)}
              onShareApp={onOpenShareApp}
              storePhone={resolvedPhone}
              storeSettings={resolvedSettings}
            />
          </div>

          {/* Compact Footer Summary inside Menu Card */}
          <div className="px-4 py-2.5 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-300">
            <span>
              {language === 'si' ? 'අද විකුණුම්:' : "Today's Sales:"}{' '}
              <strong className="text-emerald-400 font-mono">Rs. {formatLKR(todaysSalesTotal)}</strong>
              <span className="text-slate-500 ml-1">({todaysBills.length})</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                id="menu-footer-back-to-pos-btn"
                onClick={handleBackToPosFromMenu}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-bold cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{language === 'si' ? 'ආපසු POS වෙත' : 'Back to POS'}</span>
              </button>
              <button
                type="button"
                onClick={handleBackToPosFromMenu}
                className="px-2 py-1 text-slate-400 hover:text-white font-semibold cursor-pointer"
              >
                {language === 'si' ? 'වසන්න' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Trigger Button: Menu (මෙනුව) at Bottom Left (Compact size) */}
      <button
        id="app-bottom-left-menu-trigger-btn"
        type="button"
        onClick={() => {
          if (isOpen) {
            setIsOpen(false);
          } else if (onBeforeOpen) {
            onBeforeOpen(() => setIsOpen(true));
          } else {
            setIsOpen(true);
          }
        }}
        className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold text-xs border shadow-lg transition-all cursor-pointer active:scale-95 ${
          isOpen
            ? 'bg-red-700 text-white border-red-400 shadow-red-950 ring-1 ring-red-400/40'
            : 'bg-red-600 hover:bg-red-500 text-white border-red-500 shadow-md shadow-red-950/80 ring-1 ring-red-400/20'
        }`}
        title={language === 'si' ? 'පද්ධති මෙනුව (Click to toggle Menu)' : 'System Menu'}
      >
        {isOpen ? (
          <X className="w-3.5 h-3.5 transition-transform" />
        ) : (
          <Menu className="w-3.5 h-3.5 text-white transition-colors" />
        )}
        <span>{language === 'si' ? 'Menu (මෙනුව)' : 'Menu'}</span>
        {lowStockCount > 0 && !isOpen && (
          <span className="w-2 h-2 rounded-full bg-amber-300 ring-1 ring-red-800 animate-pulse" />
        )}
      </button>

      {isOfflineStandalone && (
        <OfflinePatchModal
          isOpen={isPatchModalOpen}
          onClose={() => setIsPatchModalOpen(false)}
        />
      )}
    </div>
  );
};
