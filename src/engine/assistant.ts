// Conversation orchestrator: text → (offline parser | optional cloud) → confirm/clarify → executor → reply.
import { db } from '../db/db';
import { uid } from '../lib/ids';
import { today } from '../lib/dates';
import { getSettings } from '../lib/settings';
import { parse, type ParseContext } from '../nlu/parser';
import { prepare } from '../nlu/normalize';
import type { Action, Clarification } from './actions';
import { execute, type Bi, type ConvState, type ExecResult } from './executor';
import { buildCloudPayload, cloudInterpret } from './cloud';
import { sayMoney } from '../lib/format';
import type { Change } from '../db/types';

// normalized forms (أ→ا, ة→ه, ى→ي)
const RE_DONT_CARE = /^(?:مش\s+مهم|اي\s+حاجه|حاجات|حاجه|متفرقات|مش\s+فاكر|انسي|كده|misc|whatever|anything|stuff|other)[\s.!،]*$/;
const RE_FILLER = /(?:^|\s)(?:ايه|ازاي|ليه|بقولك|بقول\s+لك|يعني|مش\s+فاهم|مفهمتش|انت|انتي|اسمع|استني|بتقول|هو\s+في\s+ايه|what|why|huh)(?:\s|$)|[؟?]/;
function isNonAnswer(input: string): boolean { return RE_FILLER.test(prepare(input).norm); }

export interface Turn { id: string; role: 'user' | 'kd'; text: string; at: number; tone?: 'ok' | 'ask' | 'error' | 'info'; via?: 'local' | 'cloud' }

type Pending =
  | { kind: 'confirm'; actions: Action[]; prompt: Bi }
  | { kind: 'clarify'; c: Clarification };

const HISTORY_KEY = 'kd.conversation';
const STATE_KEY = 'kd.convstate';

export class Assistant {
  state: ConvState = {};
  pending: Pending | null = null;
  history: Turn[] = [];
  private listeners = new Set<() => void>();

