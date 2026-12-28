import QRCode from 'qrcode';
import { Bill, CreditSettlement, StoreSettings, SupplierPaymentRecord } from '../types';
import { formatLKR } from './barcodeDecoder';
import { getLocalizedItemName, sanitizeToEnglish, toEscPosAscii } from './bluetoothPrinter';
import { buildOnlineStoreQrUrl } from './onlineOrderUrl';

export interface ReceiptJpgResult {
  blob: Blob;
  pngBlob?: Blob;
  filename: string;
}

export interface WhatsAppJpgShareResult {
  mode: 'shared' | 'downloaded_and_opened' | 'cancelled';
  copiedToClipboard: boolean;
  messageSi: string;
  messageEn: string;
}

function getFontFamily(isSi: boolean): string {
  return isSi
    ? "'Noto Sans Sinhala', 'Iskoola Pota', 'Segoe UI', sans-serif"
    : "'Inter', 'Courier New', 'Segoe UI', sans-serif";
}

function formatReceiptUnit(unit: string, isSi: boolean): string {
  const raw = String(unit || '').trim();
  if (!isSi) return raw;
  const lower = raw.toLowerCase();
  if (lower === 'pcs' || lower === 'pc') return 'කෑලි';
  if (lower === 'packet' || lower === 'pkt') return 'පැකට්';
  if (lower === 'bottle' || lower === 'btl') return 'බෝතල්';
  if (lower === 'box') return 'පෙට්ටි';
  if (lower === 'tin') return 'ටින්';
  if (lower === 'bag') return 'බෑග්';
  if (lower === 'dozen') return 'දුසිම්';
  if (lower === 'roll') return 'රෝල්';
  if (lower === 'sheet') return 'ෂීට්';
  if (lower === 'bar') return 'බාර්';
  if (lower === 'pair') return 'යුගල';
  if (lower === 'set') return 'සෙට්';
  if (lower === 'tube') return 'ටියුබ්';
  if (lower === 'coil') return 'කොයිල්';
  return raw;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0];

    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (ctx.measureText(current).width > maxWidth) {
          lines.push(...breakLongWord(ctx, current, maxWidth));
        } else {
          lines.push(current);
        }
        current = words[i];
      }
    }

    if (ctx.measureText(current).width > maxWidth) {
      lines.push(...breakLongWord(ctx, current, maxWidth));
    } else {
      lines.push(current);
    }
  }

  return lines;
}

function breakLongWord(ctx: CanvasRenderingContext2D, word: string, maxWidth: number): string[] {
  const chars = Array.from(word);
  const out: string[] = [];
  let line = '';
  for (const ch of chars) {
    const next = line + ch;
    if (line && ctx.measureText(next).width > maxWidth) {
      out.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}

function safeFilePart(raw: string): string {
  return String(raw || 'bill')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'bill';
}

function loadSvgElementAsImage(svgEl: SVGSVGElement | null | undefined): Promise<HTMLImageElement | null> {
  if (!svgEl) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      if (!clone.getAttribute('xmlns')) {
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      const w = Number(clone.getAttribute('width')) || 120;
      const h = Number(clone.getAttribute('height')) || 120;
      clone.setAttribute('width', String(w * 2));
      clone.setAttribute('height', String(h * 2));
      const svgStr = new XMLSerializer().serializeToString(clone);
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

export async function generateQrCanvas(url: string, size: number): Promise<HTMLCanvasElement | null> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return null;
  try {
    const canvas = document.createElement('canvas');
    await QRCode.toCanvas(canvas, cleanUrl, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });
    return canvas;
  } catch {
    return null;
  }
}

async function ensureFontsReady(): Promise<void> {
  try {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    }
  } catch {
    // Proceed with fallback fonts
  }
}

function canvasToBlobs(canvas: HTMLCanvasElement): Promise<{ blob: Blob; pngBlob?: Blob }> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (jpgBlob) => {
        if (!jpgBlob) {
          reject(new Error('Failed to generate JPG image'));
          return;
        }
        canvas.toBlob(
          (pngBlob) => {
            resolve({ blob: jpgBlob, pngBlob: pngBlob || undefined });
          },
          'image/png'
        );
      },
      'image/jpeg',
      0.94
    );
  });
}

function formatInternationalPhone(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0094') && digits.length === 13) {
    return digits.substring(2);
  }
  if (digits.startsWith('0')) {
    return '94' + digits.substring(1);
  }
  if (digits.startsWith('94')) {
    return digits;
  }
  return '94' + digits;
}

