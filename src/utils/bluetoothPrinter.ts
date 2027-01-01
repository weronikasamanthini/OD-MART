import { Bill, StoreSettings, CreditSettlement } from '../types';
import { formatLKR } from './barcodeDecoder';
import { buildOnlineStoreQrUrl } from './onlineOrderUrl';

/**
 * Utility for Bluetooth 5805DD thermal printer (58mm width, 32 columns).
 * Generates pure English ESC/POS commands and text (NO Sinhala characters),
 * with exact layout specified by user:
 * 1. Store Name
 * 2. Telephone
 * 3. City
 * 4. Date, Time, Invoice No:
 * 5. Columns: ITEM, QTY, RATE, TOTAL
 * 6. Other details below (Subtotal, Discount, Net Total, Payment, Cash, Change, Total items)
 * 7. Bottom credit on every bill: "Software by Samantha  TP: 0761402409"
 */

const LINE_WIDTH = 32;

/**
 * Remove any Sinhala characters and ensure clean English ASCII text.
 * If name is purely Sinhala or empty, fall back to English item number or label.
 */
export function sanitizeToEnglish(text: string, fallback = 'ITEM'): string {
  if (!text) return fallback;
  // Remove Sinhala unicode range \u0D80-\u0DFF
  const withoutSinhala = text.replace(/[\u0D80-\u0DFF]/g, '').trim();
  // Strip non-printable or weird unicode chars
  const asciiOnly = withoutSinhala.replace(/[^\x20-\x7E]/g, '').trim();
  return asciiOnly.length > 0 ? asciiOnly : fallback;
}

const SINHALA_INDEP_VOWELS: Record<string, string> = {
  '\u0D85': 'a', '\u0D86': 'aa', '\u0D87': 'ae', '\u0D88': 'aee',
  '\u0D89': 'i', '\u0D8A': 'ii', '\u0D8B': 'u', '\u0D8C': 'uu',
  '\u0D8D': 'ri', '\u0D8E': 'rii', '\u0D91': 'e', '\u0D92': 'ee',
  '\u0D93': 'ai', '\u0D94': 'o', '\u0D95': 'oo', '\u0D96': 'au',
};

const SINHALA_CONSONANTS: Record<string, string> = {
  '\u0D9A': 'k', '\u0D9B': 'kh', '\u0D9C': 'g', '\u0D9D': 'gh', '\u0D9E': 'ng', '\u0D9F': 'ng',
  '\u0DA0': 'ch', '\u0DA1': 'chh', '\u0DA2': 'j', '\u0DA3': 'jh', '\u0DA4': 'ny', '\u0DA5': 'gn', '\u0DA6': 'nj',
  '\u0DA7': 't', '\u0DA8': 'th', '\u0DA9': 'd', '\u0DAA': 'dh', '\u0DAB': 'n', '\u0DAC': 'nd',
  '\u0DAD': 'th', '\u0DAE': 'th', '\u0DAF': 'd', '\u0DB0': 'dh', '\u0DB1': 'n', '\u0DB3': 'nd',
  '\u0DB4': 'p', '\u0DB5': 'ph', '\u0DB6': 'b', '\u0DB7': 'bh', '\u0DB8': 'm', '\u0DB9': 'mb',
  '\u0DBA': 'y', '\u0DBB': 'r', '\u0DBD': 'l', '\u0DC0': 'w',
  '\u0DC1': 'sh', '\u0DC2': 'sh', '\u0DC3': 's', '\u0DC4': 'h', '\u0DC5': 'l', '\u0DC6': 'f',
};

const SINHALA_VOWEL_SIGNS: Record<string, string> = {
  '\u0DCA': '', // Al-lakuna (virama - suppresses inherent 'a')
  '\u0DCF': 'a', '\u0DD0': 'ae', '\u0DD1': 'aee',
  '\u0DD2': 'i', '\u0DD3': 'ii', '\u0DD4': 'u', '\u0DD6': 'uu',
  '\u0DD8': 'ru', '\u0DD9': 'e', '\u0DDA': 'ee', '\u0DDB': 'ai',
  '\u0DDC': 'o', '\u0DDD': 'oo', '\u0DDE': 'au', '\u0DDF': 'lu',
};

/**
 * Transliterates Sinhala Unicode text into readable 7-bit ASCII (Singlish)
 * while preserving any existing English letters, digits, and punctuation.
 */
