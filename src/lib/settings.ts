import { db } from '../db/db';

export interface Settings {
  theme: 'dark' | 'light' | 'system';
  uiLang: 'ar' | 'en';
  speechLang: 'ar-EG' | 'en-US' | 'ar-SA';
  replyLang: 'ar' | 'en';
  voiceReplies: boolean;
  speechRate: number;
  voiceName: string;
  preferOnDevice: boolean;
  speechConsentAt: number | null; // consent to use the browser's (network) speech service when on-device is unavailable
  currency: string;
  weightUnit: 'kg';
  lengthUnit: 'cm';
  notifications: boolean;
  defaultAccount: string;
  cloudEnabled: boolean;
  cloudConsentAt: number | null;
  cloudEndpoint: string;
  cloudToken: string;
  cloudMode: 'fallback' | 'always';
  lastBackupAt: number | null;
  backupReminderDays: number;
  onboarded: boolean;
  weekStart: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  uiLang: 'ar',
  speechLang: 'ar-EG',
  replyLang: 'ar',
  voiceReplies: true,
  speechRate: 1,
  voiceName: '',
  preferOnDevice: true,
  speechConsentAt: null,
  currency: 'EGP',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  notifications: false,
  defaultAccount: 'acc-cash',
  cloudEnabled: false,
  cloudConsentAt: null,
  cloudEndpoint: '',
  cloudToken: '',
  cloudMode: 'fallback',
  lastBackupAt: null,
  backupReminderDays: 7,
  onboarded: false,
  weekStart: 6,
};

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const row = await db.settings.get(key);
  return (row ? row.value : DEFAULT_SETTINGS[key]) as Settings[K];
}
export async function getSettings(): Promise<Settings> {
  const rows = await db.settings.toArray();
  const s: Settings = { ...DEFAULT_SETTINGS };
  for (const r of rows) (s as unknown as Record<string, unknown>)[r.key] = r.value;
  return s;
}
export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db.settings.put({ key, value });
}
