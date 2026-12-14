import { describe, it, expect } from 'vitest';
import { parse, type ParseContext } from '../src/nlu/parser';
import { wordsToNumbers, prepare } from '../src/nlu/normalize';
import { EXERCISE_LIBRARY } from '../src/db/exerciseLibrary';
import { HABIT_TEMPLATES } from '../src/lib/categories';

// Fixed clock: Sunday 13 Dec 2026, 15:00 local
const now = new Date(2026, 11, 13, 15, 0);
const ctx: ParseContext = {
  now,
  exerciseAliases: EXERCISE_LIBRARY.map((e) => ({ id: e.id, aliases: e.aliases })),
  habitNames: HABIT_TEMPLATES.map((h) => ({ name: h.name, keywords: h.keywords })),
  recurringTitles: ['قسط العربية'],
};
const A = (s: string, c: ParseContext = ctx) => {
  const r = parse(s, c);
  if (r.kind !== 'actions') throw new Error(`"${s}" → ${JSON.stringify(r)}`);
  return r.actions;
};

describe('numbers', () => {
  it('converts Egyptian number words', () => {
    expect(wordsToNumbers('ميه وخمسين')).toBe('150');
    expect(wordsToNumbers('20 الف')).toBe('20000');
    expect(prepare('عشرين ألف جنيه').display).toBe('20000 جنيه');
    expect(wordsToNumbers('تلات تلاف')).toBe('3000');
    expect(wordsToNumbers('خمسه وعشرين')).toBe('25');
    expect(wordsToNumbers('الف وخمسميه')).toBe('1500');
    expect(prepare('٣٥٠ جنيه').display).toBe('350 جنيه');
    expect(wordsToNumbers('300 بنزين و 200 اكل')).toBe('300 بنزين و 200 اكل');
    expect(wordsToNumbers('شربت ميه')).toBe('شربت ميه');
  });
});

describe('finance', () => {
  it('single expense', () => {
    expect(A('أنا صرفت 350 جنيه بنزين.')).toEqual([{ type: 'add_expense', amount: 350, currency: 'EGP', category: 'fuel', note: 'بنزين', date: '2026-12-13', account: undefined }]);
  });
  it('two expenses in one sentence', () => {
    const a = A('صرفت 350 جنيه بنزين و200 جنيه غدا');
    expect(a.map((x: any) => [x.amount, x.category])).toEqual([[350, 'fuel'], [200, 'food']]);
  });
  it('installment', () => {
    const a = A('دفعت 5000 جنيه قسط العربية');
    expect(a[0]).toMatchObject({ type: 'pay_recurring', amount: 5000 });
    const b = A('دفعت 3000 جنيه قسط', { ...ctx, recurringTitles: [] });
    expect(b[0]).toMatchObject({ type: 'add_expense', amount: 3000, category: 'installments' });
  });
  it('restaurants', () => {
    expect(A('صرفت 400 جنيه في المطاعم')[0]).toMatchObject({ amount: 400, category: 'restaurants' });
  });
  it('income in words', () => {
    expect(A('قبضت 20 ألف جنيه')[0]).toMatchObject({ type: 'add_income', amount: 20000, category: 'salary' });
    expect(A('قبضت عشرين ألف')[0]).toMatchObject({ type: 'add_income', amount: 20000 });
  });
  it('follow-up without verb', () => {
    expect(A('وكمان 150 جنيه أكل', { ...ctx, lastActionType: 'add_expense' })[0]).toMatchObject({ type: 'add_expense', amount: 150, category: 'food' });
  });
  it('queries', () => {
    expect(A('صرفت كام النهارده؟')[0]).toEqual({ type: 'query_spending', kind: 'expense', period: 'today', category: undefined });
    expect(A('أنا عايز أعرف صرفت كام على المطاعم الشهر ده')[0]).toMatchObject({ type: 'query_spending', period: 'month', category: 'restaurants' });
    expect(A('صرفي على البنزين الشهر ده كام؟')[0]).toMatchObject({ type: 'query_spending', category: 'fuel', period: 'month' });
    expect(A('أنا فاضلي كام من الميزانية؟')[0]).toMatchObject({ type: 'query_budget' });
  });
  it('mixed english', () => {
    expect(A('spent 120 on uber')[0]).toMatchObject({ type: 'add_expense', amount: 120, category: 'transport' });
    expect(A('صرفت 250 على الـ delivery')[0]).toMatchObject({ amount: 250, category: 'restaurants' });
    expect(A('دفعت 600 جنيه netflix بالفيزا')[0]).toMatchObject({ amount: 600, category: 'entertainment', account: 'credit' });
  });
  it('asks when amount missing', () => {
    const r = parse('صرفت فلوس على البنزين', ctx);
    expect(r.kind).toBe('clarify');
  });
  it('correction', () => {
    expect(A('لا كانت 400 مش 350')[0]).toEqual({ type: 'correct_last', amount: 400 });
  });
});