export function transliterateSinhalaToAscii(text: string): string {
  if (!text) return '';
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\u200D' || ch === '\u200C') continue;
    if (SINHALA_INDEP_VOWELS[ch] !== undefined) {
      out += SINHALA_INDEP_VOWELS[ch];
    } else if (SINHALA_CONSONANTS[ch] !== undefined) {
      const base = SINHALA_CONSONANTS[ch];
      // Skip ZWJ if present when checking following sign
      let nextIdx = i + 1;
      while (nextIdx < text.length && text[nextIdx] === '\u200D') {
        nextIdx++;
      }
      const nextCh = nextIdx < text.length ? text[nextIdx] : '';
      if (SINHALA_VOWEL_SIGNS[nextCh] !== undefined) {
        out += base + SINHALA_VOWEL_SIGNS[nextCh];
        i = nextIdx;
      } else {
        out += base + 'a';
      }
    } else if (ch === '\u0D82') {
      out += 'ng';
    } else if (ch === '\u0D83') {
      out += 'h';
    } else if (ch.charCodeAt(0) >= 0x0D80 && ch.charCodeAt(0) <= 0x0DFF) {
      // Any other Sinhala mark
      continue;
    } else {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Convert text to printable 7-bit ASCII for ESC/POS Bluetooth/USB thermal printers.
 * Keeps English intact and transliterates Sinhala text so addresses/names never blank out.
 */
export function toEscPosAscii(text: string, fallback = ''): string {
  if (!text) return fallback;
  const transliterated = /[\u0D80-\u0DFF]/.test(text)
    ? transliterateSinhalaToAscii(text)
    : text;
  const asciiOnly = transliterated.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  return asciiOnly.length > 0 ? asciiOnly : fallback;
}

/**
 * Wrap "PREFIX: value" cleanly across fixed-column thermal receipt lines.
 */
export function wrapEscPosLine(prefix: string, value: string, width = LINE_WIDTH): string[] {
  const full = `${prefix}${value}`.replace(/\s+/g, ' ').trim();
  if (!full) return [];
  if (full.length <= width) return [full];

  const indent = ' '.repeat(Math.min(2, width - 8));
  const lines: string[] = [];
  const words = full.split(' ');
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= width) {
        current = word;
      } else {
        let rest = word;
        while (rest.length > width) {
          lines.push(rest.slice(0, width));
          rest = indent + rest.slice(width);
        }
        current = rest;
      }
    } else if (current.length + 1 + word.length <= width) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (indent.length + word.length <= width) {
        current = indent + word;
      } else {
        let rest = indent + word;
        while (rest.length > width) {
          lines.push(rest.slice(0, width));
          rest = indent + rest.slice(width);
        }
        current = rest;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Render multiple labeled rows inside a crisp fixed-width ASCII box (+---...---+)
 * for 5805DD / 80mm thermal printers.
 */
export function wrapEscPosMultiBox(
  entries: Array<{ label: string; value?: string | null }>,
  width = LINE_WIDTH
): string[] {
  const innerWidth = Math.max(8, width - 4);
  const contentLines: string[] = [];
  for (const entry of entries) {
    const cleanVal = String(entry.value || '').replace(/\s+/g, ' ').trim();
    if (!cleanVal) continue;
    contentLines.push(...wrapEscPosLine(entry.label, cleanVal, innerWidth));
  }
  if (contentLines.length === 0) return [];
  const border = `+${'-'.repeat(width - 2)}+`;
  return [
    border,
    ...contentLines.map((line) => `| ${line.padEnd(innerWidth, ' ')} |`),
    border,
  ];
}

/**
 * Render a label + value inside a crisp fixed-width ASCII box (+---...---+)
 * for 5805DD / 80mm thermal printers.
 */
export function wrapEscPosBox(label: string, value: string, width = LINE_WIDTH): string[] {
  return wrapEscPosMultiBox([{ label, value }], width);
}

/**
 * Return item name strictly in the selected language when entered in both languages;
 * if the selected language was not entered, fall back to whichever language is present.
 */
export function getLocalizedItemName(
  item?: { nameSinhala?: string; nameEnglish?: string; itemNumber?: number } | null,
  language: 'si' | 'en' = 'si',
  fallback = ''
): string {
  if (!item) return fallback;
  const siName = (item.nameSinhala || '').trim();
  const enName = (item.nameEnglish || '').trim();
  if (language === 'si') {
    return siName || enName || fallback || (item.itemNumber ? `#${item.itemNumber}` : '');
  }
  return enName || siName || fallback || (item.itemNumber ? `#${item.itemNumber}` : '');
}

/**
 * Approximate printable character width (excluding zero-width Sinhala vowel signs/virama)
 */
function visualLength(text: string): number {
  return text.replace(/[\u0DCA\u0DCF-\u0DDF\u0DF2\u0DF3\u200D]/g, '').length;
}

/**
 * Align text left and right on a fixed-column line
 */
function lineLeftRight(left: string, right: string, width = LINE_WIDTH): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  const spaceCount = Math.max(1, width - visualLength(cleanLeft) - visualLength(cleanRight));
  return cleanLeft + ' '.repeat(spaceCount) + cleanRight;
}

/**
 * Center text on a fixed-column line
 */
function lineCenter(text: string, width = LINE_WIDTH): string {
  const clean = text.trim();
  const vLen = visualLength(clean);
  if (vLen >= width) return clean;
  const leftPad = Math.floor((width - vLen) / 2);
  return ' '.repeat(leftPad) + clean;
}

/**
 * Format receipt text strictly in English for 5805DD / 58mm printer (32 columns)
 */
export function generate5805DDReceiptText(bill: Bill, storeSettings: StoreSettings): string {
  const lines: string[] = [];
  const divider = '-'.repeat(LINE_WIDTH);
  const doubleDivider = '='.repeat(LINE_WIDTH);

  // 1. Store Name (weladasale nama)
  const storeName = sanitizeToEnglish(storeSettings.storeName || 'OD MART', 'OD MART');
  lines.push(lineCenter(storeName.toUpperCase()));

  // 2. Telephone Number (dewanuwa durakathana ankaya)
  const phone = storeSettings.phone || '0761402409';
  lines.push(lineCenter(`TEL: ${phone}`));

  // 3. City (eta pahalin nagaraya)
  const city = storeSettings.city ? sanitizeToEnglish(storeSettings.city, '') : '';
  if (city) lines.push(lineCenter(city.toUpperCase()));

  lines.push(divider);

  // 4. Date, Time, Invoice No:
  lines.push(lineLeftRight(`DATE: ${bill.date}`, `TIME: ${bill.time}`));
  lines.push(`INVOICE NO: ${bill.invoiceNumber}`);
  const custBoxLines = wrapEscPosMultiBox(
    [
      { label: 'CUSTOMER: ', value: bill.customerName ? toEscPosAscii(bill.customerName, '') : '' },
      { label: 'PHONE: ', value: bill.customerPhone ? toEscPosAscii(bill.customerPhone, '') : '' },
      { label: 'ADDRESS: ', value: bill.customerAddress ? toEscPosAscii(bill.customerAddress, '') : '' },
    ],
    LINE_WIDTH
  );
  if (custBoxLines.length > 0) {
    lines.push(...custBoxLines);
  }

  lines.push(divider);

  // 5. Column Headers: ITEM, QTY, RATE, TOTAL
  lines.push('ITEM');
  lines.push('  QTY          RATE        TOTAL');
  lines.push(divider);

  // 6. Items List (Bandha ekathu karanna)
  bill.items.forEach((cartItem, idx) => {
    const item = cartItem.item;
    // Pure English name only - no Sinhala
    const englishName = sanitizeToEnglish(
      item.nameEnglish || '',
      sanitizeToEnglish(item.nameSinhala || '', `ITEM #${item.itemNumber || idx + 1}`)
    );

    const qtyStr = item.isWeighed
      ? `${cartItem.quantity.toFixed(3)}kg`
      : `${cartItem.quantity} ${item.unit}`;
    
    const rateStr = formatLKR(cartItem.unitPrice);
    const totalStr = formatLKR(cartItem.total);

    // First line: Product English Name (with net weight / volume if present)
    const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';
    lines.push(`${idx + 1}. ${englishName}${weightVol}`);

    // Second line: QTY, RATE, and line total with clear spacing (32 chars: 10 + 10 + 12)
    const colQty = `  ${qtyStr}`.slice(0, 10).padEnd(10);
    const colRate = rateStr.padStart(10);
    const colTotal = totalStr.padStart(12);
    lines.push(`${colQty}${colRate}${colTotal}`);

    if (cartItem.discount > 0) {
      lines.push(lineLeftRight('   DISCOUNT:', `-${formatLKR(cartItem.discount)}`));
    }
  });

  lines.push(divider);

  // 7. Other details below items (Anekuth dewal pahalin danna)
  lines.push(lineLeftRight('SUBTOTAL:', `Rs. ${formatLKR(bill.subtotal)}`));
  if (bill.discountTotal > 0) {
    lines.push(lineLeftRight('DISCOUNT:', `-Rs. ${formatLKR(bill.discountTotal)}`));
  }
  if (bill.taxTotal > 0) {
    lines.push(lineLeftRight(`TAX (${storeSettings.taxRate}%):`, `Rs. ${formatLKR(bill.taxTotal)}`));
  }
  lines.push(doubleDivider);
  lines.push(lineLeftRight('NET TOTAL:', `Rs. ${formatLKR(bill.grandTotal)}`));
  lines.push(doubleDivider);

  lines.push(lineLeftRight('PAYMENT METHOD:', bill.paymentMethod === 'credit' ? 'CREDIT (NAYA)' : bill.paymentMethod === 'card' ? 'LANKAQR' : bill.paymentMethod.toUpperCase()));
  if (bill.paymentReference) {
    lines.push(lineLeftRight('REF NO:', bill.paymentReference));
  }
  if (bill.paymentMethod === 'cash') {
    lines.push(lineLeftRight('CASH TENDERED:', `Rs. ${formatLKR(bill.cashTendered)}`));
    lines.push(lineLeftRight('CHANGE DUE:', `Rs. ${formatLKR(bill.changeDue)}`));
  } else if (bill.paymentMethod === 'credit') {
    if ((bill.previousCreditBalance || 0) > 0) {
      lines.push(lineLeftRight('PREV CREDIT:', `Rs. ${formatLKR(bill.previousCreditBalance || 0)}`));
    }
    lines.push(lineLeftRight('TOTAL CREDIT DUE:', `Rs. ${formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}`));
  }
  lines.push(lineLeftRight('TOTAL ITEMS:', `${bill.items.length}`));

  lines.push(divider);

  // Thank you message in English
  lines.push(lineCenter('THANK YOU COME AGAIN!'));

  // 8. Software by Samantha TP: 0761402409 at the very bottom in small text
  lines.push('');
  lines.push(lineCenter('Software by Samantha  TP: 0761402409'));
  lines.push(lineCenter('* * * * * * * * * * * * * * * *'));

  return lines.join('\n');
}

/**
 * Format compact receipt message for WhatsApp & SMS:
 * - Mirrors the printed thermal receipt layout cleanly in 24 columns
 * - Respects active app language ('si' | 'en')
 * - Omits SUBTOTAL and CASHIER lines
 * - Wraps WhatsApp messages in triple backticks so WhatsApp uses compact monospace receipt font
 */
export function generateBillShareMessage(
  bill: Bill,
  storeSettings: StoreSettings,
  channel: 'whatsapp' | 'sms',
  language: 'si' | 'en' = 'en'
): string {
  const isSi = language === 'si';
  const width = 24;
  const lines: string[] = [];
  const divider = '-'.repeat(width);
  const doubleDivider = '='.repeat(width);
  const cur = isSi ? 'රු.' : 'Rs.';

  const storeName = isSi
    ? (storeSettings.storeNameSinhala || storeSettings.storeName || 'OD MART')
    : sanitizeToEnglish(storeSettings.storeName || 'OD MART', 'OD MART').toUpperCase();
  lines.push(lineCenter(storeName, width));

  const phone = storeSettings.displayPhone || storeSettings.phone || '0761402409';
  lines.push(lineCenter(`${isSi ? 'දුරකථන' : 'TEL'}: ${phone}`, width));

  const city = isSi
    ? (storeSettings.city || '').trim()
    : storeSettings.city
    ? sanitizeToEnglish(storeSettings.city, '').toUpperCase()
    : '';
  if (city) lines.push(lineCenter(city, width));

  lines.push(divider);
  if (`${bill.date} ${bill.time}`.length < width) {
    lines.push(lineLeftRight(bill.date, bill.time, width));
  } else {
    lines.push(`${isSi ? 'දිනය' : 'DATE'}: ${bill.date}`);
    lines.push(`${isSi ? 'වේලාව' : 'TIME'}: ${bill.time}`);
  }
  const invLabel = isSi ? 'බිල් අංකය' : 'INVOICE NO';
  const invShort = isSi ? 'බිල' : 'INV';
  const invLine =
    visualLength(`${invLabel}: ${bill.invoiceNumber}`) <= width
      ? `${invLabel}: ${bill.invoiceNumber}`
      : `${invShort}: ${bill.invoiceNumber}`;
  lines.push(invLine);

  if (bill.customerName) {
    const custVal = isSi ? bill.customerName : toEscPosAscii(bill.customerName, '');
    if (custVal) lines.push(`${isSi ? 'පාරිභෝගික' : 'CUST'}: ${custVal}`);
  }
  if (bill.customerPhone) {
    lines.push(`${isSi ? 'දුරකථන' : 'TEL'}: ${bill.customerPhone}`);
  }
  if (bill.customerAddress) {
    const addrVal = isSi ? bill.customerAddress : toEscPosAscii(bill.customerAddress, '');
    if (addrVal) lines.push(`${isSi ? 'ලිපිනය' : 'ADDR'}: ${addrVal}`);
  }

  lines.push(divider);
  lines.push(isSi ? 'භාණ්ඩය' : 'ITEM');
  lines.push(isSi ? 'ප්‍රමාණය    මිල    මුදල' : 'QTY        RATE    TOTAL');
  lines.push(divider);

  const shortUnit = (unit: string) => {
    const u = String(unit || '').trim();
    if (isSi) {
      if (u === 'packet') return 'පැක.';
      if (u === 'bottle') return 'බෝත.';
      if (u === 'pcs') return 'කෑ.';
      return u;
    }
    if (u === 'packet') return 'pkt';
    if (u === 'bottle') return 'btl';
    return u;
  };

  bill.items.forEach((cartItem, idx) => {
    const item = cartItem.item;
    const itemName = getLocalizedItemName(
      item,
      language,
      isSi ? `භාණ්ඩය #${item.itemNumber || idx + 1}` : `ITEM #${item.itemNumber || idx + 1}`
    );
    const qtyStr = item.isWeighed
      ? `${cartItem.quantity.toFixed(3)}kg`
      : `${cartItem.quantity} ${shortUnit(item.unit)}`;

    const rateStr = cartItem.unitPrice.toFixed(2);
    const totalStr = cartItem.total.toFixed(2);

    const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';
    const fullItemLine = `${idx + 1}. ${itemName}${weightVol}`;
    if (visualLength(fullItemLine) > width) {
      let remainingTitle = fullItemLine;
      while (remainingTitle.length > 0) {
        lines.push(remainingTitle.slice(0, width));
        remainingTitle = remainingTitle.slice(width);
      }
    } else {
      lines.push(fullItemLine);
    }

    const qtyVLen = visualLength(qtyStr);
    const colQty = qtyVLen >= 8 ? `${qtyStr} ` : `${qtyStr}${' '.repeat(8 - qtyVLen)}`;
    const rem = Math.max(10, width - visualLength(colQty));
    const rateW = Math.round(rem * 0.44);
    const totalW = rem - rateW;
    lines.push(`${colQty}${rateStr.padStart(rateW)}${totalStr.padStart(totalW)}`);

    if (cartItem.discount > 0) {
      lines.push(lineLeftRight(isSi ? 'වට්ටම:' : 'DISCOUNT:', `-${formatLKR(cartItem.discount)}`, width));
    }
  });

  lines.push(divider);

  if (bill.discountTotal > 0) {
    lines.push(lineLeftRight(isSi ? 'වට්ටම:' : 'DISCOUNT:', `-${cur}${formatLKR(bill.discountTotal)}`, width));
  }
  if (bill.taxTotal > 0) {
    lines.push(lineLeftRight(`${isSi ? 'බදු' : 'TAX'}(${storeSettings.taxRate}%):`, `${cur}${formatLKR(bill.taxTotal)}`, width));
  }

  lines.push(lineLeftRight(isSi ? 'ශුද්ධ එකතුව:' : 'NET TOTAL:', `${cur}${formatLKR(bill.grandTotal)}`, width));
  lines.push(doubleDivider);

  const paymentLabel = isSi
    ? bill.paymentMethod === 'cash'
      ? 'මුදල්'
      : bill.paymentMethod === 'credit'
      ? 'ණය'
      : bill.paymentMethod === 'card'
      ? 'LankaQR'
      : bill.paymentMethod === 'online'
      ? 'Online'
      : bill.paymentMethod === 'cheque'
      ? 'චෙක්පත්'
      : bill.paymentMethod
    : bill.paymentMethod === 'credit'
    ? 'CREDIT'
    : bill.paymentMethod === 'card'
    ? 'LANKAQR'
    : bill.paymentMethod.toUpperCase();

  lines.push(lineLeftRight(isSi ? 'ගෙවීම:' : 'PAYMENT:', paymentLabel, width));
  if (bill.paymentReference) {
    lines.push(lineLeftRight(isSi ? 'යොමු අංකය:' : 'REF NO:', bill.paymentReference, width));
  }
  if (bill.paymentMethod === 'cash') {
    lines.push(lineLeftRight(isSi ? 'දුන් මුදල:' : 'CASH:', `${cur}${formatLKR(bill.cashTendered)}`, width));
    lines.push(lineLeftRight(isSi ? 'ඉතිරි මුදල:' : 'CHANGE:', `${cur}${formatLKR(bill.changeDue)}`, width));
  } else if (bill.paymentMethod === 'credit') {
    if ((bill.previousCreditBalance || 0) > 0) {
      lines.push(lineLeftRight(isSi ? 'පෙර ණය:' : 'PREV CRED:', `${cur}${formatLKR(bill.previousCreditBalance || 0)}`, width));
    }
    lines.push(lineLeftRight(isSi ? 'මුළු ණය:' : 'CRED DUE:', `${cur}${formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}`, width));
  }
  lines.push(lineLeftRight(isSi ? 'භාණ්ඩ ගණන:' : 'ITEMS:', `${bill.items.length}`, width));
  lines.push(divider);
  lines.push(lineCenter(isSi ? 'ස්තූතියි නැවත එන්න!' : 'THANK YOU COME AGAIN!', width));
  lines.push(lineCenter('Software by Samantha', width));
  lines.push(lineCenter('TP: 0761402409', width));

  const body = lines.join('\n').replace(/```/g, "'''");
  const onlineOrderUrl = buildOnlineStoreQrUrl(storeSettings.displayPhone || storeSettings.phone);
  if (channel === 'whatsapp') {
    const qrFooter = onlineOrderUrl
      ? `\n\n${isSi ? 'Online ඇණවුම්:' : 'Online Order:'}\n${onlineOrderUrl}`
      : '';
    return `\`\`\`\n${body}\n\`\`\`${qrFooter}`;
  }
  const smsQrFooter = onlineOrderUrl
    ? `\n\n${isSi ? 'Online ඇණවුම් / QR Link:' : 'Online Order / QR Link:'}\n${onlineOrderUrl}`
    : '';
  return `${body}${smsQrFooter}`;
}

/**
 * Generate binary ESC/POS byte array for 5805DD Bluetooth printer
 */
export function build5805DDEscPosBytes(bill: Bill, storeSettings: StoreSettings): Uint8Array {
  const bytes: number[] = [];

  // Helper to append ASCII string
  const writeText = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      // Ensure valid 7-bit ASCII
      bytes.push(code <= 127 ? code : 63); // 63 is '?'
    }
  };

  const writeLine = (str = '') => {
    writeText(str + '\n');
  };

  // ESC @: Initialize printer
  bytes.push(0x1B, 0x40);

  // ESC M 0: Select standard Font A (12x24, 32 columns)
  bytes.push(0x1B, 0x4D, 0x00);

  // Dark/crisp print mode: Bold (ESC E 1) + Double-Strike (ESC G 1) across body
  bytes.push(0x1B, 0x45, 0x01);
  bytes.push(0x1B, 0x47, 0x01);

  // Center align
  bytes.push(0x1B, 0x61, 0x01);

  // 1. Store Name (Bold + Double Height)
  bytes.push(0x1B, 0x21, 0x10); // Double height
  const storeName = sanitizeToEnglish(storeSettings.storeName || 'OD MART', 'OD MART');
  writeLine(storeName.toUpperCase());

  bytes.push(0x1B, 0x21, 0x00); // Normal size

  // 2. Telephone
  const phone = storeSettings.phone || '0761402409';
  writeLine(`TEL: ${phone}`);

  // 3. City
  const city = storeSettings.city ? sanitizeToEnglish(storeSettings.city, '') : '';
  if (city) writeLine(city.toUpperCase());

  // Left align
  bytes.push(0x1B, 0x61, 0x00);
  writeLine('-'.repeat(LINE_WIDTH));

  // 4. Date, Time, Invoice No:
  writeLine(lineLeftRight(`DATE: ${bill.date}`, `TIME: ${bill.time}`));
  writeLine(`INVOICE NO: ${bill.invoiceNumber}`);
  wrapEscPosMultiBox(
    [
      { label: 'CUSTOMER: ', value: bill.customerName ? toEscPosAscii(bill.customerName, '') : '' },
      { label: 'PHONE: ', value: bill.customerPhone ? toEscPosAscii(bill.customerPhone, '') : '' },
      { label: 'ADDRESS: ', value: bill.customerAddress ? toEscPosAscii(bill.customerAddress, '') : '' },
    ],
    LINE_WIDTH
  ).forEach((l) => writeLine(l));
  writeLine('-'.repeat(LINE_WIDTH));

  // 5. Header: ITEM, QTY, RATE, TOTAL
  writeLine('ITEM');
  writeLine('  QTY          RATE        TOTAL');
  writeLine('-'.repeat(LINE_WIDTH));

  // 6. Items
  bill.items.forEach((cartItem, idx) => {
    const item = cartItem.item;
    const englishName = sanitizeToEnglish(
      item.nameEnglish || '',
      sanitizeToEnglish(item.nameSinhala || '', `ITEM #${item.itemNumber || idx + 1}`)
    );
    const qtyStr = item.isWeighed
      ? `${cartItem.quantity.toFixed(3)}kg`
      : `${cartItem.quantity} ${item.unit}`;
    const rateStr = formatLKR(cartItem.unitPrice);
    const totalStr = formatLKR(cartItem.total);

    const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';
    writeLine(`${idx + 1}. ${englishName}${weightVol}`);
    const colQty = `  ${qtyStr}`.slice(0, 10).padEnd(10);
    const colRate = rateStr.padStart(10);
    const colTotal = totalStr.padStart(12);
    writeLine(`${colQty}${colRate}${colTotal}`);

    if (cartItem.discount > 0) {
      writeLine(lineLeftRight('   DISCOUNT:', `-${formatLKR(cartItem.discount)}`));
    }
  });

  writeLine('-'.repeat(LINE_WIDTH));

  // 7. Other details
  writeLine(lineLeftRight('SUBTOTAL:', `Rs. ${formatLKR(bill.subtotal)}`));
  if (bill.discountTotal > 0) {
    writeLine(lineLeftRight('DISCOUNT:', `-Rs. ${formatLKR(bill.discountTotal)}`));
  }
  if (bill.taxTotal > 0) {
    writeLine(lineLeftRight(`TAX (${storeSettings.taxRate}%):`, `Rs. ${formatLKR(bill.taxTotal)}`));
  }
  writeLine('='.repeat(LINE_WIDTH));

  // Bold Net Total
  bytes.push(0x1B, 0x21, 0x08); // Emphasized
  writeLine(lineLeftRight('NET TOTAL:', `Rs. ${formatLKR(bill.grandTotal)}`));
  bytes.push(0x1B, 0x21, 0x00); // Normal

  writeLine('='.repeat(LINE_WIDTH));
  writeLine(lineLeftRight('PAYMENT:', bill.paymentMethod === 'credit' ? 'CREDIT (NAYA)' : bill.paymentMethod === 'card' ? 'LANKAQR' : bill.paymentMethod.toUpperCase()));
  if (bill.paymentReference) {
    writeLine(lineLeftRight('REF NO:', bill.paymentReference));
  }
  if (bill.paymentMethod === 'cash') {
    writeLine(lineLeftRight('CASH TENDERED:', `Rs. ${formatLKR(bill.cashTendered)}`));
    writeLine(lineLeftRight('CHANGE DUE:', `Rs. ${formatLKR(bill.changeDue)}`));
  } else if (bill.paymentMethod === 'credit') {
    if ((bill.previousCreditBalance || 0) > 0) {
      writeLine(lineLeftRight('PREV CREDIT:', `Rs. ${formatLKR(bill.previousCreditBalance || 0)}`));
    }
    writeLine(lineLeftRight('TOTAL CREDIT DUE:', `Rs. ${formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}`));
  }
  writeLine(lineLeftRight('TOTAL ITEMS:', `${bill.items.length}`));
  writeLine('-'.repeat(LINE_WIDTH));

  // Center align footer
  bytes.push(0x1B, 0x61, 0x01);
  writeLine('THANK YOU COME AGAIN!');
  writeLine('');

  // 8. Software by Samantha TP: 0761402409 in small font (Font B: ESC M 1)
  bytes.push(0x1B, 0x45, 0x00); // Bold OFF for tiny footer
  bytes.push(0x1B, 0x47, 0x00); // Double-strike OFF for tiny footer
  bytes.push(0x1B, 0x4D, 0x01); // Select Font B (smaller 9x17 font)
  writeLine('Software by Samantha  TP: 0761402409');
  bytes.push(0x1B, 0x4D, 0x00); // Reset to Font A

  // Feed 4-5 lines for tear-off
  writeLine('\n\n\n\n');

  // GS V 1 (Partial cut)
  bytes.push(0x1D, 0x56, 0x01);

  return new Uint8Array(bytes);
}

