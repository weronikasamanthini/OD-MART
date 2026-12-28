import { Bill, StoreSettings, PayrollPaymentRecord } from '../types';
import { formatLKR } from './barcodeDecoder';
import { sanitizeToEnglish, toEscPosAscii, wrapEscPosBox, wrapEscPosLine, wrapEscPosMultiBox } from './bluetoothPrinter';
import { buildOnlineStoreQrUrl } from './onlineOrderUrl';

// Cached active connections for instant repeat prints without dialogs
let activeSerialPort: any = null;
let activeUsbDevice: any = null;

const WIDTH_80MM = 48; // Standard 80mm font A column width (XP-80T)
const WIDTH_58MM = 32; // Standard 58mm column width

/**
 * Check if Web Serial API is available in current browser
 */
export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/**
 * Check if WebUSB API is available in current browser
 */
export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

function padLine(left: string, right: string, width: number): string {
  const l = left.trim();
  const r = right.trim();
  const spaces = Math.max(1, width - l.length - r.length);
  return l + ' '.repeat(spaces) + r;
}

function centerLine(text: string, width: number): string {
  const clean = text.trim();
  if (clean.length >= width) return clean.substring(0, width);
  const leftPad = Math.floor((width - clean.length) / 2);
  return ' '.repeat(leftPad) + clean;
}

/**
 * Generate binary ESC/POS byte array for 80mm thermal printer (e.g. XP-80T, Epson, POS-80)
 */
