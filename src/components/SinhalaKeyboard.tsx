import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Keyboard,
  Delete,
  CornerDownLeft,
  Space,
  X,
  ArrowUp,
  ArrowDown,
  Eraser,
  Languages,
} from 'lucide-react';

interface SinhalaKeyboardProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  showFloatingTrigger?: boolean;
}

type KeyboardTab = 'phonetic' | 'alphabet' | 'english';

interface ModifierKey {
  label: string;
  value: string;
  title: string;
  special?: 'rakar' | 'yansaya';
}

interface QwertySinhalaKey {
  lower: string;
  upper: string;
  siLower: string;
  siUpper: string;
  hint?: string;
}

// Full Sinhala Pillam (Papili / Ispili / Alapili / Hal Kirima) attached after tapping a letter
const MODIFIER_KEYS: ModifierKey[] = [
  { label: '\u25CC\u0DCA', value: '\u0DCA', title: 'හල් කිරීම (්)' },
  { label: '\u25CC\u0DCF', value: '\u0DCF', title: 'ඇලපිල්ල (ා)' },
  { label: '\u25CC\u0DD0', value: '\u0DD0', title: 'කෙටි ඇදපිල්ල (ැ)' },
  { label: '\u25CC\u0DD1', value: '\u0DD1', title: 'දිග ඇදපිල්ල (ෑ)' },
  { label: '\u25CC\u0DD2', value: '\u0DD2', title: 'කෙටි ඉස්පිල්ල (ි)' },
  { label: '\u25CC\u0DD3', value: '\u0DD3', title: 'දිග ඉස්පිල්ල (ී)' },
  { label: '\u25CC\u0DD4', value: '\u0DD4', title: 'කෙටි පාපිල්ල (ු)' },
  { label: '\u25CC\u0DD6', value: '\u0DD6', title: 'දිග පාපිල්ල (ූ)' },
  { label: '\u25CC\u0DD8', value: '\u0DD8', title: 'ගැටය (ෘ)' },
  { label: '\u25CC\u0DD9', value: '\u0DD9', title: 'කොම්බුව (ෙ)' },
  { label: '\u25CC\u0DDA', value: '\u0DDA', title: 'දිග කොම්බුව (ේ)' },
  { label: '\u25CC\u0DDB', value: '\u0DDB', title: 'කොම්බු දෙක (ෛ)' },
  { label: '\u25CC\u0DDC', value: '\u0DDC', title: 'කොම්බුව + ඇලපිල්ල (ො)' },
  { label: '\u25CC\u0DDD', value: '\u0DDD', title: 'දිග කොම්බුව + ඇලපිල්ල (ෝ)' },
  { label: '\u25CC\u0DDE', value: '\u0DDE', title: 'ඖ සලකුණ (ෞ)' },
  { label: 'ං', value: '\u0D82', title: 'අනුස්වාරය (ං)' },
  { label: 'ඃ', value: '\u0D83', title: 'විසර්ගය (ඃ)' },
  { label: '\u25CC\u0DCA\u200Dර', value: '\u0DCA\u200Dර', title: 'රකාරාංශය (්‍ර)', special: 'rakar' },
  { label: '\u25CC\u0DCA\u200Dය', value: '\u0DCA\u200Dය', title: 'යංශය (්‍ය)', special: 'yansaya' },
];

// Additional Sinhala letters not represented 1-to-1 on single English keys
const EXTRA_SINHALA_LETTERS: Array<{ label: string; value: string; title: string }> = [
  { label: 'ඇ', value: 'ඇ', title: 'ඇ' },
  { label: 'ඈ', value: 'ඈ', title: 'ඈ' },
  { label: 'ත', value: 'ත', title: 'ත' },
  { label: 'ථ', value: 'ථ', title: 'ථ' },
  { label: 'ධ', value: 'ධ', title: 'ධ' },
  { label: 'ඪ', value: 'ඪ', title: 'ඪ' },
  { label: 'ශ', value: 'ශ', title: 'ශ' },
  { label: 'ඟ', value: 'ඟ', title: 'ඟ' },
  { label: 'ඬ', value: 'ඬ', title: 'ඬ' },
  { label: 'ඳ', value: 'ඳ', title: 'ඳ' },
  { label: 'ඹ', value: 'ඹ', title: 'ඹ' },
  { label: 'ඤ', value: 'ඤ', title: 'ඤ' },
  { label: 'ඥ', value: 'ඥ', title: 'ඥ' },
  { label: 'ඞ', value: 'ඞ', title: 'ඞ' },
  { label: 'ඓ', value: 'ඓ', title: 'ඓ' },
  { label: 'ඖ', value: 'ඖ', title: 'ඖ' },
];

