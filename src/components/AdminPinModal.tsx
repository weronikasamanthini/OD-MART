import React, { useState, useEffect, useRef } from 'react';
import { ShieldAlert, KeyRound, Eye, EyeOff, X, ArrowRight, AlertCircle, User, Lock } from 'lucide-react';
import {
  verifySystem8888Pin,
  verifyUsernameAndPassword,
  doesUsernameMatchStore,
  setStoreLoginUsername,
  setStorePassword,
  applyServerPasswordHashToLocal,
  isPasswordPendingSync,
  setAdminSessionUnlocked,
  saveCredentialAuthToken,
  MASTER_DEVELOPER_PHONE,
  PRIMARY_STORE_PHONE,
} from '../utils/security';
import { getActiveStorePhone, loadEmployees, cleanPhoneDigits } from '../utils/storage';

export interface AdminPinModalProps {
  targetName: string; // e.g. "බැංකු ගනුදෙනු", "පද්ධති මෙනුව", "සැපයුම්කරුවන්", "පද්ධති සැකසුම් (Settings)"
  mode?: 'phone_password' | 'fixed_8888';
  requireQrFixedPin?: boolean; // backwards-compatible flag mapping to fixed_8888
  phone?: string;
  onSuccess: () => void;
  onClose: () => void;
}

