// All dates are the device's local calendar days.
export const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function today(now: Date = new Date()): string { return toISODate(now); }
export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(s: string, n: number): string {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}
export function addMonths(s: string, n: number): string {
  const d = parseISODate(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISODate(d);
}
export function monthKey(s: string): string { return s.slice(0, 7); }
export function startOfMonth(s: string): string { return s.slice(0, 8) + '01'; }
export function endOfMonth(s: string): string {
  const d = parseISODate(startOfMonth(s));
  return toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
export function daysInMonth(s: string): number { return Number(endOfMonth(s).slice(8)); }
/** Week starts on Saturday (common in Egypt). */
export function startOfWeek(s: string, weekStart = 6): string {
  const d = parseISODate(s);
  const diff = (d.getDay() - weekStart + 7) % 7;
  return addDays(s, -diff);
}
export function weekday(s: string): number { return parseISODate(s).getDay(); }
export function diffDays(a: string, b: string): number {
  return Math.round((parseISODate(a).getTime() - parseISODate(b).getTime()) / 86400000);
}
export function rangeDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export type Period = 'today' | 'yesterday' | 'week' | 'last_week' | 'month' | 'last_month' | 'year' | 'all';
export function periodRange(p: Period, ref: string = today()): { from: string; to: string } {
  switch (p) {
    case 'today': return { from: ref, to: ref };
    case 'yesterday': { const y = addDays(ref, -1); return { from: y, to: y }; }
    case 'week': return { from: startOfWeek(ref), to: addDays(startOfWeek(ref), 6) };
    case 'last_week': { const s = addDays(startOfWeek(ref), -7); return { from: s, to: addDays(s, 6) }; }
    case 'month': return { from: startOfMonth(ref), to: endOfMonth(ref) };
    case 'last_month': { const s = addMonths(startOfMonth(ref), -1); return { from: s, to: endOfMonth(s) }; }
    case 'year': return { from: ref.slice(0, 4) + '-01-01', to: ref.slice(0, 4) + '-12-31' };
    case 'all': return { from: '0000-01-01', to: '9999-12-31' };
  }
}

export const WEEKDAYS_AR = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
export const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function nowTime(d = new Date()): string { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