// Direct English-matched QWERTY keycaps: clicking inserts the exact Sinhala letter shown (no auto-halanta / badi akuru)
const QWERTY_SINHALA_ROWS: QwertySinhalaKey[][] = [
  [
    { lower: 'q', upper: 'Q', siLower: 'ඇ', siUpper: 'ඈ', hint: 'ඈ' },
    { lower: 'w', upper: 'W', siLower: 'ව', siUpper: 'ව' },
    { lower: 'e', upper: 'E', siLower: 'එ', siUpper: 'ඒ', hint: 'ඒ' },
    { lower: 'r', upper: 'R', siLower: 'ර', siUpper: 'ඍ', hint: 'ඍ' },
    { lower: 't', upper: 'T', siLower: 'ට', siUpper: 'ඨ', hint: 'ඨ' },
    { lower: 'y', upper: 'Y', siLower: 'ය', siUpper: 'ය' },
    { lower: 'u', upper: 'U', siLower: 'උ', siUpper: 'ඌ', hint: 'ඌ' },
    { lower: 'i', upper: 'I', siLower: 'ඉ', siUpper: 'ඊ', hint: 'ඊ' },
    { lower: 'o', upper: 'O', siLower: 'ඔ', siUpper: 'ඕ', hint: 'ඕ' },
    { lower: 'p', upper: 'P', siLower: 'ප', siUpper: 'ඵ', hint: 'ඵ' },
  ],
  [
    { lower: 'a', upper: 'A', siLower: 'අ', siUpper: 'ආ', hint: 'ආ' },
    { lower: 's', upper: 'S', siLower: 'ස', siUpper: 'ෂ', hint: 'ෂ' },
    { lower: 'd', upper: 'D', siLower: 'ද', siUpper: 'ඩ', hint: 'ඩ' },
    { lower: 'f', upper: 'F', siLower: 'ෆ', siUpper: 'ෆ' },
    { lower: 'g', upper: 'G', siLower: 'ග', siUpper: 'ඝ', hint: 'ඝ' },
    { lower: 'h', upper: 'H', siLower: 'හ', siUpper: 'ඃ', hint: 'ඃ' },
    { lower: 'j', upper: 'J', siLower: 'ජ', siUpper: 'ඣ', hint: 'ඣ' },
    { lower: 'k', upper: 'K', siLower: 'ක', siUpper: 'ඛ', hint: 'ඛ' },
    { lower: 'l', upper: 'L', siLower: 'ල', siUpper: 'ළ', hint: 'ළ' },
  ],
  [
    { lower: 'z', upper: 'Z', siLower: 'ත', siUpper: 'ථ', hint: 'ථ' },
    { lower: 'x', upper: 'X', siLower: 'ං', siUpper: 'ශ', hint: 'ශ' },
    { lower: 'c', upper: 'C', siLower: 'ච', siUpper: 'ඡ', hint: 'ඡ' },
    { lower: 'v', upper: 'V', siLower: 'ඳ', siUpper: 'ඬ', hint: 'ඬ' },
    { lower: 'b', upper: 'B', siLower: 'බ', siUpper: 'භ', hint: 'භ' },
    { lower: 'n', upper: 'N', siLower: 'න', siUpper: 'ණ', hint: 'ණ' },
    { lower: 'm', upper: 'M', siLower: 'ම', siUpper: 'ඹ', hint: 'ඹ' },
  ],
];

const VOWEL_KEYS: string[] = [
  'අ', 'ආ', 'ඇ', 'ඈ', 'ඉ', 'ඊ', 'උ', 'ඌ', 'ඍ', 'එ', 'ඒ', 'ඓ', 'ඔ', 'ඕ', 'ඖ',
];