export function build80mmEscPosBytes(bill: Bill, storeSettings: StoreSettings): Uint8Array {
  const bytes: number[] = [];

  const writeText = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      bytes.push(code <= 127 ? code : 63); // 63 is '?'
    }
  };

  const writeLine = (str = '') => {
    writeText(str + '\n');
  };

  // ESC @: Initialize printer
  bytes.push(0x1B, 0x40);

  // ESC M 0: Font A (12x24, 48 columns on 80mm paper)
  bytes.push(0x1B, 0x4D, 0x00);

  // Bold + Double-Strike ON for darker thermal contrast
  bytes.push(0x1B, 0x45, 0x01);
  bytes.push(0x1B, 0x47, 0x01);

  // Center align
  bytes.push(0x1B, 0x61, 0x01);

  // Store Name (Bold + Double Height + Double Width)
  bytes.push(0x1D, 0x21, 0x11); // Double width & height
  const storeName = sanitizeToEnglish(storeSettings.storeName || 'OD MART', 'OD MART');
  writeLine(storeName.toUpperCase());

  // Reset to normal size
  bytes.push(0x1D, 0x21, 0x00);

  // Telephone & City
  const phone = storeSettings.phone || '0761402409';
  writeLine(`TEL: ${phone}`);

  const city = storeSettings.city ? sanitizeToEnglish(storeSettings.city, '') : '';
  if (city) writeLine(city.toUpperCase());

  // Left align
  bytes.push(0x1B, 0x61, 0x00);
  writeLine('-'.repeat(WIDTH_80MM));

  // Date, Time, Invoice No
  writeLine(padLine(`DATE: ${bill.date}`, `TIME: ${bill.time}`, WIDTH_80MM));
  writeLine(`INVOICE NO: ${bill.invoiceNumber}`);
  wrapEscPosMultiBox(
    [
      { label: 'CUSTOMER: ', value: bill.customerName ? toEscPosAscii(bill.customerName, '') : '' },
      { label: 'PHONE: ', value: bill.customerPhone ? toEscPosAscii(bill.customerPhone, '') : '' },
      { label: 'ADDRESS: ', value: bill.customerAddress ? toEscPosAscii(bill.customerAddress, '') : '' },
    ],
    WIDTH_80MM
  ).forEach((l) => writeLine(l));
  writeLine('-'.repeat(WIDTH_80MM));

  // Column Headers: ITEM, QTY, RATE, TOTAL
  writeLine('ITEM');
  writeLine(padLine('  QTY', padLine('RATE', 'TOTAL', 26), WIDTH_80MM));
  writeLine('-'.repeat(WIDTH_80MM));

  // Items List
  bill.items.forEach((cartItem, idx) => {
    const item = cartItem.item;
    const englishName = sanitizeToEnglish(
      item.nameEnglish || '',
      sanitizeToEnglish(item.nameSinhala || '', `ITEM #${item.itemNumber || idx + 1}`)
    );
    const weightVol = item.netWeightVolume ? ` (${item.netWeightVolume})` : '';

    writeLine(`${idx + 1}. ${englishName}${weightVol}`);

    const qtyStr = item.isWeighed
      ? `${cartItem.quantity.toFixed(3)}kg`
      : `${cartItem.quantity} ${item.unit}`;
    const rateStr = formatLKR(cartItem.unitPrice);
    const totalStr = formatLKR(cartItem.total);

    const leftPart = `  ${qtyStr}`.padEnd(16);
    const rightPart = `${rateStr.padStart(14)}   ${totalStr.padStart(14)}`;
    writeLine(`${leftPart}${rightPart}`);

    if (cartItem.discount > 0) {
      writeLine(padLine('   DISCOUNT:', `-${formatLKR(cartItem.discount)}`, WIDTH_80MM));
    }
  });

  writeLine('-'.repeat(WIDTH_80MM));

  // Subtotal, Discount, Tax
  writeLine(padLine('SUBTOTAL:', `Rs. ${formatLKR(bill.subtotal)}`, WIDTH_80MM));
  if (bill.discountTotal > 0) {
    writeLine(padLine('DISCOUNT:', `-Rs. ${formatLKR(bill.discountTotal)}`, WIDTH_80MM));
  }
  if (bill.taxTotal > 0) {
    writeLine(padLine(`TAX (${storeSettings.taxRate}%):`, `Rs. ${formatLKR(bill.taxTotal)}`, WIDTH_80MM));
  }
  writeLine('='.repeat(WIDTH_80MM));

  // Net Total (Bold & Emphasized)
  bytes.push(0x1B, 0x45, 0x01); // Bold ON
  bytes.push(0x1D, 0x21, 0x01); // Double height
  writeLine(padLine('NET TOTAL:', `Rs. ${formatLKR(bill.grandTotal)}`, WIDTH_80MM));
  bytes.push(0x1D, 0x21, 0x00); // Normal
  bytes.push(0x1B, 0x45, 0x00); // Bold OFF

  writeLine('='.repeat(WIDTH_80MM));

  // Payment Details
  writeLine(padLine('PAYMENT METHOD:', bill.paymentMethod === 'credit' ? 'CREDIT (NAYA)' : bill.paymentMethod.toUpperCase(), WIDTH_80MM));
  if (bill.paymentMethod === 'cash') {
    writeLine(padLine('CASH TENDERED:', `Rs. ${formatLKR(bill.cashTendered)}`, WIDTH_80MM));
    writeLine(padLine('CHANGE DUE:', `Rs. ${formatLKR(bill.changeDue)}`, WIDTH_80MM));
  } else if (bill.paymentMethod === 'credit') {
    if ((bill.previousCreditBalance || 0) > 0) {
      writeLine(padLine('PREVIOUS CREDIT:', `Rs. ${formatLKR(bill.previousCreditBalance || 0)}`, WIDTH_80MM));
    }
    writeLine(padLine('TOTAL CREDIT DUE:', `Rs. ${formatLKR(bill.totalCreditAfterBill || bill.grandTotal)}`, WIDTH_80MM));
  }
  writeLine(padLine('TOTAL ITEMS COUNT:', `${bill.items.length}`, WIDTH_80MM));
  writeLine('-'.repeat(WIDTH_80MM));

  // Center align footer
  bytes.push(0x1B, 0x61, 0x01);
  writeLine('THANK YOU COME AGAIN!');
  writeLine('');

  // ESC/POS QR Code for direct Online Store auto-open (no login/password)
  const onlineQrUrl = buildOnlineStoreQrUrl(phone);
  if (onlineQrUrl) {
    writeLine('SCAN TO ORDER ONLINE:');
    const qrLen = onlineQrUrl.length + 3;
    const pL = qrLen & 0xff;
    const pH = (qrLen >> 8) & 0xff;
    // Select QR Model 2
    bytes.push(0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    // Module size 4
    bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, 0x04);
    // Error correction level M (0x31)
    bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31);
    // Store data
    bytes.push(0x1D, 0x28, 0x6B, pL, pH, 0x31, 0x50, 0x30);
    writeText(onlineQrUrl);
    // Print QR symbol
    bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30);
    writeLine('');
  }

  // Samantha Software Credit (Font B - small)
  bytes.push(0x1B, 0x4D, 0x01); // Select Font B
  writeLine(centerLine('Software by Samantha  TP: 0761402409', 64));
  bytes.push(0x1B, 0x4D, 0x00); // Reset to Font A

  // Feed 4-5 lines for tear-off or cutter
  writeLine('\n\n\n\n');

  // GS V 1: Partial Paper Cut command
  bytes.push(0x1D, 0x56, 0x01);

  return new Uint8Array(bytes);
}

