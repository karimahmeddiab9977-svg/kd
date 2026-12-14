import { useState } from 'react';
import { db } from '../db/db';
import type { Task, TaskCategory, Priority } from '../db/types';
import { useLiveQuery, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Check, Chips, Empty, Field, Seg, Sheet, Toggle, TopBar, useConfirm } from '../ui/kit';
import { TASK_CATEGORIES } from '../lib/categories';
import { addDays, endOfMonth, periodRange, today } from '../lib/dates';
import { fmtDate, fmtTime } from '../lib/format';
import { deleteWithLog, putWithLog, toggleTask } from '../lib/domain';
import { uid } from '../lib/ids';
import { exportICS } from '../lib/ics';

type View = 'today' | 'week' | 'month' | 'all' | 'done';

export function Tasks() {
  const { t, lang } = useT();
  const d = useToday();
  const [view, setView] = useState<View>('today');
  const [cat, setCat] = useState<string>('all');
  const [edit, setEdit] = useState<Task | null>(null);
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];

  const open = tasks.filter((x) => x.status === 'open' && (cat === 'all' || x.category === cat));
  const overdue = open.filter((x) => x.dueDate && x.dueDate < d);
  const sort = (a: Task, b: Task) => ((a.dueDate ?? '9999') + (a.dueTime ?? '99')).localeCompare((b.dueDate ?? '9999') + (b.dueTime ?? '99')) || a.priority - b.priority;
  let groups: [string, Task[]][] = [];
  if (view === 'today') {
    groups = [[t('متأخرة', 'Overdue'), overdue], [t('النهارده', 'Today'), open.filter((x) => x.dueDate === d)], [t('من غير ميعاد', 'No date'), open.filter((x) => !x.dueDate)]];
  } else if (view === 'week' || view === 'month') {
    const to = view === 'week' ? periodRange('week', d).to : endOfMonth(d);
    const inR = open.filter((x) => x.dueDate && x.dueDate >= d && x.dueDate <= to).sort(sort);
    const by = new Map<string, Task[]>();
    for (const x of inR) by.set(x.dueDate!, [...(by.get(x.dueDate!) ?? []), x]);
    groups = [[t('متأخرة', 'Overdue'), overdue], ...[...by.entries()].map(([k, v]) => [fmtDate(k, lang), v] as [string, Task[]])];
  } else if (view === 'all') {
    groups = [[t('متأخرة', 'Overdue'), overdue], [t('الجاي', 'Upcoming'), open.filter((x) => x.dueDate && x.dueDate >= d).sort(sort)], [t('من غير ميعاد', 'No date'), open.filter((x) => !x.dueDate)]];
  } else {
    const done = tasks.filter((x) => x.status === 'done' && (cat === 'all' || x.category === cat)).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)).slice(0, 100);
    groups = [[t('اتعملت', 'Completed'), done]];
  }
  groups = groups.filter(([, v]) => v.length);

  const blank = (): Task => ({ id: uid('k'), title: '', category: 'personal', priority: 2, dueDate: view === 'today' ? d : null, dueTime: null, reminder: false, recurrence: null, subtasks: [], status: 'open', completedAt: null, createdAt: Date.now(), updatedAt: Date.now() });

  return (
    <div className="screen">
      <TopBar title={t('المهام', 'Tasks')} sub={`${open.length} ${t('مفتوحة', 'open')}${overdue.length ? ` · ${overdue.length} ${t('متأخرة', 'overdue')}` : ''}`}
        right={<button className="fab-add" onClick={() => setEdit(blank())} aria-label={t('مهمة جديدة', 'New task')}><Icon name="plus" /></button>} />
      <Seg<View> value={view} onChange={setView} options={[['today', t('النهارده', 'Today')], ['week', t('الأسبوع', 'Week')], ['month', t('الشهر', 'Month')], ['all', t('الكل', 'All')], ['done', t('اتعملت', 'Done')]]} />
      <div style={{ margin: '12px 0' }}>
        <Chips value={cat} onChange={setCat} options={[['all', t('الكل', 'All')], ...TASK_CATEGORIES.map((c) => [c.key, lang === 'ar' ? c.ar : c.en] as [string, string])]} />
      </div>
      {groups.length === 0 ? <Empty glyph="✓">{t('مفيش حاجة هنا. قول «ضيف مهمة…» أو دوس +', 'Nothing here. Say "add task…" or tap +')}</Empty> : groups.map(([g, list]) => (
        <div key={g}>
          <div className="group-h">{g} · {list.length}</div>
          <div className="card flat tight list">
            {list.map((x) => <TaskRow key={x.id} task={x} onOpen={() => setEdit(x)} today={d} />)}
          </div>
        </div>
      ))}
      {edit && <TaskEditor task={edit} onClose={() => setEdit(null)} isNew={!tasks.some((x) => x.id === edit.id)} />}
    </div>
  );
}

