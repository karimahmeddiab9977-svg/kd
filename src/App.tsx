import { lazy, Suspense, useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useRoute, useSettings, useT, navigate } from './ui/hooks';
import { Icon } from './ui/Icon';
import { GlobalLayers, toast } from './ui/kit';
import { VoiceProvider, useVoice } from './voice/VoiceProvider';
import { AssistantSheet } from './voice/AssistantSheet';
import { Home } from './screens/Home';
import { Tasks } from './screens/Tasks';
import { More } from './screens/More';
import { checkReminders } from './lib/reminders';
const Fitness = lazy(() => import('./screens/Fitness').then((m) => ({ default: m.Fitness })));
const Finance = lazy(() => import('./screens/Finance').then((m) => ({ default: m.Finance })));
const Habits = lazy(() => import('./screens/Habits').then((m) => ({ default: m.Habits })));
const Goals = lazy(() => import('./screens/Goals').then((m) => ({ default: m.Goals })));
const Reports = lazy(() => import('./screens/Reports').then((m) => ({ default: m.Reports })));
const HistoryScreen = lazy(() => import('./screens/History').then((m) => ({ default: m.HistoryScreen })));
const SettingsScreen = lazy(() => import('./screens/Settings').then((m) => ({ default: m.SettingsScreen })));
const CalendarScreen = lazy(() => import('./screens/Calendar').then((m) => ({ default: m.CalendarScreen })));
import { requestPersistence } from './lib/backup';

function Nav() {
  const { path } = useRoute();
  const { t } = useT();
  const v = useVoice();
  const sec = '/' + path.split('/')[1];
  const moreSections = ['/habits', '/goals', '/reports', '/settings', '/history', '/more'];
  const tab = ([to, icon, label]: [string, string, string]) => {
    const on = to === sec || (to === '/more' && moreSections.includes(sec));
    return <a key={to} href={'#' + to} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} aria-label={label}><Icon name={icon} size={22} /><span>{label}</span></a>;
  };
  return (
    <nav className="nav" aria-label="main">
      <div className="nav-in">
        {([['/', 'home', t('الرئيسية', 'Home')], ['/tasks', 'tasks', t('المهام', 'Tasks')], ['/fitness', 'fitness', t('الجيم', 'Fitness')]] as [string, string, string][]).map(tab)}
        <button className={`nav-mic ${v.state === 'listening' ? 'listening' : ''}`} onClick={() => void v.listen()} aria-label={t('كلم KD', 'Talk to KD')}><Icon name="mic" size={25} /></button>
        {([['/finance', 'finance', t('الفلوس', 'Finance')], ['/calendar', 'calendar', t('التقويم', 'Calendar')], ['/more', 'more', t('المزيد', 'More')]] as [string, string, string][]).map(tab)}
      </div>
    </nav>
  );
}

function Screens() {
  const { path, query } = useRoute();
  const v = useVoice();
  // PWA shortcut / deep link: #/?listen=1 opens the mic
  useEffect(() => { if (query.get('listen') === '1') { navigate('/', true); void v.listen(); } }, [query, v]);
  const sec = path.split('/')[1];
  const sub = path.split('/').slice(2).join('/');
  let screen;
  switch (sec) {
    case '': screen = <Home />; break;
    case 'tasks': screen = <Tasks />; break;
    case 'fitness': screen = <Fitness sub={sub} />; break;
    case 'finance': screen = <Finance sub={sub} />; break;
    case 'more': screen = <More />; break;
    case 'habits': screen = <Habits />; break;
    case 'goals': screen = <Goals />; break;
    case 'calendar': screen = <CalendarScreen />; break;
    case 'reports': screen = <Reports />; break;
    case 'settings': screen = <SettingsScreen />; break;
    case 'history': screen = <HistoryScreen />; break;
    default: screen = <Home />;
  }
  return (
    <>
      <main className="app" key={sec}><Suspense fallback={<div className="screen" />}>{screen}</Suspense></main>
      <Nav />
      <AssistantSheet />
    </>
  );
}

function UpdatePrompt() {
  const { t } = useT();
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000); },
  });
  useEffect(() => {
    if (needRefresh) toast(t('في نسخة جديدة من KD — بياناتك محفوظة.', 'A new KD version is ready — your data is safe.'), { label: t('حدّث', 'Update'), fn: () => updateServiceWorker(true) }, 60_000);
  }, [needRefresh, t, updateServiceWorker]);
  return null;
}

export function App() {
  const s = useSettings();
  const [sysDark, setSysDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const f = () => setSysDark(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  const theme = s.theme === 'system' ? (sysDark ? 'dark' : 'light') : s.theme;
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = theme;
    el.lang = s.uiLang;
    el.dir = s.uiLang === 'ar' ? 'rtl' : 'ltr';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#121618' : '#ecebe0');
  }, [theme, s.uiLang]);
  useEffect(() => {
    void requestPersistence();
    const run = () => void checkReminders((txt) => toast(txt));
    run();
    const id = setInterval(run, 30_000);
    const vis = () => document.visibilityState === 'visible' && run();
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, []);
  return (
    <VoiceProvider>
      <Screens />
      <GlobalLayers />
      <UpdatePrompt />
    </VoiceProvider>
  );
}