/**
 * Print directly via Web Serial (USB Serial / Virtual COM port)
 */
export async function printDirectWebSerial(
  bill: Bill,
  storeSettings: StoreSettings,
  format: '80mm' | '58mm' = '80mm'
): Promise<{ success: boolean; message: string }> {
  if (!isWebSerialSupported()) {
    return {
      success: false,
      message: 'ඔබගේ බ්‍රවුසරයේ Web Serial API සක්‍රිය නැත. කරුණාකර Google Chrome හෝ Microsoft Edge භාවිතා කරන්න.',
    };
  }

  try {
    let port = activeSerialPort;

    // Check if previously authorized port is available
    if (!port) {
      const ports = await (navigator as any).serial.getPorts();
      if (ports.length > 0) {
        port = ports[0];
      }
    }

    // If still not found, request permission from user
    if (!port) {
      port = await (navigator as any).serial.requestPort();
    }

    if (!port) {
      return {
        success: false,
        message: 'USB Thermal Printer එකක් තෝරාගෙන නැත.',
      };
    }

    activeSerialPort = port;

    // Open connection if not already open
    if (!port.readable || !port.writable) {
      // Standard POS baud rates: 9600 or 115200 or 19200
      try {
        await port.open({ baudRate: 9600 });
      } catch (openErr: any) {
        if (!openErr.message?.includes('already open')) {
          try {
            await port.open({ baudRate: 115200 });
          } catch {
            // continue
          }
        }
      }
    }

    const escPosBytes = format === '80mm'
      ? build80mmEscPosBytes(bill, storeSettings)
      : build80mmEscPosBytes(bill, storeSettings); // Fallback to 80mm layout

    const writer = port.writable.getWriter();
    await writer.write(escPosBytes);
    writer.releaseLock();

    return {
      success: true,
      message: '✓ XP-80T / USB Thermal Printer එකෙන් බිල්පත Print Preview නැතිව කෙලින්ම මුද්‍රණය විය!',
    };
  } catch (err: any) {
    activeSerialPort = null;
    return {
      success: false,
      message: `Direct USB Print දෝෂය: ${err?.message || 'සම්බන්ධතාවය අසාර්ථක විය'}. කරුණාකර Kiosk Print හෝ සාමාන්‍ය Print භාවිතා කරන්න.`,
    };
  }
}

/**
 * Print directly via WebUSB API (USB Printer Class 7 or Vendor)
 */
