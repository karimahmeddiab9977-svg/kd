// In-app reminders. A PWA cannot schedule exact notifications while it is fully closed
// (no server push in a local-only app), so KD checks every 30 s while open / in the background
// tab, and on every launch shows anything that came due. For guaranteed alarms, export to calendar (.ics).
import { db } from '../db/db';
import { getSettings } from './settings';
import { today, nowTime } from './dates';

export async function notify(title: string, body: string) {
  const s = await getSettings();
  if (!s.notifications || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: title + body });
    else new Notification(title, { body });
    return true;
  } catch { return false; }
}

export async function checkReminders(onFire: (text: string) => void) {
  const d = today();
  const t = nowTime();
  const tasks = await db.tasks.where('dueDate').belowOrEqual(d).filter((x) => x.status === 'open' && x.reminder && !x.reminded && (x.dueDate! < d || !x.dueTime || x.dueTime <= t)).toArray();
  for (const x of tasks) {
    if (x.dueDate === d && !x.dueTime) continue; // all-day task: no alarm, it shows on Home
    await db.tasks.update(x.id, { reminded: true });
    onFire(`⏰ ${x.title}`);
    await notify('KD', x.title);
  }
  const evs = await db.events.where('date').equals(d).filter((e) => e.reminder && !e.reminded && !!e.time && e.time <= t).toArray();
  for (const e of evs) {
    await db.events.update(e.id, { reminded: true });
    onFire(`⏰ ${e.title}`);
    await notify('KD', e.title);
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}
