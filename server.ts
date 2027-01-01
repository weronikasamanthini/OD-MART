import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";

interface SyncItem {
  id: string;
  itemNumber?: number;
  barcode: string;
  nameSinhala: string;
  nameEnglish: string;
  category: string;
  unit: string;
  isWeighed: boolean;
  buyingPrice: number;
  sellingPrice: number;
  maxDiscountAmount?: number;
  maxDiscountPercent?: number;
  stockQuantity: number;
  freeQuantity?: number;
  totalFreeReceived?: number;
  minStockAlert: number;
  updatedAt?: string;
  [key: string]: any;
}

const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "store_database.json");

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (e) {
    console.error("Failed to create data directory:", e);
  }
}

const PRIMARY_STORE_PHONE = "0777535270";
const SHARED_STORE_PHONE = "0761402409";

// Authoritative APK & Master Security configuration stored strictly on backend
const BACKEND_APK_SECURITY = {
  QR_CODE_OPEN_PIN: process.env.QR_CODE_PIN || "8888", // Only 8888 can open the QR code on ANY phone
  MASTER_DEVELOPER_PHONE: "0761402409",
  APK_MASTER_PASSWORDS: ["0761402409", "7777", "8888"],
  CRYPTO_SALT: process.env.PASSWORD_SALT || "sahanya_pos_crypto_salt_2026",
};

// Cryptographic SHA-256 password hashing on the server
export function hashPasswordServer(pwd: string): string {
  if (!pwd) return "";
  const trimmed = pwd.trim();
  return "enc_sha256$" + crypto.createHash("sha256").update(BACKEND_APK_SECURITY.CRYPTO_SALT + ":" + trimmed).digest("hex");
}

export function verifyPasswordServer(inputPwd: string, storedHashOrPlain: string): boolean {
  if (!inputPwd || !storedHashOrPlain) return false;
  const trimmedInput = inputPwd.trim();
  const trimmedStored = storedHashOrPlain.trim();
  if (trimmedStored.startsWith("enc_sha256$")) {
    return hashPasswordServer(trimmedInput) === trimmedStored;
  }
  return trimmedInput === trimmedStored;
}

function getMasterVaultKey(): Buffer {
  return crypto.createHash("sha256").update(BACKEND_APK_SECURITY.CRYPTO_SALT + ":master_vault_v1").digest();
}

function encryptForMasterVault(plainPwd: string): string {
  if (!plainPwd) return "";
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", getMasterVaultKey(), iv);
    const enc = Buffer.concat([cipher.update(plainPwd.trim(), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `mv1:${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
  } catch {
    return "";
  }
}

function decryptFromMasterVault(token?: string): string {
  if (!token || typeof token !== "string" || !token.startsWith("mv1:")) return "";
  try {
    const parts = token.split(":");
    if (parts.length !== 4) return "";
    const iv = Buffer.from(parts[1], "hex");
    const tag = Buffer.from(parts[2], "hex");
    const enc = Buffer.from(parts[3], "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getMasterVaultKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

let cachedCredSecret: Buffer | null = null;
function getCredentialTokenSecret(): Buffer {
  if (cachedCredSecret) return cachedCredSecret;
  if (process.env.CREDENTIAL_TOKEN_SECRET) {
    cachedCredSecret = crypto.createHash("sha256").update(process.env.CREDENTIAL_TOKEN_SECRET).digest();
    return cachedCredSecret;
  }
  const secretFile = path.join(DATA_DIR, ".cred_session_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const hex = fs.readFileSync(secretFile, "utf-8").trim();
      if (hex.length >= 32) {
        cachedCredSecret = Buffer.from(hex, "hex");
        return cachedCredSecret;
      }
    }
  } catch {}
  const fresh = crypto.randomBytes(32);
  try {
    fs.writeFileSync(secretFile, fresh.toString("hex"), { mode: 0o600 });
  } catch {}
  cachedCredSecret = fresh;
  return cachedCredSecret;
}

function issueCredentialAuthToken(phone: string, role: "master" | "store"): string {
  try {
    const payload = {
      phone: cleanPhoneNumber(phone),
      role,
      exp: Date.now() + 1000 * 60 * 60 * 24, // 24 hours
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", getCredentialTokenSecret()).update(encoded).digest("base64url");
    return `st1.${encoded}.${sig}`;
  } catch {
    return "";
  }
}

function verifyCredentialAuthToken(token?: string | null): { valid: boolean; phone?: string; role?: "master" | "store" } {
  if (!token || typeof token !== "string") return { valid: false };
  const trimmed = token.trim().replace(/^Bearer\s+/i, "");
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== "st1") return { valid: false };
  try {
    const expectedSig = crypto.createHmac("sha256", getCredentialTokenSecret()).update(parts[1]).digest("base64url");
    const a = Buffer.from(parts[2], "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
    const decoded = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!decoded || typeof decoded.exp !== "number" || decoded.exp < Date.now()) {
      return { valid: false };
    }
    if (decoded.role !== "master" && decoded.role !== "store") return { valid: false };
    return { valid: true, phone: cleanPhoneNumber(decoded.phone), role: decoded.role };
  } catch {
    return { valid: false };
  }
}

function compactBillStoreSettingsServer(settings: any, fallbackPhone?: string): any {
  const targetPhone = cleanPhoneNumber(fallbackPhone || settings?.phone);
  const src = settings && typeof settings === "object" ? settings : {};
  const safeUrl = (v: any) => {
    const str = typeof v === "string" ? v.trim() : "";
    if (!str || str.startsWith("data:") || str.length > 350) return "";
    return str;
  };
  return {
    storeName: src.storeName || "",
    storeNameSinhala: src.storeNameSinhala || src.storeName || "",
    tagline: src.tagline || "",
    address: src.address || "",
    city: src.city || "",
    phone: targetPhone || src.phone || "",
    displayPhone: src.displayPhone || "",
    whatsapp: src.whatsapp || "",
    email: src.email || "",
    logoUrl: safeUrl(src.logoUrl),
    paymentQrUrl: safeUrl(src.paymentQrUrl),
    receiptHeader: src.receiptHeader || "",
    receiptFooter: src.receiptFooter || "",
    currencySymbol: src.currencySymbol || "Rs.",
    printerWidth: src.printerWidth || "80mm",
    taxRate: Number(src.taxRate) || 0,
    defaultDiscount: Number(src.defaultDiscount) || 0,
    cashierName: src.cashierName || "",
    bankName: src.bankName || "",
    bankAccountNumber: src.bankAccountNumber || "",
    bankAccountName: src.bankAccountName || "",
    bankBranch: src.bankBranch || "",
    deviceTerminalCode: src.deviceTerminalCode || "",
  };
}

function getStorePhoneVariantsServer(targetPhone: string, settings?: any, regEntry?: any): Set<string> {
  const set = new Set<string>();
  const add = (p?: any) => {
    const c = cleanPhoneNumber(p);
    if (c) set.add(c);
  };
  add(targetPhone);
  add(getEffectiveDatabasePhone(targetPhone));
  add(settings?.phone);
  add(settings?.displayPhone);
  add(regEntry?.storePhone);
  add(regEntry?.displayPhone);
  return set;
}

function isBillBelongingToStoreServer(b: any, targetEffectivePhone: string, variants: Set<string>): boolean {
  const bPhone = cleanPhoneNumber(b?.storePhone || b?.storeSettings?.phone);
  if (!bPhone) {
    return targetEffectivePhone === PRIMARY_STORE_PHONE;
  }
  return variants.has(bPhone) || getEffectiveDatabasePhone(bPhone) === targetEffectivePhone;
}

function resolveStoreMasterPassword(phone: string, settings: any, regEntry?: any): string {
  const stored = String(
    settings?.passwordHash ||
      settings?.storePassword ||
      settings?.adminPin ||
      regEntry?.passwordHash ||
      regEntry?.storePassword ||
      ""
  ).trim();

  const vaultedCandidates = [
    decryptFromMasterVault(settings?.masterReadablePasswordEnc),
    decryptFromMasterVault(regEntry?.masterReadablePasswordEnc),
  ]
    .map((v) => String(v || "").trim())
    .filter((v) => v && !v.startsWith("enc_"));

  for (const vaulted of vaultedCandidates) {
    if (!stored || verifyPasswordServer(vaulted, stored) || (!stored.startsWith("enc_") && vaulted === stored)) {
      return vaulted;
    }
  }

  if (stored && !stored.startsWith("enc_sha256$") && !stored.startsWith("enc_")) {
    return stored;
  }

  if (stored) {
    const commonCandidates = Array.from(
      new Set(
        [
          "8888",
          "7777",
          "pradeepn",
          "1234",
          "12345",
          "123456",
          phone,
          cleanPhoneNumber(regEntry?.displayPhone),
          cleanPhoneNumber(settings?.displayPhone),
          cleanPhoneNumber(settings?.phone),
        ].filter(Boolean)
      )
    );
    for (const cand of commonCandidates) {
      if (cand && verifyPasswordServer(cand, stored)) {
        return cand;
      }
    }
    return "";
  }

  if (phone === PRIMARY_STORE_PHONE) return "pradeepn";
  if (phone === SHARED_STORE_PHONE) return SHARED_STORE_PHONE;
  return "8888";
}

// Clean and normalize phone number for database isolation
function cleanPhoneNumber(rawPhone?: any): string {
  if (!rawPhone) return "";
  let digits = String(rawPhone).replace(/[^0-9]/g, "");
  if (digits.startsWith("0094") && digits.length === 13) {
    digits = "0" + digits.substring(4);
  } else if (digits.startsWith("94") && digits.length === 11) {
    digits = "0" + digits.substring(2);
  } else if (digits.length === 9) {
    digits = "0" + digits;
  }
  return digits;
}

// Map empty phone to PRIMARY_STORE_PHONE, while keeping all registered phones completely isolated
function getEffectiveDatabasePhone(rawPhone?: any): string {
  const phone = cleanPhoneNumber(rawPhone);
  if (!phone || phone === PRIMARY_STORE_PHONE) {
    return PRIMARY_STORE_PHONE;
  }
  return phone;
}

// File path for phone-specific isolated database
function getDatabaseFilePath(rawPhone?: any): string {
  const effectivePhone = getEffectiveDatabasePhone(rawPhone);
  return path.join(DATA_DIR, `store_database_${effectivePhone}.json`);
}

const STORE_ACCOUNTS_REGISTRY_FILE = path.join(DATA_DIR, "store_accounts_registry.json");
const DELETED_STORES_FILE = path.join(DATA_DIR, "deleted_stores.json");

function readDeletedStorePhones(): string[] {
  try {
    if (!fs.existsSync(DELETED_STORES_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(DELETED_STORES_FILE, "utf-8"));
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((p: any) => cleanPhoneNumber(p))
          .filter((p: string) => Boolean(p) && p !== SHARED_STORE_PHONE)
      )
    );
  } catch {
    return [];
  }
}

function writeDeletedStorePhones(phones: string[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const clean = Array.from(
      new Set(phones.map((p) => cleanPhoneNumber(p)).filter((p) => Boolean(p) && p !== SHARED_STORE_PHONE))
    );
    fs.writeFileSync(DELETED_STORES_FILE, JSON.stringify(clean, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to save deleted stores list:", err);
  }
}

function markStoreDeleted(phone: string): void {
  const clean = cleanPhoneNumber(phone);
  if (!clean || clean === SHARED_STORE_PHONE) return;
  const list = readDeletedStorePhones();
  if (!list.includes(clean)) {
    list.push(clean);
    writeDeletedStorePhones(list);
  }
}

function unmarkStoreDeleted(phone: string): void {
  const clean = cleanPhoneNumber(phone);
  if (!clean) return;
  const list = readDeletedStorePhones();
  const next = list.filter((p) => p !== clean);
  if (next.length !== list.length) {
    writeDeletedStorePhones(next);
  }
}

interface RegisteredStoreAccountRecord {
  storePhone: string;
  ownerName: string;
  storeName: string;
  usernameLower: string;
  storeNameLower: string;
  displayPhone?: string;
  passwordHash?: string;
  masterReadablePasswordEnc?: string;
  passwordUpdatedAt?: string;
  passwordCustomChanged?: boolean;
  createdAt: string;
}

let accountsRegistryCache: RegisteredStoreAccountRecord[] | null = null;
function readAccountsRegistry(): RegisteredStoreAccountRecord[] {
  if (accountsRegistryCache) return accountsRegistryCache;
  try {
    let loaded: RegisteredStoreAccountRecord[] = [];
    if (fs.existsSync(STORE_ACCOUNTS_REGISTRY_FILE)) {
      const raw = fs.readFileSync(STORE_ACCOUNTS_REGISTRY_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      loaded = Array.isArray(parsed) ? parsed : [];
    }
    // Ensure 0777535270 (Sahanya Cool House) is registered in the stores registry as a registered business
    const hasSahanyaInReg = loaded.some(
      (r) => cleanPhoneNumber(r?.storePhone) === PRIMARY_STORE_PHONE
    );
    const sahanyaDbExists =
      fs.existsSync(getDatabaseFilePath(PRIMARY_STORE_PHONE)) || fs.existsSync(DB_FILE);
    if (!hasSahanyaInReg && (sahanyaDbExists || !fs.existsSync(STORE_ACCOUNTS_REGISTRY_FILE))) {
      loaded.push({
        storePhone: PRIMARY_STORE_PHONE,
        ownerName: PRIMARY_STORE_PHONE,
        storeName: "සහන්‍යා කූල් හවුස් (SAHANYA COOL HOUSE)",
        usernameLower: PRIMARY_STORE_PHONE,
        storeNameLower: "sahanya cool house",
        displayPhone: PRIMARY_STORE_PHONE,
        createdAt: "2026-01-01T00:00:00.000Z",
      });
    }
    let needsRegistryHeal = false;
    const healed = loaded.map((r) => {
      const rPhone = cleanPhoneNumber(r?.storePhone);
      if (!rPhone) return r;
      const sStr = String(r.storeName || "").trim();
      const oStr = String(r.ownerName || "").trim();
      const sLower = sStr.toLowerCase();
      const oLower = oStr.toLowerCase();
      const dispNorm = cleanPhoneNumber(r.displayPhone);

      const sSahanyaBad = rPhone !== PRIMARY_STORE_PHONE && rPhone !== SHARED_STORE_PHONE && (sLower.includes("sahanya") || sLower.includes("සහන්‍යා"));
      const oSahanyaBad = rPhone !== PRIMARY_STORE_PHONE && rPhone !== SHARED_STORE_PHONE && (oLower.includes("sahanya") || oLower.includes("සහන්‍යා"));
      const sMasterBad = rPhone !== SHARED_STORE_PHONE && (sLower.includes("od mart") || sLower.includes("od mard") || sLower.includes("odmart") || sLower.includes("0761402409"));
      const oMasterBad = rPhone !== SHARED_STORE_PHONE && (oLower.includes("od mart") || oLower.includes("od mard") || oLower.includes("odmart") || oLower.includes("0761402409"));
      const dispBad =
        (rPhone !== SHARED_STORE_PHONE && dispNorm === SHARED_STORE_PHONE) ||
        (rPhone !== PRIMARY_STORE_PHONE && rPhone !== SHARED_STORE_PHONE && dispNorm === PRIMARY_STORE_PHONE);

      if (sSahanyaBad || oSahanyaBad || sMasterBad || oMasterBad || dispBad) {
        needsRegistryHeal = true;
        // Check DB file on disk if available to recover clean store name before falling back
        let diskStoreClean = "";
        let diskOwnerClean = "";
        try {
          const dbPath = getDatabaseFilePath(rPhone);
          if (fs.existsSync(dbPath)) {
            const rawDb = JSON.parse(fs.readFileSync(dbPath, "utf-8"));
            const ds = rawDb?.settings;
            const cStore = String(ds?.storeNameSinhala || ds?.storeName || "").trim();
            const cOwner = String(ds?.ownerName || ds?.loginUsername || "").trim();
            if (cStore && !isForeignBrandingForStore(rPhone, cStore) && !isGenericPlaceholderNameServer(cStore)) {
              diskStoreClean = cStore;
            }
            if (cOwner && !isForeignBrandingForStore(rPhone, cOwner) && !isGenericPlaceholderNameServer(cOwner)) {
              diskOwnerClean = cOwner;
            }
          }
        } catch {}

        const cleanOwner =
          (!oSahanyaBad && !oMasterBad && oStr ? oStr : "") ||
          diskOwnerClean ||
          diskStoreClean ||
          `වෙළඳසැල (${rPhone})`;
        const cleanStore =
          (!sSahanyaBad && !sMasterBad && sStr ? sStr : "") ||
          diskStoreClean ||
          cleanOwner;
        return {
          ...r,
          ownerName: cleanOwner,
          storeName: cleanStore,
          displayPhone: dispBad ? rPhone : r.displayPhone,
          usernameLower: cleanOwner.toLowerCase(),
          storeNameLower: cleanStore.toLowerCase(),
        };
      }
      return r;
    });
    accountsRegistryCache = healed;
    if (needsRegistryHeal) {
      try {
        fs.writeFileSync(STORE_ACCOUNTS_REGISTRY_FILE, JSON.stringify(healed, null, 2), "utf-8");
      } catch {}
    }
    return accountsRegistryCache;
  } catch (e) {
    console.error("Failed to read accounts registry:", e);
  }
  accountsRegistryCache = [];
  return accountsRegistryCache;
}

let onlineCatalogVersion = 1;
let onlineCatalogCache: { sig: string; payload: any } | null = null;
function invalidateOnlineCatalogCache() {
  onlineCatalogVersion += 1;
  onlineCatalogCache = null;
}

function writeAccountsRegistry(records: RegisteredStoreAccountRecord[]) {
  try {
    accountsRegistryCache = Array.isArray(records) ? records : [];
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_ACCOUNTS_REGISTRY_FILE, JSON.stringify(accountsRegistryCache, null, 2), "utf-8");
    invalidateOnlineCatalogCache();
  } catch (e) {
    console.error("Failed to write accounts registry:", e);
  }
}

function upsertAccountsRegistryFromSettings(phone: string, ms: any) {
  if (!phone || !ms) return;
  const effPhone = getEffectiveDatabasePhone(phone);
  if (
    !ms.ownerName &&
    !ms.loginUsername &&
    !ms.storePassword &&
    !ms.passwordHash &&
    !ms.masterReadablePasswordEnc &&
    (!ms.storeName || ms.storeName === "මගේ වෙළඳසැල") &&
    (!ms.storeNameSinhala || ms.storeNameSinhala === "මගේ වෙළඳසැල")
  ) {
    return;
  }

  const regList = readAccountsRegistry();
  const existingIdx = regList.findIndex((r) => getEffectiveDatabasePhone(r.storePhone) === effPhone);
  const existingReg = existingIdx >= 0 ? regList[existingIdx] : undefined;
  const sName =
    pickCleanStoreName(
      effPhone,
      ms.storeNameSinhala,
      ms.storeName,
      existingReg?.storeName,
      ms.loginUsername,
      ms.ownerName,
      existingReg?.ownerName
    ) || `Store ${effPhone}`;
  const oName =
    pickCleanStoreName(
      effPhone,
      ms.loginUsername,
      ms.ownerName,
      existingReg?.ownerName,
      sName
    ) || sName;
  const rawDispPhone = String(ms.displayPhone !== undefined ? ms.displayPhone : ms.phone || effPhone).trim();
  const cleanDispCheck = cleanPhoneNumber(rawDispPhone);
  const dispPhone =
    effPhone !== SHARED_STORE_PHONE &&
    (cleanDispCheck === SHARED_STORE_PHONE || (effPhone !== PRIMARY_STORE_PHONE && cleanDispCheck === PRIMARY_STORE_PHONE))
      ? effPhone
      : rawDispPhone;
  const normDisp = cleanPhoneNumber(dispPhone);
  const cleanedRegList = regList.filter((r, idx) => {
    if (idx === existingIdx) return true;
    const rPhone = getEffectiveDatabasePhone(r.storePhone);
    if (rPhone === effPhone) return false;
    if (
      /^88\d{8}$/.test(rPhone) &&
      normDisp &&
      cleanPhoneNumber(r.displayPhone) === normDisp &&
      String(r.storeName || "").trim().toLowerCase() === sName.toLowerCase()
    ) {
      return false;
    }
    return true;
  });

  const resolvedPwdHash = String(ms.passwordHash || ms.storePassword || existingReg?.passwordHash || "").trim() || undefined;
  const resolvedVaultEnc = String(ms.masterReadablePasswordEnc || existingReg?.masterReadablePasswordEnc || "").trim() || undefined;
  const resolvedPwdAt = ms.passwordUpdatedAt || existingReg?.passwordUpdatedAt;
  const resolvedCustomChanged = Boolean(ms.passwordCustomChanged || existingReg?.passwordCustomChanged);

  const newTargetIdx = cleanedRegList.findIndex((r) => getEffectiveDatabasePhone(r.storePhone) === effPhone);
  if (newTargetIdx < 0) {
    cleanedRegList.push({
      storePhone: effPhone,
      ownerName: oName,
      storeName: sName,
      usernameLower: String(oName).trim().toLowerCase(),
      storeNameLower: sName.toLowerCase(),
      displayPhone: dispPhone,
      ...(resolvedPwdHash ? { passwordHash: resolvedPwdHash } : {}),
      ...(resolvedVaultEnc ? { masterReadablePasswordEnc: resolvedVaultEnc } : {}),
      ...(resolvedPwdAt ? { passwordUpdatedAt: resolvedPwdAt } : {}),
      ...(resolvedCustomChanged ? { passwordCustomChanged: true } : {}),
      createdAt: new Date().toISOString(),
    });
  } else {
    cleanedRegList[newTargetIdx] = {
      ...cleanedRegList[newTargetIdx],
      ownerName: oName || cleanedRegList[newTargetIdx].ownerName,
      storeName: sName || cleanedRegList[newTargetIdx].storeName,
      usernameLower: String(oName || cleanedRegList[newTargetIdx].ownerName).trim().toLowerCase(),
      storeNameLower: (sName || cleanedRegList[newTargetIdx].storeName).toLowerCase(),
      displayPhone: dispPhone,
      ...(resolvedPwdHash ? { passwordHash: resolvedPwdHash } : {}),
      ...(resolvedVaultEnc ? { masterReadablePasswordEnc: resolvedVaultEnc } : {}),
      ...(resolvedPwdAt ? { passwordUpdatedAt: resolvedPwdAt } : {}),
      ...(resolvedCustomChanged ? { passwordCustomChanged: true } : {}),
    };
  }
  writeAccountsRegistry(cleanedRegList);
}

function isStorePhoneAlreadyRegistered(cleanPhone: string): boolean {
  if (!cleanPhone) return false;
  if (cleanPhone === PRIMARY_STORE_PHONE || cleanPhone === SHARED_STORE_PHONE) return true;
  if (fs.existsSync(getDatabaseFilePath(cleanPhone))) return true;
  const reg = readAccountsRegistry();
  return reg.some((r) => cleanPhoneNumber(r.storePhone) === cleanPhone || cleanPhoneNumber(r.displayPhone) === cleanPhone);
}

function findStorePhoneByUsername(rawUsername: string): string | null {
  const normVal = (v: any) => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();
  const clean = normVal(rawUsername);
  const digits = cleanPhoneNumber(rawUsername);
  if (!clean && digits.length < 9) return null;

  if (
    clean === "samantha" ||
    clean === "od mart" ||
    clean === "odmart" ||
    clean === "od mart (samantha)" ||
    clean === "od mart (master admin)" ||
    digits === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE
  ) {
    return BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE;
  }

  const deletedSet = new Set(readDeletedStorePhones());

  // 1. Check live in-memory store databases first
  for (const [cachedPhone, cachedDb] of dbCacheByPhone.entries()) {
    const normP = cleanPhoneNumber(cachedPhone);
    if (!normP || deletedSet.has(normP)) continue;
    if (digits.length >= 9 && (normP === digits || cleanPhoneNumber(cachedDb?.settings?.displayPhone) === digits)) {
      return normP;
    }
    const s = cachedDb?.settings || {};
    const candidates = [s.loginUsername, s.ownerName, s.storeName, s.storeNameSinhala]
      .filter(Boolean)
      .map(normVal);
    if (clean && candidates.includes(clean)) {
      return normP;
    }
  }

  // 2. Check registry
  const reg = readAccountsRegistry();
  const regMatch = reg.find((r) => {
    const rp = cleanPhoneNumber(r.storePhone);
    if (!rp || deletedSet.has(rp)) return false;
    if (digits.length >= 9 && (rp === digits || cleanPhoneNumber(r.displayPhone) === digits)) {
      return true;
    }
    return (
      normVal(r.usernameLower) === clean ||
      normVal(r.storeNameLower) === clean ||
      normVal(r.ownerName) === clean ||
      normVal(r.storeName) === clean
    );
  });
  if (regMatch && regMatch.storePhone) {
    return cleanPhoneNumber(regMatch.storePhone);
  }

  // 3. Scan existing store database files on disk (read-only)
  try {
    if (fs.existsSync(DATA_DIR)) {
      const files = fs.readdirSync(DATA_DIR);
      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        let filePhone = "";
        if (file.startsWith("store_database_") && file.endsWith(".json")) {
          filePhone = cleanPhoneNumber(file.replace("store_database_", "").replace(".json", ""));
        } else if (file === "store_database.json") {
          filePhone = PRIMARY_STORE_PHONE;
        } else {
          continue;
        }
        if (!filePhone || deletedSet.has(filePhone)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf-8"));
          const s = parsed?.settings || {};
          if (digits.length >= 9 && (filePhone === digits || cleanPhoneNumber(s.displayPhone) === digits)) {
            return filePhone;
          }
          const candidates = [
            s.loginUsername,
            s.ownerName,
            s.storeName,
            s.storeNameSinhala,
          ]
            .filter(Boolean)
            .map(normVal);
          if (clean && candidates.includes(clean)) {
            return filePhone;
          }
        } catch {}
      }
    }
  } catch {}

  return null;
}

function generateUniqueVirtualStorePhone(): string {
  for (let i = 0; i < 40; i++) {
    const rand = Math.floor(10000000 + Math.random() * 89999999);
    const candidate = `88${rand}`;
    if (!isStorePhoneAlreadyRegistered(candidate)) {
      return candidate;
    }
  }
  return `88${String(Date.now()).slice(-8)}`;
}

// Helper to detect if barcode contains letters (English or Sinhala) instead of digits
function hasLettersInBarcode(barcode?: any): boolean {
  if (!barcode) return false;
  const str = String(barcode).trim();
  if (!str) return false;
  return /[a-zA-Z\u0D80-\u0DFF]/.test(str) || !/^\d+$/.test(str.replace(/[\s-]/g, ''));
}

// Detect and clean up concatenated barcodes (e.g. 2026090120260901 -> 20260901)
function sanitizeConcatenatedBarcode(barcode?: any): string {
  if (!barcode) return '';
  let str = String(barcode).trim().replace(/[\x00-\x1F\x7F]/g, '');
  if (!str) return '';
  // Check if barcode is an exact repeat of an 8-digit, 12-digit, or 13-digit barcode
  if (str.length === 16 && str.substring(0, 8) === str.substring(8)) {
    return str.substring(0, 8);
  }
  if (str.length === 24 && str.substring(0, 12) === str.substring(12)) {
    return str.substring(0, 12);
  }
  if (str.length === 26 && str.substring(0, 13) === str.substring(13)) {
    return str.substring(0, 13);
  }
  return str;
}

// Automatically corrects Delmege to Delmo across items.
// User requirement: "thoga wala athi delmeg delmo lesa sakasanna"
function sanitizeDelmoItem(item: any): any {
  if (!item) return item;
  let nameE = item.nameEnglish || '';
  let nameS = item.nameSinhala || '';
  if (/delmege|delmeg/i.test(nameE) || item.id === 'item-20260902' || item.barcode === '20260902') {
    nameE = nameE.replace(/delmege|delmeg/gi, 'Delmo');
    if (!nameE.toLowerCase().includes('delmo')) nameE = 'Delmo Chicken';
  }
  if (/ඩෙල්මේජ්/.test(nameS) || item.id === 'item-20260902' || item.barcode === '20260902') {
    nameS = nameS.replace(/ඩෙල්මේජ්/g, 'ඩෙල්මෝ');
    if (!nameS.includes('ඩෙල්මෝ')) nameS = 'ඩෙල්මෝ';
  }
  return {
    ...item,
    nameEnglish: nameE,
    nameSinhala: nameS,
  };
}

// Strict helper to detect corrupted test values or astronomical mock numbers
function isCorruptOrNegativeProfitBill(b: any): boolean {
  if (!b) return true;
  if (isTestBill(b)) return true;

  const grandTotal = Number(b.grandTotal ?? b.total ?? b.subtotal ?? 0);
  const subtotal = Number(b.subtotal ?? b.grandTotal ?? 0);

  if (
    !isFinite(grandTotal) ||
    !isFinite(subtotal) ||
    isNaN(grandTotal) ||
    isNaN(subtotal)
  ) {
    return true;
  }

  // Corrupted mock data with astronomical numbers
  if (grandTotal > 50000000 || subtotal > 50000000) {
    return true;
  }

  return false;
}

// Strict helper to detect test bills. Real customer sales are NEVER considered test bills.
function isTestBill(b: any): boolean {
  if (!b) return true;
  const id = String(b.id || '').toLowerCase().trim();
  const inv = String(b.invoiceNumber || '').toLowerCase().trim();

  return (
    id === 'test-seed-bill' ||
    id === 'sample-bill-1' ||
    id === 'sample-bill-2' ||
    id === 'bill-test-sample' ||
    id.startsWith('test-') ||
    id.includes('test-bill') ||
    id.includes('bill-test') ||
    id.includes('test-check') ||
    id.includes('test-user') ||
    inv === 'inv-test-001' ||
    inv === 'sample-001' ||
    inv.startsWith('test-') ||
    inv.includes('test-')
  );
}

// Strict helper to detect test stock items
function isTestItem(it: any): boolean {
  if (!it) return false;
  const id = String(it.id || '').toLowerCase();
  const bc = String(it.barcode || '').trim();
  const nameS = String(it.nameSinhala || '').toLowerCase();
  const nameE = String(it.nameEnglish || '').toLowerCase();
  if (id === 'test-item-price-check' || id.includes('test-check') || id.includes('test-item') || id.includes('test_item')) return true;
  if (bc === '999999999999') return true;
  if (nameS.includes('ටෙස්ට්') || nameS.includes('test item') || nameE.includes('test item')) return true;
  return false;
}

// In-memory store database cache & non-blocking serialized disk writer
const dbCacheByPhone = new Map<string, any>();
const latestPendingWriteByPhone = new Map<string, any>();
const activeDiskWriteByPhone = new Set<string>();

function scheduleDiskPersist(effectivePhone: string, targetFile: string) {
  if (activeDiskWriteByPhone.has(effectivePhone)) return;
  activeDiskWriteByPhone.add(effectivePhone);
  (async () => {
    try {
      while (latestPendingWriteByPhone.has(effectivePhone)) {
        const dataToWrite = latestPendingWriteByPhone.get(effectivePhone);
        latestPendingWriteByPhone.delete(effectivePhone);
        if (!fs.existsSync(DATA_DIR)) {
          await fs.promises.mkdir(DATA_DIR, { recursive: true });
        }
        const tmpFile = `${targetFile}.tmp`;
        await fs.promises.writeFile(tmpFile, JSON.stringify(dataToWrite), "utf-8");
        await fs.promises.rename(tmpFile, targetFile);
      }
    } catch (e) {
      console.error(`Failed to write server database for phone "${effectivePhone}":`, e);
    } finally {
      activeDiskWriteByPhone.delete(effectivePhone);
      if (latestPendingWriteByPhone.has(effectivePhone)) {
        scheduleDiskPersist(effectivePhone, targetFile);
      }
    }
  })();
}

// Live Store Heartbeat & Online Presence Tracker
const lastStoreHeartbeatByPhone = new Map<string, number>();
const ONLINE_STORE_HEARTBEAT_TTL_MS = 90 * 1000;

function markStoreHeartbeat(rawPhone?: any): void {
  const cleaned = cleanPhoneNumber(rawPhone);
  if (!cleaned) return;
  const now = Date.now();
  lastStoreHeartbeatByPhone.set(cleaned, now);
  const effective = getEffectiveDatabasePhone(cleaned);
  if (effective) {
    lastStoreHeartbeatByPhone.set(effective, now);
  }
}

function computeStoreOnlineStatus(storePhone: string, db?: any): boolean {
  const norm = cleanPhoneNumber(storePhone);
  if (!norm) return false;
  const clients = sseClientsByPhone.get(norm);
  if (clients && clients.size > 0) return true;
  const lastHb = lastStoreHeartbeatByPhone.get(norm) || 0;
  if (lastHb > 0 && Date.now() - lastHb <= ONLINE_STORE_HEARTBEAT_TTL_MS) return true;
  if (db?.lastSyncedAt) {
    const syncTs = new Date(db.lastSyncedAt).getTime();
    if (!isNaN(syncTs) && Date.now() - syncTs <= ONLINE_STORE_HEARTBEAT_TTL_MS) return true;
  }
  return false;
}

// Strict helpers to prevent/heal Sahanya Cool House (0777535270) name or stock leakage into other stores
const SAHANYA_SEEDED_BARCODE_NAMES = new Map<string, string>([
  ["20260901", "ෆ්‍රෙෂ් චිකන්"],
  ["20260902", "ඩෙල්මෝ"],
  ["20260903", "චිකන් බ්‍රෙස්ට්"],
  ["20260904", "ඩ්‍රම්ස්ටික්"],
  ["20260905", "බෙස්ට් චිකන්"],
  ["20260906", "කට්ලට්ස්"],
  ["20260907", "ඕල් කට් චිකන්"],
  ["20260908", "ගිසාඩ්"],
  ["20260909", "ලිවර්"],
  ["20260910", "හබඩි චිකන්"],
  ["20260911", "කරි චිකන්"],
]);

function isSahanyaBrandingName(raw?: any): boolean {
  const low = String(raw || "").trim().toLowerCase();
  if (!low) return false;
  return low.includes("sahanya") || low.includes("සහන්‍යා") || low.includes(PRIMARY_STORE_PHONE);
}

function isMasterBrandingName(raw?: any): boolean {
  const low = String(raw || "").trim().toLowerCase();
  if (!low) return false;
  return (
    low.includes("od mart") ||
    low.includes("od mard") ||
    low.includes("odmart") ||
    low.includes("developer master pos") ||
    low.includes(SHARED_STORE_PHONE)
  );
}

function isMasterLogoPath(url?: any): boolean {
  const u = String(url || "").trim();
  return u === "/odmart_logo.svg" || u === "/assets/aistudio/image_10ea051__1__2926d5ad.jpg";
}

function isForeignBrandingForStore(storePhone: string, raw?: any): boolean {
  const p = cleanPhoneNumber(storePhone);
  if (p === SHARED_STORE_PHONE) return isSahanyaBrandingName(raw);
  if (p === PRIMARY_STORE_PHONE) return isMasterBrandingName(raw);
  return isSahanyaBrandingName(raw) || isMasterBrandingName(raw);
}

function isGenericPlaceholderNameServer(raw?: any): boolean {
  const t = String(raw || "").trim();
  return (
    !t ||
    t === "මගේ වෙළඳසැල" ||
    t.startsWith("වෙළඳසැල (") ||
    t.startsWith("ගබඩාව (") ||
    t.startsWith("Store (") ||
    t.startsWith("Store ")
  );
}

function pickCleanStoreName(storePhone: string, ...candidates: any[]): string {
  for (const c of candidates) {
    const str = String(c || "").trim();
    if (!str || isGenericPlaceholderNameServer(str)) continue;
    if (isForeignBrandingForStore(storePhone, str)) continue;
    return str;
  }
  return "";
}

function pickCleanNonSahanyaName(isPrimaryOrMaster: boolean, ...candidates: any[]): string {
  for (const c of candidates) {
    const str = String(c || "").trim();
    if (!str || isGenericPlaceholderNameServer(str)) continue;
    if (!isPrimaryOrMaster && (isSahanyaBrandingName(str) || isMasterBrandingName(str))) continue;
    return str;
  }
  return "";
}

function resolveCanonicalStoreName(
  phone: string,
  settings: any,
  regEntry?: RegisteredStoreAccountRecord
): string {
  const eff = getEffectiveDatabasePhone(phone);
  if (eff === SHARED_STORE_PHONE) return "OD MART";
  if (eff === PRIMARY_STORE_PHONE) {
    return (
      pickCleanStoreName(eff, settings?.storeNameSinhala, settings?.storeName, regEntry?.storeName) ||
      "සහන්‍යා කූල් හවුස් (SAHANYA COOL HOUSE)"
    );
  }
  return (
    pickCleanStoreName(
      eff,
      settings?.storeNameSinhala,
      settings?.storeName,
      regEntry?.storeName,
      settings?.loginUsername,
      settings?.ownerName,
      regEntry?.ownerName
    ) || `ගබඩාව (${eff})`
  );
}

function resolveCanonicalStoreUsername(
  phone: string,
  settings: any,
  regEntry?: RegisteredStoreAccountRecord
): string {
  const eff = getEffectiveDatabasePhone(phone);
  if (eff === SHARED_STORE_PHONE) return "OD MART (Samantha)";
  if (eff === PRIMARY_STORE_PHONE) {
    return (
      pickCleanStoreName(eff, settings?.loginUsername, settings?.ownerName, regEntry?.ownerName) ||
      PRIMARY_STORE_PHONE
    );
  }
  return (
    pickCleanStoreName(
      eff,
      settings?.loginUsername,
      settings?.ownerName,
      regEntry?.ownerName,
      settings?.storeName,
      regEntry?.storeName
    ) || eff
  );
}

function hasSahanyaSettingsLeak(settings: any, storePhone: string): boolean {
  if (!settings || storePhone === PRIMARY_STORE_PHONE || storePhone === SHARED_STORE_PHONE) {
    return false;
  }
  const sPhone = cleanPhoneNumber(settings.phone);
  const dPhone = cleanPhoneNumber(settings.displayPhone);
  const addr = String(settings.address || "").toLowerCase();
  return (
    isSahanyaBrandingName(settings.storeName) ||
    isSahanyaBrandingName(settings.storeNameSinhala) ||
    isSahanyaBrandingName(settings.ownerName) ||
    isSahanyaBrandingName(settings.loginUsername) ||
    addr.includes("main street, deniyaya") ||
    addr.includes("ප්‍රධාන වීදිය, දෙනියාය") ||
    String(settings.logoUrl || "").trim() === "/sahanya_logo.png" ||
    sPhone === PRIMARY_STORE_PHONE ||
    dPhone === PRIMARY_STORE_PHONE
  );
}

function hasMasterSettingsLeak(settings: any, storePhone: string): boolean {
  if (!settings || storePhone === SHARED_STORE_PHONE) {
    return false;
  }
  const sPhone = cleanPhoneNumber(settings.phone);
  const dPhone = cleanPhoneNumber(settings.displayPhone);
  const waPhone = cleanPhoneNumber(settings.whatsapp);
  return (
    isMasterBrandingName(settings.storeName) ||
    isMasterBrandingName(settings.storeNameSinhala) ||
    isMasterBrandingName(settings.ownerName) ||
    isMasterBrandingName(settings.loginUsername) ||
    isMasterBrandingName(settings.tagline) ||
    settings.cashierName === "OD MART Admin" ||
    isMasterLogoPath(settings.logoUrl) ||
    sPhone === SHARED_STORE_PHONE ||
    dPhone === SHARED_STORE_PHONE ||
    waPhone === SHARED_STORE_PHONE
  );
}

function hasForeignBrandingLeak(settings: any, storePhone: string): boolean {
  return hasSahanyaSettingsLeak(settings, storePhone) || hasMasterSettingsLeak(settings, storePhone);
}

function sanitizeNonPrimaryStoreSettings(
  storePhone: string,
  settings: any,
  regEntry?: RegisteredStoreAccountRecord
): { settings: any; changed: boolean; hadLeak: boolean } {
  if (!settings || storePhone === SHARED_STORE_PHONE) {
    return { settings, changed: false, hadLeak: false };
  }
  const isSahanya = storePhone === PRIMARY_STORE_PHONE;
  const hadLeak = hasSahanyaSettingsLeak(settings, storePhone);
  let changed = false;
  const next = { ...settings };

  const regStoreClean =
    regEntry?.storeName && !isForeignBrandingForStore(storePhone, regEntry.storeName) && !isGenericPlaceholderNameServer(regEntry.storeName)
      ? regEntry.storeName.trim()
      : "";
  const regOwnerClean =
    regEntry?.ownerName && !isForeignBrandingForStore(storePhone, regEntry.ownerName) && !isGenericPlaceholderNameServer(regEntry.ownerName)
      ? regEntry.ownerName.trim()
      : "";

  if (isForeignBrandingForStore(storePhone, next.storeNameSinhala) || !next.storeNameSinhala || isGenericPlaceholderNameServer(next.storeNameSinhala)) {
    const healedSi =
      pickCleanStoreName(storePhone, next.storeName, regStoreClean, next.loginUsername, next.ownerName, regOwnerClean) ||
      (isSahanya ? "සහන්‍යා කූල් හවුස්" : `වෙළඳසැල (${storePhone})`);
    if (next.storeNameSinhala !== healedSi) {
      next.storeNameSinhala = healedSi;
      changed = true;
    }
  }
  if (isForeignBrandingForStore(storePhone, next.storeName) || !next.storeName || isGenericPlaceholderNameServer(next.storeName)) {
    const healedEn =
      pickCleanStoreName(storePhone, next.storeNameSinhala, regStoreClean, next.ownerName, next.loginUsername, regOwnerClean) ||
      (isSahanya ? "SAHANYA COOL HOUSE" : next.storeNameSinhala);
    if (next.storeName !== healedEn) {
      next.storeName = healedEn;
      changed = true;
    }
  }
  if (isForeignBrandingForStore(storePhone, next.ownerName)) {
    next.ownerName = regOwnerClean || (isSahanya ? PRIMARY_STORE_PHONE : next.storeName) || `වෙළඳසැල (${storePhone})`;
    changed = true;
  }
  if (isForeignBrandingForStore(storePhone, next.loginUsername)) {
    next.loginUsername = regOwnerClean || next.ownerName || (isSahanya ? PRIMARY_STORE_PHONE : next.storeName) || `වෙළඳසැල (${storePhone})`;
    changed = true;
  }
  if (!isSahanya) {
    const addrStr = String(next.address || "");
    if (addrStr.includes("Main Street, Deniyaya") || addrStr.includes("ප්‍රධාන වීදිය, දෙනියාය")) {
      next.address = "";
      changed = true;
    }
    if (String(next.city || "").trim().toUpperCase() === "DENIYAYA") {
      next.city = "";
      changed = true;
    }
    if (isSahanyaBrandingName(next.tagline) || String(next.tagline || "").includes("නැවුම් මස් සහ")) {
      next.tagline = "";
      changed = true;
    }
  }
  if (isMasterBrandingName(next.tagline)) {
    next.tagline = "";
    changed = true;
  }
  const logoTrim = String(next.logoUrl || "").trim();
  if (isMasterLogoPath(logoTrim) || (!isSahanya && (logoTrim === "/sahanya_logo.png" || logoTrim === "/sahanya_logo.svg"))) {
    next.logoUrl = isSahanya ? "/sahanya_logo.png" : "";
    changed = true;
  }
  const sPhone = cleanPhoneNumber(next.phone);
  if (!next.phone || sPhone === SHARED_STORE_PHONE || (!isSahanya && sPhone === PRIMARY_STORE_PHONE)) {
    next.phone = storePhone;
    changed = true;
  }
  const dispPhone = cleanPhoneNumber(next.displayPhone);
  if (dispPhone === SHARED_STORE_PHONE || (!isSahanya && dispPhone === PRIMARY_STORE_PHONE)) {
    const regDisp = cleanPhoneNumber(regEntry?.displayPhone);
    next.displayPhone =
      regEntry?.displayPhone && regDisp !== SHARED_STORE_PHONE && (isSahanya || regDisp !== PRIMARY_STORE_PHONE)
        ? regEntry.displayPhone
        : storePhone;
    changed = true;
  }
  const waPhone = cleanPhoneNumber(next.whatsapp);
  if (waPhone === SHARED_STORE_PHONE || (!isSahanya && waPhone === PRIMARY_STORE_PHONE)) {
    next.whatsapp = next.displayPhone || storePhone;
    changed = true;
  }
  if (next.cashierName === "OD MART Admin" || (!isSahanya && next.cashierName === "Sahanya Cashier")) {
    next.cashierName = next.ownerName || "Cashier";
    changed = true;
  }
  return { settings: next, changed, hadLeak };
}

function getSahanyaCatalogSignatureMap(): Map<string, string> {
  const sigMap = new Map<string, string>();
  try {
    const primaryFile = path.join(DATA_DIR, `store_database_${PRIMARY_STORE_PHONE}.json`);
    const cachedPrimary = dbCacheByPhone.get(PRIMARY_STORE_PHONE);
    const primaryItems = Array.isArray(cachedPrimary?.items)
      ? cachedPrimary.items
      : fs.existsSync(primaryFile)
      ? JSON.parse(fs.readFileSync(primaryFile, "utf-8"))?.items || []
      : [];
    if (Array.isArray(primaryItems)) {
      for (const it of primaryItems) {
        if (!it) continue;
        const bc = String(it.barcode || "").trim().toLowerCase();
        const nm = String(it.nameSinhala || "").trim().toLowerCase();
        if (bc && nm) sigMap.set(bc, nm);
        if (it.id && nm) sigMap.set(String(it.id), nm);
      }
    }
  } catch {}
  for (const [bc, nm] of SAHANYA_SEEDED_BARCODE_NAMES.entries()) {
    if (!sigMap.has(bc)) sigMap.set(bc, nm.toLowerCase());
  }
  return sigMap;
}

function isSahanyaContaminatedItem(it: any, sahanyaMap: Map<string, string>, forceBySettingsLeak: boolean): boolean {
  if (!it) return false;
  const id = String(it.id || "").trim();
  const bc = String(it.barcode || "").trim().toLowerCase();
  const nm = String(it.nameSinhala || "").trim().toLowerCase();
  const isSeededId = id.startsWith("item-202609") || id.startsWith("item-202610");
  if (isSeededId) {
    const refBcName = bc ? sahanyaMap.get(bc) : undefined;
    const refIdName = id ? sahanyaMap.get(id) : undefined;
    if ((refBcName && nm && nm.includes(refBcName.slice(0, 6))) || (refIdName && nm && refIdName === nm)) {
      return true;
    }
  }
  if (forceBySettingsLeak && bc && sahanyaMap.has(bc)) {
    const refNm = sahanyaMap.get(bc);
    if (refNm && nm === refNm) {
      return true;
    }
  }
  return false;
}

function isItemBelongingToStoreServer(item: any, storePhone?: string): boolean {
  if (!item) return false;
  const normStore = getEffectiveDatabasePhone(storePhone);
  const itemPhoneRaw = item?.storePhone || item?.spPhone;
  if (!itemPhoneRaw || !normStore) return true;
  const normItemPhone = cleanPhoneNumber(itemPhoneRaw);
  if (!normItemPhone) return true;
  return normItemPhone === normStore;
}

// Collect item IDs currently owned by OTHER stores on disk/cache so a unique item ID from store A
// (e.g. OD MART 0761402409) can never be saved or merged into store B (e.g. Sahanya 0777535270).
function getOtherStoresItemIdSet(targetPhone?: string): Set<string> {
  const normTarget = getEffectiveDatabasePhone(targetPhone);
  const foreignIds = new Set<string>();
  if (!normTarget) return foreignIds;
  const addIdsFromItems = (arr: any[]) => {
    for (const it of arr) {
      const id = String(it?.id || "").trim();
      if (!id) continue;
      if (normTarget === PRIMARY_STORE_PHONE && (id.startsWith("item-202609") || id.startsWith("item-202610"))) {
        continue;
      }
      foreignIds.add(id);
    }
  };
  const checkedPhones = new Set<string>([normTarget]);
  try {
    for (const [cachedPhone, cachedDb] of dbCacheByPhone.entries()) {
      const normP = getEffectiveDatabasePhone(cachedPhone);
      if (!normP || checkedPhones.has(normP)) continue;
      checkedPhones.add(normP);
      if (Array.isArray(cachedDb?.items)) addIdsFromItems(cachedDb.items);
    }
    if (fs.existsSync(DATA_DIR)) {
      for (const f of fs.readdirSync(DATA_DIR)) {
        if (!f.startsWith("store_database_") || !f.endsWith(".json")) continue;
        const normP = getEffectiveDatabasePhone(f.replace("store_database_", "").replace(".json", ""));
        if (!normP || checkedPhones.has(normP)) continue;
        checkedPhones.add(normP);
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf-8"));
          if (Array.isArray(parsed?.items)) addIdsFromItems(parsed.items);
        } catch {}
      }
    }
  } catch {}
  return foreignIds;
}

function stripLeakedSahanyaItems(
  storePhone: string,
  items: any[],
  hadSettingsLeak: boolean
): { items: any[]; removedCount: number } {
  if (!Array.isArray(items) || items.length === 0) {
    return { items: Array.isArray(items) ? items : [], removedCount: 0 };
  }
  const normStore = getEffectiveDatabasePhone(storePhone);
  const ownedItems = normStore
    ? items.filter((it) => isItemBelongingToStoreServer(it, normStore))
    : items;
  if (normStore === PRIMARY_STORE_PHONE) {
    return { items: ownedItems, removedCount: items.length - ownedItems.length };
  }
  const sahanyaMap = getSahanyaCatalogSignatureMap();
  if (sahanyaMap.size === 0) {
    return { items: ownedItems, removedCount: items.length - ownedItems.length };
  }

  let seededMatchCount = 0;
  for (const it of ownedItems) {
    if (isSahanyaContaminatedItem(it, sahanyaMap, false)) {
      seededMatchCount += 1;
    }
  }

  // Trigger clean removal if settings were leaked OR any Sahanya Deniyaya seeded catalog items leaked
  if (!hadSettingsLeak && seededMatchCount === 0) {
    return { items: ownedItems, removedCount: items.length - ownedItems.length };
  }

  const cleaned = ownedItems.filter((it) => !isSahanyaContaminatedItem(it, sahanyaMap, hadSettingsLeak));
  return { items: cleaned, removedCount: items.length - cleaned.length };
}

// Helper to read server database (isolated per phone number)
function readServerDatabase(rawPhone?: any) {
  const phone = cleanPhoneNumber(rawPhone);
  const effectivePhone = getEffectiveDatabasePhone(phone);
  if (dbCacheByPhone.has(effectivePhone)) {
    const cachedDb = dbCacheByPhone.get(effectivePhone);
    if (effectivePhone === SHARED_STORE_PHONE && Array.isArray(cachedDb?.items)) {
      const stripped = stripLeakedSahanyaItems(effectivePhone, cachedDb.items, false);
      if (stripped.removedCount > 0) {
        cachedDb.items = stripped.items;
        writeServerDatabase(cachedDb, effectivePhone);
      }
    } else if (effectivePhone !== SHARED_STORE_PHONE) {
      const regEntry = readAccountsRegistry().find((r) => cleanPhoneNumber(r.storePhone) === effectivePhone);
      const { settings: sanitizedSettings, changed, hadLeak } = sanitizeNonPrimaryStoreSettings(
        effectivePhone,
        cachedDb?.settings,
        regEntry
      );
      if (changed) {
        cachedDb.settings = sanitizedSettings;
      }
      if (effectivePhone !== PRIMARY_STORE_PHONE && Array.isArray(cachedDb?.items)) {
        const stripped = stripLeakedSahanyaItems(effectivePhone, cachedDb.items, hadLeak);
        if (stripped.removedCount > 0) {
          cachedDb.items = stripped.items;
          writeServerDatabase(cachedDb, effectivePhone);
        } else if (changed) {
          writeServerDatabase(cachedDb, effectivePhone);
        }
      } else if (changed) {
        writeServerDatabase(cachedDb, effectivePhone);
      }
    }
    return cachedDb;
  }
  const targetFile = getDatabaseFilePath(effectivePhone);
  try {
    if (fs.existsSync(targetFile)) {
      const raw = fs.readFileSync(targetFile, "utf-8");
      const parsed = JSON.parse(raw);
      let modified = false;

      // Auto-purge any items with letters in the barcode or test items from database
      if (Array.isArray(parsed.items)) {
        const invalidItems = parsed.items.filter((it: any) => hasLettersInBarcode(it?.barcode) || isTestItem(it));
        if (invalidItems.length > 0) {
          parsed.items = parsed.items.filter((it: any) => !hasLettersInBarcode(it?.barcode) && !isTestItem(it));
          if (!Array.isArray(parsed.deletedItemIds)) parsed.deletedItemIds = [];
          invalidItems.forEach((inv: any) => {
            if (inv.id && !parsed.deletedItemIds.includes(inv.id)) parsed.deletedItemIds.push(inv.id);
            const bc = (inv.barcode || '').trim().toLowerCase();
            if (bc && !parsed.deletedItemIds.includes(bc)) parsed.deletedItemIds.push(bc);
          });
          modified = true;
        }

        // Enforce strict per-store item ownership (drop items explicitly tagged for another store)
        if (effectivePhone) {
          const ownedItems = parsed.items.filter((it: any) => isItemBelongingToStoreServer(it, effectivePhone));
          if (ownedItems.length !== parsed.items.length) {
            parsed.items = ownedItems;
            modified = true;
          }
        }

        // Sanitize concatenated barcodes and Delmo items
        parsed.items = parsed.items.map(sanitizeDelmoItem);
        parsed.items.forEach((it: any) => {
          const cleanedBc = sanitizeConcatenatedBarcode(it.barcode);
          if (cleanedBc && cleanedBc !== it.barcode) {
            it.barcode = cleanedBc;
            modified = true;
          }
        });
      }

      // Auto-purge any test bills from database
      if (Array.isArray(parsed.bills)) {
        const testBills = parsed.bills.filter((b: any) => isTestBill(b));
        if (testBills.length > 0) {
          parsed.bills = parsed.bills.filter((b: any) => !isTestBill(b));
          if (!Array.isArray(parsed.deletedBillIds)) parsed.deletedBillIds = [];
          testBills.forEach((tb: any) => {
            if (tb.id && !parsed.deletedBillIds.includes(tb.id)) parsed.deletedBillIds.push(tb.id);
          });
          modified = true;
        }

        // Strict isolation: purge only bills that truly belong to a different store (preserve displayPhone aliases)
        const regForRead = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === effectivePhone);
        const selfVariants = getStorePhoneVariantsServer(effectivePhone, parsed.settings, regForRead);
        const foreignBills = parsed.bills.filter(
          (b: any) => !isBillBelongingToStoreServer(b, effectivePhone, selfVariants)
        );
        if (foreignBills.length > 0) {
          parsed.bills = parsed.bills.filter((b: any) =>
            isBillBelongingToStoreServer(b, effectivePhone, selfVariants)
          );
          modified = true;
        }
      }

      if (!Array.isArray(parsed.deletedBills)) {
        parsed.deletedBills = [];
      }

      if (effectivePhone === SHARED_STORE_PHONE) {
        const s = parsed.settings || {};
        if (
          !s.storeName ||
          s.storeName === "මගේ වෙළඳසැල" ||
          s.storeName === "SAHANYA COOL HOUSE" ||
          s.logoUrl === "/sahanya_logo.png" ||
          s.logoUrl === "/odmart_logo.svg" ||
          !s.logoUrl
        ) {
          parsed.settings = {
            ...s,
            storeName: "OD MART",
            storeNameSinhala: "OD MART",
            ownerName: s.ownerName || "OD MART",
            loginUsername: s.loginUsername || "OD MART",
            phone: SHARED_STORE_PHONE,
            displayPhone: SHARED_STORE_PHONE,
            logoUrl:
              s.logoUrl && s.logoUrl !== "/sahanya_logo.png" && s.logoUrl !== "/odmart_logo.svg"
                ? s.logoUrl
                : "/assets/aistudio/image_10ea051__1__2926d5ad.jpg",
          };
          modified = true;
        }
      }

      if (effectivePhone !== SHARED_STORE_PHONE) {
        const regEntry = readAccountsRegistry().find((r) => cleanPhoneNumber(r.storePhone) === effectivePhone);
        const { settings: sanitizedSettings, changed: settingsChanged, hadLeak } = sanitizeNonPrimaryStoreSettings(
          effectivePhone,
          parsed.settings || { phone: effectivePhone },
          regEntry
        );
        if (settingsChanged || !parsed.settings) {
          parsed.settings = sanitizedSettings;
          modified = true;
        }
        if (effectivePhone !== PRIMARY_STORE_PHONE && Array.isArray(parsed.items)) {
          const stripped = stripLeakedSahanyaItems(effectivePhone, parsed.items, hadLeak);
          if (stripped.removedCount > 0) {
            parsed.items = stripped.items;
            modified = true;
          }
        }
      } else if (Array.isArray(parsed.items)) {
        const stripped = stripLeakedSahanyaItems(effectivePhone, parsed.items, false);
        if (stripped.removedCount > 0) {
          parsed.items = stripped.items;
          modified = true;
        }
      }

      if (modified) {
        writeServerDatabase(parsed, effectivePhone);
      } else {
        dbCacheByPhone.set(effectivePhone, parsed);
      }
      return parsed;
    }

    // If PRIMARY_STORE_PHONE, check DB_FILE as fallback
    if (effectivePhone === PRIMARY_STORE_PHONE) {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, "utf-8");
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed.deletedBills)) parsed.deletedBills = [];
        writeServerDatabase(parsed, PRIMARY_STORE_PHONE);
        return parsed;
      }
    } else {
      const isMasterAccount = effectivePhone === SHARED_STORE_PHONE;
      // BRAND NEW STORE FOR OTHER PHONE NUMBER:
      // STRICT REQUIREMENT: DO NOT show existing 0777535270 stock list or bills!
      const cleanStoreData = {
        items: [],
        bills: [],
        customers: [],
        settlements: [],
        suppliers: [],
        employees: [],
        payrolls: [],
        expenses: [],
        bankTransactions: [],
        customBanks: [],
        supplierPayments: [],
        deletedBillIds: [],
        deletedBills: [],
        deletedItemIds: [],
        orders: [],
        settings: isMasterAccount
          ? {
              storeName: "OD MART",
              storeNameSinhala: "OD MART",
              tagline: "Developer Master POS & Multi-Store Platform",
              ownerName: "OD MART",
              loginUsername: "OD MART",
              phone: SHARED_STORE_PHONE,
              displayPhone: SHARED_STORE_PHONE,
              logoUrl: "/assets/aistudio/image_10ea051__1__2926d5ad.jpg",
              storePassword: "",
              adminPin: "",
              receiptFooterSinhala: "ස්තූතියි! නැවත එන්න.",
              defaultPaymentMethod: "cash",
              enableVoiceGuidance: false,
              enableSoundEffects: true,
              enableOnlineStore: true,
            }
          : {
              storeName: "මගේ වෙළඳසැල",
              storeNameSinhala: "මගේ වෙළඳසැල",
              phone: effectivePhone,
              storePassword: "",
              adminPin: "",
              receiptFooterSinhala: "ස්තූතියි! නැවත එන්න.",
              defaultPaymentMethod: "cash",
              enableVoiceGuidance: false,
              enableSoundEffects: true,
              enableOnlineStore: true,
            },
        lastSyncedAt: new Date().toISOString(),
      };
      writeServerDatabase(cleanStoreData, effectivePhone);
      return cleanStoreData;
    }
  } catch (e) {
    console.error(`Failed to read server database for phone "${phone}":`, e);
  }
  return {
    items: [],
    bills: [],
    settings: null,
    customers: [],
    settlements: [],
    suppliers: [],
    employees: [],
    payrolls: [],
    expenses: [],
    bankTransactions: [],
    customBanks: [],
    supplierPayments: [],
    deletedBillIds: [],
    deletedBills: [],
    deletedItemIds: [],
    lastSyncedAt: new Date().toISOString(),
  };
}

// Helper to get authoritative Sri Lanka Standard Time (Asia/Colombo)
function getSriLankaServerDateTime(baseDate?: Date) {
  const d = baseDate || new Date();
  try {
    const formatterDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const dateStr = formatterDate.format(d); // "YYYY-MM-DD"

    const formatterTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const timeStr = formatterTime.format(d); // "HH:MM:SS"

    const formatterTime12 = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Colombo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const timeStr12 = formatterTime12.format(d);

    return {
      timestamp: d.getTime(),
      dateStr,
      timeStr,
      timeStr12,
      isoSL: `${dateStr}T${timeStr}+05:30`,
      displayFormatted: `${dateStr} ${timeStr12}`,
    };
  } catch {
    const utcTime = d.getTime() + d.getTimezoneOffset() * 60000;
    const slTime = new Date(utcTime + 330 * 60000);
    const yyyy = slTime.getFullYear();
    const mm = String(slTime.getMonth() + 1).padStart(2, '0');
    const dd = String(slTime.getDate()).padStart(2, '0');
    const hh = String(slTime.getHours()).padStart(2, '0');
    const min = String(slTime.getMinutes()).padStart(2, '0');
    const ss = String(slTime.getSeconds()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const timeStr = `${hh}:${min}:${ss}`;
    return {
      timestamp: d.getTime(),
      dateStr,
      timeStr,
      timeStr12: timeStr,
      isoSL: `${dateStr}T${timeStr}+05:30`,
      displayFormatted: `${dateStr} ${timeStr}`,
    };
  }
}

// Helper to write server database (isolated per phone number)
function writeServerDatabase(data: any, rawPhone?: any, persistSync = false) {
  const effectivePhone = getEffectiveDatabasePhone(rawPhone);
  const targetFile = getDatabaseFilePath(effectivePhone);
  try {
    dbCacheByPhone.set(effectivePhone, data);
    invalidateOnlineCatalogCache();
    if (persistSync) {
      latestPendingWriteByPhone.delete(effectivePhone);
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpFile = `${targetFile}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(data), "utf-8");
      fs.renameSync(tmpFile, targetFile);
      return true;
    }
    latestPendingWriteByPhone.set(effectivePhone, data);
    scheduleDiskPersist(effectivePhone, targetFile);
    return true;
  } catch (e) {
    console.error(`Failed to write server database for phone "${effectivePhone}":`, e);
    return false;
  }
}

// Map of active SSE client responses per normalized phone number
const sseClientsByPhone = new Map<string, Set<express.Response>>();
// Public Online Store SSE clients watching catalog updates across all opted-in stores
const onlineStoreSseClients = new Set<express.Response>();

function broadcastOnlineCatalogUpdate() {
  if (onlineStoreSseClients.size === 0) return;
  const payload = JSON.stringify({
    type: "catalog_updated",
    timestamp: Date.now(),
  });
  for (const clientRes of Array.from(onlineStoreSseClients)) {
    try {
      clientRes.write(`data: ${payload}\n\n`);
      if (typeof (clientRes as any).flush === "function") {
        (clientRes as any).flush();
      }
    } catch {
      onlineStoreSseClients.delete(clientRes);
    }
  }
}

function resolveStorePhoneFromAnyIdentifier(rawPhone?: any): string {
  const cleaned = cleanPhoneNumber(rawPhone);
  if (!cleaned) return "";
  const effective = getEffectiveDatabasePhone(cleaned);
  if (!effective) return "";
  if (fs.existsSync(getDatabaseFilePath(effective))) return effective;

  const lookupKeys = new Set([effective, cleaned].filter(Boolean));
  const registry = readAccountsRegistry();
  const matchedReg = registry.find(
    (r) =>
      lookupKeys.has(cleanPhoneNumber(r.displayPhone)) ||
      lookupKeys.has(cleanPhoneNumber(r.storePhone)) ||
      lookupKeys.has(getEffectiveDatabasePhone(r.storePhone))
  );
  if (matchedReg?.storePhone) {
    const regEff = getEffectiveDatabasePhone(matchedReg.storePhone);
    if (regEff) return regEff;
  }

  try {
    if (fs.existsSync(DATA_DIR)) {
      const files = fs.readdirSync(DATA_DIR);
      for (const file of files) {
        if (!file.startsWith("store_database_") || !file.endsWith(".json")) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf-8"));
          const s = parsed?.settings || {};
          const sPhone = cleanPhoneNumber(s.phone);
          const sDisp = cleanPhoneNumber(s.displayPhone);
          if ((sPhone && lookupKeys.has(sPhone)) || (sDisp && lookupKeys.has(sDisp))) {
            return getEffectiveDatabasePhone(file.replace("store_database_", "").replace(".json", ""));
          }
        } catch {}
      }
    }
  } catch {}

  return effective;
}

function broadcastSSE(rawPhone: string, eventObject: any, settingsHint?: any) {
  if (sseClientsByPhone.size === 0) return;
  const phone = cleanPhoneNumber(rawPhone);
  const effectivePhone = resolveStorePhoneFromAnyIdentifier(phone || rawPhone);

  const targetPhoneSet = new Set<string>();
  if (effectivePhone === PRIMARY_STORE_PHONE) {
    targetPhoneSet.add(PRIMARY_STORE_PHONE);
    targetPhoneSet.add("");
  } else {
    if (effectivePhone) targetPhoneSet.add(effectivePhone);
    if (phone) targetPhoneSet.add(phone);
  }

  // Include displayPhone / settings.phone aliases only when they do NOT belong to another store
  try {
    const canAddAlias = (alias: string) => {
      if (!alias || alias === effectivePhone) return false;
      if (alias === PRIMARY_STORE_PHONE || alias === SHARED_STORE_PHONE) return false;
      if (fs.existsSync(getDatabaseFilePath(alias))) return false;
      return true;
    };
    const resolvedSettings = settingsHint || readServerDatabase(effectivePhone)?.settings;
    const disp = cleanPhoneNumber(resolvedSettings?.displayPhone);
    const setPhone = cleanPhoneNumber(resolvedSettings?.phone);
    if (canAddAlias(disp)) targetPhoneSet.add(disp);
    if (canAddAlias(setPhone)) targetPhoneSet.add(setPhone);
    const reg = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === effectivePhone);
    const regDisp = cleanPhoneNumber(reg?.displayPhone);
    if (canAddAlias(regDisp)) targetPhoneSet.add(regDisp);
  } catch {}

  const payload = JSON.stringify({
    phone: effectivePhone,
    timestamp: Date.now(),
    ...eventObject,
  });

  const notifiedClients = new Set<express.Response>();
  targetPhoneSet.forEach((p) => {
    const clients = sseClientsByPhone.get(p);
    if (clients && clients.size > 0) {
      for (const clientRes of Array.from(clients)) {
        if (notifiedClients.has(clientRes)) continue;
        notifiedClients.add(clientRes);
        try {
          clientRes.write(`data: ${payload}\n\n`);
          if (typeof (clientRes as any).flush === 'function') {
            (clientRes as any).flush();
          }
        } catch (e) {
          clients.delete(clientRes);
        }
      }
    }
  });
}

function broadcastDatabaseUpdate(rawPhone: string, data: any) {
  broadcastSSE(rawPhone, {
    type: "database_updated",
    data,
  });
}

// Always sort bills chronologically descending: newest/latest bill at the top
function getBillEpochServer(b: any): number {
  if (!b) return 0;
  if (b.id && typeof b.id === 'string' && b.id.startsWith('bill-')) {
    const n = parseInt(b.id.replace('bill-', ''), 10);
    if (!isNaN(n) && n > 1000000000000) return n;
  }
  if (b.createdAt) {
    const p = new Date(b.createdAt).getTime();
    if (!isNaN(p) && p > 0) return p;
  }
  if (b.date) {
    let d = String(b.date).trim();
    const dmy = d.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) d = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const t = b.time ? String(b.time).trim() : '00:00:00';
    const p = new Date(`${d}T${t}`).getTime();
    if (!isNaN(p) && p > 0) return p;
    const dateOnly = new Date(d).getTime();
    if (!isNaN(dateOnly) && dateOnly > 0) return dateOnly;
  }
  return 0;
}

function sortBillsDescendingServer(bills: any[]): any[] {
  if (!Array.isArray(bills)) return [];
  return [...bills].sort((a: any, b: any) => {
    const timeA = getBillEpochServer(a);
    const timeB = getBillEpochServer(b);
    if (timeB !== timeA) return timeB - timeA;
    const numA = parseInt(String(a?.invoiceNumber || '').replace(/\D/g, ''), 10) || 0;
    const numB = parseInt(String(b?.invoiceNumber || '').replace(/\D/g, ''), 10) || 0;
    if (numB !== numA) return numB - numA;
    return (b?.invoiceNumber || '').localeCompare(a?.invoiceNumber || '', undefined, { numeric: true });
  });
}

// Smart merge function for items and bills
function mergeDatasets(existing: any, incoming: any, targetPhone?: string) {
  const normTarget = targetPhone ? getEffectiveDatabasePhone(targetPhone) : "";
  const existingIdSet = new Set<string>(
    (Array.isArray(existing.items) ? existing.items : []).map((it: any) => String(it?.id || "").trim()).filter(Boolean)
  );
  const foreignOwnedIds = normTarget ? getOtherStoresItemIdSet(normTarget) : new Set<string>();
  // Purge any items where barcode has letters, that belong to another store, or whose new ID already belongs to another store
  const rawExistingItems: SyncItem[] = (Array.isArray(existing.items) ? existing.items : []).filter(
    (it) => !hasLettersInBarcode(it?.barcode) && (!normTarget || isItemBelongingToStoreServer(it, normTarget))
  );
  const rawIncomingItems: SyncItem[] = (Array.isArray(incoming.items) ? incoming.items : []).filter((it) => {
    if (hasLettersInBarcode(it?.barcode)) return false;
    if (normTarget && !isItemBelongingToStoreServer(it, normTarget)) return false;
    const idStr = String(it?.id || "").trim();
    if (idStr && !existingIdSet.has(idStr) && foreignOwnedIds.has(idStr)) return false;
    return true;
  });
  const existingItems: SyncItem[] =
    normTarget && normTarget !== PRIMARY_STORE_PHONE
      ? stripLeakedSahanyaItems(normTarget, rawExistingItems, false).items
      : rawExistingItems;
  const incomingItems: SyncItem[] =
    normTarget && normTarget !== PRIMARY_STORE_PHONE
      ? stripLeakedSahanyaItems(normTarget, rawIncomingItems, false).items
      : rawIncomingItems;

  // Map by barcode and id for non-destructive merge
  const itemMap = new Map<string, SyncItem>();

  // Helper key generator
  const getItemKey = (i: SyncItem) => {
    const bc = (i.barcode || "").trim().toLowerCase();
    if (bc) return `bc:${bc}`;
    return `id:${i.id || Math.random()}`;
  };

  // Merge deleted item IDs
  const deletedItemIds = new Set<string>([
    ...(Array.isArray(existing.deletedItemIds) ? existing.deletedItemIds : []),
    ...(Array.isArray(incoming.deletedItemIds) ? incoming.deletedItemIds : []),
  ]);

  // If an item is actively provided in incomingItems, it is alive (restored/added)
  // Therefore, remove it from deletedItemIds so it is NEVER filtered out or dropped!
  incomingItems.forEach((inItem) => {
    if (inItem.id) deletedItemIds.delete(inItem.id);
    const bc = (inItem.barcode || "").trim().toLowerCase();
    if (bc) {
      deletedItemIds.delete(bc);
      deletedItemIds.delete(`bc:${bc}`);
    }
  });

  const isItemDeleted = (item: any) => {
    if (!item) return true;
    if (isTestItem(item)) return true;
    if (hasLettersInBarcode(item.barcode)) return true;
    if (normTarget && !isItemBelongingToStoreServer(item, normTarget)) return true;
    if (item.id && deletedItemIds.has(item.id)) return true;
    const bc = (item.barcode || "").trim().toLowerCase();
    if (bc && (deletedItemIds.has(bc) || deletedItemIds.has(`bc:${bc}`))) return true;
    return false;
  };

  // Seed with existing items (skipping deleted ones)
  existingItems.forEach((item) => {
    if (isItemDeleted(item)) return;
    const key = getItemKey(item);
    itemMap.set(key, normTarget ? ({ ...item, storePhone: normTarget } as SyncItem) : { ...item });
  });

  // Merge incoming items (skipping deleted ones)
  incomingItems.forEach((inItem) => {
    if (isItemDeleted(inItem)) return;
    const key = getItemKey(inItem);
    const prev = itemMap.get(key);

    if (!prev) {
      // Brand new item from another device or backup!
      itemMap.set(key, normTarget ? ({ ...inItem, storePhone: normTarget } as SyncItem) : { ...inItem });
    } else {
      // Item exists in both: merge intelligently based on which device has the newer update
      const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
      const inTime = inItem.updatedAt ? new Date(inItem.updatedAt).getTime() : 0;

      // Allow 120-second clock skew between client and server (mobile device clocks can be slightly behind)
      const isIncomingAuthoritative = inTime >= (prevTime - 120000) || !prevTime;
      const isIncomingStrictlyOlder = prevTime > 0 && inTime > 0 && inTime < prevTime - 120000;

      // Detect if incoming client item contains a deliberate stock quantity or price change when timestamps are comparable/missing
      const hasClientStockEdit =
        !isIncomingStrictlyOlder &&
        typeof inItem.stockQuantity === "number" &&
        Math.abs((inItem.stockQuantity || 0) - (prev.stockQuantity || 0)) > 0.001;

      const hasClientPriceEdit =
        !isIncomingStrictlyOlder &&
        ((inItem.sellingPrice > 0 && Math.abs((inItem.sellingPrice || 0) - (prev.sellingPrice || 0)) > 0.01) ||
          (inItem.buyingPrice > 0 && Math.abs((inItem.buyingPrice || 0) - (prev.buyingPrice || 0)) > 0.01) ||
          (inItem.wholesalePrice !== undefined && inItem.wholesalePrice > 0 && Math.abs((inItem.wholesalePrice || 0) - (prev.wholesalePrice || 0)) > 0.01));

      if (isIncomingAuthoritative || hasClientPriceEdit || hasClientStockEdit) {
        // Incoming item is newer, equal, or contains deliberate price updates: trust incoming item's prices, stock, batches, and details
        itemMap.set(key, {
          ...prev,
          ...inItem,
          ...(normTarget ? { storePhone: normTarget } : {}),
          netWeightVolume: inItem.netWeightVolume || prev.netWeightVolume,
          stockQuantity: typeof inItem.stockQuantity === "number" ? inItem.stockQuantity : prev.stockQuantity,
          buyingPrice: inItem.buyingPrice > 0 ? inItem.buyingPrice : prev.buyingPrice,
          sellingPrice: inItem.sellingPrice > 0 ? inItem.sellingPrice : prev.sellingPrice,
          wholesalePrice: inItem.wholesalePrice !== undefined ? inItem.wholesalePrice : prev.wholesalePrice,
          batches: inItem.batches && inItem.batches.length > 0 ? inItem.batches : prev.batches,
          nameSinhala: inItem.nameSinhala || prev.nameSinhala,
          nameEnglish: inItem.nameEnglish || prev.nameEnglish,
          onlineAvailable: inItem.onlineAvailable !== undefined ? inItem.onlineAvailable : prev.onlineAvailable,
          updatedAt: inItem.updatedAt || new Date().toISOString(),
        } as SyncItem);
      } else {
        // Server's existing item is strictly newer (e.g. edited on another machine much later):
        // Preserve server details but allow incoming price if server price was 0 or unassigned
        itemMap.set(key, {
          ...inItem,
          ...prev,
          ...(normTarget ? { storePhone: normTarget } : {}),
          netWeightVolume: prev.netWeightVolume || inItem.netWeightVolume,
          stockQuantity: typeof prev.stockQuantity === "number" ? prev.stockQuantity : inItem.stockQuantity,
          buyingPrice: prev.buyingPrice > 0 ? prev.buyingPrice : inItem.buyingPrice,
          sellingPrice: prev.sellingPrice > 0 ? prev.sellingPrice : inItem.sellingPrice,
          wholesalePrice: prev.wholesalePrice !== undefined ? prev.wholesalePrice : inItem.wholesalePrice,
          batches: prev.batches && prev.batches.length > 0 ? prev.batches : inItem.batches,
          nameSinhala: prev.nameSinhala || inItem.nameSinhala,
          nameEnglish: prev.nameEnglish || inItem.nameEnglish,
          onlineAvailable: prev.onlineAvailable !== undefined ? prev.onlineAvailable : inItem.onlineAvailable,
          updatedAt: prev.updatedAt || new Date().toISOString(),
        } as SyncItem);
      }
    }
  });

  const mergedItems = Array.from(itemMap.values()).map((item, idx) => ({
    ...item,
    ...(normTarget ? { storePhone: normTarget } : {}),
    itemNumber: item.itemNumber && item.itemNumber > 0 ? item.itemNumber : idx + 1,
  }));

  // Merge bills by ID (preserve all sales history from all devices, strictly purging test bills and respecting deletions)
  const existingBills = Array.isArray(existing.bills) ? existing.bills : [];
  const incomingBills = Array.isArray(incoming.bills) ? incoming.bills : [];
  const deletedBillIds = new Set<string>([
    ...(Array.isArray(existing.deletedBillIds) ? existing.deletedBillIds : []),
    ...(Array.isArray(incoming.deletedBillIds) ? incoming.deletedBillIds : []),
  ]);

  let mergedBills: any[] = [];
  const targetEffectivePhone = getEffectiveDatabasePhone(targetPhone);
  const mergeRegEntry = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === targetEffectivePhone);
  const billPhoneVariants = getStorePhoneVariantsServer(
    targetEffectivePhone,
    existing.settings || incoming.settings,
    mergeRegEntry
  );
  const normalizeBillForMerge = (b: any) => {
    b.storePhone = targetPhone;
    b.storeSettings = compactBillStoreSettingsServer(
      {
        ...(existing.settings || incoming.settings || {}),
        ...(b.storeSettings || {}),
        phone: targetPhone,
      },
      targetPhone
    );
    return b;
  };
  if (incoming.billsReplace) {
    mergedBills = incomingBills.filter((b: any) => {
      if (!b || !b.id || deletedBillIds.has(b.id) || isTestBill(b)) return false;
      if (!isBillBelongingToStoreServer(b, targetEffectivePhone, billPhoneVariants)) return false;
      normalizeBillForMerge(b);
      return true;
    });
  } else {
    const billMap = new Map<string, any>();
    existingBills.forEach((b: any) => {
      if (b && b.id && !deletedBillIds.has(b.id) && !isTestBill(b)) {
        if (!isBillBelongingToStoreServer(b, targetEffectivePhone, billPhoneVariants)) return;
        normalizeBillForMerge(b);
        billMap.set(b.id, b);
      }
    });
    incomingBills.forEach((b: any) => {
      if (b && b.id && !deletedBillIds.has(b.id) && !isTestBill(b)) {
        if (!isBillBelongingToStoreServer(b, targetEffectivePhone, billPhoneVariants)) return;
        normalizeBillForMerge(b);
        billMap.set(b.id, b);
      }
    });
    mergedBills = Array.from(billMap.values());
  }

  mergedBills = sortBillsDescendingServer(mergedBills);

  // Merge customers
  const existingCustomers = Array.isArray(existing.customers) ? existing.customers : [];
  const incomingCustomers = Array.isArray(incoming.customers) ? incoming.customers : [];
  const custMap = new Map<string, any>();
  existingCustomers.forEach((c: any) => {
    const key = c.phone || c.id;
    if (key) custMap.set(key, c);
  });
  incomingCustomers.forEach((c: any) => {
    const key = c.phone || c.id;
    if (key) custMap.set(key, { ...custMap.get(key), ...c });
  });
  const mergedCustomers = Array.from(custMap.values());

  // Merge settlements
  const existingSettlements = Array.isArray(existing.settlements) ? existing.settlements : [];
  const incomingSettlements = Array.isArray(incoming.settlements) ? incoming.settlements : [];
  const setMap = new Map<string, any>();
  existingSettlements.forEach((s: any) => {
    if (s.id) setMap.set(s.id, s);
  });
  incomingSettlements.forEach((s: any) => {
    if (s.id) setMap.set(s.id, { ...setMap.get(s.id), ...s });
  });
  const mergedSettlements = Array.from(setMap.values());

  // Merge suppliers (තොග සපයන ආයතන)
  const existingSuppliers = Array.isArray(existing.suppliers) ? existing.suppliers : [];
  const incomingSuppliers = Array.isArray(incoming.suppliers) ? incoming.suppliers : [];
  const supMap = new Map<string, any>();
  existingSuppliers.forEach((s: any) => {
    const key = s.id || s.phone || s.name;
    if (key) supMap.set(key, s);
  });
  incomingSuppliers.forEach((s: any) => {
    const key = s.id || s.phone || s.name;
    if (key) supMap.set(key, { ...supMap.get(key), ...s });
  });
  const mergedSuppliers = Array.from(supMap.values());

  // Merge employees
  const existingEmployees = Array.isArray(existing.employees) ? existing.employees : [];
  const incomingEmployees = Array.isArray(incoming.employees) ? incoming.employees : [];
  const empMap = new Map<string, any>();
  existingEmployees.forEach((e: any) => {
    if (e.id) empMap.set(e.id, e);
  });
  incomingEmployees.forEach((e: any) => {
    if (e.id) empMap.set(e.id, { ...empMap.get(e.id), ...e });
  });
  const mergedEmployees = Array.from(empMap.values());

  // Merge deletedBills archive
  const existingDeletedBills = Array.isArray(existing.deletedBills) ? existing.deletedBills : [];
  const incomingDeletedBills = Array.isArray(incoming.deletedBills) ? incoming.deletedBills : [];
  const delBillMap = new Map<string, any>();
  existingDeletedBills.forEach((db: any) => {
    if (db && db.id) delBillMap.set(db.id, db);
  });
  incomingDeletedBills.forEach((db: any) => {
    if (db && db.id) delBillMap.set(db.id, { ...delBillMap.get(db.id), ...db });
  });
  const mergedDeletedBills = Array.from(delBillMap.values());

  // Generic safe union-by-id helper for payrolls, expenses, bankTransactions, customBanks, supplierPayments
  const mergeById = (exArr: any, inArr: any) => {
    const a = Array.isArray(exArr) ? exArr : [];
    const b = Array.isArray(inArr) ? inArr : [];
    const m = new Map<string, any>();
    a.forEach((rec: any) => {
      if (rec && rec.id) m.set(rec.id, rec);
    });
    b.forEach((rec: any) => {
      if (rec && rec.id) m.set(rec.id, { ...m.get(rec.id), ...rec });
    });
    return Array.from(m.values());
  };

  let mergedSettings: any = null;
  if (existing.settings || incoming.settings) {
    const exS = existing.settings || {};
    const inS = incoming.settings || {};
    const inIsBlankPlaceholder =
      !inS.ownerName &&
      !inS.loginUsername &&
      !inS.passwordHash &&
      !inS.storePassword &&
      !inS.adminPin &&
      (!inS.storeName || inS.storeName === "මගේ වෙළඳසැල");
    const exHasIdentity = Boolean(exS.ownerName || exS.loginUsername || exS.passwordHash || exS.storePassword);
    if (exHasIdentity && inIsBlankPlaceholder) {
      mergedSettings = { ...exS };
    } else {
      mergedSettings = { ...exS, ...inS };
      if (!mergedSettings.ownerName && exS.ownerName) mergedSettings.ownerName = exS.ownerName;
      if (!mergedSettings.loginUsername && exS.loginUsername) mergedSettings.loginUsername = exS.loginUsername;
      if (!mergedSettings.passwordHash && exS.passwordHash) mergedSettings.passwordHash = exS.passwordHash;
      if (!mergedSettings.storePassword && exS.storePassword) mergedSettings.storePassword = exS.storePassword;
      if (!mergedSettings.adminPin && exS.adminPin) mergedSettings.adminPin = exS.adminPin;
      if (exS.masterReadablePasswordEnc) mergedSettings.masterReadablePasswordEnc = exS.masterReadablePasswordEnc;
      if (!mergedSettings.logoUrl && exS.logoUrl && exS.logoUrl !== "/sahanya_logo.png" && inS.logoUrl === undefined) {
        mergedSettings.logoUrl = exS.logoUrl;
      }

      // Regular sync MUST NEVER overwrite existing server credentials (only authorized /api/sync/set-phone-password may update credentials)
      const exStoredPwd = String(exS.passwordHash || exS.storePassword || exS.adminPin || "").trim();
      if (exStoredPwd) {
        if (exS.passwordHash) mergedSettings.passwordHash = exS.passwordHash;
        if (exS.storePassword) mergedSettings.storePassword = exS.storePassword;
        if (exS.adminPin) mergedSettings.adminPin = exS.adminPin;
        if (exS.masterReadablePasswordEnc) mergedSettings.masterReadablePasswordEnc = exS.masterReadablePasswordEnc;
        if (exS.passwordUpdatedAt) mergedSettings.passwordUpdatedAt = exS.passwordUpdatedAt;
      }
      if (exS.loginUsername && !isGenericPlaceholderNameServer(exS.loginUsername)) {
        mergedSettings.loginUsername = exS.loginUsername;
      }
      if (exS.ownerName && !isGenericPlaceholderNameServer(exS.ownerName)) {
        mergedSettings.ownerName = exS.ownerName;
      }
      if (exS.usernameUpdatedAt) {
        mergedSettings.usernameUpdatedAt = exS.usernameUpdatedAt;
      }

      if (exS.passwordCustomChanged) {
        mergedSettings.passwordCustomChanged = true;
      } else if (!exStoredPwd && inS.passwordCustomChanged) {
        mergedSettings.passwordCustomChanged = true;
      }

      const normTarget = cleanPhoneNumber(targetPhone);
      if (normTarget === SHARED_STORE_PHONE) {
        if (exS.passwordHash) mergedSettings.passwordHash = exS.passwordHash;
        if (exS.storePassword) mergedSettings.storePassword = exS.storePassword;
        if (exS.adminPin) mergedSettings.adminPin = exS.adminPin;
        if (exS.masterReadablePasswordEnc) mergedSettings.masterReadablePasswordEnc = exS.masterReadablePasswordEnc;
        if (exS.loginUsername) mergedSettings.loginUsername = exS.loginUsername;
        if (exS.ownerName) mergedSettings.ownerName = exS.ownerName;
      } else if (normTarget && normTarget !== SHARED_STORE_PHONE) {
        // Strictly reject Sahanya Cool House or OD MART Master branding from overwriting another registered store
        const regEntry = readAccountsRegistry().find((r) => cleanPhoneNumber(r.storePhone) === normTarget);
        mergedSettings = sanitizeNonPrimaryStoreSettings(normTarget, mergedSettings, regEntry).settings;
        if (exHasIdentity && !isForeignBrandingForStore(normTarget, exS.storeName) && isForeignBrandingForStore(normTarget, inS.storeName)) {
          mergedSettings.storeName = exS.storeName;
        }
        if (exHasIdentity && !isForeignBrandingForStore(normTarget, exS.storeNameSinhala) && isForeignBrandingForStore(normTarget, inS.storeNameSinhala)) {
          mergedSettings.storeNameSinhala = exS.storeNameSinhala;
        }
      }
      const exOnlineTs = exS.onlineStoreUpdatedAt ? new Date(exS.onlineStoreUpdatedAt).getTime() : 0;
      const inOnlineTs = inS.onlineStoreUpdatedAt ? new Date(inS.onlineStoreUpdatedAt).getTime() : 0;
      if (exOnlineTs > 0 && (inOnlineTs === 0 || exOnlineTs > inOnlineTs)) {
        // Server has a strictly newer explicit Online Store toggle timestamp than incoming payload
        mergedSettings.enableOnlineStore = exS.enableOnlineStore;
        mergedSettings.onlineStoreUpdatedAt = exS.onlineStoreUpdatedAt;
      } else if (typeof inS.enableOnlineStore === "boolean") {
        mergedSettings.enableOnlineStore = inS.enableOnlineStore;
        mergedSettings.onlineStoreUpdatedAt = inS.onlineStoreUpdatedAt || exS.onlineStoreUpdatedAt;
      } else if (typeof exS.enableOnlineStore === "boolean") {
        mergedSettings.enableOnlineStore = exS.enableOnlineStore;
        mergedSettings.onlineStoreUpdatedAt = exS.onlineStoreUpdatedAt;
      }

      const exWsTs = exS.wholesaleTabUpdatedAt ? new Date(exS.wholesaleTabUpdatedAt).getTime() : 0;
      const inWsTs = inS.wholesaleTabUpdatedAt ? new Date(inS.wholesaleTabUpdatedAt).getTime() : 0;
      if (exWsTs > 0 && (inWsTs === 0 || exWsTs > inWsTs)) {
        mergedSettings.enableWholesaleTab = Boolean(exS.enableWholesaleTab);
        mergedSettings.wholesaleTabUpdatedAt = exS.wholesaleTabUpdatedAt;
      } else if (typeof inS.enableWholesaleTab === "boolean") {
        mergedSettings.enableWholesaleTab = inS.enableWholesaleTab;
        mergedSettings.wholesaleTabUpdatedAt = inS.wholesaleTabUpdatedAt || exS.wholesaleTabUpdatedAt;
      } else if (typeof exS.enableWholesaleTab === "boolean") {
        mergedSettings.enableWholesaleTab = exS.enableWholesaleTab;
        mergedSettings.wholesaleTabUpdatedAt = exS.wholesaleTabUpdatedAt;
      }

      const normDeliveryRateObj = (raw: any) => {
        if (!raw || typeof raw !== "object") return undefined;
        const normVeh = (r: any) => ({
          enabled: Boolean(r?.enabled),
          firstKmRate: Math.max(0, Math.round((Number(r?.firstKmRate) || 0) * 100) / 100),
          additionalKmRate: Math.max(0, Math.round((Number(r?.additionalKmRate) || 0) * 100) / 100),
        });
        const m = normVeh(raw.motorcycle);
        const t = normVeh(raw.threewheeler);
        const l = normVeh(raw.lorry);
        const c = normVeh(raw.courier);
        return {
          motorcycle: m,
          threewheeler: t,
          lorry: l,
          courier: c,
          ...(raw.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
        };
      };
      const countEnabledVeh = (cfg: any): number => {
        if (!cfg) return 0;
        return ["motorcycle", "threewheeler", "lorry", "courier"].filter((k) => Boolean(cfg?.[k]?.enabled)).length;
      };
      const exDel = normDeliveryRateObj(exS.deliveryRates);
      const inDel = normDeliveryRateObj(inS.deliveryRates);
      const exDelTs = exDel?.updatedAt ? new Date(exDel.updatedAt).getTime() || 0 : 0;
      const inDelTs = inDel?.updatedAt ? new Date(inDel.updatedAt).getTime() || 0 : 0;
      if (exDel && (!inDel || exDelTs > inDelTs || (exDelTs === inDelTs && countEnabledVeh(exDel) > countEnabledVeh(inDel)))) {
        mergedSettings.deliveryRates = exDel;
      } else if (inDel) {
        mergedSettings.deliveryRates = inDel;
      }

      // Non-destructive merge for bank & QR details: never overwrite saved bank details with empty strings from another device
      const exBankTs = exS.bankDetailsUpdatedAt ? new Date(exS.bankDetailsUpdatedAt).getTime() : 0;
      const inBankTs = inS.bankDetailsUpdatedAt ? new Date(inS.bankDetailsUpdatedAt).getTime() : 0;
      for (const bKey of ["bankName", "bankBranch", "bankAccountNumber", "bankAccountName", "paymentQrUrl"]) {
        const exVal = String(exS[bKey] || "").trim();
        const inVal = String(inS[bKey] || "").trim();
        if (exBankTs > inBankTs && exVal) {
          mergedSettings[bKey] = exVal;
        } else if (inBankTs > exBankTs && inVal) {
          mergedSettings[bKey] = inVal;
        } else if (exBankTs > 0 && inBankTs === 0) {
          mergedSettings[bKey] = exVal || inVal;
        } else if (inBankTs > 0 && exBankTs === 0) {
          mergedSettings[bKey] = inVal || exVal;
        } else {
          mergedSettings[bKey] = inVal || exVal;
        }
      }
      if (exBankTs > inBankTs && exS.bankDetailsUpdatedAt) {
        mergedSettings.bankDetailsUpdatedAt = exS.bankDetailsUpdatedAt;
      } else if (inS.bankDetailsUpdatedAt || exS.bankDetailsUpdatedAt) {
        mergedSettings.bankDetailsUpdatedAt = inS.bankDetailsUpdatedAt || exS.bankDetailsUpdatedAt;
      }

      // Non-destructive merge for store address & institutional details: never overwrite a store's saved address with empty/stale/placeholder values
      const exDetailsTs = exS.storeDetailsUpdatedAt ? new Date(exS.storeDetailsUpdatedAt).getTime() : 0;
      const inDetailsTs = inS.storeDetailsUpdatedAt ? new Date(inS.storeDetailsUpdatedAt).getTime() : 0;
      const isNonPrimaryStore = normTarget !== PRIMARY_STORE_PHONE && normTarget !== SHARED_STORE_PHONE;
      const cleanAddrVal = (raw: any): string => {
        const s = String(raw || "").trim();
        if (!s) return "";
        if (isNonPrimaryStore) {
          const low = s.toLowerCase();
          if (low.includes("main street, deniyaya") || low.includes("ප්‍රධාන වීදිය, දෙනියාය")) return "";
        }
        return s;
      };
      const cleanCityVal = (raw: any): string => {
        const s = String(raw || "").trim();
        if (!s) return "";
        if (isNonPrimaryStore && s.toUpperCase() === "DENIYAYA") return "";
        return s;
      };
      for (const dKey of ["address", "city", "displayPhone", "whatsapp", "tagline", "receiptFooter"]) {
        const exVal = dKey === "address" ? cleanAddrVal(exS[dKey]) : dKey === "city" ? cleanCityVal(exS[dKey]) : String(exS[dKey] || "").trim();
        const inVal = dKey === "address" ? cleanAddrVal(inS[dKey]) : dKey === "city" ? cleanCityVal(inS[dKey]) : String(inS[dKey] || "").trim();
        if (exDetailsTs > inDetailsTs && exVal) {
          mergedSettings[dKey] = exVal;
        } else if (inDetailsTs > exDetailsTs && inVal) {
          mergedSettings[dKey] = inVal;
        } else if (exVal && !inVal) {
          mergedSettings[dKey] = exVal;
        } else if (inVal && !exVal) {
          mergedSettings[dKey] = inVal;
        } else if (exVal && inVal) {
          mergedSettings[dKey] = inDetailsTs > exDetailsTs ? inVal : exVal;
        }
      }
      for (const nKey of ["storeName", "storeNameSinhala"]) {
        const exName = String(exS[nKey] || "").trim();
        const inName = String(inS[nKey] || "").trim();
        const exValid = Boolean(exName && !isGenericPlaceholderNameServer(exName) && !isForeignBrandingForStore(normTarget, exName));
        const inValid = Boolean(inName && !isGenericPlaceholderNameServer(inName) && !isForeignBrandingForStore(normTarget, inName));
        if (exValid && !inValid) {
          mergedSettings[nKey] = exName;
        } else if (exValid && inValid) {
          mergedSettings[nKey] = inDetailsTs > exDetailsTs ? inName : exName;
        }
      }
      if (exDetailsTs > inDetailsTs && exS.storeDetailsUpdatedAt) {
        mergedSettings.storeDetailsUpdatedAt = exS.storeDetailsUpdatedAt;
      } else if (inS.storeDetailsUpdatedAt || exS.storeDetailsUpdatedAt) {
        mergedSettings.storeDetailsUpdatedAt = inS.storeDetailsUpdatedAt || exS.storeDetailsUpdatedAt;
      }
    }
  }

  const orderStatusRank = (st?: string): number => {
    if (st === "completed" || st === "cancelled") return 2;
    if (st === "confirmed") return 1;
    return 0;
  };
  const orderMap = new Map<string, any>();
  (Array.isArray(existing.orders) ? existing.orders : []).forEach((o: any) => {
    if (o && o.id) orderMap.set(o.id, o);
  });
  (Array.isArray(incoming.orders) ? incoming.orders : []).forEach((inc: any) => {
    if (!inc || !inc.id) return;
    const ex = orderMap.get(inc.id);
    if (!ex) {
      orderMap.set(inc.id, inc);
      return;
    }
    const exRank = orderStatusRank(ex.status);
    const inRank = orderStatusRank(inc.status);
    const exTs = ex.updatedAt ? new Date(ex.updatedAt).getTime() : 0;
    const inTs = inc.updatedAt ? new Date(inc.updatedAt).getTime() : 0;

    let winner = inc;
    let loser = ex;
    if (exRank > inRank || (exRank === inRank && exTs > inTs)) {
      winner = ex;
      loser = inc;
    }
    const resolvedStatus = winner.status || loser.status || "pending";
    orderMap.set(inc.id, {
      ...loser,
      ...winner,
      status: resolvedStatus,
      stockDeducted:
        resolvedStatus === "cancelled"
          ? false
          : Boolean(winner.stockDeducted || loser.stockDeducted),
      billPrintedAt: winner.billPrintedAt || loser.billPrintedAt,
      convertedBillId: winner.convertedBillId || loser.convertedBillId,
      confirmedByDeviceId: winner.confirmedByDeviceId || loser.confirmedByDeviceId,
      confirmedBySessionId: winner.confirmedBySessionId || loser.confirmedBySessionId,
    });
  });
  const mergedOrders = Array.from(orderMap.values()).sort((a: any, b: any) => {
    const ta = new Date(a?.createdAt || a?.date || 0).getTime();
    const tb = new Date(b?.createdAt || b?.date || 0).getTime();
    return tb - ta;
  });

  return {
    items: mergedItems,
    bills: mergedBills,
    customers: mergedCustomers,
    settlements: mergedSettlements,
    suppliers: mergedSuppliers,
    employees: mergedEmployees,
    payrolls: mergeById(existing.payrolls, incoming.payrolls),
    expenses: mergeById(existing.expenses, incoming.expenses),
    bankTransactions: mergeById(existing.bankTransactions, incoming.bankTransactions),
    customBanks: mergeById(existing.customBanks, incoming.customBanks),
    supplierPayments: mergeById(existing.supplierPayments, incoming.supplierPayments),
    orders: mergedOrders,
    deletedBills: mergedDeletedBills,
    settings: mergedSettings,
    deletedBillIds: Array.from(deletedBillIds),
    deletedItemIds: Array.from(deletedItemIds),
    lastSyncedAt: new Date().toISOString(),
  };
}

const CURRENT_APP_VERSION = "2.9.22";
const CURRENT_BUILD_TIME = "2026-12-18T08:00:00.000Z";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Strict No-Store Cache Headers for ALL API & Data endpoints (POS Data is NEVER stale)
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    next();
  });

  // Enable JSON body parsing for sync endpoints
  app.use(express.json({ limit: "50mb" }));

  // API Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Auto Product Image Search Endpoint (Open Food Facts barcode/relevant search + Wikipedia pageimages + fallback topic)
  const productImageSearchCache = new Map<string, { ts: number; images: Array<{ url: string; title: string; source: "openfoodfacts" | "wikimedia" }> }>();
  app.get("/api/product-image/search", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim().slice(0, 120);
      const barcode = String(req.query.barcode || "").replace(/\D/g, "").slice(0, 14);
      const fallback = String(req.query.fallback || "").trim().slice(0, 80);
      if (!q && barcode.length < 8 && !fallback) {
        return res.json({ success: true, images: [] });
      }
      const cacheKey = `${barcode}|${q.toLowerCase()}|${fallback.toLowerCase()}`;
      const cached = productImageSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < 1000 * 60 * 60 * 12) {
        return res.json({ success: true, images: cached.images });
      }

      const images: Array<{ url: string; title: string; source: "openfoodfacts" | "wikimedia" }> = [];
      const seenUrls = new Set<string>();
      const pushImg = (url: any, title: any, source: "openfoodfacts" | "wikimedia") => {
        const cleanUrl = String(url || "").trim();
        if (!cleanUrl.startsWith("https://") || seenUrls.has(cleanUrl)) return;
        if (/\.(svg|pdf|tif|tiff)(\?|$)/i.test(cleanUrl)) return;
        if (/\.svg\.(png|jpg|jpeg|webp)/i.test(cleanUrl)) return;
        if (/(flag_of|coat_of_arms|map_of|logo|icon_|symbol_|diagram|locator_map|commons-logo|wordmark|emblem|seal_of)/i.test(cleanUrl)) return;
        seenUrls.add(cleanUrl);
        images.push({
          url: cleanUrl,
          title: String(title || q || fallback || barcode).trim().slice(0, 80),
          source,
        });
      };

      const fetchJsonWithTimeout = async (url: string, timeoutMs = 3600): Promise<any> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const r = await fetch(url, {
            signal: controller.signal,
            headers: { "User-Agent": "ODMartPOS/2.9 (product-image-lookup)" },
          });
          if (!r.ok) return null;
          return await r.json();
        } catch {
          return null;
        } finally {
          clearTimeout(timer);
        }
      };

      const queryWords = q
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !["the", "and", "for", "with", "pack", "new", "big", "small", "powder", "white", "red", "black", "bar"].includes(w));

      const isRelevantTitle = (name: string): boolean => {
        if (!name) return false;
        const lower = name.toLowerCase();
        if (queryWords.length === 0) return true;
        return queryWords.some((w) => new RegExp(`\\b${w}`, "i").test(lower));
      };

      // 1. Exact barcode lookup on Open Food Facts (highest precision)
      if (barcode.length >= 8 && barcode.length <= 14) {
        const offBc = await fetchJsonWithTimeout(
          `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,image_front_small_url,image_front_url`,
          3000
        );
        const p = offBc?.product;
        if (p) {
          pushImg(p.image_front_small_url || p.image_front_url, p.product_name || barcode, "openfoodfacts");
        }
      }

      // 2. Fetch Wikipedia thumbnails (fast, clean real product photos without cirrussearch-too-busy errors)
      const fetchWikiImages = async (searchTerm: string, topicFallback: string) => {
        const titles: string[] = [];
        const cleanFb = topicFallback.replace(/_/g, " ").trim();
        // Put the exact known grocery/hardware topic FIRST so we always pick an accurate photo first
        if (cleanFb) {
          titles.push(cleanFb);
        }
        if (searchTerm && /[a-zA-Z]{2,}/.test(searchTerm)) {
          const os = await fetchJsonWithTimeout(
            `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(searchTerm)}&limit=5&format=json`,
            2800
          );
          if (Array.isArray(os) && Array.isArray(os[1])) {
            for (const t of os[1]) {
              const title = String(t || "").trim();
              if (!title || /\(disambiguation\)/i.test(title)) continue;
              if (!isRelevantTitle(title)) continue;
              if (!titles.some((ex) => ex.toLowerCase() === title.toLowerCase())) {
                titles.push(title);
              }
            }
          }
        }
        if (titles.length === 0) return;

        const wiki = await fetchJsonWithTimeout(
          `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.slice(0, 6).join("|"))}&prop=pageimages&pithumbsize=320&redirects=1&format=json`,
          3200
        );
        const pages = wiki?.query?.pages ? (Object.values(wiki.query.pages) as any[]) : [];
        const titleRank = (title: string) => {
          const idx = titles.findIndex((t) => t.toLowerCase() === String(title || "").toLowerCase());
          return idx === -1 ? 99 : idx;
        };
        pages.sort((a, b) => titleRank(a?.title) - titleRank(b?.title));
        for (const page of pages) {
          if (images.length >= 8) break;
          const thumbUrl = page?.thumbnail?.source;
          if (!thumbUrl) continue;
          pushImg(thumbUrl, page?.title || searchTerm || cleanFb, "wikimedia");
        }
      };

      // 3. Keyword search on Open Food Facts (only accept matching product titles) + Wikipedia in parallel
      const parallelTasks: Promise<void>[] = [];
      if (q && images.length < 6) {
        parallelTasks.push(
          (async () => {
            const offSearch = await fetchJsonWithTimeout(
              `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=6&fields=product_name,image_front_small_url,image_front_url`,
              3000
            );
            if (Array.isArray(offSearch?.products)) {
              for (const p of offSearch.products) {
                if (images.length >= 8) break;
                const pName = String(p?.product_name || "").trim();
                if (!isRelevantTitle(pName)) continue;
                pushImg(p?.image_front_small_url || p?.image_front_url, pName || q, "openfoodfacts");
              }
            }
          })()
        );
      }
      if ((q || fallback) && images.length < 6) {
        parallelTasks.push(fetchWikiImages(q, fallback));
      }
      if (parallelTasks.length > 0) {
        await Promise.all(parallelTasks);
      }

      // 4. Last-resort fallback to Wikipedia direct topic if still empty
      if (images.length === 0 && fallback) {
        await fetchWikiImages("", fallback);
      }

      if (productImageSearchCache.size > 800) {
        const oldestKey = productImageSearchCache.keys().next().value;
        if (oldestKey) productImageSearchCache.delete(oldestKey);
      }
      productImageSearchCache.set(cacheKey, { ts: Date.now(), images });

      res.json({ success: true, images });
    } catch {
      res.json({ success: true, images: [] });
    }
  });

  // Server Application Version Endpoint for Automatic Update Detection
  app.get("/api/version", (req, res) => {
    res.json({
      success: true,
      version: CURRENT_APP_VERSION,
      buildTime: CURRENT_BUILD_TIME,
      timestamp: Date.now(),
    });
  });

  // Service Worker endpoint: serve Workbox-generated dist/sw.js in production (full asset precaching), fallback to public/sw.js
  app.get(["/sw.js", "/service-worker.js"], (req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    const prodSwPath = path.join(process.cwd(), "dist", "sw.js");
    const publicSwPath = path.join(process.cwd(), "public", "sw.js");
    const swPath = process.env.NODE_ENV === "production" && fs.existsSync(prodSwPath) ? prodSwPath : publicSwPath;
    try {
      if (fs.existsSync(swPath)) {
        let swContent = fs.readFileSync(swPath, "utf-8");
        swContent = swContent.replace(/__APP_VERSION__/g, CURRENT_APP_VERSION);
        res.send(swContent);
      } else {
        res.status(404).send("// sw not found");
      }
    } catch (e) {
      res.status(500).send("// error reading sw");
    }
  });

  // Web App Manifests with no-cache validation headers
  app.get(["/manifest.json", "/manifest.webmanifest"], (req, res, next) => {
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    next();
  });

  // Dedicated Standalone Online Store Web App Manifest
  app.get("/online-manifest.webmanifest", (req, res) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.json({
      id: "/online-store",
      name: "Online Store - බහු-වෙළඳසැල් ඔන්ලයින් වෙළඳපොළ",
      short_name: "Online Store",
      description: "ලියාපදිංචි වෙළඳසැල් වල භාණ්ඩ Online මිලදී ගන්න",
      start_url: "/online-store",
      scope: "/",
      display: "standalone",
      background_color: "#020617",
      theme_color: "#059669",
      orientation: "any",
      icons: [
        { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
        { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
        { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
      ],
    });
  });

  // Get current stored database (supports ?phone=... or ?store=...)
  app.get("/api/sync/store", (req, res) => {
    const rawPhone = req.query.phone || req.query.store;
    const phone = cleanPhoneNumber(rawPhone);
    if (!phone) {
      return res.status(400).json({ success: false, error: "Store phone is required" });
    }
    const effectivePhone = resolveStorePhoneFromAnyIdentifier(phone);
    if (!effectivePhone) {
      return res.status(400).json({ success: false, error: "Valid store phone is required" });
    }
    markStoreHeartbeat(effectivePhone);
    const db = readServerDatabase(effectivePhone);
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.json({
      success: true,
      phone: effectivePhone,
      data: db,
    });
  });

  // Fast lightweight polling endpoint for instant cross-device bills update
  app.get("/api/sync/latest-bills", (req, res) => {
    try {
      const rawPhone = req.query.phone || req.query.store || req.headers["x-store-phone"];
      const phone = cleanPhoneNumber(rawPhone);
      if (!phone) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const effectivePhone = resolveStorePhoneFromAnyIdentifier(phone);
      markStoreHeartbeat(effectivePhone);
      const db = readServerDatabase(effectivePhone);
      const bills = Array.isArray(db.bills) ? db.bills : [];
      const since = req.query.since ? parseInt(String(req.query.since), 10) : 0;

      let filteredBills = bills;
      if (since > 0) {
        filteredBills = bills.filter((b: any) => getBillEpochServer(b) > since);
      } else if (req.query.limit) {
        const lim = Math.max(1, parseInt(String(req.query.limit), 10) || 50);
        filteredBills = bills.slice(0, lim);
      }

      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.json({
        success: true,
        phone: effectivePhone,
        serverTime: Date.now(),
        totalBills: bills.length,
        lastSyncedAt: db.lastSyncedAt || new Date().toISOString(),
        bills: filteredBills,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Real-time Server-Sent Events (SSE) stream endpoint for instant cross-device synchronization
  app.get("/api/sync/stream", (req, res) => {
    const rawPhone = req.query.phone || req.query.store || req.headers["x-store-phone"];
    const rawClean = cleanPhoneNumber(rawPhone);
    if (!rawClean) {
      return res.status(400).json({ success: false, error: "Store phone is required" });
    }
    const phone = resolveStorePhoneFromAnyIdentifier(rawClean);
    markStoreHeartbeat(phone);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    if (!sseClientsByPhone.has(phone)) {
      sseClientsByPhone.set(phone, new Set());
    }
    const clientSet = sseClientsByPhone.get(phone)!;
    clientSet.add(res);

    // Also register under raw clean phone if different
    if (rawClean && rawClean !== phone) {
      if (!sseClientsByPhone.has(rawClean)) {
        sseClientsByPhone.set(rawClean, new Set());
      }
      sseClientsByPhone.get(rawClean)!.add(res);
    }

    // Send connected message
    res.write(`event: connected\ndata: ${JSON.stringify({ phone, timestamp: Date.now() })}\n\n`);

    // Instantly push authoritative current database snapshot to the newly connected device
    try {
      const currentDb = readServerDatabase(phone);
      const payload = JSON.stringify({
        type: "database_updated",
        phone,
        timestamp: Date.now(),
        data: currentDb,
      });
      res.write(`data: ${payload}\n\n`);
      if (typeof (res as any).flush === 'function') {
        (res as any).flush();
      }
    } catch (e) {
      console.warn("Could not send initial snapshot on SSE connect:", e);
    }

    // Keepalive ping every 15 seconds to prevent connection drops
    const keepaliveTimer = setInterval(() => {
      try {
        markStoreHeartbeat(phone);
        res.write(`: keepalive\n\n`);
        if (typeof (res as any).flush === 'function') {
          (res as any).flush();
        }
      } catch (e) {
        clearInterval(keepaliveTimer);
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(keepaliveTimer);
      clientSet.delete(res);
      if (clientSet.size === 0) {
        sseClientsByPhone.delete(phone);
      }
      if (rawClean && rawClean !== phone) {
        const rawSet = sseClientsByPhone.get(rawClean);
        if (rawSet) {
          rawSet.delete(res);
          if (rawSet.size === 0) sseClientsByPhone.delete(rawClean);
        }
      }
    });
  });

  // Smart merge incoming client data with server database for specific phone
  app.post("/api/sync/merge", (req, res) => {
    try {
      const incoming = req.body || {};
      const rawPhone = incoming.phone || req.query.phone || req.query.store;
      const cleanedIncomingPhone = cleanPhoneNumber(rawPhone);
      if (!cleanedIncomingPhone) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = resolveStorePhoneFromAnyIdentifier(cleanedIncomingPhone) || getEffectiveDatabasePhone(cleanedIncomingPhone);
      markStoreHeartbeat(phone);
      const current = readServerDatabase(phone);
      const rawIncomingItems = Array.isArray(incoming.items) ? incoming.items : [];
      const sanitizedIncomingItems =
        phone !== PRIMARY_STORE_PHONE
          ? stripLeakedSahanyaItems(
              phone,
              rawIncomingItems,
              phone !== SHARED_STORE_PHONE && hasSahanyaSettingsLeak(incoming.settings, phone)
            ).items
          : rawIncomingItems.filter((it: any) => isItemBelongingToStoreServer(it, phone));
      const safeSettings =
        phone !== SHARED_STORE_PHONE && hasForeignBrandingLeak(incoming.settings, phone)
          ? sanitizeNonPrimaryStoreSettings(
              phone,
              incoming.settings,
              readAccountsRegistry().find((r) => cleanPhoneNumber(r.storePhone) === phone)
            ).settings
          : incoming.settings;
      const safeIncoming = {
        ...incoming,
        settings: safeSettings,
        items: sanitizedIncomingItems,
      };
      const merged = mergeDatasets(current, safeIncoming, phone);
      writeServerDatabase(merged, phone);

      // Ensure valid registered store metadata is reflected in store_accounts_registry.json
      upsertAccountsRegistryFromSettings(phone, merged?.settings);

      // Instant real-time broadcast to all connected devices with this store phone
      broadcastDatabaseUpdate(phone, merged);
      invalidateOnlineCatalogCache();
      if (merged?.settings?.enableOnlineStore !== false || current?.settings?.enableOnlineStore !== false) {
        broadcastOnlineCatalogUpdate();
      }
      res.json({
        success: true,
        phone,
        data: merged,
        itemCount: merged.items.length,
        billCount: merged.bills.length,
      });
    } catch (e: any) {
      console.error("Sync merge error:", e);
      res.status(500).json({ success: false, error: e.message || "Sync failed" });
    }
  });

  // Return authoritative Sri Lanka Standard Time (Asia/Colombo) to calibrate clients
  app.get("/api/server-time", (req, res) => {
    res.json({
      success: true,
      serverTimeUtc: Date.now(),
      ...getSriLankaServerDateTime(),
    });
  });

  // Normalizes any date string (YYYY-MM-DD, YYYY.MM.DD, DD/MM/YYYY, etc.) to clean YYYY-MM-DD
  function normalizeServerDate(dateStr?: string | null): string {
    if (!dateStr) return '';
    const clean = String(dateStr).trim();
    if (clean.includes('T')) return clean.split('T')[0];
    const dmy = clean.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const ymd = clean.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
    if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    return clean;
  }

  // Instant save bill endpoint - immediately persists bill to database and broadcasts
  app.post("/api/sync/save-bill", (req, res) => {
    try {
      const { phone: rawPhone, bill, updatedItems } = req.body || {};
      const cleanedRaw = cleanPhoneNumber(rawPhone);
      const phone = resolveStorePhoneFromAnyIdentifier(cleanedRaw) || getEffectiveDatabasePhone(cleanedRaw);
      const db = readServerDatabase(phone);

      if (!bill || !bill.id) {
        return res.status(400).json({ success: false, error: "Valid bill object required" });
      }

      if (isTestBill(bill)) {
        return res.json({ success: true, phone, billId: bill.id, ignored: true, message: "Test bill dropped" });
      }

      bill.storePhone = phone;
      bill.storeSettings = compactBillStoreSettingsServer(
        {
          ...(db.settings || {}),
          ...(bill.storeSettings || {}),
          phone,
        },
        phone
      );

      // Normalize client date format (supports YYYY-MM-DD, YYYY.MM.DD, DD/MM/YYYY, etc.)
      const slNow = getSriLankaServerDateTime();
      const normDate = normalizeServerDate(bill.date);
      if (normDate && /^\d{4}-\d{2}-\d{2}$/.test(normDate)) {
        bill.date = normDate;
      } else {
        bill.date = slNow.dateStr;
        bill.time = slNow.timeStr;
        bill.createdAt = slNow.isoSL;
      }
      if (!bill.time || typeof bill.time !== 'string') {
        bill.time = slNow.timeStr;
      }
      if (!bill.createdAt) {
        bill.createdAt = `${bill.date}T${bill.time}+05:30`;
      }
      if (typeof bill.totalCost === 'number' && !isNaN(bill.totalCost) && bill.totalCost >= 0) {
        bill.profit = Math.max(0, Math.round((bill.grandTotal - bill.totalCost) * 100) / 100);
      } else {
        bill.profit = Math.max(0, Number(bill.profit || 0));
      }

      // Add bill to db (deduped by ID, placed in chronological descending order)
      const existingBills = Array.isArray(db.bills) ? db.bills : [];
      const alreadySavedBill = existingBills.some((b: any) => b && b.id === bill.id);
      const linkedOrderAlreadyDeducted =
        Array.isArray(db.orders) &&
        db.orders.some((o: any) => o && o.convertedBillId === bill.id && o.stockDeducted === true);
      const filteredBills = existingBills.filter((b: any) => b && b.id !== bill.id);
      db.bills = sortBillsDescendingServer([bill, ...filteredBills]);

      // Remove from deletedBillIds if it was previously marked as deleted
      if (Array.isArray(db.deletedBillIds) && db.deletedBillIds.includes(bill.id)) {
        db.deletedBillIds = db.deletedBillIds.filter((id: string) => id !== bill.id);
      }

      // If credit bill with customer details, ensure customer is registered/updated in database
      if (bill.paymentMethod === 'credit' && bill.customerPhone) {
        const custPhone = cleanPhoneNumber(bill.customerPhone);
        if (custPhone) {
          if (!Array.isArray(db.customers)) db.customers = [];
          const existingCustIdx = db.customers.findIndex((c: any) => cleanPhoneNumber(c.phone) === custPhone);
          const nowStr = new Date().toISOString();
          if (existingCustIdx >= 0) {
            db.customers[existingCustIdx] = {
              ...db.customers[existingCustIdx],
              name: bill.customerName || db.customers[existingCustIdx].name,
              address: bill.customerAddress || db.customers[existingCustIdx].address,
              updatedAt: nowStr,
            };
          } else {
            db.customers.unshift({
              id: 'cust-' + custPhone,
              phone: custPhone,
              name: bill.customerName || 'පාරිභෝගිකයා',
              address: bill.customerAddress || '',
              createdAt: nowStr,
              updatedAt: nowStr,
            });
          }
        }
      }

      // Safely deduct stock ONLY once for items actually sold in a NEW non-online-deducted bill
      // NEVER overwrite sellingPrice, buyingPrice, wholesalePrice, or names with stale client data!
      if (!alreadySavedBill && !linkedOrderAlreadyDeducted && Array.isArray(bill.items) && bill.items.length > 0) {
        const existingMap = new Map<string, any>();
        (Array.isArray(db.items) ? db.items : []).forEach((it: any) => {
          if (it && it.id) existingMap.set(it.id, it);
        });

        bill.items.forEach((ci: any) => {
          const itemKey = ci.item?.id;
          let targetItem = itemKey ? existingMap.get(itemKey) : undefined;
          if (!targetItem && ci.item?.barcode) {
            const bc = String(ci.item.barcode).trim();
            targetItem = Array.from(existingMap.values()).find((it: any) => String(it.barcode).trim() === bc);
          }

          if (targetItem) {
            const qtySold = Number(ci.quantity) || 0;
            const newStock = Math.max(0, Math.round(((Number(targetItem.stockQuantity) || 0) - qtySold) * 1000) / 1000);

            // Deduct batch quantities (FIFO + free stock + auto-promotion roll-over)
            let updatedBatches = targetItem.batches && Array.isArray(targetItem.batches) && targetItem.batches.length > 0
              ? targetItem.batches.map((b: any) => ({ ...b }))
              : undefined;

            let freeDeduction = 0;

            if (updatedBatches && updatedBatches.length > 0) {
              let needed = qtySold;

              const deductFromBatch = (batch: any, req: number) => {
                let rem = req;
                const paid = Math.max(0, Number(batch.quantity) || 0);
                if (paid > 0) {
                  const takePaid = Math.min(rem, paid);
                  batch.quantity = Math.max(0, Math.round((paid - takePaid) * 1000) / 1000);
                  rem = Math.max(0, Math.round((rem - takePaid) * 1000) / 1000);
                }
                if (rem > 0) {
                  const free = Math.max(0, Number(batch.freeQuantity) || 0);
                  if (free > 0) {
                    const takeFree = Math.min(rem, free);
                    batch.freeQuantity = Math.max(0, Math.round((free - takeFree) * 1000) / 1000);
                    freeDeduction = Math.round((freeDeduction + takeFree) * 1000) / 1000;
                    rem = Math.max(0, Math.round((rem - takeFree) * 1000) / 1000);
                  }
                }
                return rem;
              };

              if (ci.batchId) {
                const bIdx = updatedBatches.findIndex((b: any) => b.id === ci.batchId);
                if (bIdx !== -1) {
                  needed = deductFromBatch(updatedBatches[bIdx], needed);
                }
              }

              if (needed > 0) {
                for (let i = 0; i < updatedBatches.length; i++) {
                  needed = deductFromBatch(updatedBatches[i], needed);
                  if (needed <= 0) break;
                }
              }

              // Roll-over: when Old Stock (paid & free) reaches 0, promote New Stock 01 to Old Stock
              while (
                updatedBatches.length > 1 &&
                (Number(updatedBatches[0].quantity) || 0) <= 0 &&
                (Number(updatedBatches[0].freeQuantity) || 0) <= 0
              ) {
                updatedBatches.shift();
              }

              // Re-index batch names (0: පැරණි තොගය, 1: අලුත් තොගය 01, 2: අලුත් තොගය 02...)
              updatedBatches.forEach((b: any, idx: number) => {
                b.batchName = idx === 0 ? 'පැරණි තොගය' : `අලුත් තොගය ${String(idx).padStart(2, '0')}`;
              });

              // Promote item active prices if old batch shifted
              if (updatedBatches[0]) {
                if (updatedBatches[0].sellingPrice > 0) targetItem.sellingPrice = updatedBatches[0].sellingPrice;
                if (updatedBatches[0].buyingPrice !== undefined) targetItem.buyingPrice = updatedBatches[0].buyingPrice;
                if (updatedBatches[0].wholesalePrice) targetItem.wholesalePrice = updatedBatches[0].wholesalePrice;
                if (updatedBatches[0].maxDiscountPercent !== undefined) targetItem.maxDiscountPercent = updatedBatches[0].maxDiscountPercent;
              }
            } else {
              freeDeduction = Number(ci.freeQuantityApplied) || Math.min(qtySold, Math.max(0, Number(targetItem.freeQuantity) || 0));
            }

            const newFree = Math.max(0, (Number(targetItem.freeQuantity) || 0) - freeDeduction);
            const calculatedTotalStock = updatedBatches && updatedBatches.length > 0
              ? Math.round(updatedBatches.reduce((sum: number, b: any) => sum + (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0), 0) * 1000) / 1000
              : newStock;

            existingMap.set(targetItem.id, {
              ...targetItem,
              stockQuantity: calculatedTotalStock,
              freeQuantity: newFree,
              batches: updatedBatches,
              updatedAt: new Date().toISOString(),
            });
          }
        });

        db.items = Array.from(existingMap.values());
      }

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastSSE(phone, {
        type: "bill_created",
        bill,
        updatedItems: Array.isArray(bill.items) ? bill.items : [],
        billCount: db.bills.length,
      });
      broadcastDatabaseUpdate(phone, db);
      if (db?.settings?.enableOnlineStore !== false) {
        broadcastOnlineCatalogUpdate();
      }

      res.json({
        success: true,
        phone,
        billId: bill.id,
        itemCount: Array.isArray(db.items) ? db.items.length : 0,
        billCount: db.bills.length,
      });
    } catch (e: any) {
      console.error("Instant save-bill error:", e);
      res.status(500).json({ success: false, error: e.message || "Save bill failed" });
    }
  });

  // Emergency / multi-device bill recovery endpoint:
  // Forcibly merges a list of bills from any client into the server database,
  // unrecords them from deletedBillIds, saves to disk, and broadcasts in real-time.
  app.post("/api/sync/recover-bills", (req, res) => {
    try {
      const { phone: rawPhone, bills } = req.body || {};
      const phone = cleanPhoneNumber(rawPhone);
      const db = readServerDatabase(phone);

      if (!Array.isArray(bills) || bills.length === 0) {
        return res.status(400).json({ success: false, error: "Non-empty bills array required" });
      }

      const existingBills = Array.isArray(db.bills) ? db.bills : [];
      const billMap = new Map<string, any>();
      existingBills.forEach((b: any) => {
        if (b && b.id) billMap.set(b.id, b);
      });

      const deletedSet = new Set<string>(Array.isArray(db.deletedBillIds) ? db.deletedBillIds : []);
      let newlyAdded = 0;

      bills.forEach((b: any) => {
        if (b && b.id && !isTestBill(b)) {
          const bPhone = cleanPhoneNumber(b.storePhone || b.storeSettings?.phone);
          if (bPhone && getEffectiveDatabasePhone(bPhone) !== getEffectiveDatabasePhone(phone)) return;
          b.storePhone = phone;
          if (b.storeSettings) {
            b.storeSettings.phone = phone;
          }
          if (b.date) {
            b.date = normalizeServerDate(b.date);
          }
          if (!billMap.has(b.id)) {
            newlyAdded++;
          }
          billMap.set(b.id, b);
          deletedSet.delete(b.id);
        }
      });

      db.bills = sortBillsDescendingServer(Array.from(billMap.values()));
      db.deletedBillIds = Array.from(deletedSet);
      db.lastSyncedAt = new Date().toISOString();

      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        phone,
        newlyAdded,
        totalBills: db.bills.length,
      });
    } catch (e: any) {
      console.error("Recover bills error:", e);
      res.status(500).json({ success: false, error: e.message || "Recovery failed" });
    }
  });

  // Instant save item endpoint - immediately persists single item (new or edited) and broadcasts
  app.post("/api/sync/save-item", (req, res) => {
    try {
      const { phone: rawPhone, item } = req.body || {};
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = getEffectiveDatabasePhone(cleaned);
      markStoreHeartbeat(phone);
      const db = readServerDatabase(phone);

      if (!item || (!item.id && !item.barcode)) {
        return res.status(400).json({ success: false, error: "Valid item object required" });
      }

      if (isTestItem(item) || hasLettersInBarcode(item.barcode)) {
        return res.json({ success: true, phone, item, ignored: true, message: "Invalid or test item dropped" });
      }

      // Strict store isolation: reject items explicitly owned by another store, leaked from Sahanya, or with an ID already owned by another store
      if (!isItemBelongingToStoreServer(item, phone)) {
        return res.json({ success: true, phone, item, ignored: true, message: "Item belongs to another store" });
      }
      if (phone !== PRIMARY_STORE_PHONE && stripLeakedSahanyaItems(phone, [item], false).removedCount > 0) {
        return res.json({ success: true, phone, item, ignored: true, message: "Cross-store seeded item dropped" });
      }
      const existingDbIds = new Set<string>(
        (Array.isArray(db.items) ? db.items : []).map((it: any) => String(it?.id || "").trim()).filter(Boolean)
      );
      const itemIdStr = String(item?.id || "").trim();
      if (itemIdStr && !existingDbIds.has(itemIdStr) && getOtherStoresItemIdSet(phone).has(itemIdStr)) {
        return res.json({ success: true, phone, item, ignored: true, message: "Item ID belongs to another store" });
      }

      // Clean concatenated barcodes and normalize numeric fields
      if (item.barcode) {
        item.barcode = sanitizeConcatenatedBarcode(item.barcode);
      }
      const rawImageUrl = typeof item.imageUrl === "string" ? item.imageUrl.trim() : "";
      const wantsRemoveImage = item.imageUrl === null || item.imageUrl === "";
      const normalizedRawImg = rawImageUrl.startsWith("//") ? `https:${rawImageUrl}` : rawImageUrl;
      const validImageUrl =
        normalizedRawImg &&
        !normalizedRawImg.includes("sahanya_logo") &&
        /^(https?:\/\/|data:image\/|\/)/i.test(normalizedRawImg)
          ? normalizedRawImg
          : undefined;

      const normalizedItem: any = {
        ...item,
        storePhone: phone,
        buyingPrice: Number(item.buyingPrice) || 0,
        sellingPrice: Number(item.sellingPrice) || 0,
        stockQuantity: Number(item.stockQuantity) || 0,
        minStockAlert: Number(item.minStockAlert) || 5,
        updatedAt: new Date().toISOString(),
      };
      if (wantsRemoveImage) {
        delete normalizedItem.imageUrl;
      } else if (validImageUrl) {
        normalizedItem.imageUrl = validImageUrl;
      } else {
        delete normalizedItem.imageUrl;
      }

      // Ensure added/updated item is un-deleted from db.deletedItemIds
      const itemBcLower = (normalizedItem.barcode || "").trim().toLowerCase();
      if (Array.isArray(db.deletedItemIds)) {
        db.deletedItemIds = db.deletedItemIds.filter((dId: string) => {
          if (normalizedItem.id && dId === normalizedItem.id) return false;
          if (itemBcLower && (dId === itemBcLower || dId === `bc:${itemBcLower}`)) return false;
          return true;
        });
      }

      const items = Array.isArray(db.items) ? db.items : [];
      let found = false;

      const updatedItems = items.map((it: any) => {
        const itBarcode = (it.barcode || "").trim().toLowerCase();
        if ((normalizedItem.id && it.id === normalizedItem.id) || (itemBcLower && itBarcode && itemBcLower === itBarcode)) {
          found = true;
          const merged: any = {
            ...it,
            ...normalizedItem,
          };
          if (wantsRemoveImage) {
            delete merged.imageUrl;
          }
          return merged;
        }
        return it;
      });

      if (!found) {
        updatedItems.unshift(normalizedItem);
      }

      db.items = updatedItems;
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);
      if (db?.settings?.enableOnlineStore !== false) {
        broadcastOnlineCatalogUpdate();
      }

      res.json({
        success: true,
        phone,
        item: normalizedItem,
        totalItems: db.items.length,
      });
    } catch (e: any) {
      console.error("Instant save-item error:", e);
      res.status(500).json({ success: false, error: e.message || "Save item failed" });
    }
  });

  // Batch save item images endpoint - syncs Model 2 product images to server DB & Online Stores in one request
  app.post("/api/sync/save-item-images", (req, res) => {
    try {
      const { phone: rawPhone, images } = req.body || {};
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      if (!Array.isArray(images) || images.length === 0) {
        return res.json({ success: true, phone: cleaned, updatedCount: 0 });
      }
      const phone = getEffectiveDatabasePhone(cleaned);
      markStoreHeartbeat(phone);
      const db = readServerDatabase(phone);
      const items = Array.isArray(db.items) ? db.items : [];
      if (items.length === 0) {
        return res.json({ success: true, phone, updatedCount: 0 });
      }

      const byId = new Map<string, string | null>();
      const byBarcode = new Map<string, string | null>();
      for (const entry of images.slice(0, 1000)) {
        if (!entry || typeof entry !== "object") continue;
        const rawUrl = entry.imageUrl;
        let sanitized: string | null | undefined;
        if (rawUrl === null || rawUrl === "") {
          sanitized = null;
        } else if (typeof rawUrl === "string") {
          const trimmed = rawUrl.trim();
          const norm = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
          if (norm && !norm.includes("sahanya_logo") && /^(https?:\/\/|data:image\/|\/)/i.test(norm)) {
            sanitized = norm;
          }
        }
        if (sanitized === undefined) continue;
        const idKey = String(entry.id || "").trim();
        const bcKey = String(entry.barcode || "").trim().toLowerCase();
        if (idKey) byId.set(idKey, sanitized);
        if (bcKey) byBarcode.set(bcKey, sanitized);
      }

      let updatedCount = 0;
      const nowIso = new Date().toISOString();
      const updatedItems = items.map((it: any) => {
        if (!it || !isItemBelongingToStoreServer(it, phone)) return it;
        const idKey = String(it.id || "").trim();
        const bcKey = String(it.barcode || "").trim().toLowerCase();
        const hasId = idKey && byId.has(idKey);
        const hasBc = bcKey && byBarcode.has(bcKey);
        if (!hasId && !hasBc) return it;
        const nextUrl = hasId ? byId.get(idKey) : byBarcode.get(bcKey);
        const currentUrl = typeof it.imageUrl === "string" && it.imageUrl.trim() ? it.imageUrl.trim() : null;
        if (nextUrl === currentUrl) return it;
        updatedCount += 1;
        const copy: any = { ...it, storePhone: phone, updatedAt: nowIso };
        if (nextUrl) copy.imageUrl = nextUrl;
        else delete copy.imageUrl;
        return copy;
      });

      if (updatedCount > 0) {
        db.items = updatedItems;
        db.lastSyncedAt = nowIso;
        writeServerDatabase(db, phone);
        broadcastDatabaseUpdate(phone, db);
        if (db?.settings?.enableOnlineStore !== false) {
          broadcastOnlineCatalogUpdate();
        }
      }

      res.json({ success: true, phone, updatedCount });
    } catch (e: any) {
      console.error("Batch save-item-images error:", e);
      res.status(500).json({ success: false, error: e.message || "Batch save item images failed" });
    }
  });

  // Instant save all items endpoint - immediately persists inventory array and broadcasts
  app.post("/api/sync/save-all-items", (req, res) => {
    try {
      const { phone: rawPhone, items } = req.body || {};
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = getEffectiveDatabasePhone(cleaned);
      markStoreHeartbeat(phone);
      const db = readServerDatabase(phone);

      if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, error: "Items array required" });
      }

      // Strict store isolation: filter invalid, foreign-store, foreign-ID, and leaked Sahanya items, and stamp storePhone
      const existingDbIds = new Set<string>(
        (Array.isArray(db.items) ? db.items : []).map((it: any) => String(it?.id || "").trim()).filter(Boolean)
      );
      const foreignOwnedIds = getOtherStoresItemIdSet(phone);
      const preFiltered = items.filter((it: any) => {
        if (hasLettersInBarcode(it?.barcode) || !isItemBelongingToStoreServer(it, phone)) return false;
        const idStr = String(it?.id || "").trim();
        if (idStr && !existingDbIds.has(idStr) && foreignOwnedIds.has(idStr)) return false;
        return true;
      });
      const isolatedItems =
        phone !== PRIMARY_STORE_PHONE
          ? stripLeakedSahanyaItems(phone, preFiltered, false).items
          : preFiltered;
      const cleanItems = isolatedItems.map((it: any) => ({ ...it, storePhone: phone }));

      // Ensure restored/saved accepted items are un-deleted from db.deletedItemIds
      if (Array.isArray(db.deletedItemIds)) {
        const itemIdsAndBarcodes = new Set<string>();
        cleanItems.forEach((it: any) => {
          if (it.id) itemIdsAndBarcodes.add(it.id);
          const bc = (it.barcode || '').trim().toLowerCase();
          if (bc) {
            itemIdsAndBarcodes.add(bc);
            itemIdsAndBarcodes.add(`bc:${bc}`);
          }
        });
        db.deletedItemIds = db.deletedItemIds.filter((dId: string) => !itemIdsAndBarcodes.has(dId));
      }

      db.items = cleanItems;
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);
      if (db?.settings?.enableOnlineStore !== false) {
        broadcastOnlineCatalogUpdate();
      }

      res.json({
        success: true,
        phone,
        totalItems: db.items.length,
      });
    } catch (e: any) {
      console.error("Instant save-all-items error:", e);
      res.status(500).json({ success: false, error: e.message || "Save items failed" });
    }
  });

  // Purge any items where barcode has letters instead of digits
  app.post("/api/sync/purge-letter-barcodes", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const phone = cleanPhoneNumber(rawPhone);
      const db = readServerDatabase(phone);
      const invalid = (db.items || []).filter((it: any) => hasLettersInBarcode(it?.barcode));
      if (invalid.length > 0) {
        db.items = (db.items || []).filter((it: any) => !hasLettersInBarcode(it?.barcode));
        if (!Array.isArray(db.deletedItemIds)) db.deletedItemIds = [];
        invalid.forEach((inv: any) => {
          if (inv.id) db.deletedItemIds.push(inv.id);
          const bc = (inv.barcode || '').trim().toLowerCase();
          if (bc) db.deletedItemIds.push(bc);
        });
        db.lastSyncedAt = new Date().toISOString();
        writeServerDatabase(db, phone);
        broadcastDatabaseUpdate(phone, db);
      }
      res.json({
        success: true,
        purgedCount: invalid.length,
        remainingCount: (db.items || []).length,
      });
    } catch (e: any) {
      console.error("Purge letter barcodes error:", e);
      res.status(500).json({ success: false, error: e.message || "Purge failed" });
    }
  });

  // Instant save customers endpoint - immediately persists customers list and broadcasts
  app.post("/api/sync/save-customers", (req, res) => {
    try {
      const { phone: rawPhone, customers } = req.body || {};
      const phone = cleanPhoneNumber(rawPhone);
      const db = readServerDatabase(phone);

      if (!Array.isArray(customers)) {
        return res.status(400).json({ success: false, error: "Customers array required" });
      }

      const custMap = new Map<string, any>();
      (Array.isArray(db.customers) ? db.customers : []).forEach((c: any) => {
        const key = c.phone || c.id;
        if (key) custMap.set(key, c);
      });
      customers.forEach((c: any) => {
        const key = c.phone || c.id;
        if (key) custMap.set(key, { ...custMap.get(key), ...c });
      });

      db.customers = Array.from(custMap.values());
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        phone,
        customerCount: db.customers.length,
      });
    } catch (e: any) {
      console.error("Save customers error:", e);
      res.status(500).json({ success: false, error: e.message || "Save customers failed" });
    }
  });

  // Instant save settlements endpoint - persists debt settlement & updated bills and broadcasts
  app.post("/api/sync/save-settlement", (req, res) => {
    try {
      const { phone: rawPhone, settlement, updatedBills } = req.body || {};
      const phone = cleanPhoneNumber(rawPhone);
      const db = readServerDatabase(phone);

      if (!settlement || !settlement.id) {
        return res.status(400).json({ success: false, error: "Valid settlement object required" });
      }

      if (!Array.isArray(db.settlements)) db.settlements = [];
      const filteredSets = db.settlements.filter((s: any) => s && s.id !== settlement.id);
      db.settlements = [settlement, ...filteredSets];

      if (Array.isArray(updatedBills) && updatedBills.length > 0) {
        const billMap = new Map<string, any>();
        (Array.isArray(db.bills) ? db.bills : []).forEach((b: any) => {
          if (b && b.id) billMap.set(b.id, b);
        });
        updatedBills.forEach((b: any) => {
          if (b && b.id) billMap.set(b.id, b);
        });
        db.bills = Array.from(billMap.values());
      }

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        phone,
        settlementCount: db.settlements.length,
      });
    } catch (e: any) {
      console.error("Save settlement error:", e);
      res.status(500).json({ success: false, error: e.message || "Save settlement failed" });
    }
  });

  // Instant save suppliers endpoint (තොග සපයන ආයතන)
  app.post("/api/sync/save-suppliers", (req, res) => {
    try {
      const { phone: rawPhone, suppliers } = req.body || {};
      const phone = cleanPhoneNumber(rawPhone);
      const db = readServerDatabase(phone);

      if (!Array.isArray(suppliers)) {
        return res.status(400).json({ success: false, error: "Suppliers array required" });
      }

      db.suppliers = suppliers;
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        phone,
        supplierCount: db.suppliers.length,
      });
    } catch (e: any) {
      console.error("Save suppliers error:", e);
      res.status(500).json({ success: false, error: e.message || "Save suppliers failed" });
    }
  });

  // Delete supplier endpoint
  app.post("/api/sync/delete-supplier", (req, res) => {
    try {
      const { phone: rawPhone, id } = req.body || {};
      const phone = cleanPhoneNumber(rawPhone);
      const db = readServerDatabase(phone);

      if (!id) {
        return res.status(400).json({ success: false, error: "Supplier ID required" });
      }

      db.suppliers = (Array.isArray(db.suppliers) ? db.suppliers : []).filter((s: any) => s && s.id !== id);
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        phone,
        supplierCount: db.suppliers.length,
      });
    } catch (e: any) {
      console.error("Delete supplier error:", e);
      res.status(500).json({ success: false, error: e.message || "Delete supplier failed" });
    }
  });

  // Verify or inspect database for a given phone number
  app.post("/api/sync/verify-phone", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const phone = cleanPhoneNumber(rawPhone);
      const targetFile = getDatabaseFilePath(phone);
      const exists = fs.existsSync(targetFile);
      const db = readServerDatabase(phone);
      res.json({
        success: true,
        phone,
        exists,
        itemCount: Array.isArray(db.items) ? db.items.length : 0,
        billCount: Array.isArray(db.bills) ? db.bills.length : 0,
        storeName: db.settings?.storeNameSinhala || db.settings?.storeName || "",
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Check phone authentication status (whether password is set)
  app.all("/api/sync/check-phone-auth", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const phone = cleanPhoneNumber(rawPhone);
      const targetFile = getDatabaseFilePath(phone);
      const exists = fs.existsSync(targetFile);
      const db = readServerDatabase(phone);
      const pwd = db.settings?.storePassword || db.settings?.adminPin;
      // Primary store (0777535270) has its own setup; other phones require custom password
      const isPrimary = phone === PRIMARY_STORE_PHONE;
      const hasPassword = isPrimary ? true : Boolean(pwd && String(pwd).trim().length > 0);
      res.json({
        success: true,
        phone,
        exists,
        hasPassword,
        storeName: db.settings?.storeNameSinhala || db.settings?.storeName || "",
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Set or update store login password and/or username (STRICTLY authorized: Master All-Stores Card OR Store Info only)
  app.post("/api/sync/set-phone-password", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone;
      const password = String(req.body?.password || "").trim();
      const rawLoginUsername = String(req.body?.loginUsername || req.body?.username || "").trim();
      const rawOwnerName = String(req.body?.ownerName || rawLoginUsername || "").trim();
      const rawStoreName = String(req.body?.storeName || "").trim();
      const authScope = String(req.body?.authScope || "").trim();
      const masterPin = String(req.body?.masterPin || "").trim();
      const currentPassword = String(req.body?.currentPassword || "").trim();
      const rawAuthHeader = String(req.headers.authorization || req.body?.authToken || "").trim();
      let phone = getEffectiveDatabasePhone(rawPhone);

      // Allow recovery by displayPhone if mapped to a virtual 88xxxxxxxx storePhone
      if (phone && !fs.existsSync(getDatabaseFilePath(phone)) && !dbCacheByPhone.has(phone)) {
        const regList = readAccountsRegistry();
        const byDisp = regList.find(
          (r) => cleanPhoneNumber(r.storePhone) === phone || cleanPhoneNumber(r.displayPhone) === phone
        );
        if (byDisp?.storePhone) {
          phone = getEffectiveDatabasePhone(byDisp.storePhone);
        }
      }

      if (!phone || (!password && !rawLoginUsername && !rawOwnerName)) {
        return res.status(400).json({ success: false, error: "Phone and password or username are required" });
      }
      if (phone === SHARED_STORE_PHONE) {
        return res.status(403).json({
          success: false,
          error: "Developer Master App ගිණුමේ මුරපදය වෙනස් කළ නොහැක.",
        });
      }

      const db = readServerDatabase(phone);
      const tokenCheck = verifyCredentialAuthToken(rawAuthHeader);
      const isAuthorizedMasterToken = Boolean(tokenCheck.valid && tokenCheck.role === "master");
      const isAuthorizedStoreToken = Boolean(
        tokenCheck.valid &&
          tokenCheck.role === "store" &&
          tokenCheck.phone === phone &&
          authScope === "store_settings"
      );
      const isAuthorizedMasterPin = Boolean(
        masterPin &&
          authScope === "master_directory" &&
          (masterPin === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
            BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(masterPin))
      );

      let isAuthorizedCurrentPwd = false;
      if (currentPassword && authScope === "store_settings") {
        const existingPwd = String(
          db?.settings?.passwordHash || db?.settings?.storePassword || db?.settings?.adminPin || ""
        ).trim();
        const isPrimary = phone === PRIMARY_STORE_PHONE;
        const isPrimaryCustom = Boolean(db?.settings?.passwordCustomChanged);
        if (currentPassword === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE) {
          isAuthorizedCurrentPwd = true;
        } else if (existingPwd) {
          isAuthorizedCurrentPwd =
            verifyPasswordServer(currentPassword, existingPwd) ||
            (!existingPwd.startsWith("enc_") && currentPassword === existingPwd);
        } else if (
          (isPrimary && !isPrimaryCustom && currentPassword === "pradeepn") ||
          (!existingPwd &&
            currentPassword !== "pradeepn" &&
            (currentPassword === "8888" || currentPassword === "7777" || currentPassword === phone))
        ) {
          isAuthorizedCurrentPwd = true;
        }
      }

      if (!isAuthorizedMasterToken && !isAuthorizedStoreToken && !isAuthorizedMasterPin && !isAuthorizedCurrentPwd) {
        return res.status(403).json({
          success: false,
          error:
            "අවසර නැත: Username හෝ Password වෙනස් කළ හැක්කේ පරිශීලකයාට ආයතන තොරතුරු තුළින් හෝ Admin හට සියලු දුරකථන කාඩ්පතින් පමණි.",
        });
      }

      if (password && password.startsWith("enc_")) {
        return res.status(400).json({
          success: false,
          error: "වලංගු නොවන මුරපද ආකෘතියකි. කරුණාකර සාමාන්‍ය මුරපදයක් ඇතුළත් කරන්න.",
        });
      }
      if (password && password.length < 4) {
        return res.status(400).json({
          success: false,
          error: "නව මුරපදය අවම වශයෙන් අක්ෂර 4 ක්වත් විය යුතුය.",
        });
      }
      if (password && password === "pradeepn" && phone !== PRIMARY_STORE_PHONE) {
        return res.status(400).json({
          success: false,
          error: "කරුණාකර වෙනත් ආරක්ෂිත මුරපදයක් තෝරන්න.",
        });
      }

      const updatedAtIso = new Date().toISOString();
      const nextSettings: any = {
        ...(db.settings || {}),
        phone,
      };

      let hashedPassword = String(db.settings?.passwordHash || db.settings?.storePassword || "").trim();
      if (password) {
        hashedPassword = hashPasswordServer(password);
        const vaultedPassword = encryptForMasterVault(password);
        nextSettings.storePassword = hashedPassword;
        nextSettings.adminPin = hashedPassword;
        nextSettings.passwordHash = hashedPassword;
        if (vaultedPassword) nextSettings.masterReadablePasswordEnc = vaultedPassword;
        nextSettings.passwordUpdatedAt = updatedAtIso;
        nextSettings.passwordCustomChanged = true;
      }

      const safeUsername = rawLoginUsername && !isForeignBrandingForStore(phone, rawLoginUsername) ? rawLoginUsername : "";
      const safeOwner = rawOwnerName && !isForeignBrandingForStore(phone, rawOwnerName) ? rawOwnerName : safeUsername;
      if (safeUsername) {
        nextSettings.loginUsername = safeUsername;
        nextSettings.ownerName = safeOwner || safeUsername;
        nextSettings.usernameUpdatedAt = updatedAtIso;
      }
      if (rawStoreName && !isForeignBrandingForStore(phone, rawStoreName) && !isGenericPlaceholderNameServer(rawStoreName)) {
        if (!nextSettings.storeName || nextSettings.storeName === "මගේ වෙළඳසැල") {
          nextSettings.storeName = rawStoreName;
        }
        if (!nextSettings.storeNameSinhala || nextSettings.storeNameSinhala === "මගේ වෙළඳසැල") {
          nextSettings.storeNameSinhala = rawStoreName;
        }
      }

      db.settings = nextSettings;
      db.lastSyncedAt = updatedAtIso;
      writeServerDatabase(db, phone, true);
      upsertAccountsRegistryFromSettings(phone, db.settings);
      const updatedReg = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === phone);
      const canonicalUsername = resolveCanonicalStoreUsername(phone, db.settings, updatedReg);

      const issuedRefreshRole = isAuthorizedMasterToken || isAuthorizedMasterPin ? "master" : "store";
      const refreshedToken = issueCredentialAuthToken(
        issuedRefreshRole === "master" ? SHARED_STORE_PHONE : phone,
        issuedRefreshRole
      );

      broadcastDatabaseUpdate(phone, db);
      res.json({
        success: true,
        phone,
        username: canonicalUsername,
        credentialAuthToken: refreshedToken,
        ...(hashedPassword ? { passwordHash: hashedPassword } : {}),
        passwordUpdatedAt: db.settings.passwordUpdatedAt || updatedAtIso,
        message: "Credentials updated successfully",
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Delete a single bill or clear all bills for a store (with stock restoration)
  app.post("/api/sync/delete-bill", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const cleanedDelPhone = cleanPhoneNumber(rawPhone);
      const phone = resolveStorePhoneFromAnyIdentifier(cleanedDelPhone) || getEffectiveDatabasePhone(cleanedDelPhone);
      const billId = req.body?.billId;
      const clearAll = req.body?.clearAll === true;

      const db = readServerDatabase(phone);
      if (!Array.isArray(db.deletedBillIds)) {
        db.deletedBillIds = [];
      }
      if (!Array.isArray(db.deletedBills)) {
        db.deletedBills = [];
      }

      if (clearAll) {
        // Clear all bills
        const currentBills = Array.isArray(db.bills) ? db.bills : [];
        currentBills.forEach((b: any) => {
          if (b && b.id) {
            if (!db.deletedBillIds.includes(b.id)) {
              db.deletedBillIds.push(b.id);
            }
            if (!db.deletedBills.some((dbb: any) => dbb && dbb.id === b.id)) {
              db.deletedBills.unshift({
                ...b,
                deletedAt: new Date().toISOString(),
                deletedReason: "cleared_all",
                stockRestored: false,
              });
            }
          }
        });
        db.bills = [];
      } else if (billId) {
        const deletingBill = (Array.isArray(db.bills) ? db.bills : []).find((b: any) => b && b.id === billId);

        // Safely restore stock ONLY for items in the deleting bill without replacing other items or prices
        if (deletingBill && Array.isArray(deletingBill.items) && req.body?.restoreStock !== false) {
          const dbItems = Array.isArray(db.items) ? db.items : [];
          db.items = dbItems.map((invItem: any) => {
            const match = deletingBill.items.find(
              (ci: any) => ci.item?.id === invItem.id || (ci.item?.barcode && ci.item?.barcode === invItem.barcode)
            );
            if (match) {
              const qtyToRestore = Number(match.quantity) || 0;
              let updatedBatches = invItem.batches ? [...invItem.batches] : undefined;
              if (updatedBatches && updatedBatches.length > 0) {
                if (match.batchId) {
                  const bIdx = updatedBatches.findIndex((b: any) => b.id === match.batchId);
                  if (bIdx !== -1) {
                    updatedBatches[bIdx] = {
                      ...updatedBatches[bIdx],
                      quantity: Math.max(0, Math.round(((Number(updatedBatches[bIdx].quantity) || 0) + qtyToRestore) * 100) / 100),
                    };
                  } else {
                    updatedBatches[0] = {
                      ...updatedBatches[0],
                      quantity: Math.max(0, Math.round(((Number(updatedBatches[0].quantity) || 0) + qtyToRestore) * 100) / 100),
                    };
                  }
                } else {
                  updatedBatches[0] = {
                    ...updatedBatches[0],
                    quantity: Math.max(0, Math.round(((Number(updatedBatches[0].quantity) || 0) + qtyToRestore) * 100) / 100),
                  };
                }
              }
              return {
                ...invItem,
                stockQuantity: Number(((Number(invItem.stockQuantity) || 0) + qtyToRestore).toFixed(3)),
                batches: updatedBatches,
                updatedAt: new Date().toISOString(),
              };
            }
            return invItem;
          });
        }

        if (deletingBill) {
          if (!db.deletedBills.some((dbb: any) => dbb && dbb.id === deletingBill.id)) {
            db.deletedBills.unshift({
              ...deletingBill,
              deletedAt: new Date().toISOString(),
              deletedReason: "manual_delete",
              stockRestored: req.body?.restoreStock !== false,
            });
          }
        }

        db.bills = (Array.isArray(db.bills) ? db.bills : []).filter((b: any) => b && b.id !== billId);
        if (!db.deletedBillIds.includes(billId)) {
          db.deletedBillIds.push(billId);
        }
      }

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastSSE(phone, {
        type: "bill_deleted",
        billId,
        clearAll,
        billCount: Array.isArray(db.bills) ? db.bills.length : 0,
      });
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        phone,
        billCount: Array.isArray(db.bills) ? db.bills.length : 0,
        deletedBillCount: Array.isArray(db.deletedBills) ? db.deletedBills.length : 0,
        itemCount: Array.isArray(db.items) ? db.items.length : 0,
        message: clearAll ? "All bills cleared" : "Bill deleted and stock restored successfully",
      });
    } catch (e: any) {
      console.error("Delete bill error:", e);
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Restore a deleted bill back into active sales bills
  // User requirement: "Iwathkala billpath wenama penwanna ema bill awashanam yali wikunum bill walata ekathu karanna hadanna"
  app.post("/api/sync/restore-bill", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const phone = cleanPhoneNumber(rawPhone);
      const billId = req.body?.billId;
      const restoreAll = req.body?.restoreAll === true || billId === 'all';
      const deductStock = req.body?.deductStock !== false;

      const db = readServerDatabase(phone);
      if (!Array.isArray(db.deletedBills)) db.deletedBills = [];
      if (!Array.isArray(db.deletedBillIds)) db.deletedBillIds = [];
      if (!Array.isArray(db.bills)) db.bills = [];

      let restoredCount = 0;
      let restoredBills: any[] = [];

      if (restoreAll) {
        db.deletedBills.forEach((b: any) => {
          if (b && b.id) {
            db.deletedBillIds = db.deletedBillIds.filter((id: string) => id !== b.id);
            const sanitized = {
              ...b,
              storePhone: phone,
              profit: Math.max(0, (Number(b.grandTotal || 0) - Number(b.totalCost || 0))),
            };
            delete sanitized.deletedAt;
            delete sanitized.deletedReason;
            delete sanitized.stockRestored;

            if (!db.bills.some((cb: any) => cb.id === b.id)) {
              db.bills.unshift(sanitized);
            }
            restoredCount++;
            restoredBills.push(sanitized);
          }
        });
        db.deletedBills = [];
      } else if (billId) {
        const found = db.deletedBills.find((b: any) => b && b.id === billId);
        if (found) {
          db.deletedBills = db.deletedBills.filter((b: any) => b.id !== billId);
          db.deletedBillIds = db.deletedBillIds.filter((id: string) => id !== billId);

          const sanitized = {
            ...found,
            storePhone: phone,
            profit: Math.max(0, (Number(found.grandTotal || 0) - Number(found.totalCost || 0))),
          };
          delete sanitized.deletedAt;
          delete sanitized.deletedReason;
          delete sanitized.stockRestored;

          // Optionally deduct stock if requested
          if (deductStock && Array.isArray(sanitized.items) && sanitized.items.length > 0) {
            const dbItems = Array.isArray(db.items) ? db.items : [];
            db.items = dbItems.map((invItem: any) => {
              const match = sanitized.items.find(
                (ci: any) => ci.item?.id === invItem.id || (ci.item?.barcode && ci.item?.barcode === invItem.barcode)
              );
              if (match) {
                const qtyToDeduct = Number(match.quantity) || 0;
                return {
                  ...invItem,
                  stockQuantity: Math.max(0, Number(((Number(invItem.stockQuantity) || 0) - qtyToDeduct).toFixed(3))),
                  updatedAt: new Date().toISOString(),
                };
              }
              return invItem;
            });
          }

          if (!db.bills.some((cb: any) => cb.id === sanitized.id)) {
            db.bills.unshift(sanitized);
          }
          restoredCount = 1;
          restoredBills.push(sanitized);
        }
      }

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastSSE(phone, {
        type: "bill_restored",
        billId,
        restoreAll,
        restoredBills,
        billCount: db.bills.length,
      });
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        restoredCount,
        restoredBills,
        billCount: db.bills.length,
        deletedBillCount: db.deletedBills.length,
        message: `${restoredCount} bill(s) restored successfully`,
      });
    } catch (e: any) {
      console.error("Restore bill error:", e);
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Permanently delete a bill from the trash / archive
  app.post("/api/sync/permanent-delete-bill", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const phone = cleanPhoneNumber(rawPhone);
      const billId = req.body?.billId;
      const clearAll = req.body?.clearAll === true || billId === 'all';

      const db = readServerDatabase(phone);
      if (!Array.isArray(db.deletedBills)) db.deletedBills = [];
      if (!Array.isArray(db.deletedBillIds)) db.deletedBillIds = [];

      if (clearAll) {
        db.deletedBills.forEach((b: any) => {
          if (b && b.id && !db.deletedBillIds.includes(b.id)) {
            db.deletedBillIds.push(b.id);
          }
        });
        db.deletedBills = [];
      } else if (billId) {
        db.deletedBills = db.deletedBills.filter((b: any) => b && b.id !== billId);
        if (!db.deletedBillIds.includes(billId)) {
          db.deletedBillIds.push(billId);
        }
      }

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);

      res.json({
        success: true,
        deletedBillCount: db.deletedBills.length,
        message: "Bill(s) permanently removed from trash",
      });
    } catch (e: any) {
      console.error("Permanent delete bill error:", e);
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Permanently delete an item/stock across all devices
  app.post("/api/sync/delete-item", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone || req.query.store;
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = getEffectiveDatabasePhone(cleaned);
      const itemId = req.body?.itemId;
      const barcode = req.body?.barcode ? String(req.body.barcode).trim().toLowerCase() : undefined;

      const db = readServerDatabase(phone);
      if (!Array.isArray(db.deletedItemIds)) {
        db.deletedItemIds = [];
      }

      if (itemId && !db.deletedItemIds.includes(itemId)) {
        db.deletedItemIds.push(itemId);
      }
      if (barcode) {
        if (!db.deletedItemIds.includes(barcode)) db.deletedItemIds.push(barcode);
        if (!db.deletedItemIds.includes(`bc:${barcode}`)) db.deletedItemIds.push(`bc:${barcode}`);
      }

      // Remove from db.items
      db.items = (Array.isArray(db.items) ? db.items : []).filter((item: any) => {
        if (itemId && item.id === itemId) return false;
        if (barcode && (item.barcode || "").trim().toLowerCase() === barcode) return false;
        return true;
      });

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      broadcastDatabaseUpdate(phone, db);
      if (db?.settings?.enableOnlineStore !== false) {
        broadcastOnlineCatalogUpdate();
      }

      res.json({
        success: true,
        phone,
        itemCount: db.items.length,
        message: "Item deleted successfully across all devices",
      });
    } catch (e: any) {
      console.error("Delete item error:", e);
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Register a brand-new isolated store account under the user's own name (never alters existing stores)
  app.post("/api/sync/register-store", (req, res) => {
    try {
      const rawOwnerName = String(req.body?.ownerName || req.body?.name || "").trim();
      const rawStoreName = String(req.body?.storeName || rawOwnerName || "").trim();
      const rawPhone = String(req.body?.phone || "").trim();
      const rawAddress = String(req.body?.address || "").trim();
      const rawLogoUrl = String(req.body?.logoUrl || "").trim();
      const safeLogoUrl = rawLogoUrl.startsWith("data:image/") && rawLogoUrl.length <= 500000 ? rawLogoUrl : "";
      const password = String(req.body?.password || "").trim();
      const preferredStoreId = cleanPhoneNumber(req.body?.preferredStoreId);
      const enableOnlineStore = req.body?.enableOnlineStore !== false;
      const onlineStoreUpdatedAt = enableOnlineStore
        ? String(req.body?.onlineStoreUpdatedAt || new Date().toISOString())
        : undefined;

      if (!rawStoreName || rawStoreName.length < 2) {
        return res.status(400).json({
          success: false,
          error: "කරුණාකර ඔබේ නම හෝ වෙළඳසැලේ නම ඇතුළත් කරන්න.",
        });
      }

      if (!password || password.length < 4 || password.startsWith("enc_")) {
        return res.status(400).json({
          success: false,
          error: "කරුණාකර අවම වශයෙන් අක්ෂර 4 ක මුරපදයක් ඇතුළත් කරන්න.",
        });
      }

      if (password === "pradeepn") {
        return res.status(400).json({
          success: false,
          error: "කරුණාකර වෙනත් ආරක්ෂිත මුරපදයක් තෝරන්න.",
        });
      }

      const cleanEnteredPhone = cleanPhoneNumber(rawPhone);
      if (rawPhone && cleanEnteredPhone.length < 9) {
        return res.status(400).json({
          success: false,
          error: "කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න (හෝ හිස්ව තබන්න).",
        });
      }

      if (cleanEnteredPhone === SHARED_STORE_PHONE || cleanEnteredPhone === PRIMARY_STORE_PHONE) {
        return res.status(409).json({
          success: false,
          alreadyExists: true,
          error: `මෙම දුරකථන අංකය (${cleanEnteredPhone}) දැනටමත් ලියාපදිංචි වී ඇත! කරුණාකර 'පිවිසෙන්න (Login)' භාවිතා කරන්න.`,
        });
      }

      if (isMasterBrandingName(rawStoreName) || isMasterBrandingName(rawOwnerName) || isSahanyaBrandingName(rawStoreName)) {
        return res.status(400).json({
          success: false,
          error: "කරුණාකර ඔබේම ආයතනයේ නම ඇතුළත් කරන්න.",
        });
      }

      // Strictly protect existing registered stores (only allow upgrading an auto-created empty placeholder)
      if (cleanEnteredPhone && isStorePhoneAlreadyRegistered(cleanEnteredPhone)) {
        const existingDb = fs.existsSync(getDatabaseFilePath(cleanEnteredPhone))
          ? readServerDatabase(cleanEnteredPhone)
          : null;
        const isOnlyEmptyPlaceholder =
          existingDb &&
          !existingDb.settings?.passwordHash &&
          !existingDb.settings?.storePassword &&
          !existingDb.settings?.ownerName &&
          !existingDb.settings?.loginUsername &&
          (!existingDb.items || existingDb.items.length === 0) &&
          (!existingDb.bills || existingDb.bills.length === 0) &&
          !readAccountsRegistry().some((r) => cleanPhoneNumber(r.storePhone) === cleanEnteredPhone);
        if (!isOnlyEmptyPlaceholder) {
          return res.status(409).json({
            success: false,
            alreadyExists: true,
            error: `මෙම දුරකථන අංකය (${cleanEnteredPhone}) දැනටමත් ලියාපදිංචි වී ඇත! කරුණාකර 'පිවිසෙන්න (Login)' භාවිතා කරන්න.`,
          });
        }
      }

      const lowerOwner = rawOwnerName.toLowerCase();
      const lowerStore = rawStoreName.toLowerCase();
      const existingByName = findStorePhoneByUsername(lowerOwner) || findStorePhoneByUsername(lowerStore);
      if (existingByName && (!cleanEnteredPhone || existingByName !== cleanEnteredPhone)) {
        // Allow duplicate display store names if they provided a brand-new unique phone number,
        // ONLY block duplicate username-only registration when no phone was given
        if (!cleanEnteredPhone) {
          return res.status(409).json({
            success: false,
            alreadyExists: true,
            error: `"${rawStoreName}" නමින් දැනටමත් ගිණුමක් ඇත. කරුණාකර ඔබගේ දුරකථන අංකය ඇතුළත් කරන්න හෝ වෙනත් නමක් යොදන්න.`,
          });
        }
      }

      let assignedStorePhone = cleanEnteredPhone;
      if (!assignedStorePhone) {
        if (preferredStoreId && !isStorePhoneAlreadyRegistered(preferredStoreId)) {
          assignedStorePhone = preferredStoreId;
        } else {
          assignedStorePhone = generateUniqueVirtualStorePhone();
        }
      }

      const hashedPassword = hashPasswordServer(password);
      const vaultedPassword = encryptForMasterVault(password);
      const nowIso = new Date().toISOString();
      const newSettings = {
        storeName: rawStoreName,
        storeNameSinhala: rawStoreName,
        tagline: "",
        address: rawAddress,
        city: "",
        phone: assignedStorePhone,
        displayPhone: cleanEnteredPhone || "",
        whatsapp: cleanEnteredPhone || "",
        logoUrl: safeLogoUrl,
        receiptFooter: "ඔබගේ පැමිණීමට ස්තූතියි! නැවත එන්න.",
        currencySymbol: "Rs.",
        printerWidth: "80mm",
        taxRate: 0,
        defaultDiscount: 0,
        cashierName: rawOwnerName || rawStoreName,
        ownerName: rawOwnerName || rawStoreName,
        loginUsername: rawOwnerName || rawStoreName,
        storePassword: hashedPassword,
        adminPin: hashedPassword,
        passwordHash: hashedPassword,
        ...(vaultedPassword ? { masterReadablePasswordEnc: vaultedPassword } : {}),
        passwordUpdatedAt: nowIso,
        passwordCustomChanged: true,
        usernameUpdatedAt: nowIso,
        enableOnlineStore,
        ...(onlineStoreUpdatedAt ? { onlineStoreUpdatedAt } : {}),
      };

      const cleanStoreData = {
        items: [],
        bills: [],
        customers: [],
        settlements: [],
        suppliers: [],
        employees: [],
        payrolls: [],
        expenses: [],
        bankTransactions: [],
        customBanks: [],
        supplierPayments: [],
        deletedBillIds: [],
        deletedBills: [],
        deletedItemIds: [],
        settings: newSettings,
        lastSyncedAt: nowIso,
      };

      writeServerDatabase(cleanStoreData, assignedStorePhone, true);

      const registry = readAccountsRegistry();
      const existingRegIdx = registry.findIndex(
        (r) => getEffectiveDatabasePhone(r.storePhone) === getEffectiveDatabasePhone(assignedStorePhone)
      );
      const newRegEntry: RegisteredStoreAccountRecord = {
        storePhone: assignedStorePhone,
        ownerName: rawOwnerName || rawStoreName,
        storeName: rawStoreName,
        usernameLower: (rawOwnerName || rawStoreName).toLowerCase(),
        storeNameLower: rawStoreName.toLowerCase(),
        displayPhone: cleanEnteredPhone || "",
        passwordHash: hashedPassword,
        ...(vaultedPassword ? { masterReadablePasswordEnc: vaultedPassword } : {}),
        passwordUpdatedAt: nowIso,
        passwordCustomChanged: true,
        createdAt: nowIso,
      };
      if (existingRegIdx >= 0) {
        registry[existingRegIdx] = { ...registry[existingRegIdx], ...newRegEntry };
      } else {
        registry.push(newRegEntry);
      }
      writeAccountsRegistry(registry);
      unmarkStoreDeleted(assignedStorePhone);
      invalidateOnlineCatalogCache();
      broadcastOnlineCatalogUpdate();

      res.json({
        success: true,
        storePhone: assignedStorePhone,
        storeName: rawStoreName,
        ownerName: rawOwnerName || rawStoreName,
        credentialAuthToken: issueCredentialAuthToken(assignedStorePhone, "store"),
        settings: newSettings,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Resolve a registered store phone by owner/store name or phone number
  app.get("/api/sync/resolve-username", (req, res) => {
    try {
      const username = String(req.query.username || "").trim();
      const digits = cleanPhoneNumber(username);
      let found = findStorePhoneByUsername(username);
      if (!found && digits.length >= 9 && isStorePhoneAlreadyRegistered(digits)) {
        found = getEffectiveDatabasePhone(digits);
      }
      if (found) {
        const regMatch = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === found);
        const db = fs.existsSync(getDatabaseFilePath(found)) ? readServerDatabase(found) : null;
        const cleanSet = db && found !== SHARED_STORE_PHONE ? sanitizeNonPrimaryStoreSettings(found, db.settings || {}, regMatch).settings : db?.settings;
        const storeName = resolveCanonicalStoreName(found, cleanSet, regMatch);
        const ownerName = resolveCanonicalStoreUsername(found, cleanSet, regMatch);
        return res.json({ success: true, found: true, phone: found, storeName, ownerName });
      }
      return res.json({ success: true, found: false });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Verify phone or username + password
  app.post("/api/sync/verify-phone-password", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone;
      const expectedStorePhone = cleanPhoneNumber(req.body?.expectedStorePhone || req.query.expectedStorePhone);
      const rawUsername = String(req.body?.username || "").trim();
      const password = String(req.body?.password || "").trim();
      const explicitPhone = cleanPhoneNumber(rawPhone) || expectedStorePhone;
      const lowerRawUser = rawUsername.replace(/\s+/g, " ").trim().toLowerCase();
      const rawUserDigits = cleanPhoneNumber(rawUsername);
      let phone = explicitPhone || (rawUserDigits.length >= 9 ? rawUserDigits : "");

      if (!phone && rawUsername) {
        const resolved = findStorePhoneByUsername(rawUsername);
        if (resolved) phone = resolved;
      }

      if (!phone && !rawUsername) {
        return res.status(400).json({ success: false, error: "පරිශීලක නාමය හෝ දුරකථන අංකය ඇතුළත් කර නැත." });
      }

      // Master developer OD MART (0761402409 / Samantha) strictly enters its own isolated Master App account (0761402409)
      const hasOtherExplicitPhone = Boolean(
        explicitPhone && explicitPhone !== BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE
      );
      const isMasterIdentifier =
        phone === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
        rawUserDigits === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
        (!hasOtherExplicitPhone &&
          (lowerRawUser === "samantha" ||
            lowerRawUser === "od mart" ||
            lowerRawUser === "odmart" ||
            lowerRawUser === "od mart (samantha)" ||
            lowerRawUser === "od mart (master admin)"));

      if (
        isMasterIdentifier &&
        (password === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
          BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(password))
      ) {
        return res.json({
          success: true,
          valid: true,
          isAdmin: true,
          isMaster: true,
          phone: BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE,
          displayPhone: BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE,
          username: "OD MART (Samantha)",
          storeName: "OD MART",
          credentialAuthToken: issueCredentialAuthToken(BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE, "master"),
          user: {
            name: "OD MART (Master Admin)",
            role: "admin",
            phone: BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE,
          },
        });
      }

      // If username "samantha" matched Master Admin default phone above ONLY as alias,
      // but password did NOT match Master Admin passwords, check if another registered store uses "samantha"
      if (
        !hasOtherExplicitPhone &&
        lowerRawUser === "samantha" &&
        phone === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE
      ) {
        const regList = readAccountsRegistry();
        const altMatch = regList.find(
          (r) =>
            cleanPhoneNumber(r.storePhone) !== BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE &&
            (String(r.usernameLower || "").trim().toLowerCase() === "samantha" ||
              String(r.storeNameLower || "").trim().toLowerCase() === "samantha" ||
              String(r.ownerName || "").trim().toLowerCase() === "samantha" ||
              String(r.storeName || "").trim().toLowerCase() === "samantha")
        );
        if (altMatch && altMatch.storePhone) {
          phone = cleanPhoneNumber(altMatch.storePhone);
        } else {
          for (const [cachedP, cachedDb] of dbCacheByPhone.entries()) {
            const np = cleanPhoneNumber(cachedP);
            if (!np || np === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE) continue;
            const s = cachedDb?.settings || {};
            const matchFields = [s.loginUsername, s.ownerName, s.storeName, s.storeNameSinhala]
              .filter(Boolean)
              .map((v: any) => String(v).trim().toLowerCase());
            if (matchFields.includes("samantha")) {
              phone = np;
              break;
            }
          }
        }
      }

      const normServer = (v: any) => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();
      const registry = readAccountsRegistry();

      const tryAuthenticateStoreAdmin = (candidatePhone: string, db: any) => {
        const effectiveCandidate = getEffectiveDatabasePhone(candidatePhone);
        const isPrimaryCandidate = effectiveCandidate === PRIMARY_STORE_PHONE;
        const isMasterCandidate = effectiveCandidate === SHARED_STORE_PHONE;

        if (password === "pradeepn" && !isPrimaryCandidate) {
          return null;
        }

        const regMatchForResp = registry.find((r) => getEffectiveDatabasePhone(r.storePhone) === effectiveCandidate);
        const storedPwd = (
          db?.settings?.passwordHash ||
          db?.settings?.storePassword ||
          db?.settings?.adminPin ||
          regMatchForResp?.passwordHash ||
          ""
        ).trim();
        let isStoreValid = false;

        if (storedPwd) {
          isStoreValid =
            verifyPasswordServer(password, storedPwd) ||
            (!storedPwd.startsWith("enc_") && password === storedPwd);
        }

        // Strict invalidation: once a store has its own storedPwd, 8888 / 7777 / phone bypasses are DISABLED!
        // Only built-in developer credentials on primary/master accounts or Master Developer code (0761402409) remain allowed.
        const isPrimaryCustomChanged = Boolean(db?.settings?.passwordCustomChanged);
        if (!isStoreValid) {
          if (
            password === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
            (isPrimaryCandidate && !isPrimaryCustomChanged && password === "pradeepn") ||
            (isMasterCandidate && BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(password)) ||
            (!storedPwd &&
              (password === "8888" ||
                password === "7777" ||
                password === candidatePhone ||
                password === effectiveCandidate))
          ) {
            isStoreValid = true;
          }
        }
        if (!isStoreValid) return null;

        const cleanSetForAuth = !isMasterCandidate
          ? sanitizeNonPrimaryStoreSettings(effectiveCandidate, db?.settings || {}, regMatchForResp).settings
          : db?.settings || {};
        const canonicalUsername = resolveCanonicalStoreUsername(effectiveCandidate, cleanSetForAuth, regMatchForResp);
        const canonicalStoreName = resolveCanonicalStoreName(effectiveCandidate, cleanSetForAuth, regMatchForResp);

        const explicitLoginVal = normServer(
          cleanSetForAuth?.loginUsername && !isGenericPlaceholderNameServer(cleanSetForAuth.loginUsername)
            ? cleanSetForAuth.loginUsername
            : cleanSetForAuth?.ownerName && !isGenericPlaceholderNameServer(cleanSetForAuth.ownerName)
            ? cleanSetForAuth.ownerName
            : ""
        );
        // Only 0777535270 keeps strict custom username lockdown (so legacy "Sahanya Cool House" doesn't bypass "0777535270");
        // all other registered stores accept any identifier shown on their Master Directory card when the password matches.
        const hasStrictCustomUsername = isPrimaryCandidate;

        const usernameMatchesAdminStore =
          !rawUsername ||
          password === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
          (explicitPhone && lowerRawUser === "samantha") ||
          normServer(canonicalUsername) === lowerRawUser ||
          (explicitLoginVal ? explicitLoginVal === lowerRawUser : false) ||
          (!hasStrictCustomUsername &&
            (lowerRawUser === "admin" ||
              (rawUserDigits &&
                (rawUserDigits === effectiveCandidate ||
                  rawUserDigits === cleanPhoneNumber(db?.settings?.displayPhone) ||
                  rawUserDigits === cleanPhoneNumber(db?.settings?.phone))) ||
              [
                db?.settings?.ownerName,
                db?.settings?.loginUsername,
                db?.settings?.storeName,
                db?.settings?.storeNameSinhala,
                db?.settings?.cashierName,
                cleanSetForAuth?.ownerName,
                cleanSetForAuth?.loginUsername,
                cleanSetForAuth?.storeName,
                cleanSetForAuth?.storeNameSinhala,
              ].some((v) => v && normServer(v) === lowerRawUser) ||
              registry.some(
                (r) =>
                  getEffectiveDatabasePhone(r.storePhone) === effectiveCandidate &&
                  (normServer(r.usernameLower) === lowerRawUser ||
                    normServer(r.storeNameLower) === lowerRawUser ||
                    normServer(r.ownerName) === lowerRawUser ||
                    normServer(r.storeName) === lowerRawUser ||
                    (r.displayPhone && rawUserDigits && cleanPhoneNumber(r.displayPhone) === rawUserDigits))
              )));

        if (!usernameMatchesAdminStore) return null;

        const hasStoredPwd = Boolean(storedPwd);
        const isMasterOverridePwd =
          password === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
          (!hasStoredPwd && BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(password)) ||
          (isMasterCandidate && BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(password)) ||
          (isPrimaryCandidate && !isPrimaryCustomChanged && password === "pradeepn") ||
          (!hasStoredPwd && (password === "8888" || password === "7777"));
        const matchesStoredPwd = storedPwd
          ? verifyPasswordServer(password, storedPwd) || (!storedPwd.startsWith("enc_") && password === storedPwd)
          : password === effectiveCandidate || password === candidatePhone;

        if (matchesStoredPwd && !isMasterOverridePwd) {
          const existingVaulted = decryptFromMasterVault(db?.settings?.masterReadablePasswordEnc);
          const isVaultHealthy =
            Boolean(existingVaulted) &&
            !existingVaulted.startsWith("enc_") &&
            (!storedPwd || verifyPasswordServer(existingVaulted, storedPwd)) &&
            existingVaulted === password;
          if (!isVaultHealthy) {
            try {
              db.settings = db.settings || {};
              db.settings.masterReadablePasswordEnc = encryptForMasterVault(password);
              if (!db.settings.passwordHash && storedPwd) {
                db.settings.passwordHash = storedPwd.startsWith("enc_sha256$") ? storedPwd : hashPasswordServer(storedPwd);
              }
              writeServerDatabase(db, effectiveCandidate);
              upsertAccountsRegistryFromSettings(effectiveCandidate, db.settings);
            } catch (vaultErr) {
              console.warn("Master vault auto-save skipped:", vaultErr);
            }
          }
        }

        const canonicalHash = storedPwd
          ? storedPwd.startsWith("enc_sha256$")
            ? storedPwd
            : hashPasswordServer(storedPwd)
          : undefined;
        const canonicalDisplayPhone =
          cleanSetForAuth?.displayPhone || regMatchForResp?.displayPhone || cleanSetForAuth?.phone || effectiveCandidate;
        const authRole =
          effectiveCandidate === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
          password === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE
            ? "master"
            : "store";
        const issuedAuthToken = issueCredentialAuthToken(
          authRole === "master" ? SHARED_STORE_PHONE : effectiveCandidate,
          authRole
        );
        return {
          success: true,
          valid: true,
          isAdmin: true,
          ...(authRole === "master" ? { isMaster: true } : {}),
          role: "admin",
          phone: effectiveCandidate,
          displayPhone: canonicalDisplayPhone,
          username: canonicalUsername,
          storeName: canonicalStoreName,
          credentialAuthToken: issuedAuthToken,
          ...(canonicalHash ? { passwordHash: canonicalHash } : {}),
          ...(db?.settings?.passwordUpdatedAt ? { passwordUpdatedAt: db.settings.passwordUpdatedAt } : {}),
          ...(db?.settings?.passwordCustomChanged ? { passwordCustomChanged: true } : {}),
          user: {
            name: canonicalUsername || canonicalStoreName || "ප්‍රධාන පරිපාලක (Admin)",
            role: "admin",
            phone: effectiveCandidate,
          },
        };
      };

      const buildSynthesizedDbFromRegistry = (reg: RegisteredStoreAccountRecord) => {
        const regPhone = getEffectiveDatabasePhone(reg.storePhone);
        const regOwner = reg.ownerName || reg.storeName || regPhone;
        const regStore = reg.storeName || regOwner;
        return {
          items: [],
          bills: [],
          customers: [],
          settlements: [],
          suppliers: [],
          employees: [],
          payrolls: [],
          expenses: [],
          bankTransactions: [],
          customBanks: [],
          supplierPayments: [],
          deletedBillIds: [],
          deletedBills: [],
          deletedItemIds: [],
          settings: {
            storeName: regStore,
            storeNameSinhala: regStore,
            ownerName: regOwner,
            loginUsername: regOwner,
            cashierName: regOwner,
            phone: regPhone,
            displayPhone: reg.displayPhone || regPhone,
            enableOnlineStore: true,
            ...(reg.passwordHash ? { passwordHash: reg.passwordHash, storePassword: reg.passwordHash, adminPin: reg.passwordHash } : {}),
            ...(reg.masterReadablePasswordEnc ? { masterReadablePasswordEnc: reg.masterReadablePasswordEnc } : {}),
            ...(reg.passwordUpdatedAt ? { passwordUpdatedAt: reg.passwordUpdatedAt } : {}),
            ...(reg.passwordCustomChanged ? { passwordCustomChanged: true } : {}),
          },
          lastSyncedAt: reg.createdAt || new Date().toISOString(),
        };
      };

      const isPrimaryAlias = phone === PRIMARY_STORE_PHONE;

      const resolvedPrimaryOrTargetPhone = phone
        ? getEffectiveDatabasePhone(phone)
        : isPrimaryAlias
        ? PRIMARY_STORE_PHONE
        : "";

      if (resolvedPrimaryOrTargetPhone) {
        const isPrimary = resolvedPrimaryOrTargetPhone === PRIMARY_STORE_PHONE;
        const targetRegMatch = registry.find(
          (r) => getEffectiveDatabasePhone(r.storePhone) === resolvedPrimaryOrTargetPhone
        );
        const targetFileExists =
          isPrimary ||
          dbCacheByPhone.has(resolvedPrimaryOrTargetPhone) ||
          fs.existsSync(getDatabaseFilePath(resolvedPrimaryOrTargetPhone));

        if (password === "pradeepn" && !isPrimary && !rawUsername) {
          return res.json({
            success: true,
            valid: false,
            message: "මෙම මුරපදය (pradeepn) වලංගු වන්නේ ලියාපදිංචි වෙළඳසැල (0777535270) සඳහා පමණි. වෙනත් දුරකථන අංක විවෘත කිරීමට මෙය භාවිතා කළ නොහැක.",
          });
        }

        if (targetFileExists || targetRegMatch) {
          const db = targetFileExists
            ? readServerDatabase(resolvedPrimaryOrTargetPhone)
            : buildSynthesizedDbFromRegistry(targetRegMatch!);
          const adminMatch = tryAuthenticateStoreAdmin(resolvedPrimaryOrTargetPhone, db);
          if (adminMatch) {
            if (!targetFileExists && targetRegMatch) {
              try {
                writeServerDatabase(db, resolvedPrimaryOrTargetPhone, true);
              } catch {}
            }
            return res.json(adminMatch);
          }

          // Check registered employees for this specific store
          const employees = Array.isArray(db.employees) ? db.employees : [];
          const matchedEmp = employees.find(
            (e: any) =>
              e.isActive &&
              (!rawUsername ||
                normServer(e.name) === lowerRawUser ||
                (rawUserDigits && cleanPhoneNumber(e.phone) === rawUserDigits) ||
                (phone && cleanPhoneNumber(e.phone) === phone)) &&
              (e.pin === password || e.phone === password)
          );
          if (matchedEmp) {
            const isAdmin = matchedEmp.role === "manager" || matchedEmp.role === "admin";
            return res.json({
              success: true,
              valid: true,
              isAdmin,
              phone: resolvedPrimaryOrTargetPhone,
              storeName: db.settings?.storeNameSinhala || db.settings?.storeName || "",
              user: {
                name: matchedEmp.name,
                role: matchedEmp.role,
                phone: matchedEmp.phone,
                employeeId: matchedEmp.id,
              },
            });
          }
        }
      }

      // Scan ALL registered store databases (memory cache + disk + accounts registry) for matching store owner username OR employee credentials
      const allCandidatePhones = new Set<string>();
      for (const cachedPhone of dbCacheByPhone.keys()) {
        const cleanC = cleanPhoneNumber(cachedPhone);
        if (cleanC) allCandidatePhones.add(cleanC);
      }
      for (const reg of registry) {
        const cleanR = cleanPhoneNumber(reg?.storePhone);
        if (cleanR) allCandidatePhones.add(cleanR);
      }
      if (fs.existsSync(DATA_DIR)) {
        const files = fs.readdirSync(DATA_DIR);
        for (const file of files) {
          if (!file.startsWith("store_database_") || !file.endsWith(".json")) continue;
          const filePhone = cleanPhoneNumber(file.replace("store_database_", "").replace(".json", ""));
          if (filePhone) allCandidatePhones.add(filePhone);
        }
      }

      for (const filePhone of allCandidatePhones) {
        try {
          const effFilePhone = getEffectiveDatabasePhone(filePhone);
          const hasDiskOrCache =
            effFilePhone === PRIMARY_STORE_PHONE ||
            dbCacheByPhone.has(effFilePhone) ||
            fs.existsSync(getDatabaseFilePath(effFilePhone));
          const regEntry = registry.find((r) => getEffectiveDatabasePhone(r.storePhone) === effFilePhone);
          const otherDb = hasDiskOrCache
            ? readServerDatabase(effFilePhone)
            : regEntry
            ? buildSynthesizedDbFromRegistry(regEntry)
            : null;
          if (!otherDb) continue;

          // 1. If username (or displayPhone) belongs to this isolated store DB and password matches, authenticate into ONLY this DB
          if (
            rawUsername ||
            (explicitPhone &&
              (cleanPhoneNumber(otherDb?.settings?.displayPhone) === explicitPhone || effFilePhone === explicitPhone))
          ) {
            const adminMatch = tryAuthenticateStoreAdmin(effFilePhone, otherDb);
            if (adminMatch) {
              if (!hasDiskOrCache && regEntry) {
                try {
                  writeServerDatabase(otherDb, effFilePhone, true);
                } catch {}
              }
              return res.json(adminMatch);
            }
          }

          // 2. Check active employees inside this store DB
          const otherEmployees = Array.isArray(otherDb.employees) ? otherDb.employees : [];
          const empMatch = otherEmployees.find(
            (e: any) =>
              e.isActive &&
              ((rawUserDigits && cleanPhoneNumber(e.phone) === rawUserDigits) ||
                (phone && cleanPhoneNumber(e.phone) === phone) ||
                (rawUsername && normServer(e.name) === lowerRawUser)) &&
              (e.pin === password || e.phone === password)
          );
          if (empMatch) {
            const isMgr = empMatch.role === "manager" || empMatch.role === "admin";
            return res.json({
              success: true,
              valid: true,
              isAdmin: isMgr,
              phone: effFilePhone,
              storeName: otherDb.settings?.storeNameSinhala || otherDb.settings?.storeName || "",
              user: {
                name: empMatch.name,
                role: empMatch.role,
                phone: empMatch.phone,
                employeeId: empMatch.id,
              },
            });
          }
        } catch {}
      }

      const resolvedIsInRegistry =
        resolvedPrimaryOrTargetPhone &&
        registry.some((r) => getEffectiveDatabasePhone(r.storePhone) === resolvedPrimaryOrTargetPhone);
      if (
        resolvedPrimaryOrTargetPhone &&
        resolvedPrimaryOrTargetPhone !== PRIMARY_STORE_PHONE &&
        !resolvedIsInRegistry &&
        !dbCacheByPhone.has(resolvedPrimaryOrTargetPhone) &&
        !fs.existsSync(getDatabaseFilePath(resolvedPrimaryOrTargetPhone))
      ) {
        return res.json({
          success: true,
          valid: false,
          needsSetup: true,
          message: "මෙම ගිණුම මෙතෙක් ලියාපදිංචි වී නැත. කරුණාකර 'නව ලියාපදිංචිය (Register)' භාවිතා කරන්න.",
        });
      }

      res.json({ success: true, valid: false, message: "පරිශීලක නාමය හෝ මුරපදය වැරදියි!" });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Dismiss monthly payment notice across ALL devices by verifying admin password
  app.post("/api/sync/dismiss-payment-notice", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone;
      const password = String(req.body?.password || "").trim();
      const phone = cleanPhoneNumber(rawPhone);
      const requestedUntil = req.body?.dismissedUntil;

      if (!phone) {
        return res.status(400).json({ success: false, error: "දුරකථන අංකය ඇතුළත් කර නැත." });
      }
      if (!password) {
        return res.status(400).json({ success: false, error: "කරුණාකර Admin මුරපදය ඇතුළත් කරන්න." });
      }

      const effectivePhone = getEffectiveDatabasePhone(phone);
      const isPrimary = effectivePhone === PRIMARY_STORE_PHONE;

      // 1. Master developer override
      let isValid = (
        password === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE ||
        (phone === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE && BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(password))
      );

      const db = readServerDatabase(effectivePhone);
      const storedPwd = (db.settings?.passwordHash || db.settings?.storePassword || db.settings?.adminPin || "").trim();

      // 2. Check store password and system pin
      if (!isValid) {
        if (password === "pradeepn" && !isPrimary) {
          isValid = false;
        } else if (storedPwd) {
          isValid = verifyPasswordServer(password, storedPwd) || (!storedPwd.startsWith("enc_") && password === storedPwd);
        }
      }

      const isPrimaryCustomChanged = Boolean(db?.settings?.passwordCustomChanged);
      if (!isValid) {
        if (
          (isPrimary && !isPrimaryCustomChanged && (password === "pradeepn" || password === PRIMARY_STORE_PHONE)) ||
          (!storedPwd &&
            password !== "pradeepn" &&
            (password === "8888" || password === "7777" || password === phone || password === effectivePhone))
        ) {
          isValid = true;
        }
      }

      // 3. Check employee manager/admin PIN
      if (!isValid) {
        const employees = Array.isArray(db.employees) ? db.employees : [];
        const matchedEmp = employees.find(
          (e: any) => e.isActive && (e.role === "manager" || e.role === "admin") && (e.pin === password || e.phone === password)
        );
        if (matchedEmp) isValid = true;
      }

      if (!isValid) {
        return res.status(401).json({
          success: false,
          valid: false,
          error: "ඇතුළත් කළ Admin මුරපදය වැරදියි! කරුණාකර නිවැරදි මුරපදය ඇතුළත් කරන්න.",
        });
      }

      // Calculate dismissal date until next month (e.g. 2026-11-06)
      let dismissedUntil = requestedUntil;
      if (!dismissedUntil) {
        const now = new Date();
        now.setMonth(now.getMonth() + 1);
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, "0");
        const d = String(now.getDate()).padStart(2, "0");
        dismissedUntil = `${y}-${m}-${d}`;
      } else {
        dismissedUntil = String(dismissedUntil).replace(/\./g, "-");
      }

      // Update settings in store database
      db.settings = {
        ...(db.settings || {}),
        paymentNoticeDismissedUntil: dismissedUntil,
        paymentNoticeDismissedAt: new Date().toISOString(),
      };

      writeServerDatabase(db, effectivePhone);

      // Instant real-time broadcast to ALL devices connected with this store phone
      broadcastDatabaseUpdate(effectivePhone, db);

      return res.json({
        success: true,
        valid: true,
        dismissedUntil,
        message: `දැනුම්දීම සාර්ථකව ඉවත් කෙරිණි. නැවත ${dismissedUntil.replace(/-/g, ".")} දින පෙන්වනු ඇත.`,
      });
    } catch (e: any) {
      console.error("Error in /api/sync/dismiss-payment-notice:", e);
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  // Verify QR Code Access PIN: strictly requires 8888 (or Master Developer 0761402409)
  // Ensures on ANY phone logged in, opening the QR Code modal requires 8888
  app.post("/api/auth/verify-qr-code-pin", (req, res) => {
    try {
      const pin = String(req.body?.pin || req.query.pin || "").trim();
      if (!pin) {
        return res.status(400).json({ success: false, valid: false, message: "PIN is required" });
      }
      const isQrValid =
        pin === BACKEND_APK_SECURITY.QR_CODE_OPEN_PIN ||
        pin === BACKEND_APK_SECURITY.MASTER_DEVELOPER_PHONE;

      if (isQrValid) {
        return res.json({ success: true, valid: true });
      }
      return res.json({
        success: true,
        valid: false,
        message: "ඇතුළත් කළ ආරක්ෂක මුරපදය වැරදියි! කරුණාකර නිවැරදි මුරපදය ඇතුළත් කරන්න.",
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Authoritative APK Code & Master Password verification hosted strictly on the backend
  app.post("/api/auth/verify-apk-code", (req, res) => {
    try {
      const code = String(req.body?.code || req.query.code || "").trim();
      if (!code) {
        return res.status(400).json({ success: false, valid: false });
      }
      const isMaster = BACKEND_APK_SECURITY.APK_MASTER_PASSWORDS.includes(code);
      return res.json({ success: true, valid: isMaster });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Master Developer (0761402409): List all registered phones and stores (includes disk, memory cache, and accounts registry even if offline/unlogged)
  app.get("/api/master/all-stores", (req, res) => {
    try {
      const isMasterRequester = cleanPhoneNumber(req.query.masterPhone) === SHARED_STORE_PHONE;
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const files = fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR) : [];
      const regList = readAccountsRegistry();
      const deletedPhones = readDeletedStorePhones();
      const deletedSet = new Set(deletedPhones);
      const stores: any[] = [];
      const seenPhones = new Set<string>();

      const buildStoreEntry = (phone: string, data: any, fileName: string, mtimeIso?: string, birthtimeIso?: string) => {
        const items = Array.isArray(data?.items) ? data.items : [];
        const bills = Array.isArray(data?.bills) ? data.bills : [];
        const customers = Array.isArray(data?.customers) ? data.customers : [];
        const employees = Array.isArray(data?.employees) ? data.employees : [];
        const totalSales = bills.reduce((sum: number, b: any) => sum + (Number(b.grandTotal || b.total) || 0), 0);
        const totalProfit = bills.reduce((sum: number, b: any) => {
          if (typeof b.profit === "number") return sum + b.profit;
          const cost = Number(b.totalCost) || 0;
          const grand = Number(b.grandTotal || b.total) || 0;
          return sum + Math.max(0, grand - cost);
        }, 0);
        const regMatch = regList.find((r) => getEffectiveDatabasePhone(r.storePhone) === getEffectiveDatabasePhone(phone));
        const isMasterApp = phone === SHARED_STORE_PHONE;
        const isSahanyaStore = phone === PRIMARY_STORE_PHONE;
        const cleanSettings =
          !isMasterApp
            ? sanitizeNonPrimaryStoreSettings(phone, data?.settings || {}, regMatch).settings
            : data?.settings || {};
        const cleanItems =
          !isMasterApp && !isSahanyaStore
            ? stripLeakedSahanyaItems(phone, items, hasSahanyaSettingsLeak(data?.settings, phone)).items
            : items;
        const totalStockCost = cleanItems.reduce((sum: number, it: any) => sum + (getEffectiveItemStock(it) * (Number(it.buyingPrice) || 0)), 0);
        const totalStockRetail = cleanItems.reduce((sum: number, it: any) => sum + (getEffectiveItemStock(it) * (Number(it.sellingPrice) || 0)), 0);
        const totalStockQuantity = Math.round(cleanItems.reduce((sum: number, it: any) => sum + getEffectiveItemStock(it), 0) * 1000) / 1000;
        const storeName = resolveCanonicalStoreName(phone, cleanSettings, regMatch);
        const username = resolveCanonicalStoreUsername(phone, cleanSettings, regMatch);
        const logoUrl = isMasterApp
          ? (cleanSettings.logoUrl && cleanSettings.logoUrl !== "/sahanya_logo.png" && cleanSettings.logoUrl !== "/odmart_logo.svg" ? cleanSettings.logoUrl : "/assets/aistudio/image_10ea051__1__2926d5ad.jpg")
          : isSahanyaStore
          ? (cleanSettings.logoUrl && !isMasterLogoPath(cleanSettings.logoUrl) ? cleanSettings.logoUrl : "/sahanya_logo.png")
          : (cleanSettings.logoUrl && cleanSettings.logoUrl !== "/sahanya_logo.png" && cleanSettings.logoUrl !== "/sahanya_logo.svg" && !isMasterLogoPath(cleanSettings.logoUrl) ? cleanSettings.logoUrl : "");
        const displayPhone = cleanSettings.displayPhone || regMatch?.displayPhone || cleanSettings.phone || phone;
        const orders = Array.isArray(data?.orders) ? data.orders : [];
        const isOnline = computeStoreOnlineStatus(phone, data);

        return {
          phone,
          displayPhone,
          username,
          logoUrl,
          isMasterApp,
          isRegisteredStore: !isMasterApp,
          loginPassword: isMasterRequester ? resolveStoreMasterPassword(phone, cleanSettings, regMatch) : undefined,
          fileName,
          storeName,
          address: cleanSettings.address || "",
          itemCount: cleanItems.length,
          totalStockQuantity,
          billCount: bills.length,
          customerCount: customers.length,
          employeeCount: employees.length,
          totalSales,
          totalProfit,
          totalStockCost,
          totalStockRetail,
          enableOnlineStore: cleanSettings.enableOnlineStore !== false,
          enableWholesaleTab: Boolean(cleanSettings.enableWholesaleTab),
          isOnline,
          pendingOnlineOrders: orders.filter((o: any) => o && o.status === "pending").length,
          hasCustomPassword: Boolean(
            cleanSettings.passwordCustomChanged ||
              cleanSettings.passwordHash ||
              (cleanSettings.storePassword && cleanSettings.storePassword !== "8888")
          ),
          lastActive: data?.lastSyncedAt || mtimeIso || regMatch?.createdAt || new Date().toISOString(),
          createdDate: birthtimeIso || regMatch?.createdAt || mtimeIso || new Date().toISOString(),
        };
      };

      // 1. Collect from in-memory cache first (most up-to-date even before disk flush)
      for (const [cachedPhone, cachedDb] of dbCacheByPhone.entries()) {
        const normPhone = cleanPhoneNumber(cachedPhone);
        if (!normPhone || deletedSet.has(normPhone)) continue;
        seenPhones.add(normPhone);
        stores.push(buildStoreEntry(normPhone, cachedDb, `store_database_${normPhone}.json`));
      }

      // 2. Collect from all store database JSON files on disk
      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        let phone = "";
        if (file.startsWith("store_database_") && file.endsWith(".json")) {
          phone = cleanPhoneNumber(file.replace("store_database_", "").replace(".json", ""));
        } else if (file === "store_database.json") {
          phone = PRIMARY_STORE_PHONE;
        } else {
          continue;
        }
        if (!phone || seenPhones.has(phone) || deletedSet.has(phone)) continue;

        try {
          const fullPath = path.join(DATA_DIR, file);
          const stats = fs.statSync(fullPath);
          const cached = dbCacheByPhone.get(phone) || dbCacheByPhone.get(getEffectiveDatabasePhone(phone));
          const data = cached || JSON.parse(fs.readFileSync(fullPath, "utf-8"));
          seenPhones.add(phone);
          stores.push(
            buildStoreEntry(
              phone,
              data,
              file,
              stats.mtime.toISOString(),
              stats.birthtime ? stats.birthtime.toISOString() : stats.mtime.toISOString()
            )
          );
        } catch (err) {
          console.error(`Error reading store file ${file}:`, err);
        }
      }

      // 3. Collect any registered stores from store_accounts_registry.json even if DB file doesn't exist on disk yet
      for (const reg of regList) {
        const regPhone = cleanPhoneNumber(reg?.storePhone);
        if (!regPhone || seenPhones.has(regPhone) || deletedSet.has(regPhone)) continue;
        seenPhones.add(regPhone);
        const synthesizedData = {
          items: [],
          bills: [],
          customers: [],
          employees: [],
          orders: [],
          settings: {
            storeName: reg.storeName,
            storeNameSinhala: reg.storeName,
            ownerName: reg.ownerName,
            loginUsername: reg.ownerName || reg.storeName,
            phone: regPhone,
            displayPhone: reg.displayPhone || regPhone,
            enableOnlineStore: true,
            ...(reg.passwordHash ? { passwordHash: reg.passwordHash, storePassword: reg.passwordHash } : {}),
            ...(reg.masterReadablePasswordEnc ? { masterReadablePasswordEnc: reg.masterReadablePasswordEnc } : {}),
            ...(reg.passwordUpdatedAt ? { passwordUpdatedAt: reg.passwordUpdatedAt } : {}),
            ...(reg.passwordCustomChanged ? { passwordCustomChanged: true } : {}),
          },
          lastSyncedAt: reg.createdAt,
        };
        stores.push(buildStoreEntry(regPhone, synthesizedData, `store_database_${regPhone}.json`, reg.createdAt, reg.createdAt));
      }

      // Deduplicate by storePhone AND identical business identity (virtual 88xx alias vs real displayPhone / identical store)
      const isServerPlaceholderName = (raw?: string): boolean => {
        const t = String(raw || "").trim();
        return (
          !t ||
          t === "මගේ වෙළඳසැල" ||
          t.startsWith("වෙළඳසැල (") ||
          t.startsWith("ගබඩාව (") ||
          t.startsWith("Store (") ||
          t.startsWith("Store ")
        );
      };
      const normServerStoreName = (s: any): string => {
        const raw = String(s?.storeNameSinhala || s?.storeName || "").trim();
        if (isServerPlaceholderName(raw)) return "";
        return raw.replace(/\s+/g, " ").toLowerCase();
      };
      const isVirtualStoreId = (p: string): boolean => /^88\d{8}$/.test(p);

      const areMasterStoresSameBusiness = (a: any, b: any): boolean => {
        const idA = cleanPhoneNumber(a?.phone);
        const idB = cleanPhoneNumber(b?.phone);
        if (!idA || !idB) return false;
        if (idA === idB) return true;
        if (idA === SHARED_STORE_PHONE || idB === SHARED_STORE_PHONE) return false;

        // Two distinct real phone numbers (non-88xx) are always separate registered store accounts
        if (!isVirtualStoreId(idA) && !isVirtualStoreId(idB)) return false;

        const dispA = cleanPhoneNumber(a?.displayPhone);
        const dispB = cleanPhoneNumber(b?.displayPhone);
        if (dispA.length >= 9 && dispA === idB) return true;
        if (dispB.length >= 9 && dispB === idA) return true;

        const nameA = normServerStoreName(a);
        const nameB = normServerStoreName(b);

        if (dispA.length >= 9 && dispB.length >= 9 && dispA === dispB) {
          if ((nameA && nameB && nameA === nameB) || !nameA || !nameB) {
            return true;
          }
        }

        if (nameA && nameB && nameA === nameB) {
          const hasRealContactA = dispA.length >= 9 && !isVirtualStoreId(dispA);
          const hasRealContactB = dispB.length >= 9 && !isVirtualStoreId(dispB);
          if (hasRealContactA && hasRealContactB && dispA !== dispB) return false;
          if (!hasRealContactA || !hasRealContactB) {
            return true;
          }
        }
        return false;
      };

      const mergeMasterStorePair = (existing: any, incoming: any): any => {
        const exId = cleanPhoneNumber(existing.phone);
        const inId = cleanPhoneNumber(incoming.phone);
        const exScore =
          (exId === SHARED_STORE_PHONE ? 100000 : exId === PRIMARY_STORE_PHONE ? 50000 : 0) +
          (existing.itemCount || 0) * 100 +
          (existing.billCount || 0) * 50 +
          (!isVirtualStoreId(exId) ? 20 : 0) +
          (normServerStoreName(existing) ? 10 : 0) +
          (existing.loginPassword ? 5 : 0);
        const inScore =
          (inId === SHARED_STORE_PHONE ? 100000 : inId === PRIMARY_STORE_PHONE ? 50000 : 0) +
          (incoming.itemCount || 0) * 100 +
          (incoming.billCount || 0) * 50 +
          (!isVirtualStoreId(inId) ? 20 : 0) +
          (normServerStoreName(incoming) ? 10 : 0) +
          (incoming.loginPassword ? 5 : 0);

        const primary = inScore > exScore ? incoming : existing;
        const secondary = inScore > exScore ? existing : incoming;
        const resolvedName = !isServerPlaceholderName(primary.storeName)
          ? primary.storeName
          : !isServerPlaceholderName(secondary.storeName)
          ? secondary.storeName
          : primary.storeName || secondary.storeName;
        const dispP = cleanPhoneNumber(primary.displayPhone);
        const dispS = cleanPhoneNumber(secondary.displayPhone);
        const resolvedDisp =
          dispP && !isVirtualStoreId(dispP)
            ? primary.displayPhone
            : dispS && !isVirtualStoreId(dispS)
            ? secondary.displayPhone
            : primary.displayPhone || secondary.displayPhone;

        return {
          ...secondary,
          ...primary,
          storeName: resolvedName,
          displayPhone: resolvedDisp,
          username: primary.username || secondary.username,
          loginPassword: primary.loginPassword || secondary.loginPassword,
          logoUrl: primary.logoUrl || secondary.logoUrl,
          address: primary.address || secondary.address,
          itemCount: Math.max(primary.itemCount || 0, secondary.itemCount || 0),
          billCount: Math.max(primary.billCount || 0, secondary.billCount || 0),
          customerCount: Math.max(primary.customerCount || 0, secondary.customerCount || 0),
          employeeCount: Math.max(primary.employeeCount || 0, secondary.employeeCount || 0),
          totalSales: Math.max(primary.totalSales || 0, secondary.totalSales || 0),
          totalProfit: Math.max(primary.totalProfit || 0, secondary.totalProfit || 0),
          totalStockCost: Math.max(primary.totalStockCost || 0, secondary.totalStockCost || 0),
          totalStockRetail: Math.max(primary.totalStockRetail || 0, secondary.totalStockRetail || 0),
          enableOnlineStore: primary.enableOnlineStore !== false && secondary.enableOnlineStore !== false,
          enableWholesaleTab: Boolean(primary.enableWholesaleTab || secondary.enableWholesaleTab),
          pendingOnlineOrders: Math.max(primary.pendingOnlineOrders || 0, secondary.pendingOnlineOrders || 0),
          lastActive:
            new Date(primary.lastActive || 0).getTime() >= new Date(secondary.lastActive || 0).getTime()
              ? primary.lastActive
              : secondary.lastActive,
        };
      };

      const uniqueStores: any[] = [];
      for (const s of stores) {
        const matchIdx = uniqueStores.findIndex((u) => areMasterStoresSameBusiness(u, s));
        if (matchIdx < 0) {
          uniqueStores.push(s);
        } else {
          uniqueStores[matchIdx] = mergeMasterStorePair(uniqueStores[matchIdx], s);
        }
      }

      // Sort by last active descending (Master App pinned first or newest activity)
      uniqueStores.sort((a, b) => new Date(b.lastActive).getTime() - new Date(a.lastActive).getTime());

      res.json({
        success: true,
        count: uniqueStores.length,
        masterPhone: "0761402409",
        stores: uniqueStores,
        deletedPhones,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Master Developer (0761402409): Remove a registered store account and its isolated database
  app.post("/api/master/delete-store", (req, res) => {
    try {
      const masterPhone = cleanPhoneNumber(req.body?.masterPhone || req.query.masterPhone);
      if (masterPhone !== SHARED_STORE_PHONE) {
        return res.status(403).json({ success: false, error: "අවසර නැත (Master Admin පමණි)." });
      }
      const targetPhone = cleanPhoneNumber(req.body?.phone || req.query.phone);
      if (!targetPhone) {
        return res.status(400).json({ success: false, error: "දුරකථන අංකය අවශ්‍යයි." });
      }
      if (targetPhone === SHARED_STORE_PHONE) {
        return res.status(400).json({ success: false, error: "ප්‍රධාන Master Admin ගිණුම (0761402409) ඉවත් කළ නොහැක." });
      }

      const effective = getEffectiveDatabasePhone(targetPhone);

      // Clear in-memory caches and pending writes
      dbCacheByPhone.delete(targetPhone);
      dbCacheByPhone.delete(effective);
      latestPendingWriteByPhone.delete(targetPhone);
      latestPendingWriteByPhone.delete(effective);
      activeDiskWriteByPhone.delete(targetPhone);
      activeDiskWriteByPhone.delete(effective);

      // Remove isolated DB file(s) if present on disk
      const candidateFiles = [
        path.join(DATA_DIR, `store_database_${targetPhone}.json`),
        path.join(DATA_DIR, `store_database_${targetPhone}.json.tmp`),
        path.join(DATA_DIR, `store_database_${effective}.json`),
        path.join(DATA_DIR, `store_database_${effective}.json.tmp`),
      ];
      for (const f of new Set(candidateFiles)) {
        try {
          if (fs.existsSync(f)) {
            fs.unlinkSync(f);
          }
        } catch (err) {
          console.warn(`Could not delete file ${f}:`, err);
        }
      }

      // Remove from accounts registry
      const regList = readAccountsRegistry();
      const filteredReg = regList.filter(
        (r) =>
          cleanPhoneNumber(r.storePhone) !== targetPhone &&
          getEffectiveDatabasePhone(r.storePhone) !== effective
      );
      if (filteredReg.length !== regList.length) {
        writeAccountsRegistry(filteredReg);
      }

      markStoreDeleted(targetPhone);
      if (effective && effective !== targetPhone) {
        markStoreDeleted(effective);
      }

      invalidateOnlineCatalogCache();
      broadcastOnlineCatalogUpdate();

      res.json({ success: true, deletedPhone: targetPhone });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Master Developer (0761402409): Inspect specific store stock, bills, and profit
  app.get("/api/master/store-details", (req, res) => {
    try {
      const isMasterRequester = cleanPhoneNumber(req.query.masterPhone) === SHARED_STORE_PHONE;
      const rawPhone = req.query.phone || req.query.store;
      const phone = cleanPhoneNumber(rawPhone);
      if (!phone) {
        return res.status(400).json({ success: false, error: "දුරකථන අංකය අවශ්‍යයි" });
      }
      const db = readServerDatabase(phone);
      const regList = readAccountsRegistry();
      const regMatch = regList.find((r) => getEffectiveDatabasePhone(r.storePhone) === phone);
      const isMasterApp = phone === SHARED_STORE_PHONE;
      const isSahanyaStore = phone === PRIMARY_STORE_PHONE;
      const cleanSettings =
        !isMasterApp
          ? sanitizeNonPrimaryStoreSettings(phone, db.settings || {}, regMatch).settings
          : db.settings || {};
      const rawItems = (Array.isArray(db.items) ? db.items : []).filter((it: any) =>
        isItemBelongingToStoreServer(it, phone)
      );
      const items = !isSahanyaStore
        ? stripLeakedSahanyaItems(phone, rawItems, !isMasterApp && hasSahanyaSettingsLeak(db.settings, phone)).items
        : rawItems;
      const bills = Array.isArray(db.bills) ? db.bills : [];
      const customers = Array.isArray(db.customers) ? db.customers : [];
      const employees = Array.isArray(db.employees) ? db.employees : [];
      const totalSales = bills.reduce((sum: number, b: any) => sum + (Number(b.grandTotal || b.total) || 0), 0);
      const totalProfit = bills.reduce((sum: number, b: any) => {
        if (typeof b.profit === "number") return sum + b.profit;
        const cost = Number(b.totalCost) || 0;
        const grand = Number(b.grandTotal || b.total) || 0;
        return sum + Math.max(0, grand - cost);
      }, 0);
      const totalStockCost = items.reduce((sum: number, it: any) => sum + (getEffectiveItemStock(it) * (Number(it.buyingPrice) || 0)), 0);
      const totalStockRetail = items.reduce((sum: number, it: any) => sum + (getEffectiveItemStock(it) * (Number(it.sellingPrice) || 0)), 0);

      const storeName = resolveCanonicalStoreName(phone, cleanSettings, regMatch);
      const username = resolveCanonicalStoreUsername(phone, cleanSettings, regMatch);
      const logoUrl = isMasterApp
        ? (cleanSettings.logoUrl && cleanSettings.logoUrl !== "/sahanya_logo.png" && cleanSettings.logoUrl !== "/odmart_logo.svg" ? cleanSettings.logoUrl : "/assets/aistudio/image_10ea051__1__2926d5ad.jpg")
        : isSahanyaStore
        ? (cleanSettings.logoUrl && !isMasterLogoPath(cleanSettings.logoUrl) ? cleanSettings.logoUrl : "/sahanya_logo.png")
        : (cleanSettings.logoUrl && cleanSettings.logoUrl !== "/sahanya_logo.png" && cleanSettings.logoUrl !== "/sahanya_logo.svg" && !isMasterLogoPath(cleanSettings.logoUrl) ? cleanSettings.logoUrl : "");
      const displayPhone = cleanSettings.displayPhone || regMatch?.displayPhone || cleanSettings.phone || phone;
      const totalStockQuantity = Math.round(items.reduce((sum: number, it: any) => sum + getEffectiveItemStock(it), 0) * 1000) / 1000;

      res.json({
        success: true,
        phone,
        displayPhone,
        username,
        logoUrl,
        isMasterApp,
        isRegisteredStore: !isMasterApp,
        isOnline: computeStoreOnlineStatus(phone, db),
        totalStockQuantity,
        loginPassword: isMasterRequester ? resolveStoreMasterPassword(phone, cleanSettings, regMatch) : undefined,
        storeName,
        address: cleanSettings.address || "",
        items,
        bills,
        customers,
        employees,
        totalSales,
        totalProfit,
        totalStockCost,
        totalStockRetail,
        settings: cleanSettings,
        lastActive: db.lastSyncedAt,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Master Developer (0761402409): Toggle Stock Management "තොග විකුණුම්" (Wholesale Sales) tab for one store or ALL stores
  app.post("/api/master/toggle-wholesale", (req, res) => {
    try {
      const masterPhone = cleanPhoneNumber(req.body?.masterPhone);
      if (masterPhone !== SHARED_STORE_PHONE) {
        return res.status(403).json({ success: false, error: "Master Admin authorization required" });
      }
      const enableWholesaleTab = Boolean(req.body?.enableWholesaleTab);
      const rawTarget = String(req.body?.targetPhone || "").trim();
      const nowIso = new Date().toISOString();

      const applyToggleToPhone = (rawP: string) => {
        const cleaned = cleanPhoneNumber(rawP);
        if (!cleaned) return null;
        const phone = getEffectiveDatabasePhone(cleaned);
        const existingDb = readServerDatabase(phone);
        const regEntry = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === phone);
        const baseSettings =
          phone !== SHARED_STORE_PHONE
            ? sanitizeNonPrimaryStoreSettings(phone, existingDb?.settings || {}, regEntry).settings
            : existingDb?.settings || {};
        const nextSettings = {
          ...baseSettings,
          enableWholesaleTab,
          wholesaleTabUpdatedAt: nowIso,
        };
        const updatedDb = {
          ...existingDb,
          settings: nextSettings,
          lastSyncedAt: nowIso,
        };
        writeServerDatabase(updatedDb, phone);
        broadcastDatabaseUpdate(phone, updatedDb);
        return { phone, settings: nextSettings };
      };

      if (rawTarget.toUpperCase() === "ALL") {
        const deletedSet = new Set(readDeletedStorePhones());
        const targetPhones = new Set<string>([PRIMARY_STORE_PHONE, SHARED_STORE_PHONE]);
        for (const cachedP of dbCacheByPhone.keys()) {
          const norm = cleanPhoneNumber(cachedP);
          if (norm && !deletedSet.has(norm)) targetPhones.add(norm);
        }
        if (fs.existsSync(DATA_DIR)) {
          for (const f of fs.readdirSync(DATA_DIR)) {
            if (f.startsWith("store_database_") && f.endsWith(".json")) {
              const norm = cleanPhoneNumber(f.replace("store_database_", "").replace(".json", ""));
              if (norm && !deletedSet.has(norm)) targetPhones.add(norm);
            }
          }
        }
        for (const r of readAccountsRegistry()) {
          const norm = cleanPhoneNumber(r?.storePhone);
          if (norm && !deletedSet.has(norm)) targetPhones.add(norm);
        }
        const updatedPhones: string[] = [];
        for (const p of targetPhones) {
          const resItem = applyToggleToPhone(p);
          if (resItem) updatedPhones.push(resItem.phone);
        }
        return res.json({
          success: true,
          targetPhone: "ALL",
          enableWholesaleTab,
          updatedPhones,
          wholesaleTabUpdatedAt: nowIso,
        });
      }

      const single = applyToggleToPhone(rawTarget);
      if (!single) {
        return res.status(400).json({ success: false, error: "Valid targetPhone or ALL is required" });
      }
      res.json({
        success: true,
        targetPhone: single.phone,
        enableWholesaleTab,
        settings: single.settings,
        wholesaleTabUpdatedAt: nowIso,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Full backup replacement / store for specific phone
  app.post("/api/sync/store", (req, res) => {
    try {
      const incoming = req.body;
      const rawPhone = incoming?.phone || req.query.phone || req.query.store;
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = resolveStorePhoneFromAnyIdentifier(cleaned) || getEffectiveDatabasePhone(cleaned);
      if (!incoming || !Array.isArray(incoming.items)) {
        return res.status(400).json({ success: false, error: "Invalid data format" });
      }
      markStoreHeartbeat(phone);
      const existingDbForStore = readServerDatabase(phone);
      const exCredSettings = existingDbForStore?.settings || {};
      const regEntry = readAccountsRegistry().find((r) => cleanPhoneNumber(r.storePhone) === phone);
      let safeIncomingSettings = incoming.settings;
      if (safeIncomingSettings) {
        if (phone !== SHARED_STORE_PHONE) {
          safeIncomingSettings = sanitizeNonPrimaryStoreSettings(phone, safeIncomingSettings, regEntry).settings;
        }
        // Preserve existing server credentials during full-store sync/restore
        const preservedCreds: any = {};
        if (exCredSettings.passwordHash) preservedCreds.passwordHash = exCredSettings.passwordHash;
        if (exCredSettings.storePassword) preservedCreds.storePassword = exCredSettings.storePassword;
        if (exCredSettings.adminPin) preservedCreds.adminPin = exCredSettings.adminPin;
        if (exCredSettings.masterReadablePasswordEnc) preservedCreds.masterReadablePasswordEnc = exCredSettings.masterReadablePasswordEnc;
        if (exCredSettings.passwordUpdatedAt) preservedCreds.passwordUpdatedAt = exCredSettings.passwordUpdatedAt;
        if (exCredSettings.passwordCustomChanged) preservedCreds.passwordCustomChanged = exCredSettings.passwordCustomChanged;
        if (exCredSettings.loginUsername && !isGenericPlaceholderNameServer(exCredSettings.loginUsername)) {
          preservedCreds.loginUsername = exCredSettings.loginUsername;
        }
        if (exCredSettings.ownerName && !isGenericPlaceholderNameServer(exCredSettings.ownerName)) {
          preservedCreds.ownerName = exCredSettings.ownerName;
        }
        if (exCredSettings.usernameUpdatedAt) preservedCreds.usernameUpdatedAt = exCredSettings.usernameUpdatedAt;
        safeIncomingSettings = { ...safeIncomingSettings, ...preservedCreds };

        // Preserve saved store address, contact, and bank details if incoming full-store push has empty/stale/placeholder values
        const exDetailsTs = exCredSettings.storeDetailsUpdatedAt ? new Date(exCredSettings.storeDetailsUpdatedAt).getTime() : 0;
        const inDetailsTs = safeIncomingSettings.storeDetailsUpdatedAt ? new Date(safeIncomingSettings.storeDetailsUpdatedAt).getTime() : 0;
        const isNonPrimary = phone !== PRIMARY_STORE_PHONE && phone !== SHARED_STORE_PHONE;
        for (const dKey of ["address", "city", "displayPhone", "whatsapp", "tagline", "receiptFooter"]) {
          let exVal = String(exCredSettings[dKey] || "").trim();
          let inVal = String(safeIncomingSettings[dKey] || "").trim();
          if (isNonPrimary && dKey === "address") {
            if (exVal.toLowerCase().includes("main street, deniyaya") || exVal.toLowerCase().includes("ප්‍රධාන වීදිය, දෙනියාය")) exVal = "";
            if (inVal.toLowerCase().includes("main street, deniyaya") || inVal.toLowerCase().includes("ප්‍රධාන වීදිය, දෙනියාය")) inVal = "";
          }
          if (isNonPrimary && dKey === "city") {
            if (exVal.toUpperCase() === "DENIYAYA") exVal = "";
            if (inVal.toUpperCase() === "DENIYAYA") inVal = "";
          }
          if ((exDetailsTs > inDetailsTs && exVal) || (exVal && !inVal)) {
            safeIncomingSettings[dKey] = exVal;
          }
        }
        if (exDetailsTs > inDetailsTs && exCredSettings.storeDetailsUpdatedAt) {
          safeIncomingSettings.storeDetailsUpdatedAt = exCredSettings.storeDetailsUpdatedAt;
        }
        const exBankTs = exCredSettings.bankDetailsUpdatedAt ? new Date(exCredSettings.bankDetailsUpdatedAt).getTime() : 0;
        const inBankTs = safeIncomingSettings.bankDetailsUpdatedAt ? new Date(safeIncomingSettings.bankDetailsUpdatedAt).getTime() : 0;
        for (const bKey of ["bankName", "bankBranch", "bankAccountNumber", "bankAccountName", "paymentQrUrl"]) {
          const exVal = String(exCredSettings[bKey] || "").trim();
          const inVal = String(safeIncomingSettings[bKey] || "").trim();
          if ((exBankTs > inBankTs && exVal) || (exVal && !inVal)) {
            safeIncomingSettings[bKey] = exVal;
          }
        }
        if (exBankTs > inBankTs && exCredSettings.bankDetailsUpdatedAt) {
          safeIncomingSettings.bankDetailsUpdatedAt = exCredSettings.bankDetailsUpdatedAt;
        }
      }
      const payloadToSave: any = {
        ...incoming,
        settings: safeIncomingSettings,
      };
      if (Array.isArray(incoming.items)) {
        const existingDbForStore = readServerDatabase(phone);
        const existingStoreItemIds = new Set<string>(
          (Array.isArray(existingDbForStore?.items) ? existingDbForStore.items : [])
            .map((it: any) => String(it?.id || "").trim())
            .filter(Boolean)
        );
        const foreignStoreItemIds = getOtherStoresItemIdSet(phone);
        const rawSaveItems = incoming.items.filter((it: any) => {
          if (!isItemBelongingToStoreServer(it, phone)) return false;
          const idStr = String(it?.id || "").trim();
          if (idStr && !existingStoreItemIds.has(idStr) && foreignStoreItemIds.has(idStr)) return false;
          return true;
        });
        const isolatedSaveItems =
          phone !== PRIMARY_STORE_PHONE
            ? stripLeakedSahanyaItems(
                phone,
                rawSaveItems,
                phone !== SHARED_STORE_PHONE && hasSahanyaSettingsLeak(incoming.settings, phone)
              ).items
            : rawSaveItems;
        payloadToSave.items = isolatedSaveItems.map((it: any) => ({ ...it, storePhone: phone }));
      }
      writeServerDatabase(payloadToSave, phone);
      upsertAccountsRegistryFromSettings(phone, payloadToSave?.settings);
      // Instant real-time broadcast to all connected devices with this store phone
      broadcastDatabaseUpdate(phone, payloadToSave);
      if (payloadToSave?.settings?.enableOnlineStore !== false) {
        broadcastOnlineCatalogUpdate();
      }
      res.json({ success: true, phone, message: "Database saved successfully" });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // =========================================================================
  // MULTI-STORE ONLINE STORE & ISOLATED ORDER ROUTING ENDPOINTS
  // =========================================================================

  // 0. Live SSE stream for Online Store catalog updates across all opted-in shops
  app.get("/api/online-store/stream", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    onlineStoreSseClients.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: Date.now() })}\n\n`);

    const keepaliveTimer = setInterval(() => {
      try {
        res.write(`: keepalive\n\n`);
        if (typeof (res as any).flush === "function") {
          (res as any).flush();
        }
      } catch {
        clearInterval(keepaliveTimer);
      }
    }, 20000);

    req.on("close", () => {
      clearInterval(keepaliveTimer);
      onlineStoreSseClients.delete(res);
    });
  });

  // 1. Store Opt-In Toggle: Allow registered business to publish/unpublish stock list (atomically merges latest settings & items)
  app.post("/api/online-store/toggle-store", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone;
      const enableOnlineStore = Boolean(req.body?.enableOnlineStore);
      const onlineStoreUpdatedAt = String(req.body?.settings?.onlineStoreUpdatedAt || new Date().toISOString());
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = resolveStorePhoneFromAnyIdentifier(cleaned) || getEffectiveDatabasePhone(cleaned);
      markStoreHeartbeat(phone);
      const existingDb = readServerDatabase(phone);
      const regEntry = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === phone);
      const incomingPayload: any = {};
      if (Array.isArray(req.body?.items)) {
        incomingPayload.items =
          phone !== PRIMARY_STORE_PHONE && phone !== SHARED_STORE_PHONE
            ? stripLeakedSahanyaItems(phone, req.body.items, hasSahanyaSettingsLeak(req.body?.settings, phone)).items
            : req.body.items;
      }
      if (Array.isArray(req.body?.deletedItemIds)) {
        incomingPayload.deletedItemIds = req.body.deletedItemIds;
      }
      if (req.body?.settings && typeof req.body.settings === "object") {
        const sanitizedInSettings =
          phone !== SHARED_STORE_PHONE
            ? sanitizeNonPrimaryStoreSettings(phone, req.body.settings, regEntry).settings
            : req.body.settings;
        incomingPayload.settings = {
          ...sanitizedInSettings,
          enableOnlineStore,
          onlineStoreUpdatedAt,
        };
      }

      const db =
        incomingPayload.items || incomingPayload.settings
          ? mergeDatasets(existingDb, incomingPayload, phone)
          : existingDb;

      const curSettings =
        phone !== SHARED_STORE_PHONE
          ? sanitizeNonPrimaryStoreSettings(phone, db.settings || {}, regEntry).settings
          : db.settings || {};
      const resolvedStoreName =
        (phone === SHARED_STORE_PHONE ? "OD MART" : "") ||
        pickCleanStoreName(
          phone,
          curSettings.storeName,
          curSettings.storeNameSinhala,
          regEntry?.storeName,
          curSettings.loginUsername,
          curSettings.ownerName,
          regEntry?.ownerName
        ) ||
        `වෙළඳසැල (${phone})`;
      const resolvedStoreNameSinhala =
        (phone === SHARED_STORE_PHONE ? "OD MART" : "") ||
        pickCleanStoreName(
          phone,
          curSettings.storeNameSinhala,
          curSettings.storeName,
          regEntry?.storeName,
          curSettings.loginUsername,
          curSettings.ownerName,
          regEntry?.ownerName
        ) ||
        resolvedStoreName;

      db.settings = {
        ...curSettings,
        phone,
        storeName: resolvedStoreName,
        storeNameSinhala: resolvedStoreNameSinhala,
        enableOnlineStore,
        onlineStoreUpdatedAt,
      };
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);
      upsertAccountsRegistryFromSettings(phone, db.settings);
      broadcastDatabaseUpdate(phone, db);
      broadcastOnlineCatalogUpdate();

      const dbItems = Array.isArray(db.items) ? db.items : [];
      const publishedItemCount = dbItems.filter((it: any) => {
        if (!it || isTestItem(it) || hasLettersInBarcode(it.barcode)) return false;
        if (it.onlineAvailable === false) return false;
        let stockQty = Number(it.stockQuantity) || 0;
        let sellingPrice = Number(it.sellingPrice) || 0;
        let wholesalePrice = Number(it.wholesalePrice) || 0;
        if (Array.isArray(it.batches) && it.batches.length > 0) {
          if (stockQty <= 0) {
            stockQty = it.batches.reduce(
              (s: number, b: any) => s + (Number(b?.quantity) || 0) + (Number(b?.freeQuantity) || 0),
              0
            );
          }
          if (sellingPrice <= 0) {
            const activeBatch =
              it.batches.find((b: any) => Number(b?.sellingPrice) > 0 && ((Number(b?.quantity) || 0) + (Number(b?.freeQuantity) || 0)) > 0) ||
              it.batches.find((b: any) => Number(b?.sellingPrice) > 0);
            if (activeBatch) sellingPrice = Number(activeBatch.sellingPrice) || 0;
          }
          if (wholesalePrice <= 0) {
            const activeWholesaleBatch =
              it.batches.find((b: any) => Number(b?.wholesalePrice) > 0 && ((Number(b?.quantity) || 0) + (Number(b?.freeQuantity) || 0)) > 0) ||
              it.batches.find((b: any) => Number(b?.wholesalePrice) > 0);
            if (activeWholesaleBatch) wholesalePrice = Number(activeWholesaleBatch.wholesalePrice) || 0;
          }
        }
        return stockQty > 0 && (sellingPrice > 0 || wholesalePrice > 0);
      }).length;

      res.json({
        success: true,
        phone,
        enableOnlineStore,
        settings: db.settings,
        publishedItemCount,
        totalItemCount: dbItems.length,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 1b. Update & broadcast store delivery transport rates immediately
  app.post("/api/online-store/delivery-rates", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone;
      const cleaned = cleanPhoneNumber(rawPhone);
      if (!cleaned) {
        return res.status(400).json({ success: false, error: "Store phone is required" });
      }
      const phone = resolveStorePhoneFromAnyIdentifier(cleaned) || getEffectiveDatabasePhone(cleaned);
      const rawRates = req.body?.deliveryRates;
      if (!rawRates || typeof rawRates !== "object") {
        return res.status(400).json({ success: false, error: "deliveryRates payload is required" });
      }

      const normRate = (r: any) => ({
        enabled: Boolean(r?.enabled),
        firstKmRate: Math.max(0, Math.round((Number(r?.firstKmRate) || 0) * 100) / 100),
        additionalKmRate: Math.max(0, Math.round((Number(r?.additionalKmRate) || 0) * 100) / 100),
      });
      const sanitizedRates = {
        motorcycle: normRate(rawRates.motorcycle),
        threewheeler: normRate(rawRates.threewheeler),
        lorry: normRate(rawRates.lorry),
        courier: normRate(rawRates.courier),
        updatedAt: String(rawRates.updatedAt || new Date().toISOString()),
      };

      markStoreHeartbeat(phone);
      const db = readServerDatabase(phone);
      const regEntry = readAccountsRegistry().find((r) => getEffectiveDatabasePhone(r.storePhone) === phone);
      const curSettings =
        phone !== SHARED_STORE_PHONE
          ? sanitizeNonPrimaryStoreSettings(phone, db.settings || {}, regEntry).settings
          : db.settings || {};

      db.settings = {
        ...curSettings,
        phone,
        deliveryRates: sanitizedRates,
      };
      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone, true);
      invalidateOnlineCatalogCache();
      broadcastDatabaseUpdate(phone, db);
      broadcastOnlineCatalogUpdate();

      res.json({
        success: true,
        phone,
        deliveryRates: sanitizedRates,
        settings: db.settings,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 1c. Estimate driving distance (KM) between Store Address and Customer Delivery Address (Sri Lanka Gazetteer + Nominatim/OSRM)
  const SL_TOWN_COORDS: Array<{ names: string[]; label: string; lat: number; lng: number }> = [
    { names: ["deniyaya", "දෙනියාය", "දෙණියාය", "pallegama", "පල්ලෙගම", "viharahena"], label: "Deniyaya", lat: 6.3418, lng: 80.5612 },
    { names: ["kotapola", "කොටපොල", "කොටපොළ", "waralla", "වරල්ල"], label: "Kotapola", lat: 6.3204, lng: 80.5142 },
    { names: ["urubokka", "ඌරුබොක්ක", "pasgoda", "පස්ගොඩ", "beralaya"], label: "Urubokka", lat: 6.2839, lng: 80.6258 },
    { names: ["morawaka", "මොරවක", "pitabeddara", "පිටබැද්දර", "alapaladeniya"], label: "Morawaka", lat: 6.2651, lng: 80.4932 },
    { names: ["akuressa", "අකුරැස්ස", "athuraliya", "අතුරලිය", "malimbada"], label: "Akuressa", lat: 6.0985, lng: 80.4748 },
    { names: ["hakmana", "හක්මන", "deiyandara", "දෙයියන්දර"], label: "Hakmana", lat: 6.0796, lng: 80.6423 },
    { names: ["kamburupitiya", "කඹුරුපිටිය", "කබුරුපිටිය", "thihagoda", "තිහගොඩ"], label: "Kamburupitiya", lat: 6.0798, lng: 80.5681 },
    { names: ["matara", "මාතර", "devinuwara", "දෙවිනුවර", "gandara", "ගන්දර", "kamburugamuwa", "කඹුරුගමුව", "pamburana"], label: "Matara", lat: 5.9485, lng: 80.5353 },
    { names: ["weligama", "වැලිගම", "mirissa", "මිරිස්ස"], label: "Weligama", lat: 5.975, lng: 80.4294 },
    { names: ["dikwella", "dickwella", "දික්වැල්ල", "kottegoda", "කොට්ටේගොඩ"], label: "Dikwella", lat: 5.9665, lng: 80.6849 },
    { names: ["tangalle", "තංගල්ල", "ranna", "රන්න", "hungama", "හුංගම"], label: "Tangalle", lat: 6.0238, lng: 80.7975 },
    { names: ["beliatta", "බෙලිඅත්ත", "walasmulla", "වලස්මුල්ල", "middeniya", "මිද්දෙණිය"], label: "Beliatta", lat: 6.0468, lng: 80.7393 },
    { names: ["hambantota", "හම්බන්තොට"], label: "Hambantota", lat: 6.1246, lng: 81.1185 },
    { names: ["tissamaharama", "thissamaharama", "තිස්සමහාරාමය", "තිස්සමහාරාම", "kirinda"], label: "Tissamaharama", lat: 6.2797, lng: 81.2877 },
    { names: ["ambalantota", "අම්බලන්තොට", "nonagama"], label: "Ambalantota", lat: 6.1242, lng: 81.0226 },
    { names: ["galle", "ගාල්ල", "karapitiya", "කරාපිටිය", "unawatuna", "උණවටුන", "akmeemana"], label: "Galle", lat: 6.0535, lng: 80.221 },
    { names: ["hikkaduwa", "හික්කඩුව", "dodanduwa"], label: "Hikkaduwa", lat: 6.1395, lng: 80.1063 },
    { names: ["ambalangoda", "අම්බලන්ගොඩ", "balapitiya", "බලපිටිය", "kosgoda", "කොස්ගොඩ"], label: "Ambalangoda", lat: 6.2355, lng: 80.0538 },
    { names: ["elpitiya", "ඇල්පිටිය", "karandeniya", "කරන්දෙණිය"], label: "Elpitiya", lat: 6.2869, lng: 80.1612 },
    { names: ["baddegama", "බද්දේගම", "wanduramba", "වඳුරඹ"], label: "Baddegama", lat: 6.1667, lng: 80.1833 },
    { names: ["udugama", "උඩුගම", "neluwa", "නෙළුව", "hiniduma", "හිනිදුම", "tawalama", "තවලම", "neluva"], label: "Udugama", lat: 6.2089, lng: 80.3407 },
    { names: ["ahangama", "අහංගම", "habaraduwa", "හබරාදුව", "koggala", "imaduwa", "ඉමදුව"], label: "Ahangama", lat: 5.9729, lng: 80.3653 },
    { names: ["colombo", "කොළඹ", "කොලඹ", "fort", "pettah", "maradana", "borella", "bambalapitiya", "kollupitiya", "wellawatte", "dematagoda", "kirulapone", "narahenpita", "kotahena"], label: "Colombo", lat: 6.9271, lng: 79.8612 },
    { names: ["dehiwala", "දෙහිවල", "mount lavinia", "ගල්කිස්ස"], label: "Dehiwala", lat: 6.8402, lng: 79.8712 },
    { names: ["ratmalana", "රත්මලාන"], label: "Ratmalana", lat: 6.8211, lng: 79.8782 },
    { names: ["moratuwa", "මොරටුව"], label: "Moratuwa", lat: 6.773, lng: 79.8816 },
    { names: ["panadura", "පානදුර"], label: "Panadura", lat: 6.7132, lng: 79.9026 },
    { names: ["wadduwa", "වාද්දුව"], label: "Wadduwa", lat: 6.6638, lng: 79.9286 },
    { names: ["kalutara", "කළුතර"], label: "Kalutara", lat: 6.5854, lng: 79.9607 },
    { names: ["beruwala", "බේරුවල"], label: "Beruwala", lat: 6.479, lng: 79.9827 },
    { names: ["aluthgama", "අලුත්ගම"], label: "Aluthgama", lat: 6.4342, lng: 79.9994 },
    { names: ["horana", "හොරණ"], label: "Horana", lat: 6.7159, lng: 80.0626 },
    { names: ["matugama", "මතුගම"], label: "Matugama", lat: 6.5227, lng: 80.114 },
    { names: ["bandaragama", "බණ්ඩාරගම"], label: "Bandaragama", lat: 6.7146, lng: 79.989 },
    { names: ["ingiriya", "ඉංගිරිය"], label: "Ingiriya", lat: 6.7436, lng: 80.1683 },
    { names: ["maharagama", "මහරගම"], label: "Maharagama", lat: 6.848, lng: 79.9265 },
    { names: ["nugegoda", "නුගේගොඩ"], label: "Nugegoda", lat: 6.8649, lng: 79.8997 },
    { names: ["kotte", "කෝට්ටේ", "battaramulla", "බත්තරමුල්ල", "rajagiriya", "රාජගිරිය"], label: "Sri Jayawardenepura Kotte", lat: 6.8905, lng: 79.9182 },
    { names: ["malabe", "මාලබේ"], label: "Malabe", lat: 6.9061, lng: 79.9616 },
    { names: ["kaduwela", "කඩුවෙල"], label: "Kaduwela", lat: 6.9357, lng: 79.9843 },
    { names: ["homagama", "හෝමාගම"], label: "Homagama", lat: 6.844, lng: 80.0024 },
    { names: ["kottawa", "කොට්ටාව"], label: "Kottawa", lat: 6.841, lng: 79.9652 },
    { names: ["piliyandala", "පිළියන්දල", "kesbewa", "කැස්බෑව"], label: "Piliyandala", lat: 6.8018, lng: 79.9227 },
    { names: ["boralesgamuwa", "බොරලැස්ගමුව"], label: "Boralesgamuwa", lat: 6.8371, lng: 79.9038 },
    { names: ["padukka", "පාදුක්ක"], label: "Padukka", lat: 6.8472, lng: 80.0919 },
    { names: ["hanwella", "හංවැල්ල"], label: "Hanwella", lat: 6.9094, lng: 80.0836 },
    { names: ["avissawella", "අවිස්සාවේල්ල"], label: "Avissawella", lat: 6.9543, lng: 80.2143 },
    { names: ["kelaniya", "කැලණිය", "peliyagoda", "kiribathgoda", "කිරිබත්ගොඩ"], label: "Kiribathgoda", lat: 6.9793, lng: 79.9288 },
    { names: ["wattala", "වත්තල"], label: "Wattala", lat: 6.9892, lng: 79.8917 },
    { names: ["kadawatha", "කඩවත", "ragama", "රාගම"], label: "Kadawatha", lat: 7.0019, lng: 79.9519 },
    { names: ["ja-ela", "jaela", "ජා-ඇල", "ජා ඇල", "kandana", "කඳාන"], label: "Ja-Ela", lat: 7.0744, lng: 79.8919 },
    { names: ["negombo", "මීගමුව", "katunayake", "කටුනායක", "seeduwa"], label: "Negombo", lat: 7.2008, lng: 79.8737 },
    { names: ["gampaha", "ගම්පහ"], label: "Gampaha", lat: 7.0917, lng: 79.9942 },
    { names: ["minuwangoda", "මිනුවන්ගොඩ"], label: "Minuwangoda", lat: 7.1667, lng: 79.95 },
    { names: ["veyangoda", "වේයන්ගොඩ"], label: "Veyangoda", lat: 7.1526, lng: 80.0561 },
    { names: ["nittambuwa", "නිට්ටඹුව"], label: "Nittambuwa", lat: 7.1436, lng: 80.0953 },
    { names: ["mirigama", "මීරිගම"], label: "Mirigama", lat: 7.2439, lng: 80.1286 },
    { names: ["divulapitiya", "දිවුලපිටිය"], label: "Divulapitiya", lat: 7.2242, lng: 79.9972 },
    { names: ["kandy", "මහනුවර", "nuwara", "peradeniya", "පේරාදෙණිය", "katugastota", "කටුගස්තොට"], label: "Kandy", lat: 7.2906, lng: 80.6337 },
    { names: ["gampola", "ගම්පොළ"], label: "Gampola", lat: 7.1643, lng: 80.5696 },
    { names: ["nawalapitiya", "නාවලපිටිය"], label: "Nawalapitiya", lat: 7.0545, lng: 80.5335 },
    { names: ["kadugannawa", "කඩුගන්නාව"], label: "Kadugannawa", lat: 7.2533, lng: 80.5256 },
    { names: ["matale", "මාතලේ"], label: "Matale", lat: 7.4675, lng: 80.6234 },
    { names: ["dambulla", "දඹුල්ල"], label: "Dambulla", lat: 7.8731, lng: 80.6517 },
    { names: ["galewela", "ගලේවෙල"], label: "Galewela", lat: 7.756, lng: 80.5681 },
    { names: ["nuwara eliya", "nuwaraeliya", "නුවරඑළිය"], label: "Nuwara Eliya", lat: 6.9497, lng: 80.7891 },
    { names: ["hatton", "හැටන්"], label: "Hatton", lat: 6.8916, lng: 80.5955 },
    { names: ["talawakele", "තලවාකැලේ"], label: "Talawakele", lat: 6.9372, lng: 80.6579 },
    { names: ["kurunegala", "කුරුණෑගල"], label: "Kurunegala", lat: 7.4818, lng: 80.3609 },
    { names: ["kuliyapitiya", "කුලියාපිටිය"], label: "Kuliyapitiya", lat: 7.4688, lng: 80.0401 },
    { names: ["narammala", "නාරම්මල"], label: "Narammala", lat: 7.4316, lng: 80.2145 },
    { names: ["polgahawela", "පොල්ගහවෙල"], label: "Polgahawela", lat: 7.3358, lng: 80.3005 },
    { names: ["mawathagama", "මාවතගම"], label: "Mawathagama", lat: 7.4319, lng: 80.4437 },
    { names: ["wariyapola", "වාරියපොළ"], label: "Wariyapola", lat: 7.6242, lng: 80.2446 },
    { names: ["nikaweratiya", "නිකවැරටිය"], label: "Nikaweratiya", lat: 7.745, lng: 80.1149 },
    { names: ["puttalam", "පුත්තලම"], label: "Puttalam", lat: 8.0362, lng: 79.8283 },
    { names: ["chilaw", "හලාවත"], label: "Chilaw", lat: 7.5758, lng: 79.7953 },
    { names: ["wennappuwa", "වෙන්නප්පුව", "marawila", "මාරවිල", "dankotuwa", "දංකොටුව"], label: "Wennappuwa", lat: 7.3563, lng: 79.8396 },
    { names: ["anuradhapura", "අනුරාධපුර", "අනුරාධපුරය"], label: "Anuradhapura", lat: 8.3114, lng: 80.4037 },
    { names: ["kekirawa", "කැකිරාව"], label: "Kekirawa", lat: 8.0419, lng: 80.5974 },
    { names: ["tambuttegama", "thabuttegama", "තඹුත්තේගම"], label: "Thambuttegama", lat: 8.1516, lng: 80.2966 },
    { names: ["medawachchiya", "මැදවච්චිය"], label: "Medawachchiya", lat: 8.5382, lng: 80.4918 },
    { names: ["polonnaruwa", "පොළොන්නරුව", "kaduruwela", "කදුරුවෙල"], label: "Polonnaruwa", lat: 7.9403, lng: 81.0188 },
    { names: ["hingurakgoda", "හිඟුරක්ගොඩ"], label: "Hingurakgoda", lat: 8.0405, lng: 80.9554 },
    { names: ["ratnapura", "rathnapura", "රත්නපුර", "රත්නපුරය"], label: "Ratnapura", lat: 6.6828, lng: 80.3992 },
    { names: ["pelmadulla", "පැල්මඩුල්ල"], label: "Pelmadulla", lat: 6.625, lng: 80.5333 },
    { names: ["balangoda", "බලංගොඩ"], label: "Balangoda", lat: 6.6476, lng: 80.6996 },
    { names: ["embilipitiya", "ඇඹිලිපිටිය"], label: "Embilipitiya", lat: 6.3426, lng: 80.8495 },
    { names: ["rakwana", "රක්වාන"], label: "Rakwana", lat: 6.4694, lng: 80.6164 },
    { names: ["eheliyagoda", "ඇහැලියගොඩ"], label: "Eheliyagoda", lat: 6.8433, lng: 80.2647 },
    { names: ["kuruwita", "කුරුවිට"], label: "Kuruwita", lat: 6.7745, lng: 80.3699 },
    { names: ["kahawatta", "කහවත්ත"], label: "Kahawatta", lat: 6.5781, lng: 80.5736 },
    { names: ["godakawela", "ගොඩකවෙල"], label: "Godakawela", lat: 6.5162, lng: 80.6461 },
    { names: ["suriyawewa", "සූරියවැව"], label: "Suriyawewa", lat: 6.3144, lng: 81.0031 },
    { names: ["kegalle", "කෑගල්ල"], label: "Kegalle", lat: 7.2513, lng: 80.3464 },
    { names: ["mawanella", "මාවනැල්ල"], label: "Mawanella", lat: 7.2529, lng: 80.4454 },
    { names: ["warakapola", "වරකාපොල"], label: "Warakapola", lat: 7.2272, lng: 80.1972 },
    { names: ["ruwanwella", "රුවන්වැල්ල"], label: "Ruwanwella", lat: 7.0439, lng: 80.2544 },
    { names: ["deraniyagala", "දැරණියගල"], label: "Deraniyagala", lat: 6.9244, lng: 80.3367 },
    { names: ["badulla", "බදුල්ල"], label: "Badulla", lat: 6.9934, lng: 81.055 },
    { names: ["bandarawela", "බණ්ඩාරවෙල"], label: "Bandarawela", lat: 6.8304, lng: 80.9854 },
    { names: ["haputale", "හපුතලේ"], label: "Haputale", lat: 6.7684, lng: 80.9587 },
    { names: ["welimada", "වැලිමඩ"], label: "Welimada", lat: 6.9006, lng: 80.9092 },
    { names: ["mahiyanganaya", "මහියංගණය"], label: "Mahiyanganaya", lat: 7.3304, lng: 81.0005 },
    { names: ["passara", "පස්සර"], label: "Passara", lat: 6.9412, lng: 81.1489 },
    { names: ["monaragala", "moneragala", "මොණරාගල"], label: "Monaragala", lat: 6.8728, lng: 81.3507 },
    { names: ["wellawaya", "වැල්ලවාය"], label: "Wellawaya", lat: 6.7369, lng: 81.1028 },
    { names: ["buttala", "බුත්තල"], label: "Buttala", lat: 6.7536, lng: 81.2422 },
    { names: ["bibile", "බිබිල"], label: "Bibile", lat: 7.1586, lng: 81.2233 },
    { names: ["kataragama", "කතරගම"], label: "Kataragama", lat: 6.4134, lng: 81.3327 },
    { names: ["jaffna", "යාපනය"], label: "Jaffna", lat: 9.6615, lng: 80.0255 },
    { names: ["chavakachcheri"], label: "Chavakachcheri", lat: 9.6619, lng: 80.1656 },
    { names: ["kilinochchi", "කිලිනොච්චි"], label: "Kilinochchi", lat: 9.3803, lng: 80.377 },
    { names: ["vavuniya", "වව්නියාව"], label: "Vavuniya", lat: 8.7542, lng: 80.4982 },
    { names: ["mannar", "මන්නාරම"], label: "Mannar", lat: 8.981, lng: 79.9044 },
    { names: ["mullaitivu", "මුලතිව්"], label: "Mullaitivu", lat: 9.2671, lng: 80.8142 },
    { names: ["batticaloa", "මඩකලපුව"], label: "Batticaloa", lat: 7.731, lng: 81.6747 },
    { names: ["kalmunai", "කල්මුණේ"], label: "Kalmunai", lat: 7.4167, lng: 81.8167 },
    { names: ["ampara", "අම්පාර"], label: "Ampara", lat: 7.2912, lng: 81.6724 },
    { names: ["trincomalee", "ත්‍රිකුණාමලය"], label: "Trincomalee", lat: 8.5874, lng: 81.2152 },
    { names: ["kantale", "කන්තලේ"], label: "Kantale", lat: 8.3667, lng: 81.0 },
  ];

  const geocodePlaceCache = new Map<string, { lat: number; lng: number; label: string; precise: boolean } | null>();
  const routeDistanceCache = new Map<string, { distanceKm: number; source: string }>();

  const normalizeLocationTokens = (val: string): string =>
    String(val || "")
      .trim()
      .toLowerCase()
      .replace(/ණ/g, "න")
      .replace(/ළ/g, "ල")
      .replace(/ශ/g, "ෂ");

  const matchSriLankaTown = (addressText: string): { lat: number; lng: number; label: string } | null => {
    const raw = String(addressText || "").trim().toLowerCase();
    if (!raw) return null;
    const rawNorm = normalizeLocationTokens(raw);
    const segments = raw
      .split(/[,\n/|]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .reverse();
    const candidates = [...segments, raw];
    for (const seg of candidates) {
      const segNorm = normalizeLocationTokens(seg);
      for (const town of SL_TOWN_COORDS) {
        for (const alias of town.names) {
          const aliasNorm = normalizeLocationTokens(alias);
          if (seg === alias || segNorm === aliasNorm) {
            return { lat: town.lat, lng: town.lng, label: town.label };
          }
          const isAscii = /^[a-z0-9\s-]+$/.test(alias);
          if (isAscii) {
            const re = new RegExp(`(?:^|[^a-z])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z])`, "i");
            if (re.test(seg)) {
              return { lat: town.lat, lng: town.lng, label: town.label };
            }
          } else if (seg.includes(alias) || segNorm.includes(aliasNorm) || rawNorm.includes(aliasNorm)) {
            return { lat: town.lat, lng: town.lng, label: town.label };
          }
        }
      }
    }
    return null;
  };

  const resolveSriLankaCoordinates = async (
    rawAddress: string
  ): Promise<{ lat: number; lng: number; label: string; precise: boolean } | null> => {
    const trimmed = String(rawAddress || "").trim();
    if (!trimmed) return null;
    const cacheKey = trimmed.toLowerCase();
    if (geocodePlaceCache.has(cacheKey)) {
      return geocodePlaceCache.get(cacheKey) || null;
    }

    const gazetteerHit = matchSriLankaTown(trimmed);

    // If address contains specific street/house details, try fast Nominatim lookup first with fallback to gazetteer
    if (trimmed.length >= 4) {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 2200);
        const query = trimmed.toLowerCase().includes("sri lanka") ? trimmed : `${trimmed}, Sri Lanka`;
        const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=lk&limit=1&q=${encodeURIComponent(query)}`;
        const nomRes = await fetch(url, {
          headers: { "User-Agent": "SahanyaPOS/1.0 (SriLankaStoreDistance)" },
          signal: ctrl.signal,
        });
        clearTimeout(tid);
        if (nomRes.ok) {
          const arr = await nomRes.json();
          if (Array.isArray(arr) && arr[0]?.lat && arr[0]?.lon) {
            const lat = Number(arr[0].lat);
            const lng = Number(arr[0].lon);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              const resObj = {
                lat,
                lng,
                label: gazetteerHit?.label || String(arr[0].display_name || trimmed).split(",")[0].trim(),
                precise: true,
              };
              geocodePlaceCache.set(cacheKey, resObj);
              return resObj;
            }
          }
        }
      } catch {}
    }

    if (gazetteerHit) {
      const resObj = { ...gazetteerHit, precise: false };
      geocodePlaceCache.set(cacheKey, resObj);
      return resObj;
    }

    geocodePlaceCache.set(cacheKey, null);
    return null;
  };

  const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  app.post("/api/online-store/estimate-distance", async (req, res) => {
    try {
      const rawPhone = cleanPhoneNumber(req.body?.storePhone);
      const rawCustomerAddr = String(req.body?.customerAddress || "").trim();
      let storeAddr = String(req.body?.storeAddress || "").trim();
      const storeCity = String(req.body?.storeCity || "").trim();

      if (rawPhone) {
        const effPhone = resolveStorePhoneFromAnyIdentifier(rawPhone) || getEffectiveDatabasePhone(rawPhone);
        const db = readServerDatabase(effPhone);
        const dbAddr = String(db?.settings?.address || "").trim();
        const dbCity = String(db?.settings?.city || "").trim();
        if (!storeAddr && dbAddr) storeAddr = dbAddr;
        if (dbCity && !storeAddr.toLowerCase().includes(dbCity.toLowerCase())) {
          storeAddr = [storeAddr, dbCity].filter(Boolean).join(", ");
        }
      } else if (storeCity && !storeAddr.toLowerCase().includes(storeCity.toLowerCase())) {
        storeAddr = [storeAddr, storeCity].filter(Boolean).join(", ");
      }

      if (!storeAddr || !rawCustomerAddr) {
        return res.json({
          success: true,
          estimated: false,
          distanceKm: null,
          reason: !storeAddr ? "missing_store_address" : "missing_customer_address",
        });
      }

      const pairKey = `${storeAddr.toLowerCase()}__${rawCustomerAddr.toLowerCase()}`;
      const cachedRoute = routeDistanceCache.get(pairKey);
      if (cachedRoute) {
        return res.json({
          success: true,
          estimated: true,
          distanceKm: cachedRoute.distanceKm,
          source: cachedRoute.source,
          matchedStorePlace: matchSriLankaTown(storeAddr)?.label || storeAddr.split(",")[0].trim(),
          matchedCustomerPlace: matchSriLankaTown(rawCustomerAddr)?.label || rawCustomerAddr.split(",")[0].trim(),
        });
      }

      const [origin, dest] = await Promise.all([
        resolveSriLankaCoordinates(storeAddr),
        resolveSriLankaCoordinates(rawCustomerAddr),
      ]);

      if (!origin || !dest) {
        return res.json({
          success: true,
          estimated: false,
          distanceKm: null,
          source: "none",
          matchedStorePlace: origin?.label || undefined,
          matchedCustomerPlace: dest?.label || undefined,
        });
      }

      // Check same-town short local delivery if neither has street precision or coords match closely
      const straightKm = haversineKm(origin.lat, origin.lng, dest.lat, dest.lng);
      let estimatedKm: number | null = null;
      let source = "gazetteer";

      if (straightKm > 0.2) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 2200);
          const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${dest.lng},${dest.lat}?overview=false`;
          const osrmRes = await fetch(osrmUrl, { signal: ctrl.signal });
          clearTimeout(tid);
          if (osrmRes.ok) {
            const osrmData = await osrmRes.json();
            const meters = Number(osrmData?.routes?.[0]?.distance);
            if (Number.isFinite(meters) && meters > 0) {
              const rawKm = meters / 1000;
              estimatedKm = Math.max(1, rawKm >= 10 ? Math.round(rawKm) : Math.round(rawKm * 2) / 2);
              source = "osrm";
            }
          }
        } catch {}
      }

      if (estimatedKm === null) {
        if (origin.label.toLowerCase() === dest.label.toLowerCase() && straightKm < 1.5) {
          estimatedKm = 2;
          source = "same_town";
        } else {
          // Sri Lankan road network winding factor (~1.32x straight-line distance)
          const roadKm = Math.max(1, straightKm * 1.32);
          estimatedKm = roadKm >= 10 ? Math.round(roadKm) : Math.round(roadKm * 2) / 2;
          source = "gazetteer";
        }
      }

      routeDistanceCache.set(pairKey, { distanceKm: estimatedKm, source });
      return res.json({
        success: true,
        estimated: true,
        distanceKm: estimatedKm,
        source,
        matchedStorePlace: origin.label,
        matchedCustomerPlace: dest.label,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Helper: Parse formatted numbers cleanly (handles comma-formatted strings)
  const parseNumericSafe = (val: any): number => {
    if (typeof val === "number") return isFinite(val) ? val : 0;
    if (typeof val === "string") {
      const cleaned = val.replace(/,/g, "").trim();
      const n = Number(cleaned);
      return isFinite(n) ? n : 0;
    }
    return 0;
  };

  // Helper: Resolve effective item stock quantity matching POS authoritative stock
  const getEffectiveItemStock = (it: any): number => {
    if (!it) return 0;
    const rawStockVal = it.stockQuantity;
    const hasExplicitStock =
      rawStockVal !== undefined &&
      rawStockVal !== null &&
      String(rawStockVal).trim() !== "";
    let stockQty = hasExplicitStock ? parseNumericSafe(rawStockVal) : 0;
    if (stockQty <= 0 && Array.isArray(it.batches) && it.batches.length > 0) {
      stockQty = it.batches.reduce(
        (s: number, b: any) => s + parseNumericSafe(b?.quantity) + parseNumericSafe(b?.freeQuantity),
        0
      );
    }
    if (stockQty <= 0 && parseNumericSafe(it.freeQuantity) > 0) {
      stockQty = parseNumericSafe(it.freeQuantity);
    }
    return Math.max(0, Math.round(stockQty * 1000) / 1000);
  };

  // Helper: Total quantity of an item currently reserved in UNCONFIRMED ('pending') orders
  const getPendingReservedForItem = (ordersList: any[], invItem: any): number => {
    if (!Array.isArray(ordersList) || !invItem) return 0;
    let reserved = 0;
    for (const ord of ordersList) {
      if (!ord || ord.status !== "pending" || !Array.isArray(ord.items)) continue;
      for (const oi of ord.items) {
        if (!oi) continue;
        const idMatch = oi.itemId && invItem.id && String(oi.itemId) === String(invItem.id);
        const bcMatch = oi.barcode && invItem.barcode && String(oi.barcode) === String(invItem.barcode);
        if (idMatch || bcMatch) {
          reserved += Math.max(0, Number(oi.quantity) || 0);
        }
      }
    }
    return Math.round(reserved * 1000) / 1000;
  };

  // Helper: Authoritatively deduct or restore inventory stock for an online order
  const adjustDbInventoryForOrder = (db: any, order: any, direction: "deduct" | "restore", isoTimestamp: string): any[] => {
    if (!db || !Array.isArray(db.items) || !order || !Array.isArray(order.items)) return [];
    const changedItems: any[] = [];
    db.items = db.items.map((invItem: any) => {
      if (!invItem) return invItem;
      const matchedLines = order.items.filter(
        (oi: any) =>
          oi &&
          ((oi.itemId && invItem.id && String(oi.itemId) === String(invItem.id)) ||
            (oi.barcode && invItem.barcode && String(oi.barcode) === String(invItem.barcode)))
      );
      if (matchedLines.length === 0) return invItem;

      const totalQty = matchedLines.reduce((s: number, oi: any) => s + Math.max(0, Number(oi.quantity) || 0), 0);
      if (totalQty <= 0) return invItem;

      const currentStock = getEffectiveItemStock(invItem);
      const nextStock =
        direction === "deduct"
          ? Math.max(0, Math.round((currentStock - totalQty) * 1000) / 1000)
          : Math.round((currentStock + totalQty) * 1000) / 1000;

      let updatedBatches = invItem.batches;
      if (Array.isArray(invItem.batches) && invItem.batches.length > 0) {
        if (direction === "deduct") {
          let remainingToDeduct = totalQty;
          updatedBatches = invItem.batches.map((b: any) => {
            if (!b || remainingToDeduct <= 0) return b;
            let bQty = Math.max(0, Number(b.quantity) || 0);
            let bFree = Math.max(0, Number(b.freeQuantity) || 0);
            if (bQty > 0) {
              const take = Math.min(bQty, remainingToDeduct);
              bQty = Math.round((bQty - take) * 1000) / 1000;
              remainingToDeduct = Math.round((remainingToDeduct - take) * 1000) / 1000;
            }
            if (remainingToDeduct > 0 && bFree > 0) {
              const takeFree = Math.min(bFree, remainingToDeduct);
              bFree = Math.round((bFree - takeFree) * 1000) / 1000;
              remainingToDeduct = Math.round((remainingToDeduct - takeFree) * 1000) / 1000;
            }
            return { ...b, quantity: bQty, freeQuantity: bFree };
          });
        } else {
          updatedBatches = invItem.batches.map((b: any, bIdx: number) =>
            bIdx === 0
              ? { ...b, quantity: Math.round(((Number(b?.quantity) || 0) + totalQty) * 1000) / 1000 }
              : b
          );
        }
      }

      const nextItem = {
        ...invItem,
        stockQuantity: nextStock,
        ...(Array.isArray(updatedBatches) ? { batches: updatedBatches } : {}),
        updatedAt: isoTimestamp,
      };
      changedItems.push(nextItem);
      return nextItem;
    });
    return changedItems;
  };

  // 2. Public Online Store Catalog: Includes ALL registered stores (memory cache + disk + registry)
  //    plus pending unconfirmed-order stock reservation accounting so orders never exceed stock.
  app.get("/api/online-store/catalog", (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      const files = fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR) : [];
      const catalogSig =
        `v${onlineCatalogVersion}|c${dbCacheByPhone.size}|` +
        files
          .filter((f) => f.endsWith(".json"))
          .sort()
          .map((f) => {
            try {
              return `${f}:${fs.statSync(path.join(DATA_DIR, f)).mtimeMs}`;
            } catch {
              return f;
            }
          })
          .join("|");

      if (onlineCatalogCache && onlineCatalogCache.sig === catalogSig) {
        const cachedPayload = onlineCatalogCache.payload;
        const freshStores = (cachedPayload.stores || []).map((st: any) => ({
          ...st,
          isOnline: computeStoreOnlineStatus(st.storePhone, dbCacheByPhone.get(st.storePhone)),
        }));
        return res.json({ ...cachedPayload, stores: freshStores });
      }

      const registry = readAccountsRegistry();
      const deletedPhones = readDeletedStorePhones();
      const deletedSet = new Set(deletedPhones);
      const seenPhones = new Set<string>();
      const stores: any[] = [];
      const products: any[] = [];

      const collectStoreCatalog = (rawPhone: string, parsed: any) => {
        const storePhone = cleanPhoneNumber(rawPhone);
        if (!storePhone || seenPhones.has(storePhone) || deletedSet.has(storePhone)) return;
        const isPrimaryOrMaster = storePhone === PRIMARY_STORE_PHONE || storePhone === SHARED_STORE_PHONE;
        const regEntry = registry.find((r) => getEffectiveDatabasePhone(r.storePhone) === storePhone);
        const sanitizedRes =
          storePhone !== SHARED_STORE_PHONE
            ? sanitizeNonPrimaryStoreSettings(storePhone, parsed?.settings || {}, regEntry)
            : { settings: parsed?.settings || {}, changed: false, hadLeak: false };
        const settings = sanitizedRes.settings || {};

        // Keep every registered store visible in the directory; hide only products when owner disables Online Store
        const isOnlineStoreEnabled = settings.enableOnlineStore !== false;

        const storeNameSinhala =
          (storePhone === SHARED_STORE_PHONE ? "OD MART" : "") ||
          pickCleanStoreName(
            storePhone,
            settings.storeNameSinhala,
            settings.storeName,
            regEntry?.storeName,
            settings.loginUsername,
            settings.ownerName,
            regEntry?.ownerName
          ) ||
          (storePhone === PRIMARY_STORE_PHONE ? "සහන්‍යා කූල් හවුස් (SAHANYA COOL HOUSE)" : `වෙළඳසැල (${storePhone})`);
        const storeName =
          (storePhone === SHARED_STORE_PHONE ? "OD MART" : "") ||
          pickCleanStoreName(
            storePhone,
            settings.storeName,
            settings.storeNameSinhala,
            regEntry?.storeName,
            settings.ownerName,
            settings.loginUsername,
            regEntry?.ownerName
          ) ||
          storeNameSinhala;

        const displayPhone = String(
          settings.displayPhone || settings.phone || regEntry?.displayPhone || regEntry?.storePhone || storePhone
        ).trim();
        const logoUrl =
          storePhone === SHARED_STORE_PHONE
            ? (settings.logoUrl && settings.logoUrl !== "/sahanya_logo.png" && settings.logoUrl !== "/odmart_logo.svg" ? settings.logoUrl : "/assets/aistudio/image_10ea051__1__2926d5ad.jpg")
            : storePhone === PRIMARY_STORE_PHONE
            ? (settings.logoUrl && !isMasterLogoPath(settings.logoUrl) ? settings.logoUrl : "/sahanya_logo.png")
            : settings.logoUrl && settings.logoUrl !== "/sahanya_logo.png" && settings.logoUrl !== "/sahanya_logo.svg" && !isMasterLogoPath(settings.logoUrl)
            ? settings.logoUrl
            : "";

        const rawItemsList = (Array.isArray(parsed?.items) ? parsed.items : []).filter((it: any) =>
          isItemBelongingToStoreServer(it, storePhone)
        );
        const rawItems =
          storePhone !== PRIMARY_STORE_PHONE
            ? stripLeakedSahanyaItems(storePhone, rawItemsList, !isPrimaryOrMaster && sanitizedRes.hadLeak).items
            : rawItemsList;
        const storeOrders = Array.isArray(parsed?.orders) ? parsed.orders : [];
        const storeProducts: any[] = [];
        let totalStockQty = 0;

        if (isOnlineStoreEnabled) {
          for (const it of rawItems) {
            if (!it || isTestItem(it) || hasLettersInBarcode(it.barcode)) continue;
            if (!isItemBelongingToStoreServer(it, storePhone)) continue;
            if (it.onlineAvailable === false) continue;

            const actualStockQty = getEffectiveItemStock(it);
            let sellingPrice = parseNumericSafe(it.sellingPrice);
            let wholesalePrice = parseNumericSafe(it.wholesalePrice);
            if (Array.isArray(it.batches) && it.batches.length > 0) {
              if (sellingPrice <= 0) {
                const activeBatch =
                  it.batches.find(
                    (b: any) =>
                      parseNumericSafe(b?.sellingPrice) > 0 &&
                      parseNumericSafe(b?.quantity) + parseNumericSafe(b?.freeQuantity) > 0
                  ) || it.batches.find((b: any) => parseNumericSafe(b?.sellingPrice) > 0);
                if (activeBatch) sellingPrice = parseNumericSafe(activeBatch.sellingPrice);
              }
              if (wholesalePrice <= 0) {
                const activeWholesaleBatch =
                  it.batches.find(
                    (b: any) =>
                      parseNumericSafe(b?.wholesalePrice) > 0 &&
                      parseNumericSafe(b?.quantity) + parseNumericSafe(b?.freeQuantity) > 0
                  ) || it.batches.find((b: any) => parseNumericSafe(b?.wholesalePrice) > 0);
                if (activeWholesaleBatch) wholesalePrice = parseNumericSafe(activeWholesaleBatch.wholesalePrice);
              }
            }
            if (actualStockQty <= 0 || (sellingPrice <= 0 && wholesalePrice <= 0)) continue;

            const pendingReserved = getPendingReservedForItem(storeOrders, it);
            const availableToOrder = Math.max(0, Math.round((actualStockQty - pendingReserved) * 1000) / 1000);
            totalStockQty += availableToOrder;

            const isStoreWholesaleActive = Boolean(settings.enableWholesaleTab);
            const cleanWholesaleTiers = Array.isArray(it.wholesaleTiers)
              ? it.wholesaleTiers
                  .map((t: any) => ({
                    id: String(t?.id || `tier-${Math.random().toString(36).slice(2, 7)}`),
                    minQty: parseNumericSafe(t?.minQty),
                    unitPrice: parseNumericSafe(t?.unitPrice),
                  }))
                  .filter((t: any) => t.minQty > 0 && t.unitPrice > 0)
                  .sort((a: any, b: any) => a.minQty - b.minQty)
              : [];
            const itemParticipatesInWholesale =
              it.wholesaleEnabled === true ||
              (it.wholesaleEnabled !== false &&
                (wholesalePrice > 0 || cleanWholesaleTiers.length > 0));

            const safeProduct = {
              id: String(it.id),
              storePhone,
              storeName: storeName || storeNameSinhala,
              storeNameSinhala: storeNameSinhala || storeName,
              storeLogoUrl: logoUrl,
              storeAddress: String(settings.address || "").trim(),
              storePhoneDisplay: displayPhone,
              barcode: String(it.barcode || ""),
              nameSinhala: String(it.nameSinhala || it.nameEnglish || "භාණ්ඩය").trim(),
              nameEnglish: String(it.nameEnglish || "").trim(),
              category: String(it.category || "Groceries & Other"),
              unit: String(it.unit || "pcs"),
              netWeightVolume: it.netWeightVolume ? String(it.netWeightVolume) : undefined,
              isWeighed: Boolean(it.isWeighed),
              sellingPrice: Math.max(0, sellingPrice),
              wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
              wholesaleEnabled: isStoreWholesaleActive ? Boolean(itemParticipatesInWholesale) : false,
              wholesaleTiers:
                isStoreWholesaleActive && itemParticipatesInWholesale && cleanWholesaleTiers.length > 0
                  ? cleanWholesaleTiers
                  : undefined,
              stockQuantity: availableToOrder,
              actualStockQuantity: actualStockQty,
              reservedPendingQuantity: pendingReserved,
              imageUrl:
                typeof it.imageUrl === "string" && it.imageUrl.trim()
                  ? it.imageUrl.trim()
                  : undefined,
            };
            storeProducts.push(safeProduct);
            products.push(safeProduct);
          }
        }

        seenPhones.add(storePhone);
        stores.push({
          storePhone,
          storeName: storeName || storeNameSinhala,
          storeNameSinhala: storeNameSinhala || storeName,
          address: String(settings.address || "").trim(),
          city: String(settings.city || "").trim(),
          displayPhone,
          whatsapp: String(settings.whatsapp || displayPhone).trim(),
          logoUrl,
          tagline: String(settings.tagline || "").trim(),
          itemCount: storeProducts.length,
          totalItemTypes: rawItems.length,
          totalStockQuantity: Math.round(totalStockQty * 1000) / 1000,
          enableOnlineStore: isOnlineStoreEnabled,
          enableWholesaleTab: Boolean(settings.enableWholesaleTab),
          isOnline: computeStoreOnlineStatus(storePhone, parsed),
          lastSyncedAt: parsed?.lastSyncedAt || regEntry?.createdAt || "",
          paymentQrUrl: typeof settings.paymentQrUrl === "string" ? settings.paymentQrUrl : "",
          bankName: String(settings.bankName || "").trim(),
          bankAccountNumber: String(settings.bankAccountNumber || "").trim(),
          bankAccountName: String(settings.bankAccountName || "").trim(),
          bankBranch: String(settings.bankBranch || "").trim(),
          bankDetailsUpdatedAt: String(settings.bankDetailsUpdatedAt || "").trim(),
          storeDetailsUpdatedAt: String(settings.storeDetailsUpdatedAt || "").trim(),
          acceptsCardPayments: settings.acceptsCardPayments !== false,
          acceptsQrPayments: settings.acceptsQrPayments !== false,
          ...(settings.deliveryRates ? { deliveryRates: settings.deliveryRates } : {}),
        });
      };

      // 1. Collect from in-memory dbCacheByPhone FIRST (guaranteed freshest even before async disk flush completes)
      for (const [cachedPhone, cachedDb] of dbCacheByPhone.entries()) {
        try {
          collectStoreCatalog(cachedPhone, cachedDb);
        } catch {}
      }

      // 2. Collect from store database JSON files on disk (prefer primary file first, alias/fallback files last)
      const sortedFiles = [...files].sort((a, b) => {
        const rank = (f: string) => {
          if (f === `store_database_${PRIMARY_STORE_PHONE}.json`) return 0;
          if (f === `store_database_${SHARED_STORE_PHONE}.json`) return 2;
          if (f === "store_database.json") return 3;
          return 1;
        };
        const ra = rank(a);
        const rb = rank(b);
        if (ra !== rb) return ra - rb;
        return a.localeCompare(b);
      });

      for (const file of sortedFiles) {
        if (!file.endsWith(".json")) continue;
        let storePhone = "";
        if (file.startsWith("store_database_") && file.endsWith(".json")) {
          storePhone = file.replace("store_database_", "").replace(".json", "");
        } else if (file === "store_database.json") {
          storePhone = PRIMARY_STORE_PHONE;
        } else {
          continue;
        }
        storePhone = getEffectiveDatabasePhone(storePhone);
        if (!storePhone || seenPhones.has(storePhone) || deletedSet.has(storePhone)) continue;

        try {
          const parsed =
            dbCacheByPhone.get(storePhone) ||
            JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf-8"));
          collectStoreCatalog(storePhone, parsed);
        } catch {}
      }

      // 3. Also include any registered store in accounts registry that does not yet have a DB file on disk
      for (const reg of registry) {
        const regPhone = cleanPhoneNumber(reg?.storePhone);
        if (!regPhone || seenPhones.has(regPhone) || deletedSet.has(regPhone)) continue;
        seenPhones.add(regPhone);
        const sName =
          regPhone === SHARED_STORE_PHONE
            ? "OD MART"
            : pickCleanStoreName(regPhone, reg.storeName, reg.ownerName) || `වෙළඳසැල (${regPhone})`;
        stores.push({
          storePhone: regPhone,
          storeName: sName,
          storeNameSinhala: sName,
          address: "",
          city: "",
          displayPhone: String(reg.displayPhone || reg.storePhone || regPhone).trim(),
          whatsapp: String(reg.displayPhone || reg.storePhone || regPhone).trim(),
          logoUrl:
            regPhone === SHARED_STORE_PHONE
              ? "/assets/aistudio/image_10ea051__1__2926d5ad.jpg"
              : regPhone === PRIMARY_STORE_PHONE
              ? "/sahanya_logo.png"
              : "",
          tagline: "",
          itemCount: 0,
          totalItemTypes: 0,
          totalStockQuantity: 0,
          enableOnlineStore: true,
          isOnline: computeStoreOnlineStatus(regPhone),
          lastSyncedAt: reg.createdAt || "",
          paymentQrUrl: "",
          bankName: "",
          bankAccountNumber: "",
          bankAccountName: "",
          bankBranch: "",
          acceptsCardPayments: true,
          acceptsQrPayments: true,
        });
      }

      // 4. Cross-key deduplication: merge any duplicate entries representing the exact same store
      //    (e.g. virtual 88xxxxxxxx ID vs real displayPhone 07xxxxxxxx, or duplicate registry/partition entries)
      const isCatalogPlaceholderName = (raw?: string): boolean => {
        const t = String(raw || "").trim();
        return (
          !t ||
          t === "මගේ වෙළඳසැල" ||
          t.startsWith("වෙළඳසැල (") ||
          t.startsWith("ගබඩාව (") ||
          t.startsWith("Store (") ||
          t.startsWith("Store ")
        );
      };
      const normCatalogName = (s: any): string => {
        const raw = String(s?.storeNameSinhala || s?.storeName || "").trim();
        if (isCatalogPlaceholderName(raw)) return "";
        return raw.replace(/\s+/g, " ").toLowerCase();
      };
      const isVirtual88Id = (p: string): boolean => /^88\d{8}$/.test(p);

      const areCatalogStoresSameBusiness = (a: any, b: any): boolean => {
        const idA = cleanPhoneNumber(a?.storePhone);
        const idB = cleanPhoneNumber(b?.storePhone);
        if (!idA || !idB) return false;
        if (idA === idB) return true;
        if (idA === SHARED_STORE_PHONE || idB === SHARED_STORE_PHONE) return false;

        // Distinct non-virtual phone numbers are strictly separate stores
        if (!isVirtual88Id(idA) && !isVirtual88Id(idB)) return false;

        const dispA = cleanPhoneNumber(a?.displayPhone);
        const dispB = cleanPhoneNumber(b?.displayPhone);
        if (dispA.length >= 9 && dispA === idB) return true;
        if (dispB.length >= 9 && dispB === idA) return true;

        const nameA = normCatalogName(a);
        const nameB = normCatalogName(b);

        if (dispA.length >= 9 && dispB.length >= 9 && dispA === dispB) {
          if ((nameA && nameB && nameA === nameB) || !nameA || !nameB) {
            return true;
          }
        }

        if (nameA && nameB && nameA === nameB) {
          const hasRealDispA = dispA.length >= 9 && !isVirtual88Id(dispA);
          const hasRealDispB = dispB.length >= 9 && !isVirtual88Id(dispB);
          if (hasRealDispA && hasRealDispB && dispA !== dispB) return false;
          if (!hasRealDispA || !hasRealDispB) {
            return true;
          }
        }
        return false;
      };

      const dedupedStores: any[] = [];
      const remapStorePhone = new Map<string, string>();
      const prodsByCanonicalPhone = new Map<string, any[]>();
      for (const p of products) {
        const sp = cleanPhoneNumber(p?.storePhone);
        if (!sp) continue;
        const arr = prodsByCanonicalPhone.get(sp) || [];
        arr.push(p);
        prodsByCanonicalPhone.set(sp, arr);
      }

      for (const st of stores) {
        const stPhone = cleanPhoneNumber(st.storePhone);
        const matchIdx = dedupedStores.findIndex((u) => areCatalogStoresSameBusiness(u, st));
        if (matchIdx < 0) {
          dedupedStores.push(st);
          remapStorePhone.set(stPhone, stPhone);
          continue;
        }

        const existing = dedupedStores[matchIdx];
        const exPhone = cleanPhoneNumber(existing.storePhone);
        const exProds = prodsByCanonicalPhone.get(exPhone) || [];
        const inProds = prodsByCanonicalPhone.get(stPhone) || [];

        const exScore =
          (exPhone === PRIMARY_STORE_PHONE ? 50000 : 0) +
          exProds.length * 100 +
          (!isVirtual88Id(exPhone) ? 20 : 0) +
          (normCatalogName(existing) ? 10 : 0) +
          (existing.logoUrl ? 5 : 0);
        const inScore =
          (stPhone === PRIMARY_STORE_PHONE ? 50000 : 0) +
          inProds.length * 100 +
          (!isVirtual88Id(stPhone) ? 20 : 0) +
          (normCatalogName(st) ? 10 : 0) +
          (st.logoUrl ? 5 : 0);

        const primary = inScore > exScore ? st : existing;
        const secondary = inScore > exScore ? existing : st;
        const winPhone = cleanPhoneNumber(primary.storePhone);
        const losePhone = cleanPhoneNumber(secondary.storePhone);

        const mergedStoreName = !isCatalogPlaceholderName(primary.storeName)
          ? primary.storeName
          : !isCatalogPlaceholderName(secondary.storeName)
          ? secondary.storeName
          : primary.storeName || secondary.storeName;
        const mergedStoreNameSi = !isCatalogPlaceholderName(primary.storeNameSinhala)
          ? primary.storeNameSinhala
          : !isCatalogPlaceholderName(secondary.storeNameSinhala)
          ? secondary.storeNameSinhala
          : primary.storeNameSinhala || mergedStoreName;
        const dispP = cleanPhoneNumber(primary.displayPhone);
        const dispS = cleanPhoneNumber(secondary.displayPhone);
        const mergedDisp =
          dispP && !isVirtual88Id(dispP)
            ? primary.displayPhone
            : dispS && !isVirtual88Id(dispS)
            ? secondary.displayPhone
            : primary.displayPhone || secondary.displayPhone || winPhone;
        const mergedLogo = primary.logoUrl || secondary.logoUrl || "";
        const pDetTs = primary.storeDetailsUpdatedAt ? new Date(primary.storeDetailsUpdatedAt).getTime() || 0 : 0;
        const sDetTs = secondary.storeDetailsUpdatedAt ? new Date(secondary.storeDetailsUpdatedAt).getTime() || 0 : 0;
        const mergedAddr =
          sDetTs > pDetTs && secondary.address
            ? secondary.address
            : pDetTs > sDetTs && primary.address
            ? primary.address
            : primary.address || secondary.address || "";

        // Re-map secondary's products onto winner without duplicates
        const combinedMap = new Map<string, any>();
        for (const p of [...(prodsByCanonicalPhone.get(winPhone) || []), ...(prodsByCanonicalPhone.get(losePhone) || [])]) {
          const pKey = String(p.id || p.barcode || p.nameSinhala || Math.random());
          if (!combinedMap.has(pKey)) {
            combinedMap.set(pKey, {
              ...p,
              storePhone: winPhone,
              storeName: mergedStoreName,
              storeNameSinhala: mergedStoreNameSi,
              storeLogoUrl: mergedLogo,
              storeAddress: mergedAddr,
              storePhoneDisplay: mergedDisp,
            });
          }
        }
        prodsByCanonicalPhone.set(winPhone, Array.from(combinedMap.values()));
        prodsByCanonicalPhone.delete(losePhone);
        remapStorePhone.set(losePhone, winPhone);
        remapStorePhone.set(winPhone, winPhone);

        dedupedStores[matchIdx] = {
          ...secondary,
          ...primary,
          storePhone: winPhone,
          storeName: mergedStoreName,
          storeNameSinhala: mergedStoreNameSi,
          displayPhone: mergedDisp,
          whatsapp: primary.whatsapp || secondary.whatsapp || mergedDisp,
          logoUrl: mergedLogo,
          address: mergedAddr,
          city: (sDetTs > pDetTs && secondary.city) ? secondary.city : (primary.city || secondary.city || ""),
          tagline: (sDetTs > pDetTs && secondary.tagline) ? secondary.tagline : (primary.tagline || secondary.tagline || ""),
          paymentQrUrl: primary.paymentQrUrl || secondary.paymentQrUrl || "",
          bankName: primary.bankName || secondary.bankName || "",
          bankAccountNumber: primary.bankAccountNumber || secondary.bankAccountNumber || "",
          bankAccountName: primary.bankAccountName || secondary.bankAccountName || "",
          bankBranch: primary.bankBranch || secondary.bankBranch || "",
          bankDetailsUpdatedAt: primary.bankDetailsUpdatedAt || secondary.bankDetailsUpdatedAt || "",
          storeDetailsUpdatedAt: sDetTs > pDetTs ? secondary.storeDetailsUpdatedAt : (primary.storeDetailsUpdatedAt || secondary.storeDetailsUpdatedAt || ""),
          deliveryRates: (() => {
            const pDel = primary.deliveryRates;
            const sDel = secondary.deliveryRates;
            if (!pDel && !sDel) return undefined;
            if (!pDel) return sDel;
            if (!sDel) return pDel;
            const pTs = pDel?.updatedAt ? new Date(pDel.updatedAt).getTime() || 0 : 0;
            const sTs = sDel?.updatedAt ? new Date(sDel.updatedAt).getTime() || 0 : 0;
            if (sTs > pTs) return sDel;
            if (pTs > sTs) return pDel;
            const pActive = ["motorcycle", "threewheeler", "lorry", "courier"].filter((k) => Boolean(pDel?.[k]?.enabled)).length;
            const sActive = ["motorcycle", "threewheeler", "lorry", "courier"].filter((k) => Boolean(sDel?.[k]?.enabled)).length;
            return sActive > pActive ? sDel : pDel;
          })(),
          itemCount: combinedMap.size,
        };
      }

      const finalProducts: any[] = [];
      for (const st of dedupedStores) {
        const list = prodsByCanonicalPhone.get(cleanPhoneNumber(st.storePhone)) || [];
        st.itemCount = list.length;
        st.totalStockQuantity = Math.round(list.reduce((s: number, p: any) => s + (Number(p?.stockQuantity) || 0), 0) * 1000) / 1000;
        finalProducts.push(...list);
      }

      const responsePayload = {
        success: true,
        storeCount: dedupedStores.length,
        productCount: finalProducts.length,
        stores: dedupedStores,
        products: finalProducts,
        deletedPhones,
      };
      onlineCatalogCache = { sig: catalogSig, payload: responsePayload };
      const freshStores = dedupedStores.map((st: any) => ({
        ...st,
        isOnline: computeStoreOnlineStatus(st.storePhone, dbCacheByPhone.get(st.storePhone)),
      }));
      res.json({ ...responsePayload, stores: freshStores });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message || "Catalog fetch failed" });
    }
  });

  // 3. Place Multi-Store Order: Splits cart by storePhone and validates available stock (accounting for unconfirmed pending orders)
  app.post("/api/online-store/orders", (req, res) => {
    try {
      const customerName = String(req.body?.customerName || "").trim();
      const customerPhone = String(req.body?.customerPhone || "").trim();
      const customerAddress = String(req.body?.customerAddress || "").trim();
      const fulfillmentMethod = req.body?.fulfillmentMethod === "pickup" ? "pickup" : "delivery";
      const notes = String(req.body?.notes || "").trim();
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (!customerName || customerName.length < 2) {
        return res.status(400).json({ success: false, error: "කරුණාකර ඔබේ නම ඇතුළත් කරන්න." });
      }
      if (!customerPhone || customerPhone.replace(/\D/g, "").length < 9) {
        return res.status(400).json({ success: false, error: "කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න." });
      }
      if (fulfillmentMethod === "delivery" && !customerAddress) {
        return res.status(400).json({ success: false, error: "කරුණාකර බෙදාහැරීමේ ලිපිනය ඇතුළත් කරන්න." });
      }
      if (rawItems.length === 0) {
        return res.status(400).json({ success: false, error: "ඇණවුම් කිරීමට අවම වශයෙන් එක් භාණ්ඩයක්වත් තෝරන්න." });
      }

      // Partition items by normalized target registered storePhone (supporting displayPhone aliases)
      const itemsByStore = new Map<string, any[]>();
      for (const line of rawItems) {
        const sp = resolveStorePhoneFromAnyIdentifier(line?.storePhone);
        const qty = Number(line?.quantity) || 0;
        if (!sp || qty <= 0) continue;
        if (!itemsByStore.has(sp)) itemsByStore.set(sp, []);
        itemsByStore.get(sp)!.push(line);
      }

      if (itemsByStore.size === 0) {
        return res.status(400).json({ success: false, error: "වලංගු භාණ්ඩ හමු නොවීය." });
      }

      const slNow = getSriLankaServerDateTime();
      const createdOrders: any[] = [];
      const rawPaymentByStore =
        req.body?.paymentByStore && typeof req.body.paymentByStore === "object" ? req.body.paymentByStore : {};
      const rawDeliveryByStore =
        req.body?.deliveryByStore && typeof req.body.deliveryByStore === "object" ? req.body.deliveryByStore : {};

      // Validate stock limits (actualStock - pending unconfirmed orders) across all requested stores BEFORE writing
      const preparedStoreWrites: { storePhone: string; db: any; newOrder: any }[] = [];

      for (const [storePhone, storeLines] of itemsByStore.entries()) {
        const db = readServerDatabase(storePhone);
        if (db.settings?.enableOnlineStore === false) {
          continue;
        }
        if (!Array.isArray(db.orders)) db.orders = [];
        const dbItems = Array.isArray(db.items) ? db.items : [];
        const storeDisplayName = String(db.settings?.storeNameSinhala || db.settings?.storeName || storePhone);

        // Track cumulative quantity per item within this order request
        const requestedQtyByItemId = new Map<string, number>();
        const orderItems: any[] = [];
        let orderTotal = 0;

        for (const line of storeLines) {
          const matchedItem = dbItems.find(
            (it: any) => it && (it.id === line.itemId || (line.barcode && it.barcode === line.barcode))
          );
          const itemKey = String(matchedItem?.id || line.itemId || "");
          const quantity = Math.max(0.001, Math.round((Number(line.quantity) || 0) * 1000) / 1000);
          const nextReqSum = Math.round(((requestedQtyByItemId.get(itemKey) || 0) + quantity) * 1000) / 1000;
          requestedQtyByItemId.set(itemKey, nextReqSum);

          if (!matchedItem || matchedItem.onlineAvailable === false) {
            return res.status(400).json({
              success: false,
              error: `"${String(line.nameSinhala || "භාණ්ඩය")}" දැනට ${storeDisplayName} ආයතනයේ තොගයේ නොමැත. කරුණාකර ලැයිස්තුව Refresh කර නැවත පරීක්ෂා කරන්න.`,
            });
          }

          const actualStock = getEffectiveItemStock(matchedItem);
          const pendingReserved = getPendingReservedForItem(db.orders, matchedItem);
          const remainingOrderable = Math.max(0, Math.round((actualStock - pendingReserved) * 1000) / 1000);
          if (actualStock <= 0) {
            return res.status(400).json({
              success: false,
              error: `"${matchedItem.nameSinhala}" සඳහා ${storeDisplayName} ආයතනයේ දැනට පවතින තොග ප්‍රමාණය 0 කි.`,
            });
          }
          if (nextReqSum > remainingOrderable + 0.0001) {
            return res.status(400).json({
              success: false,
              error:
                remainingOrderable <= 0
                  ? `"${matchedItem.nameSinhala}" සඳහා පවතින තොග ප්‍රමාණය තහවුරු නොකළ ඇණවුම් වලින් සම්පූර්ණයෙන්ම වෙන් වී ඇති බැවින් නව ඇණවුම් එක් කළ නොහැක.`
                  : `"${matchedItem.nameSinhala}" සඳහා දැනට ඇණවුම් කළ හැකි උපරිම සීමාව ඉක්මවා ඇත.`,
            });
          }

          let resolvedRetail = matchedItem ? Number(matchedItem.sellingPrice) || 0 : 0;
          let resolvedWholesale = matchedItem ? Number(matchedItem.wholesalePrice) || 0 : 0;
          if (matchedItem && Array.isArray(matchedItem.batches) && matchedItem.batches.length > 0) {
            if (resolvedRetail <= 0) {
              const ab = matchedItem.batches.find((b: any) => Number(b?.sellingPrice) > 0);
              if (ab) resolvedRetail = Number(ab.sellingPrice) || 0;
            }
            if (resolvedWholesale <= 0) {
              const aw = matchedItem.batches.find((b: any) => Number(b?.wholesalePrice) > 0);
              if (aw) resolvedWholesale = Number(aw.wholesalePrice) || 0;
            }
          }
          const storeWholesaleActive = Boolean(db.settings?.enableWholesaleTab);
          const itemWholesaleTiers = Array.isArray(matchedItem?.wholesaleTiers)
            ? matchedItem.wholesaleTiers
                .map((t: any) => ({
                  minQty: parseNumericSafe(t?.minQty),
                  unitPrice: parseNumericSafe(t?.unitPrice),
                }))
                .filter((t: any) => t.minQty > 0 && t.unitPrice > 0)
                .sort((a: any, b: any) => b.minQty - a.minQty)
            : [];
          const itemWholesaleActive =
            storeWholesaleActive &&
            matchedItem &&
            (matchedItem.wholesaleEnabled === true ||
              (matchedItem.wholesaleEnabled !== false &&
                (resolvedWholesale > 0 || itemWholesaleTiers.length > 0)));
          const matchedTier =
            itemWholesaleActive && itemWholesaleTiers.length > 0
              ? itemWholesaleTiers.find((t: any) => quantity >= t.minQty)
              : undefined;

          const baseUnitPrice =
            resolvedRetail > 0
              ? resolvedRetail
              : resolvedWholesale > 0
              ? resolvedWholesale
              : Number(line.unitPrice) || 0;
          const unitPrice = matchedTier
            ? Math.round(matchedTier.unitPrice * 100) / 100
            : baseUnitPrice;
          const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
          orderTotal += lineTotal;

          orderItems.push({
            itemId: String(matchedItem?.id || line.itemId || ""),
            barcode: String(matchedItem?.barcode || line.barcode || ""),
            nameSinhala: String(matchedItem?.nameSinhala || line.nameSinhala || "භාණ්ඩය"),
            nameEnglish: String(matchedItem?.nameEnglish || line.nameEnglish || ""),
            unit: String(matchedItem?.unit || line.unit || "pcs"),
            isWeighed: Boolean(matchedItem?.isWeighed ?? line.isWeighed),
            unitPrice,
            quantity,
            lineTotal,
          });
        }

        if (orderItems.length === 0) continue;

        const datePart = slNow.dateStr.replace(/-/g, "");
        const seq = String(db.orders.length + 1).padStart(4, "0");
        const orderNumber = `ORD-${datePart}-${seq}`;

        const storePhoneDisplay = String(db.settings?.displayPhone || db.settings?.phone || storePhone).trim();
        const storePayInfo =
          rawPaymentByStore[storePhone] ||
          rawPaymentByStore[storePhoneDisplay] ||
          rawPaymentByStore[String(storeLines[0]?.storePhone || "")] ||
          {};
        const rawPayMethod = String(storePayInfo?.paymentMethod || req.body?.paymentMethod || "").trim();
        if (rawPayMethod !== "card" && rawPayMethod !== "qr") {
          return res.status(400).json({
            success: false,
            error: "Online ඇණවුම් සඳහා බැංකු කාඩ් හෝ QR Scan මඟින් පමණක් ගෙවීම් කළ හැක.",
          });
        }
        const resolvedPaymentMethod: "card" | "qr" = rawPayMethod === "qr" ? "qr" : "card";
        const resolvedPaymentStatus: "paid" | "pending" = "paid";
        const sanitizedLast4 = String(storePayInfo?.cardLast4 || "")
          .replace(/\D/g, "")
          .slice(-4);
        const cardBrand = String(storePayInfo?.cardBrand || "").trim().slice(0, 24);
        const paymentReference = String(
          storePayInfo?.paymentReference ||
            (resolvedPaymentMethod === "card"
              ? `CARD-${Date.now().toString().slice(-6)}`
              : resolvedPaymentMethod === "qr"
              ? `QR-${Date.now().toString().slice(-6)}`
              : "")
        )
          .trim()
          .slice(0, 64);

        const storeDeliveryInfo =
          rawDeliveryByStore[storePhone] ||
          rawDeliveryByStore[storePhoneDisplay] ||
          rawDeliveryByStore[String(storeLines[0]?.storePhone || "")] ||
          null;
        let resolvedDeliveryFee = 0;
        let resolvedDeliveryVehicle: "motorcycle" | "threewheeler" | "lorry" | "courier" | undefined = undefined;
        let resolvedDeliveryDistanceKm: number | undefined = undefined;
        let resolvedDeliveryWeightKg: number | undefined = undefined;

        if (fulfillmentMethod === "delivery" && storeDeliveryInfo) {
          const veh = String(storeDeliveryInfo.vehicle || "").trim();
          if (veh === "courier") {
            const weightKg = Math.max(1, Math.round((Number(storeDeliveryInfo.weightKg) || 1) * 10) / 10);
            const storeRates = db.settings?.deliveryRates?.courier;
            if (storeRates && storeRates.enabled) {
              const first = Math.max(0, Number(storeRates.firstKmRate) || 0);
              const extra = Math.max(0, Number(storeRates.additionalKmRate) || 0);
              resolvedDeliveryFee = Math.round((first + Math.max(0, weightKg - 1) * extra) * 100) / 100;
              resolvedDeliveryVehicle = "courier";
              resolvedDeliveryWeightKg = weightKg;
            }
          } else if (veh === "motorcycle" || veh === "threewheeler" || veh === "lorry") {
            const distKm = Math.max(1, Number(storeDeliveryInfo.distanceKm) || 1);
            const storeRates = db.settings?.deliveryRates?.[veh];
            if (storeRates && storeRates.enabled) {
              const first = Math.max(0, Number(storeRates.firstKmRate) || 0);
              const extra = Math.max(0, Number(storeRates.additionalKmRate) || 0);
              resolvedDeliveryFee = Math.round((first + Math.max(0, distKm - 1) * extra) * 100) / 100;
              resolvedDeliveryVehicle = veh;
              resolvedDeliveryDistanceKm = distKm;
            }
          }
        }

        const itemsSubtotal = Math.round(orderTotal * 100) / 100;
        const grandOrderTotal = Math.round((itemsSubtotal + resolvedDeliveryFee) * 100) / 100;

        const newOrder = {
          id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          orderNumber,
          storePhone,
          storePhoneDisplay,
          storeName: storeDisplayName,
          customerName,
          customerPhone,
          customerAddress,
          fulfillmentMethod,
          paymentMethod: resolvedPaymentMethod,
          paymentStatus: resolvedPaymentStatus,
          ...(paymentReference ? { paymentReference } : {}),
          ...(sanitizedLast4 ? { cardLast4: sanitizedLast4 } : {}),
          ...(cardBrand ? { cardBrand } : {}),
          notes,
          items: orderItems,
          itemsSubtotal,
          ...(resolvedDeliveryVehicle ? { deliveryVehicle: resolvedDeliveryVehicle } : {}),
          ...(resolvedDeliveryDistanceKm ? { deliveryDistanceKm: resolvedDeliveryDistanceKm } : {}),
          ...(resolvedDeliveryWeightKg ? { deliveryWeightKg: resolvedDeliveryWeightKg } : {}),
          ...(resolvedDeliveryFee > 0 ? { deliveryFee: resolvedDeliveryFee } : {}),
          totalAmount: grandOrderTotal,
          status: "pending",
          stockDeducted: false,
          date: slNow.dateStr,
          time: slNow.timeStr,
          createdAt: slNow.isoSL,
          updatedAt: slNow.isoSL,
        };

        preparedStoreWrites.push({ storePhone, db, newOrder });
      }

      if (preparedStoreWrites.length === 0) {
        return res.status(400).json({
          success: false,
          error: "තෝරාගත් ආයතන දැනට Online Store සඳහා සක්‍රීය කර නැත.",
        });
      }

      for (const entry of preparedStoreWrites) {
        entry.db.orders.unshift(entry.newOrder);
        entry.db.lastSyncedAt = new Date().toISOString();
        writeServerDatabase(entry.db, entry.storePhone);

        broadcastSSE(
          entry.storePhone,
          {
            type: "order_created",
            order: entry.newOrder,
          },
          entry.db.settings
        );
        createdOrders.push(entry.newOrder);
      }
      broadcastOnlineCatalogUpdate();

      res.json({
        success: true,
        orderCount: createdOrders.length,
        orders: createdOrders,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message || "Order placement failed" });
    }
  });

  // 4. Get isolated Online Orders for a specific registered business
  app.get("/api/online-store/store-orders", (req, res) => {
    try {
      const rawPhone = req.query.phone || req.query.store;
      const phone = resolveStorePhoneFromAnyIdentifier(rawPhone);
      if (!phone) {
        return res.status(400).json({ success: false, error: "Phone is required" });
      }
      markStoreHeartbeat(phone);
      const db = readServerDatabase(phone);
      const orders = (Array.isArray(db.orders) ? [...db.orders] : []).sort((a: any, b: any) => {
        const ta = new Date(a?.createdAt || a?.date || 0).getTime();
        const tb = new Date(b?.createdAt || b?.date || 0).getTime();
        return tb - ta;
      });
      const pendingCount = orders.filter((o: any) => o && o.status === "pending").length;
      res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
      res.json({
        success: true,
        phone,
        enableOnlineStore: db.settings?.enableOnlineStore !== false,
        pendingCount,
        orders,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // 5. Update isolated Online Order status (confirm / print / complete / cancel) + automatic stock adjustment
  app.post("/api/online-store/order-status", (req, res) => {
    try {
      const rawPhone = req.body?.phone || req.query.phone;
      const orderId = String(req.body?.orderId || "").trim();
      const requestedStatus = req.body?.status ? String(req.body.status).trim() : "";
      const markPrinted = Boolean(req.body?.markPrinted);
      const billPrintedAtInput = req.body?.billPrintedAt ? String(req.body.billPrintedAt) : "";
      const convertedBillId = req.body?.convertedBillId ? String(req.body.convertedBillId) : undefined;
      const requestDeviceId = req.body?.deviceId ? String(req.body.deviceId).trim() : "";
      const requestSessionId = req.body?.sessionId ? String(req.body.sessionId).trim() : "";
      const incomingCompletedBill =
        req.body?.completedBill && typeof req.body.completedBill === "object" && req.body.completedBill.id
          ? req.body.completedBill
          : null;
      const phone = resolveStorePhoneFromAnyIdentifier(rawPhone);

      if (!phone || !orderId) {
        return res.status(400).json({ success: false, error: "Valid phone and orderId are required" });
      }
      if (requestedStatus && !["pending", "confirmed", "completed", "cancelled"].includes(requestedStatus)) {
        return res.status(400).json({ success: false, error: "Invalid order status" });
      }

      const db = readServerDatabase(phone);
      if (!Array.isArray(db.orders)) db.orders = [];
      const idx = db.orders.findIndex((o: any) => o && o.id === orderId);
      if (idx < 0) {
        return res.status(404).json({ success: false, error: "Order not found" });
      }

      const slNow = getSriLankaServerDateTime();
      const prevOrder = db.orders[idx];
      const getRank = (st?: string): number => {
        if (st === "completed" || st === "cancelled") return 2;
        if (st === "confirmed") return 1;
        return 0;
      };

      // Printing a pending order automatically confirms it!
      let nextStatus = requestedStatus || prevOrder.status;
      if (markPrinted && prevOrder.status === "pending" && !requestedStatus) {
        nextStatus = "confirmed";
      }
      // Strictly monotonic: never allow downgrading an accepted/completed/cancelled order back to pending (or lower rank)
      if (getRank(nextStatus) < getRank(prevOrder.status)) {
        nextStatus = prevOrder.status;
      }

      let changedItems: any[] = [];
      let nextStockDeducted = Boolean(prevOrder.stockDeducted);
      if ((nextStatus === "confirmed" || nextStatus === "completed") && !nextStockDeducted) {
        changedItems = adjustDbInventoryForOrder(db, prevOrder, "deduct", slNow.isoSL);
        nextStockDeducted = true;
      } else if (nextStatus === "cancelled" && nextStockDeducted) {
        changedItems = adjustDbInventoryForOrder(db, prevOrder, "restore", slNow.isoSL);
        nextStockDeducted = false;
      }

      const resolvedBillPrintedAt =
        prevOrder.billPrintedAt ||
        (markPrinted ? billPrintedAtInput || slNow.isoSL : billPrintedAtInput || undefined);

      const resolvedBillId = convertedBillId || incomingCompletedBill?.id || prevOrder.convertedBillId;
      const isActionNonPending = nextStatus !== "pending" || markPrinted;
      const resolvedConfirmedByDeviceId =
        prevOrder.confirmedByDeviceId || (isActionNonPending ? requestDeviceId || undefined : undefined);
      const resolvedConfirmedBySessionId =
        prevOrder.confirmedBySessionId || (isActionNonPending ? requestSessionId || undefined : undefined);

      const updatedOrder = {
        ...prevOrder,
        status: nextStatus,
        stockDeducted: nextStockDeducted,
        ...(resolvedBillPrintedAt ? { billPrintedAt: resolvedBillPrintedAt } : {}),
        ...(resolvedBillId ? { convertedBillId: resolvedBillId } : {}),
        ...(resolvedConfirmedByDeviceId ? { confirmedByDeviceId: resolvedConfirmedByDeviceId } : {}),
        ...(resolvedConfirmedBySessionId ? { confirmedBySessionId: resolvedConfirmedBySessionId } : {}),
        updatedAt: slNow.isoSL,
      };
      db.orders[idx] = updatedOrder;

      // Atomically persist completed POS bill in the same single write (no double stock deduction)
      let savedCompletedBill: any = null;
      if (incomingCompletedBill && !isTestBill(incomingCompletedBill)) {
        const b = { ...incomingCompletedBill, storePhone: phone };
        b.storeSettings = compactBillStoreSettingsServer(
          {
            ...(db.settings || {}),
            ...(b.storeSettings || {}),
            phone,
          },
          phone
        );
        const normDate = normalizeServerDate(b.date);
        b.date = normDate && /^\d{4}-\d{2}-\d{2}$/.test(normDate) ? normDate : slNow.dateStr;
        if (!b.time || typeof b.time !== "string") b.time = slNow.timeStr;
        if (!b.createdAt) b.createdAt = `${b.date}T${b.time}+05:30`;
        if (typeof b.totalCost === "number" && !isNaN(b.totalCost) && b.totalCost >= 0) {
          b.profit = Math.max(0, Math.round((b.grandTotal - b.totalCost) * 100) / 100);
        }
        const existingBills = Array.isArray(db.bills) ? db.bills : [];
        db.bills = sortBillsDescendingServer([b, ...existingBills.filter((x: any) => x && x.id !== b.id)]);
        if (Array.isArray(db.deletedBillIds) && db.deletedBillIds.includes(b.id)) {
          db.deletedBillIds = db.deletedBillIds.filter((id: string) => id !== b.id);
        }
        savedCompletedBill = b;
      }

      db.lastSyncedAt = new Date().toISOString();
      writeServerDatabase(db, phone);

      // Instant lightweight (< 2 KB) SSE broadcast BEFORE disk flush waits
      broadcastSSE(
        phone,
        {
          type: "order_updated",
          order: updatedOrder,
          ...(changedItems.length > 0 ? { updatedItems: changedItems } : {}),
          ...(savedCompletedBill ? { bill: savedCompletedBill } : {}),
        },
        db.settings
      );
      if (savedCompletedBill) {
        broadcastSSE(
          phone,
          {
            type: "bill_created",
            bill: savedCompletedBill,
            updatedItems: Array.isArray(savedCompletedBill.items) ? savedCompletedBill.items : [],
            billCount: Array.isArray(db.bills) ? db.bills.length : 0,
          },
          db.settings
        );
      }
      broadcastOnlineCatalogUpdate();

      res.json({
        success: true,
        phone,
        order: updatedOrder,
        updatedItems: changedItems,
        ...(savedCompletedBill ? { bill: savedCompletedBill } : {}),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  const resolvePwaStoreBranding = (rawPhone?: any, nameOverride?: string) => {
    const phone = cleanPhoneNumber(rawPhone) || SHARED_STORE_PHONE;
    const isMaster = phone === SHARED_STORE_PHONE;
    if (isMaster) {
      return {
        phone: SHARED_STORE_PHONE,
        displayPhone: SHARED_STORE_PHONE,
        storeName: "OD MART",
        shortName: "OD MART",
        logoUrl: "/assets/aistudio/image_10ea051__1__2926d5ad.jpg",
        isMaster: true,
        versionTag: "odmart1",
      };
    }

    const db = readServerDatabase(phone);
    const regList = readAccountsRegistry();
    const regMatch = regList.find((r) => cleanPhoneNumber(r.storePhone) === phone);
    const isSahanya = phone === PRIMARY_STORE_PHONE;
    const s = sanitizeNonPrimaryStoreSettings(phone, db?.settings || {}, regMatch).settings || {};
    const rawName = isSahanya
      ? pickCleanStoreName(phone, s.storeNameSinhala, s.storeName, regMatch?.storeName, nameOverride) || "SAHANYA COOL HOUSE"
      : pickCleanStoreName(phone, s.storeNameSinhala, s.storeName, regMatch?.storeName, s.loginUsername, s.ownerName, regMatch?.ownerName, nameOverride) ||
        `Store (${phone})`;
    const shortName = rawName.length > 12 ? rawName.slice(0, 12).trim() : rawName;
    const rawLogo = String(s.logoUrl || "").trim();
    const cleanLogo =
      isSahanya
        ? (rawLogo && !isMasterLogoPath(rawLogo) ? rawLogo : "/sahanya_logo.png")
        : rawLogo &&
          rawLogo !== "/sahanya_logo.png" &&
          rawLogo !== "/sahanya_logo.svg" &&
          !isMasterLogoPath(rawLogo)
        ? rawLogo
        : "";
    const versionTag = crypto
      .createHash("md5")
      .update(`${rawName}:${cleanLogo.slice(0, 128)}`)
      .digest("hex")
      .slice(0, 8);

    return {
      phone,
      displayPhone: s.displayPhone || regMatch?.displayPhone || s.phone || phone,
      storeName: rawName,
      shortName,
      logoUrl: cleanLogo,
      isMaster: false,
      versionTag,
    };
  };

  app.get("/api/pwa/store-branding", (req, res) => {
    try {
      const branding = resolvePwaStoreBranding(req.query.phone || req.query.store, String(req.query.name || ""));
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      res.json({
        success: true,
        phone: branding.phone,
        displayPhone: branding.displayPhone,
        storeName: branding.storeName,
        logoUrl: branding.logoUrl,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  app.get("/api/pwa/icon/:phone", (req, res) => {
    try {
      const phone = cleanPhoneNumber(req.params.phone) || SHARED_STORE_PHONE;
      const sizeParam = String(req.query.size || "");
      const branding = resolvePwaStoreBranding(phone);
      const publicDir = path.join(process.cwd(), "public");

      const sendLocalAsset = (relPath: string, mimeType: string) => {
        const full = path.join(publicDir, relPath);
        if (fs.existsSync(full)) {
          res.setHeader("Content-Type", mimeType);
          res.setHeader("Cache-Control", "no-cache, must-revalidate");
          return res.sendFile(full);
        }
        return false;
      };

      if (branding.logoUrl && branding.logoUrl.startsWith("data:image/")) {
        const match = branding.logoUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (match) {
          const buf = Buffer.from(match[2], "base64");
          res.setHeader("Content-Type", match[1]);
          res.setHeader("Cache-Control", "no-cache, must-revalidate");
          return res.status(200).send(buf);
        }
      }

      if (phone === PRIMARY_STORE_PHONE && (!branding.logoUrl || branding.logoUrl === "/sahanya_logo.png")) {
        const target = sizeParam === "192" ? "sahanya-pwa-192x192.png" : "sahanya-pwa-512x512.png";
        if (sendLocalAsset(target, "image/png")) return;
      }

      if (branding.logoUrl && branding.logoUrl.startsWith("/")) {
        const rel = branding.logoUrl.replace(/^\/+/, "");
        const ext = path.extname(rel).toLowerCase();
        const mime =
          ext === ".png"
            ? "image/png"
            : ext === ".svg"
            ? "image/svg+xml"
            : ext === ".webp"
            ? "image/webp"
            : "image/jpeg";
        if (!branding.isMaster && sendLocalAsset(rel, mime)) return;
      }

      if (sizeParam === "192") {
        if (sendLocalAsset("pwa-192x192.png", "image/png")) return;
      } else if (sizeParam === "512") {
        if (sendLocalAsset("pwa-512x512.png", "image/png")) return;
      }
      if (sendLocalAsset("assets/aistudio/image_10ea051__1__2926d5ad.jpg", "image/jpeg")) return;
      return res.status(404).end();
    } catch {
      return res.status(404).end();
    }
  });

  app.get("/api/pwa/manifest.webmanifest", (req, res) => {
    try {
      const branding = resolvePwaStoreBranding(
        req.query.store || req.query.phone,
        typeof req.query.name === "string" ? req.query.name : ""
      );

      let icons: any[] = [];
      if (branding.isMaster) {
        icons = [
          { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/pwa-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ];
      } else if (branding.logoUrl && branding.logoUrl.startsWith("data:image/")) {
        const match = branding.logoUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        let iconMime = match ? match[1] : "image/png";
        let sizeStr = "any";
        if (match && iconMime === "image/png") {
          try {
            const buf = Buffer.from(match[2], "base64");
            if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
              const w = buf.readUInt32BE(16);
              const h = buf.readUInt32BE(20);
              if (w > 0 && h > 0) sizeStr = `${w}x${h}`;
            }
          } catch {}
        }
        const iconUrl = `/api/pwa/icon/${branding.phone}?v=${branding.versionTag}`;
        icons = [
          { src: iconUrl, sizes: sizeStr === "any" ? "512x512" : sizeStr, type: iconMime, purpose: "any" },
        ];
      } else if (branding.phone === PRIMARY_STORE_PHONE) {
        icons = [
          { src: `/api/pwa/icon/${branding.phone}?size=192&v=${branding.versionTag}`, sizes: "192x192", type: "image/png", purpose: "any" },
          { src: `/api/pwa/icon/${branding.phone}?size=512&v=${branding.versionTag}`, sizes: "512x512", type: "image/png", purpose: "any" },
        ];
      } else {
        icons = [
          { src: `/api/pwa/icon/${branding.phone}?size=192&v=${branding.versionTag}`, sizes: "192x192", type: "image/png", purpose: "any" },
          { src: `/api/pwa/icon/${branding.phone}?size=512&v=${branding.versionTag}`, sizes: "512x512", type: "image/png", purpose: "any" },
        ];
      }

      const manifest = branding.isMaster
        ? {
            id: "/",
            name: "OD MART",
            short_name: "OD MART",
            description: "OD MART POS & Barcode Billing System",
            start_url: "/",
            scope: "/",
            display: "standalone",
            background_color: "#020617",
            theme_color: "#059669",
            orientation: "any",
            icons,
          }
        : {
            id: `/?store=${branding.phone}`,
            name: branding.storeName,
            short_name: branding.shortName,
            description: `${branding.storeName} POS System`,
            start_url: `/?store=${branding.phone}`,
            scope: "/",
            display: "standalone",
            background_color: "#020617",
            theme_color: "#059669",
            orientation: "any",
            icons,
          };

      res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      res.json(manifest);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  const isOnlineStoreHtmlRequest = (req: express.Request) => {
    const cleanPath = (req.path || "").toLowerCase().replace(/\/+$/, "");
    const qOnlineStore = String(req.query?.onlineStore || "").toLowerCase();
    const qOnline = String(req.query?.online || "").toLowerCase();
    const qMode = String(req.query?.mode || "").toLowerCase();
    return (
      cleanPath === "/online-store" ||
      qOnlineStore === "1" ||
      qOnlineStore === "true" ||
      qOnline === "1" ||
      qMode === "online-store"
    );
  };

  const escapeHtmlAttr = (str: string) =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const applyOnlineStoreHtmlHeaders = (rawHtml: string): string => {
    let html = rawHtml;
    html = html.replace(/href="\/manifest\.webmanifest"/g, 'href="/online-manifest.webmanifest"');
    html = html.replace(/<title>.*?<\/title>/i, "<title>OD MART Online Store - භාණ්ඩ මිලදී ගන්න</title>");
    html = html.replace(
      /content="(?:Sahanya POS|OD MART POS|OD MART)"/g,
      'content="OD MART Online Store"'
    );
    html = html.replace(
      /content="(?:Sahanya Cool House|OD MART)[^"]*"/g,
      'content="OD MART Online Store - බහු-වෙළඳසැල් ඔන්ලයින් වෙළඳපොළ"'
    );
    return html;
  };

  const applyStoreBrandingHtmlHeaders = (rawHtml: string, rawStorePhone: string, nameOverride?: string): string => {
    const branding = resolvePwaStoreBranding(rawStorePhone, nameOverride);
    if (branding.isMaster) return rawHtml;
    const escName = escapeHtmlAttr(branding.storeName);
    const escShort = escapeHtmlAttr(branding.shortName);
    const manifestHref = `/api/pwa/manifest.webmanifest?store=${encodeURIComponent(branding.phone)}&v=${branding.versionTag}`;
    const icon192Href = `/api/pwa/icon/${encodeURIComponent(branding.phone)}?size=192&v=${branding.versionTag}`;
    const icon512Href = `/api/pwa/icon/${encodeURIComponent(branding.phone)}?size=512&v=${branding.versionTag}`;
    let html = rawHtml;
    if (/<link\s+[^>]*rel=["']manifest["'][^>]*>/i.test(html)) {
      html = html.replace(/<link\s+[^>]*rel=["']manifest["'][^>]*>/gi, `<link rel="manifest" href="${manifestHref}" />`);
    } else {
      html = html.replace("</head>", `  <link rel="manifest" href="${manifestHref}" />\n  </head>`);
    }
    html = html.replace(/<title>.*?<\/title>/i, `<title>${escName}</title>`);
    html = html.replace(/<meta name="apple-mobile-web-app-title" content="[^"]*"\s*\/?>/i, `<meta name="apple-mobile-web-app-title" content="${escShort}" />`);
    html = html.replace(/<meta property="og:title" content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escName}" />`);
    html = html.replace(/<link rel="icon"[^>]*>/i, `<link rel="icon" href="${icon192Href}" />`);
    html = html.replace(/<link rel="apple-touch-icon"[^>]*>/i, `<link rel="apple-touch-icon" href="${icon512Href}" />`);
    return html;
  };

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });

    app.use(async (req, res, next) => {
      if (req.method === "GET") {
        const cleanReqPath = (req.path || "").toLowerCase();
        const isRootOrHtml = cleanReqPath === "/" || cleanReqPath === "/index.html";
        const storeParam = cleanPhoneNumber(req.query?.store);
        if (isOnlineStoreHtmlRequest(req)) {
          try {
            const indexTemplate = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf-8");
            const transformed = await vite.transformIndexHtml(req.originalUrl, indexTemplate);
            const finalHtml = applyOnlineStoreHtmlHeaders(transformed);
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
            return res.status(200).send(finalHtml);
          } catch (err) {
            return next(err);
          }
        }
        if (isRootOrHtml && storeParam && storeParam !== SHARED_STORE_PHONE) {
          try {
            const indexTemplate = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf-8");
            const transformed = await vite.transformIndexHtml(req.originalUrl, indexTemplate);
            const finalHtml = applyStoreBrandingHtmlHeaders(
              transformed,
              storeParam,
              typeof req.query?.storeName === "string" ? req.query.storeName : undefined
            );
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
            return res.status(200).send(finalHtml);
          } catch (err) {
            return next(err);
          }
        }
      }
      return next();
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");

    // 1. Immutable Long-Term Caching for Hashed Bundles (/assets/*)
    app.use(
      "/assets",
      express.static(path.join(distPath, "assets"), {
        maxAge: "1y",
        immutable: true,
        setHeaders: (res) => {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        },
      })
    );

    // Serve Online Store or store-specific ?store= entry HTML before static fallback
    app.get("*", (req, res, next) => {
      if (req.method === "GET") {
        const cleanReqPath = (req.path || "").toLowerCase();
        const isRootOrHtml = cleanReqPath === "/" || cleanReqPath === "/index.html";
        const storeParam = cleanPhoneNumber(req.query?.store);
        if (isOnlineStoreHtmlRequest(req)) {
          try {
            const distIndex = path.join(distPath, "index.html");
            if (fs.existsSync(distIndex)) {
              const rawHtml = fs.readFileSync(distIndex, "utf-8");
              const finalHtml = applyOnlineStoreHtmlHeaders(rawHtml);
              res.setHeader("Content-Type", "text/html; charset=utf-8");
              res.setHeader("Cache-Control", "no-cache, must-revalidate");
              res.setHeader("Pragma", "no-cache");
              return res.status(200).send(finalHtml);
            }
          } catch {}
        }
        if (isRootOrHtml && storeParam && storeParam !== SHARED_STORE_PHONE) {
          try {
            const distIndex = path.join(distPath, "index.html");
            if (fs.existsSync(distIndex)) {
              const rawHtml = fs.readFileSync(distIndex, "utf-8");
              const finalHtml = applyStoreBrandingHtmlHeaders(
                rawHtml,
                storeParam,
                typeof req.query?.storeName === "string" ? req.query.storeName : undefined
              );
              res.setHeader("Content-Type", "text/html; charset=utf-8");
              res.setHeader("Cache-Control", "no-cache, must-revalidate");
              res.setHeader("Pragma", "no-cache");
              return res.status(200).send(finalHtml);
            }
          } catch {}
        }
      }
      return next();
    });

    // 2. Static distribution serving with explicit file-type cache control
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
            res.setHeader("Pragma", "no-cache");
          } else if (filePath.endsWith("sw.js") || filePath.endsWith("service-worker.js")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
          } else if (filePath.includes("manifest")) {
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
            res.setHeader("Pragma", "no-cache");
          }
        },
      })
    );

    // 3. SPA Fallback: HTML is ALWAYS network-fresh with no-cache, must-revalidate
    app.get("*", (req, res) => {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
