import { useState } from 'react';
import { db } from '../db/db';
import type { Habit, HabitLog } from '../db/types';
import { useLiveQuery, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Card, Empty, Field, Ring, Sheet, TopBar, useConfirm } from '../ui/kit';
import { HABIT_TEMPLATES } from '../lib/categories';
import { habitBestStreak, habitRate, habitStreak, habitDone } from '../lib/stats';
import { addDays, endOfMonth, periodRange, rangeDays, startOfMonth, MONTHS_AR, MONTHS_EN } from '../lib/dates';
import { putWithLog, setHabitCount, toggleHabit, deleteWithLog } from '../lib/domain';
import { uid } from '../lib/ids';
import { tokens } from '../nlu/normalize';

export function Habits() {
  const { t, lang } = useT();
  const d = useToday();
  const [edit, setEdit] = useState<Habit | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const data = useLiveQuery(async () => ({ habits: await db.habits.toArray(), logs: await db.habitLogs.toArray() }), []);
  if (!data) return <div className="screen" />;
  const active = data.habits.filter((h) => !h.archived);
  const week = periodRange('week', d);
  const doneToday = active.filter((h) => habitDone(h, data.logs, d)).length;
  const weekRate = active.length ? active.reduce((s, h) => s + habitRate(h, data.logs, week.from, week.to), 0) / active.length : 0;
  const missing = HABIT_TEMPLATES.filter((tp) => !data.habits.some((h) => h.name === tp.name));
  const addTpl = (tp: typeof HABIT_TEMPLATES[number]) => putWithLog('habits', { id: uid('h'), name: lang === 'ar' ? tp.name : tp.nameEn, keywords: [...tp.keywords, tp.name, tp.nameEn], icon: tp.icon, targetPerDay: tp.target, archived: false, createdAt: Date.now() }, `+ ${tp.name}`);

  return (
    <div className="screen">
      <TopBar title={t('العادات', 'Habits')} back="/more" right={<button className="fab-add" onClick={() => setEdit({ id: uid('h'), name: '', keywords: [], icon: '◇', targetPerDay: 1, archived: false, createdAt: Date.now() })} aria-label={t('عادة جديدة', 'New habit')}><Icon name="plus" /></button>} />
      <div className="stack">
        {active.length > 0 && (
          <Card>
            <div className="row" style={{ gap: 18 }}>
              <Ring value={active.length ? doneToday / active.length : 0} size={74} stroke={6}><span className="num">{doneToday}/{active.length}</span></Ring>
              <div className="grow"><div className="h2">{t('النهارده', 'Today')}</div><div className="small muted">{t('الالتزام الأسبوع ده', 'This week')}: <span className="num">{Math.round(weekRate * 100)}%</span></div></div>
            </div>
          </Card>
        )}
        {active.length === 0 && <Empty glyph="◇">{t('ابدأ بعادة أو اتنين. تقدر تقول «ضيف عادة القراءة».', 'Start with one or two habits. You can say "add habit reading".')}</Empty>}
        <div className="card flat tight list">
          {active.map((h) => {
            const c = data.logs.find((l) => l.habitId === h.id && l.date === d)?.count ?? 0;
            const on = c >= h.targetPerDay;
            const streak = habitStreak(h, data.logs, d);
            return (
              <div key={h.id}>
                <div className="li" onClick={() => setSel(sel === h.id ? null : h.id)} role="button">
                  <span style={{ width: 24, textAlign: 'center' }}>{h.icon}</span>
                  <div className="grow"><div className="t">{h.name}</div>
                    <div className="s row" style={{ gap: 8 }}>{streak > 0 && <span className="row" style={{ gap: 2 }}><Icon name="flame" size={13} />{streak}</span>}<span>{t('الأسبوع', 'Week')} {Math.round(habitRate(h, data.logs, week.from, week.to) * 100)}%</span></div></div>
                  {h.targetPerDay > 1 && (
                    <div className="row" style={{ gap: 4 }}>
                      <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={(e) => { e.stopPropagation(); void setHabitCount(h, d, Math.max(0, c - 1)); }} aria-label="minus"><Icon name="minus" size={16} /></button>
                      <span className="num small" style={{ minWidth: 34, textAlign: 'center' }}>{c}/{h.targetPerDay}</span>
                    </div>
                  )}
                  <button className={`check ${on ? 'on' : ''}`} style={{ width: 32, height: 32 }} onClick={(e) => { e.stopPropagation(); void toggleHabit(h, d); }} aria-pressed={on} aria-label={h.name}>
                    {h.targetPerDay > 1 && !on ? <Icon name="plus" size={16} style={{ color: 'var(--text-2)' }} /> : <Icon name="check" size={16} stroke={2.4} />}
                  </button>
                </div>
                {sel === h.id && <HabitDetail h={h} logs={data.logs} onEdit={() => setEdit(h)} />}
              </div>
            );
          })}
        </div>
        {missing.length > 0 && (
          <Card title={t('اقتراحات', 'Suggestions')}>
            <div className="chips">{missing.map((tp) => <button key={tp.name} className="chip" onClick={() => void addTpl(tp)}>+ {tp.icon} {lang === 'ar' ? tp.name : tp.nameEn}</button>)}</div>
          </Card>
        )}
      </div>
      {edit && <HabitEditor h={edit} onClose={() => setEdit(null)} />}
    </div>
  );

  function HabitDetail({ h, logs, onEdit }: { h: Habit; logs: HabitLog[]; onEdit: () => void }) {
    const [ref, setRef] = useState(startOfMonth(d));
    const first = new Date(ref + 'T00:00').getDay();
    const offset = (first - 6 + 7) % 7; // weeks start Saturday
    const days = rangeDays(ref, endOfMonth(ref));
    return (
      <div style={{ padding: '4px 2px 16px' }}>
        <div className="row between" style={{ marginBottom: 8 }}>
          <button className="icon-btn" onClick={() => setRef(startOfMonth(addDays(ref, -1)))} aria-label="prev"><Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} size={16} /></button>
          <span className="small">{(lang === 'ar' ? MONTHS_AR : MONTHS_EN)[Number(ref.slice(5, 7)) - 1]} {ref.slice(0, 4)}</span>
          <button className="icon-btn" onClick={() => setRef(startOfMonth(addDays(endOfMonth(ref), 1)))} aria-label="next"><Icon name={lang === 'ar' ? 'chevronL' : 'chevron'} size={16} /></button>
        </div>
        <div className="heat">
          {Array.from({ length: offset }, (_, i) => <i key={'b' + i} className="blank" />)}
          {days.map((x) => {
            const c = logs.find((l) => l.habitId === h.id && l.date === x)?.count ?? 0;
            const cls = c >= h.targetPerDay ? 'on' : c > 0 ? 'part' : '';
            return <i key={x} className={`${cls} ${x === d ? 'today' : ''}`} onClick={() => x <= d && void setHabitCount(h, x, c >= h.targetPerDay ? 0 : h.targetPerDay)} title={x}>{Number(x.slice(8))}</i>;
          })}
        </div>
        <div className="row between small muted" style={{ marginTop: 10 }}>
          <span>{t('أحسن ستريك', 'Best streak')}: <span className="num">{habitBestStreak(h, logs)}</span></span>
          <span>{t('الشهر', 'Month')}: <span className="num">{Math.round(habitRate(h, logs, ref, endOfMonth(ref)) * 100)}%</span></span>
          <button className="link" onClick={onEdit}>{t('تعديل', 'Edit')}</button>
        </div>
      </div>
    );
  }
}

