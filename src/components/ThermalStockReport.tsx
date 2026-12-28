import React, { useState, useRef } from 'react';
import { Item, StoreSettings, ItemCategory } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import {
  Printer,
  Share2,
  Copy,
  Check,
  ArrowLeft,
  Filter,
  AlertTriangle,
  Boxes,
  DollarSign,
  TrendingUp,
} from 'lucide-react';

interface ThermalStockReportProps {
  items: Item[];
  storeSettings: StoreSettings;
  onClose: () => void;
}

export const ThermalStockReport: React.FC<ThermalStockReportProps> = ({
  items,
  storeSettings,
  onClose,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'low' | 'category'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('Meat & Poultry');
  const [copied, setCopied] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const reportRef = useRef<HTMLDivElement>(null);

  const categories: ItemCategory[] = [
    'Meat & Poultry',
    'Rice & Grains',
    'Provisions & Dhal',
    'Spices & Curry',
    'Dry Fish & Sea',
    'Snacks & Nuts',
    'Groceries & Other',
  ];

  // Filter items based on selection
  const displayedItems = items.filter((item) => {
    if (filterType === 'low') {
      return item.stockQuantity <= item.minStockAlert;
    }
    if (filterType === 'category') {
      return item.category === selectedCategory;
    }
    return true;
  });

  // Calculate stats for current display
  const totalItemsCount = displayedItems.length;
  const lowStockItems = displayedItems.filter((i) => i.stockQuantity <= i.minStockAlert);
  const outOfStockItems = displayedItems.filter((i) => i.stockQuantity <= 0);

  const totalValuationCost = displayedItems.reduce(
    (acc, i) => acc + i.stockQuantity * i.buyingPrice,
    0
  );
  const totalValuationSelling = displayedItems.reduce(
    (acc, i) => acc + i.stockQuantity * i.sellingPrice,
    0
  );
  const totalProjectedProfit = totalValuationSelling - totalValuationCost;

  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const handlePrint = () => {
    if (isPrinting) return;
    setIsPrinting(true);
    window.print();
    setTimeout(() => {
      setIsPrinting(false);
    }, 1500);
  };

  const getReportWhatsAppText = () => {
    let text = `📦 *${storeSettings.storeNameSinhala || storeSettings.storeName}*\n`;
    text += `*තොග වාර්තාව / INVENTORY STOCK REPORT*\n`;
    text += `${storeSettings.address}\n`;
    text += `දිනය: ${dateStr}  වේලාව: ${timeStr}\n`;
    text += `වාර්තා වර්ගය: ${
      filterType === 'all'
        ? 'සම්පූර්ණ තොගය'
        : filterType === 'low'
        ? 'අඩු / අවසන් වූ තොග පමණි'
        : `${selectedCategory} කාණ්ඩය`
    }\n`;
    text += `--------------------------------\n`;
    text += `භාණ්ඩ වර්ග ගණන: *${totalItemsCount}*\n`;
    text += `අඩු තොග අනතුරු ඇඟවීම්: *${lowStockItems.length}*\n`;
    text += `තොග අවසන් භාණ්ඩ: *${outOfStockItems.length}*\n`;
    text += `ගැනුම් වටිනාකම (Cost): *Rs. ${formatLKR(totalValuationCost)}*\n`;
    text += `විකුණුම් වටිනාකම (Retail): *Rs. ${formatLKR(totalValuationSelling)}*\n`;
    text += `ඇස්තමේන්තු ලාභය (Profit): *Rs. ${formatLKR(totalProjectedProfit)}*\n`;
    text += `--------------------------------\n`;
    text += `*භාණ්ඩ විස්තරය:*\n`;

    displayedItems.forEach((i, idx) => {
      const isLow = i.stockQuantity <= i.minStockAlert;
      const tag = isLow ? ' ⚠️' : '';
      text += `${idx + 1}. [${i.barcode}] *${i.nameSinhala}*${tag}\n`;
      text += `   තොගය: *${i.stockQuantity} ${i.unit}* | විකුණුම්: Rs.${formatLKR(
        i.sellingPrice
      )} | වටිනාකම: Rs.${formatLKR(i.stockQuantity * i.sellingPrice)}\n`;
    });

    text += `--------------------------------\n`;
    text += `SOFTWARE BY SAMANTHA • XP-80T\n`;
    return text;
  };

  const handleSendWhatsApp = () => {
    const fullText = encodeURIComponent(getReportWhatsAppText());
    const phone = storeSettings.whatsapp || storeSettings.phone.replace(/\D/g, '');
    window.open(`https://wa.me/${phone}?text=${fullText}`, '_blank');
  };

  const handleCopyText = () => {
    navigator.clipboard.writeText(getReportWhatsAppText());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-5 overflow-y-auto">
      <div className="flex flex-col lg:flex-row gap-6 items-start justify-center max-w-5xl mx-auto w-full my-auto">
        {/* Left Side Controls & Filters */}
        <div className="no-print w-full lg:w-80 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-2xl flex flex-col gap-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="font-bold text-slate-100 flex items-center gap-2 text-base">
              <Printer className="w-5 h-5 text-emerald-400" />
              <span>තොග වාර්තාව (XP-80T)</span>
            </h3>
            <button
              onClick={onClose}
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> ආපසු
            </button>
          </div>

          {/* Filter Options */}
          <div className="bg-slate-950/80 p-3.5 rounded-xl border border-slate-800 flex flex-col gap-2.5">
            <label className="text-xs text-slate-300 font-semibold flex items-center gap-1.5">
              <Filter className="w-4 h-4 text-emerald-400" />
              <span>වාර්තාවේ අන්තර්ගතය තෝරන්න:</span>
            </label>
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className={`w-full py-2 px-3 rounded-lg text-xs font-semibold text-left transition-all ${
                  filterType === 'all'
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                📋 සියලුම තොග ({items.length} භාණ්ඩ)
              </button>
              <button
                type="button"
                onClick={() => setFilterType('low')}
                className={`w-full py-2 px-3 rounded-lg text-xs font-semibold text-left transition-all ${
                  filterType === 'low'
                    ? 'bg-amber-600 text-white shadow-md'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                ⚠️ අඩු වූ / අවසන් වූ තොග පමණක් ({items.filter((i) => i.stockQuantity <= i.minStockAlert).length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('category')}
                className={`w-full py-2 px-3 rounded-lg text-xs font-semibold text-left transition-all ${
                  filterType === 'category'
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                🏷️ කාණ්ඩයක් අනුව (By Category)
              </button>
            </div>

            {filterType === 'category' && (
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full mt-1 bg-slate-900 text-slate-200 text-xs border border-slate-700 rounded-lg p-2 focus:outline-none focus:border-indigo-500"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Quick Valuation Stats Card */}
          <div className="bg-slate-950/90 p-3 rounded-xl border border-slate-800 text-xs space-y-1.5">
            <div className="flex justify-between text-slate-400">
              <span>තෝරාගත් භාණ්ඩ:</span>
              <span className="font-bold text-slate-100 font-mono">{totalItemsCount}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>ගැනුම් වටිනාකම:</span>
              <span className="font-bold text-slate-300 font-mono">Rs. {formatLKR(totalValuationCost)}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>විකුණුම් වටිනාකම:</span>
              <span className="font-bold text-emerald-400 font-mono">Rs. {formatLKR(totalValuationSelling)}</span>
            </div>
            <div className="flex justify-between text-slate-400 pt-1 border-t border-slate-800">
              <span>ඇස්තමේන්තු ලාභය:</span>
              <span className="font-bold text-blue-400 font-mono">Rs. {formatLKR(totalProjectedProfit)}</span>
            </div>
          </div>

          {/* Print Button */}
          <button
            id="print-thermal-stock-btn"
            onClick={handlePrint}
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-950 transition-all active:scale-[0.98] cursor-pointer"
          >
            <Printer className="w-5 h-5" />
            <span>XP-80T මගින් මුද්‍රණය (Print)</span>
          </button>

          {/* WhatsApp Share Button */}
          <button
            id="send-whatsapp-stock-btn"
            onClick={handleSendWhatsApp}
            className="w-full bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 font-bold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>WhatsApp වෙත වාර්තාව යවන්න</span>
          </button>

          {/* Copy Text Button */}
          <button
            id="copy-stock-report-btn"
            onClick={handleCopyText}
            className="w-full bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'පිටපත් කරගන්නා ලදී (Copied!)' : 'වාර්තාව පිටපත් කරන්න (Copy)'}</span>
          </button>

          <div className="text-[11px] text-slate-400 bg-slate-950/50 p-3 rounded-xl border border-slate-800/80">
            <p className="font-semibold text-slate-300 mb-1">🖨️ Xprinter XP-80T සහාය:</p>
            <p>80mm තාප කඩදාසි රෝලයට ගැළපෙන පරිදි පැහැදිලි සිංහල අකුරින් තොග වාර්තාව කෙලින්ම මුද්‍රණය වේ.</p>
          </div>
        </div>

        {/* Right Side: Thermal 80mm Stock Report Paper View */}
        <div className="bg-slate-950 p-4 sm:p-6 rounded-2xl border border-slate-800 shadow-2xl flex justify-center w-full lg:w-auto max-h-[85vh] overflow-y-auto">
          <div
            id="thermal-stock-report"
            ref={reportRef}
            className="bg-white text-black p-3.5 font-mono select-none shadow-md w-[72mm] max-w-[72mm] text-[11px]"
            style={{
              fontFamily: "'Courier New', 'Noto Sans Sinhala', monospace",
              lineHeight: 1.2,
              color: '#000000',
              backgroundColor: '#ffffff',
              width: '72mm',
              maxWidth: '72mm',
            }}
          >
            {/* Store Header */}
            <div className="text-center pb-2 border-b border-dashed border-black">
              <div className="font-bold text-base tracking-wider uppercase">
                {storeSettings.storeName}
              </div>
              {storeSettings.storeNameSinhala && (
                <div className="font-bold text-sm mt-0.5">{storeSettings.storeNameSinhala}</div>
              )}
              <div className="text-[10px] mt-0.5">{storeSettings.address}</div>
              <div className="text-[11px] font-semibold tracking-wide">TEL: {storeSettings.displayPhone || storeSettings.phone || '0761402409'}</div>
              <div className="text-xs font-bold mt-1.5 uppercase tracking-wide border-t border-b border-black py-0.5">
                *** තොග වාර්තාව / STOCK REPORT ***
              </div>
            </div>

            {/* Meta Information */}
            <div className="py-2 border-b border-dashed border-black text-[10px] flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>DATE / TIME:</span>
                <span className="font-bold">
                  {dateStr} {timeStr}
                </span>
              </div>
              <div className="flex justify-between">
                <span>REPORT TYPE:</span>
                <span className="font-bold uppercase">
                  {filterType === 'all'
                    ? 'FULL STOCK'
                    : filterType === 'low'
                    ? 'LOW / OUT STOCK'
                    : selectedCategory}
                </span>
              </div>
              <div className="flex justify-between">
                <span>TOTAL SKUs:</span>
                <span className="font-bold">{totalItemsCount} ITEMS</span>
              </div>
            </div>

            {/* Summary Box */}
            <div className="py-1.5 border-b border-black text-[10px] flex flex-col gap-0.5">
              <div className="flex justify-between">
                <span>COST VALUE (ගැනුම්):</span>
                <span>Rs. {formatLKR(totalValuationCost)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>RETAIL VALUE (විකුණුම්):</span>
                <span>Rs. {formatLKR(totalValuationSelling)}</span>
              </div>
              <div className="flex justify-between text-gray-800">
                <span>EST. PROFIT (ලාභය):</span>
                <span>Rs. {formatLKR(totalProjectedProfit)}</span>
              </div>
              {lowStockItems.length > 0 && (
                <div className="flex justify-between font-bold text-black pt-0.5 border-t border-dashed border-black">
                  <span>LOW STOCK ALERTS:</span>
                  <span>{lowStockItems.length} ITEMS ⚠️</span>
                </div>
              )}
            </div>

            {/* Table Header */}
            <div className="py-1.5 border-b border-black text-[10px] font-bold flex justify-between">
              <span className="w-[52%]">ITEM / CODE</span>
              <span className="w-[24%] text-center">QTY (STOCK)</span>
              <span className="w-[24%] text-right">VAL (RS)</span>
            </div>

            {/* Items List */}
            <div className="py-1.5 border-b border-dashed border-black flex flex-col gap-1.5 text-[10px]">
              {displayedItems.length === 0 ? (
                <div className="text-center py-3 italic">තොග භාණ්ඩ හමු නොවීය</div>
              ) : (
                displayedItems.map((item, idx) => {
                  const lineVal = item.stockQuantity * item.sellingPrice;
                  const isLow = item.stockQuantity <= item.minStockAlert;
                  const isOut = item.stockQuantity <= 0;

                  return (
                    <div key={item.id} className="flex flex-col">
                      <div className="flex justify-between items-start">
                        <span className="font-semibold leading-tight text-left pr-1 w-[52%]">
                          {idx + 1}. {item.nameSinhala}
                          <span className="block text-[8px] text-gray-700 font-mono">
                            [{item.barcode}] {isOut ? '❌ OUT' : isLow ? '⚠️ LOW' : ''}
                          </span>
                        </span>
                        <span className="text-center w-[24%] whitespace-nowrap font-bold">
                          {item.stockQuantity} {item.unit}
                          <span className="block text-[8px] text-gray-600 font-normal">
                            @{item.sellingPrice.toFixed(0)}
                          </span>
                        </span>
                        <span className="font-bold text-right w-[24%] whitespace-nowrap">
                          {formatLKR(lineVal)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Total Footer */}
            <div className="py-2 border-b border-black flex flex-col gap-0.5 text-[11px] font-bold">
              <div className="flex justify-between">
                <span>TOTAL STOCK VALUE:</span>
                <span>{storeSettings.currencySymbol} {formatLKR(totalValuationSelling)}</span>
              </div>
            </div>

            {/* Software Footer */}
            <div className="pt-2 text-center flex flex-col items-center gap-0.5 text-[9px]">
              <div className="font-semibold">
                {(storeSettings.storeName || 'OD MART').toUpperCase()}
                {storeSettings.city ? ` • ${storeSettings.city.toUpperCase()}` : ''}
              </div>
              <div className="font-bold uppercase tracking-wider text-gray-800">
                SOFTWARE BY OD MART • 0761402409
              </div>
              <div className="text-[8px] text-gray-500 tracking-widest">
                * * * * * * * * * * * * * * * * * * *
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
