import React, { useState, useEffect, useRef } from 'react';
import { Item } from '../types';
import {
  buildAutoImageQuery,
  compressUploadedImageFile,
  getEffectiveItemImage,
  getFallbackImageTopic,
  getFallbackProductSvgDataUrl,
  normalizeProductImageUrl,
  ProductImageCandidate,
  searchProductImagesApi,
  setItemImageManualLock,
} from '../utils/productImages';
import { Search, Upload, Link2, RotateCcw, X, Check, Loader2, Image as ImageIcon } from 'lucide-react';

interface ProductImagePickerModalProps {
  item: Item;
  onSaveImage: (item: Item, newImageUrl: string | null) => void;
  onClose: () => void;
}

export const ProductImagePickerModal: React.FC<ProductImagePickerModalProps> = ({
  item,
  onSaveImage,
  onClose,
}) => {
  const currentImg = getEffectiveItemImage(item);
  const fallbackImg = getFallbackProductSvgDataUrl(item);

  const [query, setQuery] = useState(() => buildAutoImageQuery(item));
  const [results, setResults] = useState<ProductImageCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const runSearch = async (searchText?: string) => {
    const q = (searchText !== undefined ? searchText : query).trim();
    if (!q && !item.barcode) return;
    setLoading(true);
    setErrorMsg(null);
    setSearchedOnce(true);
    try {
      const imgs = await searchProductImagesApi(q, item.barcode, getFallbackImageTopic(item));
      setResults(imgs);
      if (imgs.length === 0) {
        setErrorMsg('ගැලපෙන රූප හමු නොවීය. වෙනත් ඉංග්‍රීසි නමකින් සොයන්න හෝ පින්තූරයක් Upload කරන්න.');
      }
    } catch {
      setErrorMsg('රූප සෙවීමට නොහැකි විය. අන්තර්ජාල සම්බන්ධතාවය පරීක්ෂා කරන්න.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch(buildAutoImageQuery(item));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const dataUrl = await compressUploadedImageFile(file, 260, 0.8);
      setItemImageManualLock(item.id, item.barcode, true, item.storePhone);
      onSaveImage(item, dataUrl);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'පින්තූරය Upload කිරීමට නොහැකි විය.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleApplyUrl = () => {
    const clean = normalizeProductImageUrl(urlInput);
    if (!clean) {
      setErrorMsg('කරුණාකර වලංගු image URL එකක් ඇතුළත් කරන්න.');
      return;
    }
    setItemImageManualLock(item.id, item.barcode, true, item.storePhone);
    onSaveImage(item, clean);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="bg-white border border-neutral-300 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden text-neutral-800 flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between bg-neutral-50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={currentImg || fallbackImg}
              alt={item.nameSinhala || item.nameEnglish}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = fallbackImg;
              }}
              className="w-10 h-10 rounded-lg border border-neutral-300 object-contain bg-white p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-neutral-800 truncate">
                {item.nameSinhala || item.nameEnglish}
              </h3>
              <p className="text-[11px] text-neutral-500 truncate">
                භාණ්ඩයේ පින්තූරය වෙනස් කරන්න (Change Image)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-200 hover:text-neutral-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          {/* Auto Search Bar */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-neutral-700 block">
              ස්වයංක්‍රීයව රූප සොයන්න (Auto Search)
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch();
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Product name (e.g. Anchor Milk, Maggi)"
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {loading ? 'සොයමින්...' : 'සොයන්න'}
              </button>
            </form>
          </div>

          {/* Results Grid */}
          {loading ? (
            <div className="py-8 flex flex-col items-center justify-center text-neutral-500 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
              <span className="text-xs">ගැලපෙන පින්තූර සොයමින් පවතී...</span>
            </div>
          ) : results.length > 0 ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {results.map((cand, idx) => {
                const isSelected = currentImg === cand.url;
                return (
                  <button
                    key={`${cand.url}-${idx}`}
                    type="button"
                    onClick={() => {
                      setItemImageManualLock(item.id, item.barcode, true, item.storePhone);
                      onSaveImage(item, cand.url);
                      onClose();
                    }}
                    className={`relative aspect-square rounded-lg border bg-white p-1.5 overflow-hidden cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-orange-500 ring-2 ring-orange-200'
                        : 'border-neutral-300 hover:border-orange-500'
                    }`}
                    title={cand.title}
                  >
                    <img
                      src={cand.url}
                      alt={cand.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-full h-full object-contain"
                    />
                    {isSelected && (
                      <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-orange-500 text-white flex items-center justify-center">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : searchedOnce ? (
            <div className="py-4 px-3 rounded-lg bg-neutral-50 border border-neutral-200 text-center text-xs text-neutral-500 flex flex-col items-center gap-1">
              <ImageIcon className="w-5 h-5 text-neutral-400" />
              <span>{errorMsg || 'රූප හමු නොවීය.'}</span>
            </div>
          ) : null}

          {errorMsg && results.length > 0 && (
            <p className="text-xs text-rose-600">{errorMsg}</p>
          )}

          {/* Upload & URL Actions */}
          <div className="pt-3 border-t border-neutral-200 space-y-2.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="flex-1 min-w-[160px] py-2 px-3 rounded-lg border border-neutral-400 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-orange-600" />
                <span>{uploading ? 'Upload වෙමින්...' : 'පින්තූරයක් Upload / Camera'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemImageManualLock(item.id, item.barcode, false, item.storePhone);
                  onSaveImage(item, null);
                  onClose();
                }}
                className="py-2 px-3 rounded-lg border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-neutral-600 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Auto Icon</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://... (Image URL Paste කරන්න)"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-neutral-300 bg-white text-neutral-800 focus:outline-none focus:border-orange-500"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyUrl}
                className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-900 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                යොදන්න
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