function HabitEditor({ h, onClose }: { h: Habit; onClose: () => void }) {
  const { t } = useT();
  const confirm = useConfirm();
  const [x, setX] = useState(h);
  const isNew = !h.name;
  const save = async () => {
    if (!x.name.trim()) return;
    await putWithLog('habits', { ...x, name: x.name.trim(), keywords: [...new Set([...x.keywords, ...tokens(x.name)])] }, `✎ ${x.name}`);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={isNew ? t('عادة جديدة', 'New habit') : t('تعديل العادة', 'Edit habit')}
      footer={<div className="row">
        {!isNew && <button className="btn sm" onClick={async () => { await putWithLog('habits', { ...x, archived: !x.archived }, 'archive'); onClose(); }}>{x.archived ? t('رجعها', 'Restore') : t('أرشفة', 'Archive')}</button>}
        {!isNew && <button className="icon-btn" onClick={async () => { if (await confirm(t('تمسح العادة وكل سجلها؟', 'Delete habit and its history?'))) { const logs = await db.habitLogs.where('habitId').equals(x.id).toArray(); await db.habitLogs.bulkDelete(logs.map((l) => l.id)); await deleteWithLog('habits', x.id, '🗑 habit'); onClose(); } }} aria-label="delete"><Icon name="trash" /></button>}
        <button className="btn primary grow" onClick={() => void save()} disabled={!x.name.trim()}>{t('حفظ', 'Save')}</button></div>}>
      <div className="row">
        <input className="input" style={{ width: 64, textAlign: 'center' }} value={x.icon} onChange={(e) => setX({ ...x, icon: e.target.value.slice(0, 2) })} aria-label="icon" />
        <input className="input grow" dir="auto" placeholder={t('اسم العادة', 'Habit name')} value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} />
      </div>
      <Field label={t('مرات في اليوم', 'Times per day')}><input className="input num" inputMode="numeric" value={x.targetPerDay} onChange={(e) => setX({ ...x, targetPerDay: Math.max(1, Number(e.target.value) || 1) })} /></Field>
      <Field label={t('كلمات صوتية (مفصولة بفاصلة)', 'Voice keywords (comma separated)')}><input className="input" dir="auto" value={x.keywords.join('، ')} onChange={(e) => setX({ ...x, keywords: e.target.value.split(/[,،]/).map((k) => k.trim()).filter(Boolean) })} /></Field>
      <div className="tiny muted">{t('مثلاً لعادة «القراءة»: قريت، كتاب — فلما تقول «قريت» KD يعلّم عليها.', 'E.g. for "Reading": read, book — saying "I read" marks it.')}</div>
    </Sheet>
  );
}
