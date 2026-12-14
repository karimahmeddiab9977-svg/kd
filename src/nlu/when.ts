// Date & time expressions in Egyptian Arabic / English. Works on `norm` text (letters folded).
import { addDays, addMonths, pad, parseISODate, toISODate, weekday } from '../lib/dates';

export interface WhenResult {
  date: string | null;
  time: string | null;
  spans: [number, number][]; // char ranges in norm text that expressed the date/time
  explicitDate: boolean;
}

const WEEKDAY_WORDS: [RegExp, number][] = [
  [/(?:يوم\s+)?(?:ال)?(?:حد|احد)(?![؀-ۿ])/, 0],
  [/(?:يوم\s+)?(?:ال)?(?:اتنين|اثنين)(?![؀-ۿ])/, 1],
  [/(?:يوم\s+|ال)(?:تلات|ثلاثاء|تلاتاء|ثلاث)(?![؀-ۿ])/, 2],
  [/(?:يوم\s+|ال)(?:اربع|اربعاء|اربعا)(?![؀-ۿ])/, 3],
  [/(?:يوم\s+)?(?:ال)?خميس/, 4],
  [/(?:يوم\s+)?(?:ال)?جمعه(?![؀-ۿ])/, 5],
  [/(?:يوم\s+)?(?:ال)?سبت/, 6],
  [/\b(?:on\s+)?sunday\b/, 0], [/\b(?:on\s+)?monday\b/, 1], [/\b(?:on\s+)?tuesday\b/, 2], [/\b(?:on\s+)?wednesday\b/, 3],
  [/\b(?:on\s+)?thursday\b/, 4], [/\b(?:on\s+)?friday\b/, 5], [/\b(?:on\s+)?saturday\b/, 6],
];
const NEXT_WORD = /^\s*(?:الجاي|اللي\s+جاي|القادم|الجايه|next)/;