export const AdminPinModal: React.FC<AdminPinModalProps> = ({
  targetName,
  mode = 'phone_password',
  requireQrFixedPin,
  phone,
  onSuccess,
  onClose,
}) => {
  const isFixed8888 = mode === 'fixed_8888' || Boolean(requireQrFixedPin);
  const activePhone = phone || getActiveStorePhone();

  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      usernameInputRef.current?.focus();
    }, 80);
    return () => clearTimeout(timer);
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUsername = username.trim();
    const cleanPin = pin.trim();

    if (!cleanUsername) {
      setError('කරුණාකර පරිශීලක නාමය (Username) ඇතුළත් කරන්න.');
      usernameInputRef.current?.focus();
      return;
    }

    if (!cleanPin) {
      setError('කරුණාකර මුරපදය (Password) ඇතුළත් කරන්න.');
      passwordInputRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    setError(null);

    // Check whether username matches store account or active admin/manager employee
    const lowerUser = cleanUsername.toLowerCase();
    const cleanUserDigits = cleanPhoneDigits(cleanUsername);
    const isAdminEmpUsername = (() => {
      try {
        const emps = loadEmployees(activePhone);
        return emps.some(
          (emp) =>
            emp.isActive &&
            (emp.role === 'admin' || emp.role === 'manager') &&
            (emp.name.trim().toLowerCase() === lowerUser ||
              (emp.phone && cleanUserDigits && cleanPhoneDigits(emp.phone) === cleanUserDigits))
        );
      } catch {
        return false;
      }
    })();
    const usernameAllowedForStore = doesUsernameMatchStore(cleanUsername, activePhone) || isAdminEmpUsername;

    // Mode 1: Fixed 8888 System PIN (strictly for Data Transfer & System Settings)
    if (isFixed8888) {
      try {
        if (!usernameAllowedForStore) {
          setError('පරිශීලක නාමය හෝ මුරපදය වැරදියි! කරුණාකර නිවැරදිව ඇතුළත් කරන්න.');
          setPin('');
          usernameInputRef.current?.focus();
          return;
        }

        const isLocalValid = verifySystem8888Pin(cleanPin);
        let isServerValid = false;
        try {
          const res = await fetch('/api/auth/verify-qr-code-pin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin: cleanPin }),
          });
          const data = await res.json();
          isServerValid = Boolean(data?.valid);
        } catch {
          isServerValid = isLocalValid;
        }

        if (isLocalValid || isServerValid) {
          setStoreLoginUsername(cleanUsername, activePhone);
          setAdminSessionUnlocked(true);
          onSuccess();
          onClose();
        } else {
          setError('පරිශීලක නාමය හෝ ආරක්ෂක මුරපදය වැරදියි! කරුණාකර නිවැරදිව ඇතුළත් කරන්න.');
          setPin('');
          passwordInputRef.current?.focus();
        }
      } catch {
        setError('ඇතුළත් කළ තොරතුරු වැරදියි! කරුණාකර නිවැරදිව ඇතුළත් කරන්න.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Mode 2: Username + Password verification (uses Registered Name / Username + Password)
    try {
      const cleanActive = cleanPhoneDigits(activePhone);
      const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;

      const checkLocalAdmin = () => {
        const localRes = verifyUsernameAndPassword(cleanUsername, cleanPin, activePhone);
        const resolvedClean = cleanPhoneDigits(localRes.resolvedPhone || activePhone);
        const belongsToCurrentStore =
          !cleanActive ||
          !resolvedClean ||
          resolvedClean === cleanActive ||
          resolvedClean === MASTER_DEVELOPER_PHONE;
        if (localRes.valid && belongsToCurrentStore) {
          setStoreLoginUsername(cleanUsername, activePhone);
          try {
            sessionStorage.removeItem('sahanya_current_login_password');
          } catch {}
          setAdminSessionUnlocked(true);
          onSuccess();
          onClose();
          return true;
        }
        return false;
      };

      if (!isOnlineNow || isPasswordPendingSync(activePhone)) {
        if (checkLocalAdmin()) return;
      }

      if (isOnlineNow) {
        let isServerValid = false;
        let serverNeedsSetup = false;
        let serverData: any = null;
        try {
          const res = await fetch('/api/sync/verify-phone-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: activePhone,
              username: cleanUsername,
              password: cleanPin,
            }),
          });
          serverData = await res.json();
          serverNeedsSetup = Boolean(serverData?.needsSetup);
          const serverPhoneClean = cleanPhoneDigits(serverData?.phone || activePhone);
          const serverBelongsToStore =
            !cleanActive ||
            !serverPhoneClean ||
            serverPhoneClean === cleanActive ||
            serverPhoneClean === MASTER_DEVELOPER_PHONE;
          isServerValid = Boolean(serverData?.valid && serverBelongsToStore);
        } catch {
          // Offline / server unreachable -> fallback to local check
          if (checkLocalAdmin()) return;
        }

        if (isServerValid) {
          const targetPhone = serverData?.phone || activePhone;
          if (serverData?.credentialAuthToken) {
            saveCredentialAuthToken(targetPhone, serverData.credentialAuthToken, Boolean(serverData?.isMaster));
          }
          const isMasterDevTarget = targetPhone === MASTER_DEVELOPER_PHONE;
          const canonicalUser = String(serverData?.username || serverData?.user?.name || '').trim();
          if (!isMasterDevTarget) {
            setStoreLoginUsername(canonicalUser || cleanUsername, targetPhone, Boolean(canonicalUser));
          }
          try {
            sessionStorage.removeItem('sahanya_current_login_password');
          } catch {}
          if (!isMasterDevTarget && targetPhone) {
            if (serverData?.passwordHash && (serverData?.passwordCustomChanged || targetPhone !== PRIMARY_STORE_PHONE)) {
              applyServerPasswordHashToLocal(targetPhone, serverData.passwordHash, serverData.passwordUpdatedAt);
            } else if (serverData?.isAdmin && cleanPin !== MASTER_DEVELOPER_PHONE && targetPhone !== PRIMARY_STORE_PHONE) {
              setStorePassword(cleanPin, targetPhone);
            }
          }
          setAdminSessionUnlocked(true);
          onSuccess();
          onClose();
          return;
        }

        if (serverNeedsSetup && checkLocalAdmin()) {
          return;
        }
      }

      setError('ලියාපදිංචි නම (Username) හෝ මුරපදය වැරදියි! කරුණාකර නැවත උත්සාහ කරන්න.');
      setPin('');
      passwordInputRef.current?.focus();
    } catch {
      setError('පරිශීලක නාමය හෝ මුරපදය පරීක්ෂා කිරීමේදී දෝෂයක් ඇති විය.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      id="admin-pin-security-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-sm rounded-2xl bg-slate-900 border-2 p-6 shadow-2xl shadow-black/80 flex flex-col items-center text-center ${
          isFixed8888 ? 'border-amber-500/50' : 'border-indigo-500/50'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="w-full flex items-center justify-between pb-3 mb-2 border-b border-slate-800">
          <div
            className={`flex items-center gap-2 font-bold text-xs sm:text-sm ${
              isFixed8888 ? 'text-amber-400' : 'text-indigo-400'
            }`}
          >
            {isFixed8888 ? (
              <ShieldAlert className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4 text-emerald-400" />
            )}
            <span>
              {isFixed8888
                ? 'ආරක්ෂක පිවිසුම (System Auth)'
                : 'පරිශීලක පිවිසුම (Login Required)'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Icon & Description (Strictly never display phone number, username, or password) */}
        <div className="my-2">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-2.5 shadow-inner ${
              isFixed8888
                ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400'
                : 'bg-indigo-500/10 border border-indigo-500/30 text-indigo-400'
            }`}
          >
            {isFixed8888 ? <KeyRound className="w-6 h-6" /> : <Lock className="w-6 h-6 text-emerald-400" />}
          </div>
          <h2 className="text-sm sm:text-base font-bold text-slate-100 leading-snug">
            {targetName} වෙත පිවිසීම
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            මෙම අංශයට පිවිසීමට ඔබ ලියාපදිංචි වූ නම (Register Name / Username) සහ මුරපදය (Password) ඇතුළත් කරන්න.
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} autoComplete="off" className="w-full space-y-3 mt-2">
          {/* Username Input */}
          <div className="text-left">
            <label
              htmlFor="admin-username-input"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              ලියාපදිංචි නම / පරිශීලක නාමය (Register Name / Username):
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                <User className="w-4 h-4" />
              </div>
              <input
                ref={usernameInputRef}
                id="admin-username-input"
                name="modal_manual_username"
                type="text"
                maxLength={64}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="ලියාපදිංචි නම (Register Name) ඇතුළත් කරන්න"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className={`w-full pl-9 pr-3.5 py-2.5 bg-slate-950 text-slate-100 rounded-xl border outline-none font-mono text-sm tracking-wide transition-all ${
                  isFixed8888
                    ? 'border-slate-700 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30'
                    : 'border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30'
                }`}
              />
            </div>
          </div>

          {/* Password Input */}
          <div className="text-left">
            <label
              htmlFor="admin-pin-input"
              className="block text-[11px] font-semibold text-slate-300 mb-1"
            >
              මුරපදය (Password):
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                <KeyRound className="w-4 h-4" />
              </div>
              <input
                ref={passwordInputRef}
                id="admin-pin-input"
                name="modal_manual_password"
                type={showPin ? 'text' : 'password'}
                maxLength={32}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="මුරපදය ඇතුළත් කරන්න"
                autoComplete="new-password"
                className={`w-full pl-9 pr-10 py-2.5 bg-slate-950 text-slate-100 rounded-xl border outline-none font-mono text-sm tracking-wider transition-all ${
                  isFixed8888
                    ? 'border-slate-700 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30'
                    : 'border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                title={showPin ? 'සඟවන්න' : 'පෙන්වන්න'}
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Error Message */}
          {error && (
            <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300 text-xs text-left animate-fadeIn">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
            >
              අවලංගු කරන්න
            </button>
            <button
              type="submit"
              id="admin-pin-submit-btn"
              disabled={isSubmitting || !username.trim() || !pin.trim()}
              className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs shadow-md flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
                isFixed8888
                  ? 'bg-amber-600 hover:bg-amber-500 text-slate-950 shadow-amber-950'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950'
              }`}
            >
              <span>{isSubmitting ? 'තහවුරු කරමින්...' : 'පිවිසෙන්න'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!isFixed8888 && (
            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  window.dispatchEvent(new CustomEvent('sahanya_open_forgot_password'));
                }}
                className="text-[11px] text-amber-400 hover:text-amber-300 underline transition-colors cursor-pointer"
              >
                මුරපදය අමතකද? (Forgot Password)
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

