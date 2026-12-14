import { db } from '../db/db';
import { addDays, periodRange, today } from '../lib/dates';
import { habitBestStreak, habitRate, spendingSummary, taskStats, workoutStats } from '../lib/stats';
import { catLabel } from '../lib/categories';
import { countAr, sayMoney } from '../lib/format';
import type { Lang } from '../lib/i18n';

export interface Report {
  period: 'week' | 'month';
  from: string; to: string;
  tasks: { completed: number; overdue: number; due: number; productivity: number };
  fitness: { workouts: number; sets: number; exercises: number; volume: number; prevWorkouts: number; prevVolume: number };
  finance: { expense: number; income: number; prevExpense: number; byCat: [string, number][]; biggest: { note: string; amount: number; category: string; date: string }[]; currency: string };
  habits: { name: string; rate: number; best: number; missed: number }[];
  attention: { ar: string; en: string }[];
}

export async function buildReport(period: 'week' | 'month', ref = today()): Promise<Report> {
  const cur = periodRange(period, ref);
  const prevRef = period === 'week' ? addDays(cur.from, -1) : addDays(cur.from, -1);
  const prev = periodRange(period, prevRef);
  const [t, w, wp, f, fp, habits, logs] = await Promise.all([
    taskStats(cur.from, cur.to), workoutStats(period, ref), workoutStats(period, prevRef),
    spendingSummary(period, undefined, ref), spendingSummary(period, undefined, prevRef),
    db.habits.filter((h) => !h.archived).toArray(), db.habitLogs.toArray(),
  ]);
  void prev;
  const upto = cur.to > today() ? today() : cur.to;
  const habitRows = habits.map((h) => {
    const rate = habitRate(h, logs, cur.from, upto);
    const days = Math.max(1, Math.round((new Date(upto).getTime() - new Date(cur.from).getTime()) / 86400000) + 1);
    return { name: h.name, rate, best: habitBestStreak(h, logs), missed: Math.round(days * (1 - rate)) };
  });
  const biggest = [...f.txs].filter((x) => x.currency === f.currency).sort((a, b) => b.amount - a.amount).slice(0, 3)
    .map((x) => ({ note: x.note, amount: x.amount, category: x.category, date: x.date }));
  const attention: Report['attention'] = [];
  if (t.overdue > 0) attention.push({ ar: `عندك ${countAr(t.overdue, { one: 'مهمة واحدة', two: 'مهمتين', few: 'مهام', many: 'مهمة' })} متأخرة`, en: `${t.overdue} overdue tasks` });
  if (fp.expense > 0 && f.expense > fp.expense * 1.2) attention.push({ ar: `مصاريفك زادت ${Math.round((f.expense / fp.expense - 1) * 100)}% عن الفترة اللي فاتت`, en: `Spending up ${Math.round((f.expense / fp.expense - 1) * 100)}% vs previous period` });
  if (wp.workouts > 0 && w.workouts < wp.workouts) attention.push({ ar: 'اتمرنت أقل من الفترة اللي فاتت', en: 'Fewer workouts than the previous period' });
  for (const h of habitRows) if (h.rate < 0.5 && habits.length) attention.push({ ar: `عادة «${h.name}» محتاجة اهتمام`, en: `Habit "${h.name}" needs attention` });
  return {
    period, from: cur.from, to: cur.to,
    tasks: t,
    fitness: { workouts: w.workouts, sets: w.sets, exercises: w.exercises, volume: w.volume, prevWorkouts: wp.workouts, prevVolume: wp.volume },
    finance: { expense: f.expense, income: f.income, prevExpense: fp.expense, byCat: Object.entries(f.byCat).sort((a, b) => b[1] - a[1]), biggest, currency: f.currency },
    habits: habitRows,
    attention,
  };
}

const TASK_F = { one: 'مهمة واحدة', two: 'مهمتين', few: 'مهام', many: 'مهمة' };
const TIME_F = { one: 'مرة واحدة', two: 'مرتين', few: 'مرات', many: 'مرة' };

export function reportSpeech(r: Report, lang: Lang): string {
  const ar = lang === 'ar';
  const p = r.period === 'week' ? (ar ? 'الأسبوع ده' : 'This week') : ar ? 'الشهر ده' : 'This month';
  const parts: string[] = [];
  parts.push(ar ? (r.tasks.completed ? `${p}: خلصت ${countAr(r.tasks.completed, TASK_F)}` : `${p}: مخلصتش مهام`) : `${p}: you completed ${r.tasks.completed} tasks`);
  if (r.tasks.overdue) parts.push(ar ? `وعندك ${countAr(r.tasks.overdue, TASK_F)} متأخرة` : `${r.tasks.overdue} are overdue`);
  parts.push(ar ? (r.fitness.workouts ? `اتمرنت ${countAr(r.fitness.workouts, TIME_F)}` : 'ماتمرنتش') : `you trained ${r.fitness.workouts} times`);
  parts.push(ar ? `وصرفت ${sayMoney(r.finance.expense, r.finance.currency)}` : `and spent ${sayMoney(r.finance.expense, r.finance.currency, 'en')}`);
  if (r.finance.byCat[0]) parts.push(ar ? `أكتر حاجة صرفت عليها ${catLabel(r.finance.byCat[0][0])}` : `mostly on ${catLabel(r.finance.byCat[0][0], 'en')}`);
  if (r.habits.length) {
    const avg = Math.round((r.habits.reduce((s, h) => s + h.rate, 0) / r.habits.length) * 100);
    parts.push(ar ? `والتزامك بالعادات ${avg}%` : `habit completion ${avg}%`);
  }
  return parts.join(ar ? '، ' : ', ') + '.';
}