export function triggerJpgDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function triggerExternalLink(uri: string): void {
  const link = document.createElement('a');
  link.href = uri;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function shareJpgViaWhatsApp(params: {
  blob: Blob;
  pngBlob?: Blob;
  filename: string;
  phone?: string;
  title: string;
  caption?: string;
}): Promise<WhatsAppJpgShareResult> {
  const { blob, pngBlob, filename, phone, title, caption } = params;
  const jpgFile = new File([blob], filename, { type: 'image/jpeg' });
  const intlPhone = formatInternationalPhone(phone || '');

  // 1. Mobile / native share sheet directly shares the actual JPG image file to WhatsApp
  try {
    const canShareFiles =
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [jpgFile] });

    if (canShareFiles) {
      await navigator.share({
        files: [jpgFile],
        title,
        text: caption || undefined,
      });
      return {
        mode: 'shared',
        copiedToClipboard: false,
        messageSi: '✓ JPG බිල්පත WhatsApp වෙත යොමු කරන ලදී!',
        messageEn: '✓ JPG bill image shared to WhatsApp!',
      };
    }
  } catch (err: any) {
    if (err && err.name === 'AbortError') {
      return {
        mode: 'cancelled',
        copiedToClipboard: false,
        messageSi: 'WhatsApp බෙදාගැනීම අවලංගු කරන ලදී.',
        messageEn: 'WhatsApp share cancelled.',
      };
    }
    // Fall through to desktop download + clipboard + wa.me flow
  }

  // 2. Desktop / browsers without file sharing: copy image to clipboard (for instant Ctrl+V),
  // download JPG file, and open WhatsApp chat
  let copiedToClipboard = false;
  if (pngBlob && typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': pngBlob }),
      ]);
      copiedToClipboard = true;
    } catch {
      copiedToClipboard = false;
    }
  }

  triggerJpgDownload(blob, filename);

  const shortText = caption ? `?text=${encodeURIComponent(caption)}` : '';
  const waUrl = intlPhone
    ? `https://wa.me/${intlPhone}${shortText}`
    : `https://wa.me/${shortText}`;
  triggerExternalLink(waUrl);

  return {
    mode: 'downloaded_and_opened',
    copiedToClipboard,
    messageSi: copiedToClipboard
      ? '✓ JPG බිල්පත Download කර Copy කළා! WhatsApp චැට් එකේ Ctrl+V ඔබා Image එක Send කරන්න.'
      : `✓ JPG බිල්පත (${filename}) Download කළා! WhatsApp හි එම පින්තූරය Attach කර Send කරන්න.`,
    messageEn: copiedToClipboard
      ? '✓ JPG bill downloaded & copied! Press Ctrl+V in WhatsApp to send the image.'
      : `✓ JPG bill (${filename}) downloaded! Attach it in WhatsApp to send.`,
  };
}

/**
 * Generates a sharp JPG thermal bill receipt image using native HTML5 Canvas 2D
 * so Sinhala & English text, bordered customer box, bold totals, and QR code render cleanly
 * without Tailwind v4 oklch() or CORS issues.
 */
