import React, { useEffect, useState } from 'react';
import {
  X,
  Upload,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  PackagePlus,
} from 'lucide-react';
import { APP_VERSION } from '../version';
import { useLanguage } from '../context/LanguageContext';

interface PatchStatus {
  active: boolean;
  version: string;
  builtInVersion: string;
  installedAt: string;
}

interface PatchBridge {
  isAvailable: () => boolean;
  getPlatform?: () => string;
  getStatus: () => PatchStatus | string | Promise<PatchStatus>;
  pickAndApplyPatch: () =>
    | { success?: boolean; pending?: boolean; cancelled?: boolean; version?: string; message?: string }
    | string
    | Promise<{ success?: boolean; pending?: boolean; cancelled?: boolean; version?: string; message?: string }>;
  resetPatch: () =>
    | { success?: boolean; version?: string; message?: string }
    | string
    | Promise<{ success?: boolean; version?: string; message?: string }>;
}

function getPatchBridge(): PatchBridge | null {
  if (typeof window === 'undefined') return null;
  const b = (window as any).ODMartOfflinePatch;
  if (!b || typeof b.isAvailable !== 'function' || typeof b.pickAndApplyPatch !== 'function') {
    return null;
  }
  try {
    return b.isAvailable() ? (b as PatchBridge) : null;
  } catch {
    return null;
  }
}

function parseMaybeJson<T>(val: T | string): T {
  if (typeof val === 'string') {
    return JSON.parse(val) as T;
  }
  return val;
}

function formatPatchError(code: string, isSi: boolean): string {
  switch (code) {
    case 'INVALID_PATCH_NO_INDEX':
    case 'INVALID_PATCH_HTML':
      return isSi
        ? 'මෙය නිවැරදි Patch ZIP file එකක් නොවේ (index.html හමු නොවීය).'
        : 'This is not a valid Patch ZIP file (index.html missing).';
    case 'WRONG_APP_PATCH':
      return isSi
        ? 'මෙම Patch file එක මෙම app එකට අදාළ නොවේ.'
        : 'This Patch ZIP does not belong to this app.';
    case 'PATH_TRAVERSAL':
    case 'UNSAFE_LINK':
      return isSi
        ? 'ආරක්ෂක දෝෂයක් නිසා මෙම ZIP file එක ප්‍රතික්ෂේප කරන ලදී.'
        : 'Rejected due to unsafe file paths inside the ZIP.';
    case 'PATCH_TOO_LARGE':
    case 'TOO_MANY_FILES':
      return isSi
        ? 'Patch ZIP file එක ප්‍රමාණය ඉක්මවා ඇත.'
        : 'Patch ZIP exceeds allowed size or file limit.';
    default:
      return isSi
        ? `Patch update කිරීම අසාර්ථක විය (${code || 'Error'}). කරුණාකර OD-MART-POS-Offline-PATCH ZIP file එක නැවත තෝරන්න.`
        : `Patch update failed (${code || 'Error'}). Please select a valid OD-MART-POS-Offline-PATCH ZIP file.`;
  }
}

interface OfflinePatchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OfflinePatchModal: React.FC<OfflinePatchModalProps> = ({ isOpen, onClose }) => {
  const { language } = useLanguage();
  const isSi = language === 'si';
  const bridge = getPatchBridge();

