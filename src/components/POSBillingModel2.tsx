import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Item, CartItem, StoreSettings, PaymentMethod, CreditCustomer } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { getLocalizedItemName } from '../utils/bluetoothPrinter';
import {
  buildAutoImageQuery,
  getCachedItemImageAcrossPartitions,
  getEffectiveItemImage,
  getFallbackImageTopic,
  getFallbackProductSvgDataUrl,
  isItemImageManualLocked,
  markAutoImageTried,
  normalizeProductImageUrl,
  searchProductImagesApi,
  setCachedItemImage,
  setItemImageManualLock,
  wasAutoImageTriedRecently,
} from '../utils/productImages';
import { cleanPhoneDigits, getActiveStorePhone } from '../utils/storage';
import { saveItemImagesBatch } from '../utils/syncService';
import { ProductImagePickerModal } from './ProductImagePickerModal';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Wallet,
  CreditCard,
  Globe,
  Banknote,
  ShoppingCart,
  Clock,
  Tag,
  ImagePlus,
  Loader2,
  Pencil,
  Check,
  User,
  Phone,
  X,
  ArrowLeft,
  QrCode,
  MapPin,
  Upload,
  Hash,
  Landmark,
} from 'lucide-react';

interface POSBillingModel2Props {
  items: Item[];
  cart: CartItem[];
  storeSettings: StoreSettings;
  language: 'si' | 'en';
  billingPriceType: 'retail' | 'wholesale';
  onSwitchPriceType: (t: 'retail' | 'wholesale') => void;
  onSwitchToModel1: () => void;
  onAddItemToCart: (item: Item) => void;
  onBarcodeSubmit: (code: string) => void;
  onOpenCamera: () => void;
  onUpdateCartQty: (index: number, newQty: number) => void;
  onRemoveCartItem: (index: number) => void;
  onEditCartItem: (index: number) => void;
  onClearCart: () => void;
  onHoldBill: () => void;
  heldBillsCount: number;
  onOpenHeldBills: () => void;
  onOpenDiscountModal: () => void;
  subtotal: number;
  calculatedDiscount: number;
  taxTotal: number;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (m: PaymentMethod) => void;
  cashTendered: string;
  setCashTendered: (v: string) => void;
  changeDue: number;
  customerName: string;
  setCustomerName: (v: string) => void;
  customerPhone: string;
  setCustomerPhone: (v: string) => void;
  customerAddress: string;
  setCustomerAddress: (v: string) => void;
  paymentReference: string;
  setPaymentReference: (v: string) => void;
  lankaQrUrl: string;
  onUploadLankaQr: (file: File) => void;
  customersList: CreditCustomer[];
  onCheckout: (autoPrint: boolean, overrideMethod?: PaymentMethod) => void;
  hasLastCompletedBill: boolean;
  onPrintLastBill: () => void;
  onUpdateItemImage: (item: Item, newImageUrl: string | null) => void;
  scanStatusMessage: { text: string; type: 'success' | 'error' | 'info' } | null;
  onDismissStatus: () => void;
}