export async function printDirectWebUsb(
  bill: Bill,
  storeSettings: StoreSettings,
  format: '80mm' | '58mm' = '80mm'
): Promise<{ success: boolean; message: string }> {
  if (!isWebUsbSupported()) {
    return {
      success: false,
      message: 'ඔබගේ බ්‍රවුසරයේ WebUSB පහසුකම නැත.',
    };
  }

  try {
    let device = activeUsbDevice;

    if (!device) {
      const devices = await (navigator as any).usb.getDevices();
      if (devices.length > 0) {
        device = devices[0];
      }
    }

    if (!device) {
      device = await (navigator as any).usb.requestDevice({
        filters: [], // Allow choosing any connected USB printer
      });
    }

    if (!device) {
      return {
        success: false,
        message: 'USB Printer එකක් තෝරාගෙන නැත.',
      };
    }

    activeUsbDevice = device;

    await device.open();
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    // Find OUT endpoint for printer
    let interfaceNum = 0;
    let endpointNum = 1;

    for (const iface of device.configuration.interfaces) {
      for (const alt of iface.alternates) {
        const outEp = alt.endpoints?.find((e: any) => e.direction === 'out');
        if (outEp) {
          interfaceNum = iface.interfaceNumber;
          endpointNum = outEp.endpointNumber;
          break;
        }
      }
    }

    await device.claimInterface(interfaceNum);

    const escPosBytes = format === '80mm'
      ? build80mmEscPosBytes(bill, storeSettings)
      : build80mmEscPosBytes(bill, storeSettings);

    await device.transferOut(endpointNum, escPosBytes);

    return {
      success: true,
      message: '✓ USB මඟින් බිල්පත Print Preview නැතිව කෙලින්ම මුද්‍රණය විය!',
    };
  } catch (err: any) {
    activeUsbDevice = null;
    return {
      success: false,
      message: `WebUSB දෝෂය: ${err?.message || 'අසාර්ථක විය'}`,
    };
  }
}

/**
 * High-level unified direct silent print runner:
 * Tries Web Serial first -> then WebUSB -> returns result
 */
export async function printDirectSilent(
  bill: Bill,
  storeSettings: StoreSettings,
  format: '80mm' | '58mm' = '80mm'
): Promise<{ success: boolean; message: string; method?: 'serial' | 'usb' }> {
  // 1. Try Web Serial (Most common for USB Thermal Printers like XP-80T, POS-80)
  if (isWebSerialSupported()) {
    const res = await printDirectWebSerial(bill, storeSettings, format);
    if (res.success) {
      return { ...res, method: 'serial' };
    }
  }

  // 2. Try WebUSB
  if (isWebUsbSupported()) {
    const res = await printDirectWebUsb(bill, storeSettings, format);
    if (res.success) {
      return { ...res, method: 'usb' };
    }
  }

  return {
    success: false,
    message: 'USB හෝ Serial සෘජු මුද්‍රණ යන්ත්‍රයක් සොයාගත නොහැකි විය. කරුණාකර Windows Kiosk Mode ක්‍රමය භාවිතා කරන්න.',
  };
}

/**
 * Silent check for ALREADY-AUTHORIZED USB or Serial printers (never triggers permission picker).
 * Returns { success: true } if printed silently to a connected PC/Phone USB/Serial thermal printer.
 */
export async function printDirectAlreadyConnectedSilent(
  bill: Bill,
  storeSettings: StoreSettings,
  format: '80mm' | '58mm' = '80mm',
  language: 'si' | 'en' = 'si'
): Promise<{ success: boolean; method?: 'serial' | 'usb' }> {
  let escPosBytes: Uint8Array;
  if (language === 'si' || format === '58mm') {
    const { build5805DDRasterEscPosBytes } = await import('./bluetoothPrinter');
    escPosBytes = await build5805DDRasterEscPosBytes(bill, storeSettings, language);
  } else {
    escPosBytes = build80mmEscPosBytes(bill, storeSettings);
  }

  if (isWebSerialSupported()) {
    try {
      let port = activeSerialPort;
      if (!port) {
        const ports = await (navigator as any).serial.getPorts();
        if (Array.isArray(ports) && ports.length > 0) port = ports[0];
      }
      if (port) {
        activeSerialPort = port;
        if (!port.readable || !port.writable) {
          try {
            await port.open({ baudRate: 9600 });
          } catch {
            try {
              await port.open({ baudRate: 115200 });
            } catch {}
          }
        }
        if (port.writable) {
          const writer = port.writable.getWriter();
          await writer.write(escPosBytes);
          writer.releaseLock();
          return { success: true, method: 'serial' };
        }
      }
    } catch {
      activeSerialPort = null;
    }
  }

  if (isWebUsbSupported()) {
    try {
      let device = activeUsbDevice;
      if (!device) {
        const devices = await (navigator as any).usb.getDevices();
        if (Array.isArray(devices) && devices.length > 0) device = devices[0];
      }
      if (device) {
        activeUsbDevice = device;
        await device.open();
        if (device.configuration === null) {
          await device.selectConfiguration(1);
        }
        let interfaceNum = 0;
        let endpointNum = 1;
        for (const iface of device.configuration.interfaces) {
          for (const alt of iface.alternates) {
            const outEp = alt.endpoints?.find((e: any) => e.direction === 'out');
            if (outEp) {
              interfaceNum = iface.interfaceNumber;
              endpointNum = outEp.endpointNumber;
              break;
            }
          }
        }
        await device.claimInterface(interfaceNum);
        await device.transferOut(endpointNum, escPosBytes);
        return { success: true, method: 'usb' };
      }
    } catch {
      activeUsbDevice = null;
    }
  }

  return { success: false };
}