export async function generateBillReceiptJpg(
  bill: Bill,
  store: StoreSettings,
  language: 'si' | 'en',
  qrSvgElement?: SVGSVGElement | null
): Promise<ReceiptJpgResult> {
  await ensureFontsReady();
  const storePhoneForQr = store.displayPhone || store.phone || '0761402409';
  const onlineOrderQrUrl = buildOnlineStoreQrUrl(storePhoneForQr);
  const qrSource: CanvasImageSource | null =
    (await generateQrCanvas(onlineOrderQrUrl, 336)) || (await loadSvgElementAsImage(qrSvgElement));

  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';
  const font = getFontFamily(isSi);

  const W = 560;
  const PAD = 28;
  const INNER_W = W - PAD * 2;
  const SCALE = 2;

  const storePhone = store.displayPhone || store.phone || '0761402409';
  const storeName = isSi
    ? store.storeNameSinhala || store.storeName || 'OD MART'
    : sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART').toUpperCase();
  const storeCity = isSi
    ? (store.city || '').trim()
    : store.city
    ? sanitizeToEnglish(store.city, '').toUpperCase()
    : '';

  // Use a temporary context to measure dynamic receipt height first
  const drawCommands: Array<(ctx: CanvasRenderingContext2D) => void> = [];
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d')!;

  let y = 26;

  const pushDashed = (thickness = 2, gapTop = 6, gapBottom = 10) => {
    y += gapTop;
    const lineY = y;
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = thickness;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(PAD, lineY);
      ctx.lineTo(W - PAD, lineY);
      ctx.stroke();
      ctx.restore();
    });
    y += gapBottom;
  };

  const pushSolid = (thickness = 2.5, gapTop = 6, gapBottom = 10) => {
    y += gapTop;
    const lineY = y;
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(PAD, lineY);
      ctx.lineTo(W - PAD, lineY);
      ctx.stroke();
      ctx.restore();
    });
    y += gapBottom;
  };

  const pushCenteredText = (
    text: string,
    fontSpec: string,
    lineHeight: number,
    color = '#000000',
    maxW = INNER_W
  ) => {
    mctx.font = fontSpec;
    const lines = wrapText(mctx, text, maxW);
    for (const line of lines) {
      const ly = y + lineHeight * 0.78;
      drawCommands.push((ctx) => {
        ctx.font = fontSpec;
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(line, W / 2, ly);
      });
      y += lineHeight;
    }
  };

  const pushRow = (
    left: string,
    right: string,
    fontSpec: string,
    lineHeight: number,
    color = '#000000'
  ) => {
    const ly = y + lineHeight * 0.76;
    drawCommands.push((ctx) => {
      ctx.font = fontSpec;
      ctx.fillStyle = color;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(left, PAD, ly);
      ctx.textAlign = 'right';
      ctx.fillText(right, W - PAD, ly);
    });
    y += lineHeight;
  };

  // 1. Header
  pushCenteredText(storeName, `800 30px ${font}`, 38);
  pushCenteredText(
    isSi ? `දුරකථන: ${storePhone}` : `TEL: ${storePhone}`,
    `700 20px ${font}`,
    28
  );
  if (storeCity) {
    pushCenteredText(storeCity, `700 18px ${font}`, 26);
  }
  pushDashed(2.5, 8, 12);

  // 2. Date / Time / Invoice
  pushRow(
    isSi ? `දිනය: ${bill.date}` : `DATE: ${bill.date}`,
    isSi ? `වේලාව: ${bill.time}` : `TIME: ${bill.time}`,
    `700 18px ${font}`,
    26
  );
  pushRow(
    isSi ? 'බිල් අංකය:' : 'INVOICE NO:',
    String(bill.invoiceNumber || ''),
    `800 20px ${font}`,
    28
  );

  // 3. Bordered Customer Box (name, phone, address)
  const hasCustomerInfo = Boolean(bill.customerName || bill.customerPhone || bill.customerAddress);
  if (hasCustomerInfo) {
    y += 8;
    const boxStartY = y;
    const boxPadX = 14;
    const boxInnerW = INNER_W - boxPadX * 2;
    const boxInnerCommands: Array<(ctx: CanvasRenderingContext2D) => void> = [];
    let by = boxStartY + 10;

    if (bill.customerName) {
      const custNameVal = isSi
        ? bill.customerName
        : toEscPosAscii(bill.customerName, bill.customerName);
      const label = isSi ? 'පාරිභෝගිකයා:' : 'CUSTOMER:';
      mctx.font = `700 17px ${font}`;
      const labelW = mctx.measureText(label).width;
      mctx.font = `800 18px ${font}`;
      const nameLines = wrapText(mctx, custNameVal, Math.max(120, boxInnerW - labelW - 12));
      const rowY = by + 18;
      boxInnerCommands.push((ctx) => {
        ctx.font = `700 17px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(label, PAD + boxPadX, rowY);
        ctx.font = `800 18px ${font}`;
        ctx.textAlign = 'right';
        ctx.fillText(nameLines[0] || '', W - PAD - boxPadX, rowY);
      });
      by += 26;
      for (let i = 1; i < nameLines.length; i++) {
        const extraY = by + 16;
        const ln = nameLines[i];
        boxInnerCommands.push((ctx) => {
          ctx.font = `800 18px ${font}`;
          ctx.fillStyle = '#000000';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(ln, W - PAD - boxPadX, extraY);
        });
        by += 23;
      }
    }

    if (bill.customerPhone) {
      const label = isSi ? 'දුරකථන:' : 'PHONE:';
      const val = bill.customerPhone;
      const rowY = by + 18;
      boxInnerCommands.push((ctx) => {
        ctx.font = `700 17px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(label, PAD + boxPadX, rowY);
        ctx.font = `800 18px ${font}`;
        ctx.textAlign = 'right';
        ctx.fillText(val, W - PAD - boxPadX, rowY);
      });
      by += 26;
    }

    if (bill.customerAddress) {
      if (bill.customerName || bill.customerPhone) {
        by += 4;
        const sepY = by;
        boxInnerCommands.push((ctx) => {
          ctx.save();
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(PAD + boxPadX, sepY);
          ctx.lineTo(W - PAD - boxPadX, sepY);
          ctx.stroke();
          ctx.restore();
        });
        by += 8;
      }

      const addrLabel = isSi ? 'ලිපිනය:' : 'ADDRESS:';
      const addrLabelY = by + 15;
      boxInnerCommands.push((ctx) => {
        ctx.font = `800 15px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(addrLabel, PAD + boxPadX, addrLabelY);
      });
      by += 22;

      const addrVal = isSi
        ? bill.customerAddress
        : toEscPosAscii(bill.customerAddress, bill.customerAddress);
      mctx.font = `800 18px ${font}`;
      const addrLines = wrapText(mctx, addrVal, boxInnerW);
      for (const ln of addrLines) {
        const lineY = by + 17;
        boxInnerCommands.push((ctx) => {
          ctx.font = `800 18px ${font}`;
          ctx.fillStyle = '#000000';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(ln, PAD + boxPadX, lineY);
        });
        by += 24;
      }
    }

    by += 10;
    const boxH = by - boxStartY;
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.8;
      ctx.fillRect(PAD, boxStartY, INNER_W, boxH);
      ctx.strokeRect(PAD, boxStartY, INNER_W, boxH);
      ctx.restore();
    });
    drawCommands.push(...boxInnerCommands);
    y = by + 6;
  }

  pushDashed(2, 6, 10);

  // 4. Column Headers
  const colHeaderY = y + 18;
  drawCommands.push((ctx) => {
    ctx.font = `800 19px ${font}`;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(isSi ? 'භාණ්ඩය' : 'ITEM', PAD, colHeaderY);
  });
  y += 26;
  pushDashed(1.5, 2, 6);

  const subColY = y + 17;
  drawCommands.push((ctx) => {
    ctx.font = `800 17px ${font}`;
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(isSi ? 'ප්‍රමාණය' : 'QTY', PAD + 8, subColY);
    ctx.textAlign = 'right';
    ctx.fillText(isSi ? 'මිල' : 'RATE', PAD + INNER_W * 0.62, subColY);
    ctx.fillText(isSi ? 'මුළු මුදල' : 'TOTAL', W - PAD, subColY);
  });
  y += 24;
  pushSolid(2.5, 4, 12);

  // 5. Items List
  bill.items.forEach((cartItem, idx) => {
    const item = cartItem.item;
    const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';
    const displayName = getLocalizedItemName(
      item,
      language,
      isSi ? `භාණ්ඩය #${item.itemNumber || idx + 1}` : `ITEM #${item.itemNumber || idx + 1}`
    );
    const titleText = `${idx + 1}. ${isSi ? displayName : displayName.toUpperCase()}${weightVol}`;
    mctx.font = `800 19px ${font}`;
    const nameLines = wrapText(mctx, titleText, INNER_W);
    for (const ln of nameLines) {
      const ly = y + 19;
      drawCommands.push((ctx) => {
        ctx.font = `800 19px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(ln, PAD, ly);
      });
      y += 25;
    }

    const qtyDisplay = item.isWeighed
      ? `${cartItem.quantity.toFixed(3)}kg`
      : `${cartItem.quantity} ${formatReceiptUnit(item.unit, isSi)}`;
    const rateDisplay = formatLKR(cartItem.unitPrice);
    const totalDisplay = formatLKR(cartItem.total);

    const valY = y + 18;
    drawCommands.push((ctx) => {
      ctx.font = `700 18px ${font}`;
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(qtyDisplay, PAD + 10, valY);
      ctx.textAlign = 'right';
      ctx.fillText(rateDisplay, PAD + INNER_W * 0.62, valY);
      ctx.font = `800 18px ${font}`;
      ctx.fillText(totalDisplay, W - PAD, valY);
    });
    y += 25;

    if (cartItem.discount > 0) {
      const discY = y + 16;
      const discText = isSi
        ? `වට්ටම: -${formatLKR(cartItem.discount)}`
        : `DISCOUNT: -${formatLKR(cartItem.discount)}`;
      drawCommands.push((ctx) => {
        ctx.font = `700 16px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(discText, W - PAD, discY);
      });
      y += 21;
    }

    y += 8;
  });

  pushDashed(2, 4, 12);

  // 6. Totals
  pushRow(
    isSi ? 'එකතුව:' : 'SUBTOTAL:',
    `${cur} ${formatLKR(bill.subtotal)}`,
    `800 19px ${font}`,
    28
  );
  if (bill.discountTotal > 0) {
    pushRow(
      isSi ? 'වට්ටම:' : 'DISCOUNT:',
      `-${cur} ${formatLKR(bill.discountTotal)}`,
      `800 19px ${font}`,
      28
    );
  }
  if (bill.taxTotal > 0) {
    pushRow(
      isSi ? `බදු (${store.taxRate}%):` : `TAX (${store.taxRate}%):`,
      `${cur} ${formatLKR(bill.taxTotal)}`,
      `700 19px ${font}`,
      28
    );
  }

  pushDashed(2.5, 6, 12);
  pushRow(
    isSi ? 'ශුද්ධ එකතුව:' : 'NET TOTAL:',
    `${cur} ${formatLKR(bill.grandTotal)}`,
    `800 26px ${font}`,
    36
  );
  pushSolid(2.5, 6, 12);

  // 7. Payment details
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
    : bill.paymentMethod === 'online'
    ? 'ONLINE'
    : bill.paymentMethod === 'card'
    ? 'LANKAQR'
    : bill.paymentMethod === 'cheque'
    ? 'CHEQUE'
    : 'CASH';

  pushRow(
    isSi ? 'ගෙවීම් ක්‍රමය:' : 'PAYMENT METHOD:',
    paymentLabel,
    `800 19px ${font}`,
    28
  );

  if (bill.paymentReference) {
    pushRow(
      isSi ? 'යොමු අංකය:' : 'REF NO:',
      bill.paymentReference,
      `700 17px ${font}`,
      24
    );
  }

  if (bill.notes) {
    mctx.font = `700 16px ${font}`;
    const noteLines = wrapText(mctx, `${isSi ? 'සටහන:' : 'REF / NOTE:'} ${bill.notes}`, INNER_W);
    for (const ln of noteLines) {
      const ny = y + 17;
      drawCommands.push((ctx) => {
        ctx.font = `700 16px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(ln, PAD, ny);
      });
      y += 22;
    }
  }

  if (bill.paymentMethod === 'cash') {
    pushRow(
      isSi ? 'දුන් මුදල:' : 'CASH TENDERED:',
      `${cur} ${formatLKR(bill.cashTendered)}`,
      `800 19px ${font}`,
      28
    );
    pushRow(
      isSi ? 'ඉතිරි මුදල:' : 'CHANGE DUE:',
      `${cur} ${formatLKR(bill.changeDue)}`,
      `800 21px ${font}`,
      30
    );
  } else if (bill.paymentMethod === 'credit') {
    pushRow(
      isSi ? 'පෙර ණය:' : 'PREV CREDIT:',
      `${cur} ${formatLKR(bill.previousCreditBalance || 0)}`,
      `800 19px ${font}`,
      28
    );
    pushRow(
      isSi ? 'මුළු ණය ශේෂය:' : 'TOTAL CREDIT DUE:',
      `${cur} ${formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}`,
      `800 21px ${font}`,
      30
    );
  }

  pushRow(
    isSi ? 'මුළු භාණ්ඩ ගණන:' : 'TOTAL ITEMS:',
    String(bill.items.length),
    `800 18px ${font}`,
    26
  );

  pushDashed(2, 6, 14);

  // 8. Footer + QR Code
  pushCenteredText(
    isSi ? 'ස්තූතියි, නැවත එන්න!' : 'THANK YOU COME AGAIN!',
    `800 20px ${font}`,
    30
  );

  if (qrSource) {
    y += 10;
    pushCenteredText(
      isSi ? 'Online භාණ්ඩ ඇණවුම් කිරීමට QR Scan කරන්න' : 'Scan QR to Order Online',
      `800 16px ${font}`,
      24
    );
    y += 6;
    const qrSize = 168;
    const qrX = (W - qrSize) / 2;
    const qrY = y;
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.5;
      ctx.fillRect(qrX - 8, qrY - 8, qrSize + 16, qrSize + 16);
      ctx.strokeRect(qrX - 8, qrY - 8, qrSize + 16, qrSize + 16);
      ctx.drawImage(qrSource, qrX, qrY, qrSize, qrSize);
      ctx.restore();
    });
    y += qrSize + 16;
    if (onlineOrderQrUrl) {
      pushCenteredText(
        onlineOrderQrUrl,
        `600 11px 'Courier New', monospace`,
        15,
        '#111111',
        INNER_W
      );
      y += 6;
    }
  } else {
    y += 8;
  }

  pushCenteredText(
    'Software by Samantha  TP: 0761402409',
    `600 13px 'Courier New', monospace`,
    20,
    '#111111'
  );
  pushCenteredText(
    '* * * * * * * * * * * * * *',
    `700 14px 'Courier New', monospace`,
    20,
    '#000000'
  );
  y += 18;

  // Render full crisp image
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = Math.ceil(y) * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, y);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, y - 2);

  for (const cmd of drawCommands) {
    cmd(ctx);
  }

  const { blob, pngBlob } = await canvasToBlobs(canvas);
  const filename = `Bill_${safeFilePart(bill.invoiceNumber)}.jpg`;
  return { blob, pngBlob, filename };
}

/**
 * Renders a 384px-wide high-contrast monochrome Canvas tailored for 5805DD (58mm)
 * Bluetooth ESC/POS thermal printers so Sinhala text, borders, and the Online Order
 * QR code print cleanly via GS v 0 raster graphics.
 */
export async function renderBillReceiptThermalCanvas(
  bill: Bill,
  store: StoreSettings,
  language: 'si' | 'en' = 'si'
): Promise<HTMLCanvasElement> {
  await ensureFontsReady();

  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';
  const font = isSi
    ? "'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif"
    : "'Arial', 'Inter', 'Helvetica', sans-serif";

  const W = 384; // Native 5805DD 58mm dot width (48 bytes/row)
  const PAD = 10;
  const INNER_W = W - PAD * 2;

  const storePhone = store.displayPhone || store.phone || '0761402409';
  const storeName = isSi
    ? store.storeNameSinhala || store.storeName || 'OD MART'
    : sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART').toUpperCase();
  const storeCity = isSi
    ? (store.city || '').trim()
    : store.city
    ? sanitizeToEnglish(store.city, '').toUpperCase()
    : '';
  const onlineOrderQrUrl = buildOnlineStoreQrUrl(storePhone);
  const qrCanvas = await generateQrCanvas(onlineOrderQrUrl, 192);

  const drawCommands: Array<(ctx: CanvasRenderingContext2D) => void> = [];
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d')!;

  let y = 12;

  const pushDashed = (thickness = 2, gapTop = 5, gapBottom = 8) => {
    y += gapTop;
    const lineY = Math.round(y);
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = thickness;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD, lineY);
      ctx.lineTo(W - PAD, lineY);
      ctx.stroke();
      ctx.restore();
    });
    y += gapBottom;
  };

  const pushSolid = (thickness = 2, gapTop = 5, gapBottom = 8) => {
    y += gapTop;
    const lineY = Math.round(y);
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(PAD, lineY);
      ctx.lineTo(W - PAD, lineY);
      ctx.stroke();
      ctx.restore();
    });
    y += gapBottom;
  };

  const pushCenteredText = (text: string, fontSpec: string, lineHeight: number, maxW = INNER_W) => {
    mctx.font = fontSpec;
    const lines = wrapText(mctx, text, maxW);
    for (const line of lines) {
      const ly = Math.round(y + lineHeight * 0.78);
      drawCommands.push((ctx) => {
        ctx.font = fontSpec;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(line, W / 2, ly);
      });
      y += lineHeight;
    }
  };

  const pushRow = (left: string, right: string, fontSpec: string, lineHeight: number) => {
    const ly = Math.round(y + lineHeight * 0.78);
    drawCommands.push((ctx) => {
      ctx.font = fontSpec;
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(left, PAD, ly);
      ctx.textAlign = 'right';
      ctx.fillText(right, W - PAD, ly);
    });
    y += lineHeight;
  };

  // 1. Store Header
  pushCenteredText(storeName, `800 25px ${font}`, 32);
  pushCenteredText(isSi ? `දුරකථන: ${storePhone}` : `TEL: ${storePhone}`, `700 18px ${font}`, 24);
  if (storeCity) {
    pushCenteredText(storeCity, `700 16px ${font}`, 22);
  }
  pushDashed(2, 6, 9);

  // 2. Date / Time / Invoice No
  pushRow(
    isSi ? `දිනය: ${bill.date}` : `DATE: ${bill.date}`,
    isSi ? `වේලාව: ${bill.time}` : `TIME: ${bill.time}`,
    `700 15px ${font}`,
    21
  );
  pushRow(
    isSi ? 'බිල් අංකය:' : 'INVOICE NO:',
    String(bill.invoiceNumber || ''),
    `800 17px ${font}`,
    24
  );

  // 3. Bordered Customer Box
  const hasCustomerInfo = Boolean(bill.customerName || bill.customerPhone || bill.customerAddress);
  if (hasCustomerInfo) {
    y += 6;
    const boxStartY = Math.round(y);
    const boxPadX = 8;
    const boxInnerW = INNER_W - boxPadX * 2;
    const boxCmds: Array<(ctx: CanvasRenderingContext2D) => void> = [];
    let by = boxStartY + 6;

    if (bill.customerName) {
      const val = isSi ? bill.customerName : toEscPosAscii(bill.customerName, bill.customerName);
      const lineStr = `${isSi ? 'පාරිභෝගිකයා:' : 'CUSTOMER:'} ${val}`;
      mctx.font = `700 15px ${font}`;
      const wrapped = wrapText(mctx, lineStr, boxInnerW);
      for (const ln of wrapped) {
        const ly = Math.round(by + 16);
        boxCmds.push((ctx) => {
          ctx.font = `700 15px ${font}`;
          ctx.fillStyle = '#000000';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(ln, PAD + boxPadX, ly);
        });
        by += 21;
      }
    }

    if (bill.customerPhone) {
      const ly = Math.round(by + 16);
      boxCmds.push((ctx) => {
        ctx.font = `700 15px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(`${isSi ? 'දුරකථන:' : 'PHONE:'} ${bill.customerPhone}`, PAD + boxPadX, ly);
      });
      by += 21;
    }

    if (bill.customerAddress) {
      const val = isSi
        ? bill.customerAddress
        : toEscPosAscii(bill.customerAddress, bill.customerAddress);
      const lineStr = `${isSi ? 'ලිපිනය:' : 'ADDRESS:'} ${val}`;
      mctx.font = `700 15px ${font}`;
      const wrapped = wrapText(mctx, lineStr, boxInnerW);
      for (const ln of wrapped) {
        const ly = Math.round(by + 16);
        boxCmds.push((ctx) => {
          ctx.font = `700 15px ${font}`;
          ctx.fillStyle = '#000000';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(ln, PAD + boxPadX, ly);
        });
        by += 21;
      }
    }

    by += 6;
    const boxH = Math.round(by - boxStartY);
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.strokeRect(PAD, boxStartY, INNER_W, boxH);
      ctx.restore();
    });
    drawCommands.push(...boxCmds);
    y = by + 4;
  }

  pushDashed(2, 4, 8);

  // 4. Column Headers
  const hdrY = Math.round(y + 15);
  drawCommands.push((ctx) => {
    ctx.font = `800 16px ${font}`;
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(isSi ? 'භාණ්ඩය' : 'ITEM', PAD, hdrY);
  });
  y += 22;

  const subHdrY = Math.round(y + 14);
  drawCommands.push((ctx) => {
    ctx.font = `800 15px ${font}`;
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(isSi ? 'ප්‍රමාණය' : 'QTY', PAD + 4, subHdrY);
    ctx.textAlign = 'right';
    ctx.fillText(isSi ? 'මිල' : 'RATE', PAD + Math.round(INNER_W * 0.62), subHdrY);
    ctx.fillText(isSi ? 'මුළු මුදල' : 'TOTAL', W - PAD, subHdrY);
  });
  y += 20;
  pushSolid(2, 3, 8);

  // 5. Items List
  bill.items.forEach((cartItem, idx) => {
    const item = cartItem.item;
    const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';
    const displayName = getLocalizedItemName(
      item,
      language,
      isSi ? `භාණ්ඩය #${item.itemNumber || idx + 1}` : `ITEM #${item.itemNumber || idx + 1}`
    );
    const titleText = `${idx + 1}. ${isSi ? displayName : displayName.toUpperCase()}${weightVol}`;
    mctx.font = `800 16px ${font}`;
    const nameLines = wrapText(mctx, titleText, INNER_W);
    for (const ln of nameLines) {
      const ly = Math.round(y + 16);
      drawCommands.push((ctx) => {
        ctx.font = `800 16px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(ln, PAD, ly);
      });
      y += 22;
    }

    const qtyDisplay = item.isWeighed
      ? `${cartItem.quantity.toFixed(3)}kg`
      : `${cartItem.quantity} ${formatReceiptUnit(item.unit, isSi)}`;
    const rateDisplay = formatLKR(cartItem.unitPrice);
    const totalDisplay = formatLKR(cartItem.total);

    const valY = Math.round(y + 16);
    drawCommands.push((ctx) => {
      ctx.font = `700 16px ${font}`;
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(qtyDisplay, PAD + 6, valY);
      ctx.textAlign = 'right';
      ctx.fillText(rateDisplay, PAD + Math.round(INNER_W * 0.62), valY);
      ctx.font = `800 16px ${font}`;
      ctx.fillText(totalDisplay, W - PAD, valY);
    });
    y += 22;

    if (cartItem.discount > 0) {
      const discY = Math.round(y + 14);
      const discText = isSi
        ? `වට්ටම: -${formatLKR(cartItem.discount)}`
        : `DISCOUNT: -${formatLKR(cartItem.discount)}`;
      drawCommands.push((ctx) => {
        ctx.font = `700 14px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(discText, W - PAD, discY);
      });
      y += 18;
    }

    y += 5;
  });

  pushDashed(2, 3, 8);

  // 6. Totals
  pushRow(
    isSi ? 'එකතුව:' : 'SUBTOTAL:',
    `${cur} ${formatLKR(bill.subtotal)}`,
    `700 16px ${font}`,
    23
  );
  if (bill.discountTotal > 0) {
    pushRow(
      isSi ? 'වට්ටම:' : 'DISCOUNT:',
      `-${cur} ${formatLKR(bill.discountTotal)}`,
      `700 16px ${font}`,
      23
    );
  }
  if (bill.taxTotal > 0) {
    pushRow(
      isSi ? `බදු (${store.taxRate}%):` : `TAX (${store.taxRate}%):`,
      `${cur} ${formatLKR(bill.taxTotal)}`,
      `700 16px ${font}`,
      23
    );
  }

  pushSolid(2, 4, 8);
  pushRow(
    isSi ? 'ශුද්ධ එකතුව:' : 'NET TOTAL:',
    `${cur} ${formatLKR(bill.grandTotal)}`,
    `800 22px ${font}`,
    30
  );
  pushSolid(2, 4, 8);

  // 7. Payment details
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
    : bill.paymentMethod === 'online'
    ? 'ONLINE'
    : bill.paymentMethod === 'card'
    ? 'LANKAQR'
    : bill.paymentMethod === 'cheque'
    ? 'CHEQUE'
    : 'CASH';

  pushRow(isSi ? 'ගෙවීම් ක්‍රමය:' : 'PAYMENT:', paymentLabel, `800 16px ${font}`, 23);

  if (bill.paymentReference) {
    pushRow(
      isSi ? 'යොමු අංකය:' : 'REF NO:',
      bill.paymentReference,
      `700 14px ${font}`,
      20
    );
  }

  if (bill.notes) {
    mctx.font = `700 14px ${font}`;
    const noteLines = wrapText(mctx, `${isSi ? 'සටහන:' : 'NOTE:'} ${bill.notes}`, INNER_W);
    for (const ln of noteLines) {
      const ny = Math.round(y + 15);
      drawCommands.push((ctx) => {
        ctx.font = `700 14px ${font}`;
        ctx.fillStyle = '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(ln, PAD, ny);
      });
      y += 20;
    }
  }

  if (bill.paymentMethod === 'cash') {
    pushRow(
      isSi ? 'දුන් මුදල:' : 'CASH TENDERED:',
      `${cur} ${formatLKR(bill.cashTendered)}`,
      `700 16px ${font}`,
      23
    );
    pushRow(
      isSi ? 'ඉතිරි මුදල:' : 'CHANGE DUE:',
      `${cur} ${formatLKR(bill.changeDue)}`,
      `800 18px ${font}`,
      25
    );
  } else if (bill.paymentMethod === 'credit') {
    pushRow(
      isSi ? 'පෙර ණය:' : 'PREV CREDIT:',
      `${cur} ${formatLKR(bill.previousCreditBalance || 0)}`,
      `700 16px ${font}`,
      23
    );
    pushRow(
      isSi ? 'මුළු ණය ශේෂය:' : 'TOTAL CREDIT DUE:',
      `${cur} ${formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}`,
      `800 18px ${font}`,
      25
    );
  }

  pushRow(
    isSi ? 'මුළු භාණ්ඩ ගණන:' : 'TOTAL ITEMS:',
    String(bill.items.length),
    `700 15px ${font}`,
    22
  );

  pushDashed(2, 4, 10);

  // 8. Thank You + Online Order QR Code
  pushCenteredText(
    isSi ? 'ස්තූතියි, නැවත එන්න!' : 'THANK YOU COME AGAIN!',
    `800 17px ${font}`,
    25
  );

  if (qrCanvas) {
    y += 6;
    pushCenteredText(
      isSi ? 'Online භාණ්ඩ ඇණවුම් කිරීමට QR Scan කරන්න' : 'Scan QR to Order Online',
      `800 14px ${font}`,
      20
    );
    y += 4;
    const qrSize = 192;
    const qrX = Math.round((W - qrSize) / 2);
    const qrY = Math.round(y);
    drawCommands.push((ctx) => {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.fillRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
      ctx.strokeRect(qrX - 6, qrY - 6, qrSize + 12, qrSize + 12);
      ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
      ctx.restore();
    });
    y += qrSize + 14;
    if (onlineOrderQrUrl) {
      pushCenteredText(
        onlineOrderQrUrl,
        `700 11px 'Arial', sans-serif`,
        15,
        INNER_W
      );
      y += 4;
    }
  } else {
    y += 6;
  }

  pushCenteredText('Software by Samantha  TP: 0761402409', `700 11px 'Arial', sans-serif`, 16);
  pushCenteredText('* * * * * * * * * * * *', `800 12px 'Arial', sans-serif`, 16);
  y += 12;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = Math.ceil(y);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);
  for (const cmd of drawCommands) {
    cmd(ctx);
  }
  return canvas;
}