const CONSONANT_ROWS: string[][] = [
  ['ක', 'ඛ', 'ග', 'ඝ', 'ඞ', 'ඟ', 'ච', 'ඡ', 'ජ', 'ඣ', 'ඤ', 'ඥ'],
  ['ට', 'ඨ', 'ඩ', 'ඪ', 'ණ', 'ඬ', 'ත', 'ථ', 'ද', 'ධ', 'න', 'ඳ'],
  ['ප', 'ඵ', 'බ', 'භ', 'ම', 'ඹ', 'ය', 'ර', 'ල', 'ව', 'ශ', 'ෂ'],
  ['ස', 'හ', 'ළ', 'ෆ', '(', ')', '-', '/', '.', ','],
];

const ENGLISH_QWERTY_ROWS: string[][] = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const SYMBOL_KEYS = ['.', ',', '-', '/', '(', ')', '%', '+', '&', ':', ';', "'", '"', '#', '*'];
const UNIT_QUICK_TOKENS = ['kg', 'g', 'L', 'ml', 'pkt', 'pcs', 'Rs.'];

function isEditableTextElement(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if ((el as HTMLElement).closest?.('[data-sinhala-keyboard-root="true"]')) {
    return false;
  }
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    const inputType = (el.type || 'text').toLowerCase();
    if (!['text', 'search', 'tel', 'url', 'email'].includes(inputType)) {
      return false;
    }
    return !el.readOnly && !el.disabled;
  }
  return false;
}

function getFriendlyFieldLabel(el: HTMLInputElement | HTMLTextAreaElement | null): string {
  if (!el || !document.contains(el)) return '';
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  const placeholder = el.placeholder?.trim();
  if (placeholder) return placeholder;
  const id = el.id;
  if (id) {
    const label = document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim();
    if (label) return label;
  }
  const parentLabel = el.closest('label')?.textContent?.trim();
  if (parentLabel) return parentLabel;
  return 'සක්‍රිය කොටුව';
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextVal: string,
  caretPos?: number
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextVal);
  } else {
    el.value = nextVal;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  if (typeof caretPos === 'number') {
    const applyCaret = () => {
      try {
        el.setSelectionRange(caretPos, caretPos);
      } catch {
        // Ignore on unsupported input types
      }
    };
    applyCaret();
    requestAnimationFrame(() => {
      if (document.contains(el) && document.activeElement === el) {
        applyCaret();
      }
    });
  }
}