/**
 * Generate binary ESC/POS byte array for 80mm XP-80T Pay Slip
 */
export function build80mmPaySlipEscPosBytes(
  payroll: PayrollPaymentRecord,
  storeSettings: StoreSettings
): Uint8Array {
  const bytes: number[] = [];

  const writeText = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      bytes.push(code <= 127 ? code : 63);
    }
  };
  const writeLine = (str = '') => writeText(str + '\n');

  bytes.push(0x1B, 0x40); // ESC @ Init
  bytes.push(0x1B, 0x4D, 0x00); // Font A
  bytes.push(0x1B, 0x61, 0x01); // Center
  bytes.push(0x1B, 0x45, 0x01); // Bold
  bytes.push(0x1D, 0x21, 0x11); // 2x size
  writeLine(sanitizeToEnglish(storeSettings.storeName || 'STORE', 'STORE').toUpperCase());
  bytes.push(0x1D, 0x21, 0x00); // Normal
  if (storeSettings.city) writeLine(sanitizeToEnglish(storeSettings.city, '').toUpperCase());
  if (storeSettings.phone) writeLine(`TEL: ${storeSettings.phone}`);
  writeLine(payroll.paymentType === 'advance' ? 'SALARY ADVANCE SLIP' : 'EMPLOYEE PAY SLIP');
  bytes.push(0x1B, 0x45, 0x00);

  bytes.push(0x1B, 0x61, 0x00); // Left align
  writeLine('-'.repeat(WIDTH_80MM));
  writeLine(padLine(`SLIP NO: ${payroll.slipNumber}`, `MONTH: ${payroll.month}`, WIDTH_80MM));
  writeLine(padLine(`DATE: ${payroll.date}`, `TIME: ${payroll.time}`, WIDTH_80MM));
  writeLine(`EMPLOYEE: ${sanitizeToEnglish(payroll.employeeName, payroll.employeeId)}`);
  writeLine(padLine(`ROLE: ${payroll.employeeRole.toUpperCase()}`, payroll.epfNumber ? `EPF NO: ${payroll.epfNumber}` : '', WIDTH_80MM));
  writeLine('-'.repeat(WIDTH_80MM));

  if (payroll.paymentType === 'salary') {
    writeLine(padLine('BASIC SALARY:', `Rs. ${formatLKR(payroll.basicSalary)}`, WIDTH_80MM));
    if (payroll.allowances > 0) writeLine(padLine('ALLOWANCES:', `Rs. ${formatLKR(payroll.allowances)}`, WIDTH_80MM));
    if (payroll.overtimePay > 0) writeLine(padLine('OVERTIME PAY:', `Rs. ${formatLKR(payroll.overtimePay)}`, WIDTH_80MM));
    writeLine(padLine('GROSS EARNINGS:', `Rs. ${formatLKR(payroll.grossPay)}`, WIDTH_80MM));
    writeLine('-'.repeat(WIDTH_80MM));
    writeLine('DEDUCTIONS:');
    if (payroll.epfEmployeeAmount > 0) {
      writeLine(padLine(`  EPF (${payroll.epfEmployeePercent}%):`, `-Rs. ${formatLKR(payroll.epfEmployeeAmount)}`, WIDTH_80MM));
    }
    if (payroll.advanceDeducted > 0) {
      writeLine(padLine('  ADVANCE DEDUCTED:', `-Rs. ${formatLKR(payroll.advanceDeducted)}`, WIDTH_80MM));
    }
    if (payroll.otherDeductions > 0) {
      writeLine(padLine('  OTHER DEDUCTIONS:', `-Rs. ${formatLKR(payroll.otherDeductions)}`, WIDTH_80MM));
    }
  } else {
    writeLine(padLine('SALARY ADVANCE AMOUNT:', `Rs. ${formatLKR(payroll.netPay)}`, WIDTH_80MM));
  }

  writeLine('='.repeat(WIDTH_80MM));
  bytes.push(0x1B, 0x45, 0x01);
  bytes.push(0x1D, 0x21, 0x01);
  writeLine(padLine('NET PAID:', `Rs. ${formatLKR(payroll.netPay)}`, WIDTH_80MM));
  bytes.push(0x1D, 0x21, 0x00);
  bytes.push(0x1B, 0x45, 0x00);
  writeLine('='.repeat(WIDTH_80MM));

  if (payroll.epfEmployerAmount > 0 || payroll.etfEmployerAmount > 0) {
    writeLine('EMPLOYER CONTRIBUTIONS:');
    if (payroll.epfEmployerAmount > 0) {
      writeLine(padLine(`  EPF EMPLOYER (${payroll.epfEmployerPercent}%):`, `Rs. ${formatLKR(payroll.epfEmployerAmount)}`, WIDTH_80MM));
    }
    if (payroll.etfEmployerAmount > 0) {
      writeLine(padLine(`  ETF EMPLOYER (${payroll.etfEmployerPercent}%):`, `Rs. ${formatLKR(payroll.etfEmployerAmount)}`, WIDTH_80MM));
    }
    writeLine('-'.repeat(WIDTH_80MM));
  }

  const methodDesc =
    payroll.paymentMethod === 'cheque'
      ? `CHEQUE (${payroll.bankName || ''} #${payroll.chequeNumber || ''})`
      : payroll.cashSource === 'bank'
      ? `CASH FROM BANK (${payroll.bankName || ''})`
      : 'CASH (CASHIER DRAWER)';
  writeLine(`PAID VIA: ${sanitizeToEnglish(methodDesc, 'CASH')}`);
  if (payroll.notes) {
    writeLine(`NOTES: ${sanitizeToEnglish(payroll.notes, '')}`);
  }
  writeLine('');
  writeLine(padLine('Employee Sign: ........', 'Employer Sign: ........', WIDTH_80MM));
  writeLine('\n\n\n\n');
  bytes.push(0x1D, 0x56, 0x01); // Partial cut

  return new Uint8Array(bytes);
}

