import React, { useState, useEffect } from 'react';
import { RefreshCw, CheckCircle2, AlertCircle, ArrowUpCircle } from 'lucide-react';
import {
  initUpdateService,
  applyUpdateSafely,
  isUserInActiveTransaction,
  type UpdateState,
} from '../services/updateService';
import { APP_VERSION } from '../version';

export const UpdateNotification: React.FC = () => {
  const [updateState, setUpdateState] = useState<UpdateState>({
    isChecking: false,
    updateAvailable: false,
    updateReady: false,
    serverVersion: APP_VERSION,
    clientVersion: APP_VERSION,
    hasActiveTransaction: false,
  });

  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const cleanup = initUpdateService((state) => {
      setUpdateState(state);
      if (state.updateAvailable || state.updateReady) {
        setDismissed(false);
      }
    });

    return cleanup;
  }, []);

  if (dismissed) return null;
  if (!updateState.updateAvailable && !updateState.updateReady) return null;

  const inActiveSale = isUserInActiveTransaction();

  const handleManualApply = () => {
    applyUpdateSafely(true);
  };

  return (
    <div
      id="pwa-update-notification-banner"
      className="fixed bottom-4 right-4 z-50 max-w-sm w-full px-4 select-none animate-slideUp pointer-events-auto"
      style={{ animationDuration: '300ms' }}
    >
      <div className="bg-slate-900 border-2 border-emerald-500/80 rounded-2xl shadow-2xl shadow-black/80 p-3.5 flex items-center gap-3 text-slate-100 backdrop-blur-md">
        {updateState.updateReady ? (
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 animate-pulse" />
          </div>
        ) : (
          <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
            <RefreshCw className="w-5 h-5 text-indigo-400 animate-spin" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-xs text-white">
              {updateState.updateReady ? 'App Updated ✓' : 'නව App Update එකක් හමුවිය'}
            </span>
            <span className="text-[10px] font-mono bg-emerald-950 text-emerald-300 border border-emerald-800 px-1.5 py-0.2 rounded">
              v{updateState.serverVersion}
            </span>
          </div>

          <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
            {updateState.updateReady
              ? inActiveSale
                ? 'නව සංස්කරණය සූදානම්. ඔබගේ බිල ආරක්ෂිතයි. බිල අවසන් කළ පසු Update කරන්න.'
                : 'යෙදුම නවතම සංස්කරණයට යාවත්කාලීන විය. පූරණය වෙමින් පවතී...'
              : 'නවතම App Update එකක් තිබේ. Update කරමින් පවතී...'}
          </p>
        </div>

        {inActiveSale ? (
          <button
            type="button"
            onClick={handleManualApply}
            className="shrink-0 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs px-3 py-1.5 rounded-xl shadow transition-all cursor-pointer whitespace-nowrap flex items-center gap-1"
          >
            <ArrowUpCircle className="w-3.5 h-3.5" />
            <span>Update</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleManualApply}
            className="shrink-0 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs px-2.5 py-1.5 rounded-xl shadow transition-all cursor-pointer whitespace-nowrap flex items-center gap-1"
          >
            <span>Reload</span>
          </button>
        )}
      </div>
    </div>
  );
};
