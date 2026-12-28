import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Item, ItemCategory, ItemUnit, StoreSettings } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { generateNextBarcode, getActiveStorePhone, saveItems, saveStoreSettings } from '../utils/storage';
import { syncWithServer, saveItemInstantly, toggleStoreOnlineStoreOnServer } from '../utils/syncService';
import { BarcodePreviewCard } from './BarcodePreviewCard';
import JsBarcode from 'jsbarcode';
import {
  Tag,
  Printer,
  Copy,
  Check,
  FileText,
  Search,
  PlusCircle,
  Sparkles,
  RefreshCw,
  X,
  CheckCircle2,
  Package,
  ArrowLeft,
  ShoppingBag,
} from 'lucide-react';

interface BarcodeGeneratorProps {
  items: Item[];
  storeName: string;
  storeSettings?: StoreSettings;
  activeStorePhone?: string;
  onUpdateStoreSettings?: (updated: StoreSettings) => void;
  onAddItem?: (newItem: Item) => void;
  onUpdateItem?: (updatedItem: Item) => void;
  onBackToPos?: () => void;
  backLabel?: string;
}

export const BarcodeGenerator: React.FC<BarcodeGeneratorProps> = ({
  items,
  storeName,
  storeSettings,
  activeStorePhone,
  onUpdateStoreSettings,
  onAddItem,
  onUpdateItem,
  onBackToPos,
  backLabel,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState<string>(items[0]?.id || '');
  const [paperFormat, setPaperFormat] = useState<'80mm' | 'sheet'>('80mm');
  const [printCopies, setPrintCopies] = useState<number>(4);
  const [customBarcode, setCustomBarcode] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [barcodeDataUrl, setBarcodeDataUrl] = useState<string>('');
  const [isAddingNewItem, setIsAddingNewItem] = useState<boolean>(false);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string>('');

  // New Item Auto-Barcode form state
  const [newItemNameSinhala, setNewItemNameSinhala] = useState<string>('');
  const [newItemCategory, setNewItemCategory] = useState<ItemCategory>('Groceries & Other');
  const [newItemBarcode, setNewItemBarcode] = useState<string>(() => generateNextBarcode(items));
  const [newItemSellingPrice, setNewItemSellingPrice] = useState<number>(0);
  const [newItemWholesalePrice, setNewItemWholesalePrice] = useState<number>(0);
  const [newItemNetWeight, setNewItemNetWeight] = useState<string>('');
  const [newItemUnit, setNewItemUnit] = useState<ItemUnit>('pcs');
  const [newItemOnlineAvailable, setNewItemOnlineAvailable] = useState<boolean>(true);
  const [alsoEnableStoreForOnline, setAlsoEnableStoreForOnline] = useState<boolean>(
    () => storeSettings?.enableOnlineStore === false
  );

  const barcodeSvgRef = useRef<SVGSVGElement>(null);

  // Filtered items based on search query
  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.nameSinhala.toLowerCase().includes(q) ||
        i.nameEnglish.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        (i.itemNumber && String(i.itemNumber).includes(q)) ||
        i.category.toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  // Selected item
  const selectedItem = useMemo(() => {
    return items.find((i) => i.id === selectedItemId) || filteredItems[0] || items[0];
  }, [items, selectedItemId, filteredItems]);

  // Barcode string to render
  const barcodeString = useMemo(() => {
    if (customBarcode.trim()) return customBarcode.trim();
    if (selectedItem && selectedItem.barcode) return selectedItem.barcode.trim();
    return '';
  }, [customBarcode, selectedItem]);

  // Re-generate auto-barcode when opening new item modal or button clicked
  const handleRegenerateAutoBarcode = () => {
    const nextCode = generateNextBarcode(items);
    setNewItemBarcode(nextCode);
  };

  // Assign auto barcode to current selected item if it doesn't have one
  const handleAssignAutoBarcodeToCurrent = () => {
    if (!selectedItem) return;
    const nextCode = generateNextBarcode(items);
    const updated: Item = {
      ...selectedItem,
      barcode: nextCode,
      updatedAt: new Date().toISOString(),
    };
    if (onUpdateItem) {
      onUpdateItem(updated);
    } else {
      const targetPhone = activeStorePhone || getActiveStorePhone();
      const updatedList = items.map((i) => (i.id === updated.id ? { ...updated, storePhone: targetPhone } : i));
      saveItems(updatedList, targetPhone);
      saveItemInstantly({ ...updated, storePhone: targetPhone }, targetPhone).catch(() => {});
      syncWithServer(targetPhone).catch(() => {});
    }
    setCustomBarcode('');
    setActionSuccessMessage(`භාණ්ඩයට නව Barcode අංකය [${nextCode}] සාර්ථකව ඇතුළත් විය!`);
    setTimeout(() => setActionSuccessMessage(''), 4000);
  };

  // Save new item with auto barcode
  const handleSaveNewItemWithBarcode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemNameSinhala.trim()) {
      alert('කරුණාකර භාණ්ඩයේ නම ඇතුළත් කරන්න.');
      return;
    }
    const finalBarcode = (newItemBarcode.trim() || generateNextBarcode(items)).replace(/\D/g, '');
    if (!finalBarcode || finalBarcode.length === 0) {
      alert('❌ කරුණාකර බාර්කෝඩ් අංකය ඇතුළත් කරන්න (ඉලක්කම් පමණක් භාවිත කරන්න).');
      return;
    }

    const newItem: Item = {
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      barcode: finalBarcode,
      nameSinhala: newItemNameSinhala.trim(),
      nameEnglish: newItemNameSinhala.trim(),
      netWeightVolume: newItemNetWeight.trim() || undefined,
      category: newItemCategory,
      unit: newItemUnit,
      isWeighed: newItemUnit === 'kg' || newItemUnit === 'g',
      buyingPrice: 0,
      sellingPrice: Number(newItemSellingPrice) || 0,
      wholesalePrice: Number(newItemWholesalePrice) > 0 ? Number(newItemWholesalePrice) : undefined,
      stockQuantity: 100,
      minStockAlert: 10,
      onlineAvailable: newItemOnlineAvailable,
      updatedAt: new Date().toISOString(),
    };

    const targetPhone = activeStorePhone || getActiveStorePhone();
    const shouldEnableStore = alsoEnableStoreForOnline && storeSettings && storeSettings.enableOnlineStore === false;
    const updatedList = [newItem, ...items];

    if (shouldEnableStore && storeSettings) {
      const nextSettings: StoreSettings = {
        ...storeSettings,
        enableOnlineStore: true,
        onlineStoreUpdatedAt: new Date().toISOString(),
      };
      saveStoreSettings(nextSettings, targetPhone);
      onUpdateStoreSettings?.(nextSettings);
      toggleStoreOnlineStoreOnServer(true, targetPhone, nextSettings, updatedList).catch(() => {});
    }

    if (onAddItem) {
      onAddItem(newItem);
    } else {
      saveItems(updatedList, targetPhone);
      saveItemInstantly(newItem, targetPhone).catch(() => {});
      syncWithServer(targetPhone).catch(() => {});
    }

    setSelectedItemId(newItem.id);
    setCustomBarcode(newItem.barcode);
    setIsAddingNewItem(false);
    setNewItemNameSinhala('');
    setNewItemSellingPrice(0);
    setNewItemWholesalePrice(0);
    setNewItemNetWeight('');
    setNewItemOnlineAvailable(true);
    setAlsoEnableStoreForOnline(storeSettings?.enableOnlineStore === false);
    setActionSuccessMessage(
      shouldEnableStore
        ? `නව භාණ්ඩය "${newItem.nameSinhala}" [Barcode: ${newItem.barcode}] එක් කර Online Store වෙතද සක්‍රීය කෙරිණි!`
        : `නව භාණ්ඩය "${newItem.nameSinhala}" [Barcode: ${newItem.barcode}] සාර්ථකව එක්විය!`
    );
    setTimeout(() => setActionSuccessMessage(''), 4000);
  };

  useEffect(() => {
    if (!barcodeString) return;

    if (barcodeSvgRef.current) {
      try {
        JsBarcode(barcodeSvgRef.current, barcodeString, {
          format: 'CODE128',
          width: 2.2,
          height: 55,
          displayValue: true,
          font: 'monospace',
          fontSize: 14,
          margin: 6,
          background: '#ffffff',
          lineColor: '#000000',
        });
      } catch (err) {
        console.error('Error rendering barcode:', err);
      }
    }

    try {
      const canvas = document.createElement('canvas');
      JsBarcode(canvas, barcodeString, {
        format: 'CODE128',
        width: 2.4,
        height: 60,
        displayValue: true,
        font: 'monospace',
        fontSize: 14,
        margin: 4,
        background: '#ffffff',
        lineColor: '#000000',
      });
      setBarcodeDataUrl(canvas.toDataURL('image/png'));
    } catch (err) {
      console.error('Error rendering barcode canvas:', err);
    }
  }, [barcodeString, selectedItem]);

  const handlePrintLabels = () => {
    let styleEl = document.getElementById('pos-barcode-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'pos-barcode-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.innerHTML =
      paperFormat === '80mm'
        ? `@page { size: 80mm auto; margin: 0mm !important; }`
        : `@page { size: auto; margin: 5mm !important; }`;

    setTimeout(() => {
      window.print();
    }, 100);
  };

  const handleCopyCode = () => {
    if (barcodeString) {
      navigator.clipboard.writeText(barcodeString);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="p-3 sm:p-5 max-w-[1400px] mx-auto flex flex-col gap-5">
      {onBackToPos && (
        <div className="no-print flex items-center justify-between gap-2">
          <button
            type="button"
            id="barcode-back-to-pos-btn"
            onClick={onBackToPos}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-extrabold border border-emerald-400/70 shadow-md transition-all cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{backLabel || 'ආපසු POS වෙත (Back to POS)'}</span>
          </button>
        </div>
      )}
      {/* Alert / Success Toast */}
      {actionSuccessMessage && (
        <div className="bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 px-4 py-2.5 rounded-xl flex items-center gap-2 shadow-lg animate-fade-in text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{actionSuccessMessage}</span>
        </div>
      )}

      {/* Main Grid */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Configuration Panel */}
        <div className="w-full lg:w-96 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col gap-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <Tag className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-100 text-base">බාර්කෝඩ් ලේබල් ජනකය</h3>
                <p className="text-xs text-slate-400">Barcode Sticker Generator</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                handleRegenerateAutoBarcode();
                setIsAddingNewItem(true);
              }}
              className="text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1.5 rounded-lg flex items-center gap-1 shadow-sm cursor-pointer transition-colors"
              title="බාර්කෝඩ් නැති අලුත් භාණ්ඩයකට ස්වයංක්‍රීයව Barcode එකක් සාදන්න"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>+ අලුත් භාණ්ඩය</span>
            </button>
          </div>

          {/* 1. Item Search Box */}
          <div>
            <label className="text-xs text-slate-300 font-semibold flex items-center justify-between mb-1.5">
              <span>🔍 භාණ්ඩය සොයන්න (Search Item):</span>
              {searchQuery && (
                <span className="text-[11px] text-emerald-400 font-mono">
                  {filteredItems.length} ක් හමුවිය
                </span>
              )}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="නම, බාර්කෝඩ් හෝ අංකය ලියන්න..."
                className="w-full bg-slate-950 text-slate-100 text-xs pl-9 pr-8 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500 placeholder:text-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Quick search suggestions if user typed a query */}
            {searchQuery && filteredItems.length > 0 && (
              <div className="mt-1.5 max-h-40 overflow-y-auto bg-slate-950 border border-slate-700 rounded-xl p-1 flex flex-col gap-1 shadow-xl">
                {filteredItems.slice(0, 10).map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => {
                      setSelectedItemId(i.id);
                      setCustomBarcode('');
                      setSearchQuery('');
                    }}
                    className={`text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                      i.id === selectedItemId
                        ? 'bg-emerald-600 text-white font-bold'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <div className="truncate max-w-[200px]">
                      <span className="font-semibold">{i.nameSinhala}</span>
                      <span className="text-[10px] opacity-75 ml-1">({i.barcode || 'No barcode'})</span>
                    </div>
                    <span className="font-mono text-[11px] text-emerald-400 font-bold shrink-0">
                      Rs. {formatLKR(i.sellingPrice)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Product Selector Dropdown */}
          <div>
            <label className="text-xs text-slate-300 font-semibold">තෝරාගත් භාණ්ඩය (Selected Item):</label>
            <select
              value={selectedItemId}
              onChange={(e) => {
                setSelectedItemId(e.target.value);
                setCustomBarcode('');
              }}
              className="w-full mt-1.5 bg-slate-950 text-slate-100 text-xs px-3 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:border-emerald-500"
            >
              {filteredItems.map((i) => (
                <option key={i.id} value={i.id}>
                  [{i.barcode || 'No barcode'}] {i.nameSinhala} - {i.nameEnglish} (Rs. {i.sellingPrice})
                </option>
              ))}
            </select>
          </div>

          {/* If selected item has no barcode, offer 1-click Auto Barcode */}
          {selectedItem && !selectedItem.barcode && (
            <div className="p-3 bg-amber-950/40 border border-amber-500/40 rounded-xl flex flex-col gap-2">
              <div className="text-xs text-amber-300 font-semibold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>මෙම භාණ්ඩයට Barcode එකක් නොමැත!</span>
              </div>
              <button
                type="button"
                onClick={handleAssignAutoBarcodeToCurrent}
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>⚡ නව Barcode එකක් Auto යොදන්න</span>
              </button>
            </div>
          )}

          {/* Paper / Printer Format Selection */}
          <div>
            <label className="text-xs text-slate-300 font-semibold">මුද්‍රණ ආකෘතිය (Printer Type):</label>
            <div className="grid grid-cols-2 gap-2 mt-1.5">
              <button
                type="button"
                onClick={() => setPaperFormat('80mm')}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  paperFormat === '80mm'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                    : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                }`}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>80mm Thermal / Roll</span>
              </button>
              <button
                type="button"
                onClick={() => setPaperFormat('sheet')}
                className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  paperFormat === 'sheet'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950'
                    : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Sheet / A4 පිටුව</span>
              </button>
            </div>
          </div>

          {/* Generated / Active Barcode Display */}
          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wider">බාර්කෝඩ් අංකය (Barcode Code):</div>
              <div className="font-mono text-base font-bold text-emerald-400">
                {barcodeString || '(Barcode එකක් නැත)'}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyCode}
                disabled={!barcodeString}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 text-xs rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                title="බාර්කෝඩ් අංකය පිටපත් කරන්න"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Print Copies */}
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">මුද්‍රණය කරන පිටපත් ගණන:</span>
            <input
              type="number"
              min="1"
              max="100"
              value={printCopies}
              onChange={(e) => setPrintCopies(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="w-16 bg-slate-950 text-slate-100 text-xs text-center py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500 font-bold"
            />
          </div>

          {/* Print Button */}
          <button
            id="print-barcode-stickers-btn"
            type="button"
            onClick={handlePrintLabels}
            disabled={!barcodeString}
            className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-950 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>ලේබල් මුද්‍රණය කරන්න ({paperFormat === '80mm' ? '80mm Roll' : 'A4 Sheet'})</span>
          </button>
        </div>

        {/* Right Preview Grid */}
        <div className="no-print flex-1 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col gap-4 w-full">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div>
              <h3 className="font-bold text-slate-100 text-base">ලේබල් පෙරදසුන (Sticker Preview)</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                ආකෘතිය: {paperFormat === '80mm' ? '80mm Thermal Paper Roll' : 'A4 Sticker Sheet'} • සම්මත තීරු කේතය (Standard Barcode)
              </p>
            </div>
            <button
              type="button"
              onClick={handlePrintLabels}
              disabled={!barcodeString}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print ({printCopies})</span>
            </button>
          </div>

          {/* Single Sticker Big Preview */}
          <div className="flex justify-center p-6 bg-slate-950 rounded-2xl border border-slate-800">
            <div className="bg-white text-black p-4 rounded-xl shadow-xl w-72 flex flex-col items-center border border-gray-300">
              <div className="text-center font-bold text-xs uppercase tracking-wider text-gray-800">
                {storeName}
              </div>
              <div className="text-center font-bold text-sm text-gray-950 mt-1">
                {selectedItem?.nameSinhala || 'භාණ්ඩයේ නම'}
              </div>
              <div className="text-center text-[10px] text-gray-600 font-medium truncate max-w-[240px]">
                {selectedItem?.nameEnglish}
              </div>
              {selectedItem?.netWeightVolume && (
                <div className="mt-1 bg-emerald-50 text-emerald-800 text-[11px] font-bold px-2 py-0.5 rounded-md border border-emerald-300">
                  බර / පරිමාව: {selectedItem.netWeightVolume}
                </div>
              )}

              {/* Barcode Render SVG */}
              <div className="my-2 flex justify-center w-full min-h-[60px] items-center">
                {barcodeString ? (
                  <svg ref={barcodeSvgRef} className="max-w-full h-auto"></svg>
                ) : (
                  <div className="text-xs text-amber-700 font-semibold py-2">
                    Barcode අංකයක් නොමැත
                  </div>
                )}
              </div>

              {/* Price & Unit Footer */}
              <div className="w-full pt-1.5 border-t border-dashed border-gray-400 flex justify-between items-end text-xs">
                <div>
                  <div className="text-[9px] text-gray-600">
                    ඒකකය: {selectedItem?.unit || 'unit'}
                  </div>
                  <div className="text-[9px] text-gray-600">
                    මිල: Rs. {formatLKR(selectedItem?.sellingPrice || 0)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[9px] text-gray-600">මිල:</div>
                  <div className="font-bold text-sm text-emerald-700">
                    Rs. {formatLKR(selectedItem?.sellingPrice || 0)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Multiple Printable Preview */}
          <div className="pt-3 border-t border-slate-800">
            <h4 className="text-xs font-semibold text-slate-300 mb-3">
              මුද්‍රණය වන පිටපත් ({printCopies}):
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-3 max-h-72 overflow-y-auto p-2 bg-slate-950 rounded-xl">
              {Array.from({ length: printCopies }).map((_, i) => (
                <div
                  key={i}
                  className="bg-white text-black p-2 rounded-lg text-center flex flex-col items-center justify-between border border-gray-300 text-[10px]"
                >
                  <div className="font-bold text-[11px] truncate w-full">
                    {selectedItem?.nameSinhala}
                  </div>
                  {barcodeDataUrl ? (
                    <img src={barcodeDataUrl} alt="barcode" className="w-full h-auto my-1 object-contain" />
                  ) : (
                    <div className="font-mono font-bold text-xs my-1 bg-gray-100 px-1 py-0.5 rounded w-full">
                      {barcodeString}
                    </div>
                  )}
                  <div className="font-bold text-emerald-800">
                    Rs. {formatLKR(selectedItem?.sellingPrice || 0)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Modal: New Item with Auto-Generated Barcode */}
      {isAddingNewItem && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 w-full max-w-md shadow-2xl flex flex-col gap-4 animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm">නව භාණ්ඩයකට Auto Barcode සකසන්න</h3>
                  <p className="text-[11px] text-slate-400">Add Item & Auto Generate Barcode</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddingNewItem(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewItemWithBarcode} className="flex flex-col gap-3">
              {/* Auto Generated Barcode Notice */}
              <div className="bg-slate-950 p-3 rounded-xl border border-emerald-500/30 flex items-center justify-between">
                <div>
                  <div className="text-emerald-400 font-bold text-xs flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Auto Barcode අංකය:</span>
                  </div>
                  <div className="text-emerald-300 font-mono font-bold text-base mt-0.5">
                    {newItemBarcode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRegenerateAutoBarcode}
                  className="text-[11px] text-slate-300 hover:text-emerald-300 bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer font-medium"
                  title="වෙනත් අලුත් අංකයක් ගන්න"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>නව අංකයක්</span>
                </button>
              </div>

              {/* 1. Item Name (භාණ්ඩයේ නම) */}
              <div>
                <label className="text-xs text-slate-300 font-semibold">භාණ්ඩයේ නම: *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newItemNameSinhala}
                  onChange={(e) => setNewItemNameSinhala(e.target.value)}
                  placeholder="උදා: සෝයා මීට් / පරිප්පු / පොල්තෙල්"
                  className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-3 py-2.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* 2. Category (කාණ්ඩය) */}
              <div>
                <label className="text-xs text-slate-300 font-semibold">කාණ්ඩය (Category): *</label>
                <select
                  value={newItemCategory}
                  onChange={(e) => setNewItemCategory(e.target.value as ItemCategory)}
                  className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-3 py-2.5 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                >
                  <option value="Groceries & Other">සිල්ලර හා වෙනත් (Groceries & Other)</option>
                  <option value="Rice & Grains">සහල් සහ ධාන්‍ය (Rice & Grains)</option>
                  <option value="Provisions & Dhal">පරිප්පු සහ වියළි ආහාර (Provisions & Dhal)</option>
                  <option value="Spices & Curry">කුළුබඩු සහ තුනපහ (Spices & Curry)</option>
                  <option value="Meat & Poultry">මස් සහ කුකුළු මස් (Meat & Poultry)</option>
                  <option value="Dry Fish & Sea">කරවල සහ මුහුදු ආහාර (Dry Fish & Sea)</option>
                  <option value="Snacks & Nuts">සුලු කෑම (Snacks & Nuts)</option>
                </select>
              </div>

              {/* 3. Retail Selling Price, Wholesale Price, and Weight / Volume */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs text-slate-300 font-semibold">සිල්ලර මිල (Retail Rs.):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newItemSellingPrice || ''}
                    onChange={(e) => setNewItemSellingPrice(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    className="w-full mt-1 bg-slate-950 text-emerald-400 font-mono font-bold text-xs px-3 py-2 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300 font-semibold">තොග මිල (Wholesale Rs.):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newItemWholesalePrice || ''}
                    onChange={(e) => setNewItemWholesalePrice(parseFloat(e.target.value) || 0)}
                    placeholder="විකල්ප (Optional)"
                    className="w-full mt-1 bg-slate-950 text-amber-300 font-mono font-bold text-xs px-3 py-2 rounded-lg border border-slate-700 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300 font-semibold">බර / පරිමාව (Net Wt):</label>
                  <input
                    type="text"
                    value={newItemNetWeight}
                    onChange={(e) => setNewItemNetWeight(e.target.value)}
                    placeholder="උදා: 400g / 1kg"
                    className="w-full mt-1 bg-slate-950 text-slate-100 text-xs px-3 py-2 rounded-lg border border-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Barcode Live Preview Card Before Adding to Stock */}
              <BarcodePreviewCard
                barcode={newItemBarcode}
                nameSinhala={newItemNameSinhala || 'නව භාණ්ඩය'}
                sellingPrice={newItemSellingPrice}
                netWeightVolume={newItemNetWeight}
                storeName={storeName}
                showPrintButton={true}
              />

              {/* Online Store Control */}
              <div className="bg-sky-950/30 border border-sky-500/40 rounded-xl p-2.5 flex flex-col gap-1.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-sky-200">
                    <ShoppingBag className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Online Store හි පළ කරන්න</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={newItemOnlineAvailable}
                    onChange={(e) => setNewItemOnlineAvailable(e.target.checked)}
                    className="w-4 h-4 accent-sky-500 cursor-pointer"
                  />
                </label>
                {storeSettings && storeSettings.enableOnlineStore === false && (
                  <label className="flex items-start gap-2 pt-1.5 border-t border-sky-800/40 cursor-pointer select-none text-[11px] text-amber-200">
                    <input
                      type="checkbox"
                      checked={alsoEnableStoreForOnline}
                      onChange={(e) => setAlsoEnableStoreForOnline(e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-emerald-500 cursor-pointer shrink-0"
                    />
                    <span>මෙම ආයතනයද Online Store වෙත සක්‍රීය කරන්න</span>
                  </label>
                )}
              </div>

              {/* Actions */}
              <div className="flex gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddingNewItem(false)}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold py-2.5 rounded-xl cursor-pointer"
                >
                  අවලංගු කරන්න
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-950 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>තොගයට එක් කර Barcode සාදන්න</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dedicated PRINT CONTAINER: Visible during @media print */}
      <div id="barcode-print-container">
        {Array.from({ length: printCopies }).map((_, idx) => (
          <div
            key={idx}
            className="barcode-printable-label"
            style={{
              width: paperFormat === '80mm' ? '72mm' : '68mm',
              margin: '0 auto 6mm auto',
              padding: '2mm 1mm',
              pageBreakInside: 'avoid',
              breakInside: 'avoid',
              borderBottom: '1px dashed #000000',
              textAlign: 'center',
              background: '#ffffff',
              color: '#000000',
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>
              {storeName}
            </div>
            <div style={{ fontSize: '13px', fontWeight: 'bold', marginTop: '1mm', lineHeight: '1.2' }}>
              {selectedItem?.nameSinhala || 'භාණ්ඩයේ නම'}
            </div>
            <div style={{ fontSize: '10px', color: '#111', marginBottom: '1mm' }}>
              {selectedItem?.nameEnglish}
            </div>
            {selectedItem?.netWeightVolume && (
              <div style={{ fontSize: '11px', fontWeight: 'bold', margin: '0.8mm 0', color: '#000' }}>
                බර / පරිමාව: {selectedItem.netWeightVolume}
              </div>
            )}

            {barcodeDataUrl ? (
              <div style={{ display: 'flex', justifyContent: 'center', margin: '1mm 0' }}>
                <img
                  src={barcodeDataUrl}
                  alt={barcodeString}
                  style={{ width: '64mm', maxHeight: '28mm', objectFit: 'contain' }}
                />
              </div>
            ) : (
              <div style={{ fontFamily: 'monospace', fontWeight: 'bold', fontSize: '13px', margin: '2mm 0' }}>
                {barcodeString}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                borderTop: '1px solid #000',
                paddingTop: '1.5mm',
                marginTop: '1mm',
                fontSize: '11px',
              }}
            >
              <div style={{ textAlign: 'left' }}>
                <div>ඒකකය: {selectedItem?.unit || 'unit'}</div>
                <div style={{ fontSize: '10px' }}>මිල: Rs. {formatLKR(selectedItem?.sellingPrice || 0)}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '9px' }}>මුළු මුදල</div>
                <div style={{ fontSize: '14px', fontWeight: '900' }}>
                  Rs. {formatLKR(selectedItem?.sellingPrice || 0)}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
