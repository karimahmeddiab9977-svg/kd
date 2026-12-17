// Executes validated actions against the local database. Replies are produced ONLY from what the
// database confirms (records written / read back), never from what the parser guessed.
import { db } from '../db/db';
import type { Change, Exercise, Task, Transaction, Habit } from '../db/types';
import { uid } from '../lib/ids';
import type { Action, Clarification } from './actions';
import { addDays, addMonths, periodRange, today, type Period } from '../lib/dates';
import { catLabel, HABIT_TEMPLATES } from '../lib/categories';
import { countAr, fmtDate, fmtTime, sayMoney, fmtNum } from '../lib/format';
import { accountBalances, budgetLevel, budgetStatus, exerciseHistory, habitStreak, spendingSummary, workoutStats } from '../lib/stats';
import { similarity, tokens, norm } from '../nlu/normalize';
import { getSettings } from '../lib/settings';

const SETS_F = { one: 'مجموعة واحدة', two: 'مجموعتين', few: 'مجموعات', many: 'مجموعة' };
const EX_F = { one: 'تمرين واحد', two: 'تمرينين', few: 'تمارين', many: 'تمرين' };
const TIMES_F = { one: 'مرة واحدة', two: 'مرتين', few: 'مرات', many: 'مرة' };
const TASKS_F = { one: 'مهمة واحدة', two: 'مهمتين', few: 'مهام', many: 'مهمة' };
import { buildReport, reportSpeech } from './reports';

export interface Bi { ar: string; en: string }
const R = (ar: string, en: string): Bi => ({ ar, en });

export interface ConvState {
  lastActionType?: string;
  lastTaskId?: string;
  lastTxIds?: string[];
  activeExercise?: { id: string; weight?: number } | null;
}

export interface ExecResult {
  ok: boolean;
  reply: Bi;
  changes: Change[];
  confirm?: Bi; // needs explicit confirmation (e.g. possible duplicate) before running with force
  clarify?: Clarification;
  data?: unknown;
}

const fail = (reply: Bi): ExecResult => ({ ok: false, reply, changes: [] });
const PERIOD_AR: Record<Period, string> = { today: 'النهارده', yesterday: 'امبارح', week: 'الأسبوع ده', last_week: 'الأسبوع اللي فات', month: 'الشهر ده', last_month: 'الشهر اللي فات', year: 'السنة دي', all: 'من الأول' };
const PERIOD_EN: Record<Period, string> = { today: 'today', yesterday: 'yesterday', week: 'this week', last_week: 'last week', month: 'this month', last_month: 'last month', year: 'this year', all: 'in total' };

async function resolveAccount(hint?: string): Promise<string | null> {
  const s = await getSettings();
  if (!hint) return s.defaultAccount || null;
  const byId = await db.accounts.get(hint);
  if (byId) return byId.id;
  const byType = (await db.accounts.where('type').equals(hint).toArray()).filter((a) => !a.archived);
  return byType[0]?.id ?? s.defaultAccount ?? null;
}

async function findTask(a: { query?: string; ref?: 'last' }, st: ConvState, includeDone = false): Promise<Task | 'ambiguous' | null> {
  if (a.ref === 'last' && !a.query) return st.lastTaskId ? (await db.tasks.get(st.lastTaskId)) ?? null : null;
  const pool = (await db.tasks.toArray()).filter((t) => includeDone || t.status === 'open');
  const scored = pool.map((t) => ({ t, s: similarity(a.query ?? '', t.title) })).filter((x) => x.s >= 0.45).sort((x, y) => y.s - x.s);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[1].s === scored[0].s && scored[0].s < 1) return 'ambiguous';
  return scored[0].t;
}

export async function findExerciseByName(q: string): Promise<Exercise | null> {
  const direct = await db.exercises.get(q);
  if (direct) return direct;
  const all = await db.exercises.toArray();
  const nq = norm(q);
  const exact = all.find((e) => norm(e.name) === nq || norm(e.nameAr) === nq || e.aliases.some((x) => norm(x) === nq));
  if (exact) return exact;
  const best = all.map((e) => ({ e, s: Math.max(similarity(q, e.name), similarity(q, e.nameAr), ...e.aliases.map((x) => similarity(q, x))) })).sort((a, b) => b.s - a.s)[0];
  return best && best.s >= 0.6 ? best.e : null;
}

async function findHabit(q: string): Promise<Habit | null> {
  const all = (await db.habits.toArray()).filter((h) => !h.archived);
  const nq = norm(q);
  const exact = all.find((h) => norm(h.name) === nq || h.keywords.some((k) => norm(k) === nq));
  if (exact) return exact;
  const scored = all.map((h) => ({ h, s: Math.max(similarity(q, h.name), ...h.keywords.map((k) => similarity(q, k))) })).sort((a, b) => b.s - a.s);
  return scored[0] && scored[0].s >= 0.5 ? scored[0].h : null;
}

async function activeWorkout(create: boolean, changes: Change[]) {
  const w = await db.workouts.where('status').equals('active').first();
  if (w) {
    // auto-close a session left open from a previous day
    if (w.date !== today()) {
      changes.push({ table: 'workouts', id: w.id, before: { ...w } });
      await db.workouts.update(w.id, { status: 'done', endedAt: w.endedAt ?? w.startedAt });
    } else return w;
  }
  if (!create) return null;
  const nw = { id: uid('w'), date: today(), startedAt: Date.now(), endedAt: null, status: 'active' as const };
  await db.workouts.add(nw);
  changes.push({ table: 'workouts', id: nw.id, before: null });
  return nw;
}