export const POSBillingModel2: React.FC<POSBillingModel2Props> = ({
  items,
  cart,
  storeSettings,
  language,
  billingPriceType,
  onSwitchPriceType,
  onSwitchToModel1,
  onAddItemToCart,
  onBarcodeSubmit,
  onUpdateCartQty,
  onRemoveCartItem,
  onEditCartItem,
  onClearCart,
  onHoldBill,
  heldBillsCount,
  onOpenHeldBills,
  onOpenDiscountModal,
  subtotal,
  calculatedDiscount,
  taxTotal,
  grandTotal,
  paymentMethod,
  setPaymentMethod,
  cashTendered,
  setCashTendered,
  changeDue,
  customerName,
  setCustomerName,
  customerPhone,
  setCustomerPhone,
  customerAddress,
  setCustomerAddress,
  paymentReference,
  setPaymentReference,
  lankaQrUrl,
  onUploadLankaQr,
  customersList,
  onCheckout,
  hasLastCompletedBill,
  onPrintLastBill,
  onUpdateItemImage,
  scanStatusMessage,
  onDismissStatus,
}) => {
  const [searchText, setSearchText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [showPayOptions, setShowPayOptions] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [pickerItem, setPickerItem] = useState<Item | null>(null);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [autoFetching, setAutoFetching] = useState(false);
  const [autoFetchProgress, setAutoFetchProgress] = useState<{ done: number; total: number } | null>(null);
  const [editingQtyIdx, setEditingQtyIdx] = useState<Record<number, string>>({});
  const [visibleLimit, setVisibleLimit] = useState(60);
  const autoRunRef = useRef(false);
  const syncedCachedKeysRef = useRef<Set<string>>(new Set());
  const searchSubmitRef = useRef<(raw: string) => void>(() => {});

  const getName = (it?: Partial<Item> | null) => getLocalizedItemName(it, language);

  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.category && String(it.category).trim()) set.add(String(it.category).trim());
    });
    return ['All', ...Array.from(set).sort()];
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((it) => {
      if (selectedCategory !== 'All' && String(it.category || '') !== selectedCategory) return false;
      if (!q) return true;
      return (
        String(it.nameSinhala || '').toLowerCase().includes(q) ||
        String(it.nameEnglish || '').toLowerCase().includes(q) ||
        String(it.barcode || '').toLowerCase().includes(q) ||
        String(it.itemNumber || '').includes(q)
      );
    });
  }, [items, selectedCategory, searchText]);

  const visibleItems = useMemo(() => filteredItems.slice(0, visibleLimit), [filteredItems, visibleLimit]);

  useEffect(() => {
    setVisibleLimit(60);
  }, [searchText, selectedCategory]);

  // Reset pay options when cart becomes empty
  useEffect(() => {
    if (cart.length === 0) {
      setShowPayOptions(false);
    }
  }, [cart.length]);

  // Backfill any cached or local Model 2 images to each item's real owning store DB on server so Online Stores show them immediately
  useEffect(() => {
    if (!items || items.length === 0) return;
    const batchesByStore = new Map<string, Array<{ id?: string; barcode?: string; imageUrl: string | null }>>();
    const activePhone = cleanPhoneDigits(getActiveStorePhone()) || getActiveStorePhone();
    for (const it of items) {
      if (!it) continue;
      const targetPhone = cleanPhoneDigits(it.storePhone) || activePhone;
      const resolvedUrl =
        normalizeProductImageUrl(it.imageUrl) ||
        getCachedItemImageAcrossPartitions(it.id, it.barcode, targetPhone);
      if (!resolvedUrl) continue;
      const syncKey = `${targetPhone}::${it.id}::${resolvedUrl}`;
      if (syncedCachedKeysRef.current.has(syncKey)) continue;
      syncedCachedKeysRef.current.add(syncKey);
      const batch = batchesByStore.get(targetPhone) || [];
      batch.push({ id: it.id, barcode: it.barcode, imageUrl: resolvedUrl });
      batchesByStore.set(targetPhone, batch);
    }
    for (const [targetPhone, batch] of batchesByStore.entries()) {
      if (batch.length > 0) {
        void saveItemImagesBatch(batch, targetPhone);
      }
    }
  }, [items]);

  const resolveImgSrc = (it: Item) => {
    const eff = getEffectiveItemImage(it, it.storePhone);
    if (eff && !brokenUrls[eff]) return eff;
    return getFallbackProductSvgDataUrl(it);
  };

  // Automatic background image fetcher (processes all visible items missing real photos)
  const runAutoImageFetch = async (onlyMissingForce = false) => {
    if (autoRunRef.current) return;
    const pool = onlyMissingForce ? filteredItems : visibleItems;
    const targets = pool
      .filter((it) => {
        if (isItemImageManualLocked(it.id, it.barcode, it.storePhone)) return false;
        const eff = getEffectiveItemImage(it, it.storePhone);
        if (eff && !brokenUrls[eff]) return false;
        if (!onlyMissingForce && wasAutoImageTriedRecently(it.id)) return false;
        return Boolean(
          buildAutoImageQuery(it) ||
            getFallbackImageTopic(it) ||
            (it.barcode && it.barcode.replace(/\D/g, '').length >= 8)
        );
      })
      .slice(0, onlyMissingForce ? 60 : 60);

    if (targets.length === 0) return;

    autoRunRef.current = true;
    setAutoFetching(true);
    setAutoFetchProgress({ done: 0, total: targets.length });

    let done = 0;
    let cursor = 0;
    const activePhone = cleanPhoneDigits(getActiveStorePhone()) || getActiveStorePhone();
    const foundByStore = new Map<string, Array<{ id?: string; barcode?: string; imageUrl: string | null }>>();
    const CONCURRENCY = 3;

    const worker = async () => {
      while (autoRunRef.current) {
        const idx = cursor++;
        if (idx >= targets.length) break;
        const it = targets[idx];
        if (isItemImageManualLocked(it.id, it.barcode, it.storePhone)) {
          done += 1;
          setAutoFetchProgress({ done, total: targets.length });
          continue;
        }
        markAutoImageTried(it.id);
        const q = buildAutoImageQuery(it);
        const fb = getFallbackImageTopic(it);
        const cands = await searchProductImagesApi(q, it.barcode, fb);
        const url = normalizeProductImageUrl(cands[0]?.url);
        const targetPhone = cleanPhoneDigits(it.storePhone) || activePhone;
        if (url && !isItemImageManualLocked(it.id, it.barcode, targetPhone)) {
          setCachedItemImage(it.id, it.barcode, url, targetPhone);
          const batch = foundByStore.get(targetPhone) || [];
          batch.push({ id: it.id, barcode: it.barcode, imageUrl: url });
          foundByStore.set(targetPhone, batch);
          onUpdateItemImage(it, url);
        }
        done += 1;
        setAutoFetchProgress({ done, total: targets.length });
        await new Promise((r) => setTimeout(r, 60));
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
      );
      for (const [targetPhone, batch] of foundByStore.entries()) {
        if (batch.length > 0) {
          void saveItemImagesBatch(batch, targetPhone);
        }
      }
    } finally {
      autoRunRef.current = false;
      setAutoFetching(false);
      setTimeout(() => setAutoFetchProgress(null), 1500);
    }
  };

  // Automatically fetch missing product images for visible cards as user browses/searches
  const visibleMissingKey = useMemo(
    () =>
      visibleItems
        .filter(
          (it) =>
            !isItemImageManualLocked(it.id, it.barcode, it.storePhone) &&
            !getEffectiveItemImage(it, it.storePhone) &&
            !wasAutoImageTriedRecently(it.id)
        )
        .map((it) => it.id)
        .slice(0, 60)
        .join(','),
    [visibleItems]
  );

  useEffect(() => {
    if (!visibleMissingKey) return;
    const timer = setTimeout(() => {
      runAutoImageFetch(false).catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleMissingKey]);

  useEffect(() => {
    return () => {
      autoRunRef.current = false;
    };
  }, []);

  const executeSearchSubmit = (raw: string) => {
    const q = raw.trim();
    if (!q) return;
    const exactBc = items.find((it) => String(it.barcode || '').trim().toLowerCase() === q.toLowerCase());
    if (exactBc) {
      onAddItemToCart(exactBc);
      setSearchText('');
      return;
    }
    if (filteredItems.length === 1) {
      onAddItemToCart(filteredItems[0]);
      setSearchText('');
      return;
    }
    onBarcodeSubmit(q);
    setSearchText('');
  };

  searchSubmitRef.current = executeSearchSubmit;

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('sahanya_pos_model2_state_sync', {
        detail: { priceType: billingPriceType, searchText },
      })
    );
  }, [billingPriceType, searchText]);

  useEffect(() => {
    const onSearchChange = (e: Event) => {
      const detail = (e as CustomEvent<{ value?: string }>).detail;
      const next = typeof detail?.value === 'string' ? detail.value : '';
      setSearchText((prev) => (prev === next ? prev : next));
    };
    const onSearchSubmit = (e: Event) => {
      const detail = (e as CustomEvent<{ value?: string }>).detail;
      const raw = typeof detail?.value === 'string' ? detail.value : '';
      searchSubmitRef.current(raw);
    };
    const onPriceTypeChange = (e: Event) => {
      const detail = (e as CustomEvent<{ priceType?: 'retail' | 'wholesale' }>).detail;
      if (detail?.priceType === 'retail' || detail?.priceType === 'wholesale') {
        onSwitchPriceType(detail.priceType);
      }
    };
    const onRequestSync = () => {
      window.dispatchEvent(
        new CustomEvent('sahanya_pos_model2_state_sync', {
          detail: { priceType: billingPriceType, searchText },
        })
      );
    };

    window.addEventListener('sahanya_pos_model2_search_change', onSearchChange);
    window.addEventListener('sahanya_pos_model2_search_submit', onSearchSubmit);
    window.addEventListener('sahanya_pos_model2_price_type_change', onPriceTypeChange);
    window.addEventListener('sahanya_pos_model2_request_sync', onRequestSync);
    return () => {
      window.removeEventListener('sahanya_pos_model2_search_change', onSearchChange);
      window.removeEventListener('sahanya_pos_model2_search_submit', onSearchSubmit);
      window.removeEventListener('sahanya_pos_model2_price_type_change', onPriceTypeChange);
      window.removeEventListener('sahanya_pos_model2_request_sync', onRequestSync);
    };
  }, [billingPriceType, onSwitchPriceType, searchText]);

  const handlePayNowClick = () => {
    if (cart.length === 0) return;
    setShowPayOptions(true);
  };

  const handlePaymentChoice = (method: PaymentMethod) => {
    setPaymentMethod(method);
  };

  const handlePrintButtonClick = () => {
    if (cart.length > 0) {
      onCheckout(true, paymentMethod);
      setShowPayOptions(false);
      setMobileCartOpen(false);
    } else if (hasLastCompletedBill) {
      onPrintLastBill();
    }
  };

  const totalItemsQty = cart.reduce((acc, c) => acc + (Number(c.quantity) || 0), 0);

  const matchingCustomers = useMemo(() => {
    const p = customerPhone.trim().toLowerCase();
    const n = customerName.trim().toLowerCase();
    if (!p && !n) return [];
    return customersList
      .filter(
        (c) =>
          (p && String(c.phone || '').toLowerCase().includes(p)) ||
          (n && String(c.name || '').toLowerCase().includes(n))
      )
      .slice(0, 4);
  }, [customersList, customerPhone, customerName]);

  // Dedicated Payment & Print view after clicking PAY NOW:
  // Show ONLY payment method selector and Print button on the dashboard
  if (showPayOptions && cart.length > 0) {
    return (
      <div
        id="pos-model2-payment-only-view"
        className="bg-white text-neutral-800 w-full min-h-[calc(100dvh-64px)] lg:min-h-[calc(100vh-68px)] flex flex-col items-center justify-center p-4 sm:p-6 border-t border-neutral-200"
      >
        <div className="w-full max-w-lg bg-white border border-neutral-300 rounded-xl p-5 sm:p-6 shadow-sm space-y-5">
          {/* Minimal Back + Total Header */}
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-neutral-200">
            <button
              type="button"
              id="pos-model2-back-to-bill-btn"
              onClick={() => setShowPayOptions(false)}
              className="flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-neutral-900 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>ආපසු</span>
            </button>
            <div className="text-right">
              <div className="text-[11px] font-medium text-neutral-500">Total</div>
              <div className="text-2xl font-extrabold text-orange-600 tabular-nums leading-tight">
                Rs. {formatLKR(grandTotal)}
              </div>
            </div>
          </div>

          {/* Payment Methods (මුදලට / ණයට / Card / Online) */}
          <div className="space-y-3">
            <div className="text-xs font-bold text-neutral-700">
              {language === 'si' ? 'ගෙවීම් ක්‍රමය තෝරන්න' : 'Select Payment Method'}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { id: 'cash' as PaymentMethod, label: 'මුදලට', icon: Banknote },
                { id: 'credit' as PaymentMethod, label: 'ණයට', icon: Wallet },
                { id: 'card' as PaymentMethod, label: 'LankaQR', icon: QrCode },
                { id: 'online' as PaymentMethod, label: 'Online', icon: Globe },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = paymentMethod === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    id={`pos-model2-pay-${opt.id}-btn`}
                    onClick={() => handlePaymentChoice(opt.id)}
                    className={`py-4 px-2 rounded-xl border-2 text-xs font-bold flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      active
                        ? 'bg-orange-50 border-orange-500 text-orange-700'
                        : 'bg-white border-neutral-300 text-neutral-700 hover:border-orange-400 hover:bg-orange-50/40'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="whitespace-nowrap">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Compact Cash Input (shown only when Cash selected) */}
            {paymentMethod === 'cash' && (
              <div className="p-3 rounded-lg border border-neutral-300 bg-neutral-50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-neutral-700">ලැබුණු මුදල (Rs.)</span>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    autoFocus
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handlePrintButtonClick();
                      }
                    }}
                    placeholder={formatLKR(grandTotal)}
                    className="w-36 px-3 py-1.5 text-right text-sm font-bold tabular-nums rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-600">ඉතිරි මුදල (Change):</span>
                  <span className="font-bold text-orange-600 tabular-nums text-sm">
                    Rs. {formatLKR(changeDue)}
                  </span>
                </div>
              </div>
            )}

            {/* Credit Customer Input: Phone, Name & Address */}
            {paymentMethod === 'credit' && (
              <div className="p-3 rounded-lg border border-neutral-300 bg-neutral-50 space-y-2">
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="දුරකථන අංකය *"
                    className="w-full pl-8 pr-2.5 py-2 text-xs rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="ණයකරුගේ නම *"
                    className="w-full pl-8 pr-2.5 py-2 text-xs rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="pos-model2-credit-address-input"
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="ණයකරුගේ ලිපිනය (Address)"
                    className="w-full pl-8 pr-2.5 py-2 text-xs rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
                {matchingCustomers.length > 0 && (
                  <div className="border border-neutral-200 rounded-md bg-white divide-y divide-neutral-100 max-h-28 overflow-y-auto">
                    {matchingCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCustomerPhone(c.phone || '');
                          setCustomerName(c.name || '');
                          setCustomerAddress(c.address || '');
                        }}
                        className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-orange-50 flex items-center justify-between cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-neutral-800 truncate">{c.name}</div>
                          {c.address && (
                            <div className="text-[10px] text-neutral-500 truncate">{c.address}</div>
                          )}
                        </div>
                        <span className="text-neutral-500 tabular-nums ml-2 shrink-0">{c.phone}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* LankaQR Payment Panel: QR Code Image + Reference No. */}
            {paymentMethod === 'card' && (
              <div className="p-3 rounded-lg border border-neutral-300 bg-neutral-50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-orange-600" />
                    <span>LankaQR ගෙවීම</span>
                  </span>
                  <label className="text-[11px] font-semibold px-2.5 py-1 rounded-md border border-neutral-300 bg-white hover:bg-orange-50 hover:border-orange-400 text-neutral-700 flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-orange-600" />
                    <span>{lankaQrUrl ? 'QR වෙනස් කරන්න' : 'QR උඩුගත කරන්න'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onUploadLankaQr(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {lankaQrUrl ? (
                  <div className="flex justify-center">
                    <div className="w-48 h-48 rounded-xl bg-white p-2 border border-neutral-300 flex items-center justify-center">
                      <img
                        src={lankaQrUrl}
                        alt="LankaQR Code"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="py-6 px-3 rounded-xl bg-white border border-dashed border-neutral-400 flex flex-col items-center justify-center text-center gap-1.5">
                    <QrCode className="w-10 h-10 text-neutral-300" />
                    <span className="text-xs text-neutral-500 font-medium">
                      ඉහත බොත්තමෙන් ඔබගේ LankaQR රූපය උඩුගත කරන්න
                    </span>
                  </div>
                )}

                <div className="relative">
                  <Hash className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="pos-model2-lankaqr-ref-input"
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Reference No. (යොමු අංකය)"
                    className="w-full pl-8 pr-2.5 py-2 text-xs font-mono rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>
            )}

            {/* Online Payment Panel: Reference No. + Phone Number */}
            {paymentMethod === 'online' && (
              <div className="p-3 rounded-lg border border-neutral-300 bg-neutral-50 space-y-2">
                {(() => {
                  const hasBankDetails = Boolean(
                    storeSettings.bankName ||
                      storeSettings.bankBranch ||
                      storeSettings.bankAccountNumber ||
                      storeSettings.bankAccountName
                  );
                  return (
                    <div className="bg-white border border-neutral-300 rounded-md p-2.5 text-xs space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-neutral-800 border-b border-neutral-200 pb-1">
                        <Landmark className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span>බැංකු ගිණුම් විස්තර</span>
                      </div>
                      {hasBankDetails ? (
                        <div className="space-y-0.5 text-xs">
                          {storeSettings.bankName && (
                            <div className="flex justify-between gap-2">
                              <span className="text-neutral-500 shrink-0">බැංකුව:</span>
                              <span className="text-neutral-800 font-semibold text-right break-words">
                                {storeSettings.bankName}
                              </span>
                            </div>
                          )}
                          {storeSettings.bankBranch && (
                            <div className="flex justify-between gap-2">
                              <span className="text-neutral-500 shrink-0">ශාඛාව:</span>
                              <span className="text-neutral-800 font-medium text-right break-words">
                                {storeSettings.bankBranch}
                              </span>
                            </div>
                          )}
                          {storeSettings.bankAccountNumber && (
                            <div className="flex justify-between gap-2">
                              <span className="text-neutral-500 shrink-0">ගිණුම් අංකය:</span>
                              <span className="text-orange-600 font-mono font-bold text-right select-all break-all">
                                {storeSettings.bankAccountNumber}
                              </span>
                            </div>
                          )}
                          {storeSettings.bankAccountName && (
                            <div className="flex justify-between gap-2">
                              <span className="text-neutral-500 shrink-0">ගිණුම් හිමියා:</span>
                              <span className="text-neutral-800 font-medium text-right break-words">
                                {storeSettings.bankAccountName}
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-amber-700 leading-snug">
                          ආයතනයේ සැකසුම් → බැංකු ගිණුම් විස්තර තුළ බැංකු තොරතුරු ඇතුළත් කරන්න.
                        </p>
                      )}
                    </div>
                  );
                })()}
                <div className="relative">
                  <Hash className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="pos-model2-online-ref-input"
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Reference No. (යොමු අංකය / Slip No.)"
                    className="w-full pl-8 pr-2.5 py-2 text-xs font-mono rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="pos-model2-online-phone-input"
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="දුරකථන අංකය (Phone No.)"
                    className="w-full pl-8 pr-2.5 py-2 text-xs rounded-md border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* PRINT Button */}
          <button
            type="button"
            id="pos-model2-print-btn"
            onClick={handlePrintButtonClick}
            className="w-full py-3.5 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Printer className="w-5 h-5" />
            <span>Print</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white text-neutral-800 w-full h-[calc(100dvh-64px)] lg:h-[calc(100vh-68px)] min-h-[500px] flex flex-col lg:flex-row overflow-hidden border-t border-neutral-200">
      {/* LEFT SIDE: White Product Grid (5 square icons per row on desktop, 2 on phones) */}
      <div className="flex-1 min-w-0 flex flex-col bg-white h-full overflow-hidden">
        {/* Compact Top Controls (Search, Scan & Retail/Wholesale live in Navbar) */}
        <div className="px-2.5 sm:px-3 py-2 border-b border-neutral-200 bg-white flex flex-col gap-2 shrink-0">
          {/* Category Filter Tabs + Count + Auto Image */}
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-orange-500 text-white'
                        : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                    }`}
                  >
                    {cat === 'All' ? (language === 'si' ? 'සියල්ල' : 'All') : cat}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-neutral-500 whitespace-nowrap tabular-nums">
                {filteredItems.length} භාණ්ඩ
              </span>
              <button
                type="button"
                id="pos-model2-auto-image-btn"
                disabled={autoFetching}
                onClick={() => runAutoImageFetch(true)}
                className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-orange-50 hover:border-orange-400 text-neutral-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-70"
                title="භාණ්ඩ සඳහා ස්වයංක්‍රීයව පින්තූර එක් කරන්න"
              >
                {autoFetching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5 text-orange-600" />
                )}
                <span className="hidden sm:inline">
                  {autoFetchProgress ? `Images ${autoFetchProgress.done}/${autoFetchProgress.total}` : 'Auto Image'}
                </span>
              </button>
            </div>
          </div>

          {/* Status Message */}
          {scanStatusMessage && (
            <div
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between border ${
                scanStatusMessage.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : scanStatusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-orange-50 border-orange-200 text-orange-800'
              }`}
            >
              <span className="truncate">{scanStatusMessage.text}</span>
              <button type="button" onClick={onDismissStatus} className="ml-2 text-neutral-500 hover:text-neutral-800 cursor-pointer">
                ✕
              </button>
            </div>
          )}
        </div>

        {/* 5-Column Square Product Grid on Pure White Background */}
        <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 pb-24 lg:pb-4 bg-white">
          {visibleItems.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-neutral-500 gap-2">
              <Search className="w-8 h-8 text-neutral-300" />
              <p className="text-sm font-medium">ගැලපෙන භාණ්ඩ හමු නොවීය</p>
              {searchText && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setSelectedCategory('All');
                  }}
                  className="text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
                >
                  සියලු භාණ්ඩ පෙන්වන්න
                </button>
              )}
            </div>
          ) : (
            <>
              <div
                id="pos-model2-product-grid"
                className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5"
              >
                {visibleItems.map((it) => {
                  const stockQty = Number(it.stockQuantity) || 0;
                  const isOut = stockQty <= 0;
                  const minAlert = Number(it.minStockAlert) || 0;
                  const isLowStock = !isOut && minAlert > 0 && stockQty <= minAlert;
                  const formattedStock = Number.isInteger(stockQty)
                    ? String(stockQty)
                    : String(Number(stockQty.toFixed(3)));
                  const unitLabel = String(it.unit || '').trim();
                  const activePrice =
                    billingPriceType === 'wholesale' && it.wholesalePrice && it.wholesalePrice > 0
                      ? it.wholesalePrice
                      : it.sellingPrice;
                  const imgSrc = resolveImgSrc(it);
                  const cartCount = cart
                    .filter((c) => c.item.id === it.id)
                    .reduce((sum, c) => sum + c.quantity, 0);

                  return (
                    <div
                      key={it.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onAddItemToCart(it)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onAddItemToCart(it);
                        }
                      }}
                      className={`group relative aspect-square bg-white rounded-lg border border-neutral-400 hover:border-orange-500 active:scale-[0.98] transition-all flex flex-col overflow-hidden cursor-pointer select-none ${
                        isOut ? 'opacity-65' : ''
                      }`}
                    >
                      {/* Edit / Change Image Button (top-right corner — always reachable to swap image) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPickerItem(it);
                        }}
                        title="පින්තූරය වෙනස් කරන්න (Change Image)"
                        className="absolute top-1 right-1 z-10 w-6 h-6 rounded-md bg-white/95 border border-neutral-300 text-neutral-600 hover:text-orange-600 hover:border-orange-400 flex items-center justify-center opacity-90 lg:opacity-70 lg:group-hover:opacity-100 shadow-sm transition-opacity cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>

                      {/* Quantity in Cart Indicator */}
                      {cartCount > 0 && (
                        <span className="absolute top-1 left-1 z-10 min-w-[20px] h-5 px-1 rounded-md bg-orange-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                          {Number.isInteger(cartCount) ? cartCount : cartCount.toFixed(2)}
                        </span>
                      )}

                      {/* Product Thumbnail Image */}
                      <div className="flex-1 min-h-0 w-full flex items-center justify-center p-1.5 sm:p-2 bg-white">
                        <img
                          src={imgSrc}
                          alt={getName(it)}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          onError={() => {
                            const eff = getEffectiveItemImage(it);
                            if (eff && !brokenUrls[eff]) {
                              setBrokenUrls((prev) => ({ ...prev, [eff]: true }));
                            }
                          }}
                          className="w-full h-full object-contain rounded max-h-[88px]"
                        />
                      </div>

                      {/* Product Name (light black / charcoal), Price (orange), & Small Stock Quantity */}
                      <div className="px-1.5 sm:px-2 pb-1.5 sm:pb-2 pt-1 bg-white text-center shrink-0 border-t border-neutral-100">
                        <div className="text-[11px] sm:text-xs font-semibold text-neutral-700 leading-tight line-clamp-2 min-h-[26px] sm:min-h-[28px] flex items-center justify-center">
                          <span>{getName(it)}</span>
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-between gap-1 px-0.5">
                          <span className="text-[11px] sm:text-xs font-bold text-orange-600 tabular-nums whitespace-nowrap">
                            Rs. {formatLKR(activePrice)}
                          </span>
                          <span
                            className={`text-[9px] sm:text-[10px] tabular-nums whitespace-nowrap truncate ${
                              isOut
                                ? 'text-rose-500 font-semibold'
                                : isLowStock
                                ? 'text-amber-600 font-semibold'
                                : 'text-neutral-500 font-medium'
                            }`}
                            title={language === 'si' ? 'පවතින තොග ප්‍රමාණය' : 'Available Stock'}
                          >
                            {isOut
                              ? language === 'si'
                                ? 'තොග නැත'
                                : 'Out'
                              : `${formattedStock}${unitLabel ? ` ${unitLabel}` : ''}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {filteredItems.length > visibleLimit && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 60)}
                    className="px-5 py-2 rounded-lg border border-neutral-400 bg-white hover:bg-neutral-50 text-neutral-700 text-xs font-semibold cursor-pointer"
                  >
                    තවත් භාණ්ඩ පෙන්වන්න ({filteredItems.length - visibleLimit})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Floating Bill Bar */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-neutral-300 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2 shadow-lg">
        <div className="min-w-0">
          <div className="text-[11px] text-neutral-500 tabular-nums">
            අයිතම: {cart.length} · ප්‍රමාණය: {Number.isInteger(totalItemsQty) ? totalItemsQty : totalItemsQty.toFixed(2)}
          </div>
          <div className="text-base font-bold text-orange-600 tabular-nums">
            Rs. {formatLKR(grandTotal)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="px-4 py-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <ShoppingCart className="w-4 h-4" />
          <span>බිල්පත බලන්න</span>
        </button>
      </div>

      {/* RIGHT SIDE: White Bill / Cart Panel */}
      <aside
        className={`${
          mobileCartOpen ? 'fixed inset-0 z-50 flex' : 'hidden lg:flex'
        } lg:static lg:w-[390px] xl:w-[420px] shrink-0 bg-white border-l border-neutral-300 flex-col h-full overflow-hidden`}
      >
        {/* Cart Header */}
        <div className="px-3.5 py-2.5 border-b border-neutral-200 flex items-center justify-between gap-2 bg-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShoppingCart className="w-4 h-4 text-orange-600 shrink-0" />
            <h2 className="text-sm font-bold text-neutral-800 whitespace-nowrap">
              {language === 'si' ? 'බිල්පත' : 'Current Bill'}
            </h2>
            <span className="text-xs text-neutral-500 tabular-nums">
              · {cart.length} {language === 'si' ? 'අයිතම' : 'items'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={heldBillsCount > 0 && cart.length === 0 ? onOpenHeldBills : onHoldBill}
              className="px-2 py-1 rounded-md border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              title="බිල රඳවා තබන්න / කැඳවන්න"
            >
              <Clock className="w-3.5 h-3.5 text-neutral-500" />
              <span>{heldBillsCount > 0 ? `${heldBillsCount}` : 'Hold'}</span>
            </button>
            <button
              type="button"
              onClick={onClearCart}
              disabled={cart.length === 0}
              className="p-1.5 rounded-md border border-neutral-300 bg-white hover:bg-rose-50 hover:border-rose-300 text-neutral-500 hover:text-rose-600 cursor-pointer disabled:opacity-40"
              title="බිල හිස් කරන්න"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="lg:hidden p-1.5 rounded-md border border-neutral-300 text-neutral-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Cart Items List (with Image, Quantity Adjuster, Price) */}
        <div className="flex-1 overflow-y-auto divide-y divide-neutral-200 bg-white">
          {cart.length === 0 ? (
            <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-neutral-400 p-6 text-center gap-2">
              <ShoppingCart className="w-9 h-9 text-neutral-200" />
              <p className="text-xs font-medium text-neutral-500">
                වම්පස භාණ්ඩ Icon මත Click කර බිල්පතට එක් කරන්න
              </p>
            </div>
          ) : (
            cart.map((ci, idx) => {
              const it = ci.item;
              const isWeighed = Boolean(it.isWeighed || it.unit === 'kg' || it.unit === 'g');
              const imgSrc = resolveImgSrc(it);
              const qtyStep = isWeighed ? 0.1 : 1;

              return (
                <div
                  key={`${it.id}-${idx}`}
                  className="px-3 py-2.5 flex items-center gap-2.5 hover:bg-neutral-50 transition-colors"
                >
                  {/* Item Image */}
                  <button
                    type="button"
                    onClick={() => setPickerItem(it)}
                    className="w-11 h-11 rounded-md border border-neutral-300 bg-white p-1 shrink-0 overflow-hidden cursor-pointer hover:border-orange-500"
                    title="පින්තූරය වෙනස් කරන්න"
                  >
                    <img
                      src={imgSrc}
                      alt={getName(it)}
                      referrerPolicy="no-referrer"
                      onError={() => {
                        const eff = getEffectiveItemImage(it);
                        if (eff && !brokenUrls[eff]) {
                          setBrokenUrls((prev) => ({ ...prev, [eff]: true }));
                        }
                      }}
                      className="w-full h-full object-contain"
                    />
                  </button>

                  {/* Name & Unit Price + Quantity Stepper */}
                  <div className="flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => onEditCartItem(idx)}
                      className="text-left w-full text-xs font-semibold text-neutral-700 hover:text-orange-600 leading-tight truncate cursor-pointer block"
                      title="මිල / වට්ටම වෙනස් කරන්න"
                    >
                      {getName(it)}
                    </button>
                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] text-neutral-500 tabular-nums whitespace-nowrap">
                          Rs. {formatLKR(ci.unitPrice)}
                        </span>
                        {(ci.discount || 0) > 0 ? (
                          <button
                            type="button"
                            onClick={() => onEditCartItem(idx)}
                            className="text-left text-[10px] font-semibold text-emerald-700 hover:underline tabular-nums whitespace-nowrap cursor-pointer"
                          >
                            වට්ටම: -Rs. {formatLKR(ci.discount || 0)}
                            {ci.discountPercent ? ` (${ci.discountPercent}%)` : ''}
                          </button>
                        ) : Array.isArray(it.wholesaleTiers) && it.wholesaleTiers.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => onEditCartItem(idx)}
                            className="text-left text-[10px] font-medium text-orange-600 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            ප්‍රමාණ වට්ටම් ඇත
                          </button>
                        ) : null}
                      </div>

                      {/* Qty Adjust Controls */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const next = isWeighed
                              ? Math.max(0.05, Math.round((ci.quantity - qtyStep) * 1000) / 1000)
                              : Math.max(1, ci.quantity - 1);
                            if (ci.quantity <= (isWeighed ? 0.05 : 1)) {
                              onRemoveCartItem(idx);
                            } else {
                              onUpdateCartQty(idx, next);
                            }
                          }}
                          className="w-6 h-6 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingQtyIdx[idx] !== undefined ? editingQtyIdx[idx] : String(ci.quantity)}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!/^\d*\.?\d*$/.test(val)) return;
                            setEditingQtyIdx((p) => ({ ...p, [idx]: val }));
                            const num = parseFloat(val);
                            if (!isNaN(num) && num > 0) onUpdateCartQty(idx, num);
                          }}
                          onBlur={() =>
                            setEditingQtyIdx((p) => {
                              const next = { ...p };
                              delete next[idx];
                              return next;
                            })
                          }
                          className="w-10 text-center text-xs font-bold text-neutral-800 border border-neutral-300 rounded py-0.5 tabular-nums bg-white focus:outline-none focus:border-orange-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = isWeighed
                              ? Math.round((ci.quantity + qtyStep) * 1000) / 1000
                              : ci.quantity + 1;
                            onUpdateCartQty(idx, next);
                          }}
                          className="w-6 h-6 rounded border border-neutral-300 bg-white hover:bg-orange-50 hover:border-orange-400 text-neutral-700 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Line Total + Delete */}
                  <div className="flex flex-col items-end justify-between self-stretch shrink-0">
                    <button
                      type="button"
                      onClick={() => onRemoveCartItem(idx)}
                      className="text-neutral-400 hover:text-rose-600 cursor-pointer p-0.5"
                      title="ඉවත් කරන්න"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <div className="text-xs font-bold text-orange-600 tabular-nums whitespace-nowrap">
                      Rs. {formatLKR(ci.total)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Summary + PAY NOW + Payment Methods + PRINT */}
        <div className="border-t border-neutral-300 bg-white px-3.5 py-3 space-y-2.5 shrink-0">
          {/* Totals Block */}
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-neutral-600">
              <span>Sub Total</span>
              <span className="font-semibold text-neutral-800 tabular-nums">
                Rs. {formatLKR(subtotal)}
              </span>
            </div>

            <div className="flex items-center justify-between text-neutral-600">
              <button
                type="button"
                onClick={onOpenDiscountModal}
                className="flex items-center gap-1 hover:text-orange-600 cursor-pointer font-medium"
              >
                <Tag className="w-3 h-3" />
                <span>Discount</span>
              </button>
              <button
                type="button"
                onClick={onOpenDiscountModal}
                className="font-semibold text-neutral-800 hover:text-orange-600 tabular-nums cursor-pointer"
              >
                - Rs. {formatLKR(calculatedDiscount)}
              </button>
            </div>

            <div className="flex items-center justify-between text-neutral-600">
              <span>Tax ({storeSettings.taxRate || 0}%)</span>
              <span className="font-semibold text-neutral-800 tabular-nums">
                Rs. {formatLKR(taxTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-neutral-200">
              <span className="text-sm font-bold text-neutral-800">Total</span>
              <span className="text-xl font-extrabold text-orange-600 tabular-nums">
                Rs. {formatLKR(grandTotal)}
              </span>
            </div>
          </div>

          {/* When items are added to bill, show ONLY the PAY NOW button */}
          <button
            type="button"
            id="pos-model2-pay-now-btn"
            disabled={cart.length === 0}
            onClick={handlePayNowClick}
            className="w-full py-2.5 px-4 rounded-lg bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white font-bold text-sm tracking-wide transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            PAY NOW
          </button>

          {/* Show Reprint Last Bill only when cart is empty and a previous bill exists */}
          {cart.length === 0 && hasLastCompletedBill && (
            <button
              type="button"
              id="pos-model2-print-btn"
              onClick={handlePrintButtonClick}
              className="w-full py-2 px-4 rounded-lg border border-neutral-400 bg-white hover:bg-neutral-100 text-neutral-800 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 text-neutral-700" />
              <span>Print (අවසන් බිල)</span>
            </button>
          )}
        </div>
      </aside>

      {/* Change Product Image Modal */}
      {pickerItem && (
        <ProductImagePickerModal
          item={pickerItem}
          onSaveImage={(target, newUrl) => {
            const normalizedUrl = normalizeProductImageUrl(newUrl);
            const targetPhone = cleanPhoneDigits(target.storePhone) || cleanPhoneDigits(getActiveStorePhone()) || undefined;
            setItemImageManualLock(target.id, target.barcode, Boolean(normalizedUrl), targetPhone);
            setCachedItemImage(target.id, target.barcode, normalizedUrl, targetPhone);
            if (normalizedUrl) {
              setBrokenUrls((prev) => {
                const next = { ...prev };
                delete next[normalizedUrl];
                return next;
              });
            }
            onUpdateItemImage(target, normalizedUrl);
            void saveItemImagesBatch(
              [{ id: target.id, barcode: target.barcode, imageUrl: normalizedUrl }],
              targetPhone
            );
          }}
          onClose={() => setPickerItem(null)}
        />
      )}
    </div>
  );
};