describe('tasks', () => {
  it('add with tomorrow', () => {
    expect(A('ضيفلي مهمة إني أكلم أحمد بكرة')[0]).toMatchObject({ type: 'add_task', title: 'أكلم أحمد', dueDate: '2026-12-14' });
    expect(A('ضيف مهمة أكلم أحمد بكرة')[0]).toMatchObject({ title: 'أكلم أحمد', dueDate: '2026-12-14' });
  });
  it('remind me on Thursday', () => {
    expect(A('فكرني بكرة الساعة 5 أكلم ماما')[0]).toMatchObject({ type: 'add_task', title: 'أكلم ماما', dueDate: '2026-12-14', dueTime: '17:00', reminder: true });
    expect(A('فكرني انزل الشغل بدري بكرة')[0]).toMatchObject({ type: 'add_task', dueDate: '2026-12-14' });
    expect(A('فكرني بالاجتماع يوم الخميس')[0]).toMatchObject({ type: 'add_task', title: 'الاجتماع', dueDate: '2026-12-17' });
    expect(A('فكرني أدفع فاتورة الكهرباء يوم الخميس')[0]).toMatchObject({ type: 'add_task', title: 'أدفع فاتورة الكهرباء', dueDate: '2026-12-17', reminder: true });
  });
  it('complete', () => {
    expect(A('خلصت مهمة شراء الحاجات')[0]).toEqual({ type: 'complete_task', query: 'شراء الحاجات' });
  });
  it('list', () => {
    expect(A('إيه المهام اللي عندي النهارده؟')[0]).toEqual({ type: 'list_tasks', period: 'today' });
  });
  it('postpone', () => {
    expect(A('أجل المهمة دي ليوم الأحد')[0]).toMatchObject({ type: 'reschedule_task', ref: 'last', dueDate: '2026-12-20' });
  });
  it('english task with time', () => {
    expect(A('add task call the bank tomorrow at 10am')[0]).toMatchObject({ title: 'call the bank', dueDate: '2026-12-14', dueTime: '10:00' });
  });
});

describe('calendar', () => {
  it('gym at 7', () => {
    expect(A('عندي جيم الساعة 7')[0]).toMatchObject({ type: 'add_event', title: 'جيم', date: '2026-12-13', time: '19:00', kind: 'gym' });
  });
  it('doctor saturday 5', () => {
    expect(A('عندي ميعاد دكتور يوم السبت الساعة 5 ونص')[0]).toMatchObject({ type: 'add_event', date: '2026-12-19', time: '17:30' });
  });
});

describe('fitness', () => {
  it('full set in one sentence', () => {
    expect(A('النهارده لعبت بنش 40 كيلو 3 مجموعات و10 عدات')[0]).toMatchObject({ type: 'log_set', exercise: 'ex-bench', reps: 10, weight: 40, count: 3 });
    expect(A('سجلت البنش 40 كيلو 10 عدات في 3 مجموعات')[0]).toMatchObject({ exercise: 'ex-bench', reps: 10, weight: 40, count: 3 });
  });
  it('gym voice mode', () => {
    expect(A('بدأت تمرين البنش')[0]).toEqual({ type: 'start_exercise', exercise: 'ex-bench', weight: undefined });
    const g = { ...ctx, activeExercise: 'ex-bench', hasActiveWorkout: true };
    expect(A('المجموعة الأولى 10 عدات على 40 كيلو', g)[0]).toMatchObject({ type: 'log_set', reps: 10, weight: 40 });
    expect(A('المجموعة التانية 8 عدات', g)[0]).toMatchObject({ type: 'log_set', reps: 8, weight: undefined });
    expect(A('زود الوزن لـ 45 كيلو', g)[0]).toEqual({ type: 'set_weight', weight: 45 });
    expect(A('خلصت التمرين', g)[0]).toEqual({ type: 'finish_workout' });
  });
  it('body weight', () => {
    expect(A('وزني النهارده 82.5 كيلو')[0]).toEqual({ type: 'log_body', weight: 82.5 });
  });
});

describe('habits & misc', () => {
  it('habit by keyword', () => {
    expect(A('شربت مية')[0]).toMatchObject({ type: 'log_habit', habit: 'شرب مياه' });
    expect(A('قريت النهارده')[0]).toMatchObject({ type: 'log_habit', habit: 'القراءة' });
  });
  it('confirmations', () => {
    expect(parse('أيوه', ctx)).toEqual({ kind: 'confirm_answer', yes: true });
    expect(parse('لا', ctx)).toEqual({ kind: 'confirm_answer', yes: false });
  });
  it('undo & report', () => {
    expect(A('امسح آخر حاجة')[0]).toEqual({ type: 'undo_last' });
    expect(A('ملخص الأسبوع')[0]).toEqual({ type: 'report', period: 'week' });
  });
});
