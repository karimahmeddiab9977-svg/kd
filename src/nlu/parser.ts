// Offline, rule-based intent parser for Egyptian Arabic, English and mixed speech.
// It never invents values: when an amount / exercise / title is missing it returns a clarification.
import type { Action, Clarification, ParseResult } from '../engine/actions';
import { EXPENSE_CATEGORIES, HABIT_TEMPLATES, INCOME_CATEGORIES, TASK_CATEGORIES } from '../lib/categories';
import { today as todayISO, toISODate } from '../lib/dates';
import type { Period } from '../lib/dates';
import { digitsToLatin, foldLetters, prepare, stripMarks, type Prepared } from './normalize';
import { cut, parseWhen } from './when';

export interface ParseContext {
  now?: Date;
  lastActionType?: string; // for follow-ups like "وكمان 150 أكل"
  activeExercise?: string | null; // during gym mode
  hasActiveWorkout?: boolean;
  habitNames?: { name: string; keywords: string[] }[];
  exerciseAliases?: { id: string; aliases: string[] }[]; // includes custom exercises
  goalNames?: string[];
  recurringTitles?: string[];
}


// ----- vocab (normalized) -----
const RE_YES = /^(?:ايوه|ايوا|اه|ايه اه|اكيد|تمام|ماشي|اوكي|اوك|ok|okay|yes|yeah|yep|sure|نعم|يب|طبعا|صح|اه سجله|سجله|اعمل كده|confirm)(?:\s|$)/;
const RE_NO = /^(?:لا|لأ|لاء|no|nope|بلاش|الغي|الغيه|مش عايز|cancel|خلاص لا|سيبك)(?:\s|$)/;
const RE_CANCEL = /^(?:الغي|cancel|خلاص|انسي|سيبك|stop|بطل)(?:\s|$)/;

