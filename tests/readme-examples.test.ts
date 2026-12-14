import { it, expect } from 'vitest';
import { parse } from '../src/nlu/parser';
const ctx = { now: new Date(2026, 11, 13, 15, 0), lastActionType: 'add_expense', activeExercise: 'ex-bench', hasActiveWorkout: true, habitNames: [{ name: 'شرب مياه', keywords: ['شربت ميه'] }, { name: 'صلاة الفجر', keywords: ['صليت الفجر'] }], exerciseAliases: (await import('../src/db/exerciseLibrary')).EXERCISE_LIBRARY?.map((e: any) => ({ id: e.id, aliases: e.aliases })) ?? [], goalNames: ['العربية'], recurringTitles: ['قسط العربية'] } as any;
const P = ['صرفت 350 جنيه بنزين و200 غدا','قبضت المرتب 20 ألف','دفعت قسط العربية','صرفت كام الشهر ده؟','فاضل كام في الميزانية؟','فكرني بكرة الساعة 5 أكلم ماما','ضيف مهمة أدفع فاتورة الكهرباء يوم الخميس','خلصت المهمة دي','أجلها لبعد بكرة','إيه مهام النهارده؟','بدأت التمرين','بنش 80 كيلو 8 عدات','3 مجموعات 10 عدات على 60','زود الوزن 85','آخر مرة عملت سكوات كام؟','خلصت التمرين','وزني 82.5','وسطي 88 سم','شربت ميه','صليت الفجر','حطيت 2000 في هدف العربية','امسح آخر حاجة','لا كانت 400 مش 350','تقرير الأسبوع','إيه النظام النهارده؟','اقرا التقرير','صرفت على أكل','صرفت 50 جنيه قهوة'];
const EXPECT = ['add_expense+add_expense','add_income','pay_recurring','query_spending','query_budget','add_task','add_task','complete_task','reschedule_task','list_tasks','start_workout','log_set','log_set','set_weight','query_exercise','finish_workout','log_body','log_body','log_habit','log_habit','update_goal','undo_last','correct_last','report','summary_today','report','clarify:amount','add_expense'];
it('every example phrase in the README parses to the right action', () => {
  const got = P.map((p) => { const r: any = parse(p, ctx); return r.kind === 'actions' ? r.actions.map((a: any) => a.type).join('+') : r.kind === 'clarify' ? 'clarify:' + r.clarification.field : r.kind; });
  expect(got.map((g, i) => `${P[i]} → ${g}`)).toEqual(EXPECT.map((e, i) => `${P[i]} → ${e}`));
  const r: any = parse('وزني 82.5', ctx);
  expect(r.actions[0]).toEqual({ type: 'log_body', weight: 82.5 });
});
