// The structured action vocabulary shared by the offline parser and the optional cloud interpreter.
// The executor is the ONLY place that touches the database.
import type { Period } from '../lib/dates';

export type Action =
  | { type: 'add_expense'; amount: number; currency?: string; category: string; note: string; date: string; account?: string }
  | { type: 'add_income'; amount: number; currency?: string; category: string; note: string; date: string; account?: string }
  | { type: 'pay_recurring'; query: string; amount?: number; date: string }
  | { type: 'query_spending'; period: Period; category?: string; kind: 'expense' | 'income' }
  | { type: 'query_budget'; category?: string }
  | { type: 'query_balance' }
  | { type: 'add_task'; title: string; dueDate?: string | null; dueTime?: string | null; category?: string; priority?: 1 | 2 | 3; reminder?: boolean; recurrence?: 'daily' | 'weekly' | 'monthly' | null }
  | { type: 'complete_task'; query?: string; ref?: 'last' }
  | { type: 'reschedule_task'; query?: string; ref?: 'last'; dueDate: string; dueTime?: string | null }
  | { type: 'delete_task'; query?: string; ref?: 'last' }
  | { type: 'list_tasks'; period: 'today' | 'tomorrow' | 'week' | 'overdue' | 'all' }
  | { type: 'add_event'; title: string; date: string; time?: string | null; kind: 'personal' | 'gym' | 'payment' | 'reminder' }
  | { type: 'list_agenda'; date: string }
  | { type: 'start_workout' }
  | { type: 'start_exercise'; exercise: string; weight?: number }
  | { type: 'log_set'; exercise?: string; reps: number; weight?: number; count?: number }
  | { type: 'set_weight'; weight: number }
  | { type: 'finish_workout' }
  | { type: 'query_exercise'; exercise: string }
  | { type: 'query_workouts'; period: Period }
  | { type: 'log_body'; weight?: number; waist?: number }
  | { type: 'log_habit'; habit: string; count?: number }
  | { type: 'add_habit'; name: string }
  | { type: 'query_habits' }
  | { type: 'add_goal'; name: string; target?: number; unit?: string; deadline?: string | null; category?: string }
  | { type: 'update_goal'; goal: string; amount: number; mode: 'add' | 'set' }
  | { type: 'query_goal'; goal?: string }
  | { type: 'report'; period: 'week' | 'month' }
  | { type: 'undo_last' }
  | { type: 'correct_last'; amount?: number; category?: string; date?: string }
  | { type: 'summary_today' }
  | { type: 'help' }
  | { type: 'greet'; kind: 'hello' | 'morning' | 'evening' | 'thanks' };

export type ActionType = Action['type'];

/** Fields the parser could not determine and must ask for (never invented). */
export interface Clarification {
  type: 'clarify';
  ask: { ar: string; en: string };
  // partial action waiting for the missing field
  partial: Partial<Action> & { type: ActionType };
  field: 'amount' | 'note' | 'date' | 'exercise' | 'reps' | 'title' | 'which';
  reasked?: boolean; // asked a second time after a non-answer
}

export type ParseResult =
  | { kind: 'actions'; actions: Action[] }
  | { kind: 'clarify'; clarification: Clarification }
  | { kind: 'confirm_answer'; yes: boolean }
  | { kind: 'cancel' }
  | { kind: 'unknown' };

export const DESTRUCTIVE: ActionType[] = ['delete_task', 'undo_last'];

// ---- validation (used for cloud results, which are untrusted) ----
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const PERIODS = ['today', 'yesterday', 'week', 'last_week', 'month', 'last_month', 'year', 'all'];

export function validateAction(a: Record<string, unknown>): Action | null {
  const t = a.type;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a)) if (v !== null && v !== undefined && v !== '') clean[k] = v;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c: any = clean;
  switch (t) {
    case 'add_expense': case 'add_income':
      return isNum(c.amount) && c.amount > 0 && isDate(c.date) ? { ...c, note: c.note ?? '', category: c.category ?? (t === 'add_income' ? 'income_other' : 'other') } as Action : null;
    case 'pay_recurring': return isStr(c.query) && isDate(c.date) ? c as Action : null;
    case 'query_spending': return PERIODS.includes(c.period) ? { kind: 'expense', ...c } as Action : null;
    case 'add_task': return isStr(c.title) ? c as Action : null;
    case 'complete_task': case 'delete_task': return isStr(c.query) || c.ref === 'last' ? c as Action : null;
    case 'reschedule_task': return (isStr(c.query) || c.ref === 'last') && isDate(c.dueDate) ? c as Action : null;
    case 'list_tasks': return ['today', 'tomorrow', 'week', 'overdue', 'all'].includes(c.period) ? c as Action : null;
    case 'add_event': return isStr(c.title) && isDate(c.date) ? { kind: 'personal', ...c } as Action : null;
    case 'list_agenda': return isDate(c.date) ? c as Action : null;
    case 'start_exercise': case 'query_exercise': return isStr(c.exercise) ? c as Action : null;
    case 'log_set': return isNum(c.reps) && c.reps > 0 ? c as Action : null;
    case 'set_weight': return isNum(c.weight) && c.weight >= 0 ? c as Action : null;
    case 'query_workouts': return PERIODS.includes(c.period) ? c as Action : null;
    case 'log_body': return isNum(c.weight) || isNum(c.waist) ? c as Action : null;
    case 'log_habit': return isStr(c.habit) ? c as Action : null;
    case 'add_habit': return isStr(c.name) ? c as Action : null;
    case 'add_goal': return isStr(c.name) ? c as Action : null;
    case 'update_goal': return isStr(c.goal) && isNum(c.amount) && (c.mode === 'add' || c.mode === 'set') ? c as Action : null;
    case 'report': return c.period === 'week' || c.period === 'month' ? c as Action : null;
    case 'correct_last': return isNum(c.amount) || isStr(c.category) || isDate(c.date) ? c as Action : null;
    case 'query_budget': case 'query_balance': case 'start_workout': case 'finish_workout': case 'query_habits':
    case 'greet': return ['hello', 'morning', 'evening', 'thanks'].includes(c.kind) ? c as Action : { type: 'greet', kind: 'hello' };
    case 'query_goal': case 'undo_last': case 'summary_today': case 'help':
      return c as Action;
    default: return null;
  }
}