  constructor(private persist = typeof localStorage !== 'undefined') {
    if (this.persist) {
      try {
        this.history = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
        this.state = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}');
      } catch { /* ignore corrupt cache */ }
    }
  }

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() {
    if (this.persist) {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history.slice(-60)));
      localStorage.setItem(STATE_KEY, JSON.stringify(this.state));
    }
    for (const l of this.listeners) l();
  }
  clearHistory() { this.history = []; this.pending = null; this.emit(); }

  private push(role: Turn['role'], text: string, tone?: Turn['tone'], via?: Turn['via']) {
    this.history = [...this.history, { id: uid('m'), role, text, at: Date.now(), tone, via }];
    this.emit();
  }

  async context(): Promise<ParseContext> {
    const [ex, habits, goals, rec, active] = await Promise.all([
      db.exercises.toArray(), db.habits.filter((h) => !h.archived).toArray(), db.goals.toArray(),
      db.recurring.filter((r) => r.active).toArray(), db.workouts.where('status').equals('active').first(),
    ]);
    const hasActive = !!active && active.date === today();
    if (!hasActive && this.state.activeExercise) this.state.activeExercise = null;
    return {
      lastActionType: this.state.lastActionType,
      activeExercise: this.state.activeExercise?.id ?? null,
      hasActiveWorkout: hasActive,
      habitNames: habits.map((h) => ({ name: h.name, keywords: h.keywords })),
      exerciseAliases: ex.map((e) => ({ id: e.id, aliases: [...e.aliases, e.name.toLowerCase(), prepare(e.nameAr).norm] })),
      goalNames: goals.map((g) => g.name),
      recurringTitles: rec.map((r) => r.title),
    };
  }

  /** Main entry. Returns KD's reply text (in the reply language). */
  async handle(text: string, opts: { source?: 'voice' | 'text' } = {}): Promise<{ reply: string; tone: Turn['tone'] }> {
    void opts;
    const input = text.trim();
    if (!input) return { reply: '', tone: 'info' };
    this.push('user', input);
    const s = await getSettings();
    const L = (b: Bi) => (s.replyLang === 'ar' ? b.ar : b.en);
    const ctx = await this.context();
    let parsed = parse(input, ctx);

    // ---- pending confirmation ----
    if (this.pending?.kind === 'confirm') {
      const p = this.pending;
      if (parsed.kind === 'confirm_answer' || parsed.kind === 'cancel') {
        this.pending = null;
        if (parsed.kind === 'confirm_answer' && parsed.yes) return this.run(p.actions, input, L, true, 'local');
        return this.say(L({ ar: 'تمام، مش هعمل حاجة.', en: "Okay, I won't do it." }), 'info');
      }
      this.pending = null; // new command → drop the question
    }

    // ---- pending clarification ----
    if (this.pending?.kind === 'clarify') {
      const c = this.pending.c;
      if (parsed.kind === 'cancel' || (parsed.kind === 'confirm_answer' && !parsed.yes)) {
        this.pending = null;
        return this.say(L({ ar: 'تمام، لغيتها.', en: 'Okay, cancelled.' }), 'info');
      }
      // A non-answer to "what was it for?" («بقولك ايه», «يعني ايه؟») must never become the item's name.
      const filled = this.fill(c, input, ctx);
      const vague = !filled || ('category' in filled && filled.category === 'other' && !RE_DONT_CARE.test(prepare(input).norm));
      if (c.field === 'note' && parsed.kind !== 'actions' && vague && isNonAnswer(input)) {
        const cp = c.partial as Record<string, unknown>; const amt = sayMoney(Number(cp.amount ?? 0), String(cp.currency ?? 'EGP')), amtEn = sayMoney(Number(cp.amount ?? 0), String(cp.currency ?? 'EGP'), 'en');
        if (!c.reasked) {
          this.pending = { kind: 'clarify', c: { ...c, reasked: true } };
          return this.say(L({ ar: `قصدي: الـ${amt} دول صرفتهم على إيه؟ قول مثلاً «أكل» أو «بنزين» أو «مواصلات»، ولو مش مهم قول «حاجات».`, en: `I mean: what were the ${amtEn} for? Say e.g. "food", "fuel" or "transport" — or "misc" if it doesn't matter.` }), 'ask');
        }
        this.pending = null;
        return this.say(L({ ar: `تمام، مسجلتش الـ${amt}. لما تحب قول مثلاً «صرفت 500 جنيه أكل».`, en: `Okay, I didn't record the ${amtEn}. Say e.g. "spent 500 on food" when you're ready.` }), 'info');
      }
      if (filled && (parsed.kind === 'unknown' || parsed.kind === 'clarify' || c.field === 'amount' || c.field === 'reps' || (parsed.kind === 'actions' && parsed.actions[0].type === c.partial.type && c.field !== 'note'))) {
        this.pending = null;
        return this.run([filled], input, L, false, 'local');
      }
      this.pending = null;
    }

    // ---- cloud (optional) ----
    let via: 'local' | 'cloud' = 'local';
    const cloudReady = s.cloudEnabled && !!s.cloudConsentAt && !!s.cloudEndpoint && (typeof navigator === 'undefined' || navigator.onLine);
    if (cloudReady && (s.cloudMode === 'always' || parsed.kind === 'unknown') && parsed.kind !== 'confirm_answer') {
      try {
        const payload = await buildCloudPayload(input, this.history.slice(-7, -1).map((t) => ({ role: t.role, text: t.text })), this.state.activeExercise?.id ?? null);
        const r = await cloudInterpret(payload);
        if (r.actions.length) { parsed = { kind: 'actions', actions: r.actions }; via = 'cloud'; }
        else if (r.clarify) return this.say(r.clarify, 'ask', 'cloud');
      } catch (e) {
        console.warn('cloud interpret failed', e);
      }
    }

    switch (parsed.kind) {
      case 'actions': return this.run(parsed.actions, input, L, false, via);
      case 'clarify':
        this.pending = { kind: 'clarify', c: parsed.clarification };
        return this.say(L(parsed.clarification.ask), 'ask');
      case 'confirm_answer':
        return this.say(L(parsed.yes ? { ar: 'تمام 👍', en: 'Okay 👍' } : { ar: 'ماشي.', en: 'Alright.' }), 'info');
      case 'cancel':
        return this.say(L({ ar: 'تمام.', en: 'Okay.' }), 'info');
      default:
        return this.say(L({
          ar: cloudReady ? 'معلش مفهمتش. ممكن تقولها بطريقة تانية؟' : 'معلش مفهمتش. جرب مثلاً: «صرفت 200 جنيه أكل» أو «ضيف مهمة أكلم أحمد بكرة».',
          en: "Sorry, I didn't get that. Try: \"spent 200 on food\" or \"add task call Ahmed tomorrow\".",
        }), 'error');
    }
  }

  private fill(c: Clarification, input: string, ctx: ParseContext): Action | null {
    const p = prepare(input);
    const num = /(\d+(?:\.\d+)?)/.exec(p.norm);
    const partial = { ...c.partial } as Record<string, unknown>;
    switch (c.field) {
      case 'amount':
        if (!num) return null;
        if (partial.type === 'log_set') partial.weight = Number(num[1]);
        else if (partial.type === 'add_goal') partial.target = Number(num[1]);
        else partial.amount = Number(num[1]);
        if ((partial.type === 'add_expense' || partial.type === 'add_income')) {
          partial.date = partial.date ?? today();
          if (!partial.category) {
            const r = parse(`صرفت ${num[1]} ${partial.note ?? ''}`, ctx);
            partial.category = r.kind === 'actions' && 'category' in r.actions[0] ? r.actions[0].category : partial.type === 'add_income' ? 'income_other' : 'other';
          }
          partial.note = partial.note ?? '';
        }
        break;
      case 'reps':
        if (!num) return null;
        partial.reps = Number(num[1]);
        break;
      case 'note': {
        if (RE_DONT_CARE.test(p.norm)) return { type: 'add_expense', amount: partial.amount as number, currency: partial.currency as string, category: 'other', note: '', date: (partial.date as string) ?? today(), account: partial.account as string | undefined };
        const r = parse(`صرفت ${partial.amount} ${input}`, ctx);
        if (r.kind === 'actions' && r.actions[0].type === 'add_expense') return { ...r.actions[0], amount: partial.amount as number, currency: partial.currency as string, date: (partial.date as string) ?? today(), account: partial.account as string | undefined };
        return null;
      }
      case 'exercise': {
        const ex = ctx.exerciseAliases?.find((e) => e.aliases.some((a) => (' ' + p.norm + ' ').includes(' ' + a + ' ') || p.norm.includes(a)));
        partial.exercise = ex?.id ?? input;
        break;
      }
      case 'title':
        if (partial.type === 'add_habit' || partial.type === 'add_goal') partial.name = input;
        else partial.title = input;
        break;
      default: return null;
    }
    return partial as unknown as Action;
  }

  private say(text: string, tone: Turn['tone'], via?: Turn['via']) {
    this.push('kd', text, tone, via);
    return { reply: text, tone };
  }

  private async run(actions: Action[], utterance: string, L: (b: Bi) => string, force: boolean, via: 'local' | 'cloud') {
    const replies: string[] = [];
    const allChanges: Change[] = [];
    const okResults: { a: Action; r: ExecResult }[] = [];
    let tone: Turn['tone'] = 'ok';
    for (let i = 0; i < actions.length; i++) {
      const a = actions[i];
      let r: ExecResult;
      try {
        r = await execute(a, this.state, { force });
      } catch (e) {
        console.error(e);
        r = { ok: false, changes: [], reply: { ar: 'حصلت مشكلة ومتنفذتش العملية.', en: 'Something went wrong; nothing was done.' } };
      }
      allChanges.push(...r.changes);
      if (r.confirm) {
        const follow = (r.data as { followUp?: Action[] } | undefined)?.followUp;
        this.pending = { kind: 'confirm', actions: follow ?? actions.slice(i), prompt: r.confirm };
        if (replies.length) replies.push(L(r.confirm)); else replies.push(L(r.confirm));
        tone = 'ask';
        break;
      }
      if (r.clarify) {
        this.pending = { kind: 'clarify', c: r.clarify };
        replies.push(L(r.clarify.ask));
        tone = 'ask';
        break;
      }
      if (r.ok) okResults.push({ a, r }); else tone = 'error';
      replies.push(L(r.reply));
      this.state.lastActionType = a.type;
    }
    // Combine multiple expenses into one natural sentence: "تمام، سجلت 550 جنيه مصاريف."
    const exp = okResults.filter((x) => x.a.type === 'add_expense');
    let reply = replies.join(' ');
    if (exp.length > 1 && exp.length === okResults.length && tone === 'ok') {
      const total = exp.reduce((s, x) => s + (x.a as { amount: number }).amount, 0);
      const cur = (exp[0].r.data as { tx: { currency: string } }).tx.currency;
      this.state.lastTxIds = exp.map((x) => (x.r.data as { tx: { id: string } }).tx.id);
      reply = L({ ar: `تمام، سجلت ${sayMoney(total, cur)} مصاريف.`, en: `Done, logged ${sayMoney(total, cur, 'en')} in expenses.` });
    }
    if (allChanges.length) {
      await db.actionLog.add({ id: uid('a'), at: Date.now(), utterance, reply, via, changes: allChanges });
    }
    return this.say(reply, tone, via);
  }
}

export const assistant = new Assistant();
