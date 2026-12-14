import { useState } from 'react';
import { db } from '../db/db';
import type { CalEvent, EventKind } from '../db/types';
import { useLiveQuery, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Card, Check, Chips, Empty, Field, Seg, Sheet, Toggle, TopBar, useConfirm } from '../ui/kit';
import { addDays, endOfMonth, MONTHS_AR, MONTHS_EN, rangeDays, startOfMonth, startOfWeek, WEEKDAYS_AR, WEEKDAYS_EN } from '../lib/dates';
import { fmtDate, fmtMoney, fmtTime } from '../lib/format';
import { deleteWithLog, putWithLog, toggleTask } from '../lib/domain';
import { uid } from '../lib/ids';
import { exportICS } from '../lib/ics';

interface Item { id: string; date: string; time: string | null; title: string; kind: 'task' | 'event' | 'gym' | 'payment' | 'workout'; done?: boolean; ref?: unknown; sub?: string }

export function CalendarScreen() {
  const { t, lang } = useT();
  const d = useToday();
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [sel, setSel] = useState(d);
  const [ref, setRef] = useState(startOfMonth(d));
  const [edit, setEdit] = useState<CalEvent | null>(null);
  const from = view === 'month' ? startOfWeek(startOfMonth(ref)) : startOfWeek(sel);
  const to = view === 'month' ? addDays(startOfWeek(endOfMonth(ref)), 6) : addDays(startOfWeek(sel), 6);
  const items = useLiveQuery(async () => {
    const [tasks, events, workouts, rec, programs] = await Promise.all([
      db.tasks.where('dueDate').between(from, to, true, true).toArray(),
      db.events.where('date').between(from, to, true, true).toArray(),
      db.workouts.where('date').between(from, to, true, true).toArray(),
      db.recurring.filter((r) => r.active).toArray(),
      db.programs.filter((p) => p.active).toArray(),
    ]);
    const out: Item[] = [
      ...tasks.map((x) => ({ id: x.id, date: x.dueDate!, time: x.dueTime, title: x.title, kind: 'task' as const, done: x.status === 'done', ref: x })),
      ...events.map((e) => ({ id: e.id, date: e.date, time: e.time, title: e.title, kind: (e.kind === 'gym' ? 'gym' : e.kind === 'payment' ? 'payment' : 'event') as Item['kind'], ref: e })),
      ...workouts.map((w) => ({ id: w.id, date: w.date, time: null, title: t('تمرين', 'Workout'), kind: 'workout' as const, done: true })),
    ];
    for (const day of rangeDays(from, to)) {
      for (const r of rec) {
        const last = Number(endOfMonth(day).slice(8));
        if (Number(day.slice(8)) === Math.min(r.dayOfMonth, last)) out.push({ id: r.id + day, date: day, time: null, title: r.title, kind: 'payment', done: r.lastPaidMonth === day.slice(0, 7), sub: fmtMoney(r.amount, 'EGP', lang) });
      }
      const wd = new Date(day + 'T00:00').getDay();
      for (const p of programs) for (const pd of p.days) if (pd.weekday === wd && day >= d && !workouts.some((w) => w.date === day)) out.push({ id: pd.id + day, date: day, time: null, title: pd.name || p.name, kind: 'gym', sub: p.name });
    }
    return out;
  }, [from, to, lang, d]) ?? [];
  const on = (day: string) => items.filter((i) => i.date === day).sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  const wds = lang === 'ar' ? WEEKDAYS_AR : WEEKDAYS_EN;
  const order = [6, 0, 1, 2, 3, 4, 5];
  const kindLabel = (k: Item['kind']) => ({ task: t('مهمة', 'Task'), event: t('ميعاد', 'Event'), gym: t('جيم', 'Gym'), payment: t('دفع', 'Payment'), workout: t('اتمرنت', 'Trained') })[k];

  const DayList = ({ day }: { day: string }) => {
    const list = on(day);
    if (!list.length) return <div className="small muted" style={{ padding: '8px 2px' }}>{t('مفيش حاجة', 'Nothing scheduled')}</div>;
    return (
      <div className="list">
        {list.map((i) => (
          <div key={i.id} className="li" onClick={() => i.kind === 'event' || ((i.kind === 'gym' || i.kind === 'payment') && i.ref) ? setEdit(i.ref as CalEvent) : undefined}>
            {i.kind === 'task' ? <Check on={!!i.done} onClick={() => void toggleTask(i.ref as never)} /> : <span className="check" style={{ borderStyle: 'dashed', color: 'var(--text-2)' }}>{i.done ? <Icon name="check" size={12} /> : null}</span>}
            <div className="grow"><div className={`t ${i.done && i.kind === 'task' ? 'done-t' : ''}`}>{i.title}</div><div className="s">{i.time ? fmtTime(i.time, lang) + ' · ' : ''}{kindLabel(i.kind)}{i.sub ? ' · ' + i.sub : ''}</div></div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="screen">
      <TopBar title={t('التقويم', 'Calendar')} back="/more" right={<button className="fab-add" onClick={() => setEdit({ id: uid('e'), title: '', date: sel, time: null, kind: 'personal', reminder: true, createdAt: Date.now() })} aria-label={t('ميعاد جديد', 'New event')}><Icon name="plus" /></button>} />
      <Seg value={view} onChange={setView} options={[['month', t('شهر', 'Month')], ['week', t('أسبوع', 'Week')], ['day', t('يوم', 'Day')]]} />
      <div className="sp" />
      {view === 'month' && (
        <div className="stack">
          <Card>
            <div className="row between" style={{ marginBottom: 6 }}>
              <button className="icon-btn" onClick={() => setRef(startOfMonth(addDays(ref, -1)))} aria-label="prev"><Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} /></button>
              <div className="h2">{(lang === 'ar' ? MONTHS_AR : MONTHS_EN)[Number(ref.slice(5, 7)) - 1]} {ref.slice(0, 4)}</div>
              <button className="icon-btn" onClick={() => setRef(startOfMonth(addDays(endOfMonth(ref), 1)))} aria-label="next"><Icon name={lang === 'ar' ? 'chevronL' : 'chevron'} /></button>
            </div>
            <div className="cal">
              {order.map((w) => <div key={w} className="wd">{wds[w].replace('ال', '').slice(0, lang === 'ar' ? 5 : 3)}</div>)}
              {rangeDays(from, to).map((day) => {
                const n = on(day);
                return (
                  <button key={day} className={`${day.slice(0, 7) !== ref.slice(0, 7) ? 'out' : ''} ${day === d ? 'today' : ''} ${day === sel ? 'sel' : ''}`} onClick={() => setSel(day)}>
                    <span className="num">{Number(day.slice(8))}</span>
                    <span className="dots">{n.slice(0, 3).map((i) => <b key={i.id} />)}</span>
                  </button>
                );
              })}
            </div>
          </Card>
          <Card title={fmtDate(sel, lang)}><DayList day={sel} /></Card>
        </div>
      )}
      {view === 'week' && (
        <div className="stack">
          <div className="row between">
            <button className="icon-btn" onClick={() => setSel(addDays(sel, -7))} aria-label="prev"><Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} /></button>
            <span className="small">{fmtDate(from, lang, false)} – {fmtDate(to, lang, false)}</span>
            <button className="icon-btn" onClick={() => setSel(addDays(sel, 7))} aria-label="next"><Icon name={lang === 'ar' ? 'chevronL' : 'chevron'} /></button>
          </div>
          {rangeDays(from, to).map((day) => (
            <div key={day}><div className={`group-h ${day === d ? '' : ''}`} style={day === d ? { color: 'var(--text)' } : undefined}>{fmtDate(day, lang)}</div><div className="card flat tight"><DayList day={day} /></div></div>
          ))}
        </div>
      )}
      {view === 'day' && (
        <div className="stack">
          <div className="row between">
            <button className="icon-btn" onClick={() => setSel(addDays(sel, -1))} aria-label="prev"><Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} /></button>
            <span className="h2">{fmtDate(sel, lang)}</span>
            <button className="icon-btn" onClick={() => setSel(addDays(sel, 1))} aria-label="next"><Icon name={lang === 'ar' ? 'chevronL' : 'chevron'} /></button>
          </div>
          <div className="card flat tight"><DayList day={sel} /></div>
          {!on(sel).length && <Empty glyph="▢">{t('قول «عندي ميعاد دكتور يوم السبت الساعة 5»', 'Say "doctor appointment Saturday at 5"')}</Empty>}
        </div>
      )}
      {edit && <EventEditor ev={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function EventEditor({ ev, onClose }: { ev: CalEvent; onClose: () => void }) {
  const { t } = useT();
  const confirm = useConfirm();
  const [x, setX] = useState(ev);
  const isNew = !ev.title;
  return (
    <Sheet open onClose={onClose} title={isNew ? t('ميعاد جديد', 'New event') : t('الميعاد', 'Event')}
      footer={<div className="row">
        {!isNew && <button className="icon-btn" onClick={async () => { if (await confirm(t('تمسح الميعاد؟', 'Delete event?'))) { await deleteWithLog('events', x.id, '🗑 event'); onClose(); } }} aria-label="delete"><Icon name="trash" /></button>}
        {!isNew && <button className="icon-btn" onClick={() => void exportICS({ id: x.id, title: x.title, date: x.date, time: x.time, notes: x.notes })} aria-label={t('أضف لتقويم الموبايل', 'Add to phone calendar')}><Icon name="calendar" /></button>}
        <button className="btn primary grow" disabled={!x.title.trim()} onClick={async () => { await putWithLog('events', { ...x, reminded: x.date !== ev.date || x.time !== ev.time ? false : x.reminded }, `✎ ${x.title}`); onClose(); }}>{t('حفظ', 'Save')}</button></div>}>
      <input className="input" dir="auto" autoFocus={isNew} placeholder={t('العنوان', 'Title')} value={x.title} onChange={(e) => setX({ ...x, title: e.target.value })} />
      <div className="grid2">
        <Field label={t('اليوم', 'Date')}><input type="date" className="input" value={x.date} onChange={(e) => setX({ ...x, date: e.target.value })} /></Field>
        <Field label={t('الساعة', 'Time')}><input type="time" className="input" value={x.time ?? ''} onChange={(e) => setX({ ...x, time: e.target.value || null })} /></Field>
      </div>
      <Chips value={x.kind} onChange={(v) => setX({ ...x, kind: v as EventKind })} options={[['personal', t('شخصي', 'Personal')], ['gym', t('جيم', 'Gym')], ['payment', t('دفع', 'Payment')], ['reminder', t('تذكير', 'Reminder')]]} />
      <div className="setting"><span className="grow">{t('تنبيه', 'Reminder')}</span><Toggle on={x.reminder} onChange={(v) => setX({ ...x, reminder: v })} /></div>
      <textarea className="input" dir="auto" placeholder={t('ملاحظات', 'Notes')} value={x.notes ?? ''} onChange={(e) => setX({ ...x, notes: e.target.value })} />
    </Sheet>
  );
}