export async function execute(a: Action, st: ConvState, opts: { force?: boolean } = {}): Promise<ExecResult> {
  const changes: Change[] = [];
  switch (a.type) {
    // ================= FINANCE =================
    case 'add_expense': case 'add_income': {
      const kind = a.type === 'add_expense' ? 'expense' : 'income';
      const s = await getSettings();
      const currency = a.currency || s.currency;
      if (!opts.force) {
        const recent = await db.transactions.where('createdAt').above(Date.now() - 3 * 60 * 1000).toArray();
        const dup = recent.find((t) => t.kind === kind && t.amount === a.amount && t.category === a.category && t.date === a.date && t.currency === currency);
        if (dup) return { ok: false, changes, reply: R('', ''), confirm: R(`سجلت نفس المبلغ ده (${sayMoney(a.amount, currency)} ${catLabel(a.category)}) من شوية. أسجله تاني؟`, `You logged the same ${sayMoney(a.amount, currency, 'en')} (${catLabel(a.category, 'en')}) a moment ago. Log it again?`) };
      }
      const tx: Transaction = {
        id: uid('t'), kind, amount: a.amount, currency, category: a.category, accountId: await resolveAccount(a.account),
        note: a.note || '', date: a.date || today(), createdAt: Date.now(), source: 'voice',
      };
      await db.transactions.add(tx);
      const saved = await db.transactions.get(tx.id);
      if (!saved) return fail(R('حصلت مشكلة ومتسجلش.', 'Something went wrong; nothing was saved.'));
      changes.push({ table: 'transactions', id: tx.id, before: null });
      st.lastTxIds = [tx.id];
      let warn = R('', '');
      if (kind === 'expense' && currency === s.currency) {
        const b = await budgetStatus();
        const row = b.rows.find((r) => r.category === a.category);
        if (row && budgetLevel(row.ratio) !== 'ok') warn = budgetLevel(row.ratio) === 'over'
          ? R(` تنبيه: عديت ميزانية ${catLabel(a.category)}.`, ` Heads up: you're over your ${catLabel(a.category, 'en')} budget.`)
          : R(` خلي بالك: استهلكت ${Math.round(row.ratio * 100)}% من ميزانية ${catLabel(a.category)}.`, ` Note: ${Math.round(row.ratio * 100)}% of your ${catLabel(a.category, 'en')} budget is used.`);
        else if (b.total && budgetLevel(b.total.ratio) !== 'ok') warn = budgetLevel(b.total.ratio) === 'over'
          ? R(' تنبيه: عديت ميزانية الشهر.', " Heads up: you're over this month's budget.")
          : R(` خلي بالك: فاضلك ${sayMoney(b.total.remaining, currency)} من ميزانية الشهر.`, ` Note: ${sayMoney(b.total.remaining, currency, 'en')} left in this month's budget.`);
      }
      const what = R(saved.note || catLabel(saved.category), saved.note || catLabel(saved.category, 'en'));
      const dateTxt = saved.date !== today() ? R(` (${fmtDate(saved.date, 'ar')})`, ` (${fmtDate(saved.date, 'en')})`) : R('', '');
      return {
        ok: true, changes, data: { tx: saved },
        reply: kind === 'expense'
          ? R(`تمام، سجلت ${sayMoney(saved.amount, currency)} ${what.ar}${dateTxt.ar}.${warn.ar}`, `Done, logged ${sayMoney(saved.amount, currency, 'en')} for ${what.en}${dateTxt.en}.${warn.en}`)
          : R(`تمام، سجلت دخل ${sayMoney(saved.amount, currency)}${dateTxt.ar}.`, `Done, logged ${sayMoney(saved.amount, currency, 'en')} income${dateTxt.en}.`),
      };
    }
    case 'pay_recurring': {
      const all = (await db.recurring.toArray()).filter((r) => r.active);
      const best = all.map((r) => ({ r, s: similarity(a.query, r.title) })).sort((x, y) => y.s - x.s)[0];
      if (!best || best.s < 0.45) {
        return execute({ type: 'add_expense', amount: a.amount ?? 0, category: 'installments', note: a.query, date: a.date }, st, opts);
      }
      const r = best.r;
      const amount = a.amount ?? r.amount;
      const s = await getSettings();
      const tx: Transaction = { id: uid('t'), kind: 'expense', amount, currency: s.currency, category: r.category, accountId: r.accountId ?? (await resolveAccount()), note: r.title, date: a.date, createdAt: Date.now(), source: 'voice', recurringId: r.id };
      await db.transactions.add(tx);
      changes.push({ table: 'transactions', id: tx.id, before: null });
      changes.push({ table: 'recurring', id: r.id, before: { ...r } });
      const paidCount = r.paidCount + 1;
      const done = r.installment && r.totalCount !== null && paidCount >= r.totalCount;
      await db.recurring.update(r.id, { paidCount, lastPaidMonth: a.date.slice(0, 7), active: !done });
      st.lastTxIds = [tx.id];
      const left = r.installment && r.totalCount ? r.totalCount - paidCount : null;
      return { ok: true, changes, reply: R(
        `تمام، سجلت ${r.title} ${sayMoney(amount, s.currency)}.${left !== null ? left > 0 ? ` فاضل ${left} أقساط.` : ' مبروك، كده خلصت كل الأقساط!' : ''}`,
        `Done, recorded ${r.title}: ${sayMoney(amount, s.currency, 'en')}.${left !== null ? left > 0 ? ` ${left} installments left.` : ' That was the last installment!' : ''}`) };
    }
    case 'query_spending': {
      const sm = await spendingSummary(a.period, a.category);
      const per = R(PERIOD_AR[a.period], PERIOD_EN[a.period]);
      if (a.kind === 'income') {
        return { ok: true, changes, data: sm, reply: R(`إجمالي دخلك ${per.ar} ${sayMoney(sm.income, sm.currency)}.`, `Your income ${per.en} is ${sayMoney(sm.income, sm.currency, 'en')}.`) };
      }
      const other = Object.entries(sm.other).map(([c, v]) => sayMoney(v, c)).join(' و ');
      const otherEn = Object.entries(sm.other).map(([c, v]) => sayMoney(v, c, 'en')).join(' and ');
      if (sm.count === 0) return { ok: true, changes, data: sm, reply: a.category
        ? R(`مفيش مصاريف ${catLabel(a.category)} مسجلة ${per.ar}.`, `No ${catLabel(a.category, 'en')} expenses recorded ${per.en}.`)
        : R(`مفيش مصاريف مسجلة ${per.ar}.`, `No expenses recorded ${per.en}.`) };
      if (a.category) return { ok: true, changes, data: sm, reply: R(
        `صرفت على ${catLabel(a.category)} ${per.ar} ${sayMoney(sm.expense, sm.currency)}${other ? ` و ${other}` : ''}.`,
        `You spent ${sayMoney(sm.expense, sm.currency, 'en')} on ${catLabel(a.category, 'en')} ${per.en}${otherEn ? ` and ${otherEn}` : ''}.`) };
      const top = Object.entries(sm.byCat).sort((x, y) => y[1] - x[1])[0];
      return { ok: true, changes, data: sm, reply: R(
        `إجمالي مصاريفك ${per.ar} ${sayMoney(sm.expense, sm.currency)}${other ? ` و ${other}` : ''}.${top && a.period !== 'today' ? ` أكتر حاجة: ${catLabel(top[0])} بـ ${sayMoney(top[1], sm.currency)}.` : ''}`,
        `Your total spending ${per.en} is ${sayMoney(sm.expense, sm.currency, 'en')}${otherEn ? ` and ${otherEn}` : ''}.${top && a.period !== 'today' ? ` Biggest: ${catLabel(top[0], 'en')} at ${sayMoney(top[1], sm.currency, 'en')}.` : ''}`) };
    }
    case 'query_budget': {
      const b = await budgetStatus();
      const cur = (await getSettings()).currency;
      if (a.category) {
        const row = b.rows.find((r) => r.category === a.category);
        if (!row) return { ok: true, changes, reply: R(`مفيش ميزانية متحددة لـ ${catLabel(a.category)}.`, `No budget set for ${catLabel(a.category, 'en')}.`) };
        return { ok: true, changes, reply: R(`فاضلك ${sayMoney(row.limit - row.spent, cur)} من ميزانية ${catLabel(a.category)} (صرفت ${sayMoney(row.spent, cur)} من ${sayMoney(row.limit, cur)}).`, `${sayMoney(row.limit - row.spent, cur, 'en')} left of your ${catLabel(a.category, 'en')} budget.`) };
      }
      if (!b.total) return { ok: true, changes, reply: R('لسه محددتش ميزانية للشهر. تقدر تحددها من صفحة الفلوس.', "You haven't set a monthly budget yet. You can set one in Finance.") };
      const rem = b.total.remaining;
      return { ok: true, changes, reply: rem >= 0
        ? R(`فاضلك ${sayMoney(rem, cur)} من ميزانية الشهر. صرفت ${Math.round(b.total.ratio * 100)}% لحد دلوقتي.`, `${sayMoney(rem, cur, 'en')} left in this month's budget (${Math.round(b.total.ratio * 100)}% used).`)
        : R(`عديت ميزانية الشهر بـ ${sayMoney(-rem, cur)}.`, `You're ${sayMoney(-rem, cur, 'en')} over this month's budget.`) };
    }
    case 'query_balance': {
      const bals = await accountBalances();
      const total = bals.reduce((s, x) => s + (x.currency === 'EGP' ? x.balance : 0), 0);
      const parts = bals.filter((x) => x.balance !== 0).map((x) => `${x.name} ${sayMoney(x.balance, x.currency)}`);
      return { ok: true, changes, reply: R(`إجمالي رصيدك المسجل ${sayMoney(total)}${parts.length ? ': ' + parts.join('، ') : ''}.`, `Your recorded balance is ${sayMoney(total, 'EGP', 'en')}.`) };
    }

    // ================= TASKS =================
    case 'add_task': {
      const t: Task = {
        id: uid('k'), title: a.title.trim(), category: (a.category as Task['category']) ?? 'personal', priority: a.priority ?? 2,
        dueDate: a.dueDate ?? null, dueTime: a.dueTime ?? null, reminder: !!a.reminder || !!a.dueTime,
        recurrence: a.recurrence ? { freq: a.recurrence, interval: 1 } : null, subtasks: [], status: 'open', completedAt: null,
        createdAt: Date.now(), updatedAt: Date.now(),
      };
      if (t.recurrence && !t.dueDate) t.dueDate = today();
      await db.tasks.add(t);
      if (!(await db.tasks.get(t.id))) return fail(R('حصلت مشكلة ومتسجلتش المهمة.', 'The task was not saved.'));
      changes.push({ table: 'tasks', id: t.id, before: null });
      st.lastTaskId = t.id;
      const when = t.dueDate ? R(` ${fmtDate(t.dueDate, 'ar', false)}${t.dueTime ? ' الساعة ' + fmtTime(t.dueTime, 'ar') : ''}`, ` for ${fmtDate(t.dueDate, 'en', false)}${t.dueTime ? ' at ' + fmtTime(t.dueTime, 'en') : ''}`) : R('', '');
      const rem = t.reminder && t.dueTime ? R('، وهفكرك في ميعادها', ", and I'll remind you") : R('', '');
      return { ok: true, changes, data: { task: t }, reply: R(`تمام، ضفت مهمة «${t.title}»${when.ar}${rem.ar}.`, `Added "${t.title}"${when.en}${rem.en}.`) };
    }
    case 'complete_task': {
      const t = await findTask(a, st);
      if (t === 'ambiguous') return fail(R('في أكتر من مهمة شبه بعض، قولي اسمها بالظبط.', 'Several tasks match — say the exact name.'));
      if (!t) return fail(a.query ? R(`ملقتش مهمة مفتوحة اسمها «${a.query}».`, `I couldn't find an open task called "${a.query}".`) : R('مش عارف تقصد أنهي مهمة.', "I'm not sure which task you mean."));
      if (t.status === 'done') return fail(R(`المهمة «${t.title}» متعلّمة خلصانة أصلاً.`, `"${t.title}" is already done.`));
      changes.push({ table: 'tasks', id: t.id, before: { ...t } });
      await db.tasks.update(t.id, { status: 'done', completedAt: Date.now(), updatedAt: Date.now() });
      const next = await spawnNextOccurrence(t, changes);
      st.lastTaskId = t.id;
      return { ok: true, changes, reply: R(`برافو! خلصت «${t.title}».${next ? ` المرة الجاية ${fmtDate(next, 'ar', false)}.` : ''}`, `Nice! "${t.title}" is done.${next ? ` Next one: ${fmtDate(next, 'en', false)}.` : ''}`) };
    }
    case 'reschedule_task': {
      const t = await findTask(a, st);
      if (t === 'ambiguous') return fail(R('في أكتر من مهمة شبه بعض، قولي اسمها بالظبط.', 'Several tasks match — say the exact name.'));
      if (!t) return fail(R('مش عارف أنهي مهمة أأجلها. قولي اسمها.', 'Which task should I move? Say its name.'));
      changes.push({ table: 'tasks', id: t.id, before: { ...t } });
      await db.tasks.update(t.id, { dueDate: a.dueDate, dueTime: a.dueTime ?? t.dueTime, reminded: false, updatedAt: Date.now() });
      st.lastTaskId = t.id;
      return { ok: true, changes, reply: R(`تمام، أجلت «${t.title}» لـ ${fmtDate(a.dueDate, 'ar')}.`, `Moved "${t.title}" to ${fmtDate(a.dueDate, 'en')}.`) };
    }
    case 'delete_task': {
      const t = await findTask(a, st, true);
      if (t === 'ambiguous') return fail(R('في أكتر من مهمة شبه بعض، قولي اسمها بالظبط.', 'Several tasks match — say the exact name.'));
      if (!t) return fail(R('ملقتش المهمة دي.', "I couldn't find that task."));
      if (!opts.force) return { ok: false, changes, reply: R('', ''), confirm: R(`متأكد إنك عايز تمسح مهمة «${t.title}»؟`, `Delete the task "${t.title}"?`) };
      changes.push({ table: 'tasks', id: t.id, before: { ...t } });
      await db.tasks.delete(t.id);
      return { ok: true, changes, reply: R(`اتمسحت مهمة «${t.title}».`, `Deleted "${t.title}".`) };
    }
    case 'list_tasks': {
      const all = (await db.tasks.where('status').equals('open').toArray());
      const t0 = today();
      let list: Task[];
      let label: Bi;
      if (a.period === 'today') { list = all.filter((t) => t.dueDate === t0 || (t.dueDate && t.dueDate < t0)); label = R('النهارده', 'today'); }
      else if (a.period === 'tomorrow') { list = all.filter((t) => t.dueDate === addDays(t0, 1)); label = R('بكرة', 'tomorrow'); }
      else if (a.period === 'week') { const r = periodRange('week'); list = all.filter((t) => t.dueDate && t.dueDate <= r.to); label = R('الأسبوع ده', 'this week'); }
      else if (a.period === 'overdue') { list = all.filter((t) => t.dueDate && t.dueDate < t0); label = R('متأخرة', 'overdue'); }
      else { list = all; label = R('', ''); }
      list.sort((x, y) => (x.priority - y.priority) || ((x.dueTime ?? '99') < (y.dueTime ?? '99') ? -1 : 1));
      if (!list.length) return { ok: true, changes, data: { tasks: [] }, reply: R(`مفيش مهام ${label.ar}. استمتع بيومك!`, `No tasks ${label.en}.`) };
      if (list.length === 1) st.lastTaskId = list[0].id;
      const names = list.slice(0, 5).map((t) => t.title + (t.dueDate && t.dueDate < t0 ? ' (متأخرة)' : ''));
      return { ok: true, changes, data: { tasks: list }, reply: R(
        `عندك ${list.length} ${list.length === 1 ? 'مهمة' : 'مهام'} ${label.ar}: ${names.join('، ')}${list.length > 5 ? ' وغيرهم' : ''}.`,
        `You have ${list.length} task${list.length === 1 ? '' : 's'} ${label.en}: ${list.slice(0, 5).map((t) => t.title).join(', ')}.`) };
    }

    // ================= CALENDAR =================
    case 'add_event': {
      const ev = { id: uid('e'), title: a.title, date: a.date, time: a.time ?? null, kind: a.kind, reminder: !!a.time, createdAt: Date.now() };
      await db.events.add(ev);
      changes.push({ table: 'events', id: ev.id, before: null });
      return { ok: true, changes, data: { event: ev }, reply: R(
        `تمام، سجلت «${ev.title}» ${fmtDate(ev.date, 'ar', false)}${ev.time ? ' الساعة ' + fmtTime(ev.time, 'ar') : ''}.`,
        `Added "${ev.title}" ${fmtDate(ev.date, 'en', false)}${ev.time ? ' at ' + fmtTime(ev.time, 'en') : ''}.`) };
    }
    case 'list_agenda': {
      const [events, tasks, rec] = await Promise.all([
        db.events.where('date').equals(a.date).toArray(),
        db.tasks.where('dueDate').equals(a.date).filter((t) => t.status === 'open').toArray(),
        db.recurring.filter((r) => r.active).toArray(),
      ]);
      const pay = rec.filter((r) => r.dayOfMonth === Number(a.date.slice(8)) && r.lastPaidMonth !== a.date.slice(0, 7));
      const items = [
        ...events.sort((x, y) => ((x.time ?? '') < (y.time ?? '') ? -1 : 1)).map((e) => `${e.title}${e.time ? ' ' + fmtTime(e.time, 'ar') : ''}`),
        ...tasks.map((t) => t.title), ...pay.map((p) => p.title),
      ];
      const d = R(fmtDate(a.date, 'ar', false), fmtDate(a.date, 'en', false));
      if (!items.length) return { ok: true, changes, reply: R(`مفيش حاجة في جدولك ${d.ar}.`, `Nothing on your schedule ${d.en}.`) };
      return { ok: true, changes, reply: R(`${d.ar} عندك: ${items.slice(0, 6).join('، ')}.`, `${d.en}: ${items.slice(0, 6).join(', ')}.`) };
    }

    // ================= FITNESS =================
    case 'start_workout': {
      const existing = await activeWorkout(false, changes);
      if (existing) return { ok: true, changes, reply: R('التمرين شغال بالفعل. قولي بتلعب إيه.', 'Your workout is already running. Tell me the exercise.') };
      await activeWorkout(true, changes);
      st.activeExercise = null;
      return { ok: true, changes, reply: R('يلا بينا! بدأت التمرين. قولي أول تمرين.', "Let's go! Workout started. What's the first exercise?") };
    }
    case 'start_exercise': {
      let ex = await findExerciseByName(a.exercise);
      if (!ex) {
        const name = a.exercise.trim();
        ex = { id: uid('ex-'), name, nameAr: name, aliases: [norm(name)], muscle: 'other', equipment: 'other', defaultRest: 90, custom: true };
        await db.exercises.add(ex);
        changes.push({ table: 'exercises', id: ex.id, before: null });
      }
      await activeWorkout(true, changes);
      const h = await exerciseHistory(ex.id);
      const prev = h.sessions.filter((s) => s.date < today()).pop();
      const weight = a.weight ?? prev?.top.weight;
      st.activeExercise = { id: ex.id, weight };
      const prevTxt = prev
        ? R(` آخر مرة (${fmtDate(prev.date, 'ar', false)}): ${countAr(prev.sets.length, SETS_F)}، أعلى وزن ${fmtNum(prev.top.weight)} كيلو × ${prev.top.reps}.`, ` Last time (${fmtDate(prev.date, 'en', false)}): ${prev.sets.length} sets, top ${fmtNum(prev.top.weight)} kg × ${prev.top.reps}.`)
        : R(' أول مرة تسجله.', ' First time logging it.');
      return { ok: true, changes, data: { exercise: ex, prev }, reply: R(`تمام، ${ex.nameAr}.${prevTxt.ar}${ex.custom && changes.some((c) => c.table === 'exercises') ? ' ضفته كتمرين جديد.' : ''}`, `${ex.name}.${prevTxt.en}`) };
    }
    case 'log_set': {
      let exId = a.exercise ?? st.activeExercise?.id;
      if (!exId) return { ok: false, changes, reply: R('', ''), clarify: { type: 'clarify', ask: R('المجموعة دي لأنهي تمرين؟', 'Which exercise?'), partial: { ...a }, field: 'exercise' } };
      let ex = await db.exercises.get(exId);
      if (!ex) { const f = await findExerciseByName(exId); if (f) { ex = f; exId = f.id; } }
      if (!ex) return fail(R('مش لاقي التمرين ده.', "I can't find that exercise."));
      const w = await activeWorkout(true, changes);
      const inWorkout = await db.sets.where('workoutId').equals(w!.id).toArray();
      const sameEx = inWorkout.filter((s) => s.exerciseId === exId).sort((x, y) => x.order - y.order);
      let weight = a.weight ?? (st.activeExercise?.id === exId ? st.activeExercise.weight : undefined) ?? sameEx[sameEx.length - 1]?.weight;
      if (weight === undefined) {
        if (ex.equipment === 'bodyweight') weight = 0;
        else return { ok: false, changes, reply: R('', ''), clarify: { type: 'clarify', ask: R('على كام كيلو؟', 'What weight (kg)?'), partial: { ...a, exercise: exId }, field: 'amount' } };
      }
      const h = await exerciseHistory(exId);
      const prevMax = h.pr ? h.pr.weight : 0;
      const count = Math.max(1, Math.min(a.count ?? 1, 20));
      let order = sameEx.length;
      for (let i = 0; i < count; i++) {
        const set = { id: uid('s'), workoutId: w!.id, exerciseId: exId, date: today(), order: ++order, reps: a.reps, weight, createdAt: Date.now() + i };
        await db.sets.add(set);
        changes.push({ table: 'sets', id: set.id, before: null });
      }
      st.activeExercise = { id: exId, weight };
      const total = (await db.sets.where('workoutId').equals(w!.id).filter((s) => s.exerciseId === exId).count());
      const pr = h.pr && weight > prevMax ? R(' رقم قياسي جديد! 🔥', ' New personal record! 🔥') : R('', '');
      const wTxt = weight > 0 ? R(` على ${fmtNum(weight)} كيلو`, ` at ${fmtNum(weight)} kg`) : R('', '');
      return { ok: true, changes, reply: count > 1
        ? R(`تم تسجيل ${ex.nameAr}: ${countAr(count, SETS_F)} × ${a.reps} عدات${wTxt.ar}.${pr.ar}`, `Logged ${ex.name}: ${count} × ${a.reps}${wTxt.en}.${pr.en}`)
        : R(`تم، المجموعة ${total}: ${a.reps} عدات${wTxt.ar}.${pr.ar}`, `Set ${total}: ${a.reps} reps${wTxt.en}.${pr.en}`) };
    }
    case 'set_weight': {
      if (!st.activeExercise) return { ok: false, changes, reply: R('', ''), clarify: { type: 'clarify', ask: R('الوزن ده لأنهي تمرين؟', 'Which exercise is that weight for?'), partial: { type: 'start_exercise', weight: a.weight }, field: 'exercise' } };
      st.activeExercise = { ...st.activeExercise, weight: a.weight };
      const ex = await db.exercises.get(st.activeExercise.id);
      return { ok: true, changes, reply: R(`تمام، الوزن الجديد في ${ex?.nameAr ?? 'التمرين'} ${fmtNum(a.weight)} كيلو.`, `Got it, ${fmtNum(a.weight)} kg for ${ex?.name ?? 'this exercise'}.`) };
    }
    case 'finish_workout': {
      const w = await db.workouts.where('status').equals('active').first();
      if (!w) return fail(R('مفيش تمرين شغال دلوقتي.', "There's no active workout."));
      changes.push({ table: 'workouts', id: w.id, before: { ...w } });
      await db.workouts.update(w.id, { status: 'done', endedAt: Date.now() });
      const sets = await db.sets.where('workoutId').equals(w.id).toArray();
      st.activeExercise = null;
      const mins = Math.max(1, Math.round((Date.now() - w.startedAt) / 60000));
      const vol = sets.reduce((v, s) => v + s.reps * s.weight, 0);
      const exs = new Set(sets.map((s) => s.exerciseId)).size;
      // mark gym habit, if the user has one
      const gym = (await db.habits.toArray()).find((h) => !h.archived && h.keywords.some((k) => ['جيم', 'gym'].includes(norm(k))));
      if (gym && sets.length) await logHabitInternal(gym, 1, changes);
      return { ok: true, changes, reply: R(
        `عاش! خلصت التمرين: ${countAr(exs, EX_F)}، ${countAr(sets.length, SETS_F)}، حجم ${fmtNum(vol)} كيلو في ${mins} دقيقة.`,
        `Great job! ${exs} exercises, ${sets.length} sets, ${fmtNum(vol)} kg volume in ${mins} min.`) };
    }
    case 'query_exercise': {
      const ex = await findExerciseByName(a.exercise);
      if (!ex) return fail(R('مش لاقي التمرين ده.', "I can't find that exercise."));
      const h = await exerciseHistory(ex.id);
      if (!h.sessions.length) return { ok: true, changes, reply: R(`لسه مسجلتش ${ex.nameAr} قبل كده.`, `You haven't logged ${ex.name} yet.`) };
      const last = h.sessions[h.sessions.length - 1];
      return { ok: true, changes, data: h, reply: R(
        `آخر مرة ${ex.nameAr} كانت ${fmtDate(last.date, 'ar', false)}: ${countAr(last.sets.length, SETS_F)}، أعلى وزن ${fmtNum(last.top.weight)} كيلو × ${last.top.reps}. رقمك القياسي ${fmtNum(h.pr!.weight)} كيلو × ${h.pr!.reps}.`,
        `Last ${ex.name}: ${fmtDate(last.date, 'en', false)}, ${last.sets.length} sets, top ${fmtNum(last.top.weight)} kg × ${last.top.reps}. PR: ${fmtNum(h.pr!.weight)} kg × ${h.pr!.reps}.`) };
    }
    case 'query_workouts': {
      const s = await workoutStats(a.period);
      return { ok: true, changes, data: s, reply: R(`${s.workouts ? `اتمرنت ${countAr(s.workouts, TIMES_F)}` : 'ماتمرنتش'} ${PERIOD_AR[a.period]}${s.sets ? `، ${countAr(s.sets, SETS_F)}` : ''}.`, `You trained ${s.workouts} times ${PERIOD_EN[a.period]}, ${s.sets} sets.`) };
    }
    case 'log_body': {
      const d = today();
      const existing = await db.body.where('date').equals(d).first();
      const prev = (await db.body.orderBy('date').filter((b) => b.date < d && b.weight != null).last());
      if (existing) {
        changes.push({ table: 'body', id: existing.id, before: { ...existing } });
        await db.body.update(existing.id, { ...(a.weight !== undefined ? { weight: a.weight } : {}), ...(a.waist !== undefined ? { waist: a.waist } : {}) });
      } else {
        const row = { id: uid('b'), date: d, weight: a.weight ?? null, waist: a.waist ?? null };
        await db.body.add(row);
        changes.push({ table: 'body', id: row.id, before: null });
      }
      if (a.weight === undefined) return { ok: true, changes, reply: R(`سجلت مقاس الوسط ${a.waist} سم.`, `Logged waist ${a.waist} cm.`) };
      const diff = prev?.weight != null ? a.weight - prev.weight : null;
      return { ok: true, changes, reply: R(
        `سجلت وزنك ${fmtNum(a.weight)} كيلو.${diff !== null && diff !== 0 ? ` ${diff > 0 ? 'زيادة' : 'نقص'} ${fmtNum(Math.abs(diff), 1)} كيلو عن آخر مرة.` : ''}`,
        `Logged ${fmtNum(a.weight)} kg.${diff !== null && diff !== 0 ? ` ${diff > 0 ? '+' : '−'}${fmtNum(Math.abs(diff), 1)} kg since last time.` : ''}`) };
    }

    // ================= HABITS =================
    case 'log_habit': {
      const h = await findHabit(a.habit);
      if (!h) {
        const tpl = HABIT_TEMPLATES.find((t) => similarity(a.habit, t.name) >= 0.5 || t.keywords.some((k) => tokens(a.habit).includes(norm(k))));
        const name = tpl?.name ?? a.habit;
        return { ok: false, changes, reply: R('', ''), confirm: R(`معندكش عادة اسمها «${name}». أضيفها وأعلّم عليها النهارده؟`, `You don't have a habit called "${name}". Add it and mark today?`), data: { followUp: [{ type: 'add_habit', name }, { type: 'log_habit', habit: name, count: a.count }] } };
      }
      const log = await logHabitInternal(h, a.count ?? 1, changes);
      const logs = await db.habitLogs.where('habitId').equals(h.id).toArray();
      const streak = habitStreak(h, logs);
      const progress = h.targetPerDay > 1 ? R(` (${log.count}/${h.targetPerDay})`, ` (${log.count}/${h.targetPerDay})`) : R('', '');
      return { ok: true, changes, reply: R(`تمام، علّمت على «${h.name}»${progress.ar}.${streak > 1 ? ` الستريك بقى ${streak} أيام.` : ''}`, `Marked "${h.name}"${progress.en}.${streak > 1 ? ` Streak: ${streak} days.` : ''}`) };
    }
    case 'add_habit': {
      const exists = await findHabit(a.name);
      if (exists && norm(exists.name) === norm(a.name)) return fail(R(`عندك عادة «${exists.name}» بالفعل.`, `You already have "${exists.name}".`));
      const tpl = HABIT_TEMPLATES.find((t) => norm(t.name) === norm(a.name) || norm(t.nameEn) === norm(a.name) || t.keywords.some((k) => tokens(a.name).includes(norm(k))));
      const h: Habit = { id: uid('h'), name: tpl?.name ?? a.name, keywords: tpl ? tpl.keywords : tokens(a.name), icon: tpl?.icon ?? '◇', targetPerDay: tpl?.target ?? 1, archived: false, createdAt: Date.now() };
      await db.habits.add(h);
      changes.push({ table: 'habits', id: h.id, before: null });
      return { ok: true, changes, reply: R(`ضفت عادة «${h.name}».`, `Added habit "${h.name}".`) };
    }
    case 'query_habits': {
      const hs = (await db.habits.toArray()).filter((h) => !h.archived);
      if (!hs.length) return { ok: true, changes, reply: R('لسه مضفتش عادات. قول مثلاً: ضيف عادة القراءة.', 'No habits yet. Say: add habit reading.') };
      const logs = await db.habitLogs.where('date').equals(today()).toArray();
      const done = hs.filter((h) => (logs.find((l) => l.habitId === h.id)?.count ?? 0) >= h.targetPerDay);
      const left = hs.filter((h) => !done.includes(h));
      return { ok: true, changes, reply: R(
        `خلصت ${done.length} من ${hs.length} عادات النهارده.${left.length ? ' فاضل: ' + left.map((h) => h.name).join('، ') + '.' : ' كله تمام!'}`,
        `${done.length} of ${hs.length} habits done today.${left.length ? ' Left: ' + left.map((h) => h.name).join(', ') + '.' : ''}`) };
    }

    // ================= GOALS =================
    case 'add_goal': {
      if (!a.target) return { ok: false, changes, reply: R('', ''), clarify: { type: 'clarify', ask: R('الهدف رقمه كام؟ (مثلاً 50000 جنيه أو 12 كتاب)', 'What is the target number?'), partial: { ...a }, field: 'amount' } };
      const g = { id: uid('g'), name: a.name, description: '', category: (a.category ?? 'personal') as 'personal', target: a.target, unit: a.unit ?? '', current: 0, deadline: a.deadline ?? null, createdAt: Date.now(), completedAt: null };
      await db.goals.add(g);
      changes.push({ table: 'goals', id: g.id, before: null });
      return { ok: true, changes, reply: R(`ضفت هدف «${g.name}»: ${fmtNum(g.target)} ${g.unit === 'EGP' ? 'جنيه' : g.unit}${g.deadline ? ' قبل ' + fmtDate(g.deadline, 'ar', false) : ''}.`, `Added goal "${g.name}" (${fmtNum(g.target)} ${g.unit}).`) };
    }
    case 'update_goal': {
      const goals = await db.goals.toArray();
      const best = goals.map((g) => ({ g, s: similarity(a.goal, g.name) })).sort((x, y) => y.s - x.s)[0];
      if (!best || best.s < 0.4) return fail(R(`ملقتش هدف اسمه «${a.goal}».`, `No goal called "${a.goal}".`));
      const g = best.g;
      changes.push({ table: 'goals', id: g.id, before: { ...g } });
      const current = a.mode === 'add' ? g.current + a.amount : a.amount;
      await db.goals.update(g.id, { current, completedAt: current >= g.target ? g.completedAt ?? Date.now() : null });
      const p = Math.min(100, Math.round((current / g.target) * 100));
      return { ok: true, changes, reply: R(`تمام، «${g.name}» بقى ${fmtNum(current)} من ${fmtNum(g.target)} (${p}%).${p >= 100 ? ' مبروك، حققت الهدف!' : ''}`, `"${g.name}" is now ${fmtNum(current)} / ${fmtNum(g.target)} (${p}%).`) };
    }
    case 'query_goal': {
      const goals = (await db.goals.toArray()).filter((g) => !g.completedAt || a.goal);
      if (!goals.length) return { ok: true, changes, reply: R('معندكش أهداف لسه.', 'No goals yet.') };
      const list = a.goal ? [goals.map((g) => ({ g, s: similarity(a.goal!, g.name) })).sort((x, y) => y.s - x.s)[0].g] : goals;
      const txt = list.slice(0, 4).map((g) => `${g.name} ${Math.min(100, Math.round((g.current / g.target) * 100))}%`);
      return { ok: true, changes, reply: R(`أهدافك: ${txt.join('، ')}.`, `Goals: ${txt.join(', ')}.`) };
    }

    // ================= MISC =================
    case 'report': {
      const r = await buildReport(a.period);
      return { ok: true, changes, data: r, reply: R(reportSpeech(r, 'ar'), reportSpeech(r, 'en')) };
    }
    case 'greet': {
      if (a.kind === 'thanks') return { ok: true, changes, reply: R('العفو! أنا هنا لو احتجت حاجة.', "You're welcome! I'm here if you need anything.") };
      const hi = a.kind === 'morning' ? R('صباح النور!', 'Good morning!') : a.kind === 'evening' ? R('مساء النور!', 'Good evening!') : R('أهلاً! الحمد لله تمام.', "Hi! I'm good.");
      const sum = await execute({ type: 'summary_today' }, st, opts);
      return { ok: true, changes, reply: R(`${hi.ar} ${sum.reply.ar} تحب أعملك إيه؟`, `${hi.en} ${sum.reply.en} What can I do for you?`) };
    }
    case 'summary_today': {
      const t0 = today();
      const [tasks, sm, w, hs, logs] = await Promise.all([
        db.tasks.where('status').equals('open').filter((t) => !!t.dueDate && t.dueDate <= t0).count(),
        spendingSummary('today'), workoutStats('today'), db.habits.filter((h) => !h.archived).toArray(), db.habitLogs.where('date').equals(t0).toArray(),
      ]);
      const done = hs.filter((h) => (logs.find((l) => l.habitId === h.id)?.count ?? 0) >= h.targetPerDay).length;
      return { ok: true, changes, reply: R(
        `النهارده عندك ${tasks ? countAr(tasks, TASKS_F) : 'مفيش مهام'}، صرفت ${sayMoney(sm.expense, sm.currency)}، ${w.sets ? `اتمرنت ${countAr(w.sets, SETS_F)}` : 'لسه ماتمرنتش'}${hs.length ? `، وخلصت ${done} من ${hs.length} عادات` : ''}.`,
        `Today: ${tasks} tasks, spent ${sayMoney(sm.expense, sm.currency, 'en')}, ${w.sets ? `${w.sets} sets trained` : 'no workout yet'}${hs.length ? `, ${done}/${hs.length} habits` : ''}.`) };
    }
    case 'undo_last': {
      const last = (await db.actionLog.orderBy('at').reverse().filter((e) => !e.undone && e.changes.length > 0).first());
      if (!last) return fail(R('مفيش حاجة ألغيها.', 'Nothing to undo.'));
      if (!opts.force) return { ok: false, changes, reply: R('', ''), confirm: R(`ألغي آخر حاجة: «${last.utterance}»؟`, `Undo the last action: "${last.utterance}"?`) };
      await db.transaction('rw', db.tables, async () => {
        for (const c of [...last.changes].reverse()) {
          const tbl = db.table(c.table);
          if (c.before === null) await tbl.delete(c.id);
          else await tbl.put(c.before);
        }
        await db.actionLog.update(last.id, { undone: true });
      });
      st.lastTxIds = []; st.lastTaskId = undefined;
      return { ok: true, changes: [], reply: R(`تمام، لغيت «${last.utterance}».`, `Undone: "${last.utterance}".`) };
    }
    case 'correct_last': {
      const id = st.lastTxIds?.[st.lastTxIds.length - 1] ?? (await db.transactions.orderBy('createdAt').last())?.id;
      const tx = id ? await db.transactions.get(id) : null;
      if (!tx || Date.now() - tx.createdAt > 30 * 60 * 1000) return fail(R('مش متأكد تقصد أنهي حاجة أصححها. عدلها من صفحة الفلوس.', 'Not sure what to correct — edit it in Finance.'));
      changes.push({ table: 'transactions', id: tx.id, before: { ...tx } });
      const upd: Partial<Transaction> = {};
      if (a.amount !== undefined) upd.amount = a.amount;
      if (a.category) upd.category = a.category;
      if (a.date) upd.date = a.date;
      await db.transactions.update(tx.id, upd);
      const n = (await db.transactions.get(tx.id))!;
      return { ok: true, changes, reply: R(`تمام، عدلتها: ${sayMoney(n.amount, n.currency)} ${catLabel(n.category)}.`, `Fixed: ${sayMoney(n.amount, n.currency, 'en')} ${catLabel(n.category, 'en')}.`) };
    }
    case 'help':
      return { ok: true, changes, reply: R(
        'تقدر تقولي مثلاً: صرفت 200 جنيه أكل، ضيف مهمة أكلم أحمد بكرة، بدأت تمرين البنش، شربت مية، صرفت كام الشهر ده، أو ملخص الأسبوع.',
        'Try: "spent 200 on food", "add task call Ahmed tomorrow", "start bench press", "drank water", "how much did I spend this month", or "weekly summary".') };
  }
}

