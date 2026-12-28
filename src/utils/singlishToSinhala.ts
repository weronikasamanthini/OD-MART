// Real-time Sri Lankan Singlish (English keyboard) -> Sinhala Unicode phonetic transliterator
// Designed to run incrementally on every keystroke as well as on pasted Singlish phrases.

const SINHALA_CONSONANTS = new Set<string>([
  'ක', 'ඛ', 'ග', 'ඝ', 'ඟ',
  'ච', 'ඡ', 'ජ', 'ඣ', 'ඤ',
  'ට', 'ඨ', 'ඩ', 'ඪ', 'ණ', 'ඬ',
  'ත', 'ථ', 'ද', 'ධ', 'න', 'ඳ',
  'ප', 'ඵ', 'බ', 'භ', 'ම', 'ඹ',
  'ය', 'ර', 'ල', 'ව',
  'ශ', 'ෂ', 'ස', 'හ', 'ළ', 'ෆ',
]);

const HALANTA = '\u0DCA';
const ZWJ = '\u200D';

const BASIC_CONSONANT_MAP: Record<string, string> = {
  k: 'ක',
  K: 'ඛ',
  g: 'ග',
  G: 'ඝ',
  c: 'ච',
  C: 'ඡ',
  j: 'ජ',
  J: 'ඣ',
  t: 'ට',
  T: 'ට',
  d: 'ද',
  D: 'ඩ',
  n: 'න',
  N: 'ණ',
  p: 'ප',
  P: 'ඵ',
  f: 'ෆ',
  F: 'ෆ',
  b: 'බ',
  B: 'භ',
  m: 'ම',
  y: 'ය',
  Y: 'ය',
  r: 'ර',
  l: 'ල',
  L: 'ළ',
  v: 'ව',
  V: 'ව',
  w: 'ව',
  W: 'ව',
  s: 'ස',
  S: 'ෂ',
  h: 'හ',
  q: 'ක',
  Q: 'ක',
  z: 'ස',
  Z: 'ස',
};

const INDEPENDENT_VOWEL_MAP: Record<string, string> = {
  a: 'අ',
  A: 'ආ',
  i: 'ඉ',
  I: 'ඊ',
  u: 'උ',
  U: 'ඌ',
  e: 'එ',
  E: 'ඒ',
  o: 'ඔ',
  O: 'ඕ',
};

const HALANTA_VOWEL_SIGN_MAP: Record<string, string> = {
  a: '',
  A: '\u0DCF',
  i: '\u0DD2',
  I: '\u0DD3',
  u: '\u0DD4',
  U: '\u0DD6',
  e: '\u0DD9',
  E: '\u0DDA',
  o: '\u0DDC',
  O: '\u0DDD',
};

function isConsonant(ch: string | undefined): boolean {
  return Boolean(ch && SINHALA_CONSONANTS.has(ch));
}

