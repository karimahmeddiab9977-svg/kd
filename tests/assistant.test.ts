import { describe, it, expect, beforeEach } from 'vitest';
import { useDatabase, db } from '../src/db/db';
import { Assistant } from '../src/engine/assistant';
import { setSetting } from '../src/lib/settings';
import { today } from '../src/lib/dates';

let n = 0;
let kd: Assistant;
beforeEach(async () => {
  useDatabase('test-' + n++ + '-' + Date.now());
  await db.open();
  kd = new Assistant(false);
});
const say = async (s: string) => (await kd.handle(s)).reply;

describe('conversation', () => {
  it('records two expenses and answers totals from the DB', async () => {
    expect(await say('صرفت 350 جنيه بنزين و200 جنيه غدا')).toBe('تمام، سجلت 550 جنيه مصاريف.');
    const txs = await db.transactions.toArray();
    expect(txs.map((t) => [t.amount, t.category]).sort()).toEqual([[200, 'food'], [350, 'fuel']]);
  });

  it('follow-up context: 300 + 150 = 450 today', async () => {
    expect(await say('أنا صرفت 300 جنيه بنزين.')).toMatch(/^تمام، سجلت 300 جنيه بنزين/);
    expect(await say('وكمان 150 جنيه أكل')).toMatch(/سجلت 150 جنيه/);
    expect(await say('صرفت كام النهارده؟')).toBe('إجمالي مصاريفك النهارده 450 جنيه.');
  });

  it('prevents duplicate transactions unless confirmed', async () => {
    await say('صرفت 100 جنيه أكل');
    expect(await say('صرفت 100 جنيه أكل')).toMatch(/أسجله تاني/);
    expect(await db.transactions.count()).toBe(1);
    await say('أيوه');
    expect(await db.transactions.count()).toBe(2);
  });

  it('asks for a missing amount, never invents it', async () => {
    expect(await say('صرفت فلوس على البنزين')).toMatch(/كام/);
    expect(await db.transactions.count()).toBe(0);
    expect(await say('400')).toMatch(/سجلت 400 جنيه/);
    const t = await db.transactions.toArray();
    expect(t[0]).toMatchObject({ amount: 400, category: 'fuel' });
  });

  it('corrects the last amount by voice and undoes with confirmation', async () => {
    await say('صرفت 350 جنيه بنزين');
    await say('لا كانت 400 مش 350');
    expect((await db.transactions.toArray())[0].amount).toBe(400);
    expect(await say('امسح آخر حاجة')).toMatch(/ألغي/);
    expect(await db.transactions.count()).toBe(1);
    await say('أيوه');
    // undo reverts the correction (amount back to 350)
    expect((await db.transactions.toArray())[0].amount).toBe(350);
  });

  it('income + budget question', async () => {
    await say('قبضت 20 ألف جنيه');
    await db.budgets.add({ id: 'b1', category: '*', limit: 10000 });
    await say('صرفت 2500 جنيه مطاعم');
    expect(await say('أنا فاضلي كام من الميزانية؟')).toMatch(/فاضلك 7,500 جنيه/);
    expect(await say('صرفت كام على المطاعم الشهر ده')).toMatch(/2,500 جنيه/);
  });

  it('tasks: add, list, postpone "this", complete', async () => {
    expect(await say('ضيفلي مهمة إني أكلم أحمد بكرة')).toMatch(/ضفت مهمة «أكلم أحمد»/);
    await say('ضيف مهمة شراء الحاجات النهارده');
    expect(await say('إيه المهام اللي عندي النهارده؟')).toMatch(/شراء الحاجات/);
    expect(await say('خلصت مهمة شراء الحاجات')).toMatch(/برافو/);
    const done = await db.tasks.where('status').equals('done').toArray();
    expect(done[0].title).toBe('شراء الحاجات');
    await say('فكرني أدفع فاتورة الكهرباء يوم الخميس');
    await say('أجل المهمة دي ليوم الأحد');
    const t = (await db.tasks.toArray()).find((x) => x.title === 'أدفع فاتورة الكهرباء')!;
    expect(new Date(t.dueDate! + 'T00:00').getDay()).toBe(0);
  });

  it('delete requires confirmation', async () => {
    await say('ضيف مهمة اغسل العربية');
    expect(await say('امسح مهمة اغسل العربية')).toMatch(/متأكد/);
    expect(await db.tasks.count()).toBe(1);
    await say('لا');
    expect(await db.tasks.count()).toBe(1);
  });

  it('gym voice mode: sets, weight change, finish', async () => {
    expect(await say('بدأت تمرين البنش')).toMatch(/بنش/);
    expect(await say('المجموعة الأولى 10 عدات على 40 كيلو')).toMatch(/المجموعة 1: 10 عدات على 40 كيلو/);
    expect(await say('المجموعة التانية 8 عدات')).toMatch(/المجموعة 2: 8 عدات على 40 كيلو/);
    expect(await say('زود الوزن لـ 45 كيلو')).toMatch(/45/);
    expect(await say('8 عدات')).toMatch(/المجموعة 3: 8 عدات على 45 كيلو/);
    expect(await say('خلصت التمرين')).toMatch(/3 مجموعات/);
    const sets = await db.sets.toArray();
    expect(sets.map((s) => [s.reps, s.weight])).toEqual([[10, 40], [8, 40], [8, 45]]);
    expect((await db.workouts.toArray())[0].status).toBe('done');
  });

  it('one-shot workout logging creates 3 sets', async () => {
    expect(await say('النهارده لعبت بنش 40 كيلو 3 مجموعات و10 عدات')).toMatch(/3 مجموعات × 10/);
    expect(await db.sets.count()).toBe(3);
  });

  it('habits: unknown habit asks to create, then streak counts', async () => {
    expect(await say('شربت مية')).toMatch(/أضيفها/);
    await say('أيوه');
    const h = await db.habits.toArray();
    expect(h[0].name).toBe('شرب مياه');
    const logs = await db.habitLogs.toArray();
    expect(logs[0]).toMatchObject({ date: today(), count: 1 });
  });

  it('calendar event and agenda', async () => {
    await say('عندي جيم الساعة 7');
    const ev = await db.events.toArray();
    expect(ev[0]).toMatchObject({ kind: 'gym', date: today() });
  });

  it('installment linked to recurring payment', async () => {
    await db.recurring.add({ id: 'r1', title: 'قسط العربية', amount: 5000, category: 'installments', accountId: null, dayOfMonth: 5, installment: true, totalCount: 12, paidCount: 3, lastPaidMonth: null, active: true, createdAt: Date.now() });
    expect(await say('دفعت 5000 جنيه قسط العربية')).toMatch(/فاضل 8 أقساط/);
    expect((await db.recurring.get('r1'))!.paidCount).toBe(4);
  });

  it('english replies when configured', async () => {
    await setSetting('replyLang', 'en');
    expect(await say('spent 120 on uber')).toMatch(/^Done, logged 120 pounds/);
  });
});

