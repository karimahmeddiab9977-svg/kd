import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { today } from '../lib/dates';

export function useSettings(): Settings {
  const rows = useLiveQuery(() => db.settings.toArray(), [], null);
  const s: Settings = { ...DEFAULT_SETTINGS };
  for (const r of rows ?? []) (s as unknown as Record<string, unknown>)[r.key] = r.value;
  return s;
}

export function useT() {
  const s = useSettings();
  const lang = s.uiLang;
  return { lang, t: (ar: string, en: string) => (lang === 'ar' ? ar : en) };
}

// ---------- tiny hash router: #/path?query ----------
function getHash() { return location.hash.replace(/^#/, '') || '/'; }
function subscribe(cb: () => void) { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb); }
export function useRoute() {
  const h = useSyncExternalStore(subscribe, getHash, () => '/');
  const [path, qs] = h.split('?');
  return { path, query: new URLSearchParams(qs ?? '') };
}
export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, '', '#' + to);
  else location.hash = to;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Re-renders when the calendar day changes (app left open overnight). */
export function useToday() {
  const [d, setD] = useState(today());
  useEffect(() => {
    const id = setInterval(() => { const t = today(); setD((p) => (p !== t ? t : p)); }, 60_000);
    return () => clearInterval(id);
  }, []);
  return d;
}

export { useLiveQuery };
