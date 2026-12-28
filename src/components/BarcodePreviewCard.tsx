import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { formatLKR } from '../utils/barcodeDecoder';
import { Tag, Sparkles, Printer } from 'lucide-react';

interface BarcodePreviewCardProps {
  barcode: string;
  nameSinhala: string;
  nameEnglish?: string;
  sellingPrice?: number;
  netWeightVolume?: string;
  storeName?: string;
  itemNumber?: number;
  className?: string;
  showPrintButton?: boolean;
}

export const BarcodePreviewCard: React.FC<BarcodePreviewCardProps> = ({
  barcode,
  nameSinhala,
  nameEnglish,
  sellingPrice = 0,
  netWeightVolume,
  storeName = 'සහන්‍යා කූල් හවුස්',
  itemNumber,
  className = '',
  showPrintButton = false,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const cleanBarcode = (barcode || '').trim();

  useEffect(() => {
    if (!svgRef.current) return;

    if (!cleanBarcode || cleanBarcode.length < 3) {
      // Clear SVG if empty
      svgRef.current.innerHTML = '';
      return;
    }

    try {
      JsBarcode(svgRef.current, cleanBarcode, {
        format: 'CODE128',
        width: 1.8,
        height: 48,
        displayValue: true,
        font: 'monospace',
        fontSize: 13,
        textMargin: 3,
        margin: 4,
        background: '#ffffff',
        lineColor: '#000000',
      });
    } catch (err) {
      // If code128 fails (e.g. invalid character), try generic code39 or clear
      try {
        JsBarcode(svgRef.current, cleanBarcode.replace(/\D/g, '') || '000000000', {
          format: 'CODE128',
          width: 1.8,
          height: 48,
          displayValue: true,
          font: 'monospace',
          fontSize: 13,
          textMargin: 3,
          margin: 4,
          background: '#ffffff',
          lineColor: '#000000',
        });
      } catch {
        if (svgRef.current) svgRef.current.innerHTML = '';
      }
    }
  }, [cleanBarcode]);

  const handlePrintSingleLabel = () => {
    if (!cleanBarcode) return;
    const printWindow = window.open('', '_blank', 'width=450,height=500');
    if (!printWindow) return;

    const svgHtml = svgRef.current?.outerHTML || '';
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Print Barcode - ${nameSinhala}</title>
          <style>
            @page { size: auto; margin: 4mm; }
            body {
              font-family: system-ui, -apple-system, sans-serif;
              margin: 0;
              padding: 8px;
              display: flex;
              justify-content: center;
              align-items: center;
              background: #fff;
            }
            .label-box {
              width: 58mm;
              border: 1px dashed #666;
              padding: 6px;
              text-align: center;
              box-sizing: border-box;
            }
            .store-name { font-size: 11px; font-weight: bold; text-transform: uppercase; margin-bottom: 3px; }
            .item-name { font-size: 14px; font-weight: bold; margin-bottom: 2px; }
            .item-sub { font-size: 10px; color: #444; }
            .price-tag { font-size: 15px; font-weight: 900; margin-top: 4px; border-top: 1px solid #000; padding-top: 3px; }
            svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
          </style>
        </head>
        <body>
          <div class="label-box">
            <div class="store-name">${storeName}</div>
            <div class="item-name">${nameSinhala || 'භාණ්ඩය'} ${netWeightVolume ? `(${netWeightVolume})` : ''}</div>
            ${nameEnglish ? `<div class="item-sub">${nameEnglish}</div>` : ''}
            <div>${svgHtml}</div>
            ${sellingPrice > 0 ? `<div class="price-tag">මිල: Rs. ${sellingPrice.toFixed(2)}</div>` : ''}
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className={`bg-slate-950/80 border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col gap-2.5 ${className}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
          <Tag className="w-3.5 h-3.5 text-indigo-400" />
          <span>බාර්කෝඩ් ලේබල් පෙරදසුන (Barcode Live Preview):</span>
        </div>
        {cleanBarcode && cleanBarcode.length >= 8 ? (
          <span className="text-[10px] text-emerald-400 bg-emerald-950/80 border border-emerald-500/40 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            <span>වලංගු පෙරදසුන</span>
          </span>
        ) : (
          <span className="text-[10px] text-amber-400 bg-amber-950/60 border border-amber-500/30 px-2 py-0.5 rounded-full font-medium">
            බාර්කෝඩ් අංකයක් අවශ්‍යයි
          </span>
        )}
      </div>

      {/* Realistic Thermal Label Preview Box */}
      <div className="mx-auto w-full max-w-[280px] bg-white text-slate-900 rounded-xl p-3.5 shadow-xl border-2 border-slate-300 flex flex-col items-center justify-center text-center select-none transition-all">
        {/* Store Title */}
        <div className="text-[10px] font-bold tracking-wider uppercase text-slate-600 border-b border-slate-200 pb-1 w-full truncate">
          {storeName}
        </div>

        {/* Item Name & Details */}
        <div className="mt-1.5 w-full">
          <div className="text-sm font-black text-slate-900 leading-tight truncate px-1">
            {nameSinhala || 'භාණ්ඩයේ නම'}
          </div>
          {(nameEnglish || netWeightVolume || (itemNumber && itemNumber > 0)) && (
            <div className="text-[11px] font-semibold text-slate-600 flex items-center justify-center gap-1.5 mt-0.5">
              {itemNumber && itemNumber > 0 && (
                <span className="bg-slate-100 text-slate-700 px-1 rounded text-[10px] font-mono">
                  #{itemNumber}
                </span>
              )}
              {netWeightVolume && (
                <span className="text-emerald-700 font-bold">{netWeightVolume}</span>
              )}
              {nameEnglish && <span className="truncate max-w-[140px]">{nameEnglish}</span>}
            </div>
          )}
        </div>

        {/* Barcode SVG Display */}
        <div className="w-full my-1.5 flex justify-center items-center min-h-[55px] bg-white">
          {cleanBarcode ? (
            <svg ref={svgRef} className="max-w-full h-auto" />
          ) : (
            <div className="h-12 w-full flex flex-col items-center justify-center border border-dashed border-slate-300 rounded bg-slate-50 text-[11px] text-slate-400 p-2">
              <span className="font-mono text-[10px]">||| | |||| | ||| |||| |</span>
              <span>බාර්කෝඩ් අංකය ඇතුළත් කරන්න</span>
            </div>
          )}
        </div>

        {/* Price Tag */}
        <div className="w-full pt-1 border-t border-slate-300 flex items-center justify-between px-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase">විකුණුම් මිල:</span>
          <span className="text-base font-black font-mono text-slate-950">
            Rs. {formatLKR(sellingPrice)}
          </span>
        </div>
      </div>

      {showPrintButton && cleanBarcode && cleanBarcode.length >= 8 && (
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={handlePrintSingleLabel}
            className="text-[11px] text-indigo-300 hover:text-white bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-700/60 px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer font-medium transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>මෙම ලේබලය Test Print කරන්න</span>
          </button>
        </div>
      )}
    </div>
  );
};
