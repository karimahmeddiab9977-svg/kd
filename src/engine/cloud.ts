// OPTIONAL cloud interpreter. Disabled by default. Only used after explicit consent in Settings.
// Sends ONLY: the utterance text, current date/time/timezone, the last few conversation lines,
// and the NAMES of your exercises, habits, goals, recurring payments and open tasks (to resolve references).
// It NEVER sends amounts, transaction history, balances, body metrics or audio.
// The provider API key lives on YOUR proxy server (see /server), never in this app.
import { db } from '../db/db';
import { getSettings } from '../lib/settings';
import { today, nowTime } from '../lib/dates';
import { validateAction, type Action } from './actions';

export interface CloudPayload {
  text: string;
  today: string;
  time: string;
  weekday: number;
  timezone: string;
  replyLang: 'ar' | 'en';
  recent: { role: 'user' | 'kd'; text: string }[];
  names: { exercises: { id: string; name: string }[]; habits: string[]; goals: string[]; recurring: string[]; openTasks: string[]; activeExercise: string | null };
}

export async function buildCloudPayload(text: string, recent: CloudPayload['recent'], activeExercise: string | null): Promise<CloudPayload> {
  const [ex, habits, goals, rec, tasks] = await Promise.all([
    db.exercises.toArray(), db.habits.filter((h) => !h.archived).toArray(), db.goals.toArray(),
    db.recurring.filter((r) => r.active).toArray(), db.tasks.where('status').equals('open').toArray(),
  ]);
  const s = await getSettings();
  return {
    text,
    today: today(),
    time: nowTime(),
    weekday: new Date().getDay(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    replyLang: s.replyLang,
    // KD's own replies may echo stored figures (totals, balances): mask every number before it leaves the device
    recent: recent.slice(-6).map((r) => (r.role === 'kd' ? { ...r, text: r.text.replace(/[0-9\u0660-\u0669]+([.,\u066B\u066C][0-9\u0660-\u0669]+)*/g, '#') } : r)),
    names: {
      exercises: ex.map((e) => ({ id: e.id, name: `${e.name} / ${e.nameAr}` })),
      habits: habits.map((h) => h.name),
      goals: goals.map((g) => g.name),
      recurring: rec.map((r) => r.title),
      openTasks: tasks.slice(0, 40).map((t) => t.title),
      activeExercise,
    },
  };
}

export class CloudError extends Error {}

export async function cloudInterpret(payload: CloudPayload): Promise<{ actions: Action[]; clarify?: string }> {
  const s = await getSettings();
  if (!s.cloudEnabled || !s.cloudConsentAt) throw new CloudError('cloud disabled');
  if (!s.cloudEndpoint) throw new CloudError('no endpoint');
  if (!navigator.onLine) throw new CloudError('offline');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(s.cloudEndpoint.replace(/\/$/, '') + '/interpret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(s.cloudToken ? { Authorization: `Bearer ${s.cloudToken}` } : {}) },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new CloudError(`HTTP ${res.status}`);
    const json = (await res.json()) as { actions?: Record<string, unknown>[]; clarify?: string | null };
    const actions = (json.actions ?? []).map(validateAction).filter((a): a is Action => a !== null);
    return { actions, clarify: json.clarify ?? undefined };
  } finally {
    clearTimeout(timer);
  }
}

export async function testCloud(): Promise<string> {
  const p = await buildCloudPayload('صرفت 10 جنيه اختبار', [], null);
  const r = await cloudInterpret(p);
  return JSON.stringify(r.actions);
}
