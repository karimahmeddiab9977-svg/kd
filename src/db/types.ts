// KD data model. Everything lives in IndexedDB on the device.
// Dates are local calendar days as 'YYYY-MM-DD'; times 'HH:mm'; timestamps are epoch ms.

export type ID = string;

export type TaskCategory = 'personal' | 'work' | 'family' | 'health' | 'shopping' | 'other';
export type Priority = 1 | 2 | 3; // 1 = high, 2 = normal, 3 = low
export interface Recurrence { freq: 'daily' | 'weekly' | 'monthly'; interval: number }

export interface Subtask { id: ID; title: string; done: boolean }

export interface Task {
  id: ID;
  title: string;
  notes?: string;
  category: TaskCategory;
  priority: Priority;
  dueDate: string | null;
  dueTime: string | null;
  reminder: boolean;
  recurrence: Recurrence | null;
  subtasks: Subtask[];
  status: 'open' | 'done';
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  reminded?: boolean;
}

export type EventKind = 'personal' | 'gym' | 'payment' | 'reminder';
export interface CalEvent {
  id: ID;
  title: string;
  date: string;
  time: string | null;
  kind: EventKind;
  notes?: string;
  reminder: boolean;
  reminded?: boolean;
  createdAt: number;
}

export type TxKind = 'expense' | 'income' | 'transfer';
export interface Transaction {
  id: ID;
  kind: TxKind;
  amount: number;
  currency: string;
  category: string; // ExpenseCategory | IncomeCategory key
  accountId: ID | null;
  toAccountId?: ID | null;
  note: string;
  date: string;
  createdAt: number;
  source: 'voice' | 'manual' | 'recurring';
  recurringId?: ID | null;
}

export type AccountType = 'cash' | 'bank' | 'credit' | 'other';
export interface Account { id: ID; name: string; type: AccountType; currency: string; openingBalance: number; archived?: boolean }

export interface Budget { id: ID; category: string; limit: number } // category '*' = total monthly limit

export interface RecurringPayment {
  id: ID;
  title: string;
  amount: number;
  category: string;
  accountId: ID | null;
  dayOfMonth: number;
  installment: boolean;
  totalCount: number | null; // for installments
  paidCount: number;
  lastPaidMonth: string | null; // 'YYYY-MM'
  active: boolean;
  createdAt: number;
}

export interface Exercise {
  id: ID;
  name: string;
  nameAr: string;
  aliases: string[];
  muscle: string;
  equipment: string;
  defaultRest: number; // seconds
  custom?: boolean;
}

export interface Workout {
  id: ID;
  date: string;
  startedAt: number;
  endedAt: number | null;
  status: 'active' | 'done';
  programDayId?: ID | null;
  notes?: string;
}

export interface WorkoutSet {
  id: ID;
  workoutId: ID;
  exerciseId: ID;
  date: string;
  order: number;
  reps: number;
  weight: number; // kg
  rest?: number | null;
  note?: string;
  createdAt: number;
}

export interface ProgramExercise { exerciseId: ID; sets: number; reps: number; weight?: number | null; rest?: number | null }
export interface ProgramDay { id: ID; name: string; weekday: number | null; exercises: ProgramExercise[] } // weekday 0=Sun
export interface Program { id: ID; name: string; days: ProgramDay[]; active: boolean; createdAt: number }

export interface BodyMetric { id: ID; date: string; weight?: number | null; waist?: number | null; chest?: number | null; arm?: number | null; hips?: number | null; bodyFat?: number | null }

export interface Habit { id: ID; name: string; keywords: string[]; icon: string; targetPerDay: number; archived: boolean; createdAt: number }
export interface HabitLog { id: ID; habitId: ID; date: string; count: number }

export type GoalCategory = 'fitness' | 'financial' | 'personal' | 'reading' | 'travel' | 'other';
export interface Goal {
  id: ID;
  name: string;
  description: string;
  category: GoalCategory;
  target: number;
  unit: string;
  current: number;
  deadline: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface ActionLogEntry {
  id: ID;
  at: number;
  utterance: string;
  reply: string;
  via: 'local' | 'cloud' | 'manual';
  // undo information: records created/changed by this action
  changes: Change[];
  undone?: boolean;
}
export interface Change { table: string; id: ID; before: unknown | null } // before=null → record was created

export interface SettingRow { key: string; value: unknown }