/**
 * Direct silent USB/Serial XP-80T print for Pay Slip
 */
export async function printPaySlipDirectSilent(
  payroll: PayrollPaymentRecord,
  storeSettings: StoreSettings
): Promise<{ success: boolean; message: string }> {
  const escPosBytes = build80mmPaySlipEscPosBytes(payroll, storeSettings);

  if (isWebSerialSupported()) {
    try {
      let port = activeSerialPort;
      if (!port) {
        const ports = await (navigator as any).serial.getPorts();
        if (ports.length > 0) port = ports[0];
      }
      if (!port) {
        port = await (navigator as any).serial.requestPort();
      }
      if (port) {
        activeSerialPort = port;
        if (!port.readable || !port.writable) {
          try {
            await port.open({ baudRate: 9600 });
          } catch {
            try {
              await port.open({ baudRate: 115200 });
            } catch {}
          }
        }
        const writer = port.writable.getWriter();
        await writer.write(escPosBytes);
        writer.releaseLock();
        return {
          success: true,
          message: '✓ XP-80T Thermal Printer එකෙන් Pay Slip එක කෙලින්ම මුද්‍රණය විය!',
        };
      }
    } catch {
      activeSerialPort = null;
    }
  }

  if (isWebUsbSupported()) {
    try {
      let device = activeUsbDevice;
      if (!device) {
        const devices = await (navigator as any).usb.getDevices();
        if (devices.length > 0) device = devices[0];
      }
      if (!device) {
        device = await (navigator as any).usb.requestDevice({ filters: [] });
      }
      if (device) {
        activeUsbDevice = device;
        await device.open();
        if (device.configuration === null) {
          await device.selectConfiguration(1);
        }
        let interfaceNum = 0;
        let endpointNum = 1;
        for (const iface of device.configuration.interfaces) {
          for (const alt of iface.alternates) {
            const outEp = alt.endpoints?.find((e: any) => e.direction === 'out');
            if (outEp) {
              interfaceNum = iface.interfaceNumber;
              endpointNum = outEp.endpointNumber;
              break;
            }
          }
        }
        await device.claimInterface(interfaceNum);
        await device.transferOut(endpointNum, escPosBytes);
        return {
          success: true,
          message: '✓ XP-80T USB මඟින් Pay Slip එක කෙලින්ම මුද්‍රණය විය!',
        };
      }
    } catch {
      activeUsbDevice = null;
    }
  }

  return {
    success: false,
    message: 'XP-80T USB සෘජු සම්බන්ධතාවය හමු නොවීය — බ්‍රවුසර් XP-80T Print Preview මඟින් මුද්‍රණය කරන්න.',
  };
}

