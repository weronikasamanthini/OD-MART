import { Item, BarcodeParseResult } from '../types';

/**
 * Parses scanned barcode based on the retail weighing scale rule:
 * - First 8 digits: Product identifier (e.g. 20260901 = Fresh Chicken)
 * - Last 5 digits: Weight in grams (e.g. 01500 = 1500g = 1.500 kg)
 * Also supports direct 8-digit or custom barcodes.
 */
/**
 * Normalizes barcode string by removing AIM symbology prefixes (like ]C1, ]E0, ]e0),
 * non-printable ASCII control characters, quotes, and whitespace.
 */
function sanitizeBarcode(raw: string): string {
  if (!raw) return '';
  return raw
    // Remove non-printable control characters (CR, LF, TAB, STX, ETX, GS etc.)
    .replace(/[\x00-\x1F\x7F]/g, '')
    // Remove AIM Symbology identifiers like ]C1, ]e0, ]E0, ]E4, ]A0, ]I0
    .replace(/^\][a-zA-Z0-9]{2,3}/, '')
    // Remove quotes and whitespace
    .replace(/['"`\s]/g, '')
    .trim();
}

/**
 * Strips leading zeros from numeric strings (e.g. "00479" -> "479")
 */
function stripLeadingZeros(str: string): string {
  return str.replace(/^0+/, '');
}

/**
 * Strips non-alphanumeric separators (hyphens, dots, slashes)
 */
function toAlphaNumeric(str: string): string {
  return str.replace(/[^a-zA-Z0-9]/g, '');
}

function isItemSoldByWeight(item: Item): boolean {
  return Boolean(item.isWeighed || item.unit === 'kg' || item.unit === 'g');
}

/**
 * Parses scanned barcode based on:
 * 1. Strict exact match (exact string, case-insensitive, leading zero, UPC/EAN padding, GTIN-14 exact, doubled rapid scan, separator-free)
 * 2. Electronic Weighing Scale Barcodes (8-digit/variable-digit base + 5-digit grams, 20-29/02 + 5-digit PLU + 5-digit weight + check, 6-digit code + 5-digit weight, 12-digit scale formats)
 * 3. Loose check-digit / >= 8-digit prefix tolerance matching
 * 4. Item number (#1, 1, 141)
 */
export function decodeBarcode(rawInput: string, itemsList: Item[]): BarcodeParseResult {
  const cleaned = sanitizeBarcode(rawInput);

  if (!cleaned) {
    return {
      rawBarcode: '',
      baseBarcode: '',
      isWeighedScaleBarcode: false,
    };
  }

  const cleanedLower = cleaned.toLowerCase();
  const cleanedNoZeros = stripLeadingZeros(cleaned);
  const cleanedAlphaNum = toAlphaNumeric(cleanedLower);

  // Helper: Strict exact match ONLY (never matches scale barcodes via prefix/substring rules)
  const isStrictBarcodeMatch = (item: Item): boolean => {
    if (!item.barcode && !item.id) return false;
    const itemBc = sanitizeBarcode(String(item.barcode || ''));
    if (!itemBc) return false;

    // 1. Direct exact match
    if (itemBc === cleaned) return true;

    // 2. Case-insensitive exact match
    const itemBcLower = itemBc.toLowerCase();
    if (itemBcLower === cleanedLower) return true;

    // 3. Leading zero tolerance match (e.g. stored as "0479..." vs scanned "479...", or "0012" vs "12")
    const itemBcNoZeros = stripLeadingZeros(itemBc);
    if (cleanedNoZeros.length > 0 && itemBcNoZeros.length > 0 && itemBcNoZeros === cleanedNoZeros) {
      return true;
    }

    // 4. UPC-A / EAN-13 padding (12 vs 13 digits with leading zero)
    if (cleaned.length === 12 && '0' + cleaned === itemBc) return true;
    if (itemBc.length === 12 && '0' + itemBc === cleaned) return true;
    if (cleaned.length >= 11 && cleaned.length <= 13 && itemBc.length >= 11 && itemBc.length <= 13) {
      if (cleaned.padStart(13, '0') === itemBc.padStart(13, '0')) return true;
    }

    // 5. GTIN-14 / ITF-14 outer-carton 14 digits vs exact 13 digits
    if (cleaned.length === 14) {
      const sub13 = cleaned.substring(1);
      if (sub13 === itemBc || stripLeadingZeros(sub13) === itemBcNoZeros) return true;
    }
    if (itemBc.length === 14) {
      const sub13 = itemBc.substring(1);
      if (sub13 === cleaned || stripLeadingZeros(sub13) === cleanedNoZeros) return true;
    }

    // 6. Concatenated / Doubled rapid scan (e.g. 2026090120260901)
    if (cleaned.length >= 8 && cleaned.length % 2 === 0) {
      const halfLen = cleaned.length / 2;
      const firstHalf = cleaned.substring(0, halfLen);
      const secondHalf = cleaned.substring(halfLen);
      if (firstHalf === secondHalf) {
        if (
          itemBc === firstHalf ||
          itemBcLower === firstHalf.toLowerCase() ||
          itemBcNoZeros === stripLeadingZeros(firstHalf)
        ) {
          return true;
        }
      }
    }

    // 7. Separator-free alphanumeric match (e.g. '2026-1041' matched with '20261041')
    if (cleanedAlphaNum.length >= 3) {
      const itemAlphaNum = toAlphaNumeric(itemBcLower);
      if (itemAlphaNum === cleanedAlphaNum) return true;
    }

    return false;
  };

  // Helper: Loose check-digit & >= 8-digit prefix match (runs AFTER scale barcode detection)
  const isLooseBarcodeMatch = (item: Item): boolean => {
    if (isStrictBarcodeMatch(item)) return true;
    const itemBc = sanitizeBarcode(String(item.barcode || ''));
    if (!itemBc) return false;
    const itemBcNoZeros = stripLeadingZeros(itemBc);

    // Check digit tolerance: 13 digits vs 12 digits (omitted check digit on scanner or in inventory)
    if (cleaned.length === 13 && itemBc.length === 12 && cleaned.startsWith(itemBc)) return true;
    if (itemBc.length === 13 && cleaned.length === 12 && itemBc.startsWith(cleaned)) return true;

    // EAN-8 Check digit tolerance: 8 digits vs 7 digits
    if (cleaned.length === 8 && itemBc.length === 7 && cleaned.startsWith(itemBc)) return true;
    if (itemBc.length === 8 && cleaned.length === 7 && itemBc.startsWith(cleaned)) return true;

    // GTIN-14 partial 12-digit match
    if (cleaned.length === 14 && itemBc.length === 12 && cleaned.substring(1).startsWith(itemBc)) return true;
    if (itemBc.length === 14 && cleaned.length === 12 && itemBc.substring(1).startsWith(cleaned)) return true;
    if (cleaned.length === 14 && stripLeadingZeros(cleaned.substring(1)) === itemBcNoZeros) return true;

    // Universal 8-digit and greater (>= 8 digits) base barcode matching
    if (cleaned.length >= 8 && itemBc.length >= 8) {
      if (cleaned.startsWith(itemBc) || itemBc.startsWith(cleaned)) {
        return true;
      }
      if (cleaned.substring(0, 8) === itemBc.substring(0, 8)) {
        return true;
      }
    }
    if (itemBc.length === 8 && cleaned.length >= 8 && cleaned.startsWith(itemBc)) {
      return true;
    }
    if (cleaned.length === 8 && itemBc.length >= 8 && itemBc.startsWith(cleaned)) {
      return true;
    }

    return false;
  };

  // 1. Strict exact barcode match takes top priority (e.g. scanning an exact 13-digit SKU or 8-digit base SKU)
  const strictMatchedItem = itemsList.find(isStrictBarcodeMatch);
  if (strictMatchedItem) {
    return {
      rawBarcode: cleaned,
      baseBarcode: strictMatchedItem.barcode,
      isWeighedScaleBarcode: false,
      matchedItem: strictMatchedItem,
    };
  }

  // 2. Electronic scale barcode detection BEFORE loose prefix/check-digit matching:
  //    Supports 10-16 digit numeric scale labels (e.g., 8-digit base + 5-digit grams = 13 digits,
  //    10-digit base + 5-digit grams = 15 digits, or EAN-13/12 PLU + grams + check digit).
  if (/^\d{10,16}$/.test(cleaned)) {
    const buildScaleResult = (
      item: Item,
      weightGrams: number,
      baseBarcode: string
    ): BarcodeParseResult => {
      const normalizedGrams = !isNaN(weightGrams) && weightGrams > 0 ? weightGrams : 1000;
      const weightKg = Math.round((normalizedGrams / 1000) * 1000) / 1000;
      return {
        rawBarcode: cleaned,
        baseBarcode,
        isWeighedScaleBarcode: true,
        weightGrams: normalizedGrams,
        weightKg,
        matchedItem: item,
      };
    };

    // Format A: Stored weighed item barcode (>= 4 digits) + 5-digit weight in grams (+ optional 1 check digit)
    // Sort by longest stored barcode first for unambiguous matching
    const weighedWithBarcode = itemsList
      .filter((item) => isItemSoldByWeight(item) && sanitizeBarcode(String(item.barcode || '')).length >= 4)
      .map((item) => ({ item, bc: sanitizeBarcode(String(item.barcode || '')) }))
      .sort((a, b) => b.bc.length - a.bc.length);

    for (const { item, bc } of weighedWithBarcode) {
      if (!/^\d+$/.test(bc)) continue;
      if (cleaned.startsWith(bc)) {
        const restLen = cleaned.length - bc.length;
        if (restLen === 5 || restLen === 6) {
          // 5 trailing digits = grams (e.g. 20260901 + 01500), 6 trailing digits = 5-digit grams + 1 check digit
          const weightSegment = cleaned.substring(bc.length, bc.length + 5);
          const grams = parseInt(weightSegment, 10);
          return buildScaleResult(item, grams, bc);
        }
      }
    }

    const isScalePrefix = /^(2[0-9]|02)/.test(cleaned);

    // Format B: 13-digit EAN-13 Scale Prefix (20-29 or 02) + 5-digit PLU + 5-digit weight (grams) + 1 check digit
    if (cleaned.length === 13 && isScalePrefix) {
      const plu5 = cleaned.substring(2, 7);
      const pluNoZeros = stripLeadingZeros(plu5);
      const pluNum = parseInt(plu5, 10);
      const weightSegment5 = cleaned.substring(7, 12);
      const weightGrams5 = parseInt(weightSegment5, 10);

      const scaleItem5 =
        itemsList.find((item) => {
          if (!isItemSoldByWeight(item)) return false;
          const bc = sanitizeBarcode(String(item.barcode || ''));
          if (!bc) return false;
          const bcNoZeros = stripLeadingZeros(bc);
          return (
            bc === plu5 ||
            (pluNoZeros.length > 0 && bcNoZeros === pluNoZeros) ||
            bc === cleaned.substring(0, 7) ||
            bc === `20${plu5}` ||
            bc === `02${plu5}`
          );
        }) ||
        itemsList.find(
          (item) => isItemSoldByWeight(item) && !isNaN(pluNum) && pluNum > 0 && item.itemNumber === pluNum
        );

      if (scaleItem5) {
        return buildScaleResult(scaleItem5, weightGrams5, scaleItem5.barcode);
      }
    }

    // Format C: 13-digit Scale Prefix (20-29 or 02) + 6-digit Item Code + 5-digit weight (grams)
    if (cleaned.length === 13 && isScalePrefix) {
      const code6 = cleaned.substring(2, 8);
      const code6NoZeros = stripLeadingZeros(code6);
      const weightSegment6 = cleaned.substring(8, 13);
      const weightGrams6 = parseInt(weightSegment6, 10);

      const scaleItem6 = itemsList.find((item) => {
        if (!isItemSoldByWeight(item)) return false;
        const bc = sanitizeBarcode(String(item.barcode || ''));
        if (!bc) return false;
        return (
          bc === code6 ||
          (code6NoZeros.length > 0 && stripLeadingZeros(bc) === code6NoZeros) ||
          bc === cleaned.substring(0, 8)
        );
      });

      if (scaleItem6) {
        return buildScaleResult(scaleItem6, weightGrams6, scaleItem6.barcode);
      }
    }

    // Format D: 12-digit Scale Barcodes (PP + 5 PLU + 5 weight, OR '2' + 5 PLU + 5 weight + check)
    if (cleaned.length === 12) {
      const candidates: Array<{ plu: string; prefixWithPlu: string; weightStr: string }> = [];
      if (isScalePrefix) {
        candidates.push({
          plu: cleaned.substring(2, 7),
          prefixWithPlu: cleaned.substring(0, 7),
          weightStr: cleaned.substring(7, 12),
        });
      }
      if (cleaned.startsWith('2')) {
        candidates.push({
          plu: cleaned.substring(1, 6),
          prefixWithPlu: cleaned.substring(0, 6),
          weightStr: cleaned.substring(6, 11),
        });
      }
      for (const cand of candidates) {
        const pluNoZeros = stripLeadingZeros(cand.plu);
        const pluNum = parseInt(cand.plu, 10);
        const match12 =
          itemsList.find((item) => {
            if (!isItemSoldByWeight(item)) return false;
            const bc = sanitizeBarcode(String(item.barcode || ''));
            if (!bc) return false;
            const bcNoZeros = stripLeadingZeros(bc);
            return (
              bc === cand.plu ||
              (pluNoZeros.length > 0 && bcNoZeros === pluNoZeros) ||
              bc === cand.prefixWithPlu
            );
          }) ||
          itemsList.find(
            (item) => isItemSoldByWeight(item) && !isNaN(pluNum) && pluNum > 0 && item.itemNumber === pluNum
          );
        if (match12) {
          return buildScaleResult(match12, parseInt(cand.weightStr, 10), match12.barcode);
        }
      }
    }
  }

  // 3. Loose check-digit / >= 8-digit prefix match fallback (for non-scale packaged barcodes)
  const looseMatchedItem = itemsList.find(isLooseBarcodeMatch);
  if (looseMatchedItem) {
    return {
      rawBarcode: cleaned,
      baseBarcode: looseMatchedItem.barcode,
      isWeighedScaleBarcode: false,
      matchedItem: looseMatchedItem,
    };
  }

  // 4. Match by sequential item number (e.g. explicitly typed "#1", "#2", "#141")
  if (cleaned.startsWith('#')) {
    const itemNum = parseInt(cleaned.substring(1), 10);
    if (!isNaN(itemNum) && itemNum > 0) {
      const matchedByNumber = itemsList.find((item) => item.itemNumber === itemNum);
      if (matchedByNumber) {
        return {
          rawBarcode: cleaned,
          baseBarcode: matchedByNumber.barcode,
          isWeighedScaleBarcode: false,
          matchedItem: matchedByNumber,
          matchedByItemNumber: true,
        };
      }
    }
  } else if (/^\d{1,4}$/.test(cleaned)) {
    // Short 1-4 digit manual number fallback ONLY when no item in the database uses that barcode
    const itemNum = parseInt(cleaned, 10);
    if (itemNum > 0) {
      const matchedByNumber = itemsList.find((item) => item.itemNumber === itemNum);
      if (matchedByNumber) {
        return {
          rawBarcode: cleaned,
          baseBarcode: matchedByNumber.barcode,
          isWeighedScaleBarcode: false,
          matchedItem: matchedByNumber,
          matchedByItemNumber: true,
        };
      }
    }
  }

  return {
    rawBarcode: cleaned,
    baseBarcode: cleaned,
    isWeighedScaleBarcode: false,
    matchedItem: undefined,
  };
}

/**
 * Finds ALL matching items when a barcode (especially <= 8 digits or 8-digit shared prefix) is read.
 * Returns deduplicated matches ordered by exact match first, plus the standard decodeBarcode parseResult.
 */
export function findAllBarcodeMatches(
  rawInput: string,
  itemsList: Item[]
): { matches: Item[]; parseResult: BarcodeParseResult } {
  const parseResult = decodeBarcode(rawInput, itemsList);
  const cleaned = sanitizeBarcode(rawInput);
  if (!cleaned) {
    return { matches: [], parseResult };
  }

  const cleanedLower = cleaned.toLowerCase();
  const cleanedNoZeros = stripLeadingZeros(cleaned);
  const cleanedAlphaNum = toAlphaNumeric(cleanedLower);
  const isHashNumber = cleaned.startsWith('#');

  const isExactBarcodeMatch = (item: Item): boolean => {
    const itemBc = sanitizeBarcode(String(item.barcode || ''));
    if (!itemBc) return false;
    const itemBcLower = itemBc.toLowerCase();
    const itemBcNoZeros = stripLeadingZeros(itemBc);

    if (itemBc === cleaned || itemBcLower === cleanedLower) return true;
    if (cleanedNoZeros.length > 0 && itemBcNoZeros.length > 0 && itemBcNoZeros === cleanedNoZeros) return true;
    if (cleaned.length === 12 && '0' + cleaned === itemBc) return true;
    if (itemBc.length === 12 && '0' + itemBc === cleaned) return true;
    if (cleaned.length >= 11 && cleaned.length <= 13 && itemBc.length >= 11 && itemBc.length <= 13) {
      if (cleaned.padStart(13, '0') === itemBc.padStart(13, '0')) return true;
    }
    if (cleanedAlphaNum.length >= 3 && toAlphaNumeric(itemBcLower) === cleanedAlphaNum) return true;

    return false;
  };

  const isWithin8DigitPrefixMatch = (item: Item): boolean => {
    const itemBc = sanitizeBarcode(String(item.barcode || ''));
    if (!itemBc) return false;
    const itemBcLower = itemBc.toLowerCase();

    // Within 8 digits (4 to 8 chars): match items whose barcode starts with scanned digits or shares 8-digit prefix
    if (cleaned.length >= 4 && cleaned.length <= 8) {
      if (itemBcLower.startsWith(cleanedLower)) return true;
      if (cleanedLower.startsWith(itemBcLower) && itemBcLower.length >= 4) return true;
    }
    if (cleaned.length >= 8 && itemBc.length >= 8) {
      if (cleaned.substring(0, 8) === itemBc.substring(0, 8)) return true;
    }
    return false;
  };

  const matchedMap = new Map<string, Item>();

  if (!isHashNumber) {
    if (parseResult.isWeighedScaleBarcode && parseResult.matchedItem) {
      // Scale barcode matched a weighed item cleanly: include the matched item and any items sharing the exact same baseBarcode
      const baseSanitized = sanitizeBarcode(String(parseResult.baseBarcode || '')).toLowerCase();
      const baseNoZeros = stripLeadingZeros(baseSanitized);
      matchedMap.set(parseResult.matchedItem.id, parseResult.matchedItem);
      if (baseSanitized) {
        itemsList.forEach((item) => {
          const bc = sanitizeBarcode(String(item.barcode || '')).toLowerCase();
          if (bc && (bc === baseSanitized || (baseNoZeros.length > 0 && stripLeadingZeros(bc) === baseNoZeros))) {
            matchedMap.set(item.id, item);
          }
        });
      }
    } else {
      // 1. Collect all strict exact matches
      itemsList.forEach((item) => {
        if (isExactBarcodeMatch(item)) {
          matchedMap.set(item.id, item);
        }
      });

      // 2. If scanned barcode is within 8 digits (<= 8 chars), include prefix matches so multiple items sharing <=8-digit codes appear together
      if (cleaned.length <= 8) {
        itemsList.forEach((item) => {
          if (isWithin8DigitPrefixMatch(item)) {
            matchedMap.set(item.id, item);
          }
        });
      } else if (matchedMap.size === 0) {
        // Fallback for non-scale >8 digit barcodes (check-digit / prefix tolerance)
        itemsList.forEach((item) => {
          if (isWithin8DigitPrefixMatch(item)) {
            matchedMap.set(item.id, item);
          }
        });
      }
    }
  }

  // Fallback to single item matched by decodeBarcode (e.g. #itemNumber or 1-4 digit itemNumber)
  if (matchedMap.size === 0 && parseResult.matchedItem) {
    matchedMap.set(parseResult.matchedItem.id, parseResult.matchedItem);
  }

  // Sort exact barcode matches first, then by itemNumber/name
  const matches = Array.from(matchedMap.values()).sort((a, b) => {
    const aExact = sanitizeBarcode(a.barcode || '').toLowerCase() === cleanedLower ? 0 : 1;
    const bExact = sanitizeBarcode(b.barcode || '').toLowerCase() === cleanedLower ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return (a.itemNumber || 999999) - (b.itemNumber || 999999);
  });

  return { matches, parseResult };
}

/**
 * Plays a pleasant pos scanner beep
 */
let sharedAudioCtx: AudioContext | null = null;

export function playScanBeep(type: 'success' | 'error' = 'success') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const ctx = sharedAudioCtx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1760, ctx.currentTime); // A6
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.12);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, ctx.currentTime);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.25);
    }
  } catch (err) {
    // Audio feedback error
  }
}

const lkrFormatter = new Intl.NumberFormat('en-LK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format currency in Sri Lankan Rupees (LKR)
 */
export function formatLKR(amount: number): string {
  return lkrFormatter.format(amount || 0);
}
