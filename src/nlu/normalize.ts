// Text normalization for Egyptian Arabic + English.
//
// prepare(text) returns two strings with IDENTICAL length so regex match indices in `norm`
// can be used to slice the human-readable `display` text (e.g. to extract a task title).
//  - display: diacritics/tatweel removed, Arabic-Indic digits → Latin, number words → digits
//  - norm:    display with 1:1 letter folding (أإآٱ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي) and lowercase

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function digitsToLatin(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (c) => {
    const i = AR_DIGITS.indexOf(c);
    return String(i >= 0 ? i : FA_DIGITS.indexOf(c));
  }).replace(/٫/g, '.').replace(/٬/g, ',');
}

export function stripMarks(s: string): string {
  // harakat, tanween, shadda, sukun, superscript alef, tatweel
  return s.replace(/[ً-ٰٟـ]/g, '');
}

export function foldLetters(s: string): string {
  let out = '';
  for (const ch of s) {
    switch (ch) {
      case 'أ': case 'إ': case 'آ': case 'ٱ': out += 'ا'; break;
      case 'ى': out += 'ي'; break;
      case 'ة': out += 'ه'; break;
      case 'ؤ': out += 'و'; break;
      case 'ئ': out += 'ي'; break;
      case 'گ': out += 'ك'; break;
      default: out += ch.toLowerCase().length === 1 ? ch.toLowerCase() : ch;
    }
  }
  return out;
}

