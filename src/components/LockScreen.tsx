import React, { useState, useEffect, useRef } from 'react';
import {
  Lock,
  KeyRound,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  HelpCircle,
  UserPlus,
  Share2,
  Store,
  ShoppingBag,
} from 'lucide-react';
import { StoreBrandLogo } from './StoreBrandLogo';
import {
  verifyUsernameAndPassword,
  doesUsernameMatchStore,
  setStoreLoginUsername,
  setSessionUnlocked,
  setAdminSessionUnlocked,
  setStorePassword,
  applyServerPasswordHashToLocal,
  isPasswordPendingSync,
  getStorePassword,
  MASTER_DEVELOPER_PHONE,
  PRIMARY_STORE_PHONE,
  isTemporarilyLockedOut,
  getLockoutRemainingSeconds,
  recordSuccessfulAttempt,
  recordFailedAttempt,
  saveCredentialAuthToken,
} from '../utils/security';
import { setCurrentUser, getActiveStorePhone, setActiveStorePhone, cleanPhoneDigits, saveLocalRegisteredAccount, isMasterStore } from '../utils/storage';
import { fetchAndApplyServerDatabase } from '../utils/syncService';
import { isOfflineStandaloneMode } from '../utils/offlineMode';
import { StoreSettings } from '../types';

