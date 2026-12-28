import { ItemCategory, ItemUnit } from '../types';
import { getStorageKey } from './storage';

export interface UnitOption {
  value: ItemUnit;
  label: string;
}

export interface ItemCategoryGroup {
  id: string;
  label: string;
  categories: ItemCategory[];
}

export const ITEM_CATEGORY_GROUPS: ItemCategoryGroup[] = [
  {
    id: 'grocery',
    label: 'Grocery / සිල්ලර වෙළඳසැල',
    categories: [
      'Meat & Poultry',
      'Rice & Grains',
      'Provisions & Dhal',
      'Spices & Curry',
      'Dry Fish & Sea',
      'Snacks & Nuts',
      'Beverages & Dairy',
      'Groceries & Other',
    ],
  },
  {
    id: 'hardware',
    label: 'Hardware / හාඩ්වෙයාර්',
    categories: [
      'Hardware & Tools',
      'Building Materials',
      'Plumbing & PVC',
      'Electrical & Lighting',
      'Paints & Coatings',
      'Timber & Roofing',
      'Fasteners & Fittings',
    ],
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy / ෆාමසි',
    categories: [
      'Medicines & Tablets',
      'Syrups & Liquids',
      'First Aid & Surgical',
      'Vitamins & Supplements',
      'Baby & Mother Care',
      'Personal Care & Hygiene',
    ],
  },
  {
    id: 'textile',
    label: 'Textile / රෙදිපිළි',
    categories: [
      "Men's Wear",
      "Women's Wear",
      'Kids & Baby Wear',
      'Fabrics & Materials',
      'Footwear & Bags',
      'Innerwear & Accessories',
    ],
  },
  {
    id: 'kitchen',
    label: 'Kitchen & Home / කුස්සි හා ගෘහ භාණ්ඩ',
    categories: [
      'Cookware & Pots',
      'Utensils & Cutlery',
      'Plastics & Containers',
      'Glassware & Ceramics',
      'Cleaning & Household',
      'Kitchen Appliances',
    ],
  },
];

export const DEFAULT_ITEM_CATEGORIES: ItemCategory[] = ITEM_CATEGORY_GROUPS.flatMap(
  (group) => group.categories
);

export function getGroupedItemCategories(allCategories: ItemCategory[]): ItemCategoryGroup[] {
  const knownLower = new Set<string>();
  ITEM_CATEGORY_GROUPS.forEach((g) => {
    g.categories.forEach((c) => knownLower.add(c.toLowerCase()));
  });

  const allLowerMap = new Map<string, ItemCategory>();
  allCategories.forEach((c) => {
    const clean = String(c || '').trim();
    if (clean && !allLowerMap.has(clean.toLowerCase())) {
      allLowerMap.set(clean.toLowerCase(), clean);
    }
  });

  const groups: ItemCategoryGroup[] = ITEM_CATEGORY_GROUPS.map((g) => ({
    ...g,
    categories: [...g.categories],
  }));

  const customCats: ItemCategory[] = [];
  allLowerMap.forEach((orig, lower) => {
    if (!knownLower.has(lower)) {
      customCats.push(orig);
    }
  });

  if (customCats.length > 0) {
    groups.push({
      id: 'custom',
      label: 'Custom / අනෙකුත් අභිරුචි කාණ්ඩ',
      categories: customCats,
    });
  }

  return groups;
}

export const DEFAULT_ITEM_UNITS: UnitOption[] = [
  { value: 'kg', label: 'කිලෝග්‍රෑම් (kg)' },
  { value: 'g', label: 'ග්‍රෑම් (g)' },
  { value: 'L', label: 'ලීටර් (L)' },
  { value: 'ml', label: 'මිලිලීටර් (ml)' },
  { value: 'packet', label: 'පැකට් (Packet)' },
  { value: 'bottle', label: 'බෝතල් (Bottle)' },
  { value: 'pcs', label: 'කෑලි (Pieces)' },
  { value: 'm', label: 'මීටර් (m / Meter)' },
  { value: 'ft', label: 'අඩි (ft / Feet)' },
  { value: 'inch', label: 'අඟල් (inch)' },
  { value: 'cm', label: 'සෙ.මී. (cm)' },
  { value: 'mm', label: 'මි.මී. (mm)' },
  { value: 'sqft', label: 'වර්ග අඩි (sq.ft)' },
  { value: 'roll', label: 'රෝල් (Roll)' },
  { value: 'bag', label: 'බෑග් (Bag)' },
  { value: 'tin', label: 'ටින් (Tin)' },
  { value: 'box', label: 'පෙට්ටි (Box)' },
  { value: 'sheet', label: 'ෂීට් (Sheet)' },
  { value: 'bar', label: 'බාර් / දඬු (Bar)' },
  { value: 'pair', label: 'යුගල (Pair)' },
  { value: 'set', label: 'සෙට් (Set)' },
  { value: 'tube', label: 'ටියුබ් (Tube)' },
  { value: 'coil', label: 'කොයිල් (Coil)' },
];

export const DEFAULT_MEASUREMENT_SYMBOLS = [
  'kg',
  'g',
  'L',
  'ml',
  'm',
  'ft',
  'in',
  'cm',
  'mm',
  'sq.ft',
] as const;

export const DIMENSION_UNITS = ['m', 'ft', 'in', 'cm', 'mm'] as const;

export const DEFAULT_SIZE_PRESETS: string[] = [
  '50kg',
  '25kg',
  '1L',
  '4L',
  '10m',
  '20m',
  '4×8ft',
  '1/2 in',
  '3/4 in',
  '1 in',
  '2 in',
];

