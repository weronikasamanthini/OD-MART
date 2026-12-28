import React, { useState, useMemo, useEffect } from 'react';
import { Item, WholesalePriceTier } from '../types';
import { formatLKR } from '../utils/barcodeDecoder';
import { saveItems } from '../utils/storage';
import { saveItemInstantly, syncWithServer } from '../utils/syncService';
import {
  Plus,
  Trash2,
  Save,
  Search,
  CheckCircle2,
  AlertCircle,
  Boxes,
  X,
} from 'lucide-react';

interface WholesaleStockTabProps {
  items: Item[];
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
  currentPhone: string;
}

interface DraftWholesaleEdit {
  wholesalePrice: string;
  sellingPrice: string;
  tiers: { id: string; minQty: string; unitPrice: string }[];
  dirty: boolean;
}

export const WholesaleStockTab: React.FC<WholesaleStockTabProps> = ({
  items,
  setItems,
  currentPhone,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [pickerSearch, setPickerSearch] = useState('');
  const [selectedAddItemId, setSelectedAddItemId] = useState<string>('');
  const [addBasePrice, setAddBasePrice] = useState<string>('');
  const [addTiers, setAddTiers] = useState<{ id: string; minQty: string; unitPrice: string }[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftWholesaleEdit>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  // Items currently active in the "තොග විකුණුම්" list
  const wholesaleItems = useMemo(() => {
    return items.filter(
      (it) =>
        it.wholesaleEnabled === true ||
        (it.wholesaleEnabled !== false &&
          ((Number(it.wholesalePrice) || 0) > 0 ||
            (Array.isArray(it.wholesaleTiers) && it.wholesaleTiers.length > 0)))
    );
  }, [items]);

  // Items available to be added into the wholesale list
  const nonWholesaleItems = useMemo(() => {
    const wsIds = new Set(wholesaleItems.map((w) => w.id));
    const q = pickerSearch.trim().toLowerCase();
    return items.filter((it) => {
      if (wsIds.has(it.id)) return false;
      if (!q) return true;
      return (
        (it.nameSinhala || '').toLowerCase().includes(q) ||
        (it.nameEnglish || '').toLowerCase().includes(q) ||
        (it.barcode || '').toLowerCase().includes(q) ||
        String(it.itemNumber || '').includes(q)
      );
    });
  }, [items, wholesaleItems, pickerSearch]);

  // Keep selected item valid when picker options change
  useEffect(() => {
    if (selectedAddItemId && !nonWholesaleItems.some((i) => i.id === selectedAddItemId)) {
      setSelectedAddItemId('');
      setAddBasePrice('');
      setAddTiers([]);
    }
  }, [nonWholesaleItems, selectedAddItemId]);

  const filteredWholesaleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return wholesaleItems;
    return wholesaleItems.filter(
      (it) =>
        (it.nameSinhala || '').toLowerCase().includes(q) ||
        (it.nameEnglish || '').toLowerCase().includes(q) ||
        (it.barcode || '').toLowerCase().includes(q) ||
        String(it.itemNumber || '').includes(q)
    );
  }, [wholesaleItems, searchQuery]);

  const getDraftForItem = (item: Item): DraftWholesaleEdit => {
    if (drafts[item.id]) return drafts[item.id];
    const tiers = Array.isArray(item.wholesaleTiers)
      ? item.wholesaleTiers.map((t) => ({
          id: t.id || `tier-${Math.random().toString(36).slice(2, 7)}`,
          minQty: String(t.minQty ?? ''),
          unitPrice: String(t.unitPrice ?? ''),
        }))
      : [];
    return {
      wholesalePrice: String(
        item.wholesalePrice && item.wholesalePrice > 0 ? item.wholesalePrice : item.sellingPrice || 0
      ),
      sellingPrice: String(item.sellingPrice || 0),
      tiers,
      dirty: false,
    };
  };

  const updateDraft = (item: Item, updater: (prev: DraftWholesaleEdit) => DraftWholesaleEdit) => {
    setDrafts((prev) => {
      const base = prev[item.id] || getDraftForItem(item);
      return {
        ...prev,
        [item.id]: { ...updater(base), dirty: true },
      };
    });
  };

  const persistUpdatedItem = async (updatedItem: Item, message: string) => {
    setSavingId(updatedItem.id);
    const updatedList = items.map((i) => (i.id === updatedItem.id ? updatedItem : i));
    setItems(updatedList);
    saveItems(updatedList, currentPhone);
    try {
      await saveItemInstantly(updatedItem, currentPhone);
      syncWithServer(currentPhone).catch(() => {});
    } catch {
      syncWithServer(currentPhone).catch(() => {});
    } finally {
      setSavingId(null);
    }
    showToast('ok', message);
  };

  const handleSelectItemToAdd = (itemId: string) => {
    setSelectedAddItemId(itemId);
    const found = items.find((i) => i.id === itemId);
    if (found) {
      setAddBasePrice(
        String(found.wholesalePrice && found.wholesalePrice > 0 ? found.wholesalePrice : found.sellingPrice || 0)
      );
      setAddTiers(
        Array.isArray(found.wholesaleTiers)
          ? found.wholesaleTiers.map((t) => ({
              id: t.id || `tier-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              minQty: String(t.minQty),
              unitPrice: String(t.unitPrice),
            }))
          : []
      );
    } else {
      setAddBasePrice('');
      setAddTiers([]);
    }
  };

  const handleAddItemToWholesale = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = items.find((i) => i.id === selectedAddItemId);
    if (!target) {
      showToast('err', 'කරුණාකර තොග විකුණුම් ලැයිස්තුවට එක් කිරීමට භාණ්ඩයක් තෝරන්න.');
      return;
    }

    const baseWsPrice = Math.max(0, parseFloat(addBasePrice) || 0);
    if (baseWsPrice <= 0) {
      showToast('err', 'කරුණාකර වලංගු ඒකක තොග විකුණුම් මිලක් ඇතුළත් කරන්න.');
      return;
    }

    const cleanTiers: WholesalePriceTier[] = addTiers
      .map((t) => ({
        id: t.id || `tier-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        minQty: Math.max(0, parseFloat(t.minQty) || 0),
        unitPrice: Math.max(0, parseFloat(t.unitPrice) || 0),
      }))
      .filter((t) => t.minQty > 0 && t.unitPrice > 0)
      .sort((a, b) => a.minQty - b.minQty);

    const nowIso = new Date().toISOString();
    const nextBatches =
      target.batches && target.batches.length === 1
        ? [{ ...target.batches[0], wholesalePrice: baseWsPrice }]
        : target.batches;

    const updatedItem: Item = {
      ...target,
      wholesaleEnabled: true,
      wholesalePrice: baseWsPrice,
      wholesaleTiers: cleanTiers,
      batches: nextBatches,
      updatedAt: nowIso,
    };

    setSelectedAddItemId('');
    setPickerSearch('');
    setAddBasePrice('');
    setAddTiers([]);
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });

    await persistUpdatedItem(
      updatedItem,
      `"${updatedItem.nameSinhala}" තොග විකුණුම් ලැයිස්තුවට එක් කරන ලදී.`
    );
  };

  const handleSaveItemWholesale = async (item: Item) => {
    const draft = getDraftForItem(item);
    const nextWholesalePrice = Math.max(0, parseFloat(draft.wholesalePrice) || 0);
    const nextSellingPrice = Math.max(0, parseFloat(draft.sellingPrice) || 0);

    if (nextWholesalePrice <= 0) {
      showToast('err', `"${item.nameSinhala}" සඳහා වලංගු තොග ඒකක මිලක් ඇතුළත් කරන්න.`);
      return;
    }

    const cleanTiers: WholesalePriceTier[] = draft.tiers
      .map((t) => ({
        id: t.id || `tier-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        minQty: Math.max(0, parseFloat(t.minQty) || 0),
        unitPrice: Math.max(0, parseFloat(t.unitPrice) || 0),
      }))
      .filter((t) => t.minQty > 0 && t.unitPrice > 0)
      .sort((a, b) => a.minQty - b.minQty);

    const nowIso = new Date().toISOString();
    const nextBatches =
      item.batches && item.batches.length === 1
        ? [
            {
              ...item.batches[0],
              sellingPrice: nextSellingPrice > 0 ? nextSellingPrice : item.batches[0].sellingPrice,
              wholesalePrice: nextWholesalePrice,
            },
          ]
        : item.batches;

    const updatedItem: Item = {
      ...item,
      wholesaleEnabled: true,
      sellingPrice: nextSellingPrice > 0 ? nextSellingPrice : item.sellingPrice,
      wholesalePrice: nextWholesalePrice,
      wholesaleTiers: cleanTiers,
      batches: nextBatches,
      updatedAt: nowIso,
    };

    setDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });

    await persistUpdatedItem(
      updatedItem,
      `"${updatedItem.nameSinhala}" තොග මිල ගණන් සුරකින ලදී.`
    );
  };

  const handleRemoveFromWholesale = async (item: Item) => {
    const nowIso = new Date().toISOString();
    const updatedItem: Item = {
      ...item,
      wholesaleEnabled: false,
      wholesalePrice: undefined,
      wholesaleTiers: [],
      updatedAt: nowIso,
    };
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    await persistUpdatedItem(
      updatedItem,
      `"${item.nameSinhala}" තොග විකුණුම් ලැයිස්තුවෙන් ඉවත් කරන ලදී.`
    );
  };

  return (
    <div id="wholesale-stock-tab-panel" className="space-y-3">
      {feedback && (
        <div
          className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/70 border-rose-500/40 text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Add Item to Wholesale Sales List */}
      <form
        onSubmit={handleAddItemToWholesale}
        className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
              <Boxes className="w-4 h-4 text-emerald-400" />
              <span>තොග මිලට විකිණීම සඳහා භාණ්ඩ එකතු කිරීම</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              භාණ්ඩයක් තෝරා ඒකක තොග විකුණුම් මිල සහ ගණුම් ප්‍රමාණය අනුව වෙනස් වන මිල ගණන් එක් කරන්න.
            </p>
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums">
            තොග විකුණුම් භාණ්ඩ: <strong className="text-emerald-400">{wholesaleItems.length}</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
          <div className="md:col-span-3">
            <label className="block text-slate-400 mb-1">භාණ්ඩ සොයන්න</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="නම / බාර්කෝඩ්..."
                className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="md:col-span-5">
            <label className="block text-slate-400 mb-1">භාණ්ඩය තෝරන්න ({nonWholesaleItems.length})</label>
            <select
              id="wholesale-add-item-select"
              value={selectedAddItemId}
              onChange={(e) => handleSelectItemToAdd(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="">-- තොග විකුණුම් සඳහා භාණ්ඩයක් තෝරන්න --</option>
              {nonWholesaleItems.slice(0, 200).map((it) => (
                <option key={it.id} value={it.id}>
                  #{it.itemNumber || '-'} · {it.nameSinhala} (සිල්ලර: Rs. {formatLKR(it.sellingPrice)} | තොග: {it.stockQuantity} {it.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-slate-400 mb-1">ඒකක තොග මිල (Rs.)</label>
            <input
              id="wholesale-add-base-price"
              type="number"
              step="0.01"
              min="0.01"
              value={addBasePrice}
              onChange={(e) => setAddBasePrice(e.target.value)}
              placeholder="0.00"
              disabled={!selectedAddItemId}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-emerald-300 font-mono tabular-nums font-bold focus:outline-none focus:border-emerald-500 disabled:opacity-50"
            />
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              id="wholesale-add-submit-btn"
              disabled={!selectedAddItemId}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>එක් කරන්න</span>
            </button>
          </div>
        </div>

        {/* Optional Quantity Tiers when adding a new wholesale item */}
        {selectedAddItemId && (
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 font-semibold">
                ගණුම් ප්‍රමාණය අනුව මිල වෙනස් කිරීම් (Optional)
              </span>
              <button
                type="button"
                onClick={() =>
                  setAddTiers((prev) => [
                    ...prev,
                    { id: `tier-${Date.now()}-${prev.length}`, minQty: '5', unitPrice: addBasePrice || '0' },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ප්‍රමාණ මිලක් එක් කරන්න</span>
              </button>
            </div>
            {addTiers.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {addTiers.map((t, idx) => (
                  <div
                    key={t.id}
                    className="inline-flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1"
                  >
                    <span className="text-slate-400">ප්‍රමාණය ≥</span>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={t.minQty}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAddTiers((prev) =>
                          prev.map((row, rIdx) => (rIdx === idx ? { ...row, minQty: val } : row))
                        );
                      }}
                      className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-slate-100 font-mono tabular-nums text-right"
                    />
                    <span className="text-slate-400">→ Rs.</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={t.unitPrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAddTiers((prev) =>
                          prev.map((row, rIdx) => (rIdx === idx ? { ...row, unitPrice: val } : row))
                        );
                      }}
                      className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-emerald-300 font-mono tabular-nums font-bold text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setAddTiers((prev) => prev.filter((_, rIdx) => rIdx !== idx))}
                      className="p-0.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      {/* 2. Wholesale Items & Quantity-Tier Price Editor Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-950/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white">
              තොග විකුණුම් මිල හා ප්‍රමාණ මිල ලැයිස්තුව ({filteredWholesaleItems.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              එක් එක් භාණ්ඩයේ ඒකක විකුණුම් මිල සහ ප්‍රමාණය අනුව මිල වෙනස් කර "සුරකින්න" ක්ලික් කරන්න.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="තොග විකුණුම් භාණ්ඩ සොයන්න..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {filteredWholesaleItems.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <Boxes className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-xs sm:text-sm font-semibold text-slate-300">
              තොග විකුණුම් ලැයිස්තුවට තවම භාණ්ඩ එකතු කර නොමැත.
            </p>
            <p className="text-xs text-slate-500">
              ඉහත පෝරමයෙන් භාණ්ඩයක් තෝරා ඒකක තොග මිල හා ප්‍රමාණ මිල ගණන් එක් කරන්න.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {filteredWholesaleItems.map((item) => {
              const draft = getDraftForItem(item);
              const baseWsNum = parseFloat(draft.wholesalePrice) || 0;
              const buyNum = Number(item.buyingPrice) || 0;
              const marginPerUnit = baseWsNum - buyNum;
              const isSaving = savingId === item.id;

              return (
                <div
                  key={item.id}
                  className="p-3.5 hover:bg-slate-950/40 transition-colors space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    {/* Item Title & Info */}
                    <div className="min-w-[200px] flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono text-slate-400">#{item.itemNumber || '-'}</span>
                        <span className="text-xs sm:text-sm font-bold text-white">{item.nameSinhala}</span>
                        {item.barcode && (
                          <span className="text-[11px] font-mono text-slate-400">· {item.barcode}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-3">
                        <span>
                          තොගය: <strong className="text-slate-200">{item.stockQuantity} {item.unit}</strong>
                        </span>
                        <span>
                          ගැනුම් මිල: <strong className="text-slate-200">Rs. {formatLKR(buyNum)}</strong>
                        </span>
                        <span
                          className={
                            marginPerUnit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          ඒකක ලාභය: Rs. {formatLKR(marginPerUnit)}
                        </span>
                      </div>
                    </div>

                    {/* Base Unit Selling Price + Base Unit Wholesale Price + Actions */}
                    <div className="flex flex-wrap items-end gap-2 text-xs">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">
                          ඒකක සිල්ලර මිල (Rs.)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={draft.sellingPrice}
                          onChange={(e) =>
                            updateDraft(item, (prev) => ({ ...prev, sellingPrice: e.target.value }))
                          }
                          className="w-24 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono tabular-nums text-right focus:outline-none focus:border-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-emerald-400 font-semibold mb-1">
                          ඒකක තොග විකුණුම් මිල (Rs.)
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={draft.wholesalePrice}
                          onChange={(e) =>
                            updateDraft(item, (prev) => ({ ...prev, wholesalePrice: e.target.value }))
                          }
                          className="w-28 bg-slate-950 border border-emerald-500/60 rounded-lg px-2.5 py-1.5 text-emerald-300 font-mono tabular-nums font-bold text-right focus:outline-none focus:border-emerald-400"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveItemWholesale(item)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          draft.dirty
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                        }`}
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{isSaving ? 'සුරකිමින්...' : 'සුරකින්න'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleRemoveFromWholesale(item)}
                        className="p-1.5 rounded-lg bg-slate-950 hover:bg-rose-950/70 border border-slate-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 cursor-pointer"
                        title="තොග විකුණුම් ලැයිස්තුවෙන් ඉවත් කරන්න"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Quantity-Based Wholesale Price Tiers for this Item */}
                  <div className="pl-0 sm:pl-2 pt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-[11px] text-slate-400 font-semibold">
                      ප්‍රමාණය අනුව මිල ගණන්:
                    </span>
                    {draft.tiers.map((tier, tIdx) => (
                      <div
                        key={tier.id}
                        className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1"
                      >
                        <span className="text-[11px] text-slate-400">ප්‍රමාණය ≥</span>
                        <input
                          type="number"
                          min="1"
                          step="0.01"
                          value={tier.minQty}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateDraft(item, (prev) => ({
                              ...prev,
                              tiers: prev.tiers.map((row, idx) =>
                                idx === tIdx ? { ...row, minQty: val } : row
                              ),
                            }));
                          }}
                          className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-slate-100 font-mono tabular-nums text-right text-xs"
                        />
                        <span className="text-[11px] text-slate-400">{item.unit} → Rs.</span>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={tier.unitPrice}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateDraft(item, (prev) => ({
                              ...prev,
                              tiers: prev.tiers.map((row, idx) =>
                                idx === tIdx ? { ...row, unitPrice: val } : row
                              ),
                            }));
                          }}
                          className="w-20 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-amber-300 font-mono tabular-nums font-bold text-right text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(item, (prev) => ({
                              ...prev,
                              tiers: prev.tiers.filter((_, idx) => idx !== tIdx),
                            }))
                          }
                          className="p-0.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                          title="මෙම ප්‍රමාණ මිල ඉවත් කරන්න"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() => {
                        const suggestedPrice =
                          baseWsNum > 10 ? Math.max(buyNum, Math.round(baseWsNum * 0.95)) : baseWsNum;
                        updateDraft(item, (prev) => ({
                          ...prev,
                          tiers: [
                            ...prev.tiers,
                            {
                              id: `tier-${Date.now()}-${prev.tiers.length}`,
                              minQty: prev.tiers.length === 0 ? '5' : String((parseFloat(prev.tiers[prev.tiers.length - 1].minQty) || 5) * 2),
                              unitPrice: String(suggestedPrice || 0),
                            },
                          ],
                        }));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 text-[11px] font-semibold cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>ප්‍රමාණ මිලක් එක් කරන්න</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
