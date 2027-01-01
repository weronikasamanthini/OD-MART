import React, { useState, useEffect } from 'react';
import { StoreSettings, Bill, Item } from '../types';
import { StoreBrandLogo } from './StoreBrandLogo';
import { ShoppingCart, Boxes, Receipt, Tag, Globe, Lock, Smartphone, Users, Truck, Wallet, Landmark, Clock, ArrowRight, ArrowLeft, Banknote, Plus, Share2, Store, ShoppingBag, PackageCheck, Camera, Keyboard, Zap, X, LayoutGrid, LayoutList, Search } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { getCurrentUser, isMasterStore, cleanPhoneDigits } from '../utils/storage';
import { PWAInstallButton } from './PWAInstallButton';

interface NavbarProps {
  activeTab: 'pos' | 'stock' | 'history' | 'barcode';
  storeSettings: StoreSettings;
  bills?: Bill[];
  items?: Item[];
  onLock?: () => void;
  activeStorePhone?: string;
  onOpenStorePhone?: () => void;
  onOpenEmployees?: () => void;
  onOpenSuppliers?: () => void;
  onOpenExpenses?: () => void;
  onOpenBankTransactions?: () => void;
  heldBillsCount?: number;
  onOpenAddItemsToBill?: () => void;
  onNextBill?: () => void;
  onOpenHeldBills?: () => void;
  onOpenDebtSupplierPayments?: () => void;
  onOpenShareApp?: () => void;
  onOpenOnlineStore?: () => void;
  onOpenOnlineOrders?: () => void;
  pendingOnlineOrdersCount?: number;
  onBackToPos?: () => void;
  backLabel?: string;
  onOpenCameraScan?: () => void;
  isSinhalaKeyboardOpen?: boolean;
  onToggleSinhalaKeyboard?: () => void;
  isPosModel2Active?: boolean;
  onTogglePosModel?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  storeSettings,
  items = [],
  onLock,
  activeStorePhone,
  onOpenStorePhone,
  onOpenEmployees,
  onOpenSuppliers,
  onOpenExpenses,
  onOpenBankTransactions,
  heldBillsCount = 0,
  onOpenAddItemsToBill,
  onNextBill,
  onOpenHeldBills,
  onOpenDebtSupplierPayments,
  onOpenShareApp,
  onOpenOnlineStore,
  onOpenOnlineOrders,
  pendingOnlineOrdersCount = 0,
  onBackToPos,
  backLabel,
  onOpenCameraScan,
  isSinhalaKeyboardOpen = false,
  onToggleSinhalaKeyboard,
  isPosModel2Active = false,
  onTogglePosModel,
}) => {
  const { language, toggleLanguage, t } = useLanguage();
  const [isMobileShortcutsOpen, setIsMobileShortcutsOpen] = useState(false);
  const [model2Search, setModel2Search] = useState('');
  const [model2PriceType, setModel2PriceType] = useState<'retail' | 'wholesale'>('retail');
  const currentUser = getCurrentUser();
  const lowStockCount = items.filter((i) => i.stockQuantity <= i.minStockAlert).length;

  useEffect(() => {
    const onStateSync = (e: Event) => {
      const detail = (e as CustomEvent<{ priceType?: 'retail' | 'wholesale'; searchText?: string }>).detail;
      if (detail?.priceType === 'retail' || detail?.priceType === 'wholesale') {
        setModel2PriceType((prev) => (prev === detail.priceType ? prev : detail.priceType!));
      }
      if (typeof detail?.searchText === 'string') {
        setModel2Search((prev) => (prev === detail.searchText ? prev : detail.searchText!));
      }
    };
    window.addEventListener('sahanya_pos_model2_state_sync', onStateSync);
    return () => {
      window.removeEventListener('sahanya_pos_model2_state_sync', onStateSync);
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'pos' && isPosModel2Active) {
      window.dispatchEvent(new CustomEvent('sahanya_pos_model2_request_sync'));
    }
  }, [activeTab, isPosModel2Active]);

  const handleModel2SearchChange = (value: string) => {
    setModel2Search(value);
    window.dispatchEvent(new CustomEvent('sahanya_pos_model2_search_change', { detail: { value } }));
  };

  const handleModel2SearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = model2Search.trim();
    if (!q) return;
    window.dispatchEvent(new CustomEvent('sahanya_pos_model2_search_submit', { detail: { value: q } }));
    setModel2Search('');
  };

  const handleModel2PriceType = (priceType: 'retail' | 'wholesale') => {
    setModel2PriceType(priceType);
    window.dispatchEvent(new CustomEvent('sahanya_pos_model2_price_type_change', { detail: { priceType } }));
  };

  const getActiveTabTitle = () => {
    switch (activeTab) {
      case 'pos':
        return { title: t('posTab'), icon: ShoppingCart };
      case 'stock':
        return { title: t('stockTab'), icon: Boxes };
      case 'history':
        return { title: t('historyTab'), icon: Receipt };
      case 'barcode':
        return { title: t('barcodeTab'), icon: Tag };
      default:
        return { title: t('posTab'), icon: ShoppingCart };
    }
  };

  const activeInfo = getActiveTabTitle();
  const ActiveIcon = activeInfo.icon;

  return (
    <>
    <header className="no-print bg-slate-950 border-b border-slate-800 sticky top-0 z-30 shadow-xl">
      <div className="max-w-[1720px] mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        {/* Brand, Store Info & Quick POS Action Buttons Next to Store Name */}
        <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-tr from-emerald-600/80 to-teal-400/70 p-0.5 flex items-center justify-center shadow-lg shadow-emerald-950/50 shrink-0">
            <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center overflow-hidden p-0.5">
              <StoreBrandLogo
                storePhone={activeStorePhone}
                logoUrl={storeSettings.logoUrl}
                storeName={storeSettings.storeNameSinhala || storeSettings.storeName}
                className="w-full h-full"
                iconClassName="w-5 h-5 sm:w-6 sm:h-6 text-emerald-400"
              />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <div className="min-w-0">
                <h1 className="font-extrabold text-white text-sm sm:text-base leading-tight tracking-tight shrink-0">
                  {isMasterStore(activeStorePhone)
                    ? 'OD MART'
                    : language === 'si'
                    ? (storeSettings.storeNameSinhala || storeSettings.storeName)
                    : (storeSettings.storeName || storeSettings.storeNameSinhala)}
                </h1>
                <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-medium text-slate-400 leading-tight">
                  <span className={isMasterStore(activeStorePhone) ? 'text-amber-300 font-semibold' : 'text-emerald-400 font-semibold'}>
                    {isMasterStore(activeStorePhone)
                      ? (language === 'si' ? 'Developer Master App' : 'Developer Master App')
                      : (language === 'si' ? 'ලියාපදිංචි ආයතනය' : 'Registered Store')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {storeSettings.displayPhone || cleanPhoneDigits(activeStorePhone) || storeSettings.phone}
                  </span>
                </div>
              </div>
              {activeTab === 'pos' && lowStockCount > 0 && (
                <span
                  id="navbar-low-stock-count"
                  title={language === 'si' ? 'තොග අඩු වී ඇති භාණ්ඩ සංඛ්‍යාව' : 'Low Stock Items Count'}
                  className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-rose-600 text-white font-mono text-[11px] font-black shadow-sm border border-rose-400/70"
                >
                  {lowStockCount}
                </span>
              )}

              {/* Quick POS Controls Placed Right in Front of Store Name (Only shown on POS tab) */}
              {activeTab === 'pos' && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onOpenCameraScan && (
                    <button
                      type="button"
                      id="navbar-camera-scan-btn"
                      onClick={onOpenCameraScan}
                      className="hidden md:inline-flex items-center justify-center p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white border border-emerald-400/70 shadow-sm transition-all cursor-pointer"
                      title={language === 'si' ? 'කැමරා Scan' : 'Camera Scan'}
                      aria-label={language === 'si' ? 'කැමරා Scan' : 'Camera Scan'}
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onOpenAddItemsToBill && (
                    <button
                      type="button"
                      id="navbar-add-items-bill-btn"
                      onClick={onOpenAddItemsToBill}
                      className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 active:scale-95 text-white text-[11px] font-extrabold border border-rose-400/70 shadow-sm transition-all cursor-pointer"
                      title="බිල්පතට භාණ්ඩ එක් කරන්න"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{language === 'si' ? 'භාණ්ඩ එක් කරන්න' : 'Add Items'}</span>
                    </button>
                  )}

                  {onOpenHeldBills && (
                    <button
                      type="button"
                      id="navbar-held-bills-btn"
                      onClick={onOpenHeldBills}
                      className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border active:scale-95 ${
                        heldBillsCount > 0
                          ? 'bg-amber-950/90 hover:bg-amber-900 border-amber-500/80 text-amber-200 shadow-sm'
                          : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                      title="රඳවා ඇති බිල්පත්"
                    >
                      <Clock className="w-3 h-3 text-amber-400" />
                      <span>{language === 'si' ? 'රඳවා ඇති බිල්' : 'Held Bills'}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] font-black ${
                          heldBillsCount > 0 ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {heldBillsCount}
                      </span>
                    </button>
                  )}

                  {onNextBill && (
                    <button
                      type="button"
                      id="navbar-next-bill-btn"
                      onClick={onNextBill}
                      className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 active:scale-95 text-white text-[11px] font-extrabold border border-amber-400/60 shadow-sm transition-all cursor-pointer"
                      title="මෙම බිල තබා Next Bill ආරම්භ කරන්න"
                    >
                      <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Next Bill</span>
                    </button>
                  )}

                  {onOpenDebtSupplierPayments && (
                    <button
                      type="button"
                      id="navbar-debt-supplier-btn"
                      onClick={onOpenDebtSupplierPayments}
                      className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-950/90 hover:bg-sky-900 active:scale-95 text-sky-200 text-[11px] font-bold border border-sky-500/60 shadow-sm transition-all cursor-pointer whitespace-nowrap"
                      title="ණයහිමියන් හා සැපයුම්කරුවන්ගේ මුදල් ගෙවීම්"
                    >
                      <Banknote className="w-3.5 h-3.5 text-sky-400" />
                      <span>{language === 'si' ? 'ණය / සැපයුම්' : 'Debt / Suppliers'}</span>
                    </button>
                  )}

                  {onOpenOnlineStore && (
                    <button
                      type="button"
                      id="navbar-online-store-btn"
                      onClick={onOpenOnlineStore}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-[11px] font-extrabold border border-emerald-400/70 shadow-sm transition-all cursor-pointer whitespace-nowrap"
                      title={language === 'si' ? 'Online Store වෙතින් භාණ්ඩ මිලදී ගන්න' : 'Buy from Online Store'}
                    >
                      <ShoppingBag className="w-3.5 h-3.5 text-white shrink-0" />
                      <span>{language === 'si' ? 'Online මිලදී ගන්න' : 'Online Buy'}</span>
                    </button>
                  )}
                </div>
              )}

              {onOpenOnlineOrders && (storeSettings.enableOnlineStore !== false || pendingOnlineOrdersCount > 0) && (
                <button
                  type="button"
                  id="navbar-online-orders-btn"
                  onClick={onOpenOnlineOrders}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border active:scale-95 whitespace-nowrap ${
                    pendingOnlineOrdersCount > 0
                      ? 'bg-orange-600 hover:bg-orange-500 border-orange-300 text-white shadow-lg shadow-orange-950/60 ring-2 ring-orange-400/50 animate-pulse'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-orange-300'
                  }`}
                  title={language === 'si' ? 'ඔබේ ආයතනයට ලැබුණු Online ඇණවුම්' : 'Store Online Orders'}
                >
                  <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{language === 'si' ? 'Online ඇණවුම්' : 'Online Orders'}</span>
                  {pendingOnlineOrdersCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-white text-orange-700 font-mono text-[10px] font-black tabular-nums">
                      {pendingOnlineOrdersCount}
                    </span>
                  )}
                </button>
              )}
            </div>
            <div className="text-[11px] font-semibold text-emerald-400 tracking-wide leading-tight mt-0.5">
              {t('softwareBy')}
            </div>
            {!isMasterStore(activeStorePhone) && (storeSettings.storeName || storeSettings.address) && (
              <p className="text-[10px] text-slate-400 truncate max-w-[240px] sm:max-w-md mt-0.5">
                {[storeSettings.storeName, storeSettings.address].filter(Boolean).join(' • ')}
              </p>
            )}
          </div>
        </div>

        {/* Right Section: Language Toggle & Active Screen Indicator */}
        <div className="flex items-center gap-1.5 sm:gap-3 flex-wrap">
          {/* Language Toggle Button (සිංහල / English) — moved into Shortcut menu on mobile POS */}
          <button
            type="button"
            id="navbar-language-toggle-btn"
            onClick={toggleLanguage}
            className={`${activeTab === 'pos' ? 'hidden md:flex' : 'flex'} items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-850 border-2 border-emerald-500/50 hover:border-emerald-400 text-xs font-bold text-slate-100 transition-all active:scale-95 shadow-md shadow-slate-950 cursor-pointer group`}
            title={language === 'si' ? 'Switch entire app to English' : 'සම්පූර්ණ පද්ධතිය සිංහල භාෂාවට මාරු කරන්න'}
          >
            <Globe className="w-4 h-4 text-emerald-400 group-hover:rotate-12 transition-transform" />
            <div className="flex items-center gap-1 text-[11px]">
              <span
                className={`px-1.5 py-0.5 rounded font-bold transition-colors ${
                  language === 'si'
                    ? 'bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                සිංහල
              </span>
              <span className="text-slate-600 font-mono">/</span>
              <span
                className={`px-1.5 py-0.5 rounded font-bold transition-colors ${
                  language === 'en'
                    ? 'bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                EN
              </span>
            </div>
          </button>

          {/* Sinhala On-Screen Keyboard Toggle Button */}
          {onToggleSinhalaKeyboard && (
            <button
              type="button"
              id="navbar-sinhala-keyboard-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleSinhalaKeyboard}
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 shadow-md shadow-slate-950 cursor-pointer whitespace-nowrap shrink-0 ${
                isSinhalaKeyboardOpen
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 border-emerald-500/50 hover:border-emerald-400 text-emerald-300'
              }`}
              title={
                language === 'si'
                  ? 'සිංහල යතුරුපුවරුව පෙන්වන්න / සඟවන්න'
                  : 'Show / Hide Sinhala Keyboard'
              }
            >
              <Keyboard className="w-4 h-4 shrink-0" />
              <span className="text-[11px]">
                {language === 'si' ? 'සිංහල යතුරු' : 'සිංහල KB'}
              </span>
            </button>
          )}

          {/* Quick Expense Management Button (POS only — inside Shortcut menu on phone) */}
          {activeTab === 'pos' && onOpenExpenses && (
            <button
              type="button"
              id="navbar-expenses-btn"
              onClick={onOpenExpenses}
              className="hidden md:flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-emerald-950/70 border border-slate-700 hover:border-emerald-500/60 text-xs font-bold text-slate-200 transition-all active:scale-95 shadow-md shadow-slate-950 cursor-pointer"
              title="ආයතනයේ වියදම් කළමනාකරණය (Store Expenses)"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[11px]">{language === 'si' ? 'වියදම්' : 'Expenses'}</span>
            </button>
          )}

          {/* Quick Bank Transactions Button (POS only — inside Shortcut menu on phone) */}
          {activeTab === 'pos' && onOpenBankTransactions && (
            <button
              type="button"
              id="navbar-bank-btn"
              onClick={onOpenBankTransactions}
              className="hidden md:flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-indigo-950/70 border border-slate-700 hover:border-indigo-500/60 text-xs font-bold text-slate-200 transition-all active:scale-95 shadow-md shadow-slate-950 cursor-pointer"
              title="බැංකු ගනුදෙනු (Bank Transactions)"
            >
              <Landmark className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-[11px]">{language === 'si' ? 'බැංකු ගනුදෙනු' : 'Bank'}</span>
            </button>
          )}

          {/* POS Model Switch Button (right next to Bank button on POS top bar) */}
          {activeTab === 'pos' && onTogglePosModel && (
            <button
              type="button"
              id="navbar-pos-model-btn"
              onClick={onTogglePosModel}
              className={`hidden md:flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 shadow-md shadow-slate-950 cursor-pointer whitespace-nowrap ${
                isPosModel2Active
                  ? 'bg-neutral-800 hover:bg-neutral-900 border-neutral-600 text-white'
                  : 'bg-white hover:bg-orange-50 border-neutral-300 text-neutral-900'
              }`}
              title={
                isPosModel2Active
                  ? 'පෙර POS ආකෘතියට මාරු වන්න (Model 1)'
                  : 'සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)'
              }
            >
              {isPosModel2Active ? (
                <>
                  <LayoutList className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-[11px]">Model 1</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="w-3.5 h-3.5 text-orange-600" />
                  <span className="text-[11px]">Model 2</span>
                </>
              )}
            </button>
          )}

          {/* POS Model 2 Desktop Controls (Search + Retail/Wholesale in front of Model button — NO Scan icon on PC) */}
          {activeTab === 'pos' && isPosModel2Active && (
            <div className="hidden md:flex items-center gap-1.5 lg:gap-2">
              <form onSubmit={handleModel2SearchSubmit} className="relative w-48 lg:w-60 xl:w-72">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="navbar-pos-model2-search-desktop"
                  type="text"
                  value={model2Search}
                  onChange={(e) => handleModel2SearchChange(e.target.value)}
                  placeholder={language === 'si' ? 'භාණ්ඩය සොයන්න හෝ Barcode...' : 'Search item or scan barcode...'}
                  className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-neutral-300 bg-white text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-orange-500"
                />
                {model2Search && (
                  <button
                    type="button"
                    onClick={() => handleModel2SearchChange('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>

              <div className="flex items-center p-0.5 rounded-lg bg-slate-900 border border-slate-700 shrink-0">
                <button
                  type="button"
                  id="navbar-pos-model2-retail-desktop"
                  onClick={() => handleModel2PriceType('retail')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    model2PriceType === 'retail'
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  සිල්ලර
                </button>
                <button
                  type="button"
                  id="navbar-pos-model2-wholesale-desktop"
                  onClick={() => handleModel2PriceType('wholesale')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    model2PriceType === 'wholesale'
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  තොග
                </button>
              </div>
            </div>
          )}

          {/* Mobile Shortcut Button + Model 2 Controls (Search, Scan kept, Retail/Wholesale right next to Shortcut) */}
          {activeTab === 'pos' && (
            <div className={`flex md:hidden items-center gap-1.5 flex-wrap ${isPosModel2Active ? 'w-full' : ''}`}>
              <button
                type="button"
                id="navbar-mobile-shortcuts-btn"
                onClick={() => setIsMobileShortcutsOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-amber-300 border border-amber-500/60 text-xs font-bold shadow-md transition-all cursor-pointer whitespace-nowrap shrink-0"
                title={language === 'si' ? 'ඉක්මන් බොත්තම් (Shortcuts)' : 'POS Shortcuts'}
              >
                <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Shortcut</span>
                {heldBillsCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 font-mono text-[10px] font-black flex items-center justify-center">
                    {heldBillsCount}
                  </span>
                )}
              </button>

              {isPosModel2Active && (
                <>
                  {onOpenCameraScan && (
                    <button
                      type="button"
                      id="navbar-pos-model2-scan-mobile"
                      onClick={onOpenCameraScan}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-orange-400/70 bg-white hover:bg-orange-50 active:scale-95 text-neutral-800 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                      title="Camera Barcode Scanner"
                    >
                      <Camera className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      <span>Scan</span>
                    </button>
                  )}

                  <div className="flex items-center p-0.5 rounded-lg bg-slate-900 border border-slate-700 shrink-0">
                    <button
                      type="button"
                      id="navbar-pos-model2-retail-mobile"
                      onClick={() => handleModel2PriceType('retail')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                        model2PriceType === 'retail'
                          ? 'bg-orange-500 text-white shadow-sm'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      සිල්ලර
                    </button>
                    <button
                      type="button"
                      id="navbar-pos-model2-wholesale-mobile"
                      onClick={() => handleModel2PriceType('wholesale')}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                        model2PriceType === 'wholesale'
                          ? 'bg-orange-500 text-white shadow-sm'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      තොග
                    </button>
                  </div>

                  <form onSubmit={handleModel2SearchSubmit} className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="navbar-pos-model2-search-mobile"
                      type="text"
                      value={model2Search}
                      onChange={(e) => handleModel2SearchChange(e.target.value)}
                      placeholder={language === 'si' ? 'භාණ්ඩය සොයන්න හෝ Barcode...' : 'Search item or scan barcode...'}
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-neutral-300 bg-white text-neutral-900 placeholder-neutral-400 focus:outline-none focus:border-orange-500"
                    />
                    {model2Search && (
                      <button
                        type="button"
                        onClick={() => handleModel2SearchChange('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </form>
                </>
              )}
            </div>
          )}

          {/* Mobile POS Model Switch Button (right in front of Add Items button on phone) */}
          {activeTab === 'pos' && onTogglePosModel && (
            <button
              type="button"
              id="navbar-pos-model-mobile-btn"
              onClick={onTogglePosModel}
              className={`inline-flex md:hidden items-center gap-1 px-2 py-1.5 rounded-xl border text-[11px] font-bold transition-all active:scale-95 shadow-md cursor-pointer whitespace-nowrap ${
                isPosModel2Active
                  ? 'bg-neutral-800 hover:bg-neutral-700 border-neutral-600 text-white'
                  : 'bg-white hover:bg-orange-50 border-neutral-300 text-neutral-900'
              }`}
              title={
                isPosModel2Active
                  ? 'පෙර POS ආකෘතියට මාරු වන්න (Model 1)'
                  : 'සුදු Grid POS ආකෘතියට මාරු වන්න (Model 2)'
              }
            >
              {isPosModel2Active ? (
                <>
                  <LayoutList className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Model 1</span>
                </>
              ) : (
                <>
                  <LayoutGrid className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span>Model 2</span>
                </>
              )}
            </button>
          )}

          {/* Mobile Red Add Items to Bill Button (POS only) */}
          {activeTab === 'pos' && onOpenAddItemsToBill && (
            <button
              type="button"
              id="navbar-add-items-bill-mobile-btn"
              onClick={onOpenAddItemsToBill}
              className="inline-flex md:hidden items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 text-white text-xs font-extrabold border border-rose-400/70 shadow-md transition-all cursor-pointer"
              title="බිල්පතට භාණ්ඩ එක් කරන්න"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{language === 'si' ? 'භාණ්ඩ එක් කරන්න' : 'Add Items'}</span>
            </button>
          )}

          {/* Share App Install Link Button (hidden on POS tab) */}
          {activeTab !== 'pos' && onOpenShareApp && (
            <button
              type="button"
              id="navbar-share-app-btn"
              onClick={onOpenShareApp}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-sky-950/90 hover:bg-sky-900 border border-sky-500/70 text-sky-200 text-[11px] font-bold shadow-sm cursor-pointer active:scale-95"
              title={language === 'si' ? 'ඇප් එක අන් අයට Share කරන්න (Install Share)' : 'Share App Install'}
            >
              <Share2 className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">{language === 'si' ? 'Share App' : 'Share App'}</span>
            </button>
          )}

          {/* Offline PWA Install Button (hidden once installed or if unavailable) */}
          <PWAInstallButton
            variant="navbar"
            onShareApp={onOpenShareApp}
            storePhone={activeStorePhone}
            storeSettings={storeSettings}
          />

          {/* Quick Lock System Button (hidden on POS and Stock tabs) */}
          {activeTab !== 'pos' && activeTab !== 'stock' && onLock && (
            <button
              type="button"
              id="navbar-lock-btn"
              onClick={onLock}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-red-950/80 border-2 border-slate-700 hover:border-red-500/80 text-xs font-bold text-slate-300 hover:text-red-200 transition-all active:scale-95 shadow-md shadow-slate-950 cursor-pointer group"
              title={language === 'si' ? 'පද්ධතිය Lock කරන්න (Lock System)' : 'Lock System'}
            >
              <Lock className="w-3.5 h-3.5 text-slate-400 group-hover:text-red-400 transition-colors" />
              <span className="hidden md:inline text-[11px] font-semibold">Lock</span>
            </button>
          )}

          {/* Back to POS & Active Screen Indicator (Shown on Sales History, Barcodes; hidden on POS and Stock) */}
          {activeTab !== 'pos' && activeTab !== 'stock' && (
            <div className="flex items-center gap-2">
              {onBackToPos && (
                <button
                  type="button"
                  id="navbar-back-to-pos-btn"
                  onClick={onBackToPos}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md shadow-emerald-950/60 transition-all cursor-pointer whitespace-nowrap"
                  title={backLabel || (language === 'si' ? 'ආපසු POS වෙත යන්න' : 'Back to POS')}
                >
                  <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{backLabel || (language === 'si' ? 'ආපසු POS' : 'Back to POS')}</span>
                </button>
              )}
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 text-xs font-bold shadow-sm">
                <ActiveIcon className="w-3.5 h-3.5 text-emerald-400" />
                <span>{activeInfo.title}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>

    {/* Mobile POS Shortcuts Modal Overlay (rendered outside sticky header stacking context) */}
    {activeTab === 'pos' && isMobileShortcutsOpen && (
      <div
        id="navbar-mobile-shortcuts-menu"
        className="md:hidden fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4"
        onClick={() => setIsMobileShortcutsOpen(false)}
      >
        <div
          className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-bold text-white">Shortcut</h3>
            </div>
            <button
              type="button"
              onClick={() => setIsMobileShortcutsOpen(false)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title={language === 'si' ? 'වසන්න' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 grid grid-cols-2 gap-2.5">
            {onOpenHeldBills && (
              <button
                type="button"
                id="mobile-shortcut-held-bills-btn"
                onClick={() => {
                  setIsMobileShortcutsOpen(false);
                  onOpenHeldBills();
                }}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1.5 active:scale-95 transition-all cursor-pointer ${
                  heldBillsCount > 0
                    ? 'bg-amber-950/80 border-amber-500/80 text-amber-100'
                    : 'bg-slate-950 border-slate-700 text-slate-200 hover:border-amber-500/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Clock className="w-5 h-5 text-amber-400" />
                  <span
                    className={`min-w-[20px] h-5 px-1.5 rounded-full font-mono text-[10px] font-black flex items-center justify-center ${
                      heldBillsCount > 0 ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {heldBillsCount}
                  </span>
                </div>
                <span className="text-xs font-bold">
                  {language === 'si' ? 'රඳවා ඇති බිල්' : 'Held Bills'}
                </span>
              </button>
            )}

            {onNextBill && (
              <button
                type="button"
                id="mobile-shortcut-next-bill-btn"
                onClick={() => {
                  setIsMobileShortcutsOpen(false);
                  onNextBill();
                }}
                className="p-3 rounded-xl bg-amber-600/90 hover:bg-amber-500 border border-amber-400/70 text-white text-left flex flex-col gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowRight className="w-5 h-5 stroke-[2.5]" />
                <span className="text-xs font-extrabold">Next Bill</span>
              </button>
            )}

            {onOpenDebtSupplierPayments && (
              <button
                type="button"
                id="mobile-shortcut-debt-supplier-btn"
                onClick={() => {
                  setIsMobileShortcutsOpen(false);
                  onOpenDebtSupplierPayments();
                }}
                className="p-3 rounded-xl bg-sky-950/90 hover:bg-sky-900 border border-sky-500/60 text-sky-100 text-left flex flex-col gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <Banknote className="w-5 h-5 text-sky-400" />
                <span className="text-xs font-bold">
                  {language === 'si' ? 'ණය / සැපයුම්' : 'Debt / Suppliers'}
                </span>
              </button>
            )}

            <button
              type="button"
              id="mobile-shortcut-language-btn"
              onClick={() => {
                toggleLanguage();
                setIsMobileShortcutsOpen(false);
              }}
              className="p-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-emerald-500/60 text-slate-100 text-left flex flex-col gap-1.5 active:scale-95 transition-all cursor-pointer"
            >
              <Globe className="w-5 h-5 text-emerald-400" />
              <span className="text-xs font-bold">
                {language === 'si' ? 'සිංහල / English' : 'English / සිංහල'}
              </span>
            </button>

            {onOpenExpenses && (
              <button
                type="button"
                id="mobile-shortcut-expenses-btn"
                onClick={() => {
                  setIsMobileShortcutsOpen(false);
                  onOpenExpenses();
                }}
                className="p-3 rounded-xl bg-slate-950 hover:bg-emerald-950/60 border border-slate-700 hover:border-emerald-500/60 text-slate-100 text-left flex flex-col gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <Wallet className="w-5 h-5 text-emerald-400" />
                <span className="text-xs font-bold">
                  {language === 'si' ? 'වියදම්' : 'Expenses'}
                </span>
              </button>
            )}

            {onOpenBankTransactions && (
              <button
                type="button"
                id="mobile-shortcut-bank-btn"
                onClick={() => {
                  setIsMobileShortcutsOpen(false);
                  onOpenBankTransactions();
                }}
                className="p-3 rounded-xl bg-slate-950 hover:bg-indigo-950/60 border border-slate-700 hover:border-indigo-500/60 text-slate-100 text-left flex flex-col gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <Landmark className="w-5 h-5 text-indigo-400" />
                <span className="text-xs font-bold">
                  {language === 'si' ? 'බැංකු ගනුදෙනු' : 'Bank'}
                </span>
              </button>
            )}

          </div>
        </div>
      </div>
    )}
    </>
  );
};