const RE_SPENT = /(?:صرفت|دفعت|اشتريت|جبت|خسرت|حاسبت|دفعنا|صرفنا|paid|spent|bought|pay(?:ed)?|سجل(?:لي)?\s+مصروف|مصروف|مصاريف|expense)/;
const RE_INCOME = /(?:قبضت|استلمت|جالي|جاتلي|دخلي|دخل لي|حولولي|اتحولي|كسبت|received|got paid|earned|income|salary came|مرتبي نزل|نزل المرتب|المرتب نزل)/;
const RE_QUESTION = /(?:كام|قد\s*ايه|اد\s*ايه|how much|what(?:'s| is)? (?:my )?total|اجمالي|مجموع|\?|؟|كم(?![\u0600-\u06FF]))/;
const RE_TASK_ADD = /^(?:(?:لو سمحت|بليز|please|يا كي دي|kd)\s+)?(?:ضيف(?:لي|ي)?|اضف|سجل(?:لي)?|حط(?:لي)?|اعمل(?:لي)?|اكتب(?:لي)?|add|create|new)\s*(?:لي\s+)?(?:مهم[ةه]|تاسك|task|todo|to do|to-do)\s*(?:جديد[ةه]\s*)?(?:اني|ان|إني|اني\s+لازم|عشان|to|:)?\s*/;
const RE_REMIND = /^(?:(?:لو سمحت|please)\s+)?(?:فكرني|فكريني|ذكرني|نبهني|remind me|reminder)\s*(?:(?:اني|ان|to|that)(?=\s)|ب(?!كر[هة]|عد\s))?\s*/;
const RE_MUST = /^(?:لازم|محتاج|عايز|عاوز)\s+(?:اني\s+)?(?=[؀-ۿ])/;
const RE_TASK_DONE = /(?:خلصت|عملت|انجزت|تمت|اتعملت|done|finished|completed|علم\s+(?:علي|على))\s*(?:(?:ال)?مهم[ةه]|التاسك|تاسك|(?:the\s+)?task)?/;
const RE_TASK_LIST = /(?:(?:ايه|ايش|what(?:'s| are)?)\s+(?:ال)?(?:مهام|تاسكات|tasks|to ?dos?)|(?:ال)?مهام(?:ي)?\s+(?:بتاع[ةه]?\s+)?(?:النهارده|بكره|الاسبوع)|عندي\s+(?:ايه|كام\s+مهم[ةه])|my tasks|tasks (?:for )?today|what do i have|ورايا\s+ايه)/;
const RE_POSTPONE = /(?:اجل|أجل|اجلها|اجله|اجليها|postpone|reschedule|move|خليها|خليه|حولها|ودي|انقل)/;
const RE_DELETE = /(?:امسح|احذف|شيل|delete|remove)/;

const RE_WORKOUT_START = /(?:بدات|ابتديت|ابدا|هبدا|start(?:ed|ing)?|بدء)\s+(?:ال)?(?:تمرين|جيم|ورك ?اوت|workout|session|سيشن)(?:\s|$)/;
const RE_WORKOUT_END = /(?:خلصت|انهيت|خلص|انتهيت\s+من|finish(?:ed)?|end(?:ed)?|done with)\s+(?:ال)?(?:تمرين|جيم|ورك ?اوت|workout|session|سيشن)(?:\s|$)|^(?:خلصت\s+جيم|خلصنا\s+التمرين)/;
const RE_EXERCISE_START = /(?:بدات|ابتديت|ابدا|هلعب|هبدا|بلعب|start(?:ed|ing)?|now)\s+(?:تمرين\s+|في\s+)?/;
const RE_SET = /(?:ال)?(?:مجموع[ةه]|سيت|set)\s+(?:ال)?(?:اولي|اول|التانيه|تانيه|تاني|تالت[ةه]?|رابع[ةه]?|خامس[ةه]?|سادس[ةه]?|\d+|first|second|third|fourth|fifth)?/;
const RE_REPS = /(\d+(?:\.\d+)?)\s*(?:عد[ةه]?|عدات|عدّات|تكرار(?:ات)?|ريبس?|ريبات|reps?|مرات|مره)/;
const RE_WEIGHT = /(\d+(?:\.\d+)?)\s*(?:كيلو|كجم|كج|كيلوجرام|kg|kgs|kilo|kilos)/;
const RE_SETS_COUNT = /(\d+)\s*(?:مجموعات|مجموع[ةه]|سيتات|سيت|sets?)/;
const RE_WEIGHT_CHANGE = /(?:زود|زودت|نزل|نزلت|قلل|قللت|غير|غيرت|خلي|خليت|increase|decrease|change|raise|lower|set)\s+(?:ال)?(?:وزن|weight|تقل|التقل)/;
const RE_BODY = /(?:وزني|my weight|i weigh|weight is|وزنت نفسي|اتوزنت)/;
const RE_WAIST = /(?:وسطي|مقاس\s+الوسط|waist)/;

const RE_BUDGET = /(?:ميزاني[ةه]|الميزانيه|budget|فاضلي\s+كام|فاضل\s+لي\s+كام|فاضلي\s+قد\s+ايه|باقيلي\s+كام|left (?:in|of) (?:my )?budget)/;
const RE_BALANCE = /(?:رصيدي|معايا\s+كام|حسابي\s+فيه|my balance|how much (?:do i have|money))/;
const RE_HABIT_ADD = /(?:ضيف|اضف|اعمل|add|new|create)\s*(?:لي\s+)?(?:عاد[ةه]|habit)\s*(?:جديد[ةه])?\s*/;
const RE_HABIT_DONE = /(?:خلصت|عملت|علم\s+(?:علي|على)|سجل|done|did|mark)\s+(?:عاد[ةه]|habit)\s*/;
const RE_HABIT_QUERY = /(?:عاداتي|(?:ال)?عادات\s+(?:اللي|بتاع)|habits?\s+(?:today|status)|my habits|streak)/;
const RE_GOAL_ADD = /(?:ضيف|اضف|اعمل|حط|add|new|create|set)\s*(?:لي\s+)?(?:هدف|goal)\s*(?:جديد)?\s*/;
const RE_GOAL_QUERY = /(?:وصلت\s+(?:فين|لفين|ل\s*ايه)|(?:ال)?هدف\s+.*(?:فين|كام|وصل)|اهدافي|goals?\s+progress|how am i doing on|my goals?)/;
const RE_GOAL_UPDATE = /(?:ضيف|ضفت|حط|حطيت|زود|زودت|حوشت|وفرت|add|added|saved|put)\s+(\d+(?:\.\d+)?)\s*(?:جنيه|كيلو|صفح[ةه]|كتاب|كتب|km|كيلومتر)?\s*(?:علي|على|ل|في|to|for|towards)\s*(?:ال)?(?:هدف|goal)?\s*/;
const RE_REPORT = /(?:تقرير|ملخص|ريبورت|report|summary|review|اسبوعي\s+كان\s+(?:عامل\s+)?ايه|شهري\s+كان\s+(?:عامل\s+)?ايه)/;
const RE_UNDO = /^(?:(?:امسح|الغي|شيل|undo|delete|remove)\s+(?:اخر|آخر|the last|last)\s*(?:حاج[ةه]|عملي[ةه]|مصروف|entry|thing|one|action)?|undo|تراجع)(?:\s|$)/;
const RE_CORRECT = /^(?:لا|لأ|no|غلط|اقصد|قصدي|صحح|correction|actually)[\s,،]+(?:دي|ده|هي|هو|كانت|كان|it was|was|make it|خليها|خليه|خليهم|اقصد|بقصد)?\s*/;
const RE_TODAY_SUMMARY = /(?:يومي\s+(?:عامل\s+)?ايه|ايه\s+(?:ال)?(?:اخبار|نظام)\s+(?:ال)?نهارده|ملخص\s+(?:ال)?نهارده|how(?:'s| is) my day|today'?s summary|صباح الخير|good morning)/;
const RE_AGENDA = /(?:عندي\s+ايه|ورايا\s+ايه|(?:ال)?اجند[ةه]|جدولي|schedule|agenda|what'?s on|عندي\s+مواعيد)/;
const RE_EVENT = /^(?:عندي|عندنا|i have|ضيف\s+(?:ميعاد|معاد|حدث|event)|سجل\s+(?:ميعاد|معاد)|حط\s+(?:ميعاد|معاد))\s*/;
// small talk (normalized text: أ/إ→ا, ة→ه, ى→ي)
const RE_GREET = /^(?:(?:يا\s+)?(?:كي\s*دي|kd)[\s،,]*)?(?:ازيك(?:ي|م)?|عامل(?:ه|ين)?\s+ايه|اخبارك(?:\s+ايه)?|ايه\s+(?:ال)?اخبار(?:ك)?|ايه\s+الدنيا|كيف\s+حالك|اهلا|اهلين|يا\s+هلا|هاي|هلو|سلام(?:\s+عليكم)?|السلام\s+عليكم|صباح\s+(?:الخير|النور|الفل)|مساء\s+(?:الخير|النور|الفل)|hi|hello|hey|good\s+(?:morning|evening)|how\s+are\s+you|what'?s\s+up)(?:\s|$|[؟?!،,.])/;
const RE_THANKS = /^(?:شكرا|متشكر(?:ين|ه)?|ميرسي|تسلم(?:ي)?|الف\s+شكر|ربنا\s+يخليك|thanks|thank\s+you|thx)(?:\s|$|[!،,.])/;
const RE_HELP = /^(?:help|مساعد[ةه]|اعمل ايه|تقدر تعمل ايه|بتعمل ايه|what can you do)/;
const RE_WORKOUT_QUERY = /(?:اتمرنت|روحت\s+الجيم|لعبت)\s+(?:كام\s+(?:مر[ةه]|يوم)|قد\s+ايه)|how many (?:workouts|times did i (?:train|work out))/;
const RE_EX_QUERY = /(?:اخر\s+مر[ةه]\s+(?:لعبت|شلت|عملت|اتمرنت|دربت)|(?:اعلي|اقصي|احسن|بيست)\s+(?:وزن|رقم)|(?:ريكورد|pr|record|personal best)|last time i (?:did|trained)|شايل\s+كام)/;


// ----- helpers -----
interface Money { amount: number; currency: string; start: number; end: number }
const CURRENCY: [RegExp, string][] = [
  [/^\s*(?:جنيه|جنيهات|جنية|ج\.?م|ج(?![؀-ۿ])|egp|le|l\.e|pounds?|bucks?)/, 'EGP'],
  [/^\s*(?:دولار|دولارات|usd|\$|dollars?)/, 'USD'],
  [/^\s*(?:يورو|eur|euros?|€)/, 'EUR'],
  [/^\s*(?:ريال|sar|riyals?)/, 'SAR'],
  [/^\s*(?:درهم|aed|dirhams?)/, 'AED'],
];

function findMoney(n: string): Money[] {
  const out: Money[] = [];
  const re = /(?:\$|egp\s*|le\s*)?(\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(n))) {
    const after = n.slice(m.index + m[0].length);
    // skip non-money numbers
    if (/^\s*(?:كيلو|كجم|kg|عد|ريب|مجموع|سيت|sets?|reps?|مرات|مره|ساع|دقيق|يوم|ايام|اسبوع|شهر|سن[هي]|%|:|\/|-\d|صفح|كوباي|km|كيلومتر|سم|cm)/.test(after)) continue;
    const before = n.slice(Math.max(0, m.index - 8), m.index);
    if (/(?:ساع[هة]|الساعه|يوم|at)\s*$/.test(before)) continue;
    let currency = 'EGP';
    let end = m.index + m[0].length;
    for (const [cre, code] of CURRENCY) {
      const c = cre.exec(after);
      if (c) { currency = code; end += c[0].length; break; }
    }
    if (m[0].startsWith('$')) currency = 'USD';
    out.push({ amount: Number(m[1]), currency, start: m.index, end });
  }
  return out;
}

function matchCategory(text: string, defs: typeof EXPENSE_CATEGORIES): string | null {
  let best: { key: string; len: number } | null = null;
  const padded = ' ' + text + ' ';
  for (const c of defs) {
    for (const k of c.keywords) {
      const re = new RegExp(`[\\s](?:و|ب|ل|ال|بال|لل|وال|في|ف)?${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:ات|ه|ها)?(?=[\\s])`);
      if (re.test(padded) && (!best || k.length > best.len)) best = { key: c.key, len: k.length };
    }
  }
  return best?.key ?? null;
}

const FILLER = /^(?:(?:ب|ل|في|علي|على|عل|ع|on|for|at|in|من)\s+)+|(?:\s+(?:ب|ل|في|علي|على|on|for))+$/g;
function cleanNote(s: string): string {
  return s.replace(/[،,.؟?!]/g, ' ').replace(/\s+/g, ' ').trim().replace(FILLER, '').replace(/^(?:و|and)\s+/, '').trim();
}

function accountHint(n: string): string | undefined {
  if (/(?:فيزا|visa|كريدت|credit|الكارت|بالكارت|كارت|ماستر|card)/.test(n)) return 'credit';
  if (/(?:كاش|cash|نقدي|من جيبي)/.test(n)) return 'cash';
  if (/(?:البنك|bank|تحويل|حولت|انستاباي|instapay|ميزه|meeza|محفظ[ةه]|فودافون كاش|wallet)/.test(n)) return 'bank';
  return undefined;
}

function periodOf(n: string): Period | null {
  if (/(?:النهارده|انهارده|today|النهار ده)/.test(n)) return 'today';
  if (/(?:امبارح|yesterday)/.test(n)) return 'yesterday';
  if (/(?:الاسبوع\s+(?:اللي\s+)?(?:فات|الماضي)|last week)/.test(n)) return 'last_week';
  if (/(?:الاسبوع|الأسبوع|this week|week)/.test(n)) return 'week';
  if (/(?:الشهر\s+(?:اللي\s+)?(?:فات|الماضي)|last month)/.test(n)) return 'last_month';
  if (/(?:الشهر|شهر|this month|month)/.test(n)) return 'month';
  if (/(?:السن[هي]|year)/.test(n)) return 'year';
  if (/(?:من الاول|كله|all time|total)/.test(n)) return 'all';
  return null;
}

function findExercise(n: string, ctx: ParseContext): { id: string; start: number; end: number } | null {
  let best: { id: string; start: number; end: number; len: number } | null = null;
  for (const ex of ctx.exerciseAliases ?? []) {
    for (const a of ex.aliases) {
      const re = new RegExp(`(?:^|[\\s])(?:ال|بال|و)?(${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[\\s])`);
      const m = re.exec(n);
      if (m && (!best || a.length > best.len)) {
        const s = m.index + m[0].length - m[1].length;
        best = { id: ex.id, start: s, end: s + m[1].length, len: a.length };
      }
    }
  }
  return best;
}

// ============ main ============
export function parse(input: string, ctx: ParseContext = {}): ParseResult {
  const now = ctx.now ?? new Date();
  const p = prepare(input);
  const n = p.norm.replace(/[؟?!]+/g, ' ? ').replace(/\s+/g, ' ').trim();
  const display = p.display.replace(/[؟?!]+/g, ' ? ').replace(/\s+/g, ' ').trim();
  const P: Prepared = { raw: input, display, norm: n };
  const today = ctx.now ? toISODate(now) : todayISO();
  if (!n) return { kind: 'unknown' };

  // confirmations
  if (RE_YES.test(n) && n.split(' ').length <= 4) return { kind: 'confirm_answer', yes: true };
  if (RE_UNDO.test(n)) return { kind: 'actions', actions: [{ type: 'undo_last' }] };

  // corrections: "لا كانت 400 مش 350" / "لا دي كانت مطاعم"
  const corr = RE_CORRECT.exec(n);
  if (corr && n.length > corr[0].length) {
    const rest = n.slice(corr[0].length);
    const before = rest.split(/\s(?:مش|not|بدل|instead of)\s/)[0];
    const money = findMoney(before);
    const cat = matchCategory(before, EXPENSE_CATEGORIES) ?? matchCategory(before, INCOME_CATEGORIES);
    const w = parseWhen(before, now);
    if (money.length || cat || w.date) {
      const a: Action = { type: 'correct_last' };
      if (money.length) a.amount = money[0].amount;
      if (cat) a.category = cat;
      if (w.date) a.date = w.date;
      return { kind: 'actions', actions: [a] };
    }
  }
  if (RE_NO.test(n) && n.split(' ').length <= 3) return { kind: 'confirm_answer', yes: false };
  if (RE_CANCEL.test(n) && n.split(' ').length <= 2) return { kind: 'cancel' };
  if (RE_HELP.test(n)) return { kind: 'actions', actions: [{ type: 'help' }] };

  // multi-sentence input: split and parse each, if all parts are understood
  const parts = display.split(/\s*(?:[.،؛\n]|\sوبعدين\s|\sand then\s)\s*/).filter((x) => x.trim().length > 2);
  if (parts.length > 1) {
    const results = parts.map((x) => parseOne(x, ctx, now, today));
    if (results.every((r) => r.kind === 'actions')) {
      return { kind: 'actions', actions: results.flatMap((r) => (r.kind === 'actions' ? r.actions : [])) };
    }
  }
  return parseOne(input, ctx, now, today, P);
}

function parseOne(input: string, ctx: ParseContext, now: Date, today: string, pre?: Prepared): ParseResult {
  const p = pre ?? prepare(input);
  const n = p.norm;
  const d = p.display;
  const q = RE_QUESTION.test(n);
  const money = findMoney(n);

  // ---------- small talk: greetings / thanks (short utterances only, so commands always win) ----------
  if (!money.length && n.split(' ').length <= 6) {
    if (RE_THANKS.test(n)) return act({ type: 'greet', kind: 'thanks' });
    if (RE_GREET.test(n)) return act({ type: 'greet', kind: /صباح|morning/.test(n) ? 'morning' : /مساء|evening/.test(n) ? 'evening' : 'hello' });
  }

  // ---------- gym ----------
  if (RE_WORKOUT_END.test(n)) return act({ type: 'finish_workout' });
  if (RE_WORKOUT_QUERY.test(n)) return act({ type: 'query_workouts', period: periodOf(n) ?? 'week' });
  if (RE_EX_QUERY.test(n)) {
    const ex = findExercise(n, ctx);
    if (ex) return act({ type: 'query_exercise', exercise: ex.id });
  }
  if (RE_WORKOUT_START.test(n) && !findExercise(n, ctx)) return act({ type: 'start_workout' });
  if (q && !RE_REPS.test(n) && !RE_WEIGHT.test(n) && !money.length) {
    const exq = findExercise(n, ctx);
    if (exq && /(?:اخر|آخر|last|كام|ايه|what)/.test(n)) return act({ type: 'query_exercise', exercise: exq.id });
  }

  const reps = RE_REPS.exec(n);
  const weight = RE_WEIGHT.exec(n);
  const setsCount = RE_SETS_COUNT.exec(n);
  const exercise = findExercise(n, ctx);

  const bareNum = /(?:^|\s)(\d+(?:\.\d+)?)(?:\s|$)/.exec(n);
  if (RE_WEIGHT_CHANGE.test(n) && !reps && (weight || bareNum)) return act({ type: 'set_weight', weight: Number((weight ?? bareNum)![1]) });
  if (RE_BODY.test(n) && !money.some((m) => m.currency !== 'EGP' || /جنيه|ج\.?م|egp|pound/.test(n)) && (weight || bareNum)) return act({ type: 'log_body', weight: Number((weight ?? bareNum)![1]) });
  if (RE_WAIST.test(n)) {
    const cm = /(\d+(?:\.\d+)?)\s*(?:سم|سنتي|cm)?/.exec(n);
    if (cm) return act({ type: 'log_body', waist: Number(cm[1]) });
  }

  if (exercise && (reps || weight || setsCount || RE_EXERCISE_START.test(n) || /(?:لعبت|عملت|سجل|did|logged)/.test(n))) {
    if (reps) {
      const count = setsCount && Number(setsCount[1]) !== Number(reps[1]) ? Number(setsCount[1]) : (setsCount && !RE_SET.test(n) ? Number(setsCount[1]) : 1);
      return act({ type: 'log_set', exercise: exercise.id, reps: Number(reps[1]), weight: weight ? Number(weight[1]) : undefined, count });
    }
    if (setsCount && !reps) {
      return clarify({ ar: 'كام عدة في كل مجموعة؟', en: 'How many reps per set?' }, { type: 'log_set', exercise: exercise.id, weight: weight ? Number(weight[1]) : undefined, count: Number(setsCount[1]) }, 'reps');
    }
    return act({ type: 'start_exercise', exercise: exercise.id, weight: weight ? Number(weight[1]) : undefined });
  }
  if (RE_EXERCISE_START.test(n) && /(?:تمرين|exercise)\s+\S+/.test(n) && !exercise) {
    const name = cleanNote(d.slice((/(?:تمرين|exercise)\s+/.exec(n)?.index ?? 0)).replace(/^(?:تمرين|exercise)\s+/i, ''));
    if (name) return act({ type: 'start_exercise', exercise: name });
  }
  // set during an active exercise: "المجموعة التانية 8 عدات" / "10 عدات على 40 كيلو"
  if (reps && (RE_SET.test(n) || ctx.activeExercise || ctx.hasActiveWorkout)) {
    if (!ctx.activeExercise) {
      return clarify({ ar: 'المجموعة دي لأنهي تمرين؟', en: 'Which exercise is this set for?' }, { type: 'log_set', reps: Number(reps[1]), weight: weight ? Number(weight[1]) : undefined }, 'exercise');
    }
    const so = RE_SET.exec(n);
    void so;
    return act({ type: 'log_set', reps: Number(reps[1]), weight: weight ? Number(weight[1]) : undefined, count: setsCount ? Number(setsCount[1]) : 1 });
  }
  if (RE_SET.test(n) && weight && ctx.activeExercise && !money.length) {
    return clarify({ ar: 'كام عدة؟', en: 'How many reps?' }, { type: 'log_set', weight: Number(weight[1]) }, 'reps');
  }

  // ---------- finance queries ----------
  if (RE_BUDGET.test(n)) return act({ type: 'query_budget', category: matchCategory(n, EXPENSE_CATEGORIES) ?? undefined });
  if (RE_BALANCE.test(n)) return act({ type: 'query_balance' });
  if (q && !money.length && (RE_SPENT.test(n) || /(?:صرفي|مصاريفي|مصروفاتي|spending|spend)/.test(n))) {
    return act({ type: 'query_spending', kind: 'expense', period: periodOf(n) ?? 'month', category: matchCategory(n, EXPENSE_CATEGORIES) ?? undefined });
  }
  if (q && !money.length && (RE_INCOME.test(n) || /(?:دخلي|دخل|income|earned)/.test(n))) {
    return act({ type: 'query_spending', kind: 'income', period: periodOf(n) ?? 'month' });
  }

  // ---------- habits / goals (explicit) ----------
  if (RE_HABIT_ADD.test(n)) {
    const name = cleanNote(d.slice(RE_HABIT_ADD.exec(n)!.index + RE_HABIT_ADD.exec(n)![0].length));
    if (name) return act({ type: 'add_habit', name });
    return clarify({ ar: 'اسم العادة إيه؟', en: "What's the habit called?" }, { type: 'add_habit' }, 'title');
  }
  if (RE_HABIT_QUERY.test(n)) return act({ type: 'query_habits' });
  if (RE_HABIT_DONE.test(n)) {
    const m = RE_HABIT_DONE.exec(n)!;
    const name = cleanNote(d.slice(m.index + m[0].length));
    if (name) return act({ type: 'log_habit', habit: name });
  }
  if (RE_GOAL_ADD.test(n)) {
    const m = RE_GOAL_ADD.exec(n)!;
    const restN = n.slice(m.index + m[0].length);
    const restD = d.slice(m.index + m[0].length);
    const w = parseWhen(restN, now);
    const tgt = /(\d+(?:\.\d+)?)\s*(جنيه|كيلو|كتاب|كتب|صفح[ةه]|km|كيلومتر|مر[ةه]|يوم|%)?/.exec(restN);
    let name = cut(restD, w.spans);
    if (tgt) name = name.replace(new RegExp(`\\s*${tgt[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), ' ');
    name = cleanNote(name.replace(/(?:قبل|by|بحلول|لحد)\s*$/, ''));
    if (!name) return clarify({ ar: 'الهدف إيه؟', en: "What's the goal?" }, { type: 'add_goal' }, 'title');
    const unit = tgt?.[2] ? (tgt[2] === 'جنيه' ? 'EGP' : tgt[2]) : undefined;
    return act({ type: 'add_goal', name, target: tgt ? Number(tgt[1]) : undefined, unit, deadline: w.date, category: unit === 'EGP' ? 'financial' : unit === 'كيلو' ? 'fitness' : /كتاب|كتب|صفح/.test(unit ?? '') ? 'reading' : undefined });
  }
  const gu = RE_GOAL_UPDATE.exec(n);
  if (gu && /(?:هدف|goal)/.test(n)) {
    const goal = cleanNote(d.slice(gu.index + gu[0].length));
    if (goal) return act({ type: 'update_goal', goal, amount: Number(gu[1]), mode: 'add' });
  }
  if (RE_GOAL_QUERY.test(n)) {
    const m = /(?:هدف|goal)\s+(.+?)(?:\s+(?:وصل|فين|كام)|$)/.exec(n);
    return act({ type: 'query_goal', goal: m ? cleanNote(m[1]) : undefined });
  }

  if (RE_REPORT.test(n)) return act({ type: 'report', period: /(?:شهر|month)/.test(n) ? 'month' : 'week' });
  if (RE_TODAY_SUMMARY.test(n)) return act({ type: 'summary_today' });

  // ---------- tasks ----------
  if (RE_TASK_LIST.test(n) && !RE_EVENT.test(n.replace(/^عندي\s+(?:ايه|كام)/, ''))) {
    const per = /(?:بكره|بكرا|tomorrow)/.test(n) ? 'tomorrow' : /(?:الاسبوع|week)/.test(n) ? 'week' : /(?:متاخر|فات\s+ميعاد|overdue)/.test(n) ? 'overdue' : /(?:كل|all)/.test(n) ? 'all' : 'today';
    if (/عندي\s+ايه|ورايا\s+ايه/.test(n) && !/مهام|تاسك/.test(n)) {
      const w = parseWhen(n, now);
      return act({ type: 'list_agenda', date: w.date ?? today });
    }
    return act({ type: 'list_tasks', period: per });
  }
  if (RE_AGENDA.test(n) && q) {
    const w = parseWhen(n, now);
    return act({ type: 'list_agenda', date: w.date ?? today });
  }

  const taskAdd = RE_TASK_ADD.exec(n) || RE_REMIND.exec(n) || (RE_MUST.test(n) && !money.length ? RE_MUST.exec(n) : null);
  if (taskAdd && taskAdd.index === 0) {
    const isRemind = RE_REMIND.test(n);
    const restN = n.slice(taskAdd[0].length);
    const restD = d.slice(taskAdd[0].length);
    const w = parseWhen(restN, now);
    let title = cleanNote(cut(restD, w.spans)).replace(/^(?:اني|ان|إني|إن|to|that)\s+/i, '');
    title = title.replace(/\s+(?:يوم|في|on|at)$/, '').trim();
    if (!title) return clarify({ ar: 'المهمة إيه بالظبط؟', en: 'What is the task?' }, { type: 'add_task', dueDate: w.date, dueTime: w.time, reminder: isRemind }, 'title');
    const rec = /(?:كل\s+يوم|يومي[اً]?|every day|daily)/.test(restN) ? 'daily' : /(?:كل\s+اسبوع|اسبوعي[اً]?|every week|weekly)/.test(restN) ? 'weekly' : /(?:كل\s+شهر|شهري[اً]?|every month|monthly)/.test(restN) ? 'monthly' : null;
    if (rec) title = title.replace(/\s*(?:كل\s+(?:يوم|اسبوع|شهر)|يومي[اً]?|اسبوعي[اً]?|شهري[اً]?|every (?:day|week|month)|daily|weekly|monthly)\s*/g, ' ').trim();
    const cat = TASK_CATEGORIES.find((c) => c.keywords.some((k) => (' ' + n + ' ').includes(' ' + k) ))?.key;
    const priority = /(?:مهم[ةه] جدا|ضروري|عاجل|urgent|important|high priority)/.test(n) ? 1 : undefined;
    if (priority) title = title.replace(/\s*(?:مهم[ةه] جدا|ضروري|عاجل|urgent|important|high priority)\s*/g, ' ').trim();
    return act({ type: 'add_task', title, dueDate: w.date ?? (isRemind && w.time ? today : null), dueTime: w.time, reminder: isRemind || !!w.time, category: cat, priority, recurrence: rec });
  }

  if (RE_POSTPONE.test(n) && !money.length) {
    const w = parseWhen(n, now);
    if (w.date) {
      const ref = /(?:دي|ده|it|that|this|ها(?:\s|$)|ه(?:\s|$))/.test(n) && !/مهم[ةه]\s+\S{3,}/.test(n.replace(/مهم[ةه]\s+(?:دي|ده)/, '')) ? 'last' : undefined;
      const m = /(?:مهم[ةه]|تاسك|task)\s+(.+)/.exec(cut(n, w.spans));
      const query = m && !/^(?:دي|ده|this|that)(?:\s|$)/.test(m[1]) ? cleanNote(m[1].replace(/\s*(?:ل|لي|ليوم|to|till|until)\s*$/, '')) : undefined;
      return act({ type: 'reschedule_task', ref: query ? undefined : ref ?? 'last', query, dueDate: w.date, dueTime: w.time });
    }
  }
  if (RE_DELETE.test(n) && /(?:مهم[ةه]|تاسك|task)/.test(n)) {
    const m = /(?:مهم[ةه]|تاسك|task)\s+(.+)/.exec(n);
    const query = m && !/^(?:دي|ده|this|that)(?:\s|$)/.test(m[1]) ? cleanNote(m[1]) : undefined;
    return act({ type: 'delete_task', query, ref: query ? undefined : 'last' });
  }

  // ---------- money: income / expense ----------
  const isIncome = RE_INCOME.test(n);
  const isSpend = RE_SPENT.test(n);
  const followUp = /^(?:و\s*)?(?:كمان|و|and|also|plus)\s/.test(n) || /^\d/.test(n);
  const lastMoney = ctx.lastActionType === 'add_expense' || ctx.lastActionType === 'add_income';
  const recurringHit = (ctx.recurringTitles ?? []).find((t) => n.includes(normTitle(t)));

  if ((isSpend || isIncome || (money.length && (followUp || lastMoney))) && !q) {
    const kind: 'expense' | 'income' = isIncome && !isSpend ? 'income' : isSpend ? 'expense' : ctx.lastActionType === 'add_income' ? 'income' : 'expense';
    if (kind === 'expense' && recurringHit && money.length <= 1 && /(?:قسط|اشتراك|ايجار|فاتور|نت|internet|rent|subscription)/.test(n)) {
      return act({ type: 'pay_recurring', query: recurringHit, amount: money[0]?.amount, date: parseWhen(n, now).date ?? today });
    }
    if (!money.length) {
      const note = cleanNote(stripVerbs(d, n));
      return clarify(
        kind === 'expense' ? { ar: note ? `صرفت كام على ${note}؟` : 'صرفت كام؟', en: 'How much did you spend?' } : { ar: 'قبضت كام؟', en: 'How much did you receive?' },
        { type: kind === 'expense' ? 'add_expense' : 'add_income', note, category: note ? matchCategory(n, kind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES) ?? undefined : undefined },
        'amount',
      );
    }
    const w = parseWhen(n, now);
    const date = w.date && w.date <= today ? w.date : today;
    const acc = accountHint(n);
    const actions: Action[] = [];
    // Segment: description for each amount = words after it (until next amount), else words before it
    for (let i = 0; i < money.length; i++) {
      const mny = money[i];
      const nextStart = i + 1 < money.length ? money[i + 1].start : n.length;
      const prevEnd = i > 0 ? money[i - 1].end : 0;
      let afterD = d.slice(mny.end, nextStart);
      let afterN = n.slice(mny.end, nextStart);
      // trailing "و" belongs to the next item
      afterD = afterD.replace(/\s+و\s*$/, '');
      afterN = afterN.replace(/\s+و\s*$/, '');
      let beforeD = d.slice(prevEnd, mny.start);
      let beforeN = n.slice(prevEnd, mny.start);
      if (i === 0) { beforeD = stripVerbs(beforeD, beforeN); beforeN = foldBasic(beforeD); }
      let noteD = cleanNote(stripDates(stripAcct(afterD)));
      let noteN = afterN;
      if (!noteD || /^(?:بس|فقط|only)$/.test(noteD)) { noteD = cleanNote(stripDates(stripAcct(beforeD))); noteN = beforeN; }
      noteD = noteD.replace(/^(?:و|and)\s+/, '').replace(/^(?:كمان|also)\s+/, '').trim();
      const defs = kind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
      let cat = matchCategory(foldBasic(noteN), defs) ?? matchCategory(foldBasic(noteD), defs);
      if (!cat && kind === 'income' && /(?:قبضت|مرتب|salary)/.test(n)) cat = 'salary';
      if (!cat && money.length === 1) cat = matchCategory(n, defs);
      if (kind === 'expense' && !cat && !noteD) {
        return clarify({ ar: `صرفت ${mny.amount} على إيه؟`, en: `What did you spend ${mny.amount} on?` }, { type: 'add_expense', amount: mny.amount, currency: mny.currency, date, account: acc }, 'note');
      }
      const base = { amount: mny.amount, currency: mny.currency, category: cat ?? (kind === 'expense' ? 'other' : 'income_other'), note: noteD, date, account: acc };
      actions.push(kind === 'expense' ? { type: 'add_expense', ...base } : { type: 'add_income', ...base });
    }
    return { kind: 'actions', actions };
  }

  // ---------- calendar event: "عندي جيم الساعة 7" ----------
  const ev = RE_EVENT.exec(n);
  if (ev) {
    const restN = n.slice(ev[0].length);
    const restD = d.slice(ev[0].length);
    const w = parseWhen(restN, now);
    if (w.date || w.time) {
      const title = cleanNote(cut(restD, w.spans).replace(/^(?:ميعاد|معاد)\s+/, (x) => x));
      if (!title) return clarify({ ar: 'الميعاد ده بتاع إيه؟', en: "What's the event?" }, { type: 'add_event', date: w.date ?? today, time: w.time, kind: 'personal' }, 'title');
      const kind = /(?:جيم|تمرين|gym|workout|تدريب)/.test(restN) ? 'gym' : /(?:قسط|فاتور|دفع|payment|bill)/.test(restN) ? 'payment' : 'personal';
      return act({ type: 'add_event', title, date: w.date ?? today, time: w.time, kind });
    }
  }

  // ---------- habits by keyword ("شربت مية", "قريت النهارده") ----------
  for (const h of [...(ctx.habitNames ?? []), ...HABIT_TEMPLATES.map((t) => ({ name: t.name, keywords: t.keywords }))]) {
    const keys = [h.name, ...h.keywords].map(foldBasic).filter(Boolean);
    if (keys.some((k) => (' ' + n + ' ').includes(' ' + k) || (k.length > 3 && n.includes(k)))) {
      const cnt = /(\d+)\s*(?:كوباي|مرات|مره|كاسات|glasses|times)/.exec(n);
      if (/(?:عملت|خلصت|شربت|قريت|قرات|مشيت|نمت|اتمطيت|روحت|اتمرنت|did|done|drank|read|walked|slept|went|stretched)/.test(n) || keys.some((k) => n === k)) {
        return act({ type: 'log_habit', habit: h.name, count: cnt ? Number(cnt[1]) : undefined });
      }
    }
  }

  // ---------- complete task ("خلصت مهمة شراء الحاجات") ----------
  const done = RE_TASK_DONE.exec(n);
  if (done) {
    const rest = cleanNote(d.slice(done.index + done[0].length));
    if (!rest || /^(?:دي|ده|it|this|that|ها)$/.test(rest)) return act({ type: 'complete_task', ref: 'last' });
    return act({ type: 'complete_task', query: rest });
  }

  if (RE_AGENDA.test(n)) {
    const w = parseWhen(n, now);
    return act({ type: 'list_agenda', date: w.date ?? today });
  }
  if (RE_WORKOUT_START.test(n)) return act({ type: 'start_workout' });
  return { kind: 'unknown' };
}

// ---------- small utilities ----------
function act(a: Action): ParseResult { return { kind: 'actions', actions: [a] }; }
function clarify(ask: Clarification['ask'], partial: Clarification['partial'], field: Clarification['field']): ParseResult {
  return { kind: 'clarify', clarification: { type: 'clarify', ask, partial, field } };
}
function foldBasic(s: string): string { return foldLetters(stripMarks(digitsToLatin(s))); }
function normTitle(s: string): string { return foldBasic(s).replace(/^ال/, ''); }

const VERBS = /(?:^|\s)(?:انا|أنا|i|النهارده|انهارده|today|يا كي دي|kd)?\s*(?:صرفت|دفعت|اشتريت|جبت|حاسبت|دفعنا|صرفنا|قبضت|استلمت|جالي|جاتلي|حولولي|كسبت|paid|spent|bought|received|earned|got|سجل(?:لي)?\s+مصروف|مصروف)(?=\s|$)/g;
function stripVerbs(d: string, n: string): string {
  // operate on indexes from normalized text for robustness
  let out = '';
  let last = 0;
  const re = new RegExp(VERBS.source, 'g');
  let m: RegExpExecArray | null;
  const nn = foldBasic(d);
  void n;
  while ((m = re.exec(nn))) { out += d.slice(last, m.index) + ' '; last = m.index + m[0].length; }
  out += d.slice(last);
  return out.replace(/^(?:انا|أنا|I)\s+/i, '').replace(/\s+/g, ' ').trim();
}
function stripDates(s: string): string {
  const n = foldBasic(s);
  if (n.length !== s.length) return s;
  return cut(s, parseWhen(n).spans.filter(([a, b]) => b - a > 0));
}
function stripAcct(s: string): string {
  return s.replace(/\s*(?:بال|ب|من |على |عال)?\s*(?:فيزا|visa|كريدت|credit card|credit|كارت|الكارت|كاش|cash|نقدي|البنك|bank|انستاباي|instapay|فودافون كاش|المحفظه|المحفظة)/gi, ' ').trim();
}

export function normalizeForMatch(s: string): string { return foldBasic(s); }