export type BluetoothRasterMode = 'esc_star' | 'gs_v0';

const BT_RASTER_MODE_KEY = 'pos_bt_5805dd_raster_mode';

export function getBluetoothRasterMode(): BluetoothRasterMode {
  try {
    const saved = localStorage.getItem(BT_RASTER_MODE_KEY);
    if (saved === 'gs_v0' || saved === 'esc_star') return saved;
  } catch {}
  // ESC * 33 (24-dot double-density bit image) works on virtually all 5805DD / MPT-II / ZJ-5805 clones
  return 'esc_star';
}

export function setBluetoothRasterMode(mode: BluetoothRasterMode): void {
  try {
    localStorage.setItem(BT_RASTER_MODE_KEY, mode);
  } catch {}
}

/**
 * Converts a monochrome HTML5 Canvas (384px wide for 5805DD / 58mm) into universal
 * ESC * 33 (24-dot double-density column bit-image) ESC/POS commands.
 * Supported by nearly 100% of Epson-compatible 5805DD / MPT-II / ZJ-5805 thermal printers.
 */
export function canvasToEscPosBitImageBytes(
  canvas: HTMLCanvasElement,
  threshold = 175
): Uint8Array {
  const width = Math.min(384, canvas.width);
  const height = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx || width <= 0 || height <= 0) return new Uint8Array();

  const rgba = ctx.getImageData(0, 0, canvas.width, height).data;
  const out: number[] = [];
  const nL = width & 0xff;
  const nH = (width >> 8) & 0xff;

  const isPixelBlack = (x: number, y: number): boolean => {
    if (y >= height || x >= canvas.width) return false;
    const idx = (y * canvas.width + x) * 4;
    if (rgba[idx + 3] < 128) return false;
    const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
    return lum < threshold;
  };

  // Set line spacing to 24 dots so 24-dot image bands stitch seamlessly with zero gap
  out.push(0x1B, 0x33, 24);

  for (let bandY = 0; bandY < height; bandY += 24) {
    let hasBlack = false;
    for (let y = bandY; y < Math.min(height, bandY + 24) && !hasBlack; y++) {
      for (let x = 0; x < width; x++) {
        if (isPixelBlack(x, y)) {
          hasBlack = true;
          break;
        }
      }
    }

    if (!hasBlack) {
      out.push(0x0A); // Blank 24-dot band -> simple LF
      continue;
    }

    // ESC * m nL nH  (m = 33 = 24-dot double-density)
    out.push(0x1B, 0x2A, 33, nL, nH);
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < 3; k++) {
        let slice = 0;
        for (let b = 0; b < 8; b++) {
          const y = bandY + k * 8 + b;
          if (isPixelBlack(x, y)) {
            slice |= 0x80 >> b;
          }
        }
        out.push(slice);
      }
    }
    out.push(0x0A); // Print band & advance exactly 24 dots
  }

  // Restore default line spacing
  out.push(0x1B, 0x32);
  return new Uint8Array(out);
}

