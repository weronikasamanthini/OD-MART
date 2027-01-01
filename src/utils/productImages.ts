import { Item } from '../types';
import { getEffectiveStorePhone } from './storage';

export interface ProductImageCandidate {
  url: string;
  title: string;
  source: 'openfoodfacts' | 'wikimedia';
}

const IMAGE_CACHE_KEY_BASE = 'pos_item_image_cache_v2';
const AUTO_FETCH_TRIED_KEY_BASE = 'pos_item_image_tried_v3';
const MANUAL_IMAGE_LOCK_KEY_BASE = 'pos_item_image_manual_v1';

const memoryCacheByPhone = new Map<string, Record<string, string>>();
const memoryTriedByPhone = new Map<string, Record<string, number>>();
const memoryManualLocksByPhone = new Map<string, Record<string, boolean>>();

function resolveImageStorePhone(storePhone?: string | null): string {
  return getEffectiveStorePhone(storePhone);
}

function getCacheStorageKey(storePhone?: string | null): string {
  return `${IMAGE_CACHE_KEY_BASE}_p_${resolveImageStorePhone(storePhone)}`;
}

function getTriedStorageKey(storePhone?: string | null): string {
  return `${AUTO_FETCH_TRIED_KEY_BASE}_p_${resolveImageStorePhone(storePhone)}`;
}

function getManualLockStorageKey(storePhone?: string | null): string {
  return `${MANUAL_IMAGE_LOCK_KEY_BASE}_p_${resolveImageStorePhone(storePhone)}`;
}

function loadImageCache(storePhone?: string | null): Record<string, string> {
  const phone = resolveImageStorePhone(storePhone);
  const existing = memoryCacheByPhone.get(phone);
  if (existing) return existing;
  try {
    const raw = localStorage.getItem(getCacheStorageKey(phone));
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    memoryCacheByPhone.set(phone, parsed);
    return parsed;
  } catch {
    const empty: Record<string, string> = {};
    memoryCacheByPhone.set(phone, empty);
    return empty;
  }
}

function saveImageCache(cache: Record<string, string>, storePhone?: string | null): void {
  const phone = resolveImageStorePhone(storePhone);
  memoryCacheByPhone.set(phone, cache);
  try {
    localStorage.setItem(getCacheStorageKey(phone), JSON.stringify(cache));
  } catch {
    // Ignore quota errors
  }
}

export function normalizeProductImageUrl(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('sahanya_logo')) return null;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (/^(https?:\/\/|data:image\/)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return trimmed;
  return null;
}

export function getCachedItemImage(itemId?: string, barcode?: string, storePhone?: string | null): string | null {
  const cache = loadImageCache(storePhone);
  if (itemId && cache[itemId]) {
    const n = normalizeProductImageUrl(cache[itemId]);
    if (n) return n;
  }
  const bc = String(barcode || '').trim().toLowerCase();
  if (bc && cache[`bc:${bc}`]) {
    const n = normalizeProductImageUrl(cache[`bc:${bc}`]);
    if (n) return n;
  }
  return null;
}

function readRawCacheObject(storageKey: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function listAllImageCacheStorageKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(IMAGE_CACHE_KEY_BASE)) {
        keys.push(k);
      }
    }
    if (localStorage.getItem('pos_item_image_cache_v1')) {
      keys.push('pos_item_image_cache_v1');
    }
  } catch {
    // ignore storage access issues
  }
  return keys;
}

export function getCachedItemImageAcrossPartitions(
  itemId?: string,
  barcode?: string,
  preferredPhone?: string | null
): string | null {
  const exact = getCachedItemImage(itemId, barcode, preferredPhone);
  if (exact) return exact;

  const active = getCachedItemImage(itemId, barcode, undefined);
  if (active) return active;

  const bcKey = String(barcode || '').trim().toLowerCase();
  const bcCacheKey = bcKey && bcKey.length >= 4 ? `bc:${bcKey}` : '';
  const allKeys = listAllImageCacheStorageKeys();
  for (const k of allKeys) {
    const obj = readRawCacheObject(k);
    if (itemId && obj[itemId]) {
      const n = normalizeProductImageUrl(obj[itemId]);
      if (n) return n;
    }
    if (bcCacheKey && obj[bcCacheKey]) {
      const n = normalizeProductImageUrl(obj[bcCacheKey]);
      if (n) return n;
    }
  }
  return null;
}

export function collectAllLocalCachedImages(): Record<string, string> {
  const merged: Record<string, string> = {};
  const allKeys = listAllImageCacheStorageKeys();
  for (const k of allKeys) {
    const obj = readRawCacheObject(k);
    for (const [entryKey, rawVal] of Object.entries(obj)) {
      if (merged[entryKey]) continue;
      const n = normalizeProductImageUrl(rawVal);
      if (n) merged[entryKey] = n;
    }
  }
  return merged;
}

