// UI-side mutations (manual edits). Each writes an action-log entry so "undo" works for taps too.
import { db } from '../db/db';
import type { Change, Habit, Task } from '../db/types';
import { uid } from './ids';
import { today } from './dates';
import { spawnNextOccurrence } from '../engine/executor';

export async function logManual(utterance: string, changes: Change[]) {
  if (changes.length) await db.actionLog.add({ id: uid('a'), at: Date.now(), utterance, reply: '', via: 'manual', changes });
}

export async function toggleTask(t: Task) {
  const changes: Change[] = [{ table: 'tasks', id: t.id, before: { ...t } }];
  if (t.status === 'open') {
    await db.tasks.update(t.id, { status: 'done', completedAt: Date.now(), updatedAt: Date.now() });
    await spawnNextOccurrence(t, changes);
  } else {
    await db.tasks.update(t.id, { status: 'open', completedAt: null, updatedAt: Date.now() });
  }
  await logManual(`✓ ${t.title}`, changes);
}

export async function setHabitCount(h: Habit, date: string, count: number) {
  const changes: Change[] = [];
  const ex = await db.habitLogs.where('[habitId+date]').equals([h.id, date]).first();
  if (ex) {
    changes.push({ table: 'habitLogs', id: ex.id, before: { ...ex } });
    if (count <= 0) await db.habitLogs.delete(ex.id);
    else await db.habitLogs.update(ex.id, { count });
  } else if (count > 0) {
    const row = { id: uid('hl'), habitId: h.id, date, count };
    await db.habitLogs.add(row);
    changes.push({ table: 'habitLogs', id: row.id, before: null });
  }
  await logManual(`◇ ${h.name}`, changes);
}

export async function toggleHabit(h: Habit, date = today()) {
  const ex = await db.habitLogs.where('[habitId+date]').equals([h.id, date]).first();
  const cur = ex?.count ?? 0;
  if (h.targetPerDay > 1) await setHabitCount(h, date, cur >= h.targetPerDay ? 0 : cur + 1);
  else await setHabitCount(h, date, cur >= 1 ? 0 : 1);
}

export async function putWithLog<T extends { id: string }>(table: string, row: T, label: string) {
  const before = (await db.table(table).get(row.id)) ?? null;
  await db.table(table).put(row);
  await logManual(label, [{ table, id: row.id, before }]);
}
export async function deleteWithLog(table: string, id: string, label: string) {
  const before = await db.table(table).get(id);
  if (!before) return;
  await db.table(table).delete(id);
  await logManual(label, [{ table, id, before }]);
}