/**
 * Converts a monochrome HTML5 Canvas (width ideally 384px for 5805DD / 58mm printers)
 * into banded ESC/POS raster bit-image commands (GS v 0) with ESC J blank-row
 * compression so Sinhala text and QR codes print crisply without RAM overflow.
 */
export function canvasToEscPosRasterBytes(
  canvas: HTMLCanvasElement,
  bandHeight = 16,
  threshold = 175
): Uint8Array {
  const width = Math.min(384, canvas.width);
  const height = canvas.height;
  const widthBytes = Math.ceil(width / 8);
  const ctx = canvas.getContext('2d');
  if (!ctx || width <= 0 || height <= 0) return new Uint8Array();

  const rgba = ctx.getImageData(0, 0, canvas.width, height).data;
  const out: number[] = [];

  const isRowBlank = (y: number): boolean => {
    const rowOffset = y * canvas.width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      if (rgba[idx + 3] < 128) continue;
      const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      if (lum < threshold) return false;
    }
    return true;
  };

  const packRow = (y: number, target: number[]) => {
    const rowOffset = y * canvas.width * 4;
    for (let bx = 0; bx < widthBytes; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        if (x < width) {
          const idx = rowOffset + x * 4;
          if (rgba[idx + 3] >= 128) {
            const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
            if (lum < threshold) {
              byte |= 0x80 >> bit;
            }
          }
        }
      }
      target.push(byte);
    }
  };

  const flushBlankRows = (count: number) => {
    let remaining = count;
    while (remaining > 0) {
      const step = Math.min(240, remaining);
      out.push(0x1B, 0x4A, step); // ESC J n (feed n dot rows)
      remaining -= step;
    }
  };

  let y = 0;
  let blankRun = 0;

  while (y < height) {
    if (isRowBlank(y)) {
      blankRun++;
      y++;
      continue;
    }

    if (blankRun > 0) {
      flushBlankRows(blankRun);
      blankRun = 0;
    }

    const bandStart = y;
    let bandEnd = Math.min(height, bandStart + bandHeight);
    while (bandEnd > bandStart && isRowBlank(bandEnd - 1)) {
      bandEnd--;
    }
    const actualRows = bandEnd - bandStart;
    if (actualRows <= 0) {
      y = Math.min(height, bandStart + bandHeight);
      continue;
    }

    // GS v 0 m xL xH yL yH d1...dk
    out.push(
      0x1D,
      0x76,
      0x30,
      0x00,
      widthBytes & 0xff,
      (widthBytes >> 8) & 0xff,
      actualRows & 0xff,
      (actualRows >> 8) & 0xff
    );
    for (let ry = bandStart; ry < bandEnd; ry++) {
      packRow(ry, out);
    }

    y = bandEnd;
  }

  return new Uint8Array(out);
}

