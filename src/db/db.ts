import Dexie, { type EntityTable } from 'dexie';
import type {
  Task, CalEvent, Transaction, Account, Budget, RecurringPayment, Exercise, Workout, WorkoutSet,
  Program, BodyMetric, Habit, HabitLog, Goal, ActionLogEntry, SettingRow,
} from './types';
import { EXERCISE_LIBRARY } from './exerciseLibrary';
import { uid } from '../lib/ids';

export class KDDatabase extends Dexie {
  tasks!: EntityTable<Task, 'id'>;
  events!: EntityTable<CalEvent, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  accounts!: EntityTable<Account, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  recurring!: EntityTable<RecurringPayment, 'id'>;
  exercises!: EntityTable<Exercise, 'id'>;
  workouts!: EntityTable<Workout, 'id'>;
  sets!: EntityTable<WorkoutSet, 'id'>;
  programs!: EntityTable<Program, 'id'>;
  body!: EntityTable<BodyMetric, 'id'>;
  habits!: EntityTable<Habit, 'id'>;
  habitLogs!: EntityTable<HabitLog, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  actionLog!: EntityTable<ActionLogEntry, 'id'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name = 'kd') {
    super(name);
    // Schema v1. Future changes: add this.version(2).stores({...}).upgrade(tx => ...) — never edit v1 in place,
    // so existing on-device data migrates safely on app updates.
    this.version(1).stores({
      tasks: 'id, status, dueDate, category, completedAt, createdAt',
      events: 'id, date, kind',
      transactions: 'id, date, kind, category, accountId, createdAt, recurringId',
      accounts: 'id, type',
      budgets: 'id, &category',
      recurring: 'id, active',
      exercises: 'id, name',
      workouts: 'id, date, status, startedAt',
      sets: 'id, workoutId, exerciseId, date, createdAt',
      programs: 'id, active',
      body: 'id, date',
      habits: 'id, archived',
      habitLogs: 'id, &[habitId+date], habitId, date',
      goals: 'id, category, deadline',
      actionLog: 'id, at',
      settings: 'key',
    });
    this.on('populate', (tx) => {
      tx.table('exercises').bulkAdd(EXERCISE_LIBRARY.map((e) => ({ ...e })));
      tx.table('accounts').bulkAdd([
        { id: 'acc-cash', name: 'كاش', type: 'cash', currency: 'EGP', openingBalance: 0 },
        { id: 'acc-bank', name: 'البنك', type: 'bank', currency: 'EGP', openingBalance: 0 },
        { id: 'acc-card', name: 'الكريدت كارد', type: 'credit', currency: 'EGP', openingBalance: 0 },
      ]);
    });
  }
}

export let db = new KDDatabase();

/** Used by tests to get an isolated database. */
export function useDatabase(name: string) {
  db = new KDDatabase(name);
  return db;
}

export const ALL_TABLES = [
  'tasks', 'events', 'transactions', 'accounts', 'budgets', 'recurring', 'exercises', 'workouts', 'sets',
  'programs', 'body', 'habits', 'habitLogs', 'goals', 'actionLog', 'settings',
] as const;
export type TableName = (typeof ALL_TABLES)[number];

export function table(name: string) {
  return db.table(name);
}

export { uid };