function TaskRow({ task: x, onOpen, today }: { task: Task; onOpen: () => void; today: string }) {
  const { t, lang } = useT();
  const sub = x.subtasks.length ? `${x.subtasks.filter((s) => s.done).length}/${x.subtasks.length}` : '';
  return (
    <div className="li" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <Check on={x.status === 'done'} onClick={() => void toggleTask(x)} label={x.title} />
      <div className="grow">
        <div className={`t ellipsis ${x.status === 'done' ? 'done-t' : ''}`}>{x.priority === 1 && <span className="prio p1" style={{ marginInlineEnd: 6 }} />}{x.title}</div>
        <div className="s row" style={{ gap: 6 }}>
          {x.dueDate && <span className={x.status === 'open' && x.dueDate < today ? 'bad' : ''}>{fmtDate(x.dueDate, lang)}{x.dueTime ? ' ' + fmtTime(x.dueTime, lang) : ''}</span>}
          {x.recurrence && <Icon name="repeat" size={12} />}
          {x.reminder && x.dueTime && <Icon name="bell" size={12} />}
          {sub && <span>☐ {sub}</span>}
          {x.category !== 'personal' && <span className="tag">{(() => { const c = TASK_CATEGORIES.find((c) => c.key === x.category); return c ? t(c.ar, c.en) : ''; })()}</span>}
        </div>
      </div>
    </div>
  );
}