export function transliterateSinglishToSinhala(input: string): string {
  if (!input || !/[A-Za-z]/.test(input)) return input;

  let out = '';

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    // Keep non-ASCII-letter characters untouched (existing Sinhala, digits, spaces, symbols)
    if (!/[A-Za-z]/.test(ch)) {
      out += ch;
      continue;
    }

    const len = out.length;
    const last1 = len >= 1 ? out[len - 1] : '';
    const last2 = len >= 2 ? out[len - 2] : '';

    // 1. Out ends with Consonant + Halanta (e.g. ක්, ප්, ට්, ච්, ස්, න්...)
    if (last1 === HALANTA && isConsonant(last2)) {
      // Special digraph modifier rules on halanta consonant
      if (ch === 'h' || ch === 'H') {
        if (last2 === 'ට' && len >= 4 && out[len - 3] === HALANTA && out[len - 4] === 'ත') {
          // ත්ට් + h -> ත්ත් (e.g. biththara -> බිත්තර)
          out = out.slice(0, -2) + 'ත' + HALANTA;
          continue;
        }
        if (last2 === 'ච') {
          // ch -> ච්
          continue;
        }
        if (last2 === 'ට') {
          out = out.slice(0, -2) + 'ත' + HALANTA;
          continue;
        }
        if (last2 === 'ත') {
          out = out.slice(0, -2) + 'ථ' + HALANTA;
          continue;
        }
        if (last2 === 'ද') {
          // dh -> ද් (standard Sinhala Singlish for dental d, while D -> ඩ්)
          out = out.slice(0, -2) + 'ද' + HALANTA;
          continue;
        }
        if (last2 === 'ඩ') {
          out = out.slice(0, -2) + 'ඪ' + HALANTA;
          continue;
        }
        if (last2 === 'ක') {
          out = out.slice(0, -2) + 'ඛ' + HALANTA;
          continue;
        }
        if (last2 === 'ග') {
          out = out.slice(0, -2) + 'ඝ' + HALANTA;
          continue;
        }
        if (last2 === 'ප') {
          // ph -> ෆ්
          out = out.slice(0, -2) + 'ෆ' + HALANTA;
          continue;
        }
        if (last2 === 'බ') {
          out = out.slice(0, -2) + 'භ' + HALANTA;
          continue;
        }
        if (last2 === 'ස') {
          // sh -> ශ්
          out = out.slice(0, -2) + 'ශ' + HALANTA;
          continue;
        }
        if (last2 === 'ශ') {
          // shh -> ෂ්
          out = out.slice(0, -2) + 'ෂ' + HALANTA;
          continue;
        }
      }

      // ck -> ක් (e.g. chicken, packet, block)
      if ((ch === 'k' || ch === 'K') && last2 === 'ච') {
        out = out.slice(0, -2) + 'ක' + HALANTA;
        continue;
      }

      // Rakaransaya (්‍ර): consonant + r (except ර/හ)
      if (ch === 'r' && last2 !== 'ර' && last2 !== 'හ') {
        out = out + ZWJ + 'ර' + HALANTA;
        continue;
      }

      // Yansaya (්‍ය): consonant + y (except ය/ර)
      if (ch === 'y' && last2 !== 'ය' && last2 !== 'ර') {
        out = out + ZWJ + 'ය' + HALANTA;
        continue;
      }

      // Apply vowel to halanta consonant
      if (ch in HALANTA_VOWEL_SIGN_MAP) {
        out = out.slice(0, -1) + HALANTA_VOWEL_SIGN_MAP[ch];
        continue;
      }
    }

    // 2. Out ends with a bare Consonant (inherent 'a' vowel, e.g. ප, ක, ර)
    if (isConsonant(last1)) {
      if (ch === 'a') {
        out += '\u0DCF'; // ා (long aa)
        continue;
      }
      if (ch === 'e') {
        out += '\u0DD0'; // ැ (ae, e.g. පැකට්, කැකුළු)
        continue;
      }
      if (ch === 'u') {
        out += '\u0DDE'; // ෞ (au)
        continue;
      }
      if (ch === 'i') {
        out += '\u0DDB'; // ෛ
        continue;
      }
    }

    // 3. Long vowel extensions after Consonant + Vowel Sign
    if (last1 === '\u0DD0' && ch === 'e') {
      // ැ + e -> ෑ (aee, e.g. කෑම)
      out = out.slice(0, -1) + '\u0DD1';
      continue;
    }
    if (last1 === '\u0DD2' && ch === 'i') {
      // ි + i -> ී (ii, e.g. සීනි)
      out = out.slice(0, -1) + '\u0DD3';
      continue;
    }
    if (last1 === '\u0DD4' && ch === 'u') {
      // ු + u -> ූ (uu, e.g. ලූනු)
      out = out.slice(0, -1) + '\u0DD6';
      continue;
    }
    if (last1 === '\u0DD9' && ch === 'e') {
      // ෙ + e -> ේ (ee, e.g. තේ, සේනි)
      out = out.slice(0, -1) + '\u0DDA';
      continue;
    }
    if (last1 === '\u0DD9' && ch === 'i') {
      // ෙ + i -> ෛ
      out = out.slice(0, -1) + '\u0DDB';
      continue;
    }
    if (last1 === '\u0DDC' && ch === 'o') {
      // ො + o -> ෝ (oo, e.g. කිලෝ, සෝඩා)
      out = out.slice(0, -1) + '\u0DDD';
      continue;
    }
    if (last1 === '\u0DDC' && ch === 'u') {
      // ො + u -> ෞ
      out = out.slice(0, -1) + '\u0DDE';
      continue;
    }

    // 4. Long / Diphthong Independent Vowel transitions
    if (last1 === 'අ' && ch === 'a') {
      out = out.slice(0, -1) + 'ආ';
      continue;
    }
    if (last1 === 'අ' && ch === 'e') {
      out = out.slice(0, -1) + 'ඇ';
      continue;
    }
    if (last1 === 'ඇ' && ch === 'e') {
      out = out.slice(0, -1) + 'ඈ';
      continue;
    }
    if (last1 === 'ඉ' && ch === 'i') {
      out = out.slice(0, -1) + 'ඊ';
      continue;
    }
    if (last1 === 'උ' && ch === 'u') {
      out = out.slice(0, -1) + 'ඌ';
      continue;
    }
    if (last1 === 'එ' && ch === 'e') {
      out = out.slice(0, -1) + 'ඒ';
      continue;
    }
    if (last1 === 'එ' && ch === 'i') {
      out = out.slice(0, -1) + 'ඓ';
      continue;
    }
    if (last1 === 'ඔ' && ch === 'o') {
      out = out.slice(0, -1) + 'ඕ';
      continue;
    }
    if (last1 === 'ඔ' && ch === 'u') {
      out = out.slice(0, -1) + 'ඖ';
      continue;
    }

    // 5. Special standalone letters (Anusvara, Visarga, R-vowel)
    if (ch === 'x' || ch === 'X' || ch === 'M') {
      out += 'ං';
      continue;
    }
    if (ch === 'H') {
      out += 'ඃ';
      continue;
    }
    if (ch === 'R') {
      out += 'ඍ';
      continue;
    }

    // 6. Independent Vowel start
    if (ch in INDEPENDENT_VOWEL_MAP) {
      out += INDEPENDENT_VOWEL_MAP[ch];
      continue;
    }

    // 7. New Consonant + Halanta
    if (ch in BASIC_CONSONANT_MAP) {
      out += BASIC_CONSONANT_MAP[ch] + HALANTA;
      continue;
    }

    out += ch;
  }

  return out;
}
