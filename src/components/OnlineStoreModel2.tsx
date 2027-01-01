import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ImagePlus,
  LayoutList,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  OnlineCatalogProduct,
  OnlineCatalogStore,
  OnlineOrder,
  WholesalePriceTier,
} from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { getLocalizedItemName } from '../utils/bluetoothPrinter';
import { cleanPhoneDigits } from '../utils/storage';
import {
  getEffectiveItemImage,
  getFallbackProductSvgDataUrl,
  normalizeProductImageUrl,
} from '../utils/productImages';
import { OdMartLogo } from './OdMartLogo';
import { StoreBrandLogo } from './StoreBrandLogo';

interface Model2CartLine {
  product: OnlineCatalogProduct;
  quantity: number;
}

interface Model2StoreGroup {
  storePhone: string;
  storePhoneDisplay: string;
  storeName: string;
  storeInfo?: OnlineCatalogStore;
  lines: Model2CartLine[];
  subtotal: number;
}

interface ProductPricingDetails {
  activePrice: number;
  regularPrice: number;
  matchedTier?: WholesalePriceTier;
  sortedTiers: WholesalePriceTier[];
  isWholesaleActive: boolean;
}

interface OnlineStoreModel2Props {
  isStandalone: boolean;
  isSi: boolean;
  language: 'si' | 'en';
  stores: OnlineCatalogStore[];
  products: OnlineCatalogProduct[];
  filteredProducts: OnlineCatalogProduct[];
  categories: string[];
  selectedStorePhone: string;
  canonicalSelectedStorePhone: string;
  selectedStoreObj?: OnlineCatalogStore;
  selectedCategory: string;
  searchQuery: string;
  loading: boolean;
  isRefreshing: boolean;
  error: string | null;
  isBrowserOnline: boolean;
  isServerReachable: boolean;
  isOwnerSession: boolean;
  ownerStorePhone?: string;
  canManageAllStoreImages?: boolean;
  myStoreIsOnline: boolean;
  myStoreDisplayName: string;
  myEligibleItemCount: number;
  myValidLocalItemsCount: number;
  enablingMyStore: boolean;
  enableFeedback: string | null;
  stockWarning: string | null;
  confirmedOrders: OnlineOrder[] | null;
  isCartOpen: boolean;
  cart: Model2CartLine[];
  cartItemCount: number;
  cartTotalAmount: number;
  groupedCartByStore: Model2StoreGroup[];
  storeByPhoneMap: Map<string, OnlineCatalogStore>;
  deferredInstallPrompt: any;
  onClose?: () => void;
  onSwitchToModel1: () => void;
  onOpenAddProductModal: () => void;
  onEditProductImage?: (product: OnlineCatalogProduct) => void;
  onAutoFetchImages?: () => void;
  autoFetchingImages?: boolean;
  autoFetchProgress?: { done: number; total: number } | null;
  onOpenStock?: () => void;
  onOpenShopLogin?: () => void;
  onEnableMyStore: () => void;
  onRefresh: () => void;
  onInstallStandalone: () => void;
  onOpenCart: () => void;
  onClearConfirmedOrders: () => void;
  onPrintCustomerOrder: (ord: OnlineOrder) => void;
  onSearchChange: (q: string) => void;
  onSelectStore: (phone: string) => void;
  onSelectCategory: (cat: string) => void;
  onDismissStockWarning: () => void;
  onAddToCart: (product: OnlineCatalogProduct) => void;
  onUpdateCartQty: (storePhone: string, itemId: string, delta: number) => void;
  onSetCartQtyExact: (product: OnlineCatalogProduct, qty: number) => void;
  onRemoveCartItem?: (storePhone: string, itemId: string) => void;
  getCartKey: (storePhone: string, id: string) => string;
  getCartQuantity: (storePhone: string, itemId: string) => number;
  getProductPricingDetails: (p: OnlineCatalogProduct, qty?: number) => ProductPricingDetails;
  isStoreCurrentlyOnline: (st?: OnlineCatalogStore) => boolean;
}