const CUSTOM_CATEGORIES_KEY = 'lanka_pos_custom_categories_v1';
const CUSTOM_UNITS_KEY = 'lanka_pos_custom_units_v1';
const CUSTOM_SIZES_KEY = 'lanka_pos_custom_sizes_v1';

export function formatItemUnitLabel(unit: string, customUnits: UnitOption[] = []): string {
  const clean = String(unit || '').trim();
  if (!clean) return '';
  const foundDefault = DEFAULT_ITEM_UNITS.find((u) => u.value.toLowerCase() === clean.toLowerCase());
  if (foundDefault) return foundDefault.label;
  const foundCustom = customUnits.find((u) => u.value.toLowerCase() === clean.toLowerCase());
  if (foundCustom) return foundCustom.label;
  return clean;
}

export function loadCustomCategories(phoneOverride?: string | null): string[] {
  try {
    const raw = localStorage.getItem(getStorageKey(CUSTOM_CATEGORIES_KEY, phoneOverride));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c) => String(c || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveCustomCategory(name: string, phoneOverride?: string | null): string[] {
  const trimmed = String(name || '').trim();
  const existing = loadCustomCategories(phoneOverride);
  if (!trimmed) return existing;
  const alreadyExists =
    DEFAULT_ITEM_CATEGORIES.some((c) => c.toLowerCase() === trimmed.toLowerCase()) ||
    existing.some((c) => c.toLowerCase() === trimmed.toLowerCase());
  if (alreadyExists) return existing;
  const next = [...existing, trimmed];
  try {
    localStorage.setItem(getStorageKey(CUSTOM_CATEGORIES_KEY, phoneOverride), JSON.stringify(next));
  } catch {}
  return next;
}

export function loadCustomUnits(phoneOverride?: string | null): UnitOption[] {
  try {
    const raw = localStorage.getItem(getStorageKey(CUSTOM_UNITS_KEY, phoneOverride));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((u) => ({
        value: String(u?.value || '').trim(),
        label: String(u?.label || u?.value || '').trim(),
      }))
      .filter((u) => u.value.length > 0);
  } catch {
    return [];
  }
}

export function saveCustomUnit(
  valueInput: string,
  labelInput?: string,
  phoneOverride?: string | null
): { units: UnitOption[]; addedValue: string } {
  const trimmedVal = String(valueInput || '').trim();
  const existing = loadCustomUnits(phoneOverride);
  if (!trimmedVal) return { units: existing, addedValue: '' };

  const matchDefault = DEFAULT_ITEM_UNITS.find((u) => u.value.toLowerCase() === trimmedVal.toLowerCase());
  if (matchDefault) return { units: existing, addedValue: matchDefault.value };

  const matchExisting = existing.find((u) => u.value.toLowerCase() === trimmedVal.toLowerCase());
  if (matchExisting) return { units: existing, addedValue: matchExisting.value };

  const cleanLabel = String(labelInput || '').trim();
  const formattedLabel = cleanLabel && cleanLabel !== trimmedVal ? `${cleanLabel} (${trimmedVal})` : trimmedVal;
  const next = [...existing, { value: trimmedVal, label: formattedLabel }];
  try {
    localStorage.setItem(getStorageKey(CUSTOM_UNITS_KEY, phoneOverride), JSON.stringify(next));
  } catch {}
  return { units: next, addedValue: trimmedVal };
}

export function loadCustomSizes(phoneOverride?: string | null): string[] {
  try {
    const raw = localStorage.getItem(getStorageKey(CUSTOM_SIZES_KEY, phoneOverride));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((s) => String(s || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveCustomSize(sizeInput: string, phoneOverride?: string | null): string[] {
  const trimmed = String(sizeInput || '').trim();
  const existing = loadCustomSizes(phoneOverride);
  if (!trimmed) return existing;
  const alreadyExists =
    DEFAULT_SIZE_PRESETS.some((s) => s.toLowerCase() === trimmed.toLowerCase()) ||
    existing.some((s) => s.toLowerCase() === trimmed.toLowerCase());
  if (alreadyExists) return existing;
  const next = [...existing, trimmed];
  try {
    localStorage.setItem(getStorageKey(CUSTOM_SIZES_KEY, phoneOverride), JSON.stringify(next));
  } catch {}
  return next;
}

export function removeCustomSize(sizeInput: string, phoneOverride?: string | null): string[] {
  const trimmed = String(sizeInput || '').trim();
  const existing = loadCustomSizes(phoneOverride);
  const next = existing.filter((s) => s.toLowerCase() !== trimmed.toLowerCase());
  try {
    localStorage.setItem(getStorageKey(CUSTOM_SIZES_KEY, phoneOverride), JSON.stringify(next));
  } catch {}
  return next;
}

export function buildDimensionMeasurementString(
  length: string,
  width: string,
  height: string,
  unit: string
): string {
  const l = length.trim();
  const w = width.trim();
  const h = height.trim();
  const u = unit.trim() || 'm';
  const parts: string[] = [];
  if (l && w && h) {
    return `${l}×${w}×${h} ${u}`;
  }
  if (l && w) {
    return `${l}×${w} ${u}`;
  }
  if (l && h) {
    return `දිග ${l} × උස ${h} ${u}`;
  }
  if (w && h) {
    return `පළල ${w} × උස ${h} ${u}`;
  }
  if (l) parts.push(`දිග ${l}${u}`);
  if (w) parts.push(`පළල ${w}${u}`);
  if (h) parts.push(`උස ${h}${u}`);
  return parts.join(' × ');
}