export function setCachedItemImage(
  itemId: string,
  barcode: string | undefined,
  url: string | null,
  storePhone?: string | null
): void {
  const cache = { ...loadImageCache(storePhone) };
  const bc = String(barcode || '').trim().toLowerCase();
  const normalized = normalizeProductImageUrl(url);
  if (normalized) {
    if (itemId) cache[itemId] = normalized;
    if (bc) cache[`bc:${bc}`] = normalized;
  } else {
    if (itemId) delete cache[itemId];
    if (bc) delete cache[`bc:${bc}`];
  }
  saveImageCache(cache, storePhone);
}

function loadManualLocks(storePhone?: string | null): Record<string, boolean> {
  const phone = resolveImageStorePhone(storePhone);
  const existing = memoryManualLocksByPhone.get(phone);
  if (existing) return existing;
  try {
    const raw = localStorage.getItem(getManualLockStorageKey(phone));
    const parsed = raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    memoryManualLocksByPhone.set(phone, parsed);
    return parsed;
  } catch {
    const empty: Record<string, boolean> = {};
    memoryManualLocksByPhone.set(phone, empty);
    return empty;
  }
}

function saveManualLocks(locks: Record<string, boolean>, storePhone?: string | null): void {
  const phone = resolveImageStorePhone(storePhone);
  memoryManualLocksByPhone.set(phone, locks);
  try {
    localStorage.setItem(getManualLockStorageKey(phone), JSON.stringify(locks));
  } catch {
    // Ignore quota errors
  }
}

export function setItemImageManualLock(
  itemId: string | undefined,
  barcode: string | undefined,
  locked: boolean,
  storePhone?: string | null
): void {
  const cleanId = String(itemId || '').trim();
  if (cleanId === 'new-online-prod') return;
  const bc = String(barcode || '').trim().toLowerCase();
  const bcKey = bc.length >= 4 ? `bc:${bc}` : '';

  const applyToPartition = (phone?: string | null) => {
    const locks = { ...loadManualLocks(phone) };
    if (locked) {
      if (cleanId) locks[cleanId] = true;
      if (bcKey) locks[bcKey] = true;
    } else {
      if (cleanId) delete locks[cleanId];
      if (bcKey) delete locks[bcKey];
    }
    saveManualLocks(locks, phone);
  };

  applyToPartition(storePhone);
  if (!locked && storePhone) {
    // Clear active partition lock as well when user resets to Auto Icon
    applyToPartition(undefined);
  }
}

export function isItemImageManualLocked(
  itemId?: string,
  barcode?: string,
  preferredPhone?: string | null
): boolean {
  const cleanId = String(itemId || '').trim();
  if (cleanId === 'new-online-prod') return false;
  const bc = String(barcode || '').trim().toLowerCase();
  const bcKey = bc.length >= 4 ? `bc:${bc}` : '';
  if (!cleanId && !bcKey) return false;

  const checkObj = (obj: Record<string, boolean>) =>
    Boolean((cleanId && obj[cleanId]) || (bcKey && obj[bcKey]));

  if (checkObj(loadManualLocks(preferredPhone))) return true;
  if (checkObj(loadManualLocks(undefined))) return true;

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(MANUAL_IMAGE_LOCK_KEY_BASE)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Record<string, boolean>;
      if (parsed && typeof parsed === 'object' && checkObj(parsed)) {
        return true;
      }
    }
  } catch {
    // ignore storage access issues
  }
  return false;
}

function loadTriedMap(storePhone?: string | null): Record<string, number> {
  const phone = resolveImageStorePhone(storePhone);
  const existing = memoryTriedByPhone.get(phone);
  if (existing) return existing;
  try {
    const raw = localStorage.getItem(getTriedStorageKey(phone));
    const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    memoryTriedByPhone.set(phone, parsed);
    return parsed;
  } catch {
    const empty: Record<string, number> = {};
    memoryTriedByPhone.set(phone, empty);
    return empty;
  }
}

export function markAutoImageTried(itemId: string, storePhone?: string | null): void {
  const phone = resolveImageStorePhone(storePhone);
  const tried = loadTriedMap(phone);
  tried[itemId] = Date.now();
  memoryTriedByPhone.set(phone, tried);
  try {
    localStorage.setItem(getTriedStorageKey(phone), JSON.stringify(tried));
  } catch {
    // ignore
  }
}

export function wasAutoImageTriedRecently(
  itemId: string,
  maxAgeMs = 1000 * 60 * 60 * 24 * 3,
  storePhone?: string | null
): boolean {
  const tried = loadTriedMap(storePhone);
  const ts = tried[itemId] || 0;
  return ts > 0 && Date.now() - ts < maxAgeMs;
}