function find(re: RegExp, s: string): { i: number; m: RegExpExecArray } | null {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m: RegExpExecArray | null;
  while ((m = g.exec(s))) {
    // require a word boundary before Arabic matches (avoid matching inside words)
    const before = s[m.index - 1];
    if (!before || /[\s(،,]/.test(before) || /^(?:ب|ل|و)$/.test(before) && (!s[m.index - 2] || /\s/.test(s[m.index - 2]))) return { i: m.index, m };
  }
  return null;
}

export function parseWhen(n: string, now = new Date()): WhenResult {
  const base = toISODate(now);
  const spans: [number, number][] = [];
  let date: string | null = null;
  let time: string | null = null;

  const take = (re: RegExp, fn: (m: RegExpExecArray) => string | null): boolean => {
    if (date) return false;
    const r = find(re, n);
    if (!r) return false;
    const d = fn(r.m);
    if (!d) return false;
    date = d;
    spans.push([r.i, r.i + r.m[0].length]);
    return true;
  };

  take(/بعد\s+بكر[هاة]|بعد\s+بكرا|day after tomorrow/, () => addDays(base, 2)) ||
  take(/(?:ال)?نهارد[هة]|انهارد[هة]|النهار\s+ده|today|tonight|بالليل\s+النهارده/, () => base) ||
  take(/بكر[هاة]|بكرا|tomorrow/, () => addDays(base, 1)) ||
  take(/امبارح|امس|yesterday/, () => addDays(base, -1)) ||
  take(/اول\s+امبارح/, () => addDays(base, -2)) ||
  take(/بعد\s+(\d+)\s+(?:ايام|يوم)|in\s+(\d+)\s+days?/, (m) => addDays(base, Number(m[1] ?? m[2]))) ||
  take(/بعد\s+اسبوع|(?:ال)?اسبوع\s+(?:الجاي|اللي\s+جاي)|next\s+week/, () => addDays(base, 7)) ||
  take(/(?:ال)?شهر\s+(?:الجاي|اللي\s+جاي)|next\s+month/, () => addMonths(base.slice(0, 8) + '01', 1)) ||
  take(/(\d{1,2})\s*[/\-]\s*(\d{1,2})(?:\s*[/\-]\s*(\d{2,4}))?/, (m) => {
    const d = Number(m[1]), mo = Number(m[2]);
    if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
    let y = m[3] ? Number(m[3]) : now.getFullYear();
    if (y < 100) y += 2000;
    let iso = `${y}-${pad(mo)}-${pad(d)}`;
    if (!m[3] && iso < base) iso = `${y + 1}-${pad(mo)}-${pad(d)}`;
    return iso;
  }) ||
  take(/يوم\s+(\d{1,2})(?!\s*(?:ساعه|دقيقه|كيلو|عده|مجموع))/, (m) => {
    const d = Number(m[1]);
    if (d < 1 || d > 31) return null;
    let iso = base.slice(0, 8) + pad(d);
    if (iso < base) iso = addMonths(base.slice(0, 8) + pad(d), 1);
    return iso;
  });

  if (!date) {
    for (const [re, wd] of WEEKDAY_WORDS) {
      const r = find(re, n);
      if (!r) continue;
      let delta = (wd - weekday(base) + 7) % 7;
      if (delta === 0) delta = 7; // "يوم الخميس" said on Thursday → next Thursday
      let end = r.i + r.m[0].length;
      const after = n.slice(end);
      const nx = NEXT_WORD.exec(after);
      if (nx) { end += nx[0].length; if (delta < 7) delta += 0; }
      date = addDays(base, delta);
      spans.push([r.i, end]);
      break;
    }
  }

  // ---- time ----
  const tm = /(?:(?:ال)?ساع[هة]\s*|at\s+|على\s+|علي\s+)?(\d{1,2}(?:\.(?:5|25|75)(?!\d))?)(?:\s*[:.]\s*(\d{2}))?(\s*(?:و\s*نص|ونص|الا\s*ربع|وربع|و\s*ربع|الا\s*تلت|وتلت))?(\s*(?:الصبح|صباحا|ص|الضهر|بالليل|مساء|مساءا|م|بليل|العصر|المغرب|العشا|بعد\s+الضهر|am|pm|a\.m|p\.m)(?![\u0600-\u06FFa-z]))?/;
  const timeRe = new RegExp(tm.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = timeRe.exec(n))) {
    const hasMarker = /ساع|at\s/.test(m[0]) || m[2] || m[4] || m[3] || m[1].includes('.');
    if (!hasMarker) continue;
    // must not be an amount/weight/reps (e.g. "على 40 كيلو")
    const after = n.slice(m.index + m[0].length, m.index + m[0].length + 8);
    if (/^\s*(?:كيلو|كجم|kg|عد|مر|جنيه|ج\b|دولار|مجموع|سيت|ريب|الف|%)/.test(after)) continue;
    if (/^(?:على|علي)/.test(m[0].trim()) && !m[4] && !m[2] && !m[3]) continue;
    const hf = Number(m[1]);
    let h = Math.floor(hf);
    let min = m[2] ? Number(m[2]) : Math.round((hf - h) * 60);
    if (h > 23 || min > 59) continue;
    const frac = (m[3] || '').replace(/\s/g, '');
    if (frac === 'ونص') min = 30;
    else if (frac === 'وربع') min = 15;
    else if (frac === 'وتلت') min = 20;
    else if (frac === 'الاربع') { h -= 1; min = 45; }
    else if (frac === 'الاتلت') { h -= 1; min = 40; }
    const mark = (m[4] || '').trim();
    const pm = /بالليل|مساء|^م$|بليل|العصر|المغرب|العشا|الضهر|pm|p\.m/.test(mark);
    const am = /الصبح|صباح|^ص$|am|a\.m/.test(mark);
    if (h <= 12) {
      if (pm && h < 12) h += 12;
      else if (am && h === 12) h = 0;
      else if (!pm && !am) {
        // Egyptian habit: "الساعة 5" almost always means 5 PM; 7–11 depends on time of day
        if (h >= 1 && h <= 6) h += 12;
        else if (h >= 7 && h <= 11) {
          const d = date ?? base;
          if (d === base && now.getHours() >= h) h += 12;
        }
      }
    }
    time = `${pad(h)}:${pad(min)}`;
    spans.push([m.index, m.index + m[0].length]);
    break;
  }
  // "الصبح" / "بالليل" alone without number don't set a time.
  return { date, time, spans, explicitDate: date !== null };
}

/** Remove spans from text (same-length display/norm strings). */
export function cut(text: string, spans: [number, number][]): string {
  const sorted = [...spans].sort((a, b) => b[0] - a[0]);
  let s = text;
  for (const [a, b] of sorted) s = s.slice(0, a) + ' ' + s.slice(b);
  return s.replace(/\s+/g, ' ').trim();
}

export function isValidISO(s: string): boolean {
  const d = parseISODate(s);
  return toISODate(d) === s;
}