function TaskEditor({ task, onClose, isNew }: { task: Task; onClose: () => void; isNew: boolean }) {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const [x, setX] = useState<Task>({ ...task, subtasks: [...task.subtasks] });
  const [sub, setSub] = useState('');
  const set = <K extends keyof Task>(k: K, v: Task[K]) => setX((p) => ({ ...p, [k]: v }));
  const save = async () => {
    if (!x.title.trim()) return;
    await putWithLog('tasks', { ...x, title: x.title.trim(), reminder: x.reminder && !!x.dueTime, reminded: x.dueDate !== task.dueDate || x.dueTime !== task.dueTime ? false : x.reminded, updatedAt: Date.now() }, `✎ ${x.title}`);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={isNew ? t('مهمة جديدة', 'New task') : t('تعديل المهمة', 'Edit task')}
      footer={<div className="row">
        {!isNew && <button className="icon-btn" aria-label={t('امسح', 'Delete')} onClick={async () => { if (await confirm(t('تمسح المهمة دي؟', 'Delete this task?'), x.title)) { await deleteWithLog('tasks', x.id, `🗑 ${x.title}`); onClose(); } }}><Icon name="trash" /></button>}
        {!isNew && x.dueDate && <button className="icon-btn" aria-label={t('أضف لتقويم الموبايل', 'Add to phone calendar')} title={t('أضف لتقويم الموبايل (تنبيه مضمون)', 'Add to phone calendar (reliable alarm)')} onClick={() => void exportICS({ id: x.id, title: x.title, date: x.dueDate!, time: x.dueTime, notes: x.notes })}><Icon name="calendar" /></button>}
        <button className="btn primary grow" onClick={() => void save()} disabled={!x.title.trim()}>{t('حفظ', 'Save')}</button>
      </div>}>
      <input className="input" dir="auto" autoFocus={isNew} placeholder={t('المهمة…', 'Task…')} value={x.title} onChange={(e) => set('title', e.target.value)} />
      <div className="grid2">
        <Field label={t('اليوم', 'Date')}><input type="date" className="input" value={x.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value || null)} /></Field>
        <Field label={t('الساعة', 'Time')}><input type="time" className="input" value={x.dueTime ?? ''} onChange={(e) => set('dueTime', e.target.value || null)} /></Field>
      </div>
      <div className="chips">
        {[[0, t('النهارده', 'Today')], [1, t('بكرة', 'Tomorrow')], [7, t('الأسبوع الجاي', 'Next week')]].map(([n, l]) => (
          <button key={l} type="button" className="chip" onClick={() => set('dueDate', addDays(today(), n as number))}>{l}</button>
        ))}
      </div>
      <Field label={t('التصنيف', 'Category')}>
        <Chips value={x.category} onChange={(v) => set('category', v as TaskCategory)} options={TASK_CATEGORIES.map((c) => [c.key, lang === 'ar' ? c.ar : c.en] as [string, string])} />
      </Field>
      <Field label={t('الأولوية', 'Priority')}>
        <Seg value={String(x.priority)} onChange={(v) => set('priority', Number(v) as Priority)} options={[['1', t('عالية', 'High')], ['2', t('عادية', 'Normal')], ['3', t('قليلة', 'Low')]]} />
      </Field>
      <Field label={t('التكرار', 'Repeat')}>
        <Seg value={x.recurrence?.freq ?? 'none'} onChange={(v) => set('recurrence', v === 'none' ? null : { freq: v as 'daily', interval: 1 })} options={[['none', t('مرة', 'Once')], ['daily', t('يومي', 'Daily')], ['weekly', t('أسبوعي', 'Weekly')], ['monthly', t('شهري', 'Monthly')]]} />
      </Field>
      <div className="setting"><div className="grow"><div>{t('تنبيه', 'Reminder')}</div><div className="tiny muted">{t('محتاج ساعة. التنبيه بيشتغل والتطبيق مفتوح أو في الخلفية.', 'Needs a time. Fires while KD is open or in background.')}</div></div><Toggle on={x.reminder} onChange={(v) => set('reminder', v)} /></div>
      <Field label={t('مهام فرعية', 'Subtasks')}>
        <div className="list">
          {x.subtasks.map((s, i) => (
            <div className="li" key={s.id} style={{ minHeight: 40, padding: '6px 2px' }}>
              <Check square on={s.done} onClick={() => setX((p) => ({ ...p, subtasks: p.subtasks.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) }))} />
              <span className={`grow ${s.done ? 'done-t' : ''}`}>{s.title}</span>
              <button className="icon-btn" onClick={() => setX((p) => ({ ...p, subtasks: p.subtasks.filter((_, j) => j !== i) }))} aria-label="remove"><Icon name="close" size={16} /></button>
            </div>
          ))}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (sub.trim()) { setX((p) => ({ ...p, subtasks: [...p.subtasks, { id: uid('st'), title: sub.trim(), done: false }] })); setSub(''); } }}>
          <input className="input grow" dir="auto" value={sub} onChange={(e) => setSub(e.target.value)} placeholder={t('أضف خطوة…', 'Add a step…')} />
          <button className="icon-btn filled" type="submit" aria-label="add"><Icon name="plus" size={18} /></button>
        </form>
      </Field>
      <Field label={t('ملاحظات', 'Notes')}><textarea className="input" dir="auto" value={x.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
    </Sheet>
  );
}