async function logHabitInternal(h: Habit, count: number, changes: Change[]) {
  const d = today();
  const existing = await db.habitLogs.where('[habitId+date]').equals([h.id, d]).first();
  if (existing) {
    changes.push({ table: 'habitLogs', id: existing.id, before: { ...existing } });
    const c = h.targetPerDay > 1 ? existing.count + count : Math.max(existing.count, 1);
    await db.habitLogs.update(existing.id, { count: c });
    return { ...existing, count: c };
  }
  const log = { id: uid('hl'), habitId: h.id, date: d, count: h.targetPerDay > 1 ? count : 1 };
  await db.habitLogs.add(log);
  changes.push({ table: 'habitLogs', id: log.id, before: null });
  return log;
}

export async function spawnNextOccurrence(t: Task, changes: Change[]): Promise<string | null> {
  if (!t.recurrence) return null;
  const base = t.dueDate ?? today();
  const { freq, interval } = t.recurrence;
  let next = freq === 'daily' ? addDays(base, interval) : freq === 'weekly' ? addDays(base, 7 * interval) : addMonths(base, interval);
  while (next < today()) next = freq === 'daily' ? addDays(next, interval) : freq === 'weekly' ? addDays(next, 7 * interval) : addMonths(next, interval);
  const nt: Task = { ...t, id: uid('k'), status: 'open', completedAt: null, dueDate: next, reminded: false, createdAt: Date.now(), updatedAt: Date.now(), subtasks: t.subtasks.map((s) => ({ ...s, done: false })) };
  await db.tasks.add(nt);
  changes.push({ table: 'tasks', id: nt.id, before: null });
  return next;
}

export { logHabitInternal };