export function getEffectiveItemImage(item?: Partial<Item> | null, storePhone?: string | null): string | null {
  if (!item) return null;
  const direct = normalizeProductImageUrl(item.imageUrl);
  if (direct) return direct;
  return getCachedItemImageAcrossPartitions(item.id, item.barcode, storePhone || item.storePhone);
}

const SINHALA_PRODUCT_KEYWORDS: Array<[RegExp, string, string]> = [
  [/(කීරි සම්බා|බාස්මති|basmati|keeri samba)/i, 'Basmati rice', 'Basmati'],
  [/(සම්බා|නාඩු|කැකුළු|රතු හාල්|සුදු හාල්|සහල්|හාල්|samba|nadu|kekulu|\brice\b)/i, 'White rice', 'Rice'],
  [/(දුඹුරු සීනි|brown sugar)/i, 'Brown sugar', 'Brown_sugar'],
  [/(සීනි|sugar)/i, 'White sugar', 'Sugar'],
  [/(තිරිඟු පිටි|පාන් පිටි|wheat flour|all purpose flour)/i, 'Wheat flour', 'Wheat_flour'],
  [/(හාල් පිටි|rice flour)/i, 'Rice flour', 'Rice_flour'],
  [/(කුරක්කන්|kurakkan|finger millet)/i, 'Finger millet', 'Eleusine_coracana'],
  [/(පිටි|flour|atta)/i, 'Wheat flour', 'Wheat_flour'],
  [/(ලුණු|salt)/i, 'Table salt', 'Salt'],
  [/(පරිප්පු|dhal|dal|lentil|mysore)/i, 'Red lentils', 'Lentil'],
  [/(කඩල|chickpea|gram)/i, 'Chickpea', 'Chickpea'],
  [/(මුං|mung bean|green gram)/i, 'Mung bean', 'Mung_bean'],
  [/(කවුපි|cowpea)/i, 'Cowpea', 'Cowpea'],
  [/(පොල් තෙල්|coconut oil)/i, 'Coconut oil', 'Coconut_oil'],
  [/(තෙල්|cooking oil|vegetable oil|sunflower oil|ghee|oil)/i, 'Cooking oil', 'Cooking_oil'],
  [/(කිරි පිටි|anchor|ratthi|maliban milk|highland|pelwatte|milk powder)/i, 'Powdered milk', 'Powdered_milk'],
  [/(මුදවපු කිරි|curd)/i, 'Curd', 'Curd'],
  [/(යෝගට්|yoghurt|yogurt)/i, 'Yogurt', 'Yogurt'],
  [/(බටර්|butter|margarine)/i, 'Butter', 'Butter'],
  [/(චීස්|cheese)/i, 'Cheese', 'Cheese'],
  [/(මයිලෝ|milo|nestomalt|malted milk)/i, 'Malted milk', 'Malted_milk'],
  [/(කිරි|milk)/i, 'Milk', 'Milk'],
  [/(තේ කොළ|තේ|dilmah|watawala|zesta|lipton|\btea\b)/i, 'Black tea', 'Black_tea'],
  [/(කෝපි|coffee|nescafe)/i, 'Coffee', 'Coffee'],
  [/(බිත්තර|\begg\b|\beggs\b)/i, 'Chicken egg', 'Egg'],
  [/(සොසේජ්|sausage)/i, 'Sausage', 'Sausage'],
  [/(කුකුල් මස්|chicken)/i, 'Chicken meat', 'Chicken_as_food'],
  [/(මස්|beef|pork|mutton|meat)/i, 'Meat', 'Meat'],
  [/(හාල්මැස්ස|sprat|anchovy)/i, 'Anchovy', 'Anchovy'],
  [/(කරවල|dry fish|dried fish)/i, 'Dried fish', 'Dried_fish'],
  [/(ටින් මාළු|canned fish|mackerel|salmon|tuna)/i, 'Canned fish', 'Canned_fish'],
  [/(මාළු|fish|prawn|crab|seafood)/i, 'Fish', 'Fish_as_food'],
  [/(පාන්|\bbread\b)/i, 'Bread', 'Bread'],
  [/(බනිස්|\bbun\b)/i, 'Bun', 'Bun'],
  [/(කේක්|cake)/i, 'Cake', 'Cake'],
  [/(බිස්කට්|cracker|munchee|maliban|wafer|cookie|biscuit)/i, 'Biscuit', 'Biscuit'],
  [/(නූඩ්ල්ස්|මැගී|kottu mee|maggi|noodle)/i, 'Instant noodles', 'Instant_noodle'],
  [/(පැස්ටා|මැකරෝනි|pasta|macaroni)/i, 'Pasta', 'Pasta'],
  [/(පපඩම්|papadam|papadum)/i, 'Papadum', 'Papadum'],
  [/(චොකලට්|chocolate)/i, 'Chocolate bar', 'Chocolate'],
  [/(ටොෆි|toffee|candy|sweet)/i, 'Toffee', 'Toffee'],
  [/(රටකජු|peanut)/i, 'Peanut', 'Peanut'],
  [/(කජු|cashew)/i, 'Cashew', 'Cashew'],
  [/(මිරිස් කුඩු|මිරිස්|chili|chilli)/i, 'Chili pepper', 'Chili_pepper'],
  [/(කහ|turmeric)/i, 'Turmeric', 'Turmeric'],
  [/(තුනපහ|curry powder)/i, 'Curry powder', 'Curry_powder'],
  [/(ගම්මිරිස්|black pepper|pepper)/i, 'Black pepper', 'Black_pepper'],
  [/(කුරුඳු|cinnamon)/i, 'Cinnamon', 'Cinnamon'],
  [/(කොත්තමල්ලි|coriander)/i, 'Coriander', 'Coriander'],
  [/(කරදමුංගු|cardamom)/i, 'Cardamom', 'Cardamom'],
  [/(සූදුරු|cumin)/i, 'Cumin', 'Cumin'],
  [/(අබ|mustard)/i, 'Mustard seed', 'Mustard_seed'],
  [/(සෝස්|ketchup|sauce)/i, 'Tomato sauce', 'Ketchup'],
  [/(විනාකිරි|vinegar)/i, 'Vinegar', 'Vinegar'],
  [/(සුදු ලූණු|සුදු ලූනු|garlic)/i, 'Garlic', 'Garlic'],
  [/(රතු ලූණු|ලූණු|ලූනු|onion)/i, 'Onion', 'Onion'],
  [/(අල|potato)/i, 'Potato', 'Potato'],
  [/(ඉඟුරු|ginger)/i, 'Ginger', 'Ginger'],
  [/(තක්කාලි|tomato)/i, 'Tomato', 'Tomato'],
  [/(කැරට්|carrot)/i, 'Carrot', 'Carrot'],
  [/(ගෝවා|cabbage)/i, 'Cabbage', 'Cabbage'],
  [/(බෝංචි|beans)/i, 'Green bean', 'Green_bean'],
  [/(පොල්|coconut)/i, 'Coconut', 'Coconut'],
  [/(දෙහි|lime|lemon)/i, 'Lime', 'Lime_(fruit)'],
  [/(කෙසෙල්|banana)/i, 'Banana', 'Banana'],
  [/(ඇපල්|apple)/i, 'Apple', 'Apple'],
  [/(දොඩම්|orange)/i, 'Orange', 'Orange_(fruit)'],
  [/(අඹ|mango)/i, 'Mango', 'Mango'],
  [/(මිදි|grape)/i, 'Grape', 'Grape'],
  [/(දත් බෙහෙත්|toothpaste|signal|ccl|clive|colgate)/i, 'Toothpaste', 'Toothpaste'],
  [/(දත් බුරුසු|toothbrush)/i, 'Toothbrush', 'Toothbrush'],
  [/(ෂැම්පු|shampoo)/i, 'Shampoo', 'Shampoo'],
  [/(රෙදි සෝදන|detergent|surf|rin|sunlight powder|washing powder)/i, 'Laundry detergent', 'Laundry_detergent'],
  [/(සබන්|soap|lifebuoy|lux|sunlight)/i, 'Bar soap', 'Soap'],
  [/(විම්|vim|dishwash)/i, 'Dishwashing liquid', 'Dishwashing_liquid'],
  [/(හර්පික්|harpic|clorox|bleach|toilet cleaner)/i, 'Bleach', 'Bleach'],
  [/(වතුර|bottled water|water bottle|mineral water|\bwater\b)/i, 'Bottled water', 'Bottled_water'],
  [/(ජූස්|juice|nectar|frooti|smak)/i, 'Juice', 'Juice'],
  [/(සෝඩා|බීම|coke|coca cola|pepsi|sprite|fanta|cream soda|egb|ginger beer|soft drink)/i, 'Soft drink', 'Soft_drink'],
  [/(තීන්ත|paint|emulsion|enamel|primer|varnish)/i, 'Paint', 'Paint'],
  [/(බ්‍රෂ්|paint brush|brush)/i, 'Paintbrush', 'Paintbrush'],
  [/(පයිප්ප|pvc pipe|pipe|elbow|plumbing)/i, 'PVC pipe', 'PVC'],
  [/(කරාම|ටැප්|tap|faucet|valve)/i, 'Tap', 'Tap_(valve)'],
  [/(බල්බ්|led bulb|bulb|lamp|tube light)/i, 'LED lamp', 'LED_lamp'],
  [/(වයර්|කේබල්|wire|cable)/i, 'Electrical cable', 'Electrical_cable'],
  [/(ප්ලග්|plug|socket)/i, 'AC power plugs and sockets', 'AC_power_plugs_and_sockets'],
  [/(ස්විච්|switch|breaker)/i, 'Light switch', 'Light_switch'],
  [/(සිමෙන්ති|cement)/i, 'Cement', 'Cement'],
  [/(ඇණ|nail|screw|bolt)/i, 'Nail', 'Nail_(fastener)'],
  [/(මිටි|hammer)/i, 'Hammer', 'Hammer'],
  [/(අගුළු|padlock|lock)/i, 'Padlock', 'Padlock'],
  [/(ගම්|glue|adhesive|super glue)/i, 'Adhesive', 'Adhesive'],
  [/(ටේප්|tape)/i, 'Adhesive tape', 'Adhesive_tape'],
];

