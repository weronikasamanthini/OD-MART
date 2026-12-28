import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Lock,
  KeyRound,
  Eye,
  EyeOff,
  X,
  User,
  UserPlus,
  Download,
  MapPin,
  Share2,
  Laptop,
  PlusSquare,
  Share,
  Store,
  ImagePlus,
  Trash2,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  setActiveStorePhone,
  getActiveStorePhone,
  cleanPhoneDigits,
  loadEmployees,
  setCurrentUser,
  saveItems,
  saveBills,
  saveEmployees,
  saveStoreSettings,
  getAllRegisteredStorePhones,
  saveLocalRegisteredAccount,
  findLocalRegisteredAccount,
  queuePendingStoreRegistration,
  getPendingStoreRegistrations,
  loadMasterStoresCache,
  saveMasterStoresCache,
  queuePendingPasswordSync,
  clearPendingPasswordSync,
  withSuppressedStorageSync,
} from '../utils/storage';
import {
  verifyAdminPin,
  verifySystemPassword,
  verifyUsernameAndPassword,
  doesUsernameMatchStore,
  setStoreLoginUsername,
  setSessionUnlocked,
  setAdminSessionUnlocked,
  setStorePassword,
  applyServerPasswordHashToLocal,
  isPasswordPendingSync,
  markPasswordPendingSync,
  hashPasswordClient,
  saveCredentialAuthToken,
  MASTER_DEVELOPER_PHONE,
  PRIMARY_STORE_PHONE,
} from '../utils/security';
import {
  syncWithServer,
  fetchAndApplyServerDatabase,
  connectRealtimeSync,
  flushPendingStoreRegistrations,
  flushPendingPasswordSyncs,
} from '../utils/syncService';
import { MasterStoreDirectoryModal } from './MasterStoreDirectoryModal';
import { StoreBrandLogo } from './StoreBrandLogo';
import { DEFAULT_STORE_SETTINGS } from '../data/initialCatalog';

interface StorePhoneLoginModalProps {
  isOpen: boolean;
  expectedPhone?: string; // If arrived via ?store=077... link or QR
  expectedStoreName?: string; // Optional ?storeName=... from multi-device share link
  expectedPassword?: string; // If arrived via ?store=077...&pwd=... QR code
  initialMode?: 'login' | 'register' | 'install_first';
  canDismiss?: boolean;
  onSuccess: (phone: string, isAdmin?: boolean) => void;
  onClose?: () => void;
  onShareApp?: () => void;
}

