import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  ArrowLeft,
  RefreshCw,
  CheckCircle2,
  Search,
  AlertCircle,
  Power,
  Layers,
  Building2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { MASTER_DEVELOPER_PHONE } from '../utils/security';
import {
  cleanPhoneDigits,
  getLocallyDiscoveredStoresForDirectory,
  loadMasterStoresCache,
  removeAllStoreLocalDataForPhone,
  saveMasterStoresCache,
  SHARED_STORE_PHONE,
} from '../utils/storage';
import { formatLKR } from '../utils/barcodeDecoder';
import { toggleStoreOnlineStoreOnServer, toggleStoreWholesaleOnServer } from '../utils/syncService';
import { OdMartLogo } from './OdMartLogo';
import { StoreBrandLogo } from './StoreBrandLogo';
import { RegisteredStoreInfo } from './MasterStoreDirectoryModal';

interface MasterExtraServicesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBackToPos?: () => void;
}

type ExtraSection = 'store_status' | 'other_services';
type StatusFilter = 'all' | 'online' | 'offline' | 'store_enabled';

export const MasterExtraServicesModal: React.FC<MasterExtraServicesModalProps> = ({
  isOpen,
  onClose,
  onBackToPos,
}) => {
  const [activeSection, setActiveSection] = useState<ExtraSection>('store_status');
  const [stores, setStores] = useState<RegisteredStoreInfo[]>(() => loadMasterStoresCache() || []);
  const [loadingStores, setLoadingStores] = useState(false);
  const [storeSearch, setStoreSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [togglingPhone, setTogglingPhone] = useState<string | null>(null);
  const [togglingWholesaleKey, setTogglingWholesaleKey] = useState<string | null>(null);
  const [wholesaleSearch, setWholesaleSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  const fetchAllStoresStatus = async () => {
    setLoadingStores(true);
    try {
      const res = await fetch(
        `/api/master/all-stores?masterPhone=${encodeURIComponent(MASTER_DEVELOPER_PHONE)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.success && Array.isArray(data.stores)) {
          const deletedSet = new Set<string>(
            Array.isArray(data.deletedPhones)
              ? data.deletedPhones.map((dp: any) => cleanPhoneDigits(dp)).filter(Boolean)
              : []
          );
          for (const dp of deletedSet) {
            removeAllStoreLocalDataForPhone(dp);
          }
          const map = new Map<string, RegisteredStoreInfo>();
          for (const st of data.stores as RegisteredStoreInfo[]) {
            const p = cleanPhoneDigits(st?.phone);
            if (!p || deletedSet.has(p)) continue;
            map.set(p, { ...st, phone: p });
          }
          for (const local of getLocallyDiscoveredStoresForDirectory()) {
            const p = cleanPhoneDigits(local?.phone);
            if (!p || deletedSet.has(p) || map.has(p)) continue;
            const isMaster = p === SHARED_STORE_PHONE;
            map.set(p, {
              phone: p,
              displayPhone: local.displayPhone || p,
              username: local.username || local.storeName || p,
              fileName: `local_${p}`,
              storeName: local.storeName || `වෙළඳසැල (${p})`,
              address: local.address || '',
              logoUrl: local.logoUrl,
              isMasterApp: isMaster,
              isRegisteredStore: !isMaster,
              itemCount: local.itemCount || 0,
              totalStockQuantity: local.totalStockQuantity || 0,
              isOnline: false,
              billCount: local.billCount || 0,
              customerCount: local.customerCount || 0,
              employeeCount: local.employeeCount || 0,
              totalSales: local.totalSales || 0,
              totalProfit: local.totalProfit || 0,
              enableOnlineStore: local.enableOnlineStore !== false,
              hasCustomPassword: Boolean(local.hasCustomPassword || local.loginPassword),
              lastActive: local.lastActive || new Date().toISOString(),
            });
          }
          const mergedList = Array.from(map.values());
          setStores(mergedList);
          saveMasterStoresCache(mergedList);
        }
      }
    } catch {
      showToast('err', 'ආයතන තත්ත්වය ලබා ගැනීමේදී දෝෂයක් ඇති විය.');
    } finally {
      setLoadingStores(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    fetchAllStoresStatus();
  }, [isOpen]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  const registeredNonMasterStores = useMemo(
    () => stores.filter((s) => !s.isMasterApp),
    [stores]
  );

  const onlineStoresCount = useMemo(
    () => registeredNonMasterStores.filter((s) => s.isOnline).length,
    [registeredNonMasterStores]
  );

  const optedInOnlineCount = useMemo(
    () => stores.filter((s) => s.enableOnlineStore !== false).length,
    [stores]
  );

  const totalPendingOrders = useMemo(
    () => stores.reduce((sum, s) => sum + (Number(s.pendingOnlineOrders) || 0), 0),
    [stores]
  );

  const wholesaleEnabledCount = useMemo(
    () => stores.filter((s) => Boolean(s.enableWholesaleTab)).length,
    [stores]
  );

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return stores.filter((s) => {
      if (statusFilter === 'online' && !s.isOnline) return false;
      if (statusFilter === 'offline' && s.isOnline) return false;
      if (statusFilter === 'store_enabled' && s.enableOnlineStore === false) return false;
      if (!q) return true;
      return (
        (s.storeName || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.username || '').toLowerCase().includes(q)
      );
    });
  }, [stores, storeSearch, statusFilter]);

  const filteredWholesaleStores = useMemo(() => {
    const q = wholesaleSearch.trim().toLowerCase();
    if (!q) return stores;
    return stores.filter(
      (s) =>
        (s.storeName || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.username || '').toLowerCase().includes(q)
    );
  }, [stores, wholesaleSearch]);

  const handleToggleStoreOnline = async (st: RegisteredStoreInfo) => {
    if (togglingPhone) return;
    setTogglingPhone(st.phone);
    const nextEnabled = st.enableOnlineStore === false;
    try {
      const result = await toggleStoreOnlineStoreOnServer(nextEnabled, st.phone);
      if (result?.success) {
        setStores((prev) =>
          prev.map((row) =>
            row.phone === st.phone ? { ...row, enableOnlineStore: nextEnabled } : row
          )
        );
        showToast(
          'ok',
          `${st.storeName} — Online Store ${nextEnabled ? 'සක්‍රීය' : 'අක්‍රීය'} කරන ලදී.`
        );
      } else {
        showToast('err', 'Online Store තත්ත්වය වෙනස් කිරීම අසාර්ථක විය.');
      }
    } catch {
      showToast('err', 'සේවාදායකය සමඟ සම්බන්ධ වීමට නොහැකි විය.');
    } finally {
      setTogglingPhone(null);
    }
  };

  const handleToggleWholesaleForStore = async (st: RegisteredStoreInfo) => {
    if (togglingWholesaleKey) return;
    setTogglingWholesaleKey(st.phone);
    const nextEnabled = !Boolean(st.enableWholesaleTab);
    try {
      const result = await toggleStoreWholesaleOnServer(
        nextEnabled,
        st.phone,
        MASTER_DEVELOPER_PHONE
      );
      if (result?.success) {
        setStores((prev) => {
          const updated = prev.map((row) =>
            row.phone === st.phone ? { ...row, enableWholesaleTab: nextEnabled } : row
          );
          saveMasterStoresCache(updated);
          return updated;
        });
        showToast(
          'ok',
          `${st.storeName} සඳහා "තොග විකුණුම්" ටැබය ${nextEnabled ? 'පෙන්වීමට සක්‍රීය' : 'සඟවන ලදී'}.`
        );
      } else {
        showToast('err', 'තොග විකුණුම් ටැබ් තත්ත්වය වෙනස් කිරීම අසාර්ථක විය.');
      }
    } catch {
      showToast('err', 'සේවාදායකය සමඟ සම්බන්ධ වීමට නොහැකි විය.');
    } finally {
      setTogglingWholesaleKey(null);
    }
  };

  const handleToggleWholesaleAll = async (nextEnabled: boolean) => {
    if (togglingWholesaleKey) return;
    setTogglingWholesaleKey('ALL');
    try {
      const result = await toggleStoreWholesaleOnServer(
        nextEnabled,
        'ALL',
        MASTER_DEVELOPER_PHONE
      );
      if (result?.success) {
        setStores((prev) => {
          const updated = prev.map((row) => ({ ...row, enableWholesaleTab: nextEnabled }));
          saveMasterStoresCache(updated);
          return updated;
        });
        showToast(
          'ok',
          nextEnabled
            ? 'සියලු ආයතන වල තොග කළමනාකරණයේ "තොග විකුණුම්" ටැබය පෙන්වීමට සක්‍රීය කරන ලදී.'
            : 'සියලු ආයතන වල තොග කළමනාකරණයෙන් "තොග විකුණුම්" ටැබය සඟවන ලදී.'
        );
      } else {
        showToast('err', 'සියලු ආයතන යාවත්කාලීන කිරීම අසාර්ථක විය.');
      }
    } catch {
      showToast('err', 'සේවාදායකය සමඟ සම්බන්ධ වීමට නොහැකි විය.');
    } finally {
      setTogglingWholesaleKey(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="master-extra-services-modal"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/90 backdrop-blur-sm select-none"
    >
      <div className="relative w-full max-w-6xl h-[92vh] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-slate-100">
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {onBackToPos && (
              <button
                type="button"
                id="extra-services-back-btn"
                onClick={onBackToPos}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>ආපසු</span>
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden p-1 shrink-0">
              <OdMartLogo className="w-full h-full" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                අමතර සේවා
              </h2>
              <div className="text-xs text-slate-400 truncate flex items-center gap-1.5">
                <span>OD MART</span>
                <span aria-hidden="true">·</span>
                <span>Developer Master Admin</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="extra-services-refresh-btn"
              onClick={fetchAllStoresStatus}
              disabled={loadingStores}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${loadingStores ? 'animate-spin' : ''}`} />
              <span>යාවත්කාලීන කරන්න</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="වසන්න"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Two Section Buttons: ආයතන සේවා තත්ත්වය | වෙනත් සේවාවන් */}
        <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              id="extra-btn-store-status"
              onClick={() => setActiveSection('store_status')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                activeSection === 'store_status'
                  ? 'bg-emerald-600 text-white border-emerald-400/70'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              <Building2 className="w-4 h-4" />
              <span>ආයතන සේවා තත්ත්වය</span>
            </button>

            <button
              type="button"
              id="extra-btn-other-services"
              onClick={() => setActiveSection('other_services')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                activeSection === 'other_services'
                  ? 'bg-emerald-600 text-white border-emerald-400/70'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>වෙනත් සේවාවන්</span>
            </button>
          </div>

          <div className="text-xs text-slate-400 font-mono tabular-nums">
            {activeSection === 'store_status'
              ? `ලියාපදිංචි ආයතන: ${registeredNonMasterStores.length} · Online Store: ${optedInOnlineCount}`
              : `තොග විකුණුම් සක්‍රීය ආයතන: ${wholesaleEnabledCount} / ${stores.length}`}
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`px-4 py-2 border-b text-xs font-semibold flex items-center gap-2 shrink-0 ${
              feedback.type === 'ok'
                ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/70 border-rose-500/40 text-rose-200'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Main Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeSection === 'store_status' ? (
            <>
              {/* 4-Column Live Status KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">ලියාපදිංචි ආයතන</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-white">
                    {registeredNonMasterStores.length}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    මුළු ගිණුම්: {stores.length}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">දැනට Online ආයතන</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-emerald-400">
                    {onlineStoresCount}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Offline: {Math.max(0, registeredNonMasterStores.length - onlineStoresCount)}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">Online Store සක්‍රීය</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-sky-400">
                    {optedInOnlineCount}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Online Store පෙන්වන ආයතන
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 font-medium">පොරොත්තු Online ඇණවුම්</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-amber-400">
                    {totalPendingOrders}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    සියලු ආයතන වල පොරොත්තු ඇණවුම්
                  </div>
                </div>
              </div>

              {/* Store Service Status & Online Store Status Table */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg text-xs">
                    {(
                      [
                        { id: 'all', label: `සියල්ල (${stores.length})` },
                        { id: 'online', label: 'Online' },
                        { id: 'offline', label: 'Offline' },
                        { id: 'store_enabled', label: 'Online Store සක්‍රීය' },
                      ] as { id: StatusFilter; label: string }[]
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id)}
                        className={`px-3 py-1.5 rounded-md font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          statusFilter === f.id
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder="නම, දුරකථන අංකය සොයන්න..."
                      className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                    />
                  </div>
                </div>

                {filteredStores.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    {loadingStores ? 'ආයතන තත්ත්වය ලබා ගනිමින් පවතී...' : 'ගැළපෙන ආයතන හමු නොවීය.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[520px]">
                    <table className="w-full text-left text-xs border-collapse min-w-[740px]">
                      <thead className="sticky top-0 z-10 bg-slate-900 border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2.5 px-3">ආයතනය</th>
                          <th className="py-2.5 px-3">දුරකථන / Username</th>
                          <th className="py-2.5 px-3">සේවා තත්ත්වය</th>
                          <th className="py-2.5 px-3 text-right">භාණ්ඩ / බිල්</th>
                          <th className="py-2.5 px-3 text-right">මුළු විකුණුම්</th>
                          <th className="py-2.5 px-3 text-center">පොරොත්තු ඇණවුම්</th>
                          <th className="py-2.5 px-3 text-center">Online Store තත්ත්වය</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredStores.map((st) => {
                          const isOnlineEnabled = st.enableOnlineStore !== false;
                          const pendingCount = Number(st.pendingOnlineOrders) || 0;
                          return (
                            <tr key={st.phone} className="hover:bg-slate-900/70 transition-colors">
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                                    <StoreBrandLogo
                                      storePhone={st.phone}
                                      logoUrl={st.logoUrl}
                                      storeName={st.storeName}
                                      className="w-full h-full"
                                      iconClassName="w-4 h-4 text-slate-400"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-100 truncate max-w-[190px]">
                                      {st.storeName}
                                    </div>
                                    {st.isMasterApp && (
                                      <div className="text-[10px] text-amber-400">Developer Master</div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300">
                                <div>{st.displayPhone || st.phone}</div>
                                <div className="text-[10px] text-slate-500">{st.username || st.phone}</div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`text-xs font-semibold ${
                                    st.isOnline ? 'text-emerald-400' : 'text-slate-400'
                                  }`}
                                >
                                  {st.isOnline ? 'Online' : 'Offline'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                                {st.itemCount || 0} / {st.billCount || 0}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-400 whitespace-nowrap">
                                Rs. {formatLKR(Number(st.totalSales) || 0)}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                                <span className={pendingCount > 0 ? 'text-amber-300 font-bold' : 'text-slate-500'}>
                                  {pendingCount}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={togglingPhone === st.phone}
                                  onClick={() => handleToggleStoreOnline(st)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors ${
                                    isOnlineEnabled
                                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/60'
                                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  <Power className="w-3 h-3" />
                                  <span>{isOnlineEnabled ? 'සක්‍රීයයි' : 'අක්‍රීයයි'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Section 2: වෙනත් සේවාවන් — Control "තොග විකුණුම්" Tab visibility per store or all stores */
            <div className="space-y-4">
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <h3 className="text-sm font-bold text-white">
                    තොග විකුණුම් ටැබය පාලනය (අමතර සේවා)
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    සෑම ආයතනයකම <strong className="text-slate-200">තොග කළමනාකරණය</strong> තුළ ඇති{' '}
                    <strong className="text-emerald-400">"තොග විකුණුම්"</strong> ටැබය අවශ්‍ය විට පමණක් පෙන්වීමට හෝ සැඟවීමට මෙම බොත්තම් භාවිතා කරන්න.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    id="wholesale-enable-all-btn"
                    disabled={togglingWholesaleKey !== null}
                    onClick={() => handleToggleWholesaleAll(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>තොග විකුණුම් ටැබය පෙන්වන්න (සියල්ලට)</span>
                  </button>

                  <button
                    type="button"
                    id="wholesale-disable-all-btn"
                    disabled={togglingWholesaleKey !== null}
                    onClick={() => handleToggleWholesaleAll(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    <span>සියල්ලෙන් සඟවන්න</span>
                  </button>
                </div>
              </div>

              {/* Per-Store Wholesale Tab Visibility Table */}
              <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="text-xs sm:text-sm font-bold text-white">
                    ආයතන අනුව "තොග විකුණුම්" ටැබය පෙන්වීම ({filteredWholesaleStores.length})
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={wholesaleSearch}
                      onChange={(e) => setWholesaleSearch(e.target.value)}
                      placeholder="ආයතනය හෝ දුරකථන අංකය සොයන්න..."
                      className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                    />
                  </div>
                </div>

                {filteredWholesaleStores.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    {loadingStores ? 'ආයතන ලැයිස්තුව පූරණය වෙමින් පවතී...' : 'ආයතන හමු නොවීය.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[500px]">
                    <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                      <thead className="sticky top-0 z-10 bg-slate-900 border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2.5 px-3">ආයතනය</th>
                          <th className="py-2.5 px-3">දුරකථන / Username</th>
                          <th className="py-2.5 px-3 text-center">තොග විකුණුම් ටැබයේ තත්ත්වය</th>
                          <th className="py-2.5 px-3 text-right">පාලනය</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredWholesaleStores.map((st) => {
                          const isWsOn = Boolean(st.enableWholesaleTab);
                          return (
                            <tr key={st.phone} className="hover:bg-slate-900/70 transition-colors">
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                                    <StoreBrandLogo
                                      storePhone={st.phone}
                                      logoUrl={st.logoUrl}
                                      storeName={st.storeName}
                                      className="w-full h-full"
                                      iconClassName="w-4 h-4 text-slate-400"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-100 truncate max-w-[220px]">
                                      {st.storeName}
                                    </div>
                                    {st.isMasterApp && (
                                      <div className="text-[10px] text-amber-400">Developer Master</div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300">
                                <div>{st.displayPhone || st.phone}</div>
                                <div className="text-[10px] text-slate-500">{st.username || st.phone}</div>
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span
                                  className={`text-xs font-semibold ${
                                    isWsOn ? 'text-emerald-400' : 'text-slate-400'
                                  }`}
                                >
                                  {isWsOn ? 'පෙන්වයි (සක්‍රීයයි)' : 'සඟවා ඇත'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  id={`toggle-wholesale-store-${st.phone}`}
                                  disabled={togglingWholesaleKey !== null}
                                  onClick={() => handleToggleWholesaleForStore(st)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border transition-colors ${
                                    isWsOn
                                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/60'
                                      : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                                  }`}
                                >
                                  {isWsOn ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
                                  <span>{isWsOn ? 'සඟවන්න' : 'තොග විකුණුම් පෙන්වන්න'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 shrink-0">
          <span>
            OD MART Developer Master Admin ·{' '}
            <span className="font-mono tabular-nums">{MASTER_DEVELOPER_PHONE}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
          >
            වසන්න
          </button>
        </div>
      </div>
    </div>
  );
};