function matchProductKeyword(item: Partial<Item>): { query: string; wikiTopic: string } | null {
  const hay = `${item.nameEnglish || ''} ${item.nameSinhala || ''} ${item.category || ''}`.toLowerCase();
  for (const [re, query, wikiTopic] of SINHALA_PRODUCT_KEYWORDS) {
    if (re.test(hay)) {
      return { query, wikiTopic };
    }
  }
  return null;
}

export function getFallbackImageTopic(item: Partial<Item>): string {
  const matched = matchProductKeyword(item);
  if (matched) return matched.wikiTopic;
  return '';
}

export function buildAutoImageQuery(item: Partial<Item>): string {
  const en = String(item.nameEnglish || '').trim();
  const si = String(item.nameSinhala || '').trim();

  // Prefer clean English name when available
  const hasLatin = /[a-zA-Z]{2,}/.test(en);
  if (hasLatin) {
    const cleaned = en
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b\d+(\.\d+)?\s*(g|kg|ml|l|ltr|pcs|pc|pkt|pack|btl|rs|lkr)\b/gi, ' ')
      .replace(/\b(rs|lkr|new|old|pack|pkt|btl|pcs|pc|kg|ltr|ml|gram|grams|size|std|big|small|large)\b/gi, ' ')
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 2) return cleaned;
  }

  // Translate Sinhala / Sri Lankan product terms to clean English search keyword
  const matched = matchProductKeyword(item);
  if (matched) return matched.query;

  return en || si;
}