/**
 * Generates a sharp JPG image for a Credit Settlement Receipt.
 */
export async function generateCreditSettlementJpg(
  settlement: CreditSettlement,
  store: StoreSettings,
  language: 'si' | 'en'
): Promise<ReceiptJpgResult> {
  await ensureFontsReady();
  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';
  const font = getFontFamily(isSi);
  const W = 540;
  const PAD = 28;
  const INNER_W = W - PAD * 2;
  const SCALE = 2;

  const storePhone = store.displayPhone || store.phone || '0761402409';
  const storeName = isSi
    ? store.storeNameSinhala || store.storeName || 'OD MART'
    : sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART').toUpperCase();
  const isFullSettlement = settlement.remainingBalance <= 0.01;

  const rows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: isSi ? 'රිසිට්පත් අංකය:' : 'Receipt No:', value: settlement.receiptNumber, bold: true },
    { label: isSi ? 'දිනය / වේලාව:' : 'Date / Time:', value: `${settlement.date} ${settlement.time}` },
    {
      label: isSi ? 'පාරිභෝගිකයා:' : 'Customer:',
      value: isSi
        ? settlement.customerName
        : sanitizeToEnglish(settlement.customerName, settlement.customerName),
      bold: true,
    },
  ];
  if (settlement.customerPhone) {
    rows.push({ label: isSi ? 'දුරකථන:' : 'Phone:', value: settlement.customerPhone });
  }
  if (settlement.invoiceNumber) {
    rows.push({ label: isSi ? 'බිල් අංකය:' : 'Invoice Ref:', value: settlement.invoiceNumber });
  }

  const H = 520 + (rows.length - 3) * 30;
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  let y = 44;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.font = `800 28px ${font}`;
  ctx.fillText(storeName, W / 2, y);
  y += 28;
  ctx.font = `700 18px ${font}`;
  ctx.fillText(isSi ? `දුරකථන: ${storePhone}` : `TEL: ${storePhone}`, W / 2, y);
  y += 26;
  ctx.font = `800 20px ${font}`;
  ctx.fillText(isSi ? 'ණය පියවීමේ රිසිට්පත' : 'CREDIT SETTLEMENT RECEIPT', W / 2, y);
  y += 18;

  const drawDashed = () => {
    ctx.save();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();
    ctx.restore();
    y += 26;
  };

  drawDashed();
  for (const r of rows) {
    ctx.font = `${r.bold ? '800' : '700'} 18px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(r.label, PAD, y);
    ctx.textAlign = 'right';
    ctx.fillText(r.value, W - PAD, y);
    y += 30;
  }

  y -= 6;
  drawDashed();

  const drawAmtRow = (label: string, value: string, size = 19) => {
    ctx.font = `800 ${size}px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, PAD, y);
    ctx.textAlign = 'right';
    ctx.fillText(value, W - PAD, y);
    y += size + 14;
  };

  drawAmtRow(isSi ? 'පෙර ණය ශේෂය:' : 'Previous Debt:', `${cur} ${formatLKR(settlement.previousCreditBalance)}`);
  drawAmtRow(isSi ? 'දැන් ගෙවූ මුදල:' : 'Amount Paid:', `${cur} ${formatLKR(settlement.amountPaid)}`, 23);
  drawAmtRow(isSi ? 'ඉතිරි ණය ශේෂය:' : 'Remaining Balance:', `${cur} ${formatLKR(settlement.remainingBalance)}`, 21);

  const methodLabel = isSi
    ? settlement.paymentMethod === 'cash'
      ? 'මුදල්'
      : settlement.paymentMethod === 'card'
      ? 'LankaQR'
      : settlement.paymentMethod
    : settlement.paymentMethod === 'card'
    ? 'LANKAQR'
    : settlement.paymentMethod.toUpperCase();
  drawAmtRow(isSi ? 'ගෙවීම් ක්‍රමය:' : 'Payment Method:', methodLabel, 17);

  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(PAD, y - 6, INNER_W, 40);
  ctx.textAlign = 'center';
  ctx.font = `800 18px ${font}`;
  ctx.fillText(
    isSi
      ? isFullSettlement
        ? '✓ ණය සම්පූර්ණයෙන්ම පියවා ඇත'
        : 'කොටසක් පියවා ඇත'
      : isFullSettlement
      ? '✓ FULLY SETTLED'
      : 'PARTIAL PAYMENT',
    W / 2,
    y + 20
  );
  y += 62;

  ctx.font = `800 19px ${font}`;
  ctx.fillText(isSi ? 'ස්තූතියි, නැවත එන්න!' : 'THANK YOU, COME AGAIN!', W / 2, y);
  y += 26;
  ctx.font = `600 13px 'Courier New', monospace`;
  ctx.fillText('Software by Samantha  TP: 0761402409', W / 2, y);

  const { blob, pngBlob } = await canvasToBlobs(canvas);
  return {
    blob,
    pngBlob,
    filename: `Settlement_${safeFilePart(settlement.receiptNumber)}.jpg`,
  };
}

