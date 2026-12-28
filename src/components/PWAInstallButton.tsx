import React, { useState } from 'react';
import {
  Download,
  Smartphone,
  Laptop,
  Share,
  PlusSquare,
  WifiOff,
  X,
  CheckCircle2,
  MousePointerClick,
  FolderOpen,
  ShieldCheck,
} from 'lucide-react';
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

type InstallTab = 'pc' | 'android' | 'iphone';

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'menu',
  onTriggered,
  storePhone,
  storeSettings,
}) => {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const { language } = useLanguage();
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [activeTab, setActiveTab] = useState<InstallTab>(() => {
    if (typeof navigator !== 'undefined') {
      if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return 'iphone';
      if (/Android/i.test(navigator.userAgent)) return 'android';
    }
    return 'pc';
  });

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

  const handleOpenModal = () => {
    if (isIOS) setActiveTab('iphone');
    else if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)) setActiveTab('android');
    else setActiveTab('pc');
    setShowManualGuide(true);
  };

  const handleQuickInstall = async () => {
    if (canInstall) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setShowManualGuide(false);
        onTriggered?.();
        return;
      }
      if (outcome === 'unavailable') {
        setShowManualGuide(true);
      }
      return;
    }
    handleOpenModal();
  };

  return (
    <>
      {variant === 'navbar' ? (
        <button
          type="button"
          id="pwa-navbar-install-btn"
          onClick={handleOpenModal}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/70 text-white text-[11px] font-bold shadow-md shadow-emerald-900/40 cursor-pointer active:scale-95 transition-all"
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
          <Download className="w-3.5 h-3.5 shrink-0" />
        </button>
      ) : variant === 'menu-tile' ? (
        <button
          id="menu-btn-install-pwa"
          type="button"
          onClick={handleOpenModal}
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
          onClick={handleOpenModal}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/60 text-white text-[11px] font-bold shadow cursor-pointer active:scale-95 transition-all"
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
          className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setShowManualGuide(false)}
        >
          <div
            className="bg-slate-900 border-2 border-emerald-500/70 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-slate-900 px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-white p-1 shadow-lg flex items-center justify-center overflow-hidden shrink-0">
                  <StoreBrandLogo
                    storePhone={resolvedPhone}
                    logoUrl={brandLogo}
                    storeName={brandName}
                    className="w-full h-full"
                    iconClassName="w-7 h-7 text-emerald-600"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-base text-white truncate">
                    {brandName}
                  </h3>
                  <p className="text-xs text-emerald-100 font-semibold truncate">
                    {language === 'si'
                      ? 'ලේසියෙන් Phone සහ PC එකට Install කරන්න'
                      : 'Easy Install for Phone & PC'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManualGuide(false)}
                className="p-2 rounded-xl bg-black/30 hover:bg-black/50 text-white cursor-pointer transition-colors shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {/* Primary One-Click Install button when browser supports it */}
              {canInstall && (
                <button
                  type="button"
                  id="pwa-one-click-install-btn"
                  onClick={handleQuickInstall}
                  className="w-full flex items-center justify-center gap-2.5 py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm shadow-lg shadow-emerald-950/60 cursor-pointer active:scale-[0.98] transition-all"
                >
                  <Download className="w-5 h-5" />
                  <span>
                    {language === 'si'
                      ? 'දැන්ම App එක Install කරන්න (One-Click Install)'
                      : 'Install App Now (One-Click Install)'}
                  </span>
                </button>
              )}

              {/* Device Selector Tabs */}
              <div className="grid grid-cols-3 gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('pc')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    activeTab === 'pc'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Laptop className="w-4 h-4 shrink-0" />
                  <span>Windows PC</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('android')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    activeTab === 'android'
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Smartphone className="w-4 h-4 shrink-0" />
                  <span>Android</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('iphone')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    activeTab === 'iphone'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Share className="w-4 h-4 shrink-0" />
                  <span>iPhone</span>
                </button>
              </div>

              {/* Tab Content */}
              {activeTab === 'pc' && (
                <div className="space-y-3 text-xs">
                  <div className="bg-slate-950 border border-emerald-500/30 rounded-xl p-3.5 space-y-2">
                    <div className="font-bold text-emerald-300 flex items-center gap-1.5 text-sm">
                      <MousePointerClick className="w-4 h-4" />
                      <span>{language === 'si' ? 'Windows Setup (.exe) ක්‍රමය — ලේසිම' : 'Windows Setup (.exe) Installer'}</span>
                    </div>
                    <ol className="space-y-1.5 text-slate-200 list-decimal list-inside leading-relaxed">
                      <li>
                        <strong>OD-MART-POS-Offline-Windows-SETUP-EXE</strong> zip එක extract කරන්න.
                      </li>
                      <li>
                        ඇතුළේ තියෙන <strong>OD-MART-POS-Offline-SETUP-2.9.22.exe</strong> file එක double-click කරන්න.
                      </li>
                      <li>
                        <strong>Next → Install → Finish</strong> buttons click කරන්න. Desktop එකේ icon එකක් හැදිලා app එක auto open වෙයි!
                      </li>
                    </ol>
                    <p className="text-[11px] text-amber-300 flex items-start gap-1.5 pt-1">
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        &ldquo;Windows protected your PC&rdquo; ආවොත්: <strong>More info → Run anyway</strong> click කරන්න.
                      </span>
                    </p>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1">
                    <div className="font-bold text-slate-200 flex items-center gap-1.5">
                      <Laptop className="w-4 h-4 text-emerald-400" />
                      <span>{language === 'si' ? 'Browser එකෙන් (Chrome / Edge)' : 'From Browser (Chrome / Edge)'}</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Address bar එකේ දකුණු පැත්තේ තියෙන <strong>Install App ⊕</strong> icon එක හෝ <strong>⋮ Menu → Install {brandName}</strong> click කරන්න.
                    </p>
                  </div>
                </div>
              )}

              {activeTab === 'android' && (
                <div className="space-y-3 text-xs">
                  <div className="bg-slate-950 border border-sky-500/30 rounded-xl p-3.5 space-y-2">
                    <div className="font-bold text-sky-300 flex items-center gap-1.5 text-sm">
                      <FolderOpen className="w-4 h-4" />
                      <span>{language === 'si' ? 'Android Offline (.apk) ක්‍රමය' : 'Android Offline (.apk) Installer'}</span>
                    </div>
                    <ol className="space-y-1.5 text-slate-200 list-decimal list-inside leading-relaxed">
                      <li>
                        <strong>OD-MART-POS-Offline-Android-APK.zip</strong> එක <strong>විතරක්</strong> extract කරන්න (.apk එක extract කරන්න එපා!).
                      </li>
                      <li>
                        <strong>My Files → Downloads</strong> වලින් <strong>OD-MART-POS-Offline-2.9.22.apk</strong> tap කරන්න.
                      </li>
                      <li>
                        <strong>Settings → Allow from this source</strong> ON කරලා <strong>Install</strong> button එක tap කරන්න.
                      </li>
                    </ol>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1">
                    <div className="font-bold text-slate-200 flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 text-sky-400" />
                      <span>{language === 'si' ? 'Chrome එකෙන් කෙලින්ම' : 'Directly from Chrome'}</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Chrome ඉහළ දකුණු <strong>⋮</strong> menu එක tap කර <strong>&ldquo;Install app&rdquo;</strong> හෝ <strong>&ldquo;Add to Home screen&rdquo;</strong> තෝරන්න.
                    </p>
                  </div>
                </div>
              )}

              {activeTab === 'iphone' && (
                <div className="bg-slate-950 border border-indigo-500/30 rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="font-bold text-indigo-300 flex items-center gap-1.5 text-sm">
                    <Smartphone className="w-4 h-4" />
                    <span>iPhone / iPad (Safari)</span>
                  </div>
                  <p className="text-slate-200 flex items-center gap-2 leading-relaxed">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">1</span>
                    <span>
                      පහළ <Share className="w-4 h-4 text-sky-400 inline shrink-0 mx-0.5" /> <strong>Share</strong> බොත්තම ඔබන්න.
                    </span>
                  </p>
                  <p className="text-slate-200 flex items-center gap-2 leading-relaxed">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">2</span>
                    <span>
                      <PlusSquare className="w-4 h-4 text-emerald-400 inline shrink-0 mx-0.5" /> <strong>&ldquo;Add to Home Screen&rdquo;</strong> තෝරා <strong>Add</strong> ඔබන්න.
                    </span>
                  </p>
                </div>
              )}

              <div className="bg-emerald-950/50 border border-emerald-700/50 rounded-xl p-3 flex items-start gap-2 text-[11px] text-emerald-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  {language === 'si'
                    ? 'Install කළ පසු internet නැතුවම බිල්පත් නිකුත් කිරීම, තොග පරීක්ෂාව සහ Bluetooth/USB මුද්‍රණය වැඩ කරයි.'
                    : 'Once installed, billing, stock lookup, and Bluetooth/USB printing work completely offline.'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowManualGuide(false)}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs cursor-pointer transition-colors"
              >
                {language === 'si' ? 'වසන්න (Close)' : 'Close'}
              </button>
            </div>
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
