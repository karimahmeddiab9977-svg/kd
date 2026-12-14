import { db } from '../db/db';
import { useLiveQuery, useSettings, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Logo } from '../ui/Logo';
import { Bar, Card, Check } from '../ui/kit';
import { useVoice } from '../voice/VoiceProvider';
import { addDays, endOfMonth, startOfMonth } from '../lib/dates';
import { fmtLongDate, fmtMoney, fmtTime, fmtDate, fmtNum } from '../lib/format';
import { toggleHabit, toggleTask } from '../lib/domain';
import { budgetLevel } from '../lib/stats';
import { exportJSON } from '../lib/backup';

export function Home() {
  const { t, lang } = useT();
  const s = useSettings();
  const v = useVoice();
  const d = useToday();
  const data = useLiveQuery(async () => {
    const [tasks, txMonth, habits, logs, events, workout, setsToday, budgets, programs, recurring, txCount] = await Promise.all([
      db.tasks.where('status').equals('open').toArray(),
      db.transactions.where('date').between(startOfMonth(d), endOfMonth(d), true, true).toArray(),
      db.habits.filter((h) => !h.archived).toArray(),
      db.habitLogs.where('date').equals(d).toArray(),
      db.events.where('date').between(d, addDays(d, 7), true, true).toArray(),
      db.workouts.where('status').equals('active').first(),
      db.sets.where('date').equals(d).toArray(),
      db.budgets.toArray(),
      db.programs.filter((p) => p.active).toArray(),
      db.recurring.filter((r) => r.active).toArray(),
      db.transactions.count(),
    ]);
    const doneToday = await db.tasks.where('completedAt').above(new Date(d + 'T00:00').getTime()).count();
    return { tasks, txMonth, habits, logs, events, workout, setsToday, budgets, programs, recurring, doneToday, txCount };
  }, [d]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? t('صباح الخير', 'Good morning') : hour < 18 ? t('مساء الخير', 'Good afternoon') : t('مساء النور', 'Good evening');
  if (!data) return <div className="screen" />;

  const todays = data.tasks.filter((x) => x.dueDate && x.dueDate <= d).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1) || a.priority - b.priority || ((a.dueTime ?? '99') < (b.dueTime ?? '99') ? -1 : 1));
  const cur = s.currency;
  const spentToday = data.txMonth.filter((x) => x.kind === 'expense' && x.date === d && x.currency === cur).reduce((a, x) => a + x.amount, 0);
  const spentMonth = data.txMonth.filter((x) => x.kind === 'expense' && x.currency === cur).reduce((a, x) => a + x.amount, 0);
  const incomeMonth = data.txMonth.filter((x) => x.kind === 'income' && x.currency === cur).reduce((a, x) => a + x.amount, 0);
  const total = data.budgets.find((b) => b.category === '*');
  const wd = new Date(d + 'T00:00').getDay();
  const programDay = data.programs.flatMap((p) => p.days.map((x) => ({ p, x }))).find(({ x }) => x.weekday === wd);
  const gymEvent = data.events.find((e) => e.kind === 'gym' && e.date === d);
  const exCount = new Set(data.setsToday.map((x) => x.exerciseId)).size;
  const upcoming = [
    ...data.events.filter((e) => e.date > d || (e.time ?? '99') >= `${String(hour).padStart(2, '0')}:00`).map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.time, tag: e.kind === 'gym' ? t('جيم', 'Gym') : e.kind === 'payment' ? t('دفع', 'Pay') : '' })),
    ...data.recurring.flatMap((r) => {
      const day = `${d.slice(0, 8)}${String(Math.min(r.dayOfMonth, 28)).padStart(2, '0')}`;
      const due = r.lastPaidMonth === d.slice(0, 7) ? null : day >= d && day <= addDays(d, 7) ? day : null;
      return due ? [{ id: r.id, title: r.title, date: due, time: null, tag: fmtMoney(r.amount, cur, lang) }] : [];
    }),
  ].sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? ''))).slice(0, 4);
  const backupDue = data.txCount + data.tasks.length > 5 && (!s.lastBackupAt || Date.now() - s.lastBackupAt > s.backupReminderDays * 86400000);

  return (
    <div className="screen">
      <header className="topbar">
        <div>
          <Logo height={24} />
        </div>
        <a className="icon-btn" href="#/settings" aria-label={t('الإعدادات', 'Settings')}><Icon name="settings" size={21} /></a>
      </header>
      <div style={{ marginBottom: 4 }}>
        <div className="h1">{greet}</div>
        <div className="muted">{fmtLongDate(d, lang)}</div>
      </div>

      <div className="mic-wrap">
        <span className="mic-ring" /><span className="mic-ring r2" /><span className="mic-ring r3" />
        <button className="mic" onClick={() => void v.listen()} aria-label={t('اضغط واتكلم', 'Tap and speak')}><Icon name="mic" size={46} stroke={1.4} /></button>
      </div>
      <div className="mic-hint">{t('اضغط واتكلم — «صرفت 200 جنيه غدا»', 'Tap and speak — "spent 200 on lunch"')}</div>
      <div className="sp" />

      <div className="stack">
        {backupDue && (
          <div className="banner"><Icon name="shield" size={18} /><span className="grow">{t('بياناتك على الموبايل بس. اعمل نسخة احتياطية.', 'Your data lives only on this phone. Make a backup.')}</span>
            <button className="btn sm" onClick={() => void exportJSON()}>{t('نسخة', 'Backup')}</button></div>
        )}

        <div className="grid2">
          <a className="tile" href="#/finance" style={{ textDecoration: 'none' }}>
            <span className="l">{t('صرف النهارده', 'Spent today')}</span>
            <span className="v">{fmtMoney(spentToday, cur, lang)}</span>
            <span className="tiny muted">{t('الشهر', 'Month')}: <span className="num">{fmtNum(spentMonth)}</span></span>
          </a>
          <a className="tile" href="#/tasks" style={{ textDecoration: 'none' }}>
            <span className="l">{t('المهام', 'Tasks')}</span>
            <span className="v">{data.doneToday}<span className="muted" style={{ fontWeight: 400 }}> / {data.doneToday + todays.length}</span></span>
            <span className="tiny muted">{t('خلصت النهارده', 'done today')}</span>
          </a>
        </div>

        {total && (
          <Card title={t('ميزانية الشهر', 'Monthly budget')} action={<span className="small dim"><bdi className="num">{fmtMoney(Math.max(0, total.limit - spentMonth), cur, lang)}</bdi> {t('فاضل', 'left')}</span>}>
            <Bar value={spentMonth} max={total.limit} level={budgetLevel(spentMonth / total.limit)} />
            <div className="row between tiny muted" style={{ marginTop: 6 }}><span>{t('صرفت', 'Spent')} {fmtNum(spentMonth)}</span><span>{t('دخل', 'Income')} {fmtNum(incomeMonth)}</span></div>
          </Card>
        )}

        <Card title={t('مهام النهارده', "Today's tasks")} action={<a className="link" href="#/tasks">{t('الكل', 'All')}</a>}>
          {todays.length === 0 ? <div className="muted small">{t('مفيش مهام النهارده. قول «ضيف مهمة…»', 'Nothing due today. Say "add task…"')}</div> : (
            <div className="list">
              {todays.slice(0, 5).map((x) => (
                <div className="li" key={x.id}>
                  <Check on={false} onClick={() => void toggleTask(x)} label={x.title} />
                  <div className="grow"><div className="t ellipsis">{x.priority === 1 && <span className="prio p1" style={{ marginInlineEnd: 6 }} />}{x.title}</div>
                    <div className="s">{x.dueDate! < d ? <span className="bad">{t('متأخرة', 'Overdue')} · {fmtDate(x.dueDate!, lang)}</span> : x.dueTime ? fmtTime(x.dueTime, lang) : ''}</div></div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={t('تمرين النهارده', "Today's workout")} action={<a className="link" href="#/fitness">{t('افتح', 'Open')}</a>}>
          {data.setsToday.length ? (
            <div className="row between"><div><div className="h2">{data.workout ? t('التمرين شغال', 'In progress') : t('اتمرنت النهارده', 'Trained today')}</div>
              <div className="small muted">{exCount} {t('تمارين', 'exercises')} · {data.setsToday.length} {t('مجموعات', 'sets')}</div></div><Icon name="fitness" /></div>
          ) : programDay ? (
            <div className="row between"><div><div className="h2">{programDay.x.name}</div><div className="small muted">{programDay.p.name} · {programDay.x.exercises.length} {t('تمارين', 'exercises')}</div></div>
              <a className="btn sm primary" href={`#/fitness?start=${programDay.x.id}`}>{t('ابدأ', 'Start')}</a></div>
          ) : gymEvent ? (
            <div className="small">{t('جيم', 'Gym')} {fmtTime(gymEvent.time, lang)}</div>
          ) : <div className="muted small">{t('يوم راحة؟ قول «بدأت التمرين» لما تبدأ.', 'Rest day? Say "start workout" when you begin.')}</div>}
        </Card>

        {data.habits.length > 0 && (
          <Card title={t('العادات', 'Habits')} action={<a className="link" href="#/habits">{data.habits.filter((h) => (data.logs.find((l) => l.habitId === h.id)?.count ?? 0) >= h.targetPerDay).length}/{data.habits.length}</a>}>
            <div className="chips">
              {data.habits.map((h) => {
                const c = data.logs.find((l) => l.habitId === h.id)?.count ?? 0;
                const on = c >= h.targetPerDay;
                return <button key={h.id} className={`chip ${on ? 'on' : ''}`} onClick={() => void toggleHabit(h)}>{h.icon} {h.name}{h.targetPerDay > 1 && <span className="num"> {c}/{h.targetPerDay}</span>}</button>;
              })}
            </div>
          </Card>
        )}

        {upcoming.length > 0 && (
          <Card title={t('الجاي', 'Upcoming')} action={<a className="link" href="#/calendar">{t('التقويم', 'Calendar')}</a>}>
            <div className="list">
              {upcoming.map((e) => (
                <div className="li" key={e.id + e.date}><div className="grow"><div className="t">{e.title}</div><div className="s">{fmtDate(e.date, lang)}{e.time ? ' · ' + fmtTime(e.time, lang) : ''}</div></div>{e.tag && <span className="tag">{e.tag}</span>}</div>
              ))}
            </div>
          </Card>
        )}

        <div className="quick">
          {([['#/tasks', 'tasks', t('المهام', 'Tasks')], ['#/fitness', 'fitness', t('الجيم', 'Fitness')], ['#/finance', 'wallet', t('الفلوس', 'Finance')], ['#/habits', 'habits', t('العادات', 'Habits')], ['#/goals', 'target', t('الأهداف', 'Goals')], ['#/calendar', 'calendar', t('التقويم', 'Calendar')]] as const).map(([h, i, l]) => (
            <a key={h} href={h}><Icon name={i} size={20} /><span>{l}</span></a>
          ))}
        </div>
      </div>
    </div>
  );
}
