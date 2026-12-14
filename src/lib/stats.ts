// Pure-ish computations over the local database, shared by UI screens, voice answers and reports.
import { db } from '../db/db';
import type { Habit, HabitLog, Transaction, WorkoutSet } from '../db/types';
import { addDays, endOfMonth, periodRange, rangeDays, startOfMonth, startOfWeek, today, type Period, diffDays } from './dates';
import { getSetting } from './settings';

export async function txInRange(from: string, to: string): Promise<Transaction[]> {
  return db.transactions.where('date').between(from, to, true, true).toArray();
}

export async function baseCurrency(): Promise<string> {
  return (await getSetting('currency')) as string;
}

/** Totals only count transactions in the base currency (other currencies are reported separately). */
export async function spendingSummary(period: Period, category?: string, ref = today()) {
  const { from, to } = periodRange(period, ref);
  const cur = await baseCurrency();
  const txs = await txInRange(from, to);
  const exp = txs.filter((t) => t.kind === 'expense' && (!category || t.category === category));
  const inc = txs.filter((t) => t.kind === 'income');
  const sum = (a: Transaction[]) => a.filter((t) => t.currency === cur).reduce((s, t) => s + t.amount, 0);
  const other: Record<string, number> = {};
  for (const t of exp) if (t.currency !== cur) other[t.currency] = (other[t.currency] ?? 0) + t.amount;
  const byCat: Record<string, number> = {};
  for (const t of exp) if (t.currency === cur) byCat[t.category] = (byCat[t.category] ?? 0) + t.amount;
  return { from, to, expense: sum(exp), income: sum(inc), count: exp.length, byCat, other, currency: cur, txs: exp };
}

export async function budgetStatus(ref = today()) {
  const budgets = await db.budgets.toArray();
  const { byCat, expense } = await spendingSummary('month', undefined, ref);
  const total = budgets.find((b) => b.category === '*');
  const dim = Number(endOfMonth(ref).slice(8));
  const dayOfMonth = Number(ref.slice(8));
  const rows = budgets.filter((b) => b.category !== '*').map((b) => ({
    category: b.category, limit: b.limit, spent: byCat[b.category] ?? 0,
    ratio: b.limit > 0 ? (byCat[b.category] ?? 0) / b.limit : 0,
  }));
  return {
    total: total ? { limit: total.limit, spent: expense, remaining: total.limit - expense, ratio: total.limit > 0 ? expense / total.limit : 0 } : null,
    rows,
    expectedRatio: dayOfMonth / dim, // pace: how much of the month has passed
  };
}

export type BudgetLevel = 'ok' | 'near' | 'over';
export const budgetLevel = (ratio: number): BudgetLevel => (ratio >= 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok');

export async function accountBalances() {
  const [accounts, txs] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
  return accounts.filter((a) => !a.archived).map((a) => {
    let bal = a.openingBalance;
    for (const t of txs) {
      if (t.currency !== a.currency) continue;
      if (t.accountId === a.id) bal += t.kind === 'income' ? t.amount : -t.amount;
      if (t.kind === 'transfer' && t.toAccountId === a.id) bal += t.amount;
    }
    return { ...a, balance: bal };
  });
}

export async function dailySpending(from: string, to: string) {
  const cur = await baseCurrency();
  const txs = await txInRange(from, to);
  const map: Record<string, number> = {};
  for (const d of rangeDays(from, to)) map[d] = 0;
  for (const t of txs) if (t.kind === 'expense' && t.currency === cur) map[t.date] = (map[t.date] ?? 0) + t.amount;
  return Object.entries(map).map(([date, value]) => ({ date, value }));
}

export async function monthlyTotals(months = 6, ref = today()) {
  const out: { month: string; expense: number; income: number }[] = [];
  const cur = await baseCurrency();
  let m = startOfMonth(ref);
  const keys: string[] = [];
  for (let i = 0; i < months; i++) { keys.unshift(m.slice(0, 7)); m = startOfMonth(addDays(m, -1)); }
  const txs = await txInRange(keys[0] + '-01', endOfMonth(ref));
  for (const k of keys) {
    const ts = txs.filter((t) => t.date.startsWith(k) && t.currency === cur);
    out.push({ month: k, expense: ts.filter((t) => t.kind === 'expense').reduce((s, t) => s + t.amount, 0), income: ts.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amount, 0) });
  }
  return out;
}