/**
 * Builds complete ESC/POS bitmap bytes for 5805DD Bluetooth thermal printers
 * supporting full Sinhala Unicode text, crisp borders, and a scannable Online Order QR code.
 */
export async function build5805DDRasterEscPosBytes(
  bill: Bill,
  storeSettings: StoreSettings,
  language: 'si' | 'en' = 'si',
  modeOverride?: BluetoothRasterMode
): Promise<Uint8Array> {
  const { renderBillReceiptThermalCanvas } = await import('./receiptImage');
  const canvas = await renderBillReceiptThermalCanvas(bill, storeSettings, language);
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
    throw new Error('Failed to render receipt canvas for thermal printer');
  }
  const mode = modeOverride || getBluetoothRasterMode();
  const imageBytes =
    mode === 'gs_v0'
      ? canvasToEscPosRasterBytes(canvas, 16, 175)
      : canvasToEscPosBitImageBytes(canvas, 175);

  if (imageBytes.length === 0) {
    throw new Error('Generated empty bitmap buffer for thermal printer');
  }

  const prefix = [
    0x1B, 0x40, // ESC @ Initialize
    0x1B, 0x61, 0x00, // ESC a 0 Left align (important for exact 384px bitmaps)
  ];
  const suffix = [
    0x1B, 0x32, // Reset default line spacing
    0x0A, 0x0A, 0x0A, 0x0A, // Feed 4 lines for clean tear-off
    0x1D, 0x56, 0x01, // GS V 1: partial cut (ignored safely if cutter absent)
  ];

  const merged = new Uint8Array(prefix.length + imageBytes.length + suffix.length);
  merged.set(prefix, 0);
  merged.set(imageBytes, prefix.length);
  merged.set(suffix, prefix.length + imageBytes.length);
  return merged;
}

/**
 * Known Bluetooth Services for 5805DD / Portable ESC/POS Printers
 */
const THERMAL_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard thermal printer service
  '0000ffe0-0000-1000-8000-00805f9b34fb', // Common BLE UART service
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Bluetooth printer service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // MPT-II / 5805DD service
];

let cachedBluetoothPrinterDevice: any = null;

async function writeEscPosBytesToCharacteristic(writeChar: any, bytes: Uint8Array): Promise<void> {
  const supportsWithResponse = Boolean(
    writeChar.properties?.write && typeof writeChar.writeValueWithResponse === 'function'
  );
  const supportsWithoutResponse = Boolean(
    writeChar.properties?.writeWithoutResponse &&
      typeof writeChar.writeValueWithoutResponse === 'function'
  );

  // Conservative chunk sizing so 5805DD BLE UART buffers never silently drop raster rows
  let chunkSize = supportsWithResponse ? 100 : 20;
  let bytesSincePause = 0;
  let offset = 0;

  while (offset < bytes.length) {
    const chunk = bytes.slice(offset, Math.min(bytes.length, offset + chunkSize));
    try {
      if (supportsWithResponse) {
        await writeChar.writeValueWithResponse(chunk);
        await new Promise((resolve) => setTimeout(resolve, 12));
      } else if (supportsWithoutResponse) {
        await writeChar.writeValueWithoutResponse(chunk);
        await new Promise((resolve) => setTimeout(resolve, 20));
      } else {
        await writeChar.writeValue(chunk);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      offset += chunk.length;
      bytesSincePause += chunk.length;
      if (bytesSincePause >= 500) {
        bytesSincePause = 0;
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
    } catch (err) {
      if (chunkSize > 20) {
        chunkSize = 20;
        await new Promise((resolve) => setTimeout(resolve, 30));
      } else {
        throw err;
      }
    }
  }
}

async function sendBytesToBluetoothDevice(
  device: any,
  bill: Bill,
  storeSettings: StoreSettings,
  language: 'si' | 'en' = 'si',
  modeOverride?: BluetoothRasterMode
): Promise<boolean> {
  // Build bitmap bytes BEFORE opening GATT connection so BLE never times out during font/QR render
  const escPosBytes = await build5805DDRasterEscPosBytes(bill, storeSettings, language, modeOverride);

  const server = await device.gatt.connect();
  let writeChar: any = null;

  for (const serviceUuid of THERMAL_PRINTER_SERVICES) {
    try {
      const service = await server.getPrimaryService(serviceUuid);
      const characteristics = await service.getCharacteristics();
      for (const char of characteristics) {
        if (char.properties.write || char.properties.writeWithoutResponse) {
          writeChar = char;
          break;
        }
      }
      if (writeChar) break;
    } catch {}
  }

  if (!writeChar) {
    try {
      const services = await server.getPrimaryServices();
      for (const service of services) {
        try {
          const characteristics = await service.getCharacteristics();
          for (const char of characteristics) {
            if (char.properties.write || char.properties.writeWithoutResponse) {
              writeChar = char;
              break;
            }
          }
          if (writeChar) break;
        } catch {}
      }
    } catch {}
  }

  if (!writeChar) {
    if (device.gatt?.connected) device.gatt.disconnect();
    return false;
  }

  await writeEscPosBytesToCharacteristic(writeChar, escPosBytes);

  await new Promise((resolve) => setTimeout(resolve, 350));
  if (device.gatt?.connected) {
    device.gatt.disconnect();
  }
  return true;
}

export interface NativeBluetoothDevice {
  name: string;
  address: string;
  isPrinterLikely?: boolean;
}

interface ODMartNativeBluetoothBridge {
  isAvailable: () => boolean;
  isBluetoothEnabled?: () => boolean;
  hasPermission?: () => boolean;
  requestPermission?: () => void;
  getPairedDevices: () => string;
  printBase64: (address: string, base64Data: string) => string;
}

const NATIVE_BT_ADDR_KEY = 'odmart_bt_native_printer_addr_v1';
const NATIVE_BT_NAME_KEY = 'odmart_bt_native_printer_name_v1';

function getNativeBluetoothBridge(): ODMartNativeBluetoothBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).ODMartNativeBluetooth;
  if (!bridge || typeof bridge.getPairedDevices !== 'function' || typeof bridge.printBase64 !== 'function') {
    return null;
  }
  return bridge as ODMartNativeBluetoothBridge;
}

