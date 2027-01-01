import React, { useState } from 'react';
import { StoreSettings } from '../types';
import {
  saveStoreSettings,
  getActiveStorePhone,
  saveLocalRegisteredAccount,
  loadMasterStoresCache,
  saveMasterStoresCache,
  queuePendingPasswordSync,
  clearPendingPasswordSync,
  isGenericStorePlaceholder,
  cleanPhoneDigits,
  PRIMARY_STORE_PHONE,
  SHARED_STORE_PHONE,
} from '../utils/storage';
import { toggleStoreOnlineStoreOnServer, syncWithServer } from '../utils/syncService';
import { isOfflineStandaloneMode } from '../utils/offlineMode';
import {
  setStoreLoginUsername,
  setStorePassword,
  applyServerPasswordHashToLocal,
  markPasswordPendingSync,
  hashPasswordClient,
  getCredentialAuthToken,
  getMasterCredentialAuthToken,
  saveCredentialAuthToken,
} from '../utils/security';
import { getDeviceTerminalCode, setDeviceTerminalCode } from '../utils/deviceHelper';
import { Store, Check, Upload, Shield, Eye, EyeOff, Lock, MonitorSmartphone, ShoppingBag, ArrowLeft, QrCode, CreditCard, Landmark, User, Trash2, AlertCircle } from 'lucide-react';
import { StoreBrandLogo } from './StoreBrandLogo';

interface StoreSettingsModalProps {
  settings: StoreSettings;
  activeStorePhone?: string;
  onSave: (newSettings: StoreSettings) => void;
  onClose: (lockSystem?: boolean) => void;
  onBackToPos?: () => void;
  backLabel?: string;
}