export const OnlineStoreModel2: React.FC<OnlineStoreModel2Props> = ({
  isStandalone,
  isSi,
  language,
  stores,
  products,
  filteredProducts,
  categories,
  selectedStorePhone,
  canonicalSelectedStorePhone,
  selectedStoreObj,
  selectedCategory,
  searchQuery,
  loading,
  isRefreshing,
  error,
  isBrowserOnline,
  isServerReachable,
  isOwnerSession,
  ownerStorePhone,
  canManageAllStoreImages = false,
  myStoreIsOnline,
  myStoreDisplayName,
  myEligibleItemCount,
  myValidLocalItemsCount,
  enablingMyStore,
  enableFeedback,
  stockWarning,
  confirmedOrders,
  isCartOpen,
  cart,
  cartItemCount,
  cartTotalAmount,
  groupedCartByStore,
  storeByPhoneMap,
  deferredInstallPrompt,
  onClose,
  onSwitchToModel1,
  onOpenAddProductModal,
  onEditProductImage,
  onAutoFetchImages,
  autoFetchingImages = false,
  autoFetchProgress = null,
  onOpenStock,
  onOpenShopLogin,
  onEnableMyStore,
  onRefresh,
  onInstallStandalone,
  onOpenCart,
  onClearConfirmedOrders,
  onPrintCustomerOrder,
  onSearchChange,
  onSelectStore,
  onSelectCategory,
  onDismissStockWarning,
  onAddToCart,
  onUpdateCartQty,
  onSetCartQtyExact,
  getCartKey,
  getCartQuantity,
  getProductPricingDetails,
  isStoreCurrentlyOnline,
}) => {
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [visibleLimit, setVisibleLimit] = useState<number>(60);

  useEffect(() => {
    setVisibleLimit(60);
  }, [selectedStorePhone, selectedCategory, searchQuery]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleLimit),
    [filteredProducts, visibleLimit]
  );

  const resolveProductImg = (p: OnlineCatalogProduct): string => {
    const direct = normalizeProductImageUrl(p.imageUrl);
    if (direct && !brokenUrls[direct]) return direct;
    const cached = getEffectiveItemImage(
      { id: p.id, barcode: p.barcode, nameSinhala: p.nameSinhala, nameEnglish: p.nameEnglish, imageUrl: p.imageUrl },
      p.storePhone
    );
    if (cached && !brokenUrls[cached]) return cached;
    return getFallbackProductSvgDataUrl({
      nameSinhala: p.nameSinhala,
      nameEnglish: p.nameEnglish,
      category: p.category as any,
    });
  };

  const formatStock = (p: OnlineCatalogProduct) => {
    const qty = Number(p.stockQuantity || 0);
    return p.isWeighed
      ? qty.toFixed(3).replace(/\.?0+$/, '')
      : String(Math.round(qty * 1000) / 1000);
  };

  return (
    <div id="online-store-model2-root" className={isStandalone ? 'flex-1 min-h-screen bg-white text-neutral-800 flex flex-col font-sans' : 'flex-1 min-h-0 bg-white text-neutral-800 flex flex-col font-sans overflow-hidden'}>
      {/* Top White Bar matching POS Model 2 */}
      <header className="bg-white border-b border-neutral-200 sticky top-0 z-30 shrink-0">
        <div className="w-full px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Back + Brand */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {!isStandalone && onClose && (
              <button
                type="button"
                id="online-store-back-btn"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">ආපසු POS වෙත</span>
              </button>
            )}
            <div className="flex items-center gap-2 min-w-0">
              <OdMartLogo className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl shadow-sm shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="text-sm sm:text-base font-extrabold tracking-tight text-neutral-900 whitespace-nowrap truncate">
                  OD MART
                </div>
                <div className="text-[11px] font-bold text-orange-600 whitespace-nowrap truncate">
                  Online Store
                </div>
              </div>
            </div>
          </div>

          {/* Center Summary (Desktop) */}
          <div className="hidden lg:flex items-center gap-3 text-xs text-neutral-500 whitespace-nowrap">
            <span>වෙළඳසැල් <strong className="text-neutral-800">{stores.length}</strong></span>
            <span aria-hidden="true">·</span>
            <span>භාණ්ඩ <strong className="text-neutral-800">{products.length}</strong></span>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isOwnerSession && (
              <button
                type="button"
                id="online-store-add-product-btn"
                onClick={onOpenAddProductModal}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">භාණ්ඩයක් එක් කරන්න</span>
              </button>
            )}

            {isStandalone && deferredInstallPrompt && (
              <button
                type="button"
                onClick={onInstallStandalone}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 rounded-lg bg-white hover:bg-orange-50 border border-neutral-300 text-neutral-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 text-orange-600" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            {/* Switch back to Classic Dark Model 1 Online Store */}
            <button
              type="button"
              id="online-store-switch-model1-btn"
              onClick={onSwitchToModel1}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-2 rounded-lg bg-neutral-800 hover:bg-neutral-900 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              title="පෙර Dark Online Store ආකෘතියට මාරු වන්න (Model 1)"
            >
              <LayoutList className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Model 1</span>
            </button>

            <button
              type="button"
              id="online-store-refresh-btn"
              onClick={onRefresh}
              className="p-1.5 sm:p-2 rounded-lg bg-white hover:bg-neutral-100 active:scale-95 border border-neutral-300 text-neutral-700 cursor-pointer transition-transform"
              title="නැවත පූරණය කරන්න"
            >
              <RefreshCw className={`w-4 h-4 ${loading || isRefreshing ? 'animate-spin text-orange-600' : ''}`} />
            </button>

            <button
              type="button"
              id="online-store-cart-btn"
              onClick={onOpenCart}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-sm"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>කූඩය ({cartItemCount})</span>
              {cartTotalAmount > 0 && (
                <span className="hidden sm:inline font-mono tabular-nums border-l border-orange-300/60 pl-2">
                  Rs. {formatLKR(cartTotalAmount)}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace: Left 5-Column White Grid · Right Sticky White Cart (Desktop) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-white">
        {/* LEFT SIDE: Filter Toolbar + Square Visual Grid */}
        <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-white">
          {/* Compact White Search + Store + Category Bar */}
          <div className="px-3 sm:px-4 py-2.5 border-b border-neutral-200 bg-white flex flex-col gap-2 shrink-0">
            {/* Search & Info Banners */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="online-store-search-input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="භාණ්ඩයේ නම, බාර්කෝඩ් හෝ ආයතනය සොයන්න..."
                  className="w-full bg-white border border-neutral-300 focus:border-orange-500 rounded-lg pl-9 pr-8 py-2 text-xs sm:text-sm text-neutral-800 placeholder-neutral-400 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="hidden sm:inline-flex items-center text-[11px] font-semibold text-neutral-500 tabular-nums whitespace-nowrap px-2">
                {filteredProducts.length} භාණ්ඩ
              </span>
            </div>

            {/* Store Selector Buttons */}
            {stores.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
                <button
                  type="button"
                  onClick={() => {
                    onSelectStore('ALL');
                    onSelectCategory('ALL');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedStorePhone === 'ALL'
                      ? 'bg-orange-500 text-white border-orange-500 shadow-sm'
                      : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                  }`}
                >
                  සියලු වෙළඳසැල් ({stores.length})
                </button>
                {stores.map((st) => {
                  const active =
                    canonicalSelectedStorePhone !== 'ALL' &&
                    canonicalSelectedStorePhone === (cleanPhoneDigits(st.storePhone) || st.storePhone);
                  const storeOnline = isStoreCurrentlyOnline(st);
                  return (
                    <button
                      key={st.storePhone}
                      type="button"
                      onClick={() => {
                        onSelectStore(st.storePhone);
                        onSelectCategory('ALL');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-orange-500 text-white border-orange-500 shadow-sm'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:bg-orange-50 hover:border-orange-300'
                      }`}
                    >
                      <StoreBrandLogo
                        storePhone={st.storePhone}
                        logoUrl={st.logoUrl}
                        storeName={st.storeNameSinhala || st.storeName}
                        className="w-5 h-5 rounded shrink-0 bg-white"
                      />
                      <span>{st.storeNameSinhala || st.storeName}</span>
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          storeOnline
                            ? active
                              ? 'bg-white/25 text-white'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : active
                            ? 'bg-black/20 text-white'
                            : 'bg-neutral-100 text-neutral-500 border border-neutral-200'
                        }`}
                      >
                        {storeOnline ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
                        <span>{st.itemCount}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Category Filter Tabs + Owner Auto Image */}
            {(categories.length > 0 || (isOwnerSession && onAutoFetchImages)) && (
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
                  {categories.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectCategory('ALL')}
                        className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          selectedCategory === 'ALL'
                            ? 'bg-orange-500 text-white'
                            : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                        }`}
                      >
                        සියලු වර්ග
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => onSelectCategory(cat)}
                          className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            selectedCategory === cat
                              ? 'bg-orange-500 text-white'
                              : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </>
                  )}
                </div>

                {isOwnerSession && onAutoFetchImages && (
                  <button
                    type="button"
                    id="online-store-auto-image-btn"
                    disabled={autoFetchingImages}
                    onClick={onAutoFetchImages}
                    className="px-2.5 py-1 rounded-lg border border-neutral-300 bg-white hover:bg-orange-50 hover:border-orange-400 text-neutral-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-70"
                    title="ඔබේ ආයතනයේ භාණ්ඩ සඳහා ස්වයංක්‍රීයව පින්තූර එක් කර Online Store වෙත සුරකින්න"
                  >
                    {autoFetchingImages ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-orange-600" />
                    )}
                    <span className="hidden sm:inline">
                      {autoFetchProgress
                        ? `Images ${autoFetchProgress.done}/${autoFetchProgress.total}`
                        : 'Auto Image'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Scrollable Product Grid Content */}
          <div className="flex-1 overflow-y-auto p-2.5 sm:p-4 pb-24 lg:pb-6 space-y-3 bg-white">
            {/* Order Confirmed Banner */}
            {confirmedOrders && confirmedOrders.length > 0 && !isCartOpen && (
              <div
                id="online-store-order-success-banner"
                className="bg-emerald-50 border border-emerald-300 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-emerald-900">
                      ✓ ඇණවුම සාර්ථකව යවන ලදී! නැවත භාණ්ඩ මිලදී ගත හැක.
                    </div>
                    <div className="text-xs text-emerald-700 flex flex-wrap gap-x-2 gap-y-0.5 font-mono">
                      {confirmedOrders.map((ord) => (
                        <span key={ord.id}>
                          {ord.storeName} ({ord.orderNumber} · Rs. {formatLKR(ord.totalAmount)})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {confirmedOrders.map((ord) => (
                    <button
                      key={`print-${ord.id}`}
                      type="button"
                      onClick={() => onPrintCustomerOrder(ord)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{confirmedOrders.length > 1 ? `${ord.orderNumber} Print` : 'බිල්පත Print'}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={onClearConfirmedOrders}
                    className="p-1.5 rounded-lg hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                    aria-label="වසන්න"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Offline Notice */}
            {(!isBrowserOnline || !isServerReachable) && (
              <div
                id="online-store-offline-banner"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-amber-800"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>Offline මාදිලිය</strong> — ලියාපදිංචි වෙළඳසැල් ({stores.length}) පෙන්වයි.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="px-2.5 py-1 rounded-md bg-amber-200/70 hover:bg-amber-200 text-amber-900 font-semibold shrink-0 cursor-pointer"
                >
                  නැවත පරීක්ෂා කරන්න
                </button>
              </div>
            )}

            {/* Owner Quick Opt-In Banner */}
            {isOwnerSession && (!myStoreIsOnline || myEligibleItemCount === 0 || enableFeedback) && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs sm:text-sm font-bold text-sky-950">
                    {enableFeedback
                      ? enableFeedback
                      : !myStoreIsOnline
                      ? `ඔබේ ආයතනය (${myStoreDisplayName}) තවමත් Online Store සඳහා සක්‍රීය කර නැත`
                      : `ඔබේ ආයතනය (${myStoreDisplayName}) Online Store හි සක්‍රීයයි — පළ වූ භාණ්ඩ 0 කි`}
                  </div>
                  {!enableFeedback && (
                    <p className="text-xs text-sky-700">
                      {!myStoreIsOnline
                        ? myEligibleItemCount > 0
                          ? `විකුණුම් මිල හා තොග ඇති භාණ්ඩ ${myEligibleItemCount} ක් Online Store හි පළ කිරීමට සූදානම්ය.`
                          : 'තොග කළමනාකරණයෙන් මිල හා තොග ඇති භාණ්ඩ එක් කරන්න.'
                        : `මුළු තොග භාණ්ඩ ${myValidLocalItemsCount} කින් විකුණුම් මිල (> 0) සහ තොග (> 0) ඇති භාණ්ඩ 0 කි.`}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    id="online-store-banner-add-product-btn"
                    onClick={onOpenAddProductModal}
                    className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>භාණ්ඩයක් එක් කරන්න</span>
                  </button>
                  {onOpenStock && myEligibleItemCount === 0 && (
                    <button
                      type="button"
                      id="online-store-open-stock-btn"
                      onClick={onOpenStock}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-bold text-neutral-700 cursor-pointer"
                    >
                      තොග කළමනාකරණයට
                    </button>
                  )}
                  {!myStoreIsOnline && (
                    <button
                      type="button"
                      id="online-store-enable-my-store-btn"
                      disabled={enablingMyStore}
                      onClick={onEnableMyStore}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                    >
                      {enablingMyStore
                        ? 'සක්‍රීය කරමින්...'
                        : myEligibleItemCount > 0
                        ? `භාණ්ඩ (${myEligibleItemCount}) Online එක් කරන්න`
                        : 'Online Store සක්‍රීය කරන්න'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Selected Store Info Strip */}
            {selectedStorePhone !== 'ALL' && selectedStoreObj && (
              <div
                id="selected-store-banner"
                className="rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <StoreBrandLogo
                    storePhone={selectedStoreObj.storePhone}
                    logoUrl={selectedStoreObj.logoUrl}
                    storeName={selectedStoreObj.storeNameSinhala || selectedStoreObj.storeName}
                    className="w-10 h-10 rounded-lg bg-white border border-orange-200 p-0.5 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-neutral-900 truncate">
                        {selectedStoreObj.storeNameSinhala || selectedStoreObj.storeName}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          isStoreCurrentlyOnline(selectedStoreObj)
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : 'bg-neutral-100 border-neutral-300 text-neutral-600'
                        }`}
                      >
                        {isStoreCurrentlyOnline(selectedStoreObj) ? (
                          <Wifi className="w-3 h-3" />
                        ) : (
                          <WifiOff className="w-3 h-3" />
                        )}
                        <span>{isStoreCurrentlyOnline(selectedStoreObj) ? 'Online' : 'Offline'}</span>
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-600 flex flex-wrap items-center gap-x-2">
                      <span className="font-mono">📞 {selectedStoreObj.displayPhone || selectedStoreObj.storePhone}</span>
                      <span className="font-bold text-orange-700">· භාණ්ඩ වර්ග {filteredProducts.length}</span>
                      {selectedStoreObj.address && <span>· {selectedStoreObj.address}</span>}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  id="selected-store-show-all-btn"
                  onClick={() => {
                    onSelectStore('ALL');
                    onSelectCategory('ALL');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-semibold text-neutral-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  සියලු ආයතන පෙන්වන්න
                </button>
              </div>
            )}

            {/* Stock Warning */}
            {stockWarning && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-amber-800">
                <span>{stockWarning}</span>
                <button
                  type="button"
                  onClick={onDismissStockWarning}
                  className="font-bold text-amber-900 cursor-pointer shrink-0"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Loading / Error / Empty / 5-Column Model 2 Visual Product Grid */}
            {loading ? (
              <div className="py-20 text-center space-y-2.5">
                <RefreshCw className="w-7 h-7 text-orange-500 animate-spin mx-auto" />
                <p className="text-sm text-neutral-500 font-medium">Online භාණ්ඩ ලැයිස්තුව පූරණය වෙමින් පවතී...</p>
              </div>
            ) : error ? (
              <div className="p-6 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-3 max-w-lg mx-auto">
                <p className="text-sm text-rose-700 font-medium">{error}</p>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-xs font-bold text-white cursor-pointer"
                >
                  නැවත උත්සාහ කරන්න
                </button>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="py-12 px-5 rounded-xl bg-neutral-50 border border-neutral-200 text-center space-y-3.5 max-w-lg mx-auto">
                <Store className="w-9 h-9 text-neutral-400 mx-auto" />
                <h3 className="text-sm sm:text-base font-bold text-neutral-800">
                  {stores.length === 0
                    ? 'තවමත් කිසිදු ආයතනයක් Online Store හි ලියාපදිංචි වී නැත'
                    : selectedStoreObj && selectedStoreObj.itemCount === 0
                    ? `මෙම ආයතනය (${selectedStoreObj.storeNameSinhala || selectedStoreObj.storeName}) සඳහා තවමත් Online භාණ්ඩ එක් කර නැත`
                    : products.length === 0
                    ? 'ලියාපදිංචි ආයතන වල විකිණීමට තොග භාණ්ඩ තවම එක් කර නැත'
                    : 'සෙවුමට ගැළපෙන භාණ්ඩ හමු නොවීය'}
                </h3>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  {searchQuery
                    ? 'වෙනත් වචනයක් හෝ වෙනත් ආයතනයක් තෝරා බලන්න.'
                    : 'අදාළ ආයතනයේ තොග කළමනාකරණය තුළ විකුණුම් මිල (> 0) සහ තොග (> 0) ඇති භාණ්ඩ එක් කළ විගස මෙහි දිස්වේ.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {isOwnerSession && (
                    <button
                      type="button"
                      id="online-store-empty-add-product-btn"
                      onClick={onOpenAddProductModal}
                      className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>භාණ්ඩයක් එක් කරන්න</span>
                    </button>
                  )}
                  {!isOwnerSession && onOpenShopLogin && (
                    <button
                      type="button"
                      id="online-store-empty-shop-login-btn"
                      onClick={onOpenShopLogin}
                      className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Store className="w-3.5 h-3.5" />
                      <span>වෙළඳසැලට පිවිස භාණ්ඩ එක් කරන්න</span>
                    </button>
                  )}
                  <button
                    type="button"
                    id="online-store-empty-refresh-btn"
                    onClick={onRefresh}
                    className="px-4 py-2 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div
                  id="online-store-model2-product-grid"
                  className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5"
                >
                  {visibleProducts.map((product) => {
                    const inCartQty = getCartQuantity(product.storePhone, product.id);
                    const evalQty = inCartQty > 0 ? inCartQty : 1;
                    const pricing = getProductPricingDetails(product, evalQty);
                    const ownerStore = storeByPhoneMap.get(cleanPhoneDigits(product.storePhone) || product.storePhone);
                    const ownerOnline = isStoreCurrentlyOnline(ownerStore);
                    const isOut = Number(product.stockQuantity || 0) <= 0;
                    const isLowStock = !isOut && Number(product.stockQuantity || 0) <= 5;
                    const imgSrc = resolveProductImg(product);

                    return (
                      <article
                        key={getCartKey(product.storePhone, product.id)}
                        className={`group relative bg-white rounded-lg border border-neutral-400 hover:border-orange-500 transition-all flex flex-col overflow-hidden ${
                          isOut ? 'opacity-70' : ''
                        }`}
                      >
                        {/* Quantity in Cart Indicator (top-left orange badge) */}
                        {inCartQty > 0 && (
                          <span className="absolute top-1.5 left-1.5 z-10 min-w-[22px] h-5 px-1.5 rounded-md bg-orange-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                            {Number.isInteger(inCartQty) ? inCartQty : inCartQty.toFixed(2)}
                          </span>
                        )}

                        {/* Store Attribution Dot (top-right when viewing ALL stores) */}
                        {selectedStorePhone === 'ALL' && (
                          <span
                            title={`${product.storeNameSinhala || product.storeName} (${ownerOnline ? 'Online' : 'Offline'})`}
                            className="absolute top-1.5 right-1.5 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/95 border border-neutral-200 text-[9px] font-semibold text-neutral-600 max-w-[65%] shadow-sm"
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                ownerOnline ? 'bg-emerald-500' : 'bg-neutral-400'
                              }`}
                            />
                            <span className="truncate">{product.storeNameSinhala || product.storeName}</span>
                          </span>
                        )}

                        {/* Product Image Area */}
                        <div
                          onClick={() => !isOut && onAddToCart(product)}
                          className="relative w-full h-28 sm:h-32 flex items-center justify-center p-2 bg-white cursor-pointer"
                        >
                          <img
                            src={imgSrc}
                            alt={getLocalizedItemName(product, language)}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={() => {
                              const direct = normalizeProductImageUrl(product.imageUrl);
                              if (direct && !brokenUrls[direct]) {
                                setBrokenUrls((prev) => ({ ...prev, [direct]: true }));
                              } else {
                                const cached = getEffectiveItemImage(
                                  { id: product.id, barcode: product.barcode, nameSinhala: product.nameSinhala, nameEnglish: product.nameEnglish, imageUrl: product.imageUrl },
                                  product.storePhone
                                );
                                if (cached && !brokenUrls[cached]) {
                                  setBrokenUrls((prev) => ({ ...prev, [cached]: true }));
                                }
                              }
                            }}
                            className="w-full h-full object-contain rounded"
                          />

                          {isOwnerSession &&
                            onEditProductImage &&
                            (canManageAllStoreImages ||
                              (ownerStorePhone &&
                                cleanPhoneDigits(product.storePhone) === cleanPhoneDigits(ownerStorePhone))) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditProductImage(product);
                                }}
                                title="පින්තූරය එක් කරන්න / වෙනස් කරන්න (Edit Image)"
                                className="absolute bottom-1.5 right-1.5 z-10 w-6 h-6 rounded-md bg-white/95 border border-neutral-300 text-neutral-600 hover:text-orange-600 hover:border-orange-400 flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                        </div>

                        {/* Product Info (Name · Orange Price · Small Stock) */}
                        <div className="px-2 pt-1.5 pb-2 border-t border-neutral-100 flex-1 flex flex-col justify-between gap-1.5 bg-white">
                          <div className="space-y-0.5 text-center">
                            <h3 className="text-xs font-semibold text-neutral-700 leading-tight line-clamp-2 min-h-[30px] flex items-center justify-center">
                              <span>{getLocalizedItemName(product, language)}</span>
                            </h3>
                            <div className="flex items-baseline justify-between gap-1 px-0.5">
                              <span className="text-xs font-bold text-orange-600 tabular-nums whitespace-nowrap">
                                {pricing.activePrice > 0 ? `Rs. ${formatLKR(pricing.activePrice)}` : '—'}
                              </span>
                              <span
                                className={`text-[9px] sm:text-[10px] tabular-nums whitespace-nowrap truncate ${
                                  isOut
                                    ? 'text-rose-500 font-semibold'
                                    : isLowStock
                                    ? 'text-amber-600 font-semibold'
                                    : 'text-neutral-500 font-medium'
                                }`}
                                title={isSi ? 'පවතින තොග ප්‍රමාණය' : 'Available Stock'}
                              >
                                {isOut
                                  ? isSi
                                    ? 'තොග නැත'
                                    : 'Out'
                                  : `${formatStock(product)} ${product.unit}`}
                              </span>
                            </div>
                          </div>

                          {/* Compact Wholesale Tier Buttons (only when configured) */}
                          {pricing.isWholesaleActive && pricing.sortedTiers.length > 0 && (
                            <div className="flex flex-wrap gap-1 justify-center">
                              {pricing.sortedTiers.slice(0, 2).map((tier) => {
                                const canPick = product.stockQuantity >= tier.minQty;
                                return (
                                  <button
                                    key={tier.id || tier.minQty}
                                    type="button"
                                    disabled={!canPick}
                                    onClick={() => onSetCartQtyExact(product, tier.minQty)}
                                    className="px-1.5 py-0.5 rounded bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 text-[9px] font-bold tabular-nums disabled:opacity-40 cursor-pointer"
                                  >
                                    {tier.minQty}+ · Rs.{formatLKR(tier.unitPrice)}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Add / Quantity Controls */}
                          {inCartQty > 0 ? (
                            <div className="flex items-center justify-between gap-1 bg-orange-50 border border-orange-300 rounded-md p-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateCartQty(
                                    product.storePhone,
                                    product.id,
                                    product.isWeighed ? -0.25 : -1
                                  )
                                }
                                className="w-7 h-7 rounded bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 flex items-center justify-center cursor-pointer"
                                aria-label="අඩු කරන්න"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-[11px] font-bold text-orange-700 tabular-nums">
                                {inCartQty} {product.unit}
                              </span>
                              <button
                                type="button"
                                disabled={inCartQty >= product.stockQuantity}
                                onClick={() =>
                                  onUpdateCartQty(
                                    product.storePhone,
                                    product.id,
                                    product.isWeighed ? 0.25 : 1
                                  )
                                }
                                className="w-7 h-7 rounded bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                                aria-label="වැඩි කරන්න"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : isOut ? (
                            <button
                              type="button"
                              disabled
                              className="w-full py-1.5 rounded-md bg-neutral-100 text-rose-500 text-[11px] font-semibold cursor-not-allowed"
                            >
                              තොග අවසන්
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onAddToCart(product)}
                              className="w-full py-1.5 rounded-md bg-orange-500 hover:bg-orange-600 active:scale-[0.98] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {filteredProducts.length > visibleLimit && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((prev) => prev + 60)}
                      className="px-5 py-2 rounded-lg border border-neutral-400 bg-white hover:bg-neutral-50 text-neutral-700 text-xs font-semibold cursor-pointer"
                    >
                      තවත් භාණ්ඩ පෙන්වන්න ({filteredProducts.length - visibleLimit})
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* RIGHT SIDE: Sticky White Order Cart Sidebar on Desktop (matches Model 2 POS) */}
        <aside className="hidden lg:flex w-[340px] xl:w-[370px] shrink-0 flex-col bg-white border-l border-neutral-200 h-full overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-orange-600" />
              <h3 className="text-sm font-bold text-neutral-900">
                ඔබේ ඇණවුම ({cartItemCount})
              </h3>
            </div>
            {groupedCartByStore.length > 1 && (
              <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded">
                වෙළඳසැල් {groupedCartByStore.length}
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-neutral-400 gap-2 py-12 text-center px-4">
                <ShoppingBag className="w-9 h-9 text-neutral-300" />
                <p className="text-xs font-medium text-neutral-500">
                  භාණ්ඩ කූඩය හිස්ය — වම් පැත්තෙන් භාණ්ඩ click කර එක් කරන්න.
                </p>
              </div>
            ) : (
              groupedCartByStore.map((group, gIdx) => (
                <div key={group.storePhone} className="rounded-lg border border-neutral-200 overflow-hidden bg-white">
                  <div className="px-3 py-2 bg-neutral-50 border-b border-neutral-200 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-neutral-800 truncate">
                      {groupedCartByStore.length > 1 ? `#${gIdx + 1} ` : ''}
                      {group.storeName}
                    </span>
                    <span className="font-mono font-bold text-orange-600 tabular-nums shrink-0">
                      Rs. {formatLKR(group.subtotal)}
                    </span>
                  </div>
                  <div className="divide-y divide-neutral-100">
                    {group.lines.map((line) => {
                      const p = line.product;
                      const pricing = getProductPricingDetails(p, line.quantity);
                      const lineTotal = Math.round(pricing.activePrice * line.quantity * 100) / 100;
                      return (
                        <div key={getCartKey(p.storePhone, p.id)} className="p-2.5 flex items-center gap-2">
                          <img
                            src={resolveProductImg(p)}
                            alt={getLocalizedItemName(p, language)}
                            className="w-10 h-10 rounded object-contain border border-neutral-200 bg-white shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-neutral-800 truncate">
                              {getLocalizedItemName(p, language)}
                            </div>
                            <div className="text-[11px] text-neutral-500 tabular-nums">
                              Rs. {formatLKR(pricing.activePrice)} × {line.quantity}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="text-xs font-bold text-neutral-800 tabular-nums">
                              Rs. {formatLKR(lineTotal)}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateCartQty(p.storePhone, p.id, p.isWeighed ? -0.25 : -1)
                                }
                                className="w-6 h-6 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 flex items-center justify-center cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={line.quantity >= p.stockQuantity}
                                onClick={() =>
                                  onUpdateCartQty(p.storePhone, p.id, p.isWeighed ? 0.25 : 1)
                                }
                                className="w-6 h-6 rounded bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdateCartQty(p.storePhone, p.id, -line.quantity)}
                                className="w-6 h-6 rounded text-rose-500 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                                title="ඉවත් කරන්න"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-3.5 border-t border-neutral-200 bg-neutral-50 space-y-2.5 shrink-0">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-neutral-600">මුළු එකතුව</span>
              <span className="text-xl font-black text-orange-600 tabular-nums">
                Rs. {formatLKR(cartTotalAmount)}
              </span>
            </div>
            <button
              type="button"
              id="online-store-model2-checkout-btn"
              disabled={cart.length === 0}
              onClick={onOpenCart}
              className="w-full py-3 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-sm"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>ඇණවුම තහවුරු කරන්න (Checkout)</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Floating Orange Cart Summary Bar */}
      {cartItemCount > 0 && !isCartOpen && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-neutral-300 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-lg">
          <button
            type="button"
            onClick={onOpenCart}
            className="w-full py-3 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold flex items-center justify-between cursor-pointer"
          >
            <span>කූඩය බලන්න ({cartItemCount} භාණ්ඩ)</span>
            <span className="font-mono tabular-nums">Rs. {formatLKR(cartTotalAmount)}</span>
          </button>
        </div>
      )}
    </div>
  );
};
