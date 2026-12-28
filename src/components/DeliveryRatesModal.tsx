import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bike, Car, Check, Loader2, MapPin, Package, Save, Truck, X } from 'lucide-react';
import { DeliveryRatesConfig, DeliveryVehicleType, StoreSettings } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  cleanPhoneDigits,
  getActiveStorePhone,
  getAuthoritativeNow,
  getEffectiveStorePhone,
  loadStoreSettings,
  saveStoreSettings,
} from '../utils/storage';
import { fetchAndApplyServerDatabase, syncWithServer } from '../utils/syncService';
import {
  calculateDeliveryFee,
  DEFAULT_DELIVERY_RATES,
  DELIVERY_VEHICLE_TYPES,
  isWeightBasedDeliveryVehicle,
  normalizeDeliveryRates,
} from '../utils/deliveryRates';

interface DeliveryRatesModalProps {
  isOpen: boolean;
  settings: StoreSettings;
  activeStorePhone?: string;
  onSave: (updatedSettings: StoreSettings) => void;
  onClose: () => void;
  onBackToPos?: () => void;
  backLabel?: string;
}

const VEHICLE_META: Record<
  DeliveryVehicleType,
  {
    titleSi: string;
    titleEn: string;
    subtitleSi: string;
    subtitleEn: string;
    accentClass: string;
    badgeBgClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  motorcycle: {
    titleSi: 'මෝටර් සයිකල් (Motorcycle)',
    titleEn: 'Motorcycle',
    subtitleSi: 'කුඩා හා ඉක්මන් ඇණවුම් සඳහා',
    subtitleEn: 'For quick small-parcel deliveries',
    accentClass: 'border-sky-500/40 bg-sky-950/20',
    badgeBgClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    icon: Bike,
  },
  threewheeler: {
    titleSi: 'ත්‍රීරෝද රථ (Three-Wheeler)',
    titleEn: 'Three-Wheeler',
    subtitleSi: 'මධ්‍යම ප්‍රමාණයේ නිවසට බෙදාහැරීම් සඳහා',
    subtitleEn: 'For medium grocery & parcel loads',
    accentClass: 'border-amber-500/40 bg-amber-950/20',
    badgeBgClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    icon: Car,
  },
  lorry: {
    titleSi: 'ලොරි රථ (Lorry)',
    titleEn: 'Lorry / Truck',
    subtitleSi: 'විශාල හා තොග ඇණවුම් ප්‍රවාහනය සඳහා',
    subtitleEn: 'For bulk and wholesale deliveries',
    accentClass: 'border-emerald-500/40 bg-emerald-950/20',
    badgeBgClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    icon: Truck,
  },
  courier: {
    titleSi: 'කුරියර් සේවාව (Courier Service)',
    titleEn: 'Courier Service',
    subtitleSi: 'බර (කිලෝග්‍රෑම්) අනුව පාර්සල් යැවීම සඳහා (පළමු කිලෝ 1 + වැඩිවන කිලෝ 1)',
    subtitleEn: 'Weight-based parcel courier (First 1 KG + additional per KG)',
    accentClass: 'border-violet-500/40 bg-violet-950/20',
    badgeBgClass: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
    icon: Package,
  },
};

