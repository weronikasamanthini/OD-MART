import React, { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  exportFullBackup,
  importFullBackup,
  loadItems,
  loadBills,
  getActiveStorePhone,
  setActiveStorePhone,
  cleanPhoneDigits,
  loadStoreSettings,
  SHARED_STORE_PHONE,
} from '../utils/storage';
import { syncWithServer, generateDirectSyncPayload, applyDirectSyncPayload } from '../utils/syncService';
import {
  QrCode,
  Copy,
  Check,
  Share2,
  Download,
  Upload,
  Smartphone,
  ShieldCheck,
  ExternalLink,
  Globe,
  Wifi,
  HelpCircle,
  RefreshCw,
  Zap,
  Lock,
  Store,
  Eye,
  EyeOff,
  KeyRound,
  UserPlus,
  ArrowLeft,
} from 'lucide-react';

interface ShareSyncModalProps {
  onClose: () => void;
  onDataImported: () => void;
  onOpenShareAppInstall?: () => void;
  onBackToPos?: () => void;
}

export const ShareSyncModal: React.FC<ShareSyncModalProps> = ({ onClose, onDataImported, onOpenShareAppInstall, onBackToPos }) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSyncCode, setCopiedSyncCode] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [recipientPhone, setRecipientPhone] = useState('');
  const [isSyncingLive, setIsSyncingLive] = useState(false);
  const [directCodeInput, setDirectCodeInput] = useState('');
  const [showDirectPaste, setShowDirectPaste] = useState(false);
  const [storePhone, setStorePhone] = useState(getActiveStorePhone() || SHARED_STORE_PHONE);
  const [storePhoneSaved, setStorePhoneSaved] = useState(false);

  // Stored password for sharing in QR code (never load enc_ hashes into plaintext input)
  const [sharePassword, setSharePassword] = useState(() => {
    try {
      const session = sessionStorage.getItem('sahanya_current_login_password');
      if (session && !session.startsWith('enc_')) return session;
      const phone = cleanPhoneDigits(getActiveStorePhone() || SHARED_STORE_PHONE);
      const local = localStorage.getItem(`sahanya_login_pwd_${phone}`);
      if (local && !local.startsWith('enc_')) return local;
    } catch {}
    return '';
  });
  const [showSharePassword, setShowSharePassword] = useState(false);

  // Dynamic origin detection so QR points to the public Shared App URL (ais-pre) rather than private dev preview (ais-dev)
  const rawOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const currentOrigin = rawOrigin.replace('://ais-dev-', '://ais-pre-');
  const initialBaseUrl = currentOrigin || (typeof window !== 'undefined' ? window.location.href.split('?')[0].replace('://ais-dev-', '://ais-pre-') : '');
  const [selectedBaseUrl, setSelectedBaseUrl] = useState<string>(initialBaseUrl);

  const cleanPhone = cleanPhoneDigits(storePhone);

  const buildUrlWithCredentials = (base: string, phone: string, pwd?: string) => {
    try {
      const u = new URL(base);
      if (phone) {
        u.searchParams.set('store', phone);
      } else {
        u.searchParams.delete('store');
      }
      if (pwd && pwd.trim()) {
        u.searchParams.set('pwd', pwd.trim());
      } else {
        u.searchParams.delete('pwd');
      }
      return u.toString();
    } catch {
      let res = base;
      if (phone) res += `?store=${encodeURIComponent(phone)}`;
      if (pwd && pwd.trim()) res += (phone ? '&' : '?') + `pwd=${encodeURIComponent(pwd.trim())}`;
      return res;
    }
  };

  const activeUrl = buildUrlWithCredentials(
    selectedBaseUrl,
    cleanPhone,
    sharePassword && !sharePassword.trim().startsWith('enc_') ? sharePassword : ''
  );

  const handleSaveStoreCredentials = async () => {
    if (!cleanPhone) {
      return;
    }
    setActiveStorePhone(cleanPhone);

    setStorePhoneSaved(true);
    setImportStatus(`✓ ගබඩා දුරකථන අංකය (${cleanPhone}) QR කේතයට සාර්ථකව සම්බන්ධ විය!`);
    setTimeout(() => setStorePhoneSaved(false), 2500);
    await handleLiveServerSync();
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(activeUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopySyncCode = () => {
    try {
      const code = generateDirectSyncPayload(cleanPhone);
      navigator.clipboard.writeText(code);
      setCopiedSyncCode(true);
      setImportStatus('✅ සමමුහුර්ත කේතය (Sync Code) පිටපත් කරගන්නා ලදී! අනෙක් පරිගණකයට හෝ දුරකථනයට Paste කරන්න.');
      setTimeout(() => setCopiedSyncCode(false), 2500);
    } catch {
      setImportStatus('❌ කේතය පිටපත් කිරීමට නොහැකි විය.');
    }
  };

  const handleApplyDirectCode = () => {
    if (!directCodeInput.trim()) {
      alert('කරුණාකර පිටපත් කරගත් Sync Code එක මෙහි Paste කරන්න.');
      return;
    }
    const res = applyDirectSyncPayload(directCodeInput.trim(), cleanPhone);
    if (res.success) {
      setImportStatus('✅ ' + res.message);
      setDirectCodeInput('');
      setShowDirectPaste(false);
      setTimeout(() => {
        onDataImported();
        onClose();
      }, 1800);
    } else {
      setImportStatus('❌ ' + res.message);
    }
  };

  // Instant 1-Click Server Sync (Smart Merge - Zero Data Loss)
  const handleLiveServerSync = async () => {
    setIsSyncingLive(true);
    setImportStatus(`සර්වර් එක සමග දත්ත ඒකාබද්ධ කරමින් පවතී (Store: ${cleanPhone || 'Default'})...`);
    try {
      const res = await syncWithServer(cleanPhone);
      if (res.success) {
        setImportStatus(`🎉 සාර්ථකයි! සර්වර් දත්ත සමමුහුර්ත විය. මුළු භාණ්ඩ: ${res.totalItems || loadItems(cleanPhone).length} (නව භාණ්ඩ ආරක්ෂිතව එකතු විය)`);
        setTimeout(() => {
          onDataImported();
        }, 1200);
      } else {
        setImportStatus('⚠️ සර්වර් සම්බන්ධතාවය අසාර්ථකයි (නොබැඳි මාදිලිය). දේශීය උපස්ථ හෝ සෘජු Sync කේතය භාවිත කරන්න.');
      }
    } catch (err: any) {
      setImportStatus(`❌ දෝෂයකි: ${err.message || 'Sync failed'}`);
    } finally {
      setIsSyncingLive(false);
    }
  };

  const handleSendWhatsApp = () => {
    const activeSettings = loadStoreSettings(cleanPhone);
    const activeBrandName = activeSettings?.storeNameSinhala || activeSettings?.storeName || 'OD MART POS';
    const pwdText = sharePassword.trim() ? `\nමුරපදය (Password): ${sharePassword.trim()}` : '';
    const text = `*${activeBrandName} · POS & Barcode Scale*\nදුරකථනයෙන් POS App එක විවෘත කිරීමට මෙම ලින්ක් එක ක්ලික් කරන්න:\n${activeUrl}\n\n(ප්‍රවේශ වීමේදී මෙම ගබඩා අංකය තහවුරු කරන්න: ${cleanPhone}${pwdText})`;
    const encoded = encodeURIComponent(text);
    const cleanWhatsAppPhone = recipientPhone.replace(/\D/g, '');
    if (cleanWhatsAppPhone) {
      window.open(`https://wa.me/${cleanWhatsAppPhone}?text=${encoded}`, '_blank');
    } else {
      window.open(`https://wa.me/?text=${encoded}`, '_blank');
    }
  };

  const handleDownloadBackup = () => {
    const jsonStr = exportFullBackup();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lanka_pos_full_backup_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (jsonContent: string) => {
    const res = importFullBackup(jsonContent, cleanPhone);
    if (res.success) {
      setImportStatus('✅ ' + res.message);
      // Also push to central server
      syncWithServer(cleanPhone).catch(() => {});
      setTimeout(() => {
        onDataImported();
        onClose();
      }, 1500);
    } else {
      setImportStatus('❌ ' + res.message);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        handleImportJson(content);
      };
      reader.readAsText(file);
    }
  };

  return (
    <div
      id="share-sync-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl p-5 sm:p-6 shadow-2xl flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-100 text-base">දුරකථනයට සම්බන්ධ කිරීම & දත්ත සමමුහුර්තය (Sync & Share)</h3>
              <p className="text-xs text-slate-400">Open POS on Phone & Smart Non-Destructive Sync</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="share-sync-back-to-pos-btn"
              onClick={onBackToPos || onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>ආපසු POS</span>
            </button>
            <button
              id="close-share-modal-btn"
              onClick={onClose}
              className="text-slate-400 hover:text-white font-bold p-1 text-lg cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Public App Install Share Banner (for new stores / other users) */}
        {onOpenShareAppInstall && (
          <div className="bg-sky-950/60 border-2 border-sky-500/50 rounded-2xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-sky-200">
                  වෙනත් අයෙකුට නව ගිණුමක් සඳහා App එක Share කරන්න
                </h4>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                  ඔබගේ භාණ්ඩ හා බිල්පත් නොපෙන්වා, අන් අයට App එක Install කර ඔවුන්ගේ නමින් ලියාපදිංචි වීමට මෙය භාවිතා කරන්න.
                </p>
              </div>
            </div>
            <button
              type="button"
              id="share-sync-open-public-install-btn"
              onClick={onOpenShareAppInstall}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow"
            >
              <Share2 className="w-4 h-4" />
              <span>Share App Install</span>
            </button>
          </div>
        )}

        {/* Live One-Click Smart Server Sync Banner */}
        <div className="bg-gradient-to-r from-emerald-950/80 via-slate-900 to-indigo-950/80 p-4 rounded-2xl border border-emerald-500/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-xs sm:text-sm font-bold text-slate-100">
                  ක්ෂණික ස්වයංක්‍රීය සමමුහුර්තය (1-Click Central Sync)
                </h4>
                <span className="bg-emerald-500 text-slate-950 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                  Zero Data Loss
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                දුරකථනයෙන් හෝ වෙනත් උපකරණයකින් එකතු කළ කිසිදු භාණ්ඩයක් හෝ විකුණුම් බිලක් <strong>මැකී නොයන ලෙස ආරක්ෂිතව ඒකාබද්ධ වේ</strong>.
              </p>
            </div>
          </div>
          <button
            id="live-server-sync-btn"
            onClick={handleLiveServerSync}
            disabled={isSyncingLive}
            className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-md shadow-emerald-950 flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-all"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingLive ? 'animate-spin' : ''}`} />
            <span>{isSyncingLive ? 'සමමුහුර්ත වෙමින්...' : 'දැන් සමමුහුර්ත කරන්න'}</span>
          </button>
        </div>

        {/* Store Database Phone Partitioning Section */}
        <div className="bg-gradient-to-r from-emerald-950/90 via-slate-900 to-teal-950/90 p-4 rounded-2xl border-2 border-emerald-500/50 flex flex-col gap-3 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <span className="text-sm font-bold text-emerald-300 block">
                  ගබඩා දුරකථන අංකය & පිවිසුම් මුරපදය (Phone & Password for QR Share)
                </span>
                <span className="text-[11px] text-slate-300">
                  QR කේතය හෝ Link එක මගින් සම්බන්ධ වන විට දුරකථන අංකය සහ මුරපදය ස්වයංක්‍රීයව ඇතුළත් වේ
                </span>
              </div>
            </div>
            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/40 font-mono font-bold">
              Credentials Linked
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            මෙම QR කේතය Scan කළ විට දුරකථන අංකය (<strong>{cleanPhone || 'අංකයක් යොදන්න'}</strong>) සහ ඔබ ඇතුළත් කරන මුරපදය සහිතව කෙලින්ම POS App එක විවෘත වේ. වෙනත් අයගේ දත්ත මිශ්‍ර නොවේ.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                <span>ගබඩා දුරකථන අංකය (Store Phone):</span>
              </label>
              <input
                type="tel"
                value={storePhone}
                onChange={(e) => setStorePhone(e.target.value)}
                placeholder="උදා: 0771234567"
                className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-sm px-3.5 py-2 rounded-xl border border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                  <span>පිවිසුම් මුරපදය (Login Password):</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowSharePassword(!showSharePassword)}
                  className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-1"
                >
                  {showSharePassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{showSharePassword ? 'සඟවන්න' : 'පෙන්වන්න'}</span>
                </button>
              </label>
              <div className="relative">
                <input
                  type={showSharePassword ? 'text' : 'password'}
                  value={sharePassword}
                  onChange={(e) => setSharePassword(e.target.value)}
                  placeholder="මුරපදය ඇතුළත් කරන්න"
                  className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-sm px-3.5 py-2 rounded-xl border border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleSaveStoreCredentials}
              className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {storePhoneSaved ? <Check className="w-4 h-4 text-emerald-200" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{storePhoneSaved ? 'අංකය සහ මුරපදය QR කේතයට සම්බන්ධ විය ✓' : 'අංකය & මුරපදය QR කේතයට සම්බන්ධ කරන්න'}</span>
            </button>
          </div>
        </div>

        {/* Section 1: Phone QR Code & Live URL Selection */}
        <div className="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
              <QrCode className="w-4 h-4" />
              <span>ස්මාර්ට්ෆෝන් QR කේතය (Scan on Phone)</span>
            </div>
            <span className="text-[11px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-2 py-0.5 rounded-full font-medium">
              Mobile Ready
            </span>
          </div>

          <div className="flex flex-col md:flex-row items-center gap-5">
            {/* High Contrast QR Code */}
            <div className="bg-white p-4 rounded-2xl shadow-xl shrink-0 flex flex-col items-center">
              <QRCodeSVG
                value={activeUrl}
                size={180}
                level="Q"
                includeMargin={false}
              />
              <span className="text-[11px] text-slate-900 font-bold mt-2.5">
                Scan on Any Phone Camera
              </span>
              <span className="text-[10px] text-slate-700 font-mono">
                Store: {cleanPhone || 'Default'}
              </span>
              <span className="text-[10px] text-slate-600 font-mono">
                Password: {sharePassword ? '•••••••• (ඇතුළත් කර ඇත)' : '(මුරපදය නැත)'}
              </span>
              <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full mt-1">
                ✓ Auto-Fill Enabled
              </span>
            </div>

            {/* Quick Actions & URL Options */}
            <div className="flex flex-col gap-3 flex-1 w-full">
              <div className="bg-emerald-950/40 border border-emerald-500/30 p-3 rounded-xl">
                <p className="text-xs text-emerald-200 leading-relaxed">
                  📱 <strong>ඕනෑම Smart Phone එකකින් මෙම QR එක Scan කරන්න</strong>. කිසිදු Developer ගිණුමක් අවශ්‍ය නැත. සෘජුවම POS App එක Phone එකෙන් විවෘත වේ.
                </p>
              </div>

              {/* URL Presets */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedBaseUrl(currentOrigin || (typeof window !== 'undefined' ? window.location.origin : ''))}
                  className={`text-[11px] px-3 py-1.5 rounded-lg border font-bold transition-all flex items-center gap-1.5 ${
                    selectedBaseUrl === (currentOrigin || (typeof window !== 'undefined' ? window.location.origin : ''))
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-md shadow-emerald-950'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>🌐 Live POS Link (ඕනෑම Phone එකකට)</span>
                </button>
              </div>

              {/* Active URL Input */}
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  value={activeUrl}
                  placeholder="URL එක..."
                  className="w-full bg-slate-900 text-slate-200 text-xs font-mono px-3 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500 pr-20 select-all"
                />
                <button
                  id="copy-active-url-btn"
                  onClick={handleCopyLink}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] px-2.5 py-1.5 rounded-lg flex items-center gap-1 font-semibold transition-colors cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* WhatsApp direct send */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="WhatsApp අංකය (උදා: 0771234567)"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  className="flex-1 bg-slate-900 text-slate-200 text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
                <button
                  id="send-whatsapp-link-btn"
                  onClick={handleSendWhatsApp}
                  className="bg-[#25D366]/20 hover:bg-[#25D366]/30 text-[#25D366] text-xs font-semibold px-3 py-2 rounded-xl border border-[#25D366]/40 flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  <span>WhatsApp කරන්න</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Guide in Sinhala */}
          <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800 text-[11px] text-slate-400 flex flex-col gap-1.5">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>දුරකථනයට සම්බන්ධ කිරීමේ පියවර (How to use on Mobile):</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-slate-300 pl-1">
              <li>දුරකථනයේ Camera එකෙන් ඉහත QR කේතය Scan කර Link එක Open කරන්න.</li>
              <li>නැතහොත් <strong>"WhatsApp කරන්න"</strong> මගින් ඔබගේ දුරකථනයට ලින්ක් එක යවා ක්ලික් කරන්න.</li>
              <li>
                Chrome හෝ Safari හි <strong>"Add to Home Screen"</strong> (මුල් තිරයට එක්කරන්න) තෝරා සම්පූර්ණ POS App එකක් ලෙස භාවිත කරන්න.
              </li>
              <li>දුරකථනයේ තොග එකතු කළ පසු මෙහි <strong>"දැන් සමමුහුර්ත කරන්න"</strong> ක්ලික් කළ විට සියල්ල PC එකට ලැබේ.</li>
            </ol>
          </div>
        </div>

        {/* Section 2: Complete Data Backup & Direct Code Transfer */}
        <div className="bg-slate-950 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-indigo-400 font-bold text-xs sm:text-sm">
              <ShieldCheck className="w-4 h-4" />
              <span>දත්ත උපස්ථය & සෘජු හුවමාරුව (Backup & Direct Transfer)</span>
            </div>
            <button
              onClick={() => setShowDirectPaste(!showDirectPaste)}
              className="text-[11px] text-indigo-300 hover:text-indigo-200 underline cursor-pointer"
            >
              {showDirectPaste ? 'ගොනු ක්‍රමයට මාරුවන්න' : 'කේතය Paste කිරීමට (Code Sync)'}
            </button>
          </div>

          {showDirectPaste ? (
            <div className="flex flex-col gap-2 p-3 bg-slate-900 rounded-xl border border-indigo-500/30 animate-in fade-in duration-200">
              <p className="text-[11px] text-slate-300">
                දුරකථනයෙන් පිටපත් කරගත් (Copy කළ) Sync Code එක මෙහි Paste කර "ඒකාබද්ධ කරන්න" ඔබන්න:
              </p>
              <textarea
                value={directCodeInput}
                onChange={(e) => setDirectCodeInput(e.target.value)}
                rows={3}
                placeholder='{"t":"SAHANYA_SYNC_V1", ...}'
                className="w-full bg-slate-950 text-slate-200 text-xs font-mono p-2 rounded-lg border border-slate-700 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleApplyDirectCode}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 shadow"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>තොගයට ඒකාබද්ධ කරන්න (Merge Code)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              {/* Copy Sync Code directly */}
              <button
                id="copy-sync-code-btn"
                onClick={handleCopySyncCode}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs py-2.5 px-3 rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 transition-colors font-semibold cursor-pointer"
              >
                {copiedSyncCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-indigo-400" />}
                <span>Sync Code කොපි කරන්න</span>
              </button>

              {/* Download Backup */}
              <button
                id="download-full-backup-btn"
                onClick={handleDownloadBackup}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs py-2.5 px-3 rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 transition-colors font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>උපස්ථය බාගත කරන්න (JSON)</span>
              </button>

              {/* Restore Backup */}
              <label className="bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-200 text-xs py-2.5 px-3 rounded-xl border border-indigo-700/60 flex items-center justify-center gap-1.5 transition-colors font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-indigo-400" />
                <span>උපස්ථය Restore කරන්න</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {importStatus && (
            <div className="p-3 bg-slate-900 rounded-xl border border-slate-700 text-xs font-semibold text-center mt-1 text-slate-200">
              {importStatus}
            </div>
          )}
        </div>

        <button
          onClick={onClose}
          className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
        >
          වසන්න (Close)
        </button>
      </div>
    </div>
  );
};
