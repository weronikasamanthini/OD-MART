import React, { useState } from 'react';
import { Item, ItemBatch } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { calculateMaxDiscountPercent, getBatchDisplayName, normalizeItemBatches } from '../utils/batchPricing';
import {
  Boxes,
  Plus,
  Trash2,
  Save,
  X,
  AlertCircle,
  CheckCircle2,
  Layers,
  Sparkles,
  Percent,
  TrendingUp,
  Info,
  ShoppingBag,
} from 'lucide-react';

export interface BatchManagementModalProps {
  item: Item;
  initialTab?: 'old' | 'new';
  enableOnlineStore?: boolean;
  onSave: (updatedItem: Item, enableStoreOnlineToo?: boolean) => void;
  onClose: () => void;
}

interface EditableBatchState {
  id: string;
  batchName: string;
  buyingPrice: number | '';
  sellingPrice: number | '';
  wholesalePrice: number | '';
  quantity: number | '';
  freeQuantity: number | '';
  maxDiscountPercent: number | '';
}

export const BatchManagementModal: React.FC<BatchManagementModalProps> = ({
  item,
  initialTab = 'old',
  enableOnlineStore = true,
  onSave,
  onClose,
}) => {
  const [onlineAvailable, setOnlineAvailable] = useState<boolean>(item.onlineAvailable !== false);
  // Normalize existing batches
  const initialBatches = normalizeItemBatches(item);

  // Separate into Old Stock (Index 0) and New Stocks (Index 1..N)
  const [oldBatch, setOldBatch] = useState<EditableBatchState>(() => {
    const b0 = initialBatches[0];
    return {
      id: b0?.id || 'batch-old-' + item.id,
      batchName: 'පැරණි තොගය',
      buyingPrice: b0?.buyingPrice !== undefined ? b0.buyingPrice : item.buyingPrice,
      sellingPrice: b0?.sellingPrice !== undefined ? b0.sellingPrice : item.sellingPrice,
      wholesalePrice: b0?.wholesalePrice !== undefined && b0.wholesalePrice > 0 ? b0.wholesalePrice : (item.wholesalePrice || ''),
      quantity: b0?.quantity !== undefined ? b0.quantity : Math.max(0, (item.stockQuantity || 0) - (item.freeQuantity || 0)),
      freeQuantity: b0?.freeQuantity !== undefined ? b0.freeQuantity : (item.freeQuantity || 0),
      maxDiscountPercent: b0?.maxDiscountPercent !== undefined ? b0.maxDiscountPercent : (item.maxDiscountPercent || ''),
    };
  });

  const [newBatches, setNewBatches] = useState<EditableBatchState[]>(() => {
    if (initialBatches.length > 1) {
      return initialBatches.slice(1).map((b, idx) => ({
        id: b.id || `batch-new-${idx + 1}-${Date.now()}`,
        batchName: getBatchDisplayName(idx + 1),
        buyingPrice: b.buyingPrice !== undefined ? b.buyingPrice : '',
        sellingPrice: b.sellingPrice !== undefined ? b.sellingPrice : '',
        wholesalePrice: b.wholesalePrice !== undefined && b.wholesalePrice > 0 ? b.wholesalePrice : '',
        quantity: b.quantity !== undefined ? b.quantity : '',
        freeQuantity: b.freeQuantity !== undefined ? b.freeQuantity : 0,
        maxDiscountPercent: b.maxDiscountPercent !== undefined ? b.maxDiscountPercent : '',
      }));
    }
    // If opened directly to 'new' tab and no new batches exist yet, automatically initialize Batch 01
    if (initialTab === 'new') {
      return [
        {
          id: `batch-new-1-${Date.now()}`,
          batchName: 'අලුත් මිල 01',
          buyingPrice: item.buyingPrice || '',
          sellingPrice: item.sellingPrice || '',
          wholesalePrice: item.wholesalePrice || '',
          quantity: '',
          freeQuantity: 0,
          maxDiscountPercent: item.maxDiscountPercent || '',
        },
      ];
    }
    return [];
  });

  // Top Tabs: 'old' (පැරණි මිල) vs 'new' (අලුත් මිල)
  const [primaryTab, setPrimaryTab] = useState<'old' | 'new'>(initialTab);
  // Sub tab for new batches (01, 02, 03...)
  const [activeNewBatchIdx, setActiveNewBatchIdx] = useState<number>(0);

  const [discountAlertMessage, setDiscountAlertMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [successMessage, setSuccessMessage] = useState<string>('');

  // Handle updating old batch fields with 50% profit discount cap
  const handleUpdateOldBatch = (field: keyof EditableBatchState, value: any) => {
    setOldBatch((prev) => {
      const next = { ...prev, [field]: value };

      if (field === 'maxDiscountPercent') {
        const sell = Number(next.sellingPrice) || 0;
        const buy = Number(next.buyingPrice) || 0;
        const maxAllowed = calculateMaxDiscountPercent(sell, buy);
        const enteredVal = Number(value) || 0;

        if (enteredVal > maxAllowed) {
          next.maxDiscountPercent = maxAllowed;
          setDiscountAlertMessage(
            `⚠️ වට්ටම ලාභයෙන් 50% කට වඩා ඇතුළත් කළ නොහැක! (උපරිම අවසර ලත් වට්ටම: ${maxAllowed}%)`
          );
        } else {
          setDiscountAlertMessage('');
        }
      }

      if (field === 'sellingPrice' || field === 'buyingPrice') {
        const sell = Number(field === 'sellingPrice' ? value : next.sellingPrice) || 0;
        const buy = Number(field === 'buyingPrice' ? value : next.buyingPrice) || 0;
        const maxAllowed = calculateMaxDiscountPercent(sell, buy);
        const curDisc = Number(next.maxDiscountPercent) || 0;
        if (curDisc > maxAllowed) {
          next.maxDiscountPercent = maxAllowed;
        }
      }

      return next;
    });
  };

  // Handle updating active new batch fields with 50% profit discount cap
  const handleUpdateNewBatch = (index: number, field: keyof EditableBatchState, value: any) => {
    setNewBatches((prev) => {
      return prev.map((b, idx) => {
        if (idx !== index) return b;
        const next = { ...b, [field]: value };

        if (field === 'maxDiscountPercent') {
          const sell = Number(next.sellingPrice) || 0;
          const buy = Number(next.buyingPrice) || 0;
          const maxAllowed = calculateMaxDiscountPercent(sell, buy);
          const enteredVal = Number(value) || 0;

          if (enteredVal > maxAllowed) {
            next.maxDiscountPercent = maxAllowed;
            setDiscountAlertMessage(
              `⚠️ වට්ටම ලාභයෙන් 50% කට වඩා ඇතුළත් කළ නොහැක! (උපරිම අවසර ලත් වට්ටම: ${maxAllowed}%)`
            );
          } else {
            setDiscountAlertMessage('');
          }
        }

        if (field === 'sellingPrice' || field === 'buyingPrice') {
          const sell = Number(field === 'sellingPrice' ? value : next.sellingPrice) || 0;
          const buy = Number(field === 'buyingPrice' ? value : next.buyingPrice) || 0;
          const maxAllowed = calculateMaxDiscountPercent(sell, buy);
          const curDisc = Number(next.maxDiscountPercent) || 0;
          if (curDisc > maxAllowed) {
            next.maxDiscountPercent = maxAllowed;
          }
        }

        return next;
      });
    });
  };

  // Add another new batch (01, 02, 03...)
  const handleAddNewBatch = () => {
    setErrorMessage('');
    const nextIndex = newBatches.length + 1;
    const nextBatchName = getBatchDisplayName(nextIndex);

    const prevBatch = newBatches.length > 0 ? newBatches[newBatches.length - 1] : oldBatch;

    const newBatchObj: EditableBatchState = {
      id: 'batch-new-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      batchName: nextBatchName,
      buyingPrice: prevBatch.buyingPrice !== '' ? prevBatch.buyingPrice : '',
      sellingPrice: prevBatch.sellingPrice !== '' ? prevBatch.sellingPrice : '',
      wholesalePrice: prevBatch.wholesalePrice !== '' ? prevBatch.wholesalePrice : '',
      quantity: '',
      freeQuantity: 0,
      maxDiscountPercent: prevBatch.maxDiscountPercent !== '' ? prevBatch.maxDiscountPercent : '',
    };

    setNewBatches((prev) => [...prev, newBatchObj]);
    setActiveNewBatchIdx(newBatches.length);
    setPrimaryTab('new');
    setSuccessMessage(`✅ "${nextBatchName}" අලුතින් එක්විය. කරුණාකර තොරතුරු ඇතුළත් කරන්න.`);
    setTimeout(() => setSuccessMessage(''), 3000);
  };

  // Remove a specific new batch
  const handleRemoveNewBatch = (index: number) => {
    const target = newBatches[index];
    if (Number(target.quantity) > 0 || Number(target.freeQuantity) > 0) {
      const confirm = window.confirm(
        `මෙම "${target.batchName}" කාණ්ඩයේ තවමත් තොග පවතී. ඔබට මෙය ඉවත් කිරීමට අවශ්‍ය බව සහතිකද?`
      );
      if (!confirm) return;
    }

    setNewBatches((prev) => {
      const filtered = prev.filter((_, idx) => idx !== index);
      // Re-index names to 01, 02, 03
      return filtered.map((b, idx) => ({
        ...b,
        batchName: getBatchDisplayName(idx + 1),
      }));
    });

    if (activeNewBatchIdx >= index && activeNewBatchIdx > 0) {
      setActiveNewBatchIdx(activeNewBatchIdx - 1);
    }
  };

  // Calculations for display
  const oldPaidQty = Number(oldBatch.quantity) || 0;
  const oldFreeQty = Number(oldBatch.freeQuantity) || 0;
  const oldTotalQty = Math.round((oldPaidQty + oldFreeQty) * 100) / 100;

  const newTotalQty = Math.round(
    newBatches.reduce(
      (sum, b) => sum + (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0),
      0
    ) * 100
  ) / 100;

  const grandTotalStock = Math.round((oldTotalQty + newTotalQty) * 100) / 100;
  const grandTotalFree = Math.round(
    (oldFreeQty +
      newBatches.reduce((sum, b) => sum + (Number(b.freeQuantity) || 0), 0)) *
      100
  ) / 100;

  // Save all changes
  const handleSaveAll = (enableStoreOnlineToo = false) => {
    setErrorMessage('');

    const oldSell = Number(oldBatch.sellingPrice) || 0;
    if (oldSell <= 0) {
      setErrorMessage('පැරණි මිල සඳහා වලංගු විකුණුම් මිලක් (Retail Selling Price) ඇතුළත් කළ යුතුය.');
      setPrimaryTab('old');
      return;
    }

    // Prepare Old Batch
    const finalOldBatch: ItemBatch = {
      id: oldBatch.id,
      batchName: 'පැරණි තොගය',
      createdAt: item.updatedAt || new Date().toISOString(),
      buyingPrice: Number(oldBatch.buyingPrice) || 0,
      sellingPrice: oldSell,
      wholesalePrice: oldBatch.wholesalePrice !== '' && Number(oldBatch.wholesalePrice) > 0 ? Number(oldBatch.wholesalePrice) : undefined,
      quantity: oldPaidQty,
      freeQuantity: oldFreeQty,
      maxDiscountPercent: oldBatch.maxDiscountPercent !== '' ? Number(oldBatch.maxDiscountPercent) : undefined,
    };

    // Prepare New Batches
    const finalNewBatches: ItemBatch[] = [];
    for (let i = 0; i < newBatches.length; i++) {
      const nb = newBatches[i];
      const nbSell = Number(nb.sellingPrice) || 0;
      if (nbSell <= 0) {
        setErrorMessage(`"${nb.batchName}" සඳහා වලංගු විකුණුම් මිලක් ඇතුළත් කරන්න.`);
        setPrimaryTab('new');
        setActiveNewBatchIdx(i);
        return;
      }

      finalNewBatches.push({
        id: nb.id,
        batchName: getBatchDisplayName(i + 1),
        createdAt: new Date().toISOString(),
        buyingPrice: Number(nb.buyingPrice) || 0,
        sellingPrice: nbSell,
        wholesalePrice: nb.wholesalePrice !== '' && Number(nb.wholesalePrice) > 0 ? Number(nb.wholesalePrice) : undefined,
        quantity: Math.max(0, Number(nb.quantity) || 0),
        freeQuantity: Math.max(0, Number(nb.freeQuantity) || 0),
        maxDiscountPercent: nb.maxDiscountPercent !== '' ? Number(nb.maxDiscountPercent) : undefined,
      });
    }

    const allBatches = [finalOldBatch, ...finalNewBatches];

    const activeStockBatch =
      allBatches.find((b) => (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0) > 0) || finalOldBatch;
    const activeWholesaleBatch =
      (oldTotalQty > 0 && finalOldBatch.wholesalePrice)
        ? finalOldBatch
        : allBatches.find((b) => (Number(b.quantity) || 0) + (Number(b.freeQuantity) || 0) > 0 && b.wholesalePrice && b.wholesalePrice > 0) ||
          allBatches.find((b) => b.wholesalePrice && b.wholesalePrice > 0) ||
          finalOldBatch;

    // Primary item properties follow active stock batch (or Old Batch)
    const updatedItem: Item = {
      ...item,
      batches: allBatches,
      stockQuantity: grandTotalStock,
      freeQuantity: grandTotalFree,
      totalFreeReceived: Math.max(Number(item.totalFreeReceived) || 0, grandTotalFree),
      sellingPrice: activeStockBatch.sellingPrice || finalOldBatch.sellingPrice,
      buyingPrice: activeStockBatch.buyingPrice ?? finalOldBatch.buyingPrice,
      wholesalePrice: activeWholesaleBatch.wholesalePrice,
      maxDiscountPercent: finalOldBatch.maxDiscountPercent,
      onlineAvailable: enableStoreOnlineToo ? true : onlineAvailable,
      updatedAt: new Date().toISOString(),
    };

    onSave(updatedItem, enableStoreOnlineToo);
  };

  // Helper renderer for Profit & Discount Cap box
  const renderProfitAndDiscountCapNotice = (
    sellVal: number | '',
    buyVal: number | '',
    discVal: number | ''
  ) => {
    const sell = Number(sellVal) || 0;
    const buy = Number(buyVal) || 0;
    const disc = Number(discVal) || 0;
    const profit = Math.max(0, sell - buy);
    const maxDiscAmt = Math.round(profit * 0.5 * 100) / 100;
    const maxDiscPct = calculateMaxDiscountPercent(sell, buy);
    const actualDiscAmt = Math.round(((sell * disc) / 100) * 100) / 100;
    const netPrice = Math.max(0, Math.round((sell - actualDiscAmt) * 100) / 100);

    return (
      <div className="bg-slate-950/80 border border-slate-700/80 rounded-xl p-3 flex flex-col gap-2 mt-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400 flex items-center gap-1 font-semibold">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <span>ඒකක ලාභය (Profit per unit):</span>
          </span>
          <strong className="text-emerald-400 font-mono text-sm">
            Rs. {formatLKR(profit)}
          </strong>
        </div>

        <div className="flex items-center justify-between text-xs border-t border-slate-800 pt-2">
          <span className="text-amber-300 flex items-center gap-1 font-semibold">
            <Percent className="w-4 h-4 text-amber-400" />
            <span>උපරිම අවසර ලත් වට්ටම (ලාභයෙන් 50%):</span>
          </span>
          <span className="text-amber-300 font-mono font-bold text-xs bg-amber-950/70 border border-amber-700/60 px-2 py-0.5 rounded">
            Rs. {formatLKR(maxDiscAmt)} ({maxDiscPct}%)
          </span>
        </div>

        {disc > 0 && (
          <div className="flex items-center justify-between text-xs border-t border-slate-800 pt-2">
            <span className="text-slate-300 font-semibold">
              වට්ටමෙන් පසු ශුද්ධ විකුණුම් මිල:
            </span>
            <span className="text-cyan-300 font-mono font-bold text-sm">
              Rs. {formatLKR(netPrice)}
            </span>
          </div>
        )}
      </div>
    );
  };

  const currentNewBatch = newBatches[activeNewBatchIdx];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm p-3 sm:p-5 flex items-center justify-center animate-in fade-in overflow-y-auto">
      <div className="bg-slate-900 border-2 border-indigo-500/70 rounded-2xl p-4 sm:p-6 max-w-2xl w-full shadow-2xl shadow-indigo-950/60 flex flex-col gap-4 max-h-[94vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold shadow-inner">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-white text-base sm:text-lg">
                  තොග හා මිල කළමනාකරණය
                </h3>
                <span className="text-[11px] bg-indigo-500/20 text-indigo-300 font-mono font-bold px-2.5 py-0.5 rounded-full border border-indigo-500/40">
                  මුළු තොගය: {grandTotalStock} {item.unit}
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium mt-0.5 flex items-center gap-2 flex-wrap">
                <span className="font-bold text-amber-300">{item.nameSinhala}</span>
                {item.nameEnglish && (
                  <span className="text-slate-400 font-normal">({item.nameEnglish})</span>
                )}
                <span className="font-mono text-cyan-400 bg-slate-950 px-1.5 py-0.5 rounded border border-cyan-800 text-[10px]">
                  {item.barcode}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Primary Tabs: [පැරණි මිල] & [අලුත් මිල] */}
        <div className="grid grid-cols-2 gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setPrimaryTab('old')}
            className={`py-2.5 px-4 rounded-lg font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
              primaryTab === 'old'
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-950 border border-indigo-400/60'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
            }`}
          >
            <Boxes className="w-4 h-4 text-amber-400" />
            <span>📦 පැරණි මිල (Old Price)</span>
            <span className="text-[10px] bg-slate-900/80 px-2 py-0.5 rounded font-mono border border-slate-700/60 ml-1">
              {oldTotalQty} {item.unit}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPrimaryTab('new')}
            className={`py-2.5 px-4 rounded-lg font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
              primaryTab === 'new'
                ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950 border border-emerald-400/60'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
            }`}
          >
            <Sparkles className="w-4 h-4 text-emerald-300" />
            <span>✨ අලුත් මිල (New Price)</span>
            <span className="text-[10px] bg-slate-900/80 px-2 py-0.5 rounded font-mono border border-slate-700/60 ml-1">
              {newBatches.length > 0 ? `${newBatches.length} කාණ්ඩ` : '+ අලුත්'}
            </span>
          </button>
        </div>

        {/* Alert Messages */}
        {discountAlertMessage && (
          <div className="bg-amber-950/80 border border-amber-500/70 p-2.5 rounded-xl text-xs text-amber-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{discountAlertMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="bg-rose-950/80 border border-rose-600/70 p-2.5 rounded-xl text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="bg-emerald-950/80 border border-emerald-600/70 p-2.5 rounded-xl text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* TAB 1: පැරණි මිල (Old Price) */}
        {primaryTab === 'old' && (
          <div className="flex flex-col gap-3 animate-in fade-in">
            <div className="flex items-center justify-between text-xs text-indigo-300 bg-indigo-950/40 p-2.5 rounded-xl border border-indigo-700/40">
              <span className="font-bold flex items-center gap-1.5">
                <span>📦 පැරණි මිල තොගය (දැනට අලෙවි වන කාණ්ඩය):</span>
              </span>
              <span className="font-mono text-emerald-400 font-bold">
                ඉතිරි: {oldTotalQty} {item.unit} (ගෙවූ: {oldPaidQty} + නොමිලේ: {oldFreeQty})
              </span>
            </div>

            {/* The 6 exact required fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* 1. ගැනුම් මිල (Buying Price) */}
              <div>
                <label className="text-xs text-slate-300 font-semibold block mb-1">
                  1. ගැනුම් මිල (Rs.):
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={oldBatch.buyingPrice}
                  onChange={(e) =>
                    handleUpdateOldBatch(
                      'buyingPrice',
                      e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0.00"
                  className="w-full bg-slate-950 text-slate-100 font-mono text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-indigo-400"
                />
              </div>

              {/* 2. තොග ප්‍රමාණය (Stock Quantity) */}
              <div>
                <label className="text-xs text-emerald-300 font-semibold block mb-1">
                  2. තොග ප්‍රමාණය ({item.unit}):
                </label>
                <input
                  type="number"
                  step="any"
                  value={oldBatch.quantity}
                  onChange={(e) =>
                    handleUpdateOldBatch(
                      'quantity',
                      e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0"
                  className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-xs px-3 py-2 rounded-xl border border-emerald-500/50 focus:outline-none focus:border-emerald-400"
                />
              </div>

              {/* 3. තොග විකුණුම් මිල (Wholesale Price) */}
              <div>
                <label className="text-xs text-indigo-300 font-semibold block mb-1">
                  3. තොග විකුණුම් මිල (Rs.):
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={oldBatch.wholesalePrice}
                  onChange={(e) =>
                    handleUpdateOldBatch(
                      'wholesalePrice',
                      e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0.00"
                  className="w-full bg-slate-950 text-indigo-300 font-mono text-xs px-3 py-2 rounded-xl border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                />
              </div>

              {/* 4. සිල්ලර විකුණුම් මිල (Retail Selling Price) */}
              <div>
                <label className="text-xs text-amber-300 font-bold block mb-1">
                  4. සිල්ලර විකුණුම් මිල (Rs.) *:
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={oldBatch.sellingPrice}
                  onChange={(e) =>
                    handleUpdateOldBatch(
                      'sellingPrice',
                      e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0.00"
                  className="w-full bg-slate-950 text-amber-300 font-mono font-bold text-xs px-3 py-2 rounded-xl border border-amber-500/60 focus:outline-none focus:border-amber-400"
                />
              </div>

              {/* 5. නොමිලයේ ලැබුණ තොගය (Free Quantity) */}
              <div>
                <label className="text-xs text-cyan-300 font-semibold block mb-1">
                  5. නොමිලේ ලැබුණ තොගය ({item.unit}):
                </label>
                <input
                  type="number"
                  step="any"
                  value={oldBatch.freeQuantity}
                  onChange={(e) =>
                    handleUpdateOldBatch(
                      'freeQuantity',
                      e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0"
                  className="w-full bg-slate-950 text-cyan-300 font-mono text-xs px-3 py-2 rounded-xl border border-cyan-700/60 focus:outline-none focus:border-cyan-400"
                />
              </div>

              {/* 6. වට්ටම් ප්‍රතිශතය % (Discount Percentage - capped at 50% profit) */}
              <div>
                <label className="text-xs text-rose-300 font-semibold flex items-center justify-between mb-1">
                  <span>6. වට්ටම් ප්‍රතිශතය %:</span>
                  <span className="text-[10px] text-amber-400">උපරිම ලාභයෙන් 50%</span>
                </label>
                <input
                  type="number"
                  step="0.1"
                  max={calculateMaxDiscountPercent(Number(oldBatch.sellingPrice), Number(oldBatch.buyingPrice))}
                  value={oldBatch.maxDiscountPercent}
                  onChange={(e) =>
                    handleUpdateOldBatch(
                      'maxDiscountPercent',
                      e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0%"
                  className="w-full bg-slate-950 text-rose-300 font-mono font-bold text-xs px-3 py-2 rounded-xl border border-rose-500/50 focus:outline-none focus:border-rose-400"
                />
              </div>
            </div>

            {/* Profit & 50% Discount Cap Box */}
            {renderProfitAndDiscountCapNotice(
              oldBatch.sellingPrice,
              oldBatch.buyingPrice,
              oldBatch.maxDiscountPercent
            )}
          </div>
        )}

        {/* TAB 2: අලුත් මිල (New Price - 01, 02, 03...) */}
        {primaryTab === 'new' && (
          <div className="flex flex-col gap-3 animate-in fade-in">
            {/* Sub-Tabs for Multiple New Batches (01, 02, 03...) */}
            <div className="flex items-center justify-between gap-2 flex-wrap pb-1 border-b border-slate-800">
              <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                {newBatches.map((batch, idx) => (
                  <button
                    key={batch.id || idx}
                    type="button"
                    onClick={() => setActiveNewBatchIdx(idx)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold font-mono transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      activeNewBatchIdx === idx
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-950 border border-emerald-400'
                        : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-700'
                    }`}
                  >
                    <span>⭐ {batch.batchName}</span>
                    <span className="text-[10px] opacity-80">
                      ({Number(batch.quantity) || 0} {item.unit})
                    </span>
                  </button>
                ))}
              </div>

              {/* Add New Batch Button */}
              <button
                type="button"
                onClick={handleAddNewBatch}
                className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1 shadow transition-colors cursor-pointer shrink-0 ml-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ තවත් අලුත් තොගයක් එක්කරන්න ({String(newBatches.length + 1).padStart(2, '0')})</span>
              </button>
            </div>

            {newBatches.length === 0 ? (
              <div className="p-8 text-center bg-slate-950/60 rounded-xl border border-dashed border-slate-800 flex flex-col items-center justify-center gap-3">
                <Sparkles className="w-8 h-8 text-emerald-400/60" />
                <p className="text-sm text-slate-300 font-medium">
                  දැනට අලුත් මිල තොගයක් ඇතුළත් කර නොමැත.
                </p>
                <button
                  type="button"
                  onClick={handleAddNewBatch}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-lg shadow-emerald-950 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ අලුත් තොගය 01 එක්කරන්න</span>
                </button>
              </div>
            ) : currentNewBatch ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between text-xs bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-700/40">
                  <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <span>✨ {currentNewBatch.batchName} සංස්කරණය:</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-emerald-400 font-bold">
                      මුළු තොගය: {(Number(currentNewBatch.quantity) || 0) + (Number(currentNewBatch.freeQuantity) || 0)} {item.unit}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveNewBatch(activeNewBatchIdx)}
                      className="text-rose-400 hover:text-rose-300 text-xs px-2 py-0.5 rounded hover:bg-rose-950/60 flex items-center gap-1 transition-colors ml-2"
                      title="මෙම කාණ්ඩය ඉවත් කරන්න"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>ඉවත් කරන්න</span>
                    </button>
                  </div>
                </div>

                {/* The 6 exact required fields for New Batch */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {/* 1. ගැනුම් මිල (Buying Price) */}
                  <div>
                    <label className="text-xs text-slate-300 font-semibold block mb-1">
                      1. ගැනුම් මිල (Rs.):
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={currentNewBatch.buyingPrice}
                      onChange={(e) =>
                        handleUpdateNewBatch(
                          activeNewBatchIdx,
                          'buyingPrice',
                          e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                        )
                      }
                      placeholder="0.00"
                      className="w-full bg-slate-950 text-slate-100 font-mono text-xs px-3 py-2 rounded-xl border border-slate-700 focus:outline-none focus:border-indigo-400"
                    />
                  </div>

                  {/* 2. තොග ප්‍රමාණය (Stock Quantity) */}
                  <div>
                    <label className="text-xs text-emerald-300 font-semibold block mb-1">
                      2. තොග ප්‍රමාණය ({item.unit}):
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={currentNewBatch.quantity}
                      onChange={(e) =>
                        handleUpdateNewBatch(
                          activeNewBatchIdx,
                          'quantity',
                          e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                        )
                      }
                      placeholder="0"
                      className="w-full bg-slate-950 text-emerald-300 font-mono font-bold text-xs px-3 py-2 rounded-xl border border-emerald-500/50 focus:outline-none focus:border-emerald-400"
                    />
                  </div>

                  {/* 3. තොග විකුණුම් මිල (Wholesale Price) */}
                  <div>
                    <label className="text-xs text-indigo-300 font-semibold block mb-1">
                      3. තොග විකුණුම් මිල (Rs.):
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={currentNewBatch.wholesalePrice}
                      onChange={(e) =>
                        handleUpdateNewBatch(
                          activeNewBatchIdx,
                          'wholesalePrice',
                          e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                        )
                      }
                      placeholder="0.00"
                      className="w-full bg-slate-950 text-indigo-300 font-mono text-xs px-3 py-2 rounded-xl border border-indigo-700/60 focus:outline-none focus:border-indigo-400"
                    />
                  </div>

                  {/* 4. සිල්ලර විකුණුම් මිල (Retail Selling Price) */}
                  <div>
                    <label className="text-xs text-amber-300 font-bold block mb-1">
                      4. සිල්ලර විකුණුම් මිල (Rs.) *:
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={currentNewBatch.sellingPrice}
                      onChange={(e) =>
                        handleUpdateNewBatch(
                          activeNewBatchIdx,
                          'sellingPrice',
                          e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                        )
                      }
                      placeholder="0.00"
                      className="w-full bg-slate-950 text-amber-300 font-mono font-bold text-xs px-3 py-2 rounded-xl border border-amber-500/60 focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  {/* 5. නොමිලයේ ලැබුණ තොගය (Free Quantity) */}
                  <div>
                    <label className="text-xs text-cyan-300 font-semibold block mb-1">
                      5. නොමිලේ ලැබුණ තොගය ({item.unit}):
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={currentNewBatch.freeQuantity}
                      onChange={(e) =>
                        handleUpdateNewBatch(
                          activeNewBatchIdx,
                          'freeQuantity',
                          e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                        )
                      }
                      placeholder="0"
                      className="w-full bg-slate-950 text-cyan-300 font-mono text-xs px-3 py-2 rounded-xl border border-cyan-700/60 focus:outline-none focus:border-cyan-400"
                    />
                  </div>

                  {/* 6. වට්ටම් ප්‍රතිශතය % (Discount Percentage - capped at 50% profit) */}
                  <div>
                    <label className="text-xs text-rose-300 font-semibold flex items-center justify-between mb-1">
                      <span>6. වට්ටම් ප්‍රතිශතය %:</span>
                      <span className="text-[10px] text-amber-400">උපරිම ලාභයෙන් 50%</span>
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      max={calculateMaxDiscountPercent(Number(currentNewBatch.sellingPrice), Number(currentNewBatch.buyingPrice))}
                      value={currentNewBatch.maxDiscountPercent}
                      onChange={(e) =>
                        handleUpdateNewBatch(
                          activeNewBatchIdx,
                          'maxDiscountPercent',
                          e.target.value === '' ? '' : parseFloat(e.target.value) || 0
                        )
                      }
                      placeholder="0%"
                      className="w-full bg-slate-950 text-rose-300 font-mono font-bold text-xs px-3 py-2 rounded-xl border border-rose-500/50 focus:outline-none focus:border-rose-400"
                    />
                  </div>
                </div>

                {/* Profit & 50% Discount Cap Box for this New Batch */}
                {renderProfitAndDiscountCapNotice(
                  currentNewBatch.sellingPrice,
                  currentNewBatch.buyingPrice,
                  currentNewBatch.maxDiscountPercent
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* FIFO Automatic Roll-over Guide */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-[11px] text-slate-400 flex items-start gap-2">
          <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1">
            <span className="font-bold text-slate-200">
              තොග අලෙවි කිරීමේ සහ ස්වයංක්‍රීය මාරුවීමේ නීතිය (FIFO Auto-Promotion):
            </span>
            <span>
              1️⃣ පළමුව පැරණි මිල තොගය (ගෙවූ) අලෙවි වේ.
              {' -> '}
              2️⃣ එය අවසන් වූ පසු පැරණි තොගයේ නොමිලේ ලැබුණ තොගය පැරණි මිලටම අලෙවි වේ.
              {' -> '}
              3️⃣ එයද අවසන් වූ වහාම <strong>අලුත් තොගය 01</strong> ස්වයංක්‍රීයව අලුත් මිලටම <strong>පැරණි තොගය</strong> ලෙස නම් වේ.
              {' -> '}
              4️⃣ පසුපසින් ඇති අලුත් තොග (02, 03...) ඉදිරියට (01, 02...) මාරු වේ.
            </span>
          </div>
        </div>

        {/* Online Store Visibility Toggle */}
        <label className="bg-sky-950/30 border border-sky-500/40 rounded-xl px-3 py-2 flex items-center justify-between gap-2 cursor-pointer select-none">
          <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
            <ShoppingBag className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Online Store හි පළ කරන්න (Show in Online Store)</span>
          </div>
          <input
            type="checkbox"
            checked={onlineAvailable}
            onChange={(e) => setOnlineAvailable(e.target.checked)}
            className="w-4 h-4 accent-sky-500 cursor-pointer"
          />
        </label>

        {/* Modal Actions */}
        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            අවලංගු කරන්න
          </button>
          <button
            type="button"
            onClick={() => handleSaveAll(false)}
            className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-emerald-950 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>සියලු තොග හා මිල සුරකින්න</span>
          </button>
          {!enableOnlineStore && (
            <button
              type="button"
              id="batch-modal-save-and-online-btn"
              onClick={() => handleSaveAll(true)}
              className="flex-1 bg-sky-600 hover:bg-sky-500 text-white py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-sky-950 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>🌐 සුරැක Online Store වෙතත් එක් කරන්න</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