/**
 * Generates a sharp JPG image for a Supplier Payment Voucher.
 */
export async function generateSupplierPaymentJpg(
  payment: SupplierPaymentRecord,
  store: StoreSettings,
  language: 'si' | 'en'
): Promise<ReceiptJpgResult> {
  await ensureFontsReady();
  const isSi = language === 'si';
  const cur = isSi ? 'රු.' : 'Rs.';
  const font = getFontFamily(isSi);
  const W = 540;
  const PAD = 28;
  const SCALE = 2;

  const storePhone = store.displayPhone || store.phone || '0761402409';
  const storeName = isSi
    ? store.storeNameSinhala || store.storeName || 'OD MART'
    : sanitizeToEnglish(store.storeName || 'OD MART', 'OD MART').toUpperCase();

  const rows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: isSi ? 'වවුචර් අංකය:' : 'Voucher No:', value: payment.voucherNumber, bold: true },
    { label: isSi ? 'දිනය / වේලාව:' : 'Date / Time:', value: `${payment.date} ${payment.time}` },
    {
      label: isSi ? 'සැපයුම්කරු:' : 'Supplier:',
      value: isSi
        ? payment.supplierName
        : sanitizeToEnglish(payment.supplierName, payment.supplierName),
      bold: true,
    },
  ];
  if (payment.supplierPhone) {
    rows.push({ label: isSi ? 'දුරකථන:' : 'Phone:', value: payment.supplierPhone });
  }
  if (payment.billNumber) {
    rows.push({ label: isSi ? 'බිල් අංකය:' : 'Bill No:', value: payment.billNumber });
  }

  const H = 480 + (rows.length - 3) * 30 + (payment.previousBalance > 0 ? 60 : 0);
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  let y = 44;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.font = `800 28px ${font}`;
  ctx.fillText(storeName, W / 2, y);
  y += 28;
  ctx.font = `700 18px ${font}`;
  ctx.fillText(isSi ? `දුරකථන: ${storePhone}` : `TEL: ${storePhone}`, W / 2, y);
  y += 26;
  ctx.font = `800 20px ${font}`;
  ctx.fillText(isSi ? 'සැපයුම්කරු ගෙවීමේ වවුචරය' : 'SUPPLIER PAYMENT VOUCHER', W / 2, y);
  y += 18;

  const drawDashed = () => {
    ctx.save();
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(W - PAD, y);
    ctx.stroke();
    ctx.restore();
    y += 26;
  };

  drawDashed();
  for (const r of rows) {
    ctx.font = `${r.bold ? '800' : '700'} 18px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(r.label, PAD, y);
    ctx.textAlign = 'right';
    ctx.fillText(r.value, W - PAD, y);
    y += 30;
  }

  y -= 6;
  drawDashed();

  const drawAmtRow = (label: string, value: string, size = 19) => {
    ctx.font = `800 ${size}px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, PAD, y);
    ctx.textAlign = 'right';
    ctx.fillText(value, W - PAD, y);
    y += size + 14;
  };

  if (payment.previousBalance > 0) {
    drawAmtRow(isSi ? 'පෙර ශේෂය:' : 'Prev Balance:', `${cur} ${formatLKR(payment.previousBalance)}`);
  }
  drawAmtRow(isSi ? 'ගෙවූ මුදල:' : 'Amount Paid:', `${cur} ${formatLKR(payment.amountPaid)}`, 23);
  if (payment.previousBalance > 0) {
    drawAmtRow(isSi ? 'ඉතිරි ශේෂය:' : 'Remaining Balance:', `${cur} ${formatLKR(payment.remainingBalance)}`, 20);
  }
  const methodLabel = isSi
    ? payment.paymentMethod === 'cash'
      ? 'මුදල්'
      : payment.paymentMethod === 'card'
      ? 'LankaQR'
      : 'Online'
    : payment.paymentMethod === 'card'
    ? 'LANKAQR'
    : payment.paymentMethod.toUpperCase();
  drawAmtRow(isSi ? 'ගෙවීම් ක්‍රමය:' : 'Payment Method:', methodLabel, 17);

  y += 20;
  ctx.textAlign = 'center';
  ctx.font = `600 13px 'Courier New', monospace`;
  ctx.fillText('Software by Samantha  TP: 0761402409', W / 2, y);

  const { blob, pngBlob } = await canvasToBlobs(canvas);
  return {
    blob,
    pngBlob,
    filename: `Voucher_${safeFilePart(payment.voucherNumber)}.jpg`,
  };
}