export const SinhalaKeyboard: React.FC<SinhalaKeyboardProps> = ({
  isOpen,
  onOpen,
  onClose,
  showFloatingTrigger = true,
}) => {
  const [activeTab, setActiveTab] = useState<KeyboardTab>('phonetic');
  const [dockPosition, setDockPosition] = useState<'bottom' | 'top'>('bottom');
  const [phoneticShift, setPhoneticShift] = useState(false);
  const [englishCaps, setEnglishCaps] = useState(false);
  const [targetLabel, setTargetLabel] = useState('');
  const [noTargetNotice, setNoTargetNotice] = useState(false);

  const lastFocusedRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  // Track the most recently focused text input/textarea across the whole app & modals
  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as Element | null;
      if (isEditableTextElement(target)) {
        lastFocusedRef.current = target;
        setTargetLabel(getFriendlyFieldLabel(target));
        setNoTargetNotice(false);
      }
    };

    const activeEl = document.activeElement;
    if (isEditableTextElement(activeEl)) {
      lastFocusedRef.current = activeEl;
      setTargetLabel(getFriendlyFieldLabel(activeEl));
    }

    document.addEventListener('focusin', handleFocusIn, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
    };
  }, []);

  // Re-verify target label when keyboard opens
  useEffect(() => {
    if (!isOpen) return;
    const activeEl = document.activeElement;
    if (isEditableTextElement(activeEl)) {
      lastFocusedRef.current = activeEl;
      setTargetLabel(getFriendlyFieldLabel(activeEl));
      setNoTargetNotice(false);
    } else if (lastFocusedRef.current && document.contains(lastFocusedRef.current)) {
      setTargetLabel(getFriendlyFieldLabel(lastFocusedRef.current));
    } else {
      lastFocusedRef.current = null;
      setTargetLabel('');
    }
  }, [isOpen]);

  // Escape closes keyboard when open
  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  const resolveTargetInput = useCallback((): HTMLInputElement | HTMLTextAreaElement | null => {
    const active = document.activeElement;
    if (isEditableTextElement(active)) {
      lastFocusedRef.current = active;
      return active;
    }
    const remembered = lastFocusedRef.current;
    if (remembered && document.contains(remembered) && !remembered.disabled && !remembered.readOnly) {
      return remembered;
    }
    setNoTargetNotice(true);
    return null;
  }, []);

  const insertDirectIntoTarget = useCallback(
    (text: string, special?: ModifierKey['special']) => {
      const el = resolveTargetInput();
      if (!el) return;
      setNoTargetNotice(false);

      if (document.activeElement !== el) {
        try {
          el.focus({ preventScroll: true });
        } catch {
          el.focus();
        }
      }

      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const before = el.value.slice(0, start);
      const after = el.value.slice(end);

      let toInsert = text;
      if (special === 'rakar') {
        toInsert = before.endsWith('\u0DCA') ? '\u200Dර' : '\u0DCA\u200Dර';
      } else if (special === 'yansaya') {
        toInsert = before.endsWith('\u0DCA') ? '\u200Dය' : '\u0DCA\u200Dය';
      }

      const nextVal = before + toInsert + after;
      const nextCaret = start + toInsert.length;
      setNativeInputValue(el, nextVal, nextCaret);
      setTargetLabel(getFriendlyFieldLabel(el));
    },
    [resolveTargetInput]
  );

  const handleQwertySinhalaTap = useCallback(
    (keyObj: QwertySinhalaKey) => {
      const charToInsert = phoneticShift ? keyObj.siUpper : keyObj.siLower;
      insertDirectIntoTarget(charToInsert);
      if (phoneticShift) setPhoneticShift(false);
    },
    [phoneticShift, insertDirectIntoTarget]
  );

  const handleBackspaceTarget = useCallback(() => {
    const el = resolveTargetInput();
    if (!el) return;
    setNoTargetNotice(false);

    if (document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    }

    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;

    if (start !== end) {
      const nextVal = el.value.slice(0, start) + el.value.slice(end);
      setNativeInputValue(el, nextVal, start);
      return;
    }

    if (start === 0) return;

    let sliceEnd = start - 1;
    // Remove ZWJ pair cleanly if deleting Rakaransaya/Yansaya consonant
    if (sliceEnd > 0 && el.value[sliceEnd - 1] === '\u200D') {
      sliceEnd -= 1;
    }

    const nextVal = el.value.slice(0, sliceEnd) + el.value.slice(end);
    setNativeInputValue(el, nextVal, sliceEnd);
  }, [resolveTargetInput]);

  const handleClearTarget = useCallback(() => {
    const el = resolveTargetInput();
    if (!el) return;
    if (document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    }
    setNativeInputValue(el, '', 0);
  }, [resolveTargetInput]);

  const handleEnterTarget = useCallback(() => {
    const el = resolveTargetInput();
    if (!el) return;
    if (el instanceof HTMLTextAreaElement) {
      insertDirectIntoTarget('\n');
      return;
    }
    if (document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    }
    const keyEvt = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(keyEvt);
  }, [resolveTargetInput, insertDirectIntoTarget]);

  const preventFocusLoss = (e: React.MouseEvent | React.PointerEvent) => {
    e.preventDefault();
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div
      id="sinhala-virtual-keyboard"
      data-sinhala-keyboard-root="true"
      className={`no-print fixed left-0 right-0 z-[135] flex justify-center px-1.5 sm:px-3 pointer-events-none ${
        dockPosition === 'bottom' ? 'bottom-0 pb-1.5 sm:pb-2.5' : 'top-0 pt-1.5 sm:pt-2.5'
      }`}
    >
      <div
        onMouseDown={preventFocusLoss}
        className="pointer-events-auto w-full max-w-4xl bg-slate-950/98 backdrop-blur-md border border-slate-700 rounded-2xl shadow-2xl shadow-black/90 text-slate-100 overflow-hidden select-none"
      >
        {/* Top Control Bar */}
        <div className="px-2.5 sm:px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <Keyboard className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white leading-tight whitespace-nowrap">
                සිංහල යතුරුපුවරුව
              </div>
              <div
                className={`text-[11px] leading-tight truncate max-w-[190px] sm:max-w-[280px] ${
                  noTargetNotice ? 'text-amber-400 font-semibold' : 'text-slate-400'
                }`}
              >
                {noTargetNotice
                  ? 'පළමුව ටයිප් කළ යුතු කොටුව click කරන්න'
                  : targetLabel
                  ? `ටයිප් වන්නේ: ${targetLabel}`
                  : 'අකුර ටයිප් කර පසුව පිල්ලම් / ඉස්පිලි එක් කරන්න'}
              </div>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              id="kb-mode-phonetic"
              onMouseDown={preventFocusLoss}
              onClick={() => setActiveTab('phonetic')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1 ${
                activeTab === 'phonetic'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Languages className="w-3 h-3" />
              <span>English + සිංහල</span>
            </button>
            <button
              type="button"
              id="kb-mode-alphabet"
              onMouseDown={preventFocusLoss}
              onClick={() => setActiveTab('alphabet')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'alphabet'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              සිංහල හෝඩිය
            </button>
            <button
              type="button"
              id="kb-mode-english"
              onMouseDown={preventFocusLoss}
              onClick={() => setActiveTab('english')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'english'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              123 / ABC
            </button>
          </div>

          {/* Dock Position & Close */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              id="kb-dock-toggle-btn"
              onMouseDown={preventFocusLoss}
              onClick={() => setDockPosition((p) => (p === 'bottom' ? 'top' : 'bottom'))}
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title={dockPosition === 'bottom' ? 'ඉහළට ගෙන යන්න' : 'පහළට ගෙන යන්න'}
            >
              {dockPosition === 'bottom' ? (
                <>
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">ඉහළට</span>
                </>
              ) : (
                <>
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">පහළට</span>
                </>
              )}
            </button>
            <button
              type="button"
              id="kb-close-btn"
              onMouseDown={preventFocusLoss}
              onClick={onClose}
              className="h-8 px-2.5 rounded-lg bg-rose-950/80 hover:bg-rose-700 border border-rose-500/50 text-rose-200 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="යතුරුපුවරුව වසන්න"
            >
              <X className="w-3.5 h-3.5" />
              <span>වසන්න</span>
            </button>
          </div>
        </div>

        {/* Keyboard Body */}
        <div className="p-2 sm:p-3 space-y-1.5 max-h-[52vh] overflow-y-auto">
          {activeTab === 'phonetic' && (
            <>
              {/* Vowel Signs / Pillam Bar (අකුරට පසුව එක් කරන පාපිලි, ඉස්පිලි, ඇලපිලි, හල් කිරීම) */}
              <div className="flex flex-wrap gap-1">
                {MODIFIER_KEYS.map((mod) => (
                  <button
                    key={mod.title}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(mod.value, mod.special)}
                    title={mod.title}
                    className="flex-1 min-w-[32px] sm:min-w-[38px] h-9 rounded-lg bg-amber-950/60 hover:bg-amber-800/75 active:bg-amber-600 active:scale-95 border border-amber-500/45 text-amber-200 hover:text-white font-bold text-sm sm:text-base flex items-center justify-center cursor-pointer transition-all"
                  >
                    {mod.label}
                  </button>
                ))}
              </div>

              {/* Extra Sinhala Letters Bar */}
              <div className="flex flex-wrap gap-1">
                {EXTRA_SINHALA_LETTERS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(item.value)}
                    title={item.title}
                    className="flex-1 min-w-[30px] sm:min-w-[36px] h-8 sm:h-9 rounded-lg bg-sky-950/50 hover:bg-sky-800/70 active:bg-sky-600 active:scale-95 border border-sky-500/35 text-sky-100 font-bold text-xs sm:text-sm flex items-center justify-center cursor-pointer transition-all"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* English QWERTY Keys with Exact Matching Sinhala Letters (No Auto-Halanta) */}
              <div className="space-y-1">
                {QWERTY_SINHALA_ROWS.map((row, rowIdx) => (
                  <div key={rowIdx} className="flex justify-center gap-1">
                    {rowIdx === 2 && (
                      <button
                        type="button"
                        id="kb-phonetic-shift-btn"
                        onMouseDown={preventFocusLoss}
                        onClick={() => setPhoneticShift((s) => !s)}
                        className={`px-2.5 sm:px-3.5 h-11 sm:h-12 rounded-lg border text-[11px] sm:text-xs font-bold cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                          phoneticShift
                            ? 'bg-amber-600 border-amber-400 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                        title="මහාප්‍රාණ / දීර්ඝ අකුරු (Shift)"
                      >
                        Shift ⇧
                      </button>
                    )}

                    {row.map((keyObj) => {
                      const engLabel = phoneticShift ? keyObj.upper : keyObj.lower;
                      const siMain = phoneticShift ? keyObj.siUpper : keyObj.siLower;
                      const showAltHint = !phoneticShift && keyObj.hint;

                      return (
                        <button
                          key={keyObj.lower}
                          type="button"
                          onMouseDown={preventFocusLoss}
                          onClick={() => handleQwertySinhalaTap(keyObj)}
                          title={`${engLabel} → ${siMain}`}
                          className="relative flex-1 max-w-[74px] min-w-[28px] h-11 sm:h-12 rounded-lg bg-slate-800/95 hover:bg-slate-700 active:bg-emerald-600 active:scale-95 border border-slate-700 text-white flex flex-col items-center justify-center cursor-pointer transition-all px-1"
                        >
                          <span
                            className={`self-start font-mono text-[9px] sm:text-[10px] leading-none ${
                              phoneticShift ? 'text-amber-300 font-bold' : 'text-sky-300'
                            }`}
                          >
                            {engLabel}
                          </span>
                          <span className="text-sm sm:text-base font-bold text-white leading-none mt-0.5">
                            {siMain}
                          </span>
                          {showAltHint && (
                            <span className="hidden sm:inline absolute bottom-0.5 right-1 text-[9px] text-amber-300/75 leading-none">
                              {keyObj.hint}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {rowIdx === 2 && (
                      <button
                        type="button"
                        onMouseDown={preventFocusLoss}
                        onClick={handleBackspaceTarget}
                        className="px-2.5 sm:px-3.5 h-11 sm:h-12 rounded-lg bg-slate-800 hover:bg-amber-900/70 active:bg-amber-700 border border-slate-700 text-amber-200 text-xs font-bold inline-flex items-center justify-center cursor-pointer shrink-0"
                        title="මකන්න (Backspace)"
                      >
                        <Delete className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'alphabet' && (
            <>
              {/* Vowel Signs / Modifiers (පිල්ලම්) */}
              <div className="flex flex-wrap gap-1">
                {MODIFIER_KEYS.map((mod) => (
                  <button
                    key={mod.title}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(mod.value, mod.special)}
                    title={mod.title}
                    className="flex-1 min-w-[34px] sm:min-w-[38px] h-9 sm:h-10 rounded-lg bg-amber-950/60 hover:bg-amber-800/70 active:bg-amber-600 active:scale-95 border border-amber-500/40 text-amber-200 hover:text-white font-bold text-sm sm:text-base flex items-center justify-center cursor-pointer transition-all"
                  >
                    {mod.label}
                  </button>
                ))}
              </div>

              {/* Independent Vowels (ස්වර) */}
              <div className="flex flex-wrap gap-1">
                {VOWEL_KEYS.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(ch)}
                    className="flex-1 min-w-[34px] sm:min-w-[40px] h-9 sm:h-10 rounded-lg bg-sky-950/55 hover:bg-sky-800/70 active:bg-sky-600 active:scale-95 border border-sky-500/35 text-sky-100 font-bold text-sm sm:text-base flex items-center justify-center cursor-pointer transition-all"
                  >
                    {ch}
                  </button>
                ))}
              </div>

              {/* Consonants (ව්‍යංජන) */}
              <div className="space-y-1">
                {CONSONANT_ROWS.map((row, rIdx) => (
                  <div key={rIdx} className="grid grid-cols-6 sm:grid-cols-12 gap-1">
                    {row.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onMouseDown={preventFocusLoss}
                        onClick={() => insertDirectIntoTarget(ch)}
                        className="h-9 sm:h-10 rounded-lg bg-slate-800/95 hover:bg-slate-700 active:bg-emerald-600 active:scale-95 border border-slate-700 text-white font-bold text-sm sm:text-base flex items-center justify-center cursor-pointer transition-all"
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'english' && (
            <>
              {/* Digits */}
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1">
                {DIGIT_KEYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(d)}
                    className="h-10 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-emerald-600 active:scale-95 border border-slate-700 text-white font-mono font-bold text-base flex items-center justify-center cursor-pointer transition-all"
                  >
                    {d}
                  </button>
                ))}
              </div>

              {/* Symbols */}
              <div className="flex flex-wrap gap-1">
                {SYMBOL_KEYS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(sym)}
                    className="flex-1 min-w-[36px] h-9 rounded-lg bg-slate-900 hover:bg-slate-800 active:bg-emerald-600 border border-slate-700 text-slate-200 font-mono font-bold text-sm flex items-center justify-center cursor-pointer transition-all"
                  >
                    {sym}
                  </button>
                ))}
              </div>

              {/* Quick Units + Caps Toggle */}
              <div className="flex flex-wrap items-center gap-1">
                {UNIT_QUICK_TOKENS.map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onMouseDown={preventFocusLoss}
                    onClick={() => insertDirectIntoTarget(unit)}
                    className="px-2.5 h-9 rounded-lg bg-sky-950/60 hover:bg-sky-800/70 border border-sky-500/40 text-sky-200 font-mono font-bold text-xs cursor-pointer"
                  >
                    {unit}
                  </button>
                ))}
                <button
                  type="button"
                  onMouseDown={preventFocusLoss}
                  onClick={() => setEnglishCaps((c) => !c)}
                  className={`px-2.5 h-9 rounded-lg border text-xs font-bold cursor-pointer ml-auto ${
                    englishCaps
                      ? 'bg-amber-600 border-amber-400 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  {englishCaps ? 'ABC' : 'abc'}
                </button>
              </div>

              {/* English QWERTY */}
              <div className="space-y-1">
                {ENGLISH_QWERTY_ROWS.map((row, idx) => (
                  <div key={idx} className="flex justify-center gap-1">
                    {row.map((keyChar) => {
                      const out = englishCaps ? keyChar.toUpperCase() : keyChar;
                      return (
                        <button
                          key={keyChar}
                          type="button"
                          onMouseDown={preventFocusLoss}
                          onClick={() => insertDirectIntoTarget(out)}
                          className="flex-1 max-w-[56px] h-9 sm:h-10 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-emerald-600 border border-slate-700 text-white font-semibold text-sm flex items-center justify-center cursor-pointer"
                        >
                          {out}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Shared Bottom Action Bar */}
          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              id="kb-clear-btn"
              onMouseDown={preventFocusLoss}
              onClick={handleClearTarget}
              className="h-10 px-2.5 sm:px-3 rounded-xl bg-slate-800 hover:bg-rose-900/70 border border-slate-700 hover:border-rose-500/50 text-slate-300 hover:text-rose-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="කොටුව හිස් කරන්න (Clear)"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">හිස් කරන්න</span>
            </button>

            <button
              type="button"
              id="kb-space-btn"
              onMouseDown={preventFocusLoss}
              onClick={() => insertDirectIntoTarget(' ')}
              className="flex-1 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-emerald-600 border border-slate-600 text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <Space className="w-4 h-4" />
              <span>හිස්තැන (Space)</span>
            </button>

            <button
              type="button"
              id="kb-backspace-btn"
              onMouseDown={preventFocusLoss}
              onClick={handleBackspaceTarget}
              className="h-10 px-3 sm:px-4 rounded-xl bg-slate-800 hover:bg-amber-900/70 active:bg-amber-700 border border-slate-600 text-amber-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="අකුරක් මකන්න (Backspace)"
            >
              <Delete className="w-4 h-4" />
              <span>මකන්න</span>
            </button>

            <button
              type="button"
              id="kb-enter-btn"
              onMouseDown={preventFocusLoss}
              onClick={handleEnterTarget}
              className="h-10 px-3 sm:px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 border border-emerald-400/60 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="Enter"
            >
              <CornerDownLeft className="w-4 h-4" />
              <span>Enter</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
