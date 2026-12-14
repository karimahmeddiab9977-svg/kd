import { db, ALL_TABLES } from '../db/db';
import { setSetting } from './settings';
import { today } from './dates';

export const BACKUP_FORMAT = 'kd-backup';
export const BACKUP_VERSION = 1;

export interface BackupFile { format: string; version: number; schema: number; exportedAt: string; tables: Record<string, unknown[]> }

export async function createBackup(): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  await db.transaction('r', db.tables, async () => {
    for (const t of ALL_TABLES) tables[t] = await db.table(t).toArray();
  });
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, schema: db.verno, exportedAt: new Date().toISOString(), tables };
}

export function validateBackup(x: unknown): x is BackupFile {
  if (!x || typeof x !== 'object') return false;
  const b = x as BackupFile;
  if (b.format !== BACKUP_FORMAT || typeof b.tables !== 'object' || !b.tables) return false;
  // a backup made by a NEWER KD (higher schema) could hold fields this version would drop
  if (typeof b.schema === 'number' && b.schema > db.verno) return false;
  for (const [k, v] of Object.entries(b.tables)) {
    if (!(ALL_TABLES as readonly string[]).includes(k)) return false;
    if (!Array.isArray(v)) return false;
    for (const row of v) {
      if (!row || typeof row !== 'object') return false;
      if (k === 'settings' ? typeof (row as { key?: unknown }).key !== 'string' : typeof (row as { id?: unknown }).id !== 'string') return false;
    }
  }
  return true;
}

/** Replaces ALL local data with the backup's contents (atomic: all or nothing). */
export async function restoreBackup(b: BackupFile) {
  if (!validateBackup(b)) throw new Error('invalid backup file');
  await db.transaction('rw', db.tables, async () => {
    for (const t of ALL_TABLES) {
      await db.table(t).clear();
      const rows = b.tables[t];
      if (rows?.length) await db.table(t).bulkPut(rows);
    }
  });
}

export async function wipeAll() {
  await db.delete();
  await db.open();
}

function download(name: string, data: BlobPart, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Uses the Android share sheet when possible (e.g. save to Drive), else downloads. */
export async function saveFile(name: string, data: string, type: string) {
  const file = new File([data], name, { type });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] }) && /Android|iPhone/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  download(name, data, type);
}

export async function exportJSON() {
  const b = await createBackup();
  await saveFile(`kd-backup-${today()}.json`, JSON.stringify(b, null, 1), 'application/json');
  await setSetting('lastBackupAt', Date.now());
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCSV(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
}
export async function exportCSV(tableName: string) {
  let rows = (await db.table(tableName).toArray()) as Record<string, unknown>[];
  if (tableName === 'sets') {
    const ex = new Map((await db.exercises.toArray()).map((e) => [e.id, e.name]));
    rows = rows.map((r) => ({ ...r, exercise: ex.get(r.exerciseId as string) ?? r.exerciseId }));
  }
  await saveFile(`kd-${tableName}-${today()}.csv`, toCSV(rows), 'text/csv');
}

export async function requestPersistence(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