export async function searchProductImagesApi(
  query: string,
  barcode?: string,
  fallbackTopic?: string
): Promise<ProductImageCandidate[]> {
  const cleanQ = String(query || '').trim();
  const cleanBc = String(barcode || '').replace(/\D/g, '');
  const cleanFb = String(fallbackTopic || '').trim();
  if (!cleanQ && cleanBc.length < 8 && !cleanFb) return [];
  try {
    const params = new URLSearchParams();
    if (cleanQ) params.set('q', cleanQ);
    if (cleanBc.length >= 8 && cleanBc.length <= 14) params.set('barcode', cleanBc);
    if (cleanFb) params.set('fallback', cleanFb);
    const res = await fetch(`/api/product-image/search?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    if (!data?.success || !Array.isArray(data.images)) return [];
    return data.images as ProductImageCandidate[];
  } catch {
    return [];
  }
}

export function compressUploadedImageFile(file: File, maxSize = 260, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ගොනුව කියවීමට නොහැකි විය.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('වලංගු රූප ගොනුවක් නොවේ.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('රූපය සැකසීමට නොහැකි විය.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

interface VisualTheme {
  bg: string;
  accent: string;
  stroke: string;
  kind:
    | 'rice'
    | 'milk'
    | 'tea'
    | 'oil'
    | 'spice'
    | 'meat'
    | 'fish'
    | 'egg'
    | 'drink'
    | 'biscuit'
    | 'noodles'
    | 'soap'
    | 'sugar'
    | 'dhal'
    | 'hardware'
    | 'paint'
    | 'pipe'
    | 'wire'
    | 'bulb'
    | 'veg'
    | 'fruit'
    | 'box';
}

function detectVisualTheme(item: Partial<Item>): VisualTheme {
  const hay = `${item.nameEnglish || ''} ${item.nameSinhala || ''} ${item.category || ''}`.toLowerCase();

  if (/(paint|thinner|varnish|enamel|primer|තීන්ත|බ්‍රෂ්|brush)/.test(hay)) {
    return { bg: '#FFF7ED', accent: '#EA580C', stroke: '#9A3412', kind: 'paint' };
  }
  if (/(pvc|pipe|elbow|valve|tap|socket|plumbing|පයිප්ප|කරාම|ටැප්)/.test(hay)) {
    return { bg: '#EFF6FF', accent: '#2563EB', stroke: '#1E40AF', kind: 'pipe' };
  }
  if (/(bulb|led|lamp|switch|light|tube light|බල්බ්|ස්විච්|ලයිට්)/.test(hay)) {
    return { bg: '#FEFCE8', accent: '#CA8A04', stroke: '#854D0E', kind: 'bulb' };
  }
  if (/(wire|cable|plug|fuse|electrical|breaker|වයර්|කේබල්|ප්ලග්)/.test(hay)) {
    return { bg: '#F8FAFC', accent: '#334155', stroke: '#0F172A', kind: 'wire' };
  }
  if (/(hardware|cement|nail|screw|bolt|hammer|drill|saw|hinge|lock|tape|glue|iron|steel|timber|sheet|roof|ඇණ|සිමෙන්ති|යකඩ|අගුළු|මිටි)/.test(hay)) {
    return { bg: '#F4F4F5', accent: '#52525B', stroke: '#27272A', kind: 'hardware' };
  }
  if (/(chicken|meat|beef|pork|mutton|sausage|bacon|ham|poultry|කුකුල්|මස්|සොසේජ්)/.test(hay)) {
    return { bg: '#FEF2F2', accent: '#DC2626', stroke: '#991B1B', kind: 'meat' };
  }
  if (/(fish|sprat|dry fish|karawala|tuna|mackerel|salmon|prawn|crab|seafood|මාළු|කරවල|හාල්මැස්ස|ඉස්ස)/.test(hay)) {
    return { bg: '#ECFEFF', accent: '#0891B2', stroke: '#155E75', kind: 'fish' };
  }
  if (/(egg|බිත්තර)/.test(hay)) {
    return { bg: '#FFFBEB', accent: '#D97706', stroke: '#92400E', kind: 'egg' };
  }
  if (/(milk|anchor|ratthi|milo|nestomalt|maliban milk|dairy|butter|cheese|yoghurt|yogurt|curd|cream|highland|pelwatte|කිරි|යෝගට්|මුදවපු|බටර්)/.test(hay)) {
    return { bg: '#F0F9FF', accent: '#0284C7', stroke: '#075985', kind: 'milk' };
  }
  if (/(tea|coffee|nescafe|dilmah|watawala|zesta|lipton|තේ|කෝපි)/.test(hay)) {
    return { bg: '#FEF3C7', accent: '#B45309', stroke: '#78350F', kind: 'tea' };
  }
  if (/(water|coke|coca|pepsi|sprite|fanta|juice|soda|drink|beverage|nectar|elephant house|cream soda|ginger beer|egb|frooti|smak|වතුර|බීම|සෝඩා|ජූස්)/.test(hay)) {
    return { bg: '#ECFEFF', accent: '#0284C7', stroke: '#0369A1', kind: 'drink' };
  }
  if (/(oil|coconut oil|sunflower|vegetable oil|ghee|margarine|තෙල්|පොල් තෙල්)/.test(hay)) {
    return { bg: '#FEFCE8', accent: '#EAB308', stroke: '#A16207', kind: 'oil' };
  }
  if (/(biscuit|cookie|wafer|munchee|maliban|cracker|cake|bun|bread|chocolate|toffee|candy|snack|chips|bite|mixture|nut|cashew|peanut|බිස්කට්|කේක්|පාන්|චොකලට්|රටකජු|කජු|මික්ස්චර්)/.test(hay)) {
    return { bg: '#FFF7ED', accent: '#EA580C', stroke: '#9A3412', kind: 'biscuit' };
  }
  if (/(noodle|maggi|kottu|pasta|macaroni|vermicelli|papadam|sago|නූඩ්ල්ස්|පැස්ටා|පපඩම්|මැගී)/.test(hay)) {
    return { bg: '#FFFBEB', accent: '#EA580C', stroke: '#C2410C', kind: 'noodles' };
  }
  if (/(soap|shampoo|conditioner|toothpaste|signal|cologard|clive|lifebuoy|lux|sunlight|surf|rin|detergent|vim|harpic|clorox|powder|cream|lotion|perfume|razor|brush|සබන්|ෂැම්පු|දත්|සන්ලයිට්|විම්|හර්පික්)/.test(hay)) {
    return { bg: '#EEF2FF', accent: '#4F46E5', stroke: '#3730A3', kind: 'soap' };
  }
  if (/(dhal|parippu|lentil|gram|chickpea|kadala|mung|cowpea|green gram|beans|පරිප්පු|කඩල|මුං|කවුපි)/.test(hay)) {
    return { bg: '#FFF7ED', accent: '#D97706', stroke: '#9A3412', kind: 'dhal' };
  }
  if (/(rice|samba|nadu|kekulu|basmathi|basmati|keeri|හාල්|සහල්|සම්බා|නාඩු|කැකුළු|බාස්මති)/.test(hay)) {
    return { bg: '#F7FEE7', accent: '#65A30D', stroke: '#3F6212', kind: 'rice' };
  }
  if (/(sugar|flour|salt|wheat|atta|kurakkan|සීනි|පිටි|ලුණු|කුරක්කන්)/.test(hay)) {
    return { bg: '#F8FAFC', accent: '#64748B', stroke: '#334155', kind: 'sugar' };
  }
  if (/(chili|chilli|curry|turmeric|pepper|cinnamon|cardamom|clove|coriander|cumin|fennel|mustard|spice|sauce|vinegar|ketchup|මිරිස්|කහ|තුනපහ|ගම්මිරිස්|කුරුඳු|සෝස්|විනාකිරි|කරදමුංගු|කොත්තමල්ලි)/.test(hay)) {
    return { bg: '#FEF2F2', accent: '#DC2626', stroke: '#991B1B', kind: 'spice' };
  }
  if (/(onion|potato|garlic|ginger|tomato|carrot|bean|cabbage|leeks|pumpkin|vegetable|ලූණු|ලූනු|අල|සුදු ලූණු|ඉඟුරු|තක්කාලි|කැරට්|ගෝවා|එළවළු)/.test(hay)) {
    return { bg: '#F0FDF4', accent: '#16A34A', stroke: '#166534', kind: 'veg' };
  }
  if (/(apple|banana|orange|mango|grape|fruit|coconut|lime|lemon|ඇපල්|කෙසෙල්|දොඩම්|අඹ|මිදි|පලතුරු|පොල්|දෙහි)/.test(hay)) {
    return { bg: '#FFF7ED', accent: '#F97316', stroke: '#9A3412', kind: 'fruit' };
  }
  return { bg: '#F5F5F4', accent: '#EA580C', stroke: '#44403C', kind: 'box' };
}

function getSvgGlyph(kind: VisualTheme['kind'], accent: string, stroke: string): string {
  switch (kind) {
    case 'rice':
      return `<path d="M22 20c0-4 4-7 10-7s10 3 10 7l3 22c0 5-4 9-9 9h-8c-5 0-9-4-9-9l3-22z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M24 20h16" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/><circle cx="29" cy="34" r="2.2" fill="${accent}"/><circle cx="35" cy="32" r="2.2" fill="${accent}"/><circle cx="32" cy="39" r="2.2" fill="${accent}"/>`;
    case 'milk':
      return `<path d="M23 19l9-7 9 7v30H23V19z" fill="#fff" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/><rect x="23" y="29" width="18" height="12" fill="${accent}" opacity="0.22"/><path d="M23 19h18" stroke="${stroke}" stroke-width="2"/><path d="M32 31c-2.5 3-4 4.5-4 6a4 4 0 008 0c0-1.5-1.5-3-4-6z" fill="${accent}"/>`;
    case 'tea':
      return `<path d="M19 25h22v14c0 6-5 11-11 11s-11-5-11-11V25z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M41 28h4a4 4 0 010 8h-4" fill="none" stroke="${stroke}" stroke-width="2.5"/><path d="M26 19c0-2 2-3 2-5M32 19c0-2 2-3 2-5" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'oil':
      return `<path d="M27 14h10v5l5 8v19a4 4 0 01-4 4H26a4 4 0 01-4-4V27l5-8v-5z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><rect x="25" y="30" width="14" height="14" rx="2" fill="${accent}" opacity="0.35"/><path d="M28 14h8" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`;
    case 'spice':
      return `<rect x="22" y="21" width="20" height="27" rx="5" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><rect x="24" y="14" width="16" height="7" rx="2" fill="${accent}" stroke="${stroke}" stroke-width="2"/><circle cx="32" cy="35" r="5" fill="${accent}" opacity="0.3"/>`;
    case 'meat':
      return `<ellipse cx="32" cy="33" rx="16" ry="12" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><ellipse cx="32" cy="33" rx="11" ry="7.5" fill="${accent}" opacity="0.25"/><circle cx="36" cy="33" r="3" fill="#fff" stroke="${stroke}" stroke-width="2"/>`;
    case 'fish':
      return `<path d="M16 32c5-9 18-11 25-4 2 2 5 4 7 4-2 0-5 2-7 4-7 7-20 5-25-4z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M44 24l5 8-5 8" fill="${accent}" opacity="0.35" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/><circle cx="24" cy="30" r="2" fill="${stroke}"/>`;
    case 'egg':
      return `<path d="M32 14c-8 0-14 14-14 23a14 14 0 0028 0c0-9-6-23-14-23z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><circle cx="32" cy="36" r="6" fill="${accent}" opacity="0.35"/>`;
    case 'drink':
      return `<path d="M27 13h10v6l4 7v21a4 4 0 01-4 4H27a4 4 0 01-4-4V26l4-7v-6z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><rect x="23" y="30" width="18" height="10" fill="${accent}" opacity="0.35"/><path d="M27 13h10" stroke="${accent}" stroke-width="3"/>`;
    case 'biscuit':
      return `<rect x="17" y="19" width="30" height="26" rx="5" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><rect x="22" y="24" width="20" height="16" rx="2" fill="${accent}" opacity="0.22"/><circle cx="27" cy="29" r="1.5" fill="${stroke}"/><circle cx="37" cy="29" r="1.5" fill="${stroke}"/><circle cx="27" cy="35" r="1.5" fill="${stroke}"/><circle cx="37" cy="35" r="1.5" fill="${stroke}"/>`;
    case 'noodles':
      return `<path d="M16 32h32l-4 14a4 4 0 01-4 3H24a4 4 0 01-4-3l-4-14z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M22 25c2-4 4-4 6 0s4 4 6 0 4-4 6 0" fill="none" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/><path d="M18 20l26-6" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'soap':
      return `<rect x="22" y="23" width="20" height="26" rx="6" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M29 14h8v9h-8z" fill="#fff" stroke="${stroke}" stroke-width="2"/><path d="M24 14h15" stroke="${accent}" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="36" r="5" fill="${accent}" opacity="0.3"/>`;
    case 'sugar':
      return `<rect x="20" y="17" width="24" height="32" rx="4" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M20 26h24M20 40h24" stroke="${accent}" stroke-width="2" opacity="0.5"/><circle cx="32" cy="33" r="3.5" fill="${accent}" opacity="0.35"/>`;
    case 'dhal':
      return `<path d="M17 31h30c-1 11-7 17-15 17s-14-6-15-17z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><circle cx="27" cy="27" r="3" fill="${accent}"/><circle cx="33" cy="25" r="3" fill="${accent}"/><circle cx="38" cy="28" r="3" fill="${accent}"/>`;
    case 'paint':
      return `<rect x="20" y="22" width="24" height="26" rx="3" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M20 26c6 5 12-4 18 2 2 2 4 2 6 0v-6H20v4z" fill="${accent}"/><path d="M22 22c0-7 20-7 20 0" fill="none" stroke="${stroke}" stroke-width="2.2"/>`;
    case 'pipe':
      return `<path d="M15 24h22a10 10 0 0110 10v13h-9V34a1 1 0 00-1-1H15v-9z" fill="#fff" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/><rect x="13" y="22" width="6" height="13" rx="1" fill="${accent}" stroke="${stroke}" stroke-width="2"/>`;
    case 'bulb':
      return `<path d="M32 14a12 12 0 00-7 21.8V41h14v-5.2A12 12 0 0032 14z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M26 41h12v4a3 3 0 01-3 3h-6a3 3 0 01-3-3v-4z" fill="${accent}" stroke="${stroke}" stroke-width="2"/><path d="M28 28h8" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>`;
    case 'wire':
      return `<circle cx="32" cy="32" r="14" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><circle cx="32" cy="32" r="8" fill="none" stroke="${accent}" stroke-width="3"/><circle cx="32" cy="32" r="3" fill="${stroke}"/>`;
    case 'hardware':
      return `<path d="M22 18h14l6 6-4 4-6-6-12 12-5-5 12-12" fill="#fff" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/><path d="M31 31l14 14-4 4-14-14z" fill="${accent}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>`;
    case 'veg':
      return `<path d="M32 17c-10 0-15 8-15 17 0 9 7 15 15 15s15-6 15-15c0-9-5-17-15-17z" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M32 17c0-4 3-6 7-5" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`;
    case 'fruit':
      return `<circle cx="32" cy="35" r="13" fill="#fff" stroke="${stroke}" stroke-width="2.5"/><path d="M32 22c0-5 3-8 8-7" fill="none" stroke="#16A34A" stroke-width="3" stroke-linecap="round"/><circle cx="27" cy="31" r="3" fill="${accent}" opacity="0.3"/>`;
    default:
      return `<path d="M18 24l14-8 14 8v18l-14 8-14-8V24z" fill="#fff" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 24l14 8 14-8M32 32v18" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
}

const fallbackCache = new Map<string, string>();

export function getFallbackProductSvgDataUrl(item: Partial<Item>): string {
  const theme = detectVisualTheme(item);
  const labelRaw = String(item.nameEnglish || item.nameSinhala || 'P').trim();
  const key = `${theme.kind}_${labelRaw.slice(0, 2).toUpperCase()}`;
  const cached = fallbackCache.get(key);
  if (cached) return cached;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128">
    <rect width="64" height="64" rx="10" fill="${theme.bg}"/>
    ${getSvgGlyph(theme.kind, theme.accent, theme.stroke)}
  </svg>`;
  const url = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  fallbackCache.set(key, url);
  return url;
}