// ---------- habits ----------
export function habitDone(h: Habit, logs: HabitLog[], date: string): boolean {
  const l = logs.find((x) => x.habitId === h.id && x.date === date);
  return !!l && l.count >= h.targetPerDay;
}
export function habitStreak(h: Habit, logs: HabitLog[], ref = today()): number {
  const mine = logs.filter((l) => l.habitId === h.id);
  let d = ref;
  // today not done yet doesn't break the streak
  if (!habitDone(h, mine, d)) d = addDays(d, -1);
  let n = 0;
  while (habitDone(h, mine, d)) { n++; d = addDays(d, -1); }
  return n;
}
export function habitBestStreak(h: Habit, logs: HabitLog[]): number {
  const days = logs.filter((l) => l.habitId === h.id && l.count >= h.targetPerDay).map((l) => l.date).sort();
  let best = 0, cur = 0, prev = '';
  for (const d of days) { cur = prev && diffDays(d, prev) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
  return best;
}
export function habitRate(h: Habit, logs: HabitLog[], from: string, to: string): number {
  const start = new Date(h.createdAt);
  const created = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  const days = rangeDays(from > created ? from : created, to > today() ? today() : to);
  if (!days.length) return 0;
  return days.filter((d) => habitDone(h, logs, d)).length / days.length;
}

// ---------- fitness ----------
export const setVolume = (s: WorkoutSet) => s.reps * s.weight;
export const e1rm = (w: number, r: number) => (r <= 1 ? w : w * (1 + r / 30)); // Epley

export async function exerciseHistory(exerciseId: string) {
  const sets = await db.sets.where('exerciseId').equals(exerciseId).sortBy('createdAt');
  const byWorkout = new Map<string, WorkoutSet[]>();
  for (const s of sets) { const a = byWorkout.get(s.workoutId) ?? []; a.push(s); byWorkout.set(s.workoutId, a); }
  const sessions = [...byWorkout.entries()].map(([workoutId, ss]) => ({
    workoutId, date: ss[0].date, sets: ss,
    top: ss.reduce((m, s) => (s.weight > m.weight || (s.weight === m.weight && s.reps > m.reps) ? s : m), ss[0]),
    volume: ss.reduce((v, s) => v + setVolume(s), 0),
    best1rm: Math.max(...ss.map((s) => e1rm(s.weight, s.reps))),
  })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const pr = sets.length ? sets.reduce((m, s) => (s.weight > m.weight || (s.weight === m.weight && s.reps > m.reps) ? s : m), sets[0]) : null;
  return { sessions, pr, best1rm: sessions.length ? Math.max(...sessions.map((s) => s.best1rm)) : 0 };
}

export async function workoutStats(period: Period, ref = today()) {
  const { from, to } = periodRange(period, ref);
  const workouts = await db.workouts.where('date').between(from, to, true, true).toArray();
  const sets = await db.sets.where('date').between(from, to, true, true).toArray();
  const exercises = new Set(sets.map((s) => s.exerciseId));
  const days = new Set(workouts.filter((w) => sets.some((s) => s.workoutId === w.id)).map((w) => w.date));
  return { workouts: days.size, sets: sets.length, exercises: exercises.size, volume: sets.reduce((v, s) => v + setVolume(s), 0), from, to };
}

export async function weeklyWorkoutCounts(weeks = 8, ref = today()) {
  const out: { week: string; count: number; volume: number }[] = [];
  let ws = startOfWeek(ref);
  const starts: string[] = [];
  for (let i = 0; i < weeks; i++) { starts.unshift(ws); ws = addDays(ws, -7); }
  const sets = await db.sets.where('date').between(starts[0], addDays(starts[starts.length - 1], 6), true, true).toArray();
  for (const s of starts) {
    const e = addDays(s, 6);
    const ss = sets.filter((x) => x.date >= s && x.date <= e);
    out.push({ week: s, count: new Set(ss.map((x) => x.date)).size, volume: ss.reduce((v, x) => v + setVolume(x), 0) });
  }
  return out;
}

// ---------- tasks ----------
export async function taskStats(from: string, to: string) {
  const all = await db.tasks.toArray();
  const due = all.filter((t) => t.dueDate && t.dueDate >= from && t.dueDate <= to);
  const completed = all.filter((t) => t.completedAt && isoOf(t.completedAt) >= from && isoOf(t.completedAt) <= to);
  const overdue = all.filter((t) => t.status === 'open' && t.dueDate && t.dueDate < today() && t.dueDate >= from && t.dueDate <= to);
  const dueDone = due.filter((t) => t.status === 'done').length;
  return { due: due.length, completed: completed.length, overdue: overdue.length, productivity: due.length ? dueDone / due.length : completed.length ? 1 : 0 };
}
export function isoOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
