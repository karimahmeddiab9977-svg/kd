import { MONTHS_AR, MONTHS_EN, WEEKDAYS_AR, WEEKDAYS_EN, parseISODate, today, addDays } from './dates';
import type { Lang } from './i18n';

export function fmtNum(n: number, maxFrac = 2): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxFrac }).format(n);
}
export function fmtMoney(n: number, currency = 'EGP', lang: Lang = 'ar'): string {
  const v = fmtNum(Math.round(n * 100) / 100);
  if (currency === 'EGP') return lang === 'ar' ? `${v} ج.م` : `EGP ${v}`;
  return `${currency} ${v}`;
}
/** Spoken form for TTS (no symbols). */
export function sayMoney(n: number, currency = 'EGP', lang: Lang = 'ar'): string {
  const v = fmtNum(Math.round(n * 100) / 100);
  const names: Record<string, [string, string]> = {
    EGP: ['جنيه', 'pounds'], USD: ['دولار', 'dollars'], EUR: ['يورو', 'euros'], SAR: ['ريال', 'riyals'], AED: ['درهم', 'dirhams'],
  };
  const nm = names[currency] ?? [currency, currency];
  return `${v} ${lang === 'ar' ? nm[0] : nm[1]}`;
}
export function fmtDate(s: string, lang: Lang = 'ar', withWeekday = true, relative = true): string {
  const d = parseISODate(s);
  const t = today();
  if (!relative) { /* absolute dates for ranges */ }
  else if (s === t) return lang === 'ar' ? 'النهارده' : 'Today';
  else if (s === addDays(t, 1)) return lang === 'ar' ? 'بكرة' : 'Tomorrow';
  else if (s === addDays(t, -1)) return lang === 'ar' ? 'امبارح' : 'Yesterday';
  const wd = lang === 'ar' ? WEEKDAYS_AR[d.getDay()] : WEEKDAYS_EN[d.getDay()].slice(0, 3);
  const m = lang === 'ar' ? MONTHS_AR[d.getMonth()] : MONTHS_EN[d.getMonth()].slice(0, 3);
  const base = lang === 'ar' ? `${d.getDate()} ${m}` : `${m} ${d.getDate()}`;
  return withWeekday ? `${wd}، ${base}`.replace('،', lang === 'ar' ? '،' : ',') : base;
}
export function fmtLongDate(s: string, lang: Lang = 'ar'): string {
  const d = parseISODate(s);
  return lang === 'ar'
    ? `${WEEKDAYS_AR[d.getDay()]} ${d.getDate()} ${MONTHS_AR[d.getMonth()]}`
    : `${WEEKDAYS_EN[d.getDay()]}, ${MONTHS_EN[d.getMonth()]} ${d.getDate()}`;
}
export function fmtTime(t: string | null | undefined, lang: Lang = 'ar'): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const h12 = ((h + 11) % 12) + 1;
  const suffix = lang === 'ar' ? (h < 12 ? 'ص' : 'م') : h < 12 ? 'AM' : 'PM';
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
export function pct(a: number, b: number): number { return b <= 0 ? 0 : Math.round((a / b) * 100); }

/** Egyptian Arabic counted noun (forms.one is the full phrase, e.g. «مهمة واحدة»): 0 مهام, مهمتين, 3–10 مهام, 11+ مهمة. */
export function countAr(n: number, forms: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}