describe('cloud payload privacy', () => {
  it('sends names only and masks numbers in KD replies', async () => {
    const { buildCloudPayload } = await import('../src/engine/cloud');
    await say('صرفت 350 جنيه بنزين');
    const p = await buildCloudPayload('حاجة مش مفهومة', [
      { role: 'user', text: 'صرفت 350 جنيه بنزين' },
      { role: 'kd', text: 'تمام، سجلت 350 جنيه بنزين. صرفت ١٢٠٠٫٥ الشهر ده.' },
    ], null);
    expect(p.recent[1].text).toBe('تمام، سجلت # جنيه بنزين. صرفت # الشهر ده.');
    const json = JSON.stringify(p);
    expect(json).not.toMatch(/acc-|openingBalance|transactions/);
    expect(Object.keys(p).sort()).toEqual(['names', 'recent', 'replyLang', 'text', 'time', 'timezone', 'today', 'weekday']);
  });
});

describe('small talk and vague answers (from real usage)', () => {
  it('answers greetings and thanks instead of "I did not understand"', async () => {
    expect(await say('ازيك ايه الاخبار')).toMatch(/أهلاً/);
    expect(await say('صباح الخير')).toMatch(/صباح النور/);
    expect(await say('شكرا')).toMatch(/العفو/);
    expect(await db.transactions.count()).toBe(0);
  });

  it('never saves a filler as the expense name; re-asks, then accepts a real answer', async () => {
    expect(await say('صرفت 500 جنيه النهارده')).toMatch(/على إيه/);
    expect(await say('بقول لك ايه')).toMatch(/أكل/);
    expect(await db.transactions.count()).toBe(0);
    expect(await say('أكل')).toMatch(/سجلت 500 جنيه/);
    const t = await db.transactions.toArray();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ amount: 500, category: 'food' });
  });

  it('"مش مهم" records under other; a second non-answer records nothing', async () => {
    await say('صرفت 200 جنيه');
    expect(await say('مش مهم')).toMatch(/سجلت 200 جنيه/);
    expect((await db.transactions.toArray())[0]).toMatchObject({ amount: 200, category: 'other', note: '' });
    await say('صرفت 300 جنيه');
    await say('يعني ايه');
    expect(await say('انت بتقول ايه')).toMatch(/مسجلتش/);
    expect(await db.transactions.count()).toBe(1);
  });

  it('a real new command while asked still works', async () => {
    await say('صرفت 500 جنيه');
    expect(await say('صرفت 100 جنيه بنزين')).toMatch(/سجلت 100 جنيه/);
  });
});