export function isNativeAndroidBluetoothAvailable(): boolean {
  const bridge = getNativeBluetoothBridge();
  if (!bridge) return false;
  try {
    return typeof bridge.isAvailable === 'function' ? bridge.isAvailable() : true;
  } catch {
    return false;
  }
}

export function isNativeBluetoothEnabled(): boolean {
  const bridge = getNativeBluetoothBridge();
  if (!bridge || typeof bridge.isBluetoothEnabled !== 'function') return true;
  try {
    return bridge.isBluetoothEnabled();
  } catch {
    return false;
  }
}

export function hasNativeBluetoothPermission(): boolean {
  const bridge = getNativeBluetoothBridge();
  if (!bridge || typeof bridge.hasPermission !== 'function') return true;
  try {
    return bridge.hasPermission();
  } catch {
    return false;
  }
}

export function requestNativeBluetoothPermission(): void {
  const bridge = getNativeBluetoothBridge();
  if (!bridge || typeof bridge.requestPermission !== 'function') return;
  try {
    bridge.requestPermission();
  } catch {}
}

export function getSavedNativePrinterAddress(): string {
  try {
    return localStorage.getItem(NATIVE_BT_ADDR_KEY) || '';
  } catch {
    return '';
  }
}

export function getSavedNativePrinterName(): string {
  try {
    return localStorage.getItem(NATIVE_BT_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedNativePrinter(address: string, name?: string): void {
  try {
    if (address) {
      localStorage.setItem(NATIVE_BT_ADDR_KEY, address);
      if (name) localStorage.setItem(NATIVE_BT_NAME_KEY, name);
    } else {
      localStorage.removeItem(NATIVE_BT_ADDR_KEY);
      localStorage.removeItem(NATIVE_BT_NAME_KEY);
    }
  } catch {}
}

export function getNativePairedBluetoothPrinters(): NativeBluetoothDevice[] {
  const bridge = getNativeBluetoothBridge();
  if (!bridge) return [];
  try {
    const raw = bridge.getPairedDevices();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((d) => d && typeof d.address === 'string' && d.address.trim().length > 0)
      .map((d) => ({
        name: String(d.name || d.address).trim(),
        address: String(d.address).trim(),
        isPrinterLikely: Boolean(d.isPrinterLikely),
      }));
  } catch {
    return [];
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

export function printBytesViaNativeAndroidBluetooth(
  address: string,
  escPosBytes: Uint8Array
): { success: boolean; errorCode: string; deviceName?: string } {
  const bridge = getNativeBluetoothBridge();
  if (!bridge) {
    return { success: false, errorCode: 'NO_BRIDGE' };
  }
  try {
    const base64 = uint8ArrayToBase64(escPosBytes);
    const rawResult = bridge.printBase64(address, base64);
    const parsed = rawResult ? JSON.parse(rawResult) : { success: false, message: 'EMPTY_RESPONSE' };
    if (parsed.success) {
      return { success: true, errorCode: '', deviceName: parsed.message || address };
    }
    return { success: false, errorCode: String(parsed.message || 'CONNECT_FAILED') };
  } catch (err: any) {
    return { success: false, errorCode: err?.message || 'PRINT_ERROR' };
  }
}

function formatNativeBtError(errorCode: string, language: 'si' | 'en'): string {
  if (errorCode === 'NO_PERMISSION') {
    return language === 'si'
      ? 'Bluetooth අවසරය (Nearby Devices) ලබා දී නැවත උත්සාහ කරන්න.'
      : 'Please grant Bluetooth (Nearby Devices) permission and try again.';
  }
  if (errorCode === 'BT_DISABLED') {
    return language === 'si'
      ? 'කරුණාකර Phone එකේ Bluetooth ON කරන්න.'
      : 'Please turn ON Bluetooth on your phone.';
  }
  return language === 'si'
    ? `DD5805 සම්බන්ධ වීමට නොහැකි විය (${errorCode}). Printer එක ON කර Phone Bluetooth Settings වල Pair කර තිබේදැයි පරීක්ෂා කරන්න.`
    : `Could not connect to DD5805 (${errorCode}). Make sure the printer is ON and paired in phone Bluetooth Settings.`;
}

function resolveAutoNativePrinter(devices: NativeBluetoothDevice[]): NativeBluetoothDevice | null {
  if (!devices.length) return null;
  const savedAddr = getSavedNativePrinterAddress();
  if (savedAddr) {
    const matched = devices.find((d) => d.address.toUpperCase() === savedAddr.toUpperCase());
    if (matched) return matched;
  }
  const ddMatch = devices.find((d) => /5805|dd58/i.test(d.name));
  if (ddMatch) return ddMatch;
  const likelyPrinters = devices.filter((d) => d.isPrinterLikely);
  if (likelyPrinters.length === 1) return likelyPrinters[0];
  if (devices.length === 1) return devices[0];
  return null;
}

/**
 * Silently prints to an already-paired Bluetooth printer (phone or PC) without picker dialogs.
 */
export async function printViaCachedBluetooth5805DDSilent(
  bill: Bill,
  storeSettings: StoreSettings,
  language: 'si' | 'en' = 'si',
  modeOverride?: BluetoothRasterMode
): Promise<boolean> {
  try {
    if (isNativeAndroidBluetoothAvailable()) {
      const savedAddr = getSavedNativePrinterAddress();
      if (!savedAddr || !hasNativeBluetoothPermission() || !isNativeBluetoothEnabled()) {
        return false;
      }
      const activeMode = modeOverride || getBluetoothRasterMode();
      const escPosBytes = await build5805DDRasterEscPosBytes(bill, storeSettings, language, activeMode);
      const res = printBytesViaNativeAndroidBluetooth(savedAddr, escPosBytes);
      return res.success;
    }

    let device = cachedBluetoothPrinterDevice;
    if (!device && typeof navigator !== 'undefined' && (navigator as any).bluetooth?.getDevices) {
      const devices = await (navigator as any).bluetooth.getDevices();
      if (Array.isArray(devices) && devices.length > 0) {
        device = devices[0];
      }
    }
    if (!device || !device.gatt) return false;
    cachedBluetoothPrinterDevice = device;
    return await sendBytesToBluetoothDevice(device, bill, storeSettings, language, modeOverride);
  } catch {
    return false;
  }
}

/**
 * Print directly to Bluetooth 5805DD printer using Native Android Classic SPP (Offline APK)
 * or Web Bluetooth API (Chrome browser).
 * Renders Sinhala / English bill (+ Online Order QR code when online) as crisp 384px ESC/POS bitmap graphics.
 */
export async function printViaWebBluetooth5805DD(
  bill: Bill,
  storeSettings: StoreSettings,
  language: 'si' | 'en' = 'si',
  modeOverride?: BluetoothRasterMode,
  nativeAddressOverride?: string
): Promise<{
  success: boolean;
  message: string;
  isWebBluetoothAvailable: boolean;
  needsDeviceSelection?: boolean;
  pairedDevices?: NativeBluetoothDevice[];
}> {
  // 1. Offline Android APK Classic Bluetooth SPP bridge (works directly with DD5805 / 5805DD)
  if (isNativeAndroidBluetoothAvailable()) {
    if (!hasNativeBluetoothPermission()) {
      requestNativeBluetoothPermission();
      return {
        success: false,
        message: formatNativeBtError('NO_PERMISSION', language),
        isWebBluetoothAvailable: true,
      };
    }
    if (!isNativeBluetoothEnabled()) {
      return {
        success: false,
        message: formatNativeBtError('BT_DISABLED', language),
        isWebBluetoothAvailable: true,
      };
    }

    const pairedDevices = getNativePairedBluetoothPrinters();
    if (pairedDevices.length === 0) {
      return {
        success: false,
        message:
          language === 'si'
            ? 'Pair කළ Bluetooth Printer එකක් හමු නොවීය. කරුණාකර Phone Bluetooth Settings වෙත ගොස් DD5805 Printer එක Pair කර නැවත උත්සාහ කරන්න (PIN: 0000 හෝ 1234).'
            : 'No paired Bluetooth printer found. Please pair DD5805 in phone Bluetooth Settings first (PIN: 0000 or 1234).',
        isWebBluetoothAvailable: true,
      };
    }

    const chosenDevice = nativeAddressOverride
      ? pairedDevices.find((d) => d.address.toUpperCase() === nativeAddressOverride.toUpperCase()) || {
          name: nativeAddressOverride,
          address: nativeAddressOverride,
        }
      : resolveAutoNativePrinter(pairedDevices);

    if (!chosenDevice) {
      return {
        success: false,
        message:
          language === 'si'
            ? 'කරුණාකර ඔබගේ DD5805 Bluetooth Printer එක ලැයිස්තුවෙන් තෝරන්න.'
            : 'Please select your DD5805 Bluetooth printer from the list.',
        isWebBluetoothAvailable: true,
        needsDeviceSelection: true,
        pairedDevices,
      };
    }

    const activeMode = modeOverride || getBluetoothRasterMode();
    const escPosBytes = await build5805DDRasterEscPosBytes(bill, storeSettings, language, activeMode);
    const nativeRes = printBytesViaNativeAndroidBluetooth(chosenDevice.address, escPosBytes);
    if (!nativeRes.success) {
      return {
        success: false,
        message: formatNativeBtError(nativeRes.errorCode, language),
        isWebBluetoothAvailable: true,
        needsDeviceSelection: true,
        pairedDevices,
      };
    }

    setSavedNativePrinter(chosenDevice.address, nativeRes.deviceName || chosenDevice.name);
    const modeLabel = activeMode === 'esc_star' ? 'ESC*' : 'GS v0';
    return {
      success: true,
      message:
        language === 'si'
          ? `✅ ${nativeRes.deviceName || chosenDevice.name} (${modeLabel}) මඟින් බිල්පත සාර්ථකව මුද්‍රණය විය!`
          : `✅ Bill printed on ${nativeRes.deviceName || chosenDevice.name} (${modeLabel})!`,
      isWebBluetoothAvailable: true,
    };
  }

  const isWebBluetoothAvailable = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  if (!isWebBluetoothAvailable) {
    return {
      success: false,
      message:
        language === 'si'
          ? 'මෙම Offline App version එකේ DD5805 Bluetooth සම්බන්ධතාව සක්‍රීය කිරීමට නවතම v2.9.25 APK එක install කරන්න (හෝ Google Chrome මඟින් භාවිතා කරන්න).'
          : 'To connect DD5805 Bluetooth directly in the offline app, please install the updated v2.9.25 APK (or use Google Chrome).',
      isWebBluetoothAvailable: false,
    };
  }

  try {
    // 1. Request Bluetooth Device with 5805DD / thermal printer services
    const device = await (navigator as any).bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: THERMAL_PRINTER_SERVICES,
    });

    if (!device) {
      return {
        success: false,
        message: 'බ්ලූටූත් මුද්‍රණ යන්ත්‍රයක් තෝරාගෙන නැත.',
        isWebBluetoothAvailable: true,
      };
    }

    cachedBluetoothPrinterDevice = device;

    const activeMode = modeOverride || getBluetoothRasterMode();

    // 2. Build bitmap bytes BEFORE connecting GATT so BLE never idles/times out during font/QR render
    const escPosBytes = await build5805DDRasterEscPosBytes(
      bill,
      storeSettings,
      language,
      activeMode
    );

    // 3. Connect to GATT Server
    const server = await device.gatt.connect();

    // 4. Find writable characteristic
    let writeChar: any = null;

    // Search through supported services
    for (const serviceUuid of THERMAL_PRINTER_SERVICES) {
      try {
        const service = await server.getPrimaryService(serviceUuid);
        const characteristics = await service.getCharacteristics();
        for (const char of characteristics) {
          if (char.properties.write || char.properties.writeWithoutResponse) {
            writeChar = char;
            break;
          }
        }
        if (writeChar) break;
      } catch (err) {
        // Continue searching other services
      }
    }

    // If not found in known services, search all primary services
    if (!writeChar) {
      try {
        const services = await server.getPrimaryServices();
        for (const service of services) {
          try {
            const characteristics = await service.getCharacteristics();
            for (const char of characteristics) {
              if (char.properties.write || char.properties.writeWithoutResponse) {
                writeChar = char;
                break;
              }
            }
            if (writeChar) break;
          } catch (e) {
            // Ignore
          }
        }
      } catch (e) {
        // Ignore
      }
    }

    if (!writeChar) {
      if (device.gatt?.connected) device.gatt.disconnect();
      return {
        success: false,
        message: 'බ්ලූටූත් 5805DD මුද්‍රණ යන්ත්‍රයේ Writable Service හඳුනාගත නොහැකි විය. කරුණාකර සාමාන්‍ය Print බොත්තම භාවිතා කරන්න.',
        isWebBluetoothAvailable: true,
      };
    }

    // 5. Send with adaptive chunk sizing & thermal buffer pacing
    await writeEscPosBytesToCharacteristic(writeChar, escPosBytes);

    // Wait a brief moment before disconnect
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (device.gatt?.connected) {
      device.gatt.disconnect();
    }

    const modeLabel = activeMode === 'esc_star' ? 'ESC*' : 'GS v0';
    return {
      success: true,
      message:
        language === 'si'
          ? `✅ බ්ලූටූත් 5805DD (${modeLabel}) මඟින් සිංහල බිල්පත සහ QR කේතය මුද්‍රණය විය!`
          : `✅ Bill & QR code printed on Bluetooth 5805DD (${modeLabel})!`,
      isWebBluetoothAvailable: true,
    };
  } catch (error: any) {
    console.error('Bluetooth 5805DD Print Error:', error);
    if (error?.name === 'NotFoundError' || error?.message?.includes('cancelled')) {
      return {
        success: false,
        message: 'බ්ලූටූත් තෝරාගැනීම අවලංගු කරන ලදී.',
        isWebBluetoothAvailable: true,
      };
    }
    return {
      success: false,
      message: `බ්ලූටූත් දෝෂය: ${error?.message || 'සම්බන්ධ වීමට නොහැකි විය'}. කරුණාකර සාමාන්‍ය Print බොත්තම මඟින් මුද්‍රණය කරන්න.`,
      isWebBluetoothAvailable: true,
    };
  }
}

/**
 * Build ESC/POS bytes for a Credit Settlement Receipt (58mm, pure English)
 */
export function build5805DDSettlementEscPosBytes(
  settlement: CreditSettlement,
  storeSettings: StoreSettings
): Uint8Array {
  const bytes: number[] = [];

  const encoder = new TextEncoder();
  const writeText = (str: string) => {
    const encoded = encoder.encode(str);
    for (let i = 0; i < encoded.length; i++) {
      bytes.push(encoded[i]);
    }
  };

  const writeLine = (str: string) => {
    writeText(str + '\n');
  };

  // 1. Initialize printer
  bytes.push(0x1B, 0x40);

  // 2. Center Align
  bytes.push(0x1B, 0x61, 0x01);

  // Store Name
  bytes.push(0x1B, 0x45, 0x01); // Bold ON
  bytes.push(0x1D, 0x21, 0x01); // Double height
  const storeName = sanitizeToEnglish(storeSettings.storeName || 'OD MART', 'OD MART');
  writeLine(storeName.toUpperCase());
  bytes.push(0x1D, 0x21, 0x00); // Normal size

  const phone = storeSettings.phone || '0761402409';
  writeLine(`TEL: ${phone}`);
  const city = storeSettings.city ? sanitizeToEnglish(storeSettings.city, '') : '';
  if (city) writeLine(city.toUpperCase());
  bytes.push(0x1B, 0x45, 0x00); // Bold OFF

  // Divider
  writeLine('='.repeat(LINE_WIDTH));
  bytes.push(0x1B, 0x45, 0x01);
  writeLine('CREDIT SETTLEMENT RECEIPT');
  bytes.push(0x1B, 0x45, 0x00);
  writeLine('='.repeat(LINE_WIDTH));

  // Left align
  bytes.push(0x1B, 0x61, 0x00);
  writeLine(lineLeftRight(`DATE: ${settlement.date}`, `TIME: ${settlement.time}`));
  writeLine(`RECEIPT NO: ${settlement.receiptNumber}`);
  if (settlement.invoiceNumber) {
    writeLine(`INVOICE REF: ${settlement.invoiceNumber}`);
  }
  if (settlement.cashierName) {
    writeLine(`CASHIER: ${sanitizeToEnglish(settlement.cashierName, 'Cashier 01')}`);
  }
  writeLine('-'.repeat(LINE_WIDTH));

  // Customer Info
  wrapEscPosMultiBox(
    [
      { label: 'CUSTOMER: ', value: toEscPosAscii(settlement.customerName, 'Customer') },
      { label: 'PHONE: ', value: settlement.customerPhone ? toEscPosAscii(settlement.customerPhone, '') : '' },
      { label: 'ADDRESS: ', value: settlement.customerAddress ? toEscPosAscii(settlement.customerAddress, '') : '' },
    ],
    LINE_WIDTH
  ).forEach((l) => writeLine(l));
  writeLine('-'.repeat(LINE_WIDTH));

  // Financial Breakdown
  bytes.push(0x1B, 0x45, 0x01);
  writeLine(lineLeftRight('PREVIOUS DEBT:', `Rs. ${formatLKR(settlement.previousCreditBalance)}`));
  writeLine(lineLeftRight('AMOUNT PAID NOW:', `Rs. ${formatLKR(settlement.amountPaid)}`));
  bytes.push(0x1B, 0x45, 0x00);
  writeLine('-'.repeat(LINE_WIDTH));

  bytes.push(0x1B, 0x45, 0x01);
  writeLine(lineLeftRight('REMAINING DEBT:', `Rs. ${formatLKR(settlement.remainingBalance)}`));
  bytes.push(0x1B, 0x45, 0x00);

  writeLine(lineLeftRight('PAYMENT METHOD:', settlement.paymentMethod.toUpperCase()));
  const isFull = settlement.remainingBalance <= 0;
  writeLine(lineLeftRight('STATUS:', isFull ? 'FULLY SETTLED' : 'PARTIAL PAYMENT'));

  if (settlement.notes) {
    writeLine(`NOTE: ${sanitizeToEnglish(settlement.notes, '')}`);
  }

  writeLine('='.repeat(LINE_WIDTH));

  // Center align footer
  bytes.push(0x1B, 0x61, 0x01);
  writeLine('THANK YOU!');
  writeLine('Software by Samantha');
  writeLine('TP: 0761402409');

  // Feed lines
  writeLine('\n\n\n');

  return new Uint8Array(bytes);
}

/**
 * Direct Web Bluetooth print for Credit Settlement Receipt (5805DD)
 */
export async function printSettlementViaWebBluetooth5805DD(
  settlement: CreditSettlement,
  storeSettings: StoreSettings,
  nativeAddressOverride?: string
): Promise<{
  success: boolean;
  message: string;
  isWebBluetoothAvailable: boolean;
  needsDeviceSelection?: boolean;
  pairedDevices?: NativeBluetoothDevice[];
}> {
  if (isNativeAndroidBluetoothAvailable()) {
    if (!hasNativeBluetoothPermission()) {
      requestNativeBluetoothPermission();
      return {
        success: false,
        message: formatNativeBtError('NO_PERMISSION', 'si'),
        isWebBluetoothAvailable: true,
      };
    }
    if (!isNativeBluetoothEnabled()) {
      return {
        success: false,
        message: formatNativeBtError('BT_DISABLED', 'si'),
        isWebBluetoothAvailable: true,
      };
    }
    const pairedDevices = getNativePairedBluetoothPrinters();
    if (pairedDevices.length === 0) {
      return {
        success: false,
        message:
          'Pair කළ Bluetooth Printer එකක් හමු නොවීය. Phone Bluetooth Settings වල DD5805 Printer එක Pair කර නැවත උත්සාහ කරන්න.',
        isWebBluetoothAvailable: true,
      };
    }
    const chosenDevice = nativeAddressOverride
      ? pairedDevices.find((d) => d.address.toUpperCase() === nativeAddressOverride.toUpperCase()) || {
          name: nativeAddressOverride,
          address: nativeAddressOverride,
        }
      : resolveAutoNativePrinter(pairedDevices);
    if (!chosenDevice) {
      return {
        success: false,
        message: 'කරුණාකර ඔබගේ DD5805 Bluetooth Printer එක ලැයිස්තුවෙන් තෝරන්න.',
        isWebBluetoothAvailable: true,
        needsDeviceSelection: true,
        pairedDevices,
      };
    }
    const escPosBytes = build5805DDSettlementEscPosBytes(settlement, storeSettings);
    const nativeRes = printBytesViaNativeAndroidBluetooth(chosenDevice.address, escPosBytes);
    if (!nativeRes.success) {
      return {
        success: false,
        message: formatNativeBtError(nativeRes.errorCode, 'si'),
        isWebBluetoothAvailable: true,
        needsDeviceSelection: true,
        pairedDevices,
      };
    }
    setSavedNativePrinter(chosenDevice.address, nativeRes.deviceName || chosenDevice.name);
    return {
      success: true,
      message: `✅ ණය පියවීමේ රිසිට්පත ${nativeRes.deviceName || chosenDevice.name} මඟින් සාර්ථකව මුද්‍රණය විය!`,
      isWebBluetoothAvailable: true,
    };
  }

  if (typeof navigator === 'undefined' || !(navigator as any).bluetooth) {
    return {
      success: false,
      message: 'මෙම Offline App version එකේ DD5805 Bluetooth සම්බන්ධතාව සක්‍රීය කිරීමට නවතම v2.9.25 APK එක install කරන්න (හෝ Chrome බ්‍රවුසරය භාවිතා කරන්න).',
      isWebBluetoothAvailable: false,
    };
  }

  try {
    const bluetooth = (navigator as any).bluetooth;
    const device = await bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb',
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
        '49535343-fe7d-4ae5-8fa9-9fafd205e455',
        0x18f0,
        0xffe0,
        0xfee7,
      ],
    });

    if (!device) {
      return {
        success: false,
        message: 'කිසිදු බ්ලූටූත් මුද්‍රණ යන්ත්‍රයක් තෝරාගෙන නැත.',
        isWebBluetoothAvailable: true,
      };
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    let writeChar: any = null;
    for (const service of services) {
      try {
        const characteristics = await service.getCharacteristics();
        for (const char of characteristics) {
          if (char.properties.write || char.properties.writeWithoutResponse) {
            writeChar = char;
            break;
          }
        }
        if (writeChar) break;
      } catch (e) {
        // Ignore
      }
    }

    if (!writeChar) {
      if (device.gatt?.connected) device.gatt.disconnect();
      return {
        success: false,
        message: 'බ්ලූටූත් මුද්‍රණ යන්ත්‍රයේ Writable Service හඳුනාගත නොහැකි විය. සාමාන්‍ය Print බොත්තම භාවිතා කරන්න.',
        isWebBluetoothAvailable: true,
      };
    }

    const escPosBytes = build5805DDSettlementEscPosBytes(settlement, storeSettings);
    const CHUNK_SIZE = 100;
    for (let offset = 0; offset < escPosBytes.length; offset += CHUNK_SIZE) {
      const chunk = escPosBytes.slice(offset, offset + CHUNK_SIZE);
      if (writeChar.writeValueWithResponse) {
        await writeChar.writeValueWithResponse(chunk);
      } else if (writeChar.writeValueWithoutResponse) {
        await writeChar.writeValueWithoutResponse(chunk);
      } else {
        await writeChar.writeValue(chunk);
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
    if (device.gatt?.connected) {
      device.gatt.disconnect();
    }

    return {
      success: true,
      message: '✅ ණය පියවීමේ රිසිට්පත 5805DD මඟින් සාර්ථකව මුද්‍රණය විය!',
      isWebBluetoothAvailable: true,
    };
  } catch (error: any) {
    console.error('Bluetooth Settlement Print Error:', error);
    if (error?.name === 'NotFoundError' || error?.message?.includes('cancelled')) {
      return {
        success: false,
        message: 'බ්ලූටූත් තෝරාගැනීම අවලංගු කරන ලදී.',
        isWebBluetoothAvailable: true,
      };
    }
    return {
      success: false,
      message: `බ්ලූටූත් දෝෂය: ${error?.message || 'සම්බන්ධ වීමට නොහැකි විය'}.`,
      isWebBluetoothAvailable: true,
    };
  }
}

