# KD — Database architecture

KD stores everything **on your phone**, in IndexedDB, through [Dexie](https://dexie.org). Nothing is synced to a server. The schema lives in `src/db/db.ts` and the record types in `src/db/types.ts`.

## Principles

- **The executor is the only writer for voice commands.** `src/engine/executor.ts` turns a validated `Action` into DB writes. The reply text is built from what the DB actually returned, so KD never says "saved" unless the write succeeded.
- **Every change can be undone.** Each voice or manual change writes an `actionLog` entry. The entry lists every touched row as `{table, id, before}`, where `before = null` means the row was created. Undo restores `before`, or deletes rows that were created, all inside one transaction.
- **Dates are local `YYYY-MM-DD` strings.** Times are `HH:mm` (24 h). Timestamps are epoch milliseconds. Money is a plain number plus an ISO currency code (default `EGP`).
- **Migrations are append-only.** Never edit `version(1)`. Add `this.version(2).stores({...}).upgrade(tx => ...)`. Dexie upgrades the data in place when the new app version first opens.

## Tables (schema v1)

| Table | Primary key and indexes | Holds |
|---|---|---|
| `tasks` | `id, status, dueDate, category, completedAt, createdAt` | title, notes, category, priority 1–3, dueDate/dueTime, reminder, recurrence `{freq, interval}`, subtasks[], status open/done |
| `events` | `id, date, kind` | calendar events: personal / gym / payment / reminder |
| `transactions` | `id, date, kind, category, accountId, createdAt, recurringId` | expense / income / transfer, amount, currency, category, account (and target account for transfers), note, source voice/manual/recurring |
| `accounts` | `id, type` | cash / bank / credit / wallet, opening balance. Seeded: `acc-cash`, `acc-bank`, `acc-card` |
| `budgets` | `id, &category` (unique) | monthly limit per category. `category='*'` is the overall monthly limit and `'__savings'` is the savings target |
| `recurring` | `id, active` | bills, subscriptions and installments: dayOfMonth, totalCount/paidCount, lastPaidMonth |
| `exercises` | `id, name` | library (32 seeded, `ex-*`) plus custom ones. Arabic and English names and aliases, muscle, equipment, default rest |
| `workouts` | `id, date, status, startedAt` | one session; `status='active'` while training |
| `sets` | `id, workoutId, exerciseId, date, createdAt` | reps, weight (kg), rest, note, order |
| `programs` | `id, active` | splits: days[] with weekday and planned exercises/sets/reps/weight |
| `body` | `id, date` | weight, waist, chest, arm, hips, body fat |
| `habits` | `id, archived` | name, voice keywords, target per day |
| `habitLogs` | `id, &[habitId+date], habitId, date` | one row per habit per day (the unique compound index prevents duplicates), with a count |
| `goals` | `id, category, deadline` | target, unit, current, deadline, completedAt |
| `actionLog` | `id, at` | utterance, reply, via local/cloud/manual, changes[], undone |
| `settings` | `key` | key/value preferences (see `src/lib/settings.ts`) |

Derived figures are always computed from these tables in `src/lib/stats.ts` and never stored. That includes streaks, PRs, e1RM, volume, budget usage, balances and reports, so they can't drift out of sync.

## Backup format

`Settings → Backup` writes a single JSON file:

```json
{ "format": "kd-backup", "version": 1, "schema": 1, "exportedAt": "2026-12-13T15:00:00.000Z", "tables": { "tasks": [...], "transactions": [...], ... } }
```

Restore validates the file first: `format` must be `kd-backup`, the schema must not be newer than the app's, and every table must be a known table holding an array of objects with a string `id` (or `key` for settings). (A future schema v2 must also convert v1 backups during restore, because a restore bypasses Dexie's upgrade functions.) Then it **replaces** all tables in one transaction, so a bad file can never leave you with half your data. CSV export (one table at a time, UTF‑8 with BOM so Excel shows Arabic correctly) is for spreadsheets only and cannot be restored.
