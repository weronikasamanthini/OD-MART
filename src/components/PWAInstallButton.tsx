import React, { useState } from 'react';
import { Download, Smartphone, Laptop, Share, PlusSquare, WifiOff, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';
import { useLanguage } from '../context/LanguageContext';
import { StoreSettings } from '../types';
import { StoreBrandLogo } from './StoreBrandLogo';
import { cleanPhoneDigits, getActiveStorePhone, isMasterStore, loadStoreSettings } from '../utils/storage';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'menu' | 'menu-tile';
  onTriggered?: () => void;
  onShareApp?: () => void;
  storePhone?: string;
  storeSettings?: StoreSettings;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'menu',
  onTriggered,
  storePhone,
  storeSettings,
}) => {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const { language } = useLanguage();
  const [showManualGuide, setShowManualGuide] = useState(false);

  const resolvedPhone = cleanPhoneDigits(storePhone || getActiveStorePhone());
  const resolvedSettings = storeSettings || loadStoreSettings(resolvedPhone);
  const isMaster = isMasterStore(resolvedPhone);
  const brandName = isMaster
    ? 'OD MART'
    : (resolvedSettings?.storeNameSinhala && resolvedSettings.storeNameSinhala !== 'මගේ වෙළඳසැල'
        ? resolvedSettings.storeNameSinhala
        : '') ||
      (resolvedSettings?.storeName && resolvedSettings.storeName !== 'මගේ වෙළඳසැල'
        ? resolvedSettings.storeName
        : '') ||
      resolvedPhone ||
      'POS App';
  const brandLogo = isMaster ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' : resolvedSettings?.logoUrl;

  // Never show install prompt if already running as installed standalone app
  if (isInstalled) return null;

  // In navbar variant, only show compact button when browser native prompt is ready (keeps online navbar unchanged otherwise)
  if (variant === 'navbar' && !canInstall && !isIOS) {
    return null;
  }

  const handleInstallClick = async () => {
    if (canInstall) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        onTriggered?.();
        return;
      }
      if (outcome === 'unavailable') {
        setShowManualGuide(true);
      }
      return;
    }
    setShowManualGuide(true);
  };

  return (
    <>
      {variant === 'navbar' ? (
        <button
          type="button"
          id="pwa-navbar-install-btn"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-emerald-950/90 hover:bg-emerald-900 border border-emerald-500/70 text-emerald-200 text-[11px] font-bold shadow-sm cursor-pointer active:scale-95"
          title={
            language === 'si'
              ? `${brandName} PC / Phone වෙත Install කරන්න`
              : `Install ${brandName}`
          }
        >
          <span className="w-4 h-4 rounded bg-white/95 flex items-center justify-center overflow-hidden shrink-0">
            <StoreBrandLogo
              storePhone={resolvedPhone}
              logoUrl={brandLogo}
              storeName={brandName}
              className="w-full h-full"
              iconClassName="w-3 h-3 text-emerald-600"
            />
          </span>
          <span className="hidden sm:inline">{language === 'si' ? 'Install App' : 'Install'}</span>
        </button>
      ) : variant === 'menu-tile' ? (
        <button
          id="menu-btn-install-pwa"
          type="button"
          onClick={handleInstallClick}
          className="group flex flex-col items-center justify-start gap-1.5 p-2 rounded-2xl hover:bg-slate-800/70 transition-all cursor-pointer active:scale-95"
          title={
            language === 'si'
              ? `${brandName} App එක Install කරන්න`
              : `Install ${brandName}`
          }
        >
          <div className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 border border-white/20 shadow-lg flex items-center justify-center text-white group-hover:scale-105 transition-transform overflow-hidden p-1.5">
            <div className="w-full h-full rounded-xl bg-white/95 flex items-center justify-center overflow-hidden p-0.5">
              <StoreBrandLogo
                storePhone={resolvedPhone}
                logoUrl={brandLogo}
                storeName={brandName}
                className="w-full h-full"
                iconClassName="w-6 h-6 text-emerald-600"
              />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-600 border border-white flex items-center justify-center shadow">
              <Download className="w-3 h-3 text-white" />
            </span>
          </div>
          <span className="text-[11px] font-bold text-slate-100 text-center leading-tight line-clamp-2">
            {language === 'si' ? `${brandName} Install` : `Install ${brandName}`}
          </span>
        </button>
      ) : (
        <button
          type="button"
          id="pwa-menu-install-btn"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/60 text-emerald-300 text-[11px] font-bold cursor-pointer active:scale-95"
          title={
            language === 'si'
              ? `${brandName} App එක Install කරන්න`
              : `Install ${brandName}`
          }
        >
          <Download className="w-3.5 h-3.5" />
          <span>{language === 'si' ? `${brandName} Install` : `Install ${brandName}`}</span>
        </button>
      )}

      {showManualGuide && (
        <div
          className="fixed inset-0 z-[120] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setShowManualGuide(false)}
        >
          <div
            className="bg-slate-900 border-2 border-emerald-500/70 rounded-2xl max-w-md w-full p-5 shadow-2xl text-slate-100 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-white/95 border border-emerald-500/40 p-0.5 flex items-center justify-center overflow-hidden shrink-0">
                  <StoreBrandLogo
                    storePhone={resolvedPhone}
                    logoUrl={brandLogo}
                    storeName={brandName}
                    className="w-full h-full"
                    iconClassName="w-6 h-6 text-emerald-600"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-sm text-white truncate">
                    {brandName}
                  </h3>
                  <p className="text-[11px] text-emerald-400 font-semibold truncate">
                    {language === 'si'
                      ? 'App එක Install කරගන්නා ආකාරය (PC & Phone)'
                      : 'Install App for Offline Use (PC & Phone)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManualGuide(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {isIOS ? (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                  <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4" />
                    <span>iPhone / iPad (Safari):</span>
                  </div>
                  <p className="text-slate-300 flex items-center gap-1.5">
                    1. පහළ <Share className="w-4 h-4 text-sky-400 inline shrink-0" /> <strong>Share</strong> බොත්තම ඔබන්න.
                  </p>
                  <p className="text-slate-300 flex items-center gap-1.5">
                    2. <PlusSquare className="w-4 h-4 text-emerald-400 inline shrink-0" /> <strong>"Add to Home Screen"</strong> තෝරා Add කරන්න.
                  </p>
                </div>
              ) : (
                <>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5">
                    <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                      <Laptop className="w-4 h-4" />
                      <span>PC (Chrome / Edge):</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Browser එකේ ඉහළ දකුණු කෙළවරේ (Address Bar තුළ) ඇති <strong>Install App ⊕</strong> අයිකනය හෝ <strong>⋮ Menu → Cast, save, and share → Install {brandName}</strong> ක්ලික් කරන්න.
                    </p>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5">
                    <div className="font-bold text-sky-300 flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4" />
                      <span>Android Phone (Chrome):</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Chrome හි ඉහළ දකුණු <strong>⋮</strong> මෙනුව ඔබා <strong>"Install app"</strong> හෝ <strong>"Add to Home screen"</strong> තෝරන්න.
                    </p>
                  </div>
                </>
              )}

              <div className="bg-emerald-950/40 border border-emerald-700/50 rounded-xl p-2.5 flex items-start gap-2 text-[11px] text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Install කළ පසු අන්තර්ජාලය නොමැතිව (Offline) බිල්පත් නිකුත් කිරීම හා මුද්‍රණය කළ හැකි අතර, අන්තර්ජාලය ලැබුණු වහාම දත්ත ස්වයංක්‍රීයව Sync වේ.
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowManualGuide(false)}
              className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer"
            >
              {language === 'si' ? 'හරි (OK)' : 'OK'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { language } = useLanguage();

  // Completely invisible when online so online UI stays 100% identical
  if (isOnline) return null;

  return (
    <div
      id="pwa-offline-indicator"
      role="status"
      aria-live="polite"
      className="fixed bottom-3 right-3 z-50 no-print flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-950/95 border border-amber-500/80 text-amber-200 text-[11px] font-bold shadow-lg shadow-black/70 select-none"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>
        {language === 'si'
          ? 'Offline මාදිලිය — දත්ත උපාංගයේ සුරැකේ'
          : 'Offline Mode — Saved Locally'}
      </span>
    </div>
  );
};
