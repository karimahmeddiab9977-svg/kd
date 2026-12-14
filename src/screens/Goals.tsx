import { useState } from 'react';
import { db } from '../db/db';
import type { Goal, GoalCategory } from '../db/types';
import { useLiveQuery, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Bar, Card, Chips, Empty, Field, Ring, Sheet, TopBar, useConfirm } from '../ui/kit';
import { GOAL_CATEGORIES } from '../lib/categories';
import { diffDays } from '../lib/dates';
import { fmtDate, fmtNum, pct } from '../lib/format';
import { deleteWithLog, putWithLog } from '../lib/domain';
import { uid } from '../lib/ids';

export function Goals() {
  const { t, lang } = useT();
  const d = useToday();
  const [edit, setEdit] = useState<Goal | null>(null);
  const [cat, setCat] = useState('all');
  const goals = useLiveQuery(() => db.goals.toArray(), []) ?? [];
  const list = goals.filter((g) => cat === 'all' || g.category === cat).sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt) || (a.deadline ?? '9').localeCompare(b.deadline ?? '9'));
  return (
    <div className="screen">
      <TopBar title={t('الأهداف', 'Goals')} back="/more" right={<button className="fab-add" onClick={() => setEdit({ id: uid('g'), name: '', description: '', category: 'personal', target: 0, unit: '', current: 0, deadline: null, createdAt: Date.now(), completedAt: null })} aria-label={t('هدف جديد', 'New goal')}><Icon name="plus" /></button>} />
      <Chips value={cat} onChange={setCat} options={[['all', t('الكل', 'All')], ...GOAL_CATEGORIES.map((c) => [c.key, lang === 'ar' ? c.ar : c.en] as [string, string])]} />
      <div className="sp" />
      <div className="stack">
        {!list.length && <Empty glyph="◎">{t('ضيف هدف — مثلاً «ضيف هدف أوفر 50000 جنيه قبل يونيو».', 'Add a goal — e.g. "add goal save 50000 by June".')}</Empty>}
        {list.map((g) => {
          const p = Math.min(1, g.target ? g.current / g.target : 0);
          const daysLeft = g.deadline ? diffDays(g.deadline, d) : null;
          const elapsed = g.deadline ? Math.min(1, Math.max(0, (Date.now() - g.createdAt) / (new Date(g.deadline + 'T23:59').getTime() - g.createdAt))) : null;
          const behind = elapsed !== null && !g.completedAt && p + 0.1 < elapsed;
          return (
            <Card key={g.id}>
              <button className="row" style={{ width: '100%', textAlign: 'start', gap: 14 }} onClick={() => setEdit(g)}>
                <Ring value={p} size={62} stroke={5}><span className="num">{pct(g.current, g.target)}%</span></Ring>
                <div className="grow">
                  <div className="h2">{g.name}{g.completedAt && <span className="status good" style={{ marginInlineStart: 6 }}><Icon name="check" size={11} />{t('اتحقق', 'Done')}</span>}</div>
                  {g.description && <div className="small dim">{g.description}</div>}
                  <div className="small muted num">{fmtNum(g.current)} / {fmtNum(g.target)} {g.unit === 'EGP' ? t('جنيه', 'EGP') : g.unit}</div>
                  {g.deadline && <div className={`tiny ${behind ? 'warn' : 'muted'}`}>{fmtDate(g.deadline, lang)} · {daysLeft! >= 0 ? `${daysLeft} ${t('يوم فاضل', 'days left')}` : t('الميعاد عدى', 'past deadline')}{behind ? ` · ${t('متأخر عن الخطة', 'behind schedule')}` : ''}</div>}
                </div>
              </button>
              {!g.completedAt && <QuickProgress g={g} />}
            </Card>
          );
        })}
      </div>
      {edit && <GoalEditor g={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function QuickProgress({ g }: { g: Goal }) {
  const { t } = useT();
  const [v, setV] = useState('');
  const apply = async (mode: 'add' | 'set') => {
    const n = Number(v);
    if (!v || Number.isNaN(n)) return;
    const current = mode === 'add' ? g.current + n : n;
    await putWithLog('goals', { ...g, current, completedAt: current >= g.target ? Date.now() : null }, `◎ ${g.name}`);
    setV('');
  };
  return (
    <div className="row" style={{ marginTop: 12 }}>
      <input className="input num grow" inputMode="decimal" placeholder={t('قيمة', 'Value')} value={v} onChange={(e) => setV(e.target.value)} style={{ height: 38 }} />
      <button className="btn sm" onClick={() => void apply('add')}>+ {t('ضيف', 'Add')}</button>
      <button className="btn sm" onClick={() => void apply('set')}>= {t('اضبط', 'Set')}</button>
    </div>
  );
}

function GoalEditor({ g, onClose }: { g: Goal; onClose: () => void }) {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const [x, setX] = useState(g);
  const isNew = !g.name;
  return (
    <Sheet open onClose={onClose} title={isNew ? t('هدف جديد', 'New goal') : t('تعديل الهدف', 'Edit goal')}
      footer={<div className="row">
        {!isNew && <button className="icon-btn" onClick={async () => { if (await confirm(t('تمسح الهدف؟', 'Delete goal?'))) { await deleteWithLog('goals', x.id, '🗑 goal'); onClose(); } }} aria-label="delete"><Icon name="trash" /></button>}
        <button className="btn primary grow" disabled={!x.name.trim() || !x.target} onClick={async () => { await putWithLog('goals', { ...x, completedAt: x.current >= x.target ? x.completedAt ?? Date.now() : null }, `✎ ${x.name}`); onClose(); }}>{t('حفظ', 'Save')}</button></div>}>
      <input className="input" dir="auto" placeholder={t('اسم الهدف', 'Goal name')} value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} />
      <textarea className="input" dir="auto" placeholder={t('وصف (اختياري)', 'Description (optional)')} value={x.description} onChange={(e) => setX({ ...x, description: e.target.value })} />
      <Chips value={x.category} onChange={(v) => setX({ ...x, category: v as GoalCategory })} options={GOAL_CATEGORIES.map((c) => [c.key, lang === 'ar' ? c.ar : c.en] as [string, string])} />
      <div className="grid3">
        <Field label={t('المستهدف', 'Target')}><input className="input num" inputMode="decimal" value={x.target || ''} onChange={(e) => setX({ ...x, target: Number(e.target.value) || 0 })} /></Field>
        <Field label={t('الحالي', 'Current')}><input className="input num" inputMode="decimal" value={x.current} onChange={(e) => setX({ ...x, current: Number(e.target.value) || 0 })} /></Field>
        <Field label={t('الوحدة', 'Unit')}><input className="input" dir="auto" placeholder="EGP, kg…" value={x.unit} onChange={(e) => setX({ ...x, unit: e.target.value })} /></Field>
      </div>
      <Field label={t('الميعاد', 'Deadline')}><input type="date" className="input" value={x.deadline ?? ''} onChange={(e) => setX({ ...x, deadline: e.target.value || null })} /></Field>
      {x.target > 0 && <Bar value={x.current} max={x.target} />}
    </Sheet>
  );
}