  const [status, setStatus] = useState<PatchStatus>({
    active: false,
    version: APP_VERSION,
    builtInVersion: APP_VERSION,
    installedAt: '',
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const loadStatus = async () => {
    if (!bridge) return;
    try {
      const raw = await Promise.resolve(bridge.getStatus());
      const parsed = parseMaybeJson<PatchStatus>(raw);
      if (parsed && parsed.version) {
        setStatus(parsed);
      }
    } catch {}
  };

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    loadStatus();

    const handleAndroidPatchEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setBusy(false);
      if (detail.cancelled) {
        return;
      }
      if (detail.success) {
        const ver = detail.version || '';
        setNotice({
          type: 'success',
          text: isSi
            ? `✅ Patch ${ver ? `v${ver} ` : ''}සාර්ථකව ස්ථාපනය විය! ඇප් එක reload වෙමින් පවතී...`
            : `✅ Patch ${ver ? `v${ver} ` : ''}installed successfully! Reloading app...`,
        });
        loadStatus();
      } else {
        setNotice({
          type: 'error',
          text: formatPatchError(String(detail.message || ''), isSi),
        });
      }
    };

    window.addEventListener('odmart_patch_result', handleAndroidPatchEvent);
    return () => {
      window.removeEventListener('odmart_patch_result', handleAndroidPatchEvent);
    };
  }, [isOpen, isSi]);

  if (!isOpen) return null;

  const platformLabel =
    bridge?.getPlatform?.() === 'android'
      ? 'Android Offline APK'
      : bridge?.getPlatform?.() === 'windows'
      ? 'Windows Offline PC'
      : 'Offline App';

  const handleApplyPatch = async () => {
    if (!bridge || busy) return;
    setBusy(true);
    setNotice({
      type: 'info',
      text: isSi
        ? 'OD-MART-POS-Offline-PATCH-*.zip file එක තෝරන්න...'
        : 'Select OD-MART-POS-Offline-PATCH-*.zip file...',
    });

    try {
      const raw = await Promise.resolve(bridge.pickAndApplyPatch());
      const res = parseMaybeJson<{
        success?: boolean;
        pending?: boolean;
        cancelled?: boolean;
        version?: string;
        message?: string;
      }>(raw);

      if (res?.pending) {
        // Android native picker will emit `odmart_patch_result` when done
        return;
      }
      setBusy(false);
      if (res?.cancelled) {
        setNotice(null);
        return;
      }
      if (res?.success) {
        const ver = res.version || '';
        setNotice({
          type: 'success',
          text: isSi
            ? `✅ Patch ${ver ? `v${ver} ` : ''}සාර්ථකව ස්ථාපනය විය! ඇප් එක reload වෙමින් පවතී...`
            : `✅ Patch ${ver ? `v${ver} ` : ''}installed successfully! Reloading app...`,
        });
        await loadStatus();
      } else {
        setNotice({
          type: 'error',
          text: formatPatchError(String(res?.message || ''), isSi),
        });
      }
    } catch (err: any) {
      setBusy(false);
      setNotice({
        type: 'error',
        text: formatPatchError(String(err?.message || ''), isSi),
      });
    }
  };

  const handleResetPatch = async () => {
    if (!bridge || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const raw = await Promise.resolve(bridge.resetPatch());
      const res = parseMaybeJson<{ success?: boolean; version?: string; message?: string }>(raw);
      setBusy(false);
      if (res?.success) {
        setNotice({
          type: 'success',
          text: isSi
            ? `✅ මුල් App version එකට (v${res.version || status.builtInVersion}) මාරු වෙමින් පවතී...`
            : `✅ Reverting to built-in version (v${res.version || status.builtInVersion})...`,
        });
        await loadStatus();
      } else {
        setNotice({
          type: 'error',
          text: formatPatchError(String(res?.message || ''), isSi),
        });
      }
    } catch (err: any) {
      setBusy(false);
      setNotice({
        type: 'error',
        text: formatPatchError(String(err?.message || ''), isSi),
      });
    }
  };

  const formattedInstalledDate = status.installedAt
    ? (() => {
        try {
          return new Date(status.installedAt).toLocaleString();
        } catch {
          return '';
        }
      })()
    : '';

  return (
    <div
      id="offline-patch-modal-overlay"
      className="fixed inset-0 z-[120] bg-black/80 flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-slate-900 border border-emerald-500/50 rounded-2xl shadow-2xl overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <PackagePlus className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">
                {isSi ? 'කුඩා Patch Update (~1–2 MB)' : 'Small Patch Update (~1–2 MB)'}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">{platformLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
            title={isSi ? 'වසන්න' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 flex flex-col gap-3 text-xs">
          {/* Current Version Box */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10.5px] text-slate-400 font-semibold">
                {isSi ? 'වත්මන් Version එක' : 'Current Version'}
              </div>
              <div className="text-base font-black text-emerald-400 font-mono">
                v{status.version || APP_VERSION}
              </div>
              {status.active && formattedInstalledDate && (
                <div className="text-[10px] text-sky-300 mt-0.5">
                  {isSi ? `Patch යෙදූ වේලාව: ${formattedInstalledDate}` : `Patched: ${formattedInstalledDate}`}
                </div>
              )}
            </div>
            <span
              className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border ${
                status.active
                  ? 'bg-sky-950/80 border-sky-500/50 text-sky-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              {status.active ? (isSi ? 'Patch සක්‍රීයයි' : 'Patch Active') : isSi ? 'මුල් App' : 'Built-in'}
            </span>
          </div>

          {!bridge ? (
            <div className="bg-amber-950/60 border border-amber-500/40 rounded-xl p-3 text-amber-200 leading-relaxed flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {isSi
                  ? 'මෙම පහසුකම ක්‍රියාත්මක වන්නේ නව v2.9.25 (හෝ ඊට පසු) Offline PC EXE / Android APK install කළ පසුවයි. එක් වරක් v2.9.25 install කළ පසු, ඉදිරියේදී කුඩා PATCH .zip file එකෙන්ම update කළ හැක.'
                  : 'Install v2.9.25+ Offline PC EXE or Android APK once to enable lightweight PATCH .zip updates.'}
              </span>
            </div>
          ) : (
            <>
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-1.5 text-slate-200 leading-relaxed">
                <div className="font-bold text-slate-100">
                  {isSi ? 'සම්පූර්ණ App එක download නොකර Update කරන ආකාරය:' : 'How to apply a small patch update:'}
                </div>
                <ol className="list-decimal list-inside space-y-1 text-[11.5px] text-slate-300">
                  <li>
                    {isSi
                      ? 'GitHub වෙතින් OD-MART-POS-Offline-PATCH-ZIP (~1–2 MB) download කර extract කරන්න (.zip එක extract නොකර ඇතුළේ PATCH-*.zip එක තබාගන්න).'
                      : 'Download OD-MART-POS-Offline-PATCH-ZIP from GitHub and keep the inner PATCH-*.zip file.'}
                  </li>
                  <li>
                    {isSi
                      ? 'පහත "Patch ZIP තෝරා Update කරන්න" ඔබා එම .zip file එක තෝරන්න.'
                      : 'Tap "Choose Patch ZIP & Update" below and select the .zip file.'}
                  </li>
                </ol>
              </div>

              {notice && (
                <div
                  className={`px-3 py-2 rounded-xl border text-[11.5px] font-semibold flex items-start gap-2 ${
                    notice.type === 'success'
                      ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200'
                      : notice.type === 'error'
                      ? 'bg-rose-950/80 border-rose-500/50 text-rose-200'
                      : 'bg-sky-950/80 border-sky-500/50 text-sky-200'
                  }`}
                >
                  {notice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : notice.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  ) : (
                    <Loader2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5 animate-spin" />
                  )}
                  <span>{notice.text}</span>
                </div>
              )}

              <button
                type="button"
                id="offline-patch-apply-btn"
                onClick={handleApplyPatch}
                disabled={busy}
                className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all active:scale-95"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>
                  {busy
                    ? isSi
                      ? 'Update වෙමින් පවතී...'
                      : 'Applying update...'
                    : isSi
                    ? 'Patch ZIP තෝරා Update කරන්න'
                    : 'Choose Patch ZIP & Update'}
                </span>
              </button>

              {status.active && (
                <button
                  type="button"
                  id="offline-patch-reset-btn"
                  onClick={handleResetPatch}
                  disabled={busy}
                  className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 text-slate-200 text-[11.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {isSi
                      ? `මුල් Version එකට යන්න (v${status.builtInVersion})`
                      : `Reset to Built-in (v${status.builtInVersion})`}
                  </span>
                </button>
              )}
            </>
          )}

          {/* Safety note */}
          <div className="pt-2 border-t border-slate-800 flex items-start gap-1.5 text-[10.5px] text-emerald-300/90">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
            <span>
              {isSi
                ? 'ඔබේ බිල්පත්, තොග සහ පාරිභෝගික දත්ත කිසිවක් මැකෙන්නේ නැත. (Native Bluetooth/Android වෙනසක් ආවොත් පමණක් නව APK එකක් අවශ්‍ය වේ.)'
                : 'Your bills, stock, and customer data remain completely untouched. (Only native Bluetooth/Android changes require a full APK.)'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