/** Full normalization for keyword matching (no length guarantee needed). */
export function norm(s: string): string {
  return foldLetters(stripMarks(digitsToLatin(s))).replace(/[؟?!.,،؛;:"'«»()]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------- number words ----------
// values keyed by normalized form
const UNITS: Record<string, number> = {
  'صفر': 0, 'واحد': 1, 'واحده': 1, 'اتنين': 2, 'اثنين': 2, 'اتنان': 2, 'اثنان': 2,
  'تلاته': 3, 'ثلاثه': 3, 'تلات': 3, 'ثلاث': 3, 'تلت': 3,
  'اربعه': 4, 'اربع': 4, 'اربعة': 4, 'خمسه': 5, 'خمس': 5, 'سته': 6, 'ست': 6, 'سبعه': 7, 'سبع': 7,
  'تمانيه': 8, 'تمنيه': 8, 'ثمانيه': 8, 'تمن': 8, 'تمان': 8, 'تسعه': 9, 'تسع': 9, 'عشره': 10, 'عشر': 10,
  'حداشر': 11, 'احداشر': 11, 'اتناشر': 12, 'اطناشر': 12, 'تلتاشر': 13, 'اربعتاشر': 14, 'اربعطاشر': 14,
  'خمستاشر': 15, 'خمسطاشر': 15, 'ستاشر': 16, 'سطاشر': 16, 'سبعتاشر': 17, 'سبعطاشر': 17,
  'تمنتاشر': 18, 'تمنطاشر': 18, 'تسعتاشر': 19, 'تسعطاشر': 19,
  'عشرين': 20, 'تلاتين': 30, 'ثلاثين': 30, 'اربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70,
  'تمانين': 80, 'ثمانين': 80, 'تسعين': 90,
  'ميه': 100, 'مية': 100, 'مائه': 100, 'ميت': 100, 'ميتين': 200, 'مييتين': 200,
  'تلتميه': 300, 'ثلاثمائه': 300, 'تلاتميه': 300, 'ربعميه': 400, 'اربعميه': 400, 'اربعمائه': 400,
  'خمسميه': 500, 'خمسمائه': 500, 'ستميه': 600, 'سبعميه': 700, 'تمنميه': 800, 'تسعميه': 900,
  'الفين': 2000, 'الفان': 2000,
  'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
  'eleven': 11, 'twelve': 12, 'fifteen': 15, 'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50,
  'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90, 'hundred': 100,
};
const MULT: Record<string, number> = {
  'الف': 1000, 'الاف': 1000, 'تلاف': 1000, 'آلاف': 1000, 'k': 1000, 'thousand': 1000,
  'مليون': 1_000_000, 'ملايين': 1_000_000, 'million': 1_000_000,
};
const FRACTIONS: Record<string, number> = { 'ونص': 0.5, 'نص': 0.5, 'وربع': 0.25, 'ربع': 0.25 };
// words that are number-words but usually mean something else in context
const AMBIGUOUS_AFTER: Record<string, string[]> = {
  'ميه': ['شربت', 'فاتوره', 'كوبايه', 'كوبايتين', 'ازازه', 'بشرب', 'اشرب', 'حمام', 'drink'],
  'مية': ['شربت', 'فاتوره', 'كوبايه', 'كوبايتين', 'ازازه', 'بشرب', 'اشرب', 'drink'],
};
// "ست" = 6 but also "lady"; only treat as number next to a numeric context — keep it simple: skip "ست" unless followed by multiplier
const COUNT_NOUN = /^(?:مجموع|سيت|عد|كيلو|جنيه|مرات|مره|ايام|ساعات|كوباي|صفح|دقاي|اسابيع|شهور|ريب|تكرار)/;
const WEAK_UNITS = new Set(['ست', 'تلت', 'ربع', 'نص', 'عشر', 'سبع', 'تسع', 'خمس', 'اربع', 'تلات', 'ثلاث', 'تمن', 'تمان']);

function wordValue(w: string): number | null {
  const f = foldLetters(w);
  if (/^\d+(\.\d+)?$/.test(f)) return Number(f);
  if (/^\d+(\.\d+)?k$/.test(f)) return Number(f.slice(0, -1)) * 1000;
  if (f in UNITS) return UNITS[f];
  return null;
}

/**
 * Replace spelled-out numbers with digits: "ميه وخمسين" → "150", "20 ألف" → "20000",
 * "تلات تلاف" → "3000", "خمسة وعشرين" → "25", "2 ونص" → "2.5". Whitespace-tokenized.
 */
export function wordsToNumbers(text: string): string {
  const tokens = text.split(/(\s+)/); // keep separators
  const words: { w: string; sep: string }[] = [];
  for (let i = 0; i < tokens.length; i += 2) words.push({ w: tokens[i], sep: tokens[i + 1] ?? '' });

  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const start = i;
    let total = 0;
    let current = 0;
    let lastAdded = Infinity;
    let lastWasMult = false;
    let any = false;
    let conjAt = -1; // index of a standalone "و" we tentatively consumed
    while (i < words.length) {
      const f = foldLetters(words[i].w);
      let w = f;
      let conj = conjAt >= 0;
      if (any && !conj && w.startsWith('و') && w.length > 1 && !(w in UNITS) && !(w in MULT)) { w = w.slice(1); conj = true; }
      if (any && conjAt < 0 && w === 'و') { conjAt = i; i++; continue; }
      const prev = i > 0 ? foldLetters(words[i - 1].w) : '';
      if ((f === 'ميه' || f === 'مية') && AMBIGUOUS_AFTER[f]?.includes(prev)) break;
      if (!any && WEAK_UNITS.has(w)) {
        const next = i + 1 < words.length ? foldLetters(words[i + 1].w) : '';
        if (!(next in MULT) && !COUNT_NOUN.test(next)) break;
      }
      if (any && conj && w in FRACTIONS) {
        current += FRACTIONS[w];
        conjAt = -1; i++; continue;
      }
      if (w in MULT && !(conj && w !== f)) {
        if (!any && w === 'k') break;
        if (conj) break; // "... و الف" – keep separate
        total += (any ? current || 1 : 1) * MULT[w];
        current = 0;
        lastAdded = MULT[w];
        lastWasMult = true;
        any = true; i++; continue;
      }
      const v = wordValue(w);
      if (v === null) break;
      if (any) {
        if (!conj) break;
        const isDigit = /^\d/.test(w);
        if (isDigit && !lastWasMult) break;
        const joinable = v < lastAdded || (lastAdded < 10 && v >= 20 && v < 100 && v % 10 === 0);
        if (!joinable) break;
      }
      current += v;
      lastAdded = v;
      lastWasMult = false;
      conjAt = -1;
      any = true; i++;
    }
    if (conjAt >= 0) i = conjAt; // the "و" did not join anything: give it back
    if (any) {
      const value = total + current;
      out.push(String(Math.round(value * 100) / 100) + (words[i - 1]?.sep ?? ''));
    } else {
      out.push(words[start].w + words[start].sep);
      i = start + 1;
    }
  }
  return out.join('');
}

export interface Prepared { raw: string; display: string; norm: string }

export function prepare(text: string): Prepared {
  let s = stripMarks(digitsToLatin(text)).replace(/\s+/g, ' ').trim();
  // split glued forms like "350ج" / "ل45" / "بـ200" → "350 ج", "ل 45", "ب 200"
  s = s.replace(/(\d)([؀-ۿ])/g, '$1 $2').replace(/([؀-ۿ])(\d)/g, '$1 $2');
  s = s.replace(/(\d),(\d{3})/g, '$1$2');
  s = wordsToNumbers(s);
  const n = foldLetters(s);
  return { raw: text, display: s, norm: n };
}

/** tokens for fuzzy comparisons: drops ال prefix, punctuation, short stop words */
const STOP = new Set(['ال', 'في', 'من', 'علي', 'على', 'عن', 'ل', 'و', 'يا', 'دي', 'ده', 'دا', 'اللي', 'the', 'a', 'to', 'of', 'my', 'and', 'اني', 'ان', 'مهمه']);
export function tokens(s: string): string[] {
  return norm(s).split(' ')
    .map((w) => w.replace(/^(وال|بال|لل|فال|ال)(?=..)/, ''))
    .filter((w) => w && !STOP.has(w));
}
export function similarity(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  let hit = 0;
  for (const x of ta) if (tb.some((y) => y === x || (x.length > 3 && y.length > 3 && (y.startsWith(x) || x.startsWith(y))))) hit++;
  return hit / Math.min(ta.length, tb.length) * (hit / Math.max(ta.length, tb.length)) ** 0.25;
}