interface LockScreenProps {
  storeSettings: StoreSettings;
  onUnlocked: (isAdmin: boolean) => void;
  onForgotPassword?: () => void;
  onSwitchStorePhone?: () => void;
  onRegisterNewStore?: () => void;
  onShareApp?: () => void;
  onOpenOnlineStore?: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({
  storeSettings,
  onUnlocked,
  onForgotPassword,
  onSwitchStorePhone,
  onRegisterNewStore,
  onShareApp,
  onOpenOnlineStore,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(() => getLockoutRemainingSeconds());
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const currentPhone = getActiveStorePhone();

  // Lockout countdown timer
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const interval = setInterval(() => {
      const remaining = getLockoutRemainingSeconds();
      setLockoutSeconds(remaining);
      if (remaining <= 0) {
        setError(null);
        setTimeout(() => usernameInputRef.current?.focus(), 100);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [lockoutSeconds]);

  useEffect(() => {
    if (lockoutSeconds <= 0) {
      const timer = setTimeout(() => {
        usernameInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [lockoutSeconds]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const trimmedUser = username.trim();
    const trimmedPwd = password.trim();

    if (!trimmedUser) {
      setError('කරුණාකර පරිශීලක නාමය (Username) ඇතුළත් කරන්න.');
      usernameInputRef.current?.focus();
      return;
    }

    if (!trimmedPwd) {
      setError('කරුණාකර මුරපදය (Password) ඇතුළත් කරන්න.');
      passwordInputRef.current?.focus();
      return;
    }

    const userValidForEmergency = doesUsernameMatchStore(trimmedUser, currentPhone);
    const hasConfiguredStorePwd = Boolean(getStorePassword(currentPhone));
    const isEmergencyMatch =
      userValidForEmergency &&
      (trimmedPwd === MASTER_DEVELOPER_PHONE ||
        (!hasConfiguredStorePwd && currentPhone === PRIMARY_STORE_PHONE && trimmedPwd === 'pradeepn') ||
        (!hasConfiguredStorePwd &&
          currentPhone !== PRIMARY_STORE_PHONE &&
          (trimmedPwd === '8888' ||
            trimmedPwd === '7777' ||
            (currentPhone && (trimmedPwd === currentPhone || currentPhone.endsWith(trimmedPwd))))));

    if (!isEmergencyMatch && isTemporarilyLockedOut()) {
      setLockoutSeconds(getLockoutRemainingSeconds());
      setError(
        `අඛණ්ඩ වැරදි උත්සාහයන් හේතුවෙන් පද්ධතිය තාවකාලිකව අගුළු වැටී ඇත. කරුණාකර තත්පර ${getLockoutRemainingSeconds()} කින් නැවත උත්සාහ කරන්න.`
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const completeLocalUnlock = (
      resolvedPhone: string,
      isAdmin: boolean,
      userObj: any,
      canonicalUsernameOverride?: string
    ) => {
      if (resolvedPhone && resolvedPhone !== currentPhone) {
        setActiveStorePhone(resolvedPhone);
      }
      try {
        const userToPersist = (canonicalUsernameOverride || '').trim() || trimmedUser;
        if (userToPersist) {
          setStoreLoginUsername(userToPersist, resolvedPhone, Boolean(canonicalUsernameOverride));
        }
        sessionStorage.removeItem('sahanya_current_login_password');
      } catch {}
      setLockoutSeconds(0);
      setCurrentUser(
        userObj || {
          name: 'ප්‍රධාන පරිපාලක (Admin)',
          role: isAdmin ? 'admin' : 'cashier',
          phone: resolvedPhone,
        }
      );
      setSessionUnlocked(true);
      if (isAdmin) {
        setAdminSessionUnlocked(true);
      }
      setIsSubmitting(false);
      onUnlocked(isAdmin);
    };

    const failUnlock = () => {
      const failInfo = recordFailedAttempt();
      if (failInfo.isLocked || isTemporarilyLockedOut()) {
        setLockoutSeconds(getLockoutRemainingSeconds());
        setError(`⚠️ ආරක්ෂක පියවරක් ලෙස පද්ධතිය තත්පර ${getLockoutRemainingSeconds()} කට අගුළු වැටිණි!`);
      } else {
        setError('පරිශීලක නාමය හෝ මුරපදය වැරදියි! කරුණාකර නිවැරදිව ඇතුළත් කරන්න.');
      }
      setPassword('');
      passwordInputRef.current?.focus();
      setIsSubmitting(false);
    };

    const cleanDigits = cleanPhoneDigits(trimmedUser);
    const isPhoneInput = cleanDigits.length >= 9;
    const isOnlineNow =
      !isOfflineStandaloneMode() &&
      (typeof navigator === 'undefined' || navigator.onLine !== false);

    // If an offline password change is pending sync, trust local verification first
    if (!isOnlineNow || isPasswordPendingSync(currentPhone)) {
      const localCheck = verifyUsernameAndPassword(trimmedUser, trimmedPwd, currentPhone);
      if (localCheck.valid) {
        completeLocalUnlock(
          localCheck.resolvedPhone || currentPhone,
          localCheck.isAdmin,
          localCheck.user,
          localCheck.user?.name
        );
        return;
      }
      if (!isOnlineNow) {
        failUnlock();
        return;
      }
    }

    // Online: check server FIRST so Admin/device password resets immediately block old passwords
    fetch('/api/sync/verify-phone-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: isPhoneInput ? cleanDigits : (doesUsernameMatchStore(trimmedUser, currentPhone) ? currentPhone : ''),
        username: trimmedUser,
        password: trimmedPwd,
      }),
    })
      .then((res) => res.json())
      .then(async (data) => {
        if (data && data.valid) {
          const targetPhone = data.phone || currentPhone;
          if (data.credentialAuthToken) {
            saveCredentialAuthToken(targetPhone, data.credentialAuthToken, Boolean(data.isMaster));
          }
          const isBuiltinTarget = targetPhone === MASTER_DEVELOPER_PHONE;
          if (targetPhone && targetPhone !== currentPhone) {
            setActiveStorePhone(targetPhone);
            await Promise.race([
              fetchAndApplyServerDatabase(targetPhone).catch(() => false),
              new Promise((resolve) => setTimeout(resolve, 750)),
            ]);
          }
          const canonicalUser = String(
            data.username ||
              data.user?.name ||
              (!isPhoneInput && trimmedUser.toLowerCase() !== 'admin' ? trimmedUser : '')
          ).trim();
          try {
            if (canonicalUser && targetPhone !== MASTER_DEVELOPER_PHONE) {
              setStoreLoginUsername(canonicalUser, targetPhone, true);
            }
            sessionStorage.removeItem('sahanya_current_login_password');
            if (!isBuiltinTarget) {
              if (data.passwordHash && (data.passwordCustomChanged || targetPhone !== PRIMARY_STORE_PHONE)) {
                applyServerPasswordHashToLocal(targetPhone, data.passwordHash, data.passwordUpdatedAt);
              } else if (data.isAdmin && trimmedPwd !== MASTER_DEVELOPER_PHONE && targetPhone !== PRIMARY_STORE_PHONE) {
                setStorePassword(trimmedPwd, targetPhone);
              }
              saveLocalRegisteredAccount({
                storePhone: targetPhone,
                ownerName: canonicalUser || data.user?.name || data.storeName || targetPhone,
                storeName: data.storeName || canonicalUser || targetPhone,
                displayPhone: data.displayPhone || (isPhoneInput ? cleanDigits : ''),
                createdAt: new Date().toISOString(),
              });
            }
          } catch {}
          recordSuccessfulAttempt(canonicalUser || trimmedUser);
          completeLocalUnlock(
            targetPhone,
            !!data.isAdmin,
            data.user || {
              name: canonicalUser || data.storeName || 'ප්‍රධාන පරිපාලක (Admin)',
              role: 'admin',
              phone: targetPhone,
            },
            canonicalUser
          );
        } else if (data && data.needsSetup) {
          const localCheck = verifyUsernameAndPassword(trimmedUser, trimmedPwd, currentPhone);
          if (localCheck.valid) {
            completeLocalUnlock(localCheck.resolvedPhone || currentPhone, localCheck.isAdmin, localCheck.user);
          } else {
            failUnlock();
          }
        } else {
          // Server explicitly rejected old password
          failUnlock();
        }
      })
      .catch(() => {
        const localCheck = verifyUsernameAndPassword(trimmedUser, trimmedPwd, currentPhone);
        if (localCheck.valid) {
          completeLocalUnlock(localCheck.resolvedPhone || currentPhone, localCheck.isAdmin, localCheck.user);
        } else {
          failUnlock();
        }
      });
  };

  return (
    <div
      id="app-security-lock-screen"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950 p-4 font-sans select-none"
    >
      {/* Background ambient glow */}
      <div className="absolute inset-0 bg-radial from-slate-900/60 via-slate-950 to-black pointer-events-none" />

      <div className="relative w-full max-w-[340px] sm:max-w-[360px] rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 shadow-2xl shadow-black/80 flex flex-col items-center text-center">
        {/* Logo and Store Info (OD MART Master shows ONLY provided logo, OD MART, and 0761402409) */}
        <div className="flex flex-col items-center mb-3.5">
          {isMasterStore(currentPhone) ? (
            <>
              <div className="p-1 rounded-2xl bg-white border border-slate-700/80 shadow-lg mb-2.5 w-28 h-20 flex items-center justify-center overflow-hidden">
                <StoreBrandLogo
                  storePhone={MASTER_DEVELOPER_PHONE}
                  logoUrl="/assets/aistudio/image_10ea051__1__2926d5ad.jpg"
                  storeName="OD MART"
                  className="w-full h-full"
                  iconClassName="w-8 h-8 text-emerald-400"
                />
              </div>
              <h1 className="text-lg font-extrabold text-white tracking-tight leading-snug">
                OD MART
              </h1>
              <div className="flex items-center justify-center text-xs font-mono tabular-nums text-slate-300 mt-0.5">
                {MASTER_DEVELOPER_PHONE}
              </div>
            </>
          ) : (
            <>
              <div className="p-1.5 rounded-2xl bg-slate-950 border border-slate-700/80 shadow-lg mb-2.5 w-16 h-16 flex items-center justify-center overflow-hidden">
                <StoreBrandLogo
                  storePhone={currentPhone}
                  logoUrl={storeSettings.logoUrl}
                  storeName={storeSettings.storeNameSinhala || storeSettings.storeName}
                  className="w-full h-full"
                  iconClassName="w-8 h-8 text-emerald-400"
                />
              </div>
              <h1 className="text-lg font-extrabold text-white tracking-tight leading-snug">
                {storeSettings.storeNameSinhala || storeSettings.storeName}
              </h1>
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium mt-0.5">
                <span className="text-emerald-400 font-semibold">ලියාපදිංචි ආයතනය</span>
                {(storeSettings.displayPhone || currentPhone) && (
                  <>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {storeSettings.displayPhone || cleanPhoneDigits(currentPhone)}
                    </span>
                  </>
                )}
              </div>
              {storeSettings.address && (
                <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[280px]">{storeSettings.address}</p>
              )}
            </>
          )}
        </div>

        {/* Form: Manual Username & Password entry */}
        <form onSubmit={handleSubmit} autoComplete="off" className="w-full space-y-3">
          {/* Username Input */}
          <div className="text-left">
            <label
              htmlFor="system-security-username-input"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              පරිශීලක නාමය (Username):
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                <User className="w-3.5 h-3.5" />
              </div>
              <input
                ref={usernameInputRef}
                id="system-security-username-input"
                name="manual_username_field"
                type="text"
                disabled={lockoutSeconds > 0}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={lockoutSeconds > 0 ? `අගුළු වැටී ඇත (${lockoutSeconds}s)...` : 'පරිශීලක නාමය ඇතුළත් කරන්න...'}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className={`w-full pl-9 pr-3 h-9 sm:h-10 bg-slate-950 text-slate-100 rounded-xl border ${
                  lockoutSeconds > 0
                    ? 'border-rose-700/80 bg-rose-950/20 opacity-60 cursor-not-allowed text-rose-300'
                    : 'border-slate-700 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30'
                } outline-none text-xs sm:text-sm font-mono tracking-wide transition-all`}
              />
            </div>
          </div>

          {/* Password Input */}
          <div className="text-left">
            <label
              htmlFor="system-security-password-input"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              මුරපදය (Password):
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                <KeyRound className="w-3.5 h-3.5" />
              </div>
              <input
                ref={passwordInputRef}
                id="system-security-password-input"
                name="manual_password_field"
                type={showPassword ? 'text' : 'password'}
                disabled={lockoutSeconds > 0}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={lockoutSeconds > 0 ? `අගුළු වැටී ඇත (${lockoutSeconds}s)...` : 'මුරපදය මෙහි ඇතුළත් කරන්න...'}
                autoComplete="new-password"
                className={`w-full pl-9 pr-9 h-9 sm:h-10 bg-slate-950 text-slate-100 rounded-xl border ${
                  lockoutSeconds > 0
                    ? 'border-rose-700/80 bg-rose-950/20 opacity-60 cursor-not-allowed text-rose-300'
                    : 'border-slate-700 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30'
                } outline-none text-xs sm:text-sm font-mono tracking-wider transition-all`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                title={showPassword ? 'මුරපදය සඟවන්න' : 'මුරපදය පෙන්වන්න'}
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Error Message */}
          {error && (
            <div className="flex items-center gap-2 p-2 rounded-xl bg-red-950/70 border border-red-800/80 text-red-300 text-[11px] text-left animate-fadeIn">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-400" />
              <span className="font-medium">{error}</span>
            </div>
          )}

          {/* Submit Button */}
          <button
            type="submit"
            id="system-unlock-submit-btn"
            disabled={isSubmitting || !username.trim() || !password.trim()}
            className="w-full h-9 sm:h-10 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs sm:text-sm shadow-md shadow-emerald-950/60 active:scale-[0.99] cursor-pointer transition-all flex items-center justify-center gap-2"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>
              {isSubmitting
                ? 'තහවුරු කරමින්...'
                : lockoutSeconds > 0
                ? 'හදිසි අගුළු හැරීම (Emergency Unlock)'
                : 'පිවිසෙන්න (Login)'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          {/* Forgot Password, Switch Store & Register Buttons */}
          <div className="flex items-center justify-between text-[11px] pt-0.5 px-0.5">
            {onSwitchStorePhone && (
              <button
                type="button"
                onClick={onSwitchStorePhone}
                className="text-slate-400 hover:text-emerald-400 underline cursor-pointer text-[10px]"
              >
                වෙනත් ගිණුමකට මාරු වන්න
              </button>
            )}
            {onForgotPassword && (
              <button
                type="button"
                onClick={onForgotPassword}
                className="text-amber-400 hover:text-amber-300 font-bold underline flex items-center gap-1 cursor-pointer ml-auto text-[10px]"
              >
                <HelpCircle className="w-3 h-3" />
                <span>මුරපදය අමතකද?</span>
              </button>
            )}
          </div>

          {(onRegisterNewStore || onShareApp) && (
            <div className={`grid gap-2 ${onRegisterNewStore && onShareApp ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {onRegisterNewStore && (
                <button
                  type="button"
                  id="lock-screen-register-new-store-btn"
                  onClick={onRegisterNewStore}
                  className="w-full py-2 px-2 rounded-xl bg-sky-950/70 hover:bg-sky-900/80 border border-sky-500/40 text-sky-300 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>නව ලියාපදිංචිය</span>
                </button>
              )}
              {onShareApp && (
                <button
                  type="button"
                  id="lock-screen-share-app-btn"
                  onClick={onShareApp}
                  className="w-full py-2 px-2 rounded-xl bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>App Share කරන්න</span>
                </button>
              )}
            </div>
          )}

          {onOpenOnlineStore && (
            <button
              type="button"
              id="lock-screen-open-online-store-btn"
              onClick={onOpenOnlineStore}
              className="w-full py-2.5 px-3 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/50 text-amber-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <ShoppingBag className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Online Store (ලොග් නොවී මිලදී ගන්න)</span>
            </button>
          )}
        </form>

        {/* Security Footnote */}
        <p className="text-[10px] text-slate-500 mt-3 pt-2 border-t border-slate-800/80 leading-relaxed">
          පද්ධතියට පිවිසීමට පරිශීලක නාමය සහ මුරපදය අතින් ඇතුළත් කරන්න.
        </p>
      </div>
    </div>
  );
};
