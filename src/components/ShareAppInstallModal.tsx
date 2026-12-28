import React, { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Share2,
  Copy,
  Check,
  X,
  Download,
  UserPlus,
  Smartphone,
  Laptop,
  Send,
  Store,
  Users,
  Search,
  CheckCircle2,
  AlertCircle,
  ShoppingBag,
  ArrowLeft,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { StoreSettings } from '../types';
import { StoreBrandLogo } from './StoreBrandLogo';
import {
  getActiveStorePhone,
  getLocalRegisteredAccounts,
  findLocalRegisteredAccount,
  loadStoreSettings,
  cleanPhoneDigits,
  isMasterStore,
  LocalRegisteredAccount,
} from '../utils/storage';

interface ShareAppInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeStorePhone?: string;
  storeSettings?: StoreSettings;
  initialMode?: 'business' | 'new_register' | 'online_store';
  onBackToPos?: () => void;
}

export const ShareAppInstallModal: React.FC<ShareAppInstallModalProps> = ({
  isOpen,
  onClose,
  activeStorePhone,
  storeSettings,
  initialMode = 'business',
  onBackToPos,
}) => {
  const { language } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [recipientPhone, setRecipientPhone] = useState('');
  const [shareMessage, setShareMessage] = useState<string | null>(null);

  // 'business' = Link & QR to log into the registered business account across multiple devices
  // 'new_register' = Link & QR for a completely separate new user to install & register their own store
  // 'online_store' = Standalone Online Store App link & QR code for customers
  const [shareMode, setShareMode] = useState<'business' | 'new_register' | 'online_store'>(initialMode);

  const resolvedActivePhone = cleanPhoneDigits(activeStorePhone || getActiveStorePhone());
  const [selectedStorePhone, setSelectedStorePhone] = useState<string>(resolvedActivePhone);
  const [selectedStoreName, setSelectedStoreName] = useState<string>('');
  const [selectedStoreLogo, setSelectedStoreLogo] = useState<string>('');
  const [localAccounts, setLocalAccounts] = useState<LocalRegisteredAccount[]>([]);

  // Lookup another registered account by name/phone
  const [lookupInput, setLookupInput] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const rawOrigin = typeof window !== 'undefined' ? window.location.origin.replace(/\/+$/, '') : '';
  const publicSharedOrigin = rawOrigin.replace('://ais-dev-', '://ais-pre-');
  const defaultOriginForCurrentEnv = rawOrigin || publicSharedOrigin;
  const [customBaseUrl, setCustomBaseUrl] = useState<string>(() => {
    try {
      const mode = localStorage.getItem('sahanya_share_origin_mode_v2');
      if (mode === 'public' && publicSharedOrigin) return publicSharedOrigin;
      if (mode === 'custom') {
        const saved = localStorage.getItem('sahanya_custom_share_url_v2');
        if (saved && saved.startsWith('http')) return saved.replace(/\/+$/, '');
      }
    } catch {}
    return defaultOriginForCurrentEnv;
  });
  const [isEditingBaseUrl, setIsEditingBaseUrl] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const accounts = getLocalRegisteredAccounts();
    setLocalAccounts(accounts);

    const activeP = cleanPhoneDigits(activeStorePhone || getActiveStorePhone());
    setSelectedStorePhone(activeP);

    const activeAcc = accounts.find((a) => cleanPhoneDigits(a.storePhone) === activeP);
    const loadedSettings = storeSettings || loadStoreSettings(activeP);
    const displayName = isMasterStore(activeP)
      ? 'OD MART'
      : loadedSettings?.storeNameSinhala ||
        loadedSettings?.storeName ||
        loadedSettings?.ownerName ||
        activeAcc?.storeName ||
        activeAcc?.ownerName ||
        '';
    const initialLogo = isMasterStore(activeP)
      ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
      : loadedSettings?.logoUrl || '';
    setSelectedStoreName(displayName);
    setSelectedStoreLogo(initialLogo);
    setLookupInput('');
    setLookupStatus(null);
    setShareMode(initialMode || 'business');

    if (activeP && !initialLogo) {
      fetch(`/api/pwa/store-branding?phone=${encodeURIComponent(activeP)}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          if (d?.success && d.logoUrl) setSelectedStoreLogo(d.logoUrl);
          if (d?.success && d.storeName && !displayName) setSelectedStoreName(d.storeName);
        })
        .catch(() => {});
    }
  }, [isOpen, activeStorePhone, storeSettings, initialMode]);

  if (!isOpen) return null;

  const cleanBaseOrigin = (customBaseUrl || defaultOriginForCurrentEnv).trim().replace(/\/+$/, '');

  const fetchBrandLogoForPhone = (targetPhone: string) => {
    const cleanP = cleanPhoneDigits(targetPhone);
    if (!cleanP) return;
    const localS = loadStoreSettings(cleanP);
    if (localS?.logoUrl) {
      setSelectedStoreLogo(localS.logoUrl);
    } else {
      setSelectedStoreLogo(isMasterStore(cleanP) ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg' : '');
    }
    fetch(`/api/pwa/store-branding?phone=${encodeURIComponent(cleanP)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && d.logoUrl) setSelectedStoreLogo(d.logoUrl);
      })
      .catch(() => {});
  };

  const handleSelectLocalAccount = (acc: LocalRegisteredAccount) => {
    const p = cleanPhoneDigits(acc.storePhone);
    setSelectedStorePhone(p);
    setSelectedStoreName(acc.storeName || acc.ownerName);
    setLookupStatus(null);
    fetchBrandLogoForPhone(p);
  };

  const handleLookupStoreAccount = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = lookupInput.trim();
    if (!query) return;
    setLookupStatus(null);

    const localAcc = findLocalRegisteredAccount(query);
    if (localAcc) {
      const p = cleanPhoneDigits(localAcc.storePhone);
      setSelectedStorePhone(p);
      setSelectedStoreName(localAcc.storeName || localAcc.ownerName);
      fetchBrandLogoForPhone(p);
      setLookupStatus({
        type: 'ok',
        text: `✓ "${localAcc.storeName || localAcc.ownerName}" ගිණුම සම්බන්ධ කරන ලදී!`,
      });
      return;
    }

    setLookupLoading(true);
    try {
      const res = await fetch(`/api/sync/resolve-username?username=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (data && data.found && data.phone) {
        const foundPhone = cleanPhoneDigits(data.phone);
        setSelectedStorePhone(foundPhone);
        setSelectedStoreName(data.storeName || data.ownerName || query);
        fetchBrandLogoForPhone(foundPhone);
        setLookupStatus({
          type: 'ok',
          text: `✓ "${data.storeName || data.ownerName || query}" ගිණුම සම්බන්ධ කරන ලදී!`,
        });
      } else {
        setLookupStatus({
          type: 'err',
          text: `"${query}" නමින් හෝ අංකයෙන් ලියාපදිංචි ගිණුමක් හමු නොවීය.`,
        });
      }
    } catch {
      setLookupStatus({
        type: 'err',
        text: 'සර්වර් සම්බන්ධතාවය පරීක්ෂා කරන්න.',
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const businessShareUrl = (() => {
    const params = new URLSearchParams();
    if (selectedStorePhone) params.set('store', selectedStorePhone);
    if (selectedStoreName && selectedStoreName !== 'මගේ වෙළඳසැල') {
      params.set('storeName', selectedStoreName);
    }
    return `${cleanBaseOrigin}/?${params.toString()}`;
  })();

  const newRegisterUrl = `${cleanBaseOrigin}/?register=1`;
  const onlineStoreUrl = `${cleanBaseOrigin}/online-store`;
  const activeShareUrl =
    shareMode === 'business'
      ? businessShareUrl
      : shareMode === 'online_store'
      ? onlineStoreUrl
      : newRegisterUrl;

  const shareText =
    shareMode === 'business'
      ? `📱 *${selectedStoreName || 'POS System'} — බහු-උපාංග පිවිසුම (Multi-Device POS)*\n` +
        `මෙම ආයතනයේ භාණ්ඩ ලැයිස්තුව, විකුණුම් බිල්පත් සහ සේවක ගිණුම් සමඟ සම්බන්ධ වී බිල් නිකුත් කිරීමට හා තොග එකතු කිරීමට පහත ලින්ක් එක Open කර ඔබගේ ලියාපදිංචි නම සහ මුරපදයෙන් Log වන්න:\n` +
        `${businessShareUrl}`
      : shareMode === 'online_store'
      ? `🛒 *Online Store — භාණ්ඩ මිලදී ගන්න (Standalone App)*\n` +
        `ලියාපදිංචි වෙළඳසැල් රැසක භාණ්ඩ එකම තැනකින් බලා Online ඇණවුම් කිරීමට පහත ලින්ක් එක Open කරන්න (හෝ Install කරගන්න):\n` +
        `${onlineStoreUrl}`
      : `📱 *POS & Barcode Scale App (Offline + Online)*\n` +
        `ඔබගේ ව්‍යාපාරය සඳහා POS පද්ධතිය PC හා Phone එකට Install කරගැනීමට පහත ලින්ක් එක ක්ලික් කරන්න:\n` +
        `${newRegisterUrl}\n\n` +
        `✅ ඔබගේම නමින් Register වී භාණ්ඩ ලැයිස්තු, සේවකයින්, බිල්පත්, වියදම් සහ බැංකු ගනුදෙනු වෙනම පවත්වාගෙන යන්න.\n` +
        `✅ Offline ලෙසද භාවිතා කළ හැක!`;

  const cleanWaDigits = recipientPhone.replace(/\D/g, '');
  const formattedWaPhone =
    cleanWaDigits.startsWith('0') && cleanWaDigits.length === 10
      ? '94' + cleanWaDigits.slice(1)
      : cleanWaDigits;

  const whatsappHref = formattedWaPhone
    ? `https://wa.me/${formattedWaPhone}?text=${encodeURIComponent(shareText)}`
    : `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeShareUrl);
      setCopied(true);
      setShareMessage('✓ ලින්ක් එක Copy විය!');
      setTimeout(() => {
        setCopied(false);
        setShareMessage(null);
      }, 2500);
    } catch {
      setShareMessage('ලින්ක් එක Copy කරගන්න.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title:
            shareMode === 'business'
              ? `${selectedStoreName || 'POS'} — Store Multi-Device Link`
              : shareMode === 'online_store'
              ? 'Online Store App — Shop Online'
              : 'POS System — Install & Register',
          text:
            shareMode === 'business'
              ? `${selectedStoreName || 'වෙළඳසැලේ'} ගිණුමට සම්බන්ධ වී බිල් නිකුත් කිරීමට හා තොග කළමනාකරණයට:`
              : shareMode === 'online_store'
              ? 'ලියාපදිංචි ආයතන වල භාණ්ඩ Online මිලදී ගැනීමට Online Store App එක විවෘත කරන්න:'
              : 'ඔබගේ ව්‍යාපාරය සඳහා POS App එක Install කර ඔබේ නමින් Register වන්න:',
          url: activeShareUrl,
        });
        setShareMessage('✓ සාර්ථකව Share විය!');
        setTimeout(() => setShareMessage(null), 2500);
        return;
      } catch {
        // User cancelled or share failed; fall back silently
      }
    }
    await handleCopy();
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      id="share-app-install-modal"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border-2 border-emerald-500/60 rounded-2xl w-full max-w-lg p-5 shadow-2xl text-slate-100 flex flex-col gap-3.5 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-white">
                {language === 'si'
                  ? 'App Share — Link සහ QR කේතය'
                  : 'Share App — Link & QR Code'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {shareMode === 'business'
                  ? 'මෙම ආයතනයේ උපාංග කිහිපයකින් එකම ගිණුමට පිවිසෙන්න'
                  : shareMode === 'online_store'
                  ? 'පාරිභෝගිකයින්ට වෙනම Online Store App එකක් ලෙස විවෘත කර භාණ්ඩ ඇණවුම් කිරීමට'
                  : 'නව ව්‍යාපාරයක් සඳහා App Install & Register'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onBackToPos && (
              <button
                type="button"
                id="share-app-back-to-pos-btn"
                onClick={onBackToPos}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-sm transition-all cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>{language === 'si' ? 'ආපසු POS' : 'Back to POS'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title="වසන්න"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs: Same Business Multi-Device vs New Business Registration vs Standalone Online Store */}
        <div className="grid grid-cols-3 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            id="share-mode-business-btn"
            onClick={() => setShareMode('business')}
            className={`py-2 px-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              shareMode === 'business'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>මෙම ගිණුම</span>
          </button>
          <button
            type="button"
            id="share-mode-new-register-btn"
            onClick={() => setShareMode('new_register')}
            className={`py-2 px-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              shareMode === 'new_register'
                ? 'bg-sky-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>නව ගිණුමක්</span>
          </button>
          <button
            type="button"
            id="share-mode-online-store-btn"
            onClick={() => setShareMode('online_store')}
            className={`py-2 px-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              shareMode === 'online_store'
                ? 'bg-amber-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span>Online Store</span>
          </button>
        </div>

        {/* Store selector / lookup when in Business Multi-Device mode */}
        {shareMode === 'business' && (
          <div className="bg-emerald-950/35 border border-emerald-500/40 rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/95 border border-emerald-500/40 p-0.5 flex items-center justify-center overflow-hidden shrink-0">
                  <StoreBrandLogo
                    storePhone={selectedStorePhone}
                    logoUrl={selectedStoreLogo}
                    storeName={selectedStoreName}
                    className="w-full h-full"
                    iconClassName="w-5 h-5 text-emerald-600"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] text-emerald-300 font-semibold">
                    සම්බන්ධිත ලියාපදිංචි ගිණුම (Registered Account):
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-white truncate">
                    {selectedStoreName || selectedStorePhone}
                    {selectedStorePhone && (
                      <span className="ml-1.5 text-[10px] font-mono text-emerald-400/90">
                        (ID: {selectedStorePhone})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Quick switcher if multiple registered stores exist locally */}
            {localAccounts.length > 1 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {localAccounts.map((acc) => {
                  const isSel = cleanPhoneDigits(acc.storePhone) === selectedStorePhone;
                  return (
                    <button
                      key={acc.storePhone}
                      type="button"
                      onClick={() => handleSelectLocalAccount(acc)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                        isSel
                          ? 'bg-emerald-600 text-white border-emerald-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500/50'
                      }`}
                    >
                      {acc.storeName || acc.ownerName}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Lookup another registered name/phone */}
            <form onSubmit={handleLookupStoreAccount} className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  id="share-lookup-registered-name-input"
                  type="text"
                  value={lookupInput}
                  onChange={(e) => {
                    setLookupInput(e.target.value);
                    if (lookupStatus) setLookupStatus(null);
                  }}
                  placeholder="ලියාපදිංචි නම හෝ දුරකථන අංකය වෙනස් කිරීමට..."
                  className="w-full bg-slate-950 text-slate-100 text-[11px] pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                disabled={lookupLoading || !lookupInput.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-emerald-300 text-[11px] font-bold border border-slate-700 cursor-pointer shrink-0"
              >
                {lookupLoading ? '...' : 'සොයන්න'}
              </button>
            </form>

            {lookupStatus && (
              <div
                className={`text-[11px] flex items-center gap-1.5 px-2 py-1 rounded-lg ${
                  lookupStatus.type === 'ok'
                    ? 'bg-emerald-950/80 text-emerald-300'
                    : 'bg-rose-950/80 text-rose-300'
                }`}
              >
                {lookupStatus.type === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{lookupStatus.text}</span>
              </div>
            )}
          </div>
        )}

        {/* QR Code + Actions */}
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="bg-white p-3 rounded-xl shadow-lg shrink-0 flex flex-col items-center">
            <QRCodeSVG value={activeShareUrl} size={156} level="Q" includeMargin={false} />
            <span className="text-[10px] font-bold text-slate-900 mt-2 text-center max-w-[156px] truncate">
              {shareMode === 'business'
                ? selectedStoreName || 'Scan to Login Store'
                : shareMode === 'online_store'
                ? 'Scan to Open Online Store'
                : 'Scan to Install & Register'}
            </span>
          </div>

          <div className="flex-1 w-full flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {shareMode === 'business'
                    ? 'ආයතනයේ බහු-උපාංග Link එක:'
                    : shareMode === 'online_store'
                    ? 'Online Store App Link එක:'
                    : 'නව ලියාපදිංචි Link එක:'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingBaseUrl((v) => !v)}
                className="text-[10px] text-sky-400 hover:text-sky-300 underline cursor-pointer"
              >
                {isEditingBaseUrl ? 'සාමාන්‍ය' : 'URL වෙනස් කරන්න'}
              </button>
            </div>

            {rawOrigin.includes('://ais-dev-') && (
              <div className="space-y-1">
                <div className="grid grid-cols-2 gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    id="share-use-dev-origin-btn"
                    onClick={() => {
                      setCustomBaseUrl(rawOrigin);
                      try {
                        localStorage.setItem('sahanya_share_origin_mode_v2', 'dev');
                      } catch {}
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                      cleanBaseOrigin === rawOrigin
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Test Link (වත්මන් App)
                  </button>
                  <button
                    type="button"
                    id="share-use-public-origin-btn"
                    onClick={() => {
                      setCustomBaseUrl(publicSharedOrigin);
                      try {
                        localStorage.setItem('sahanya_share_origin_mode_v2', 'public');
                      } catch {}
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                      cleanBaseOrigin === publicSharedOrigin
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Public Link (Publish කළ පසු)
                  </button>
                </div>
                <div className="text-[10px] text-slate-400 leading-snug px-0.5">
                  {cleanBaseOrigin === rawOrigin
                    ? '✓ වත්මන් Test App හි එක් කළ භාණ්ඩ මෙම Link එකෙන් කෙලින්ම දිස්වේ.'
                    : '⚠️ Public Link තුළ භාණ්ඩ දිස්වීමට Publish කර එහි ආයතනය සක්‍රීය කර තිබිය යුතුය.'}
                </div>
              </div>
            )}

            {isEditingBaseUrl && (
              <div className="bg-slate-900/90 border border-sky-500/40 rounded-xl p-2 space-y-1.5">
                <div className="text-[10px] text-slate-300">
                  Shared / Deployed App URL එක (උදා: <span className="font-mono text-sky-300">https://ais-pre-...run.app</span>):
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={customBaseUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomBaseUrl(val);
                      try {
                        localStorage.setItem('sahanya_share_origin_mode_v2', 'custom');
                        localStorage.setItem('sahanya_custom_share_url_v2', val);
                      } catch {}
                    }}
                    placeholder={defaultOriginForCurrentEnv}
                    className="flex-1 bg-slate-950 text-slate-100 text-[11px] font-mono px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCustomBaseUrl(defaultOriginForCurrentEnv);
                      try {
                        localStorage.removeItem('sahanya_share_origin_mode_v2');
                        localStorage.removeItem('sahanya_custom_share_url_v2');
                      } catch {}
                    }}
                    className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 font-semibold cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}

            <div className="relative">
              <input
                type="text"
                readOnly
                value={activeShareUrl}
                className="w-full bg-slate-900 text-emerald-300 text-xs font-mono px-3 py-2 rounded-xl border border-slate-700 pr-20 select-all outline-none"
              />
              <button
                type="button"
                id="share-app-copy-link-btn"
                onClick={handleCopy}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="text-[10px] text-amber-300/90 bg-amber-950/30 border border-amber-500/30 rounded-lg px-2.5 py-1.5 leading-snug">
              {rawOrigin.includes('://ais-dev-')
                ? 'සටහන: දැන් පරීක්ෂා කිරීමට "Test Link" භාවිත කරන්න. පාරිභෝගිකයින්ට ලබාදීමට App එක Publish කර "Public Link (ais-pre)" භාවිත කරන්න.'
                : 'සටහන: අනෙක් උපාංග වලට මෙම Link එක විවෘත වීමට App එක Share / Publish (Public) කර තිබිය යුතුය.'}
            </div>

            {/* Direct Share / Copy Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {canNativeShare ? (
                <button
                  type="button"
                  id="share-app-native-btn"
                  onClick={handleNativeShare}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>App එක Share කරන්න</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copy විය ✓' : 'ලින්ක් එක Copy කරන්න'}</span>
                </button>
              )}

              <a
                id="share-app-whatsapp-link"
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2 px-3 rounded-xl bg-[#25D366]/20 hover:bg-[#25D366]/30 border border-[#25D366]/50 text-[#25D366] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>WhatsApp කරන්න</span>
              </a>
            </div>

            {/* Optional recipient phone for direct WhatsApp */}
            <input
              type="tel"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="WhatsApp අංකය (විකල්ප - උදා: 0771234567)"
              className="w-full bg-slate-900 text-slate-200 text-xs px-3 py-1.5 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {shareMessage && (
          <div className="p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs font-bold text-center">
            {shareMessage}
          </div>
        )}

        {/* Guide */}
        {shareMode === 'business' ? (
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2 text-[11px] text-slate-300">
            <div className="font-bold text-emerald-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              <span>මෙම ආයතනයේ උපාංග කිහිපයකින් එකවර භාවිතා කරන ආකාරය:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-start gap-1.5 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  1. අනෙක් Phone / PC එකෙන් මෙම QR කේතය Scan හෝ Link එක Open කර (අවශ්‍ය නම් Install කර) <strong>ලියාපදිංචි නම හා මුරපදයෙන් Log වන්න</strong>.
                </span>
              </div>
              <div className="flex items-start gap-1.5 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <Laptop className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  2. <strong>භාණ්ඩ ලැයිස්තුව, බිල්පත්, සේවකයින්</strong> ඇතුළු සියල්ල ස්වයංක්‍රීයව Sync වන අතර ඕනෑම උපාංගයකින් බිල් නිකුත් කිරීම හා තොග එකතු කිරීම කළ හැක.
                </span>
              </div>
            </div>
          </div>
        ) : shareMode === 'online_store' ? (
          <div className="bg-slate-950/70 border border-amber-500/30 rounded-xl p-3 space-y-2 text-[11px] text-slate-300">
            <div className="font-bold text-amber-300 flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
              <span>Online Store වෙනම App එකක් ලෙස ක්‍රියාත්මක වන ආකාරය:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-start gap-1.5 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>1. මෙම Link හෝ QR කේතයෙන් විවෘත වන්නේ <strong>Online Store App එක පමණි</strong> (POS ගිණුමට නොපෙනේ).</span>
              </div>
              <div className="flex items-start gap-1.5 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <Store className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>2. Online විකිණීම සඳහා කැමැත්ත ලබා දුන් සියලු ආයතන වල භාණ්ඩ එකවර බලා ඇණවුම් කළ හැක.</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2 text-[11px] text-slate-300">
            <div className="font-bold text-slate-100 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5 text-sky-400" />
              <span>ලින්ක් එක ලැබෙන කෙනා කළ යුතු පියවර:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-start gap-1.5 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>1. Link එක Open කර <strong>App එක Install කරන්න</strong>.</span>
              </div>
              <div className="flex items-start gap-1.5 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <Laptop className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                <span>2. <strong>නව ලියාපදිංචිය</strong> ඔබා Register වන්න, නැතිනම් Username & Password යොදා Log වන්න.</span>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
        >
          {language === 'si' ? 'වසන්න (Close)' : 'Close'}
        </button>
      </div>
    </div>
  );
};