export const StorePhoneLoginModal: React.FC<StorePhoneLoginModalProps> = ({
  isOpen,
  expectedPhone,
  expectedStoreName,
  expectedPassword,
  initialMode = 'login',
  canDismiss = false,
  onSuccess,
  onClose,
  onShareApp,
}) => {
  // Primary view is 'login' (both phone and password on one compact card)
  // 'install_first': shown first when opening via shared app link before installing
  // 'forgot_password': for phone number password reset
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [step, setStep] = useState<'install_first' | 'login' | 'register' | 'forgot_password'>(
    initialMode || 'login'
  );
  const [showInstallTip, setShowInstallTip] = useState(false);

  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [activeInputField, setActiveInputField] = useState<'phone' | 'password'>('phone');

  // New store registration fields (register under user's own name)
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regLogoUrl, setRegLogoUrl] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regEnableOnlineStore, setRegEnableOnlineStore] = useState(true);

  // New store setup fallback hint on login
  const [newStoreNeedsSetup, setNewStoreNeedsSetup] = useState(false);

  // Forgot password / recovery state (by phone number, without admin password)
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');

  // Master directory modal state (for Samantha 0761402409)
  const [isMasterDirectoryOpen, setIsMasterDirectoryOpen] = useState(false);

  // Dynamically resolved registered store branding (when ?store=<phone> link is opened)
  const [resolvedExpectedBranding, setResolvedExpectedBranding] = useState<{
    storeName?: string;
    logoUrl?: string;
    displayPhone?: string;
  } | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [successInfo, setSuccessInfo] = useState<string | null>(null);

  const phoneInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const regNameInputRef = useRef<HTMLInputElement>(null);

  const cleanExpected = cleanPhoneDigits(expectedPhone);

  // Initialize state when opened (never pre-fill username or password for manual entry)
  useEffect(() => {
    if (isOpen) {
      setError(null);
      setSuccessInfo(null);
      setLoading(false);
      setNewStoreNeedsSetup(false);
      setShowInstallTip(false);

      if (expectedPassword && cleanExpected) {
        setStep('login');
        setPhoneNumber(cleanExpected);
        setPassword(expectedPassword);
        setRecoveryPhone('');
        setSuccessInfo('✨ QR කේතයෙන් පිවිසුම හඳුනාගන්නා ලදී. ක්ෂණිකව පිවිසෙමින්...');
        verifyPhoneAndLogin(cleanExpected, expectedPassword.trim());
        return;
      } else {
        const effectiveInitial = initialMode || 'login';
        setStep(effectiveInitial);
        setPhoneNumber('');
        setRecoveryPhone('');
        setPassword('');
        setRegName('');
        setRegPhone('');
        setRegAddress('');
        setRegLogoUrl('');
        setRegPassword('');
        setRegConfirmPassword('');
        setRegEnableOnlineStore(true);
        setActiveInputField('phone');
        setTimeout(() => {
          if (effectiveInitial === 'register') {
            regNameInputRef.current?.focus();
          } else if (effectiveInitial === 'login') {
            phoneInputRef.current?.focus();
          }
        }, 120);
      }
    }
  }, [isOpen, cleanExpected, expectedPassword, initialMode]);

  // Resolve registered store name & logo when opened via ?store=<phone>
  useEffect(() => {
    if (!isOpen || !cleanExpected) {
      setResolvedExpectedBranding(null);
      return;
    }
    const localAcc = findLocalRegisteredAccount(cleanExpected);
    setResolvedExpectedBranding({
      storeName:
        expectedStoreName ||
        localAcc?.storeName ||
        localAcc?.ownerName ||
        (cleanExpected === PRIMARY_STORE_PHONE
          ? 'සහන්‍යා කූල් හවුස් (SAHANYA COOL HOUSE)'
          : cleanExpected === MASTER_DEVELOPER_PHONE
          ? 'OD MART'
          : undefined),
      logoUrl:
        cleanExpected === MASTER_DEVELOPER_PHONE
          ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
          : cleanExpected === PRIMARY_STORE_PHONE
          ? '/sahanya_logo.png'
          : '',
      displayPhone: localAcc?.displayPhone || cleanExpected,
    });

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      let cancelled = false;
      fetch(`/api/pwa/store-branding?phone=${encodeURIComponent(cleanExpected)}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((data) => {
          if (cancelled || !data || !data.success) return;
          setResolvedExpectedBranding({
            storeName: data.storeName || expectedStoreName || localAcc?.storeName,
            logoUrl: data.logoUrl || '',
            displayPhone: data.displayPhone || cleanExpected,
          });
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
  }, [isOpen, cleanExpected, expectedStoreName]);

  // Show confirmation toast if PWA installation completes while on install_first screen
  useEffect(() => {
    if (isOpen && step === 'install_first' && isInstalled) {
      setSuccessInfo('✓ App Install විය! දැන් පහතින් Login වන්න හෝ නව ලියාපදිංචිය තෝරන්න.');
    }
  }, [isOpen, step, isInstalled]);

  if (!isOpen) return null;

  const isRegisterBrandPreview = step === 'register' && Boolean(regName.trim() || regLogoUrl);
  const resolvedExpectedName =
    cleanExpected === MASTER_DEVELOPER_PHONE
      ? 'OD MART'
      : resolvedExpectedBranding?.storeName ||
        expectedStoreName ||
        (cleanExpected === PRIMARY_STORE_PHONE
          ? 'සහන්‍යා කූල් හවුස් (Sahanya)'
          : cleanExpected
          ? `වෙළඳසැල (${cleanExpected})`
          : 'OD MART');
  const resolvedExpectedLogo =
    cleanExpected === MASTER_DEVELOPER_PHONE
      ? '/assets/aistudio/image_10ea051__1__2926d5ad.jpg'
      : resolvedExpectedBranding?.logoUrl || (cleanExpected === PRIMARY_STORE_PHONE ? '/sahanya_logo.png' : '');
  const installBrandPhone = isRegisterBrandPreview
    ? cleanPhoneDigits(regPhone) || 'new-store'
    : cleanExpected || MASTER_DEVELOPER_PHONE;
  const installBrandName = isRegisterBrandPreview
    ? regName.trim() || 'නව ආයතනය'
    : cleanExpected
    ? resolvedExpectedName
    : 'OD MART';
  const installBrandLogo = isRegisterBrandPreview
    ? regLogoUrl
    : cleanExpected
    ? resolvedExpectedLogo
    : '/assets/aistudio/image_10ea051__1__2926d5ad.jpg';

  // Keypad click handler for touch kiosks
  const handleDigitClick = (digit: string) => {
    setError(null);
    if (activeInputField === 'phone') {
      if (phoneNumber.length < 10) {
        setPhoneNumber((prev) => prev + digit);
      }
    } else {
      setPassword((prev) => prev + digit);
    }
  };

  const handleBackspace = () => {
    setError(null);
    if (activeInputField === 'phone') {
      setPhoneNumber((prev) => prev.slice(0, -1));
    } else {
      setPassword((prev) => prev.slice(0, -1));
    }
  };

  const handleClear = () => {
    setError(null);
    if (activeInputField === 'phone') {
      setPhoneNumber('');
    } else {
      setPassword('');
    }
  };

  // Complete authenticated login
  const completeLogin = async (
    cleanInput: string,
    isAdminRole: boolean,
    authenticatedUser: any,
    credentialsOverride?: { username?: string; password?: string; skipInitialFetch?: boolean }
  ) => {
    try {
      setActiveStorePhone(cleanInput);

      try {
        const trimmedUser = (
          credentialsOverride?.username !== undefined ? credentialsOverride.username : phoneNumber
        ).trim();
        if (trimmedUser) {
          setStoreLoginUsername(trimmedUser, cleanInput);
        }
        sessionStorage.removeItem('sahanya_current_login_password');
      } catch {}

      if (window.history && window.history.replaceState) {
        const cleanUrl = window.location.origin + window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }

      setCurrentUser(authenticatedUser);
      setSessionUnlocked(true);
      if (isAdminRole) {
        setAdminSessionUnlocked(true);
      }

      setSuccessInfo(`✓ සාර්ථකයි! පිවිසෙමින්...`);

      // Wait briefly for the authenticated store's isolated database to sync on new devices before opening POS
      if (!credentialsOverride?.skipInitialFetch) {
        try {
          await Promise.race([
            fetchAndApplyServerDatabase(cleanInput).catch(() => false),
            new Promise((resolve) => setTimeout(resolve, 750)),
          ]);
        } catch (err) {
          console.warn('Server fetch during login:', err);
        }
      }

      // Open POS app cleanly with the authenticated store's isolated DB
      setLoading(false);
      onSuccess(cleanInput, isAdminRole);

      // Connect real-time live SSE sync stream & complete background sync
      connectRealtimeSync(cleanInput);
      syncWithServer(cleanInput).catch(() => {});
    } catch {
      setLoading(false);
      onSuccess(cleanInput, isAdminRole);
    }
  };

  // Main login verification function (accepts Username or Phone + Password)
  const verifyPhoneAndLogin = async (rawUserInput: string, trimmedPwd: string) => {
    const trimmedUser = (rawUserInput || '').trim();
    const cleanDigits = cleanPhoneDigits(trimmedUser);

    if (!trimmedUser) {
      setError('කරුණාකර පරිශීලක නාමය (Username) ඇතුළත් කරන්න.');
      phoneInputRef.current?.focus();
      return;
    }

    if (!trimmedPwd) {
      setError('කරුණාකර මුරපදය (Password) ඇතුළත් කරන්න.');
      passwordInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError(null);
    setNewStoreNeedsSetup(false);

    const activeFallbackPhone = getActiveStorePhone() || MASTER_DEVELOPER_PHONE;
    const isPhoneFormat = cleanDigits.length >= 9;
    const targetStorePhone = isPhoneFormat ? cleanDigits : (cleanExpected || activeFallbackPhone);
    const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;

    const runLocalOfflineVerify = async (): Promise<boolean> => {
      // 1. Unified Username + Password check (covers Master Samantha, active employees by name/phone, & store usernames)
      const unifiedCheck = verifyUsernameAndPassword(
        trimmedUser,
        trimmedPwd,
        targetStorePhone
      );
      if (unifiedCheck.valid) {
        const resolved = unifiedCheck.resolvedPhone || targetStorePhone;
        await completeLogin(
          resolved,
          unifiedCheck.isAdmin,
          unifiedCheck.user || {
            name: 'ප්‍රධාන පරිපාලක (Admin)',
            role: unifiedCheck.isAdmin ? 'admin' : 'cashier',
            phone: resolved,
          }
        );
        return true;
      }

      if (!isPhoneFormat && !doesUsernameMatchStore(trimmedUser, targetStorePhone)) {
        const localReg = findLocalRegisteredAccount(trimmedUser);
        if (localReg) {
          const checkReg = verifyUsernameAndPassword(trimmedUser, trimmedPwd, localReg.storePhone);
          if (checkReg.valid) {
            await completeLogin(localReg.storePhone, true, {
              name: localReg.ownerName || localReg.storeName,
              role: 'admin',
              phone: localReg.storePhone,
            });
            return true;
          }
        }
      }

      const isPrimary = targetStorePhone === PRIMARY_STORE_PHONE;
      if (trimmedPwd === 'pradeepn' && !isPrimary) {
        return false;
      }

      if (isPhoneFormat || doesUsernameMatchStore(trimmedUser, targetStorePhone)) {
        const isLocalAdmin = verifyAdminPin(trimmedPwd, targetStorePhone);
        const isLocalSystem = verifySystemPassword(trimmedPwd, targetStorePhone);
        if (isLocalAdmin || isLocalSystem) {
          if (!isPhoneFormat && trimmedUser.toLowerCase() !== 'admin' && targetStorePhone !== MASTER_DEVELOPER_PHONE && !isPrimary) {
            setStoreLoginUsername(trimmedUser, targetStorePhone);
          }
          await completeLogin(targetStorePhone, true, {
            name: 'ප්‍රධාන පරිපාලක (Admin)',
            role: 'admin',
            phone: targetStorePhone,
          });
          return true;
        }
      }

      const employees = loadEmployees(targetStorePhone);
      const matchedEmp = employees.find(
        (emp) =>
          emp.isActive &&
          (emp.name.trim().toLowerCase() === trimmedUser.toLowerCase() ||
            (emp.phone && cleanDigits && cleanPhoneDigits(emp.phone) === cleanDigits)) &&
          (emp.pin === trimmedPwd || emp.phone === trimmedPwd)
      );

      if (matchedEmp) {
        const isManager = matchedEmp.role === 'admin' || matchedEmp.role === 'manager';
        await completeLogin(targetStorePhone, isManager, {
          name: matchedEmp.name,
          role: matchedEmp.role,
          phone: matchedEmp.phone,
          employeeId: matchedEmp.id,
        });
        return true;
      }

      return false;
    };

    try {
      const hasPendingOfflinePwd =
        isPasswordPendingSync(targetStorePhone) ||
        getPendingStoreRegistrations().some(
          (r) =>
            cleanPhoneDigits(r.preferredStoreId) === targetStorePhone ||
            cleanPhoneDigits(r.phone) === targetStorePhone ||
            r.ownerName.trim().toLowerCase() === trimmedUser.toLowerCase() ||
            r.storeName.trim().toLowerCase() === trimmedUser.toLowerCase()
        );

      // Flush any offline-queued registrations and password resets first when online
      if (isOnlineNow) {
        await flushPendingStoreRegistrations().catch(() => {});
        await flushPendingPasswordSyncs().catch(() => {});
      }

      // If there is an unsynced local password change/registration, check local first
      if (hasPendingOfflinePwd) {
        const localOk = await runLocalOfflineVerify();
        if (localOk) return;
      }

      // Server-first authoritative verification when online: immediately rejects old/reset passwords
      if (isOnlineNow) {
        const localRegCandidate = !isPhoneFormat ? findLocalRegisteredAccount(trimmedUser) : null;
        const phoneHint = isPhoneFormat
          ? cleanDigits
          : cleanExpected || localRegCandidate?.storePhone || '';

        const res = await fetch('/api/sync/verify-phone-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phoneHint,
            ...(cleanExpected ? { expectedStorePhone: cleanExpected } : {}),
            username: trimmedUser,
            password: trimmedPwd,
          }),
        });
        const data = await res.json();

        if (data && data.valid) {
          const targetPhone = data.phone || targetStorePhone;
          if (data.credentialAuthToken) {
            saveCredentialAuthToken(targetPhone, data.credentialAuthToken, Boolean(data.isMaster));
          }
          const isMasterDevTarget = targetPhone === MASTER_DEVELOPER_PHONE;
          if (!isMasterDevTarget && data.passwordHash && (data.passwordCustomChanged || targetPhone !== PRIMARY_STORE_PHONE)) {
            applyServerPasswordHashToLocal(targetPhone, data.passwordHash, data.passwordUpdatedAt);
          } else if (data.isAdmin && !isMasterDevTarget && trimmedPwd !== MASTER_DEVELOPER_PHONE && targetPhone !== PRIMARY_STORE_PHONE) {
            setStorePassword(trimmedPwd, targetPhone);
          }
          const canonicalUser = String(
            data.username ||
              data.user?.name ||
              (!isPhoneFormat && trimmedUser.toLowerCase() !== 'admin' ? trimmedUser : '')
          ).trim();
          if (!isMasterDevTarget && canonicalUser) {
            setStoreLoginUsername(canonicalUser, targetPhone, true);
          }
          if (!isMasterDevTarget) {
            saveLocalRegisteredAccount({
              storePhone: targetPhone,
              ownerName: canonicalUser || data.user?.name || data.storeName || targetPhone,
              storeName: data.storeName || canonicalUser || targetPhone,
              displayPhone: data.displayPhone || (isPhoneFormat ? cleanDigits : ''),
              createdAt: new Date().toISOString(),
            });
          }
          await completeLogin(
            targetPhone,
            !!data.isAdmin,
            data.user || {
              name: canonicalUser || data.storeName || 'ප්‍රධාන පරිපාලක (Admin)',
              role: data.isAdmin ? 'admin' : 'cashier',
              phone: targetPhone,
            },
            canonicalUser ? { username: canonicalUser } : undefined
          );
          return;
        }

        if (data && data.needsSetup) {
          // Allow logging into an un-synced offline account if present locally
          const localOk = await runLocalOfflineVerify();
          if (localOk) return;

          setLoading(false);
          setNewStoreNeedsSetup(true);
          setError('මෙම ගිණුම මෙතෙක් ලියාපදිංචි වී නැත. ඔබේ නමින් නව වෙළඳසැලක් ආරම්භ කිරීමට පහත බොත්තම ඔබන්න.');
          return;
        }

        // Server explicitly rejected credentials (old password invalidated!)
        setLoading(false);
        setError(data?.message || 'පරිශීලක නාමය හෝ මුරපදය වැරදියි! කරුණාකර නිවැරදිව ඇතුළත් කරන්න.');
        passwordInputRef.current?.focus();
        return;
      }

      // Offline fallback verification
      const offlineOk = await runLocalOfflineVerify();
      if (offlineOk) return;

      setLoading(false);
      setError('පරිශීලක නාමය හෝ මුරපදය වැරදියි! කරුණාකර නිවැරදිව ඇතුළත් කරන්න.');
      passwordInputRef.current?.focus();
    } catch {
      // Network error fallback -> offline local verification (still blocks old locally-updated passwords)
      const offlineOk = await runLocalOfflineVerify();
      if (offlineOk) return;

      setLoading(false);
      setError('පරිශීලක නාමය හෝ මුරපදය වැරදියි!');
      passwordInputRef.current?.focus();
    }
  };

  // Main login submission: verify username and password against database
  const handleLoginSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedPwd = password.trim();
    await verifyPhoneAndLogin(phoneNumber, trimmedPwd);
  };

  const handleRegLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        try {
          const targetSize = 512;
          const maxDim = 480;
          let width = img.width || maxDim;
          let height = img.height || maxDim;
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetSize, targetSize);
            const dx = Math.round((targetSize - width) / 2);
            const dy = Math.round((targetSize - height) / 2);
            ctx.drawImage(img, dx, dy, width, height);
            let out = canvas.toDataURL('image/png');
            if (out.length > 350000) {
              out = canvas.toDataURL('image/jpeg', 0.85);
            }
            setRegLogoUrl(out);
          } else {
            setRegLogoUrl(dataUrl);
          }
        } catch {
          setRegLogoUrl(dataUrl);
        }
      };
      img.onerror = () => setRegLogoUrl(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Switch to Register tab when login tells user store doesn't exist yet
  const handleCreateNewStore = () => {
    const cleanInput = cleanPhoneDigits(phoneNumber);
    setStep('register');
    setError(null);
    setNewStoreNeedsSetup(false);
    if (cleanInput.length >= 9) {
      setRegPhone(cleanInput);
      setRegName('');
    } else {
      setRegName(phoneNumber.trim());
    }
    setRegPassword(password.trim());
    setRegConfirmPassword(password.trim());
    setRegEnableOnlineStore(true);
    setTimeout(() => regNameInputRef.current?.focus(), 80);
  };

  // Register a brand-new completely isolated store under the user's own name (works Online & Offline)
  const handleRegisterNewStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = regName.trim();
    const rawPhoneInput = regPhone.trim();
    const cleanPhone = cleanPhoneDigits(rawPhoneInput);
    const cleanAddr = regAddress.trim();
    const trimmedPwd = regPassword.trim();
    const trimmedConfirm = regConfirmPassword.trim();

    if (!cleanName || cleanName.length < 2) {
      setError('කරුණාකර ඔබේ නම හෝ වෙළඳසැලේ නම ඇතුළත් කරන්න.');
      regNameInputRef.current?.focus();
      return;
    }

    if (rawPhoneInput && cleanPhone.length < 9) {
      setError('කරුණාකර නිවැරදි ඉලක්කම් 10 ක දුරකථන අංකයක් ඇතුළත් කරන්න (නැතිනම් හිස්ව තබන්න).');
      return;
    }

    if (!trimmedPwd || trimmedPwd.length < 4) {
      setError('කරුණාකර අවම වශයෙන් අක්ෂර 4 ක මුරපදයක් ඇතුළත් කරන්න.');
      return;
    }

    if (trimmedPwd !== trimmedConfirm) {
      setError('මුරපද දෙක එකිනෙකට නොගැළපේ! කරුණාකර නැවත පරීක්ෂා කරන්න.');
      return;
    }

    if (trimmedPwd === 'pradeepn') {
      setError('කරුණාකර වෙනත් ආරක්ෂිත මුරපදයක් තෝරන්න.');
      return;
    }

    // Strict local collision protection: NEVER allow registering over existing stores
    const existingPhones = new Set<string>([
      PRIMARY_STORE_PHONE,
      MASTER_DEVELOPER_PHONE,
      ...getAllRegisteredStorePhones().map((p) => cleanPhoneDigits(p)),
    ]);

    if (cleanPhone && existingPhones.has(cleanPhone)) {
      setError(`මෙම දුරකථන අංකය (${cleanPhone}) දැනටමත් ලියාපදිංචි වී ඇත! කරුණාකර 'පිවිසෙන්න (Login)' භාවිතා කරන්න.`);
      return;
    }

    const lowerName = cleanName.toLowerCase();
    if (
      !cleanPhone &&
      (lowerName === 'sahanya' ||
        lowerName === 'sahanya cool house' ||
        lowerName === 'සහන්‍යා කූල් හවුස්' ||
        lowerName === 'samantha' ||
        lowerName === 'od mart' ||
        lowerName === 'odmart' ||
        findLocalRegisteredAccount(cleanName))
    ) {
      setError(`"${cleanName}" නමින් දැනටමත් ගිණුමක් ඇත. කරුණාකර ඔබගේ දුරකථන අංකය ඇතුළත් කරන්න හෝ වෙනත් නමක් යොදන්න.`);
      return;
    }

    setLoading(true);
    setError(null);

    let assignedPhone =
      cleanPhone ||
      `88${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    while (existingPhones.has(assignedPhone)) {
      assignedPhone = `88${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    }

    const nowIso = new Date().toISOString();
    let serverSynced = false;

    try {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const res = await fetch('/api/sync/register-store', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerName: cleanName,
            storeName: cleanName,
            phone: cleanPhone,
            address: cleanAddr,
            logoUrl: regLogoUrl,
            enableOnlineStore: regEnableOnlineStore,
            ...(regEnableOnlineStore ? { onlineStoreUpdatedAt: nowIso } : {}),
            password: trimmedPwd,
            preferredStoreId: assignedPhone,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success) {
          assignedPhone = cleanPhoneDigits(data.storePhone) || assignedPhone;
          if (data.credentialAuthToken) {
            saveCredentialAuthToken(assignedPhone, data.credentialAuthToken, false);
          }
          serverSynced = true;
        } else if (res.status >= 500 || data?.offline) {
          // Transient server/offline error: fall through to local offline registration & queue sync
        } else {
          setLoading(false);
          setError(data?.error || 'ලියාපදිංචි වීම අසාර්ථක විය.');
          return;
        }
      }
    } catch {
      // Offline fallback: register cleanly locally & queue for server sync when back online
    }

    if (!serverSynced) {
      queuePendingStoreRegistration({
        ownerName: cleanName,
        storeName: cleanName,
        phone: cleanPhone,
        address: cleanAddr,
        logoUrl: regLogoUrl,
        enableOnlineStore: regEnableOnlineStore,
        ...(regEnableOnlineStore ? { onlineStoreUpdatedAt: nowIso } : {}),
        password: trimmedPwd,
        preferredStoreId: assignedPhone,
        createdAt: nowIso,
      });
    }

    // Initialize brand-new isolated empty local database for this store
    const hashed = hashPasswordClient(trimmedPwd);
    const newSettings = {
      ...DEFAULT_STORE_SETTINGS,
      storeName: cleanName,
      storeNameSinhala: cleanName,
      tagline: '',
      address: cleanAddr,
      city: '',
      phone: assignedPhone,
      displayPhone: cleanPhone || '',
      whatsapp: cleanPhone || '',
      logoUrl: regLogoUrl || '',
      receiptFooter: 'ඔබගේ පැමිණීමට ස්තූතියි! නැවත එන්න.',
      cashierName: cleanName,
      ownerName: cleanName,
      loginUsername: cleanName,
      storePassword: hashed,
      adminPin: hashed,
      passwordHash: hashed,
      passwordUpdatedAt: nowIso,
      passwordCustomChanged: true,
      usernameUpdatedAt: nowIso,
      enableOnlineStore: regEnableOnlineStore,
      ...(regEnableOnlineStore ? { onlineStoreUpdatedAt: nowIso } : {}),
    };

    // Save all partitioned local storage BEFORE activating the store phone so listeners never read uninitialized settings or fire sync on old phone
    withSuppressedStorageSync(() => {
      saveItems([], assignedPhone);
      saveBills([], assignedPhone);
      saveEmployees([], assignedPhone);
      saveStoreSettings(newSettings, assignedPhone);
      setStorePassword(trimmedPwd, assignedPhone);
      setStoreLoginUsername(cleanName, assignedPhone);
      saveLocalRegisteredAccount({
        storePhone: assignedPhone,
        ownerName: cleanName,
        storeName: cleanName,
        displayPhone: cleanPhone || '',
        createdAt: nowIso,
      });
      try {
        const cached = loadMasterStoresCache().filter(
          (m) => cleanPhoneDigits(m?.phone) !== assignedPhone
        );
        cached.unshift({
          phone: assignedPhone,
          displayPhone: cleanPhone || assignedPhone,
          username: cleanName,
          loginPassword: trimmedPwd,
          fileName: `store_database_${assignedPhone}.json`,
          storeName: cleanName,
          address: cleanAddr,
          logoUrl: regLogoUrl || '',
          isMasterApp: false,
          isRegisteredStore: true,
          itemCount: 0,
          totalStockQuantity: 0,
          isOnline: serverSynced,
          billCount: 0,
          customerCount: 0,
          employeeCount: 0,
          totalSales: 0,
          totalProfit: 0,
          hasCustomPassword: true,
          lastActive: nowIso,
          enableOnlineStore: regEnableOnlineStore,
        });
        saveMasterStoresCache(cached);
      } catch {}
    });
    setActiveStorePhone(assignedPhone);

    setSuccessInfo(`✓ "${cleanName}" ගිණුම සාර්ථකව සාදන ලදී!`);
    await completeLogin(
      assignedPhone,
      true,
      {
        name: cleanName,
        role: 'admin',
        phone: assignedPhone,
      },
      { username: cleanName, password: trimmedPwd, skipInitialFetch: true }
    );
  };

  // Security policy: forgot_password cannot overwrite credentials unauthenticated
  const handlePhoneRecoverySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setStep('login');
    setError(null);
  };

  return (
    <div
      id="store-phone-login-modal-overlay"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-3 overflow-y-auto select-none"
    >
      {/* Compact Card Container */}
      <div
        id="store-phone-login-card"
        className="relative w-full max-w-[340px] sm:max-w-[370px] max-h-[94vh] overflow-y-auto bg-slate-900 border border-emerald-500/40 rounded-2xl shadow-2xl shadow-black/90 p-4 sm:p-5 flex flex-col text-slate-100"
      >
        {/* Dismiss button if permitted */}
        {canDismiss && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
            title="වසන්න"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Header: Logo, Title, Subtitle */}
        <div className="flex items-center gap-3 mb-3 pb-2.5 border-b border-slate-800/80">
          <div
            className={`p-1 rounded-2xl border border-slate-700/80 shadow-md shrink-0 flex items-center justify-center overflow-hidden ${
              !cleanExpected && step !== 'register' ? 'w-20 h-14 bg-white' : 'w-12 h-12 bg-slate-950'
            }`}
          >
            {step === 'register' ? (
              regLogoUrl ? (
                <img
                  src={regLogoUrl}
                  alt={regName || 'Store Logo'}
                  className="w-full h-full object-contain rounded-lg bg-white/95 p-0.5"
                />
              ) : (
                <Store className="w-6 h-6 text-sky-400" />
              )
            ) : cleanExpected ? (
              <StoreBrandLogo
                storePhone={cleanExpected}
                logoUrl={resolvedExpectedLogo}
                storeName={resolvedExpectedName}
                className="w-full h-full"
                iconClassName="w-6 h-6 text-emerald-400"
              />
            ) : (
              <StoreBrandLogo
                storePhone={MASTER_DEVELOPER_PHONE}
                logoUrl="/assets/aistudio/image_10ea051__1__2926d5ad.jpg"
                storeName="OD MART"
                className="w-full h-full"
                iconClassName="w-6 h-6 text-emerald-400"
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5 truncate">
              <span>
                {step === 'register'
                  ? regName.trim() || 'නව ආයතනයක් ලියාපදිංචිය'
                  : cleanExpected
                  ? resolvedExpectedName
                  : 'OD MART'}
              </span>
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            </h2>
            <p className="text-[11px] font-mono text-slate-300 truncate">
              {step === 'register'
                ? regPhone.trim() || 'ඔබේ ආයතනයේ නමින් වෙනම ගිණුමක් සාදා ගන්න'
                : cleanExpected
                ? resolvedExpectedBranding?.displayPhone || cleanExpected
                : MASTER_DEVELOPER_PHONE}
            </p>
          </div>
        </div>

        {/* Error Notification */}
        {error && (
          <div className="mb-3 p-2.5 rounded-xl bg-rose-950/80 border border-rose-500/50 text-[11px] text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-snug">
              <span>{error}</span>
              {newStoreNeedsSetup && (
                <button
                  type="button"
                  onClick={handleCreateNewStore}
                  className="mt-2 w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs shadow transition-all cursor-pointer"
                >
                  ✓ නව ගබඩාවක් සාදා විවෘත කරන්න (Register)
                </button>
              )}
            </div>
          </div>
        )}

        {/* Success Notification */}
        {successInfo && (
          <div className="mb-3 p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-500/50 text-[11px] text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-medium">{successInfo}</span>
          </div>
        )}

        {/* UNIFIED SHARED LINK LANDING VIEW: APP INSTALL + USERNAME/PASSWORD LOGIN + NEW REGISTRATION */}
        {step === 'install_first' && (
          <div className="space-y-3 text-xs">
            {/* 1. App Install Section */}
            <div className="bg-gradient-to-br from-emerald-950/70 via-slate-950 to-sky-950/60 border border-emerald-500/40 rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/95 border border-emerald-400/50 p-0.5 flex items-center justify-center overflow-hidden shrink-0">
                    <StoreBrandLogo
                      storePhone={installBrandPhone}
                      logoUrl={installBrandLogo}
                      storeName={installBrandName}
                      className="w-full h-full"
                      iconClassName="w-5 h-5 text-emerald-600"
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold text-white truncate">
                      {isInstalled
                        ? `✓ ${installBrandName} Install කර ඇත`
                        : `${installBrandName} Install කරන්න`}
                    </h3>
                    <p className="text-[10px] text-slate-300 truncate">
                      {isInstalled
                        ? 'දැන් පහතින් Login වන්න හෝ නව ගිණුමක් ලියාපදිංචි කරන්න'
                        : 'Phone හෝ PC වෙත App එක Install කර Login හෝ Register වන්න'}
                    </p>
                  </div>
                </div>
              </div>

              {!isInstalled && (
                <>
                  <button
                    type="button"
                    id="install-first-primary-btn"
                    onClick={async () => {
                      if (canInstall) {
                        const res = await promptInstall();
                        if (res === 'accepted') {
                          setSuccessInfo('✓ App Install විය! දැන් පහතින් Login වන්න හෝ නව ලියාපදිංචිය තෝරන්න.');
                          return;
                        }
                      }
                      setShowInstallTip((v) => !v);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-emerald-950/60 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <Download className="w-4 h-4" />
                    <span>App එක Install කරන්න (Install App)</span>
                  </button>

                  {showInstallTip && (
                    <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 text-left space-y-1 text-[11px] text-slate-300">
                      {isIOS ? (
                        <>
                          <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>iPhone / iPad (Safari):</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            1. පහළ <Share className="w-3.5 h-3.5 text-sky-400 inline shrink-0" /> <strong>Share</strong> ඔබා{' '}
                            <PlusSquare className="w-3.5 h-3.5 text-emerald-400 inline shrink-0" /> <strong>Add to Home Screen</strong> තෝරන්න.
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                            <Laptop className="w-3.5 h-3.5" />
                            <span>Phone / PC (Chrome / Edge):</span>
                          </div>
                          <p className="leading-snug">
                            Browser Menu (<strong>⋮</strong>) හෝ Address Bar හි ඇති <strong>Install app / Add to Home screen</strong> තෝරන්න.
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 2. Username & Password Login Inputs (For Already-Registered Users) */}
            <form onSubmit={handleLoginSubmit} autoComplete="off" className="space-y-2.5 bg-slate-950/70 border border-slate-800 rounded-2xl p-3">
              <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5 pb-0.5">
                <Lock className="w-3.5 h-3.5" />
                <span>දැනටමත් ලියාපදිංචි වී ඇත්නම් පිවිසෙන්න (Login):</span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-emerald-400" />
                  <span>පරිශීලක නාමය (Username)</span>
                </label>
                <input
                  id="install-first-username-input"
                  name="install_login_username"
                  type="text"
                  value={phoneNumber}
                  onFocus={() => setActiveInputField('phone')}
                  onChange={(e) => {
                    setPhoneNumber(e.target.value);
                    setError(null);
                    setNewStoreNeedsSetup(false);
                  }}
                  placeholder="ලියාපදිංචි නම හෝ දුරකථන අංකය..."
                  maxLength={64}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full h-9 px-3 py-1.5 bg-slate-900 text-slate-100 border border-slate-700 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 rounded-xl text-xs sm:text-sm font-mono outline-none placeholder-slate-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                    <span>මුරපදය (Password)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    <span>{showPassword ? 'සඟවන්න' : 'පෙන්වන්න'}</span>
                  </button>
                </label>
                <input
                  id="install-first-password-input"
                  name="install_login_password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onFocus={() => setActiveInputField('password')}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                    setNewStoreNeedsSetup(false);
                  }}
                  placeholder="මුරපදය ඇතුළත් කරන්න..."
                  autoComplete="new-password"
                  className="w-full h-9 px-3 py-1.5 bg-slate-900 text-slate-100 border border-slate-700 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 rounded-xl text-xs sm:text-sm font-mono outline-none placeholder-slate-500"
                />
              </div>

              <button
                type="submit"
                id="install-first-login-submit-btn"
                disabled={loading}
                className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{loading ? 'තහවුරු කරමින්...' : 'පිවිසෙන්න (Login)'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>

            {/* 3. New Registration Button (Opens Registration Form) */}
            <div className="pt-0.5">
              <button
                type="button"
                id="install-first-continue-register-btn"
                onClick={() => {
                  setStep('register');
                  setError(null);
                  setTimeout(() => regNameInputRef.current?.focus(), 80);
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow cursor-pointer transition-colors border border-sky-400/50"
              >
                <UserPlus className="w-4 h-4" />
                <span>නව ලියාපදිංචිය (Register New Store)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* PWA Install Prompt Banner inside Auth Modal (when in Login/Register before install) */}
        {step !== 'install_first' && !isInstalled && (
          <div className="mb-3 p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/40 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/95 border border-emerald-400/40 p-0.5 flex items-center justify-center overflow-hidden shrink-0">
                <StoreBrandLogo
                  storePhone={installBrandPhone}
                  logoUrl={installBrandLogo}
                  storeName={installBrandName}
                  className="w-full h-full"
                  iconClassName="w-4 h-4 text-emerald-600"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-emerald-300 truncate">
                  📲 {installBrandName} Install කරන්න
                </div>
                <div className="text-[10px] text-slate-300 truncate">
                  {showInstallTip
                    ? isIOS
                      ? 'Safari Share → "Add to Home Screen" ඔබන්න'
                      : 'Browser Menu (⋮) → "Install app" ඔබන්න'
                    : 'Offline ලෙසද භාවිතා කළ හැක'}
                </div>
              </div>
            </div>
            <button
              type="button"
              id="auth-modal-pwa-install-btn"
              onClick={async () => {
                if (canInstall) {
                  const res = await promptInstall();
                  if (res === 'unavailable') setShowInstallTip(true);
                } else {
                  setShowInstallTip((v) => !v);
                }
              }}
              className="shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install</span>
            </button>
          </div>
        )}

        {/* Mode Switcher Tabs: Login vs Register */}
        {step !== 'forgot_password' && step !== 'install_first' && (
          <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 mb-3">
            <button
              type="button"
              id="store-auth-tab-login"
              onClick={() => {
                setStep('login');
                setError(null);
                setNewStoreNeedsSetup(false);
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                step === 'login'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>පිවිසෙන්න (Login)</span>
            </button>
            <button
              type="button"
              id="store-auth-tab-register"
              onClick={() => {
                setStep('register');
                setError(null);
                setNewStoreNeedsSetup(false);
                setTimeout(() => regNameInputRef.current?.focus(), 60);
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                step === 'register'
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>නව ලියාපදිංචිය</span>
            </button>
          </div>
        )}

        {/* VIEW 1: DIRECT LOGIN (MANUAL USERNAME + PASSWORD IN ONE COMPACT VIEW) */}
        {step === 'login' && (
          <form onSubmit={handleLoginSubmit} autoComplete="off" className="space-y-3">
            {/* Username Field */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-emerald-400" />
                  <span>පරිශීලක නාමය (Username)</span>
                </span>
                {phoneNumber && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneNumber('');
                      setActiveInputField('phone');
                      phoneInputRef.current?.focus();
                    }}
                    className="text-[10px] text-slate-400 hover:text-rose-400 underline cursor-pointer"
                  >
                    මකන්න
                  </button>
                )}
              </label>
              <input
                ref={phoneInputRef}
                name="store_login_username"
                type="text"
                value={phoneNumber}
                onFocus={() => setActiveInputField('phone')}
                onChange={(e) => {
                  setPhoneNumber(e.target.value);
                  setError(null);
                  setNewStoreNeedsSetup(false);
                }}
                placeholder="පරිශීලක නාමය ඇතුළත් කරන්න..."
                maxLength={64}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full h-9 sm:h-10 px-3 py-1.5 bg-slate-950 text-slate-100 border border-slate-700 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 rounded-xl text-sm font-mono tracking-wide outline-none transition-all placeholder-slate-600"
              />
            </div>

            {/* Password Field */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                  <span>මුරපදය (Password)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-1"
                >
                  {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{showPassword ? 'සඟවන්න' : 'පෙන්වන්න'}</span>
                </button>
              </label>
              <div className="relative">
                <input
                  ref={passwordInputRef}
                  name="store_login_password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onFocus={() => setActiveInputField('password')}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                    setNewStoreNeedsSetup(false);
                  }}
                  placeholder="මුරපදය ඇතුළත් කරන්න..."
                  autoComplete="new-password"
                  className="w-full h-9 sm:h-10 px-3 py-1.5 bg-slate-950 text-slate-100 border border-slate-700 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 rounded-xl text-sm font-mono tracking-wider outline-none transition-all placeholder-slate-600"
                />
                {password && (
                  <button
                    type="button"
                    onClick={() => setPassword('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-slate-800"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Optional Touch Keypad Toggle */}
            <div className="flex items-center justify-between text-[11px] pt-0.5">
              <button
                type="button"
                onClick={() => setShowKeypad(!showKeypad)}
                className="text-slate-400 hover:text-emerald-400 flex items-center gap-1 text-[10px] transition-colors"
              >
                <span>{showKeypad ? '▼ Keypad සඟවන්න' : '▶ 🔢 On-screen Keypad'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep('forgot_password');
                  setError(null);
                  setRecoveryPhone('');
                  setRecoveryNewPassword('');
                  setRecoveryConfirmPassword('');
                }}
                className="text-amber-400 hover:text-amber-300 underline text-[10px]"
              >
                මුරපදය අමතකද? (Forgot Password)
              </button>
            </div>

            {/* Collapsible Mini Keypad for Touchscreens */}
            {showKeypad && (
              <div className="grid grid-cols-3 gap-1 pt-1 pb-1">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleDigitClick(digit)}
                    className="h-8 bg-slate-800 hover:bg-slate-700 active:bg-emerald-600 active:text-white rounded-lg text-sm font-bold text-slate-200 transition-all select-none"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="h-8 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-lg text-xs font-semibold select-none"
                >
                  ← මකන්න
                </button>
                <button
                  type="button"
                  onClick={() => handleDigitClick('0')}
                  className="h-8 bg-slate-800 hover:bg-slate-700 active:bg-emerald-600 active:text-white rounded-lg text-sm font-bold text-slate-200 select-none"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="h-8 bg-slate-800 hover:bg-slate-700 text-rose-400 rounded-lg text-[10px] font-semibold select-none"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Submit Button: Open App */}
            <button
              type="submit"
              disabled={loading}
              className="w-full h-9 sm:h-10 mt-1 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 active:scale-[0.99] text-slate-950 font-bold text-xs sm:text-sm shadow-md shadow-emerald-950/60 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{loading ? 'තහවුරු කරමින්...' : 'පද්ධතිය විවෘත කරන්න (Open App)'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        {/* VIEW 1B: REGISTER NEW STORE UNDER OWN NAME */}
        {step === 'register' && (
          <form onSubmit={handleRegisterNewStoreSubmit} autoComplete="off" className="space-y-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-sky-400" />
                <span>ඔබේ නම / වෙළඳසැලේ නම (Your Name / Shop Name) *</span>
              </label>
              <input
                ref={regNameInputRef}
                id="register-store-name-input"
                type="text"
                required
                value={regName}
                onChange={(e) => {
                  setRegName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="උදා: කමල් ස්ටෝර්ස් / Kamal Perera"
                maxLength={64}
                autoComplete="off"
                className="w-full h-9 px-3 bg-slate-950 text-slate-100 border border-slate-700 focus:border-sky-500 rounded-xl text-xs sm:text-sm outline-none placeholder-slate-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                <span>දුරකථන අංකය (Phone - Sync සඳහා / විකල්ප)</span>
              </label>
              <input
                id="register-store-phone-input"
                type="tel"
                value={regPhone}
                onChange={(e) => {
                  setRegPhone(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="උදා: 0771234567 (හෝ හිස්ව තබන්න)"
                maxLength={15}
                autoComplete="off"
                className="w-full h-9 px-3 bg-slate-950 text-slate-100 border border-slate-700 focus:border-sky-500 rounded-xl text-xs font-mono outline-none placeholder-slate-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                <span>ලිපිනය / නගරය (Address - විකල්ප)</span>
              </label>
              <input
                id="register-store-address-input"
                type="text"
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                placeholder="උදා: ප්‍රධාන වීදිය, මාතර"
                maxLength={80}
                autoComplete="off"
                className="w-full h-8 px-3 bg-slate-950 text-slate-100 border border-slate-700 focus:border-sky-500 rounded-xl text-xs outline-none placeholder-slate-600"
              />
            </div>

            {/* Store Logo Upload */}
            <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
                  {regLogoUrl ? (
                    <img src={regLogoUrl} alt="Logo preview" className="w-full h-full object-contain bg-white p-0.5" />
                  ) : (
                    <Store className="w-4 h-4 text-slate-500" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-200 truncate">
                    ඔබේ Logo එක (විකල්ප)
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {regLogoUrl ? 'Logo ඇතුළත් කර ඇත ✓' : 'බිල්පත් හා ඉහළ තීරුව සඳහා'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {regLogoUrl && (
                  <button
                    type="button"
                    onClick={() => setRegLogoUrl('')}
                    className="p-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-500/40 cursor-pointer"
                    title="Logo ඉවත් කරන්න"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <label className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1 cursor-pointer border border-slate-700">
                  <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
                  <span>{regLogoUrl ? 'වෙනස් කරන්න' : 'Logo තෝරන්න'}</span>
                  <input
                    id="register-store-logo-input"
                    type="file"
                    accept="image/*"
                    onChange={handleRegLogoUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                  <span>මුරපදය (Password) *</span>
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((v) => !v)}
                    className="text-[10px] text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    {showRegPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                </label>
                <input
                  id="register-store-password-input"
                  type={showRegPassword ? 'text' : 'password'}
                  required
                  value={regPassword}
                  onChange={(e) => {
                    setRegPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="අවම අක්ෂර 4"
                  autoComplete="new-password"
                  className="w-full h-9 px-2.5 bg-slate-950 text-slate-100 border border-slate-700 focus:border-sky-500 rounded-xl text-xs font-mono outline-none placeholder-slate-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  තහවුරු කරන්න *
                </label>
                <input
                  id="register-store-confirm-password-input"
                  type={showRegPassword ? 'text' : 'password'}
                  required
                  value={regConfirmPassword}
                  onChange={(e) => {
                    setRegConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="නැවත ඇතුළත්"
                  autoComplete="new-password"
                  className="w-full h-9 px-2.5 bg-slate-950 text-slate-100 border border-slate-700 focus:border-sky-500 rounded-xl text-xs font-mono outline-none placeholder-slate-600"
                />
              </div>
            </div>

            <label className="flex items-start gap-2 bg-slate-950/90 border border-slate-800 hover:border-emerald-500/40 rounded-xl p-2.5 cursor-pointer select-none">
              <input
                id="register-enable-online-store-checkbox"
                type="checkbox"
                checked={regEnableOnlineStore}
                onChange={(e) => setRegEnableOnlineStore(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-emerald-500 cursor-pointer shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-emerald-300">
                  Online Store හි අපගේ භාණ්ඩ විකිණීම සඳහා එක් කරන්න (Online Store Opt-In)
                </div>
                <div className="text-[10px] text-slate-400 leading-snug">
                  ඔබ කැමති නම් පමණක් ✓ කරන්න — එවිට ඔබ එක් කරන භාණ්ඩ Online Store හි දිස්වේ.
                </div>
              </div>
            </label>

            <button
              type="submit"
              id="register-store-submit-btn"
              disabled={loading}
              className="w-full h-9 sm:h-10 mt-1 rounded-xl bg-gradient-to-r from-sky-600 to-emerald-600 hover:from-sky-500 hover:to-emerald-500 text-white font-bold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              <span>{loading ? 'ගිණුම සාදමින්...' : 'ලියාපදිංචි වී ආරම්භ කරන්න'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        {/* VIEW 2: FORGOT PASSWORD SECURITY GUIDANCE (AUTHORIZED CHANNELS ONLY) */}
        {step === 'forgot_password' && (
          <form onSubmit={handlePhoneRecoverySubmit} className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-[12px] text-amber-100 leading-relaxed space-y-2">
              <div className="font-bold text-amber-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>මුරපදය හා Username ආරක්ෂාව</span>
              </div>
              <p>
                ඔබගේ ගිණුමේ ආරක්ෂාව සඳහා පිවිසුම් තිරයෙන් Username හෝ මුරපදය වෙනස් කළ නොහැක.
              </p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-200/90">
                <li>මුරපදය අමතක නම් ප්‍රධාන Admin හට <strong>Menu → සියලු දුරකථන</strong> කාඩ්පතේ ඇති යතුර මගින් මුරපදය සැකසිය හැක.</li>
                <li>පිවිසීමෙන් පසු පරිශීලකයාට <strong>ආයතන තොරතුරු</strong> මගින් තම Username සහ මුරපදය වෙනස් කළ හැක.</li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => {
                setStep('login');
                setError(null);
              }}
              className="w-full h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
            >
              ← පිවිසුම් තිරයට ආපසු යන්න
            </button>
          </form>
        )}

        {onShareApp &&
          step !== 'install_first' &&
          (isInstalled ||
            (typeof window !== 'undefined' &&
              (window.location.origin.includes('://ais-dev-') ||
                window.location.hostname === 'localhost' ||
                window.location.hostname === '127.0.0.1'))) && (
          <button
            type="button"
            id="store-login-modal-share-app-btn"
            onClick={onShareApp}
            className="w-full mt-2.5 py-2 px-3 rounded-xl bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>App එක Share කරන්න (Share App)</span>
          </button>
        )}

        {/* Footer info */}
        <div className="mt-3 pt-2 border-t border-slate-800/80 text-[10px] text-slate-500 text-center flex items-center justify-center">
          <span>Cloud POS System</span>
        </div>
      </div>

      {/* Master Developer Directory Modal */}
      <MasterStoreDirectoryModal
        isOpen={isMasterDirectoryOpen}
        onClose={() => setIsMasterDirectoryOpen(false)}
        onSelectStore={(selectedPhone) => {
          setIsMasterDirectoryOpen(false);
          setPhoneNumber(selectedPhone);
          completeLogin(
            selectedPhone,
            true,
            {
              name: 'ප්‍රධාන පද්ධති සංවර්ධක (Samantha)',
              role: 'admin',
            },
            { username: '' }
          );
        }}
      />
    </div>
  );
};