/**
 * Generates and triggers download of a 1-click Windows Batch file (.bat)
 * that launches Google Chrome or Microsoft Edge in Silent Kiosk Printing mode permanently!
 */
export function downloadKioskModeBatchFile(): void {
  const currentUrl = window.location.href;
  const batContent = `@echo off
:: ========================================================
:: OD MART POS - SILENT DIRECT PRINTING SHORTCUT CREATOR
:: Creates a Desktop Shortcut to launch POS in Kiosk Print Mode
:: (Bypasses the Print Preview window permanently)
:: ========================================================
title OD MART POS - Kiosk Silent Print Setup
color 0a
echo.
echo ========================================================
echo   OD MART POS - SILENT DIRECT PRINT SETUP (XP-80T)
echo   Print Preview nathiwa kelinma print wima sadaha
echo ========================================================
echo.

set "POS_URL=${currentUrl}"

:: Check for Google Chrome
set "BROWSER_EXE="
if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (
    set "BROWSER_EXE=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"
) else if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" (
    set "BROWSER_EXE=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"
) else if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" (
    set "BROWSER_EXE=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"
) else if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (
    set "BROWSER_EXE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"
)

if "%BROWSER_EXE%"=="" (
    echo [ERROR] Google Chrome ho Microsoft Edge hoyagatha nohaka.
    pause
    exit /b
)

echo [OK] Browser hoyagaththa: %BROWSER_EXE%
echo.
echo [1] Desktop Shortcut hadamin pawathi...

set "SHORTCUT_PATH=%USERPROFILE%\\Desktop\\OD MART POS (Direct Print).lnk"

powershell -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT_PATH%'); $s.TargetPath = '%BROWSER_EXE%'; $s.Arguments = '--kiosk-printing --app=%POS_URL%'; $s.Save()"

echo.
echo ========================================================
echo   [SUCCESS!] Desktop ekata Shortcut eka hadana ladi!
echo   Nama: OD MART POS (Direct Print)
echo.
echo   Mema Shortcut eken POS open karala Print karana wita
echo   Print Preview eka nathiwa KELINMA XP-80T eken print we!
echo ========================================================
echo.
echo POS dan open karannada? (Y/N)
set /p OPEN_NOW=
if /I "%OPEN_NOW%"=="Y" (
    start "" "%BROWSER_EXE%" --kiosk-printing --app="%POS_URL%"
)
`;

  const blob = new Blob([batContent], { type: 'application/bat' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Setup_Silent_Print_Shortcut.bat';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
