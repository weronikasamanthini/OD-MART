import { DeliveryRatesConfig, DeliveryVehicleRate, DeliveryVehicleType } from '../types';

export const DELIVERY_VEHICLE_TYPES: DeliveryVehicleType[] = [
  'motorcycle',
  'threewheeler',
  'lorry',
  'courier',
];

export const DEFAULT_DELIVERY_RATES: DeliveryRatesConfig = {
  motorcycle: { enabled: false, firstKmRate: 0, additionalKmRate: 0 },
  threewheeler: { enabled: false, firstKmRate: 0, additionalKmRate: 0 },
  lorry: { enabled: false, firstKmRate: 0, additionalKmRate: 0 },
  courier: { enabled: false, firstKmRate: 0, additionalKmRate: 0 },
};

export function isWeightBasedDeliveryVehicle(vehicle?: DeliveryVehicleType | string): boolean {
  return vehicle === 'courier';
}

export function sanitizeDeliveryVehicleRate(raw: any): DeliveryVehicleRate {
  const first = Math.max(0, Math.round((Number(raw?.firstKmRate) || 0) * 100) / 100);
  const additional = Math.max(0, Math.round((Number(raw?.additionalKmRate) || 0) * 100) / 100);
  return {
    enabled: Boolean(raw?.enabled),
    firstKmRate: Number.isFinite(first) ? first : 0,
    additionalKmRate: Number.isFinite(additional) ? additional : 0,
  };
}

export function normalizeDeliveryRates(raw?: Partial<DeliveryRatesConfig> | null): DeliveryRatesConfig {
  return {
    motorcycle: sanitizeDeliveryVehicleRate(raw?.motorcycle),
    threewheeler: sanitizeDeliveryVehicleRate(raw?.threewheeler),
    lorry: sanitizeDeliveryVehicleRate(raw?.lorry),
    courier: sanitizeDeliveryVehicleRate(raw?.courier),
    ...(raw?.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
  };
}

export function getEnabledDeliveryVehicles(
  config?: Partial<DeliveryRatesConfig> | null
): { vehicle: DeliveryVehicleType; rate: DeliveryVehicleRate }[] {
  if (!config) return [];
  const norm = normalizeDeliveryRates(config);
  return DELIVERY_VEHICLE_TYPES
    .map((vehicle) => ({
      vehicle,
      rate: norm[vehicle] || { enabled: false, firstKmRate: 0, additionalKmRate: 0 },
    }))
    .filter((entry) => entry.rate.enabled);
}

export function pickNewerDeliveryRates(
  a?: Partial<DeliveryRatesConfig> | null,
  b?: Partial<DeliveryRatesConfig> | null
): DeliveryRatesConfig | undefined {
  if (!a && !b) return undefined;
  if (!a) return normalizeDeliveryRates(b);
  if (!b) return normalizeDeliveryRates(a);

  const normA = normalizeDeliveryRates(a);
  const normB = normalizeDeliveryRates(b);
  const tsA = normA.updatedAt ? new Date(normA.updatedAt).getTime() || 0 : 0;
  const tsB = normB.updatedAt ? new Date(normB.updatedAt).getTime() || 0 : 0;

  if (tsB > tsA) return normB;
  if (tsA > tsB) return normA;

  const activeA = getEnabledDeliveryVehicles(normA).length;
  const activeB = getEnabledDeliveryVehicles(normB).length;
  if (activeB > activeA) return normB;
  if (activeA > activeB) return normA;
  return normA;
}

export function calculateDeliveryFee(
  rate?: DeliveryVehicleRate | null,
  units: number = 1
): number {
  if (!rate || !rate.enabled) return 0;
  const qty = Math.max(1, Number(units) || 1);
  const extraUnits = Math.max(0, qty - 1);
  const first = Math.max(0, Number(rate.firstKmRate) || 0);
  const additional = Math.max(0, Number(rate.additionalKmRate) || 0);
  return Math.round((first + extraUnits * additional) * 100) / 100;
}

export function parseUnitWeightToKg(rawUnit?: string, netWeightVolume?: string): number | null {
  const nwv = String(netWeightVolume || '').trim().toLowerCase();
  if (nwv) {
    const match = nwv.match(/([\d.]+)\s*(kg|kilo|g|gm|gram|grams|l|ltr|liter|litre|ml)/i);
    if (match) {
      const val = parseFloat(match[1]);
      const u = match[2].toLowerCase();
      if (Number.isFinite(val) && val > 0) {
        if (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams' || u === 'ml') {
          return val / 1000;
        }
        return val;
      }
    }
  }
  const unitLow = String(rawUnit || '').trim().toLowerCase();
  if (unitLow === 'kg' || unitLow === 'l') return 1;
  if (unitLow === 'g' || unitLow === 'ml') return 0.001;
  return null;
}

export function estimateCartWeightKg(
  lines: Array<{
    product: { unit?: string; isWeighed?: boolean; netWeightVolume?: string };
    quantity: number;
  }>
): number {
  let totalKg = 0;
  for (const line of lines) {
    const qty = Math.max(0, Number(line?.quantity) || 0);
    if (qty <= 0) continue;
    const perUnit = parseUnitWeightToKg(line.product?.unit, line.product?.netWeightVolume);
    if (perUnit !== null) {
      totalKg += qty * perUnit;
    } else {
      totalKg += qty * 0.5;
    }
  }
  const rounded = Math.round(totalKg * 10) / 10;
  return Math.max(1, rounded || 1);
}

export function getDeliveryVehicleLabel(
  vehicle: DeliveryVehicleType | string | undefined,
  language: 'si' | 'en' = 'si'
): string {
  switch (vehicle) {
    case 'motorcycle':
      return language === 'si' ? 'මෝටර් සයිකල්' : 'Motorcycle';
    case 'threewheeler':
      return language === 'si' ? 'ත්‍රීරෝද රථ' : 'Three-Wheeler';
    case 'lorry':
      return language === 'si' ? 'ලොරි රථ' : 'Lorry';
    case 'courier':
      return language === 'si' ? 'කුරියර් සේවාව (Courier)' : 'Courier Service';
    default:
      return language === 'si' ? 'ප්‍රවාහනය' : 'Delivery';
  }
}