export const StoreSettingsModal: React.FC<StoreSettingsModalProps> = ({
  settings,
  activeStorePhone: activeStorePhoneProp,
  onSave,
  onClose,
  onBackToPos,
  backLabel,
}) => {
  const activePhoneOnOpen = cleanPhoneDigits(activeStorePhoneProp || getActiveStorePhone());
  const isBuiltinDevAccount = activePhoneOnOpen === SHARED_STORE_PHONE;

  const [formData, setFormData] = useState<StoreSettings>(() => ({
    ...settings,
    ownerName:
      settings.ownerName ||
      settings.loginUsername ||
      (activePhoneOnOpen === PRIMARY_STORE_PHONE ? PRIMARY_STORE_PHONE : ''),
    loginUsername:
      settings.loginUsername ||
      settings.ownerName ||
      (activePhoneOnOpen === PRIMARY_STORE_PHONE ? PRIMARY_STORE_PHONE : ''),
    phone:
      settings.displayPhone !== undefined
        ? settings.displayPhone
        : settings.phone && settings.phone.startsWith('88') && settings.phone.length === 10
        ? ''
        : settings.phone || '',
  }));
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [adminPinInput, setAdminPinInput] = useState<string>('');
  const [systemPwdInput, setSystemPwdInput] = useState<string>('');
  const [currentPwdInput, setCurrentPwdInput] = useState<string>('');
  const [showAdminPin, setShowAdminPin] = useState(false);
  const [showSystemPwd, setShowSystemPwd] = useState(false);
  const [terminalCodeInput, setTerminalCodeInput] = useState<string>(() => settings.deviceTerminalCode || getDeviceTerminalCode());
  const hasActiveCredentialSession = Boolean(
    getCredentialAuthToken(activePhoneOnOpen) || getMasterCredentialAuthToken()
  );

  const handleSubmit = async (e?: React.FormEvent, lockNow: boolean = false) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setFormError(null);

    const activePhone = activePhoneOnOpen || cleanPhoneDigits(getActiveStorePhone());
    const cleanPwd = systemPwdInput.trim();
    const isBuiltin = cleanPhoneDigits(activePhone) === SHARED_STORE_PHONE;
    const chosenPwd = isBuiltin ? '' : cleanPwd;

    if (!isBuiltin && chosenPwd) {
      if (chosenPwd.length < 4) {
        setFormError('නව මුරපදය අවම වශයෙන් අක්ෂර 4 ක්වත් විය යුතුය.');
        return;
      }
      if (chosenPwd === 'pradeepn' && cleanPhoneDigits(activePhone) !== PRIMARY_STORE_PHONE) {
        setFormError('කරුණාකර වෙනත් ආරක්ෂිත මුරපදයක් තෝරන්න.');
        return;
      }
    }

    setIsSaving(true);

    try {
      const cleanTerminal = terminalCodeInput.trim().toUpperCase() || 'D1';
      setDeviceTerminalCode(cleanTerminal);

      const prevOwner = (settings.loginUsername || settings.ownerName || '').trim();
      const initialFieldOwner = (
        settings.ownerName ||
        settings.loginUsername ||
        (activePhone === PRIMARY_STORE_PHONE ? PRIMARY_STORE_PHONE : '')
      ).trim();
      const cleanOwner = (formData.ownerName || formData.loginUsername || '').trim();
      const rawPhoneText = (formData.phone || '').trim();
      const cleanContactDigits = cleanPhoneDigits(rawPhoneText);
      const cleanContactPhone = cleanContactDigits || rawPhoneText;
      const effectivePhoneField = cleanContactPhone || activePhone;
      const resolvedStoreName =
        (formData.storeNameSinhala && !isGenericStorePlaceholder(formData.storeNameSinhala)
          ? formData.storeNameSinhala.trim()
          : '') ||
        (formData.storeName && !isGenericStorePlaceholder(formData.storeName) ? formData.storeName.trim() : '') ||
        prevOwner;

      // Only treat username as changed when the user explicitly altered the username input
      const usernameExplicitlyChanged = Boolean(
        !isBuiltin && cleanOwner && cleanOwner !== initialFieldOwner && cleanOwner !== prevOwner
      );
      const passwordExplicitlyChanged = Boolean(!isBuiltin && chosenPwd);
      const credentialsChanged = usernameExplicitlyChanged || passwordExplicitlyChanged;
      const nowIso = new Date().toISOString();

      const detailsChanged =
        String(formData.address || '').trim() !== String(settings.address || '').trim() ||
        String(formData.city || '').trim() !== String(settings.city || '').trim() ||
        String(cleanContactPhone || '').trim() !== String(settings.displayPhone || '').trim() ||
        String(formData.whatsapp || '').trim() !== String(settings.whatsapp || '').trim() ||
        String(formData.tagline || '').trim() !== String(settings.tagline || '').trim() ||
        String(formData.receiptFooter || '').trim() !== String(settings.receiptFooter || '').trim() ||
        String(formData.storeName || '').trim() !== String(settings.storeName || '').trim() ||
        String(formData.storeNameSinhala || '').trim() !== String(settings.storeNameSinhala || '').trim() ||
        String(formData.logoUrl || '').trim() !== String(settings.logoUrl || '').trim();
      const hasAnyDetails = Boolean(
        String(formData.address || '').trim() ||
        String(formData.city || '').trim() ||
        String(cleanContactPhone || '').trim() ||
        String(formData.whatsapp || '').trim() ||
        String(formData.tagline || '').trim()
      );
      const nextStoreDetailsUpdatedAt =
        detailsChanged || (!settings.storeDetailsUpdatedAt && hasAnyDetails)
          ? nowIso
          : settings.storeDetailsUpdatedAt;

      const nextSettings: StoreSettings = {
        ...formData,
        // Strictly preserve existing username & password fields unless explicitly modified
        ownerName: usernameExplicitlyChanged
          ? cleanOwner
          : settings.ownerName || settings.loginUsername || formData.ownerName || resolvedStoreName,
        loginUsername: usernameExplicitlyChanged
          ? cleanOwner
          : settings.loginUsername || settings.ownerName || formData.loginUsername || resolvedStoreName,
        ...(usernameExplicitlyChanged
          ? { usernameUpdatedAt: nowIso }
          : settings.usernameUpdatedAt
          ? { usernameUpdatedAt: settings.usernameUpdatedAt }
          : {}),
        ...(settings.passwordHash ? { passwordHash: settings.passwordHash } : {}),
        ...(settings.storePassword ? { storePassword: settings.storePassword } : {}),
        ...(settings.adminPin ? { adminPin: settings.adminPin } : {}),
        ...(settings.passwordUpdatedAt ? { passwordUpdatedAt: settings.passwordUpdatedAt } : {}),
        ...(settings.passwordCustomChanged ? { passwordCustomChanged: true } : {}),
        phone: effectivePhoneField,
        displayPhone: cleanContactPhone || '',
        bankName: String(formData.bankName || '').trim(),
        bankBranch: String(formData.bankBranch || '').trim(),
        bankAccountNumber: String(formData.bankAccountNumber || '').trim(),
        bankAccountName: String(formData.bankAccountName || '').trim(),
        bankDetailsUpdatedAt: nowIso,
        ...(nextStoreDetailsUpdatedAt ? { storeDetailsUpdatedAt: nextStoreDetailsUpdatedAt } : {}),
        deviceTerminalCode: cleanTerminal,
        onlineStoreUpdatedAt: nowIso,
      };

      if (credentialsChanged) {
        const sessionToken = getCredentialAuthToken(activePhone) || getMasterCredentialAuthToken();
        const trimmedCurrentPwd = currentPwdInput.trim();
        if (!sessionToken && !trimmedCurrentPwd) {
          setIsSaving(false);
          setFormError('Username හෝ මුරපදය වෙනස් කිරීමට කරුණාකර වත්මන් මුරපදය (Current Password) ඇතුළත් කරන්න.');
          return;
        }

        if (activePhone) {
          try {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (sessionToken) {
              headers.Authorization = `Bearer ${sessionToken}`;
            }
            const pwdRes = await fetch('/api/sync/set-phone-password', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                phone: activePhone,
                authScope: 'store_settings',
                ...(trimmedCurrentPwd ? { currentPassword: trimmedCurrentPwd } : {}),
                ...(passwordExplicitlyChanged ? { password: chosenPwd } : {}),
                ...(usernameExplicitlyChanged ? { loginUsername: cleanOwner, ownerName: cleanOwner } : {}),
                ...(resolvedStoreName ? { storeName: resolvedStoreName } : {}),
              }),
            });
            const pwdData = await pwdRes.json().catch(() => ({}));
            if (pwdRes.ok && pwdData?.success) {
              if (pwdData.credentialAuthToken) {
                saveCredentialAuthToken(activePhone, pwdData.credentialAuthToken, false);
              }
              if (passwordExplicitlyChanged) {
                const clientHashed = hashPasswordClient(chosenPwd);
                setStorePassword(chosenPwd, activePhone);
                if (pwdData.passwordHash) {
                  applyServerPasswordHashToLocal(activePhone, pwdData.passwordHash, pwdData.passwordUpdatedAt || nowIso);
                }
                nextSettings.passwordHash = pwdData.passwordHash || clientHashed;
                nextSettings.storePassword = pwdData.passwordHash || clientHashed;
                nextSettings.adminPin = pwdData.passwordHash || clientHashed;
                nextSettings.passwordUpdatedAt = pwdData.passwordUpdatedAt || nowIso;
                nextSettings.passwordCustomChanged = true;
              }
              if (usernameExplicitlyChanged) {
                const savedUser = pwdData.username || cleanOwner;
                setStoreLoginUsername(savedUser, activePhone, true);
                nextSettings.loginUsername = savedUser;
                nextSettings.ownerName = savedUser;
                nextSettings.usernameUpdatedAt = nowIso;
              }
              markPasswordPendingSync(activePhone, false);
              clearPendingPasswordSync(activePhone);
            } else {
              setIsSaving(false);
              setFormError(pwdData?.error || 'Username / මුරපදය වෙනස් කිරීමට අවසර නැත.');
              return;
            }
          } catch {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              if (passwordExplicitlyChanged) {
                const clientHashed = hashPasswordClient(chosenPwd);
                setStorePassword(chosenPwd, activePhone);
                nextSettings.passwordHash = clientHashed;
                nextSettings.storePassword = clientHashed;
                nextSettings.adminPin = clientHashed;
                nextSettings.passwordUpdatedAt = nowIso;
                nextSettings.passwordCustomChanged = true;
                markPasswordPendingSync(activePhone, true);
              }
              if (usernameExplicitlyChanged) {
                setStoreLoginUsername(cleanOwner, activePhone, true);
              }
              queuePendingPasswordSync({
                phone: activePhone,
                ...(passwordExplicitlyChanged ? { password: chosenPwd } : {}),
                ...(usernameExplicitlyChanged ? { loginUsername: cleanOwner, ownerName: cleanOwner } : {}),
                ...(resolvedStoreName ? { storeName: resolvedStoreName } : {}),
                updatedAt: nowIso,
              });
            } else {
              setIsSaving(false);
              setFormError('Server සම්බන්ධතා දෝෂයකි. Username හෝ මුරපදය යාවත්කාලීන කිරීමට නැවත උත්සාහ කරන්න.');
              return;
            }
          }
        }
      }

      saveStoreSettings(nextSettings, activePhone);

      if (activePhone && !isBuiltin) {
        saveLocalRegisteredAccount({
          storePhone: activePhone,
          ownerName: nextSettings.ownerName || resolvedStoreName,
          storeName: resolvedStoreName || nextSettings.ownerName || activePhone,
          displayPhone: nextSettings.displayPhone || '',
          createdAt: nowIso,
        });

        try {
          const cachedMaster = loadMasterStoresCache();
          if (cachedMaster.length > 0) {
            const updatedMaster = cachedMaster.map((m) =>
              cleanPhoneDigits(m.phone) === cleanPhoneDigits(activePhone)
                ? {
                    ...m,
                    storeName: resolvedStoreName || m.storeName,
                    username: nextSettings.loginUsername || nextSettings.ownerName || m.username,
                    displayPhone: nextSettings.displayPhone || m.displayPhone,
                    address: nextSettings.address || '',
                    enableOnlineStore: nextSettings.enableOnlineStore !== false,
                    ...(chosenPwd ? { loginPassword: chosenPwd, hasCustomPassword: true } : {}),
                  }
                : m
            );
            saveMasterStoresCache(updatedMaster);
          }
        } catch {}
      }

      onSave(nextSettings);
      try {
        window.dispatchEvent(new CustomEvent('sahanya_local_data_changed', { detail: { phone: activePhone } }));
      } catch {}

      if (activePhone) {
        await syncWithServer(activePhone).catch(() => {});
        await toggleStoreOnlineStoreOnServer(
          nextSettings.enableOnlineStore !== false,
          activePhone,
          nextSettings
        ).catch(() => {});
      }

      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        setIsSaving(false);
        onClose(lockNow === true);
      }, 350);
    } catch {
      setIsSaving(false);
      setFormError('තොරතුරු සුරැකීමේදී දෝෂයක් ඇති විය.');
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        try {
          const targetSize = 512;
          const maxDim = 480;
          let w = img.width || maxDim;
          let h = img.height || maxDim;
          if (w >= h) {
            h = Math.max(1, Math.round((h * maxDim) / w));
            w = maxDim;
          } else {
            w = Math.max(1, Math.round((w * maxDim) / h));
            h = maxDim;
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetSize, targetSize);
            const dx = Math.round((targetSize - w) / 2);
            const dy = Math.round((targetSize - h) / 2);
            ctx.drawImage(img, dx, dy, w, h);
            let out = canvas.toDataURL('image/png');
            if (out.length > 350000) {
              out = canvas.toDataURL('image/jpeg', 0.85);
            }
            setFormData((prev) => ({ ...prev, logoUrl: out }));
            return;
          }
        } catch {}
        setFormData((prev) => ({ ...prev, logoUrl: dataUrl }));
      };
      img.onerror = () => setFormData((prev) => ({ ...prev, logoUrl: dataUrl }));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handlePaymentQrUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData((prev) => ({ ...prev, paymentQrUrl: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-xl p-5 sm:p-6 shadow-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <StoreBrandLogo
              storePhone={activePhoneOnOpen}
              logoUrl={formData.logoUrl}
              storeName={formData.storeNameSinhala || formData.storeName}
              className="w-10 h-10 rounded-xl shrink-0 shadow"
            />
            <div className="min-w-0">
              <h3 className="font-bold text-slate-100 text-base truncate">
                {formData.storeNameSinhala || formData.storeName || 'ආයතනයේ තොරතුරු'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {isBuiltinDevAccount
                  ? 'OD MART · Developer Master App (0761402409)'
                  : `ලියාපදිංචි ආයතනය · ${formData.displayPhone || activePhoneOnOpen || 'Store Profile'}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="settings-back-to-pos-btn"
              onClick={onBackToPos || (() => onClose(false))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{backLabel || 'ආපසු POS'}</span>
            </button>
            <button
              type="button"
              onClick={() => onClose(false)}
              className="text-slate-400 hover:text-white font-bold p-1 cursor-pointer"
              title="ඉවත් වන්න"
            >
              ✕
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-xs">
          {/* Owner / Login Username (Registration Identity) */}
          <div className="bg-slate-950/70 border border-indigo-500/30 rounded-xl p-3">
            <label className="text-indigo-300 font-semibold flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-indigo-400" />
                <span>ලියාපදිංචි නම / පරිශීලක නාමය (Owner / Login Username):</span>
              </span>
              {isBuiltinDevAccount && (
                <span className="text-[10px] text-amber-400 font-normal">(සංවර්ධක ගිණුම — නොවෙනස්වේ)</span>
              )}
            </label>
            <input
              type="text"
              readOnly={isBuiltinDevAccount}
              value={formData.ownerName || ''}
              onChange={(e) => {
                if (isBuiltinDevAccount) return;
                setFormData({
                  ...formData,
                  ownerName: e.target.value,
                  loginUsername: e.target.value,
                });
              }}
              placeholder="පිවිසීම සඳහා භාවිතා කරන නම..."
              className={`w-full mt-1.5 px-3 py-2 rounded-xl border font-semibold focus:outline-none ${
                isBuiltinDevAccount
                  ? 'bg-slate-900/50 text-slate-400 border-slate-800 cursor-not-allowed'
                  : 'bg-slate-900 text-slate-100 border-slate-700 focus:border-indigo-500'
              }`}
            />
          </div>

          {/* Store Names */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 font-semibold">ආයතනයේ නම (සිංහලෙන්):</label>
              <input
                type="text"
                required
                value={formData.storeNameSinhala}
                onChange={(e) => setFormData({ ...formData, storeNameSinhala: e.target.value })}
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-slate-300 font-semibold">Store Name (English):</label>
              <input
                type="text"
                required
                value={formData.storeName}
                onChange={(e) => setFormData({ ...formData, storeName: e.target.value })}
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Tagline */}
          <div>
            <label className="text-slate-300 font-semibold">තේමා පාඨය (Tagline / Slogan):</label>
            <input
              type="text"
              value={formData.tagline}
              onChange={(e) => setFormData({ ...formData, tagline: e.target.value })}
              placeholder="උදා: නැවුම් මස්, මාළු සහ තොග බඩු සුපිරි මිලට"
              className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Address & City */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="text-slate-300 font-semibold">ලිපිනය (Store Address):</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-slate-300 font-semibold">නගරය (City / Town):</label>
              <input
                type="text"
                value={formData.city || ''}
                placeholder="උදා: DENIYAYA"
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500 font-semibold"
              />
            </div>
          </div>

          {/* Contact Numbers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 font-semibold">දුරකථන අංකය (Phone):</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="07XXXXXXXX"
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-slate-300 font-semibold">WhatsApp අංකය (9477XXXXXXX):</label>
              <input
                type="text"
                value={formData.whatsapp}
                onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Logo Upload & Removal */}
          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex items-center justify-between gap-3">
            <div>
              <label className="text-slate-300 font-semibold block">ආයතනයේ ලාංඡනය / පින්තූරය (Store Logo):</label>
              <p className="text-[10px] text-slate-500">බිල්පතේ සහ Online Store හි දිස්වන ලාංඡනය</p>
            </div>
            <div className="flex items-center gap-2.5">
              {formData.logoUrl && (
                <>
                  <img
                    src={formData.logoUrl}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 object-contain bg-white rounded p-1 border border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setFormData((prev) => ({ ...prev, logoUrl: '' }))}
                    className="text-[10px] text-rose-400 hover:text-rose-300 px-2 py-1 rounded bg-rose-950/40 border border-rose-500/30 flex items-center gap-1 cursor-pointer"
                    title="ලාංඡනය ඉවත් කරන්න"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>ඉවත් කරන්න</span>
                  </button>
                </>
              )}
              <label className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors">
                <Upload className="w-3.5 h-3.5" />
                <span>{formData.logoUrl ? 'වෙනස් කරන්න' : 'රූපය තෝරන්න'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Online Payment QR & Bank Details */}
          <div className="bg-slate-950/80 border border-emerald-900/50 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center gap-2 pb-1.5 border-b border-slate-800">
              <QrCode className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold text-emerald-200">
                Online ගෙවීම් — බැංකු ගිණුම් හා QR Code සැකසුම්
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label className="text-slate-300 text-[11px] font-semibold flex items-center gap-1">
                  <Landmark className="w-3 h-3 text-emerald-400" />
                  <span>බැංකුවේ නම (Bank):</span>
                </label>
                <input
                  type="text"
                  value={formData.bankName || ''}
                  onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                  placeholder="BOC / Sampath / Commercial"
                  className="w-full mt-1 bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-slate-300 text-[11px] font-semibold">ශාඛාව (Branch):</label>
                <input
                  type="text"
                  value={formData.bankBranch || ''}
                  onChange={(e) => setFormData({ ...formData, bankBranch: e.target.value })}
                  placeholder="උදා: Matara / Kandy"
                  className="w-full mt-1 bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-slate-300 text-[11px] font-semibold flex items-center gap-1">
                  <CreditCard className="w-3 h-3 text-emerald-400" />
                  <span>ගිණුම් අංකය (Account No):</span>
                </label>
                <input
                  type="text"
                  value={formData.bankAccountNumber || ''}
                  onChange={(e) => setFormData({ ...formData, bankAccountNumber: e.target.value })}
                  placeholder="උදා: 0012345678"
                  className="w-full mt-1 bg-slate-900 text-slate-100 font-mono px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="text-slate-300 text-[11px] font-semibold">ගිණුම් හිමියාගේ නම:</label>
                <input
                  type="text"
                  value={formData.bankAccountName || ''}
                  onChange={(e) => setFormData({ ...formData, bankAccountName: e.target.value })}
                  placeholder="Account Name"
                  className="w-full mt-1 bg-slate-900 text-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <div>
                <div className="text-slate-300 font-semibold">ආයතනයේ LankaQR / Payment QR රූපය (විකල්ප):</div>
                <p className="text-[10px] text-slate-500">
                  රූපයක් නොමැති නම් ඔබේ දුරකථන හා බැංකු අංකයෙන් QR කේතයක් ස්වයංක්‍රීයව සෑදේ.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {formData.paymentQrUrl && (
                  <>
                    <img
                      src={formData.paymentQrUrl}
                      alt="Payment QR"
                      className="w-10 h-10 object-contain bg-white rounded p-0.5 border border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, paymentQrUrl: '' }))}
                      className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      ඉවත් කරන්න
                    </button>
                  </>
                )}
                <label className="bg-slate-800 hover:bg-slate-700 text-emerald-300 px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors border border-slate-700">
                  <Upload className="w-3.5 h-3.5" />
                  <span>QR Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePaymentQrUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Receipt Footer Message */}
          <div>
            <label className="text-slate-300 font-semibold">බිල්පත යට සටහන (Footer Message):</label>
            <textarea
              rows={2}
              value={formData.receiptFooter}
              onChange={(e) => setFormData({ ...formData, receiptFooter: e.target.value })}
              placeholder="ඔබගේ පැමිණීමට ස්තූතියි! නැවත එන්න"
              className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500 font-sans"
            />
          </div>

          {/* Printer Configuration */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 font-semibold">මුද්‍රණ යන්ත්‍රය (Printer):</label>
              <select
                value={formData.printerWidth}
                onChange={(e) =>
                  setFormData({ ...formData, printerWidth: e.target.value as '80mm' | '58mm' })
                }
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              >
                <option value="80mm">Xprinter XP-80T (80mm Thermal)</option>
                <option value="58mm">Standard 58mm Thermal</option>
              </select>
            </div>

            <div>
              <label className="text-slate-300 font-semibold">කැෂියර් නම (Default Cashier):</label>
              <input
                type="text"
                value={formData.cashierName}
                onChange={(e) => setFormData({ ...formData, cashierName: e.target.value })}
                className="w-full mt-1 bg-slate-950 text-slate-100 px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* POS Terminal & Device Code Configuration */}
          <div className="bg-slate-950/80 border border-blue-900/60 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between pb-1.5 border-b border-blue-900/40">
              <div className="flex items-center gap-2">
                <MonitorSmartphone className="w-4 h-4 text-blue-400" />
                <span className="text-xs font-bold text-blue-200">
                  උපාංග / කවුන්ටර අංකය (POS Terminal Code)
                </span>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 font-semibold">
                බිල්පත් අංකය: INV-YYYYMMDD-{terminalCodeInput || 'D1'}-XXXX
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <div>
                <label className="text-slate-300 text-xs font-semibold block mb-1">
                  කවුන්ටර කේතය (Terminal ID):
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={terminalCodeInput}
                  onChange={(e) => setTerminalCodeInput(e.target.value.toUpperCase())}
                  placeholder="D1, D2, D3..."
                  className="w-full bg-slate-900 text-blue-300 font-mono font-bold px-3 py-1.5 rounded-lg border border-blue-500/50 focus:outline-none focus:border-blue-400 text-sm uppercase"
                />
              </div>
              <div className="sm:col-span-2 text-[11px] text-slate-400 leading-relaxed">
                එකම දුරකථන අංකයෙන් විවිධ දුරකථන හෝ පරිගණක (Multi-Device) මගින් බිල් නිකුත් කිරීමේදී බිල්පත් අංක එකිනෙක ගැටීම වැළැක්වීමට මෙම කේතය භාවිතා වේ. (උදා: Device 1 සඳහා <span className="text-blue-300 font-mono">D1</span>, Device 2 සඳහා <span className="text-blue-300 font-mono">D2</span>).
              </div>
            </div>
          </div>

          {/* Security & Access Protection (Protected by Admin PIN) */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-800/80">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold text-slate-200">
                පද්ධති ආරක්ෂණ මුරපද (Security Passwords)
              </span>
            </div>

            {isBuiltinDevAccount && (
              <div className="text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-500/30 rounded-lg px-3 py-2">
                App සංවර්ධනයේදී සකස් කළ මුල් ගිණුමේ පරිශීලක නාමය සහ මුරපදය වෙනස් කළ නොහැක. අනෙකුත් සියලුම වෙළඳසැල් තොරතුරු මෙතැනින් වෙනස් කර සුරැකිය හැක.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Settings Admin PIN — ONLY shown in Developer Master App (0761402409) */}
              {isBuiltinDevAccount && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-amber-300 mb-1">
                    Settings PIN අංකය (Admin PIN):
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPin ? 'text' : 'password'}
                      disabled
                      value={adminPinInput}
                      onChange={(e) => setAdminPinInput(e.target.value)}
                      placeholder="නොවෙනස්වේ"
                      className="w-full px-3 py-1.5 pr-8 bg-slate-900 text-slate-100 rounded-lg border border-amber-500/40 focus:border-amber-400 focus:outline-none text-xs font-mono tracking-widest disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPin((prev) => !prev)}
                      className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-400 hover:text-slate-200"
                    >
                      {showAdminPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Developer Master App ප්‍රධාන PIN ආරක්ෂාව.
                  </span>
                </div>
              )}

              {/* New Store Password — shown ONLY in Registered Store Apps */}
              {!isBuiltinDevAccount && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-emerald-300 mb-1">
                    නව වෙළඳසැල් මුරපදය (New Store Password):
                  </label>
                  <div className="relative">
                    <input
                      type={showSystemPwd ? 'text' : 'password'}
                      value={systemPwdInput}
                      onChange={(e) => setSystemPwdInput(e.target.value)}
                      placeholder="නව මුරපදයක් ඇතුළත් කරන්න..."
                      className="w-full px-3 py-1.5 pr-8 bg-slate-900 text-slate-100 rounded-lg border border-emerald-500/40 focus:border-emerald-400 focus:outline-none text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSystemPwd((prev) => !prev)}
                      className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-400 hover:text-slate-200"
                    >
                      {showSystemPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    මුරපදය වෙනස් කළ පසු පැරණි මුරපදයෙන් App එක Open කළ නොහැක. දුරකථන Login, බිල්පත් සහ තොග කළමනාකරණය සඳහා නව මුරපදය වලංගු වේ.
                  </span>
                  {!hasActiveCredentialSession && (
                    <div className="mt-2">
                      <label className="block text-[11px] font-semibold text-amber-300 mb-1">
                        වත්මන් මුරපදය (Username/මුරපදය වෙනස් කරන්නේ නම් පමණි):
                      </label>
                      <input
                        type="password"
                        value={currentPwdInput}
                        onChange={(e) => setCurrentPwdInput(e.target.value)}
                        placeholder="වත්මන් මුරපදය ඇතුළත් කරන්න..."
                        className="w-full px-3 py-1.5 bg-slate-900 text-slate-100 rounded-lg border border-amber-500/40 focus:border-amber-400 focus:outline-none text-xs font-mono"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Online Store Opt-In Toggle (hidden in offline standalone apps) */}
              {!isOfflineStandaloneMode() && (
                <div className="sm:col-span-2 pt-2 border-t border-slate-800/80">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      id="enable-online-store-checkbox"
                      checked={formData.enableOnlineStore !== false}
                      onChange={(e) => setFormData((prev) => ({ ...prev, enableOnlineStore: e.target.checked }))}
                      className="w-4 h-4 rounded text-emerald-500 bg-slate-900 border-slate-700 focus:ring-emerald-500"
                    />
                    <ShoppingBag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-xs text-emerald-200 font-semibold">
                      Online Store හි අපගේ භාණ්ඩ විකිණීම සඳහා පෙන්වන්න (Publish Stock to Online Store)
                    </span>
                  </label>
                </div>
              )}

              {/* Auto-Lock Toggle on Exit */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-800/80">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    id="auto-lock-on-settings-exit-checkbox"
                    checked={formData.autoLockOnSettingsExit === true}
                    onChange={(e) => setFormData((prev) => ({ ...prev, autoLockOnSettingsExit: e.target.checked }))}
                    className="w-4 h-4 rounded text-emerald-500 bg-slate-900 border-slate-700 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-slate-300 font-medium">
                    Settings වලින් ඉවත් වූ සැණින් මුළු පද්ධතියම ක්ෂණිකව Lock කරන්න (Auto-Lock on exit)
                  </span>
                </label>
              </div>
            </div>
          </div>

          {formError && (
            <div className="flex items-center gap-2 bg-rose-950/60 border border-rose-500/50 text-rose-200 px-3 py-2 rounded-xl text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => onClose(false)}
              className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2.5 rounded-xl font-semibold text-xs sm:text-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              අවලංගු කරන්න
            </button>
            <button
              type="button"
              id="save-and-lock-btn"
              disabled={isSaving}
              onClick={(e) => void handleSubmit(e, true)}
              className="flex-1 bg-amber-600 hover:bg-amber-500 text-slate-950 py-2.5 px-3 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-lg shadow-amber-950 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>සුරැක Lock කරන්න</span>
            </button>
            <button
              id="save-store-settings-btn"
              type="submit"
              disabled={isSaving}
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 px-3 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-950 transition-colors cursor-pointer disabled:opacity-50"
            >
              {savedSuccess ? <Check className="w-4 h-4" /> : null}
              <span>{savedSuccess ? 'සුරැකිණි!' : isSaving ? 'සුරැකෙමින්...' : 'සුරකින්න (Save)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