export const DeliveryRatesModal: React.FC<DeliveryRatesModalProps> = ({
  isOpen,
  settings,
  activeStorePhone,
  onSave,
  onClose,
  onBackToPos,
  backLabel,
}) => {
  const { language } = useLanguage();
  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';

  const [rates, setRates] = useState<DeliveryRatesConfig>(() =>
    settings.deliveryRates ? normalizeDeliveryRates(settings.deliveryRates) : DEFAULT_DELIVERY_RATES
  );
  const [previewKm, setPreviewKm] = useState<number>(3);
  const [previewKg, setPreviewKg] = useState<number>(3);
  const [isSaving, setIsSaving] = useState(false);
  const [isRefreshingRemote, setIsRefreshingRemote] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeVehicleFilter, setActiveVehicleFilter] = useState<'all' | DeliveryVehicleType>('all');
  const hasLocalEditsRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      hasLocalEditsRef.current = false;
      return;
    }
    setActiveVehicleFilter('all');

    hasLocalEditsRef.current = false;
    setRates(
      settings.deliveryRates
        ? normalizeDeliveryRates(settings.deliveryRates)
        : DEFAULT_DELIVERY_RATES
    );
    setSavedNotice(null);
    setErrorMsg(null);

    let cancelled = false;
    const targetPhone = getEffectiveStorePhone(activeStorePhone || getActiveStorePhone());
    if (targetPhone && (typeof navigator === 'undefined' || navigator.onLine)) {
      setIsRefreshingRemote(true);
      fetchAndApplyServerDatabase(targetPhone)
        .then((ok) => {
          if (cancelled || !ok) return;
          const freshSettings = loadStoreSettings(targetPhone);
          onSave(freshSettings);
          if (!hasLocalEditsRef.current && freshSettings.deliveryRates) {
            setRates(normalizeDeliveryRates(freshSettings.deliveryRates));
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsRefreshingRemote(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeStorePhone]);

  useEffect(() => {
    if (isOpen && !hasLocalEditsRef.current && settings.deliveryRates) {
      setRates(normalizeDeliveryRates(settings.deliveryRates));
    }
  }, [isOpen, settings.deliveryRates]);

  if (!isOpen) return null;

  const updateVehicleField = (
    vehicle: DeliveryVehicleType,
    field: 'enabled' | 'firstKmRate' | 'additionalKmRate',
    value: boolean | string
  ) => {
    hasLocalEditsRef.current = true;
    setRates((prev) => {
      const current = prev[vehicle] || { enabled: false, firstKmRate: 0, additionalKmRate: 0 };
      if (field === 'enabled') {
        return {
          ...prev,
          [vehicle]: {
            ...current,
            enabled: Boolean(value),
          },
        };
      }
      const parsed = Math.max(0, parseFloat(String(value || '0')) || 0);
      const shouldAutoEnable = parsed > 0 ? true : current.enabled;
      return {
        ...prev,
        [vehicle]: {
          ...current,
          enabled: shouldAutoEnable,
          [field]: parsed,
        },
      };
    });
    setSavedNotice(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setSavedNotice(null);

    try {
      const phone = cleanPhoneDigits(activeStorePhone || getActiveStorePhone()) || getEffectiveStorePhone();
      const nowIso = getAuthoritativeNow().toISOString();
      const normalizedRates: DeliveryRatesConfig = {
        ...normalizeDeliveryRates(rates),
        updatedAt: nowIso,
      };
      const baseSettings = loadStoreSettings(phone);
      const nextSettings: StoreSettings = {
        ...baseSettings,
        ...settings,
        deliveryRates: normalizedRates,
      };

      saveStoreSettings(nextSettings, phone);
      onSave(nextSettings);
      hasLocalEditsRef.current = false;

      // Clear local cached online catalog so same-device/PWA storefronts never show stale rates
      try {
        localStorage.removeItem('sahanya_online_catalog_cache_v1');
      } catch {}

      let serverSaved = false;
      try {
        const res = await fetch('/api/online-store/delivery-rates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone,
            deliveryRates: normalizedRates,
          }),
        });
        if (res.ok) {
          const resJson = await res.json().catch(() => null);
          if (resJson?.success) {
            serverSaved = true;
            const resolvedPhone = cleanPhoneDigits(resJson.phone || phone) || phone;
            if (resJson.settings) {
              const mergedNext: StoreSettings = {
                ...nextSettings,
                ...resJson.settings,
                deliveryRates: resJson.deliveryRates || normalizedRates,
              };
              saveStoreSettings(mergedNext, resolvedPhone);
              onSave(mergedNext);
            }
          }
        }
      } catch {}

      const syncRes = await syncWithServer(phone).catch(() => ({ success: false }));
      if (syncRes?.success) {
        serverSaved = true;
      }

      try {
        window.dispatchEvent(new CustomEvent('sahanya_local_data_changed'));
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('sahanya_online_orders_bc');
          bc.postMessage({ type: 'catalog_updated', phone });
          bc.close();
        }
      } catch {}

      if (serverSaved) {
        setSavedNotice(
          isSi
            ? '✓ ප්‍රවාහන ගාස්තු සාර්ථකව සුරකින ලදී! Online ඇණවුම්වලදී පාරිභෝගිකයින්ට දැන් මෙම ගාස්තු පෙනෙනු ඇත.'
            : '✓ Delivery rates saved! Customers will see these rates during online checkout.'
        );
      } else {
        setSavedNotice(
          isSi
            ? '✓ ප්‍රවාහන ගාස්තු මෙම උපාංගයේ සුරකින ලදී. අන්තර්ජාල සම්බන්ධතාවය ඇති විට ස්වයංක්‍රීයව Phone වෙත යාවත්කාලීන වනු ඇත.'
            : '✓ Saved locally. It will sync to the server once online.'
        );
      }
    } catch {
      setErrorMsg(
        isSi
          ? 'ප්‍රවාහන ගාස්තු සුරැකීමට නොහැකි විය. නැවත උත්සාහ කරන්න.'
          : 'Failed to save delivery rates. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      id="delivery-rates-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        id="delivery-rates-modal"
        className="bg-slate-900 border border-slate-700/90 rounded-2xl w-full max-w-4xl max-h-[94vh] overflow-hidden shadow-2xl flex flex-col text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBackToPos && (
              <button
                type="button"
                onClick={onBackToPos}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{backLabel || (isSi ? 'ආපසු' : 'Back')}</span>
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-rose-700 flex items-center justify-center text-white shrink-0 shadow">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                  {isSi
                    ? 'Online ප්‍රවාහන හා කුරියර් ගාස්තු සැකසීම'
                    : 'Online Delivery & Courier Rates'}
                </h2>
                {isRefreshingRemote && (
                  <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {isSi
                  ? 'රථවාහන සඳහා 1km + වැඩිවන 1km ගාස්තු සහ කුරියර් (Courier) සඳහා පළමු 1kg + වැඩිවන 1kg ගාස්තු'
                  : 'Set 1st km + extra km for vehicles, and 1st kg + extra kg rates for courier'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            title={isSi ? 'වසන්න' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Mode Switcher Bar (Always visible on phone & PC so Courier KG setup never hides below scroll) */}
        <div
          id="delivery-rate-filter-tabs"
          className="px-3.5 sm:px-4 py-2 bg-slate-900/95 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0"
        >
          <button
            type="button"
            id="delivery-filter-tab-all"
            onClick={() => setActiveVehicleFilter('all')}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap cursor-pointer transition-all ${
              activeVehicleFilter === 'all'
                ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
            }`}
          >
            {isSi ? 'සියල්ල (4)' : 'All (4)'}
          </button>
          {DELIVERY_VEHICLE_TYPES.map((vKey) => {
            const meta = VEHICLE_META[vKey];
            const VIcon = meta.icon;
            const isCourierBtn = isWeightBasedDeliveryVehicle(vKey);
            const isSelected = activeVehicleFilter === vKey;
            const isEnabled = Boolean(rates[vKey]?.enabled);
            return (
              <button
                key={`tab-${vKey}`}
                type="button"
                id={`delivery-filter-tab-${vKey}`}
                onClick={() => setActiveVehicleFilter(vKey)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition-all ${
                  isSelected
                    ? isCourierBtn
                      ? 'bg-violet-600 text-white border-violet-300 shadow-sm'
                      : 'bg-orange-600 text-white border-orange-400 shadow-sm'
                    : isCourierBtn
                    ? 'bg-violet-950/60 text-violet-200 border-violet-500/60 hover:bg-violet-900/70'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                <VIcon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {vKey === 'motorcycle'
                    ? isSi
                      ? 'මෝටර් සයිකල්'
                      : 'Motorcycle'
                    : vKey === 'threewheeler'
                    ? isSi
                      ? 'ත්‍රීරෝද'
                      : 'Three-Wheeler'
                    : vKey === 'lorry'
                    ? isSi
                      ? 'ලොරි'
                      : 'Lorry'
                    : isSi
                    ? 'කුරියර් (1kg+)'
                    : 'Courier (1kg+)'}
                </span>
                {isEnabled && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
          <div className={`grid gap-2.5 ${activeVehicleFilter === 'all' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
            {(activeVehicleFilter === 'all' ? DELIVERY_VEHICLE_TYPES : [activeVehicleFilter]).map((vehicleKey) => {
              const meta = VEHICLE_META[vehicleKey];
              const VehicleIcon = meta.icon;
              const isCourier = isWeightBasedDeliveryVehicle(vehicleKey);
              const vRate = rates[vehicleKey] || { enabled: false, firstKmRate: 0, additionalKmRate: 0 };
              const sampleUnits = isCourier ? previewKg : previewKm;
              const sampleFee = calculateDeliveryFee(vRate, sampleUnits);

              return (
                <div
                  key={vehicleKey}
                  id={`delivery-rate-card-${vehicleKey}`}
                  className={`rounded-xl border p-3 transition-all ${
                    vRate.enabled
                      ? meta.accentClass
                      : isCourier
                      ? 'border-violet-500/35 bg-violet-950/15'
                      : 'border-slate-800 bg-slate-950/60 opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.badgeBgClass}`}
                      >
                        <VehicleIcon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{isSi ? meta.titleSi : meta.titleEn}</span>
                          {isCourier && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-600/30 border border-violet-400/50 text-violet-200 shrink-0">
                              KG
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {isSi ? meta.subtitleSi : meta.subtitleEn}
                        </div>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none bg-slate-950/80 border border-slate-700/80 px-2 py-1 rounded-lg shrink-0">
                      <input
                        type="checkbox"
                        id={`delivery-enable-${vehicleKey}`}
                        checked={vRate.enabled}
                        onChange={(e) =>
                          updateVehicleField(vehicleKey, 'enabled', e.target.checked)
                        }
                        className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                      />
                      <span className="text-[11px] font-semibold text-slate-200">
                        {vRate.enabled
                          ? isSi
                            ? 'සක්‍රීයයි'
                            : 'Active'
                          : isSi
                          ? 'අක්‍රීයයි'
                          : 'Disabled'}
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] sm:text-[11px] font-semibold text-slate-300 mb-1">
                        {isCourier
                          ? isSi
                            ? 'පළමු කිලෝ 1 සඳහා ගාස්තුව (රු.)'
                            : 'First 1 KG Charge (Rs.)'
                          : isSi
                          ? 'පළමු කි.මී. 1 සඳහා ගාස්තුව (රු.)'
                          : 'First 1 KM Charge (Rs.)'}
                      </label>
                      <input
                        id={`delivery-first-km-${vehicleKey}`}
                        type="number"
                        min="0"
                        step="1"
                        value={vRate.firstKmRate === 0 ? '' : vRate.firstKmRate}
                        onChange={(e) =>
                          updateVehicleField(vehicleKey, 'firstKmRate', e.target.value)
                        }
                        placeholder="0"
                        className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-sm font-mono font-bold text-white focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] sm:text-[11px] font-semibold text-slate-300 mb-1">
                        {isCourier
                          ? isSi
                            ? 'වැඩිවන සෑම කිලෝ 1 කටම ගාස්තුව (රු.)'
                            : 'Additional Per 1 KG Charge (Rs.)'
                          : isSi
                          ? 'ඉන්පසු සෑම කි.මී. 1 කටම ගාස්තුව (රු.)'
                          : 'Additional Per KM Charge (Rs.)'}
                      </label>
                      <input
                        id={`delivery-extra-km-${vehicleKey}`}
                        type="number"
                        min="0"
                        step="1"
                        value={vRate.additionalKmRate === 0 ? '' : vRate.additionalKmRate}
                        onChange={(e) =>
                          updateVehicleField(vehicleKey, 'additionalKmRate', e.target.value)
                        }
                        placeholder="0"
                        className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-sm font-mono font-bold text-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {vRate.enabled && (
                    <div className="mt-2 pt-1.5 border-t border-slate-800/70 flex items-center justify-between text-[10px] text-slate-300">
                      <span>
                        {isCourier
                          ? isSi
                            ? `උදාහරණ ගණනය (${previewKg} kg බර සඳහා):`
                            : `Sample calculation (${previewKg} kg):`
                          : isSi
                          ? `උදාහරණ ගණනය (${previewKm} km දුර සඳහා):`
                          : `Sample calculation (${previewKm} km):`}
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        {cur} {formatLKR(sampleFee)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Interactive Test Distance & Weight Preview */}
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-300">
                <MapPin className="w-4 h-4 text-orange-400 shrink-0" />
                <span>
                  {isSi
                    ? 'පරීක්ෂණ දුර (KM) අනුව රථවාහන ගාස්තු:'
                    : 'Test vehicle delivery fee by distance (KM):'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 3, 5, 10].map((kmVal) => (
                  <button
                    key={kmVal}
                    type="button"
                    onClick={() => setPreviewKm(kmVal)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border cursor-pointer ${
                      previewKm === kmVal
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    {kmVal} km
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <div className="flex items-center gap-2 text-slate-300">
                <Package className="w-4 h-4 text-violet-400 shrink-0" />
                <span>
                  {isSi
                    ? 'පරීක්ෂණ බර (KG) අනුව කුරියර් ගාස්තු:'
                    : 'Test courier fee by weight (KG):'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 5, 10].map((kgVal) => (
                  <button
                    key={kgVal}
                    type="button"
                    onClick={() => setPreviewKg(kgVal)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border cursor-pointer ${
                      previewKg === kgVal
                        ? 'bg-violet-600 text-white border-violet-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    {kgVal} kg
                  </button>
                ))}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}

          <div className="pt-2 border-t border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              {isSi ? 'වසන්න' : 'Close'}
            </button>
            <button
              type="submit"
              id="save-delivery-rates-btn"
              disabled={isSaving}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{isSi ? 'ගාස්තු සුරකින්න' : 'Save Delivery Rates'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
