import { useEffect, useMemo, useState } from 'react';
import { db } from '../db/db';
import type { BodyMetric, Exercise, Program, ProgramDay, Workout, WorkoutSet } from '../db/types';
import { navigate, useLiveQuery, useRoute, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Card, Chips, Empty, Field, Seg, Sheet, Toggle, TopBar, useConfirm, toast } from '../ui/kit';
import { BarChart, LineChart } from '../ui/charts';
import { EQUIPMENT, MUSCLES } from '../db/exerciseLibrary';
import { uid } from '../lib/ids';
import { e1rm, exerciseHistory, weeklyWorkoutCounts, workoutStats } from '../lib/stats';
import { fmtDate, fmtNum } from '../lib/format';
import { WEEKDAYS_AR, WEEKDAYS_EN, today } from '../lib/dates';
import { assistant } from '../engine/assistant';
import { deleteWithLog, logManual, putWithLog } from '../lib/domain';
import { norm } from '../nlu/normalize';

type Tab = '' | 'history' | 'exercises' | 'programs' | 'body';

export function Fitness({ sub }: { sub: string }) {
  const { t } = useT();
  const [tab, id] = sub.split('/');
  if (tab === 'exercise' && id) return <ExerciseDetail id={id} />;
  const cur = (['', 'history', 'exercises', 'programs', 'body'].includes(tab) ? tab : '') as Tab;
  return (
    <div className="screen">
      <TopBar title={t('الجيم', 'Fitness')} />
      <Seg<Tab> value={cur} onChange={(v) => navigate('/fitness' + (v ? '/' + v : ''))} options={[['', t('النهارده', 'Today')], ['history', t('السجل', 'History')], ['exercises', t('التمارين', 'Exercises')], ['programs', t('البرامج', 'Programs')], ['body', t('الجسم', 'Body')]]} />
      <div className="sp" />
      {cur === '' && <TodayTab />}
      {cur === 'history' && <HistoryTab />}
      {cur === 'exercises' && <ExercisesTab />}
      {cur === 'programs' && <ProgramsTab />}
      {cur === 'body' && <BodyTab />}
    </div>
  );
}

// ---------------- today / live workout ----------------
function useTick(ms = 1000) {
  const [, s] = useState(0);
  useEffect(() => { const i = setInterval(() => s((x) => x + 1), ms); return () => clearInterval(i); }, [ms]);
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function startWorkout(programDayId?: string) {
  const ex = await db.workouts.where('status').equals('active').first();
  if (ex && ex.date === today()) return ex;
  if (ex) await db.workouts.update(ex.id, { status: 'done', endedAt: ex.endedAt ?? ex.startedAt });
  const w: Workout = { id: uid('w'), date: today(), startedAt: Date.now(), endedAt: null, status: 'active', programDayId: programDayId ?? null };
  await db.workouts.add(w);
  await logManual('▶ workout', [{ table: 'workouts', id: w.id, before: null }]);
  return w;
}

function TodayTab() {
  const { t, lang } = useT();
  const { query } = useRoute();
  const d = useToday();
  const [picker, setPicker] = useState(false);
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const confirm = useConfirm();
  const data = useLiveQuery(async () => {
    const w = await db.workouts.where('status').equals('active').first();
    const sets = w ? await db.sets.where('workoutId').equals(w.id).sortBy('createdAt') : [];
    const programs = await db.programs.filter((p) => p.active).toArray();
    const exercises = await db.exercises.toArray();
    return { w: w && w.date === d ? w : undefined, sets, programs, exercises };
  }, [d]);
  const week = useLiveQuery(() => Promise.all([workoutStats('week'), weeklyWorkoutCounts(8)]), [d]);
  useTick(1000);
  const startId = query.get('start');
  useEffect(() => { if (startId) { void startWorkout(startId).then(() => navigate('/fitness', true)); } }, [startId]);
  useEffect(() => { if (rest && Date.now() > rest.until) { setRest(null); if ('vibrate' in navigator) navigator.vibrate?.([200, 100, 200]); toast(t('الراحة خلصت — يلا المجموعة الجاية', 'Rest over — next set')); } });
  if (!data) return null;
  const exMap = new Map(data.exercises.map((e) => [e.id, e]));
  const w = data.w;
  const plannedDay = w?.programDayId ? data.programs.flatMap((p) => p.days).find((x) => x.id === w.programDayId) : undefined;
  const order: string[] = [];
  for (const s of data.sets) if (!order.includes(s.exerciseId)) order.push(s.exerciseId);
  const activeVoice = assistant.state.activeExercise?.id;
  if (activeVoice && !order.includes(activeVoice) && w) order.push(activeVoice);
  for (const pe of plannedDay?.exercises ?? []) if (!order.includes(pe.exerciseId)) order.push(pe.exerciseId);

  const finish = async () => {
    if (!w) return;
    if (!data.sets.length && !(await confirm(t('تقفل تمرين فاضي؟', 'End an empty workout?'), undefined, false))) return;
    await db.workouts.update(w.id, { status: 'done', endedAt: Date.now() });
    await logManual('■ workout', [{ table: 'workouts', id: w.id, before: { ...w } }]);
    assistant.state.activeExercise = null;
    toast(t('عاش! التمرين اتسجل.', 'Great job! Workout saved.'));
  };

  return (
    <div className="stack">
      {w ? (
        <>
          <Card>
            <div className="row between">
              <div><div className="h3">{plannedDay?.name ?? t('تمرين شغال', 'Workout in progress')}</div><div className="timer num">{mmss((Date.now() - w.startedAt) / 1000)}</div></div>
              <div className="col" style={{ alignItems: 'flex-end', gap: 6 }}>
                <span className="small muted"><span className="num">{data.sets.length}</span> {t('مجموعة', 'sets')} · <bdi className="num">{fmtNum(data.sets.reduce((v, s) => v + s.reps * s.weight, 0))} kg</bdi></span>
                <button className="btn sm primary" onClick={() => void finish()}>{t('خلصت', 'Finish')}</button>
              </div>
            </div>
            {rest && (
              <div className="row between" style={{ marginTop: 12, padding: '10px 12px', background: 'var(--surface-2)', borderRadius: 12 }}>
                <span className="row small"><Icon name="timer" size={18} />{t('راحة', 'Rest')}</span>
                <span className="timer num" style={{ fontSize: 26 }}>{mmss(Math.max(0, (rest.until - Date.now()) / 1000))}</span>
                <div className="row" style={{ gap: 4 }}>
                  <button className="btn sm" onClick={() => setRest({ ...rest, until: rest.until + 30000 })}>+30</button>
                  <button className="icon-btn" onClick={() => setRest(null)} aria-label="skip"><Icon name="close" size={18} /></button>
                </div>
              </div>
            )}
          </Card>
          {order.map((exId) => {
            const ex = exMap.get(exId);
            if (!ex) return null;
            const plan = plannedDay?.exercises.find((p) => p.exerciseId === exId);
            return <LiveExercise key={exId} ex={ex} workout={w} sets={data.sets.filter((s) => s.exerciseId === exId)} plan={plan ? `${plan.sets}×${plan.reps}${plan.weight ? ` @ ${plan.weight}` : ''}` : undefined}
              onLogged={() => setRest({ until: Date.now() + ex.defaultRest * 1000, total: ex.defaultRest })} />;
          })}
          <button className="btn block" onClick={() => setPicker(true)}><Icon name="plus" size={18} />{t('أضف تمرين', 'Add exercise')}</button>
          <div className="small muted" style={{ textAlign: 'center' }}>{t('أو قول: «بدأت تمرين السكوات» ثم «10 عدات على 60 كيلو»', 'Or say: "start squat" then "10 reps at 60 kg"')}</div>
        </>
      ) : (
        <>
          <Card>
            <div className="col" style={{ alignItems: 'center', gap: 12, padding: '8px 0' }}>
              <Icon name="fitness" size={34} />
              <div className="h2">{t('جاهز تتمرن؟', 'Ready to train?')}</div>
              <button className="btn primary" onClick={() => void startWorkout()}><Icon name="play" size={16} />{t('ابدأ تمرين', 'Start workout')}</button>
              <div className="small muted">{t('أو قول «بدأت التمرين»', 'Or say "start workout"')}</div>
            </div>
          </Card>
          {data.programs.length > 0 && (
            <Card title={t('من برنامجك', 'From your program')}>
              <div className="list">
                {data.programs.flatMap((p) => p.days.map((x) => ({ p, x }))).map(({ p, x }) => (
                  <div className="li" key={x.id}>
                    <div className="grow"><div className="t">{x.name}{x.weekday === new Date().getDay() && <span className="tag" style={{ marginInlineStart: 6 }}>{t('النهارده', 'Today')}</span>}</div>
                      <div className="s">{p.name} · {x.weekday !== null ? (lang === 'ar' ? WEEKDAYS_AR : WEEKDAYS_EN)[x.weekday] : ''} · {x.exercises.length} {t('تمارين', 'exercises')}</div></div>
                    <button className="btn sm" onClick={() => void startWorkout(x.id)}>{t('ابدأ', 'Start')}</button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
      {week && (
        <Card title={t('الأسبوع ده', 'This week')}>
          <div className="grid3">
            <div className="tile"><span className="l">{t('تمارين', 'Workouts')}</span><span className="v">{week[0].workouts}</span></div>
            <div className="tile"><span className="l">{t('مجموعات', 'Sets')}</span><span className="v">{week[0].sets}</span></div>
            <div className="tile"><span className="l">{t('الحجم', 'Volume')}</span><span className="v">{fmtNum(week[0].volume / 1000, 1)}t</span></div>
          </div>
          <div className="sp" />
          <div className="h3" style={{ marginBottom: 6 }}>{t('عدد أيام التمرين — آخر 8 أسابيع', 'Training days — last 8 weeks')}</div>
          <BarChart data={week[1].map((x) => ({ label: x.week.slice(8) + '/' + x.week.slice(5, 7), value: x.count, tip: fmtDate(x.week, lang) }))} height={110} format={(v) => String(v)} />
        </Card>
      )}
      {picker && <ExercisePicker onClose={() => setPicker(false)} onPick={async (ex) => { await startWorkout(); assistant.state.activeExercise = { id: ex.id }; setPicker(false); }} />}
    </div>
  );
}

function LiveExercise({ ex, workout, sets, plan, onLogged }: { ex: Exercise; workout: Workout; sets: WorkoutSet[]; plan?: string; onLogged: () => void }) {
  const { t, lang } = useT();
  const prev = useLiveQuery(async () => {
    const h = await exerciseHistory(ex.id);
    return h.sessions.filter((s) => s.workoutId !== workout.id).pop() ?? null;
  }, [ex.id, workout.id]);
  const last = sets[sets.length - 1];
  const [kg, setKg] = useState<string>('');
  const [reps, setReps] = useState<string>('');
  const kgVal = kg !== '' ? Number(kg) : last?.weight ?? prev?.top.weight ?? 0;
  const repsVal = reps !== '' ? Number(reps) : last?.reps ?? prev?.top.reps ?? 10;
  const add = async () => {
    if (!repsVal || repsVal <= 0) return;
    const s: WorkoutSet = { id: uid('s'), workoutId: workout.id, exerciseId: ex.id, date: workout.date, order: sets.length + 1, reps: repsVal, weight: kgVal, createdAt: Date.now() };
    await db.sets.add(s);
    await logManual(`＋ ${ex.name} ${repsVal}×${kgVal}`, [{ table: 'sets', id: s.id, before: null }]);
    assistant.state.activeExercise = { id: ex.id, weight: kgVal };
    setKg(''); setReps('');
    onLogged();
  };
  return (
    <Card title={<span className="row" style={{ gap: 8 }}><span style={{ color: 'var(--text)', fontWeight: 600, fontSize: 15 }}>{lang === 'ar' ? ex.nameAr : ex.name}</span>{assistant.state.activeExercise?.id === ex.id && <span className="tag">🎙</span>}</span>}
      action={<a className="link" href={`#/fitness/exercise/${ex.id}`}>{t('التقدم', 'Progress')}</a>}>
      {prev && <div className="small muted" style={{ marginBottom: 8 }}>{t('آخر مرة', 'Last time')} ({fmtDate(prev.date, lang)}): {prev.sets.map((s) => `${fmtNum(s.weight)}×${s.reps}`).join('  ')}</div>}
      {plan && <div className="small dim" style={{ marginBottom: 8 }}>{t('المخطط', 'Plan')}: <span className="num">{plan}</span></div>}
      {sets.length > 0 && (
        <table className="sets"><thead><tr><th>#</th><th>kg</th><th>{t('عدات', 'reps')}</th><th>e1RM</th><th /></tr></thead>
          <tbody>{sets.map((s, i) => (
            <tr key={s.id}><td className="muted">{i + 1}</td><td className="num">{fmtNum(s.weight)}</td><td className="num">{s.reps}</td><td className="num muted">{fmtNum(e1rm(s.weight, s.reps), 0)}</td>
              <td><button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => void deleteWithLog('sets', s.id, `− set`)} aria-label="delete"><Icon name="close" size={14} /></button></td></tr>
          ))}</tbody></table>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <input className="input num" inputMode="decimal" aria-label="kg" placeholder={`${kgVal} kg`} value={kg} onChange={(e) => setKg(e.target.value)} style={{ textAlign: 'center' }} />
        <input className="input num" inputMode="numeric" aria-label="reps" placeholder={`${repsVal} ${t('عدة', 'reps')}`} value={reps} onChange={(e) => setReps(e.target.value)} style={{ textAlign: 'center' }} />
        <button className="fab-add" style={{ flexShrink: 0 }} onClick={() => void add()} aria-label={t('سجل مجموعة', 'Log set')}><Icon name="check" /></button>
      </div>
    </Card>
  );
}

function ExercisePicker({ onClose, onPick }: { onClose: () => void; onPick: (e: Exercise) => void }) {
  const { t, lang } = useT();
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('all');
  const all = useLiveQuery(() => db.exercises.toArray(), []) ?? [];
  const list = all.filter((e) => (muscle === 'all' || e.muscle === muscle) && (!q || [e.name, e.nameAr, ...e.aliases].some((x) => norm(x).includes(norm(q)))));
  return (
    <Sheet open onClose={onClose} title={t('اختار تمرين', 'Pick exercise')}>
      <input className="input" dir="auto" autoFocus placeholder={t('دور…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
      <Chips value={muscle} onChange={setMuscle} options={[['all', t('الكل', 'All')], ...Object.entries(MUSCLES).map(([k, v]) => [k, lang === 'ar' ? v[0] : v[1]] as [string, string])]} />
      <div className="list">
        {list.map((e) => <button key={e.id} className="li btnlike" onClick={() => onPick(e)}><div className="grow"><div className="t">{lang === 'ar' ? e.nameAr : e.name}</div><div className="s">{lang === 'ar' ? e.name : e.nameAr} · {(MUSCLES[e.muscle] ?? MUSCLES.other)[lang === 'ar' ? 0 : 1]}</div></div><Icon name="plus" size={18} /></button>)}
        {q && !list.length && <button className="btn block" onClick={async () => { const e: Exercise = { id: uid('ex-'), name: q.trim(), nameAr: q.trim(), aliases: [norm(q)], muscle: muscle === 'all' ? 'other' : muscle, equipment: 'other', defaultRest: 90, custom: true }; await db.exercises.add(e); onPick(e); }}>{t('أضف', 'Add')} «{q}»</button>}
      </div>
    </Sheet>
  );
}

// ---------------- history ----------------
function HistoryTab() {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const [openId, setOpenId] = useState<string | null>(null);
  const data = useLiveQuery(async () => {
    const ws = await db.workouts.orderBy('startedAt').reverse().limit(60).toArray();
    const sets = await db.sets.where('workoutId').anyOf(ws.map((w) => w.id)).toArray();
    const ex = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
    return ws.map((w) => ({ w, sets: sets.filter((s) => s.workoutId === w.id).sort((a, b) => a.createdAt - b.createdAt), ex }));
  }, []);
  if (!data) return null;
  if (!data.length) return <Empty glyph="◆">{t('لسه مفيش تمارين متسجلة.', 'No workouts logged yet.')}</Empty>;
  return (
    <div className="stack">
      {data.map(({ w, sets, ex }) => {
        const exs = [...new Set(sets.map((s) => s.exerciseId))];
        const mins = w.endedAt ? Math.round((w.endedAt - w.startedAt) / 60000) : null;
        return (
          <Card key={w.id}>
            <button className="row between" style={{ width: '100%', textAlign: 'start' }} onClick={() => setOpenId(openId === w.id ? null : w.id)}>
              <div className="grow"><div className="h2">{fmtDate(w.date, lang)}{w.status === 'active' && <span className="tag" style={{ marginInlineStart: 6 }}>{t('شغال', 'active')}</span>}</div>
                <div className="small muted">{exs.length} {t('تمارين', 'exercises')} · {sets.length} {t('مجموعات', 'sets')} · <span className="num">{fmtNum(sets.reduce((v, s) => v + s.reps * s.weight, 0))} kg</span>{mins ? ` · ${mins} ${t('د', 'min')}` : ''}</div></div>
              <Icon name={openId === w.id ? 'arrowUp' : 'arrowDown'} size={16} />
            </button>
            {openId === w.id && (
              <div style={{ marginTop: 10 }}>
                {exs.map((id) => (
                  <div key={id} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                    <b>{lang === 'ar' ? ex.get(id)?.nameAr : ex.get(id)?.name}</b>
                    <div className="num muted">{sets.filter((s) => s.exerciseId === id).map((s) => `${fmtNum(s.weight)}×${s.reps}`).join('   ')}</div>
                  </div>
                ))}
                <button className="btn sm danger" style={{ marginTop: 8 }} onClick={async () => {
                  if (!(await confirm(t('تمسح التمرين ده وكل مجموعاته؟', 'Delete this workout and its sets?')))) return;
                  const changes = [{ table: 'workouts', id: w.id, before: w }, ...sets.map((s) => ({ table: 'sets', id: s.id, before: s }))];
                  await db.sets.bulkDelete(sets.map((s) => s.id)); await db.workouts.delete(w.id);
                  await logManual('🗑 workout', changes);
                }}><Icon name="trash" size={15} />{t('امسح', 'Delete')}</button>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

// ---------------- exercises ----------------
function ExercisesTab() {
  const { t, lang } = useT();
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('all');
  const [edit, setEdit] = useState<Exercise | null>(null);
  const data = useLiveQuery(async () => {
    const all = await db.exercises.toArray();
    const sets = await db.sets.toArray();
    const by = new Map<string, WorkoutSet[]>();
    for (const s of sets) by.set(s.exerciseId, [...(by.get(s.exerciseId) ?? []), s]);
    return all.map((e) => ({ e, sets: by.get(e.id) ?? [] }));
  }, []);
  if (!data) return null;
  const list = data.filter(({ e }) => (muscle === 'all' || e.muscle === muscle) && (!q || [e.name, e.nameAr, ...e.aliases].some((x) => norm(x).includes(norm(q)))))
    .sort((a, b) => b.sets.length - a.sets.length);
  return (
    <div className="stack">
      <div className="row"><input className="input grow" dir="auto" placeholder={t('دور على تمرين…', 'Search exercises…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="fab-add" onClick={() => setEdit({ id: uid('ex-'), name: '', nameAr: '', aliases: [], muscle: 'other', equipment: 'other', defaultRest: 90, custom: true })} aria-label={t('تمرين جديد', 'New exercise')}><Icon name="plus" /></button></div>
      <Chips value={muscle} onChange={setMuscle} options={[['all', t('الكل', 'All')], ...Object.entries(MUSCLES).map(([k, v]) => [k, lang === 'ar' ? v[0] : v[1]] as [string, string])]} />
      <div className="card flat tight list">
        {list.map(({ e, sets }) => {
          const pr = sets.length ? sets.reduce((m, s) => (s.weight > m.weight ? s : m)) : null;
          return (
            <a key={e.id} className="li" href={`#/fitness/exercise/${e.id}`} style={{ textDecoration: 'none' }}>
              <div className="grow"><div className="t">{lang === 'ar' ? e.nameAr : e.name}</div><div className="s">{(MUSCLES[e.muscle] ?? MUSCLES.other)[lang === 'ar' ? 0 : 1]} · {(EQUIPMENT[e.equipment] ?? EQUIPMENT.other)[lang === 'ar' ? 0 : 1]}{e.custom ? ` · ${t('مخصص', 'custom')}` : ''}</div></div>
              {pr && <span className="small num dim">PR {fmtNum(pr.weight)}×{pr.reps}</span>}
            </a>
          );
        })}
      </div>
      {edit && <ExerciseEditor ex={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ExerciseEditor({ ex, onClose }: { ex: Exercise; onClose: () => void }) {
  const { t, lang } = useT();
  const [x, setX] = useState(ex);
  const save = async () => {
    if (!x.name.trim() && !x.nameAr.trim()) return;
    const name = x.name.trim() || x.nameAr.trim();
    const nameAr = x.nameAr.trim() || name;
    await putWithLog('exercises', { ...x, name, nameAr, aliases: [...new Set([...x.aliases, norm(name), norm(nameAr)])] }, `✎ ${name}`);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={t('تمرين', 'Exercise')} footer={<button className="btn primary block" onClick={() => void save()}>{t('حفظ', 'Save')}</button>}>
      <Field label={t('الاسم بالعربي', 'Arabic name')}><input className="input" dir="rtl" value={x.nameAr} onChange={(e) => setX({ ...x, nameAr: e.target.value })} /></Field>
      <Field label={t('الاسم بالإنجليزي', 'English name')}><input className="input" dir="ltr" value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} /></Field>
      <Field label={t('العضلة', 'Muscle group')}><Chips value={x.muscle} onChange={(v) => setX({ ...x, muscle: v })} options={Object.entries(MUSCLES).map(([k, v]) => [k, lang === 'ar' ? v[0] : v[1]] as [string, string])} /></Field>
      <Field label={t('الأداة', 'Equipment')}><Chips value={x.equipment} onChange={(v) => setX({ ...x, equipment: v })} options={Object.entries(EQUIPMENT).map(([k, v]) => [k, lang === 'ar' ? v[0] : v[1]] as [string, string])} /></Field>
      <Field label={t('وقت الراحة (ثانية)', 'Rest (seconds)')}><input className="input num" inputMode="numeric" value={x.defaultRest} onChange={(e) => setX({ ...x, defaultRest: Number(e.target.value) || 0 })} /></Field>
    </Sheet>
  );
}

function ExerciseDetail({ id }: { id: string }) {
  const { t, lang } = useT();
  const [edit, setEdit] = useState(false);
  const [metric, setMetric] = useState<'top' | 'e1rm' | 'volume'>('top');
  const data = useLiveQuery(async () => ({ ex: await db.exercises.get(id), h: await exerciseHistory(id) }), [id]);
  if (!data) return <div className="screen" />;
  if (!data.ex) return <div className="screen"><TopBar title="—" back="/fitness/exercises" /></div>;
  const { ex, h } = data;
  const pts = h.sessions.map((s) => ({ label: s.date.slice(8) + '/' + s.date.slice(5, 7), tip: fmtDate(s.date, lang), value: metric === 'top' ? s.top.weight : metric === 'e1rm' ? Math.round(s.best1rm) : s.volume }));
  const first = h.sessions[0], lastS = h.sessions[h.sessions.length - 1];
  const delta = first && lastS && first !== lastS ? lastS.top.weight - first.top.weight : 0;
  return (
    <div className="screen">
      <TopBar title={lang === 'ar' ? ex.nameAr : ex.name} sub={(MUSCLES[ex.muscle] ?? MUSCLES.other)[lang === 'ar' ? 0 : 1]} back="/fitness/exercises"
        right={<button className="icon-btn" onClick={() => setEdit(true)} aria-label={t('تعديل', 'Edit')}><Icon name="edit" size={20} /></button>} />
      <div className="stack">
        <div className="grid3">
          <div className="tile"><span className="l">{t('رقم قياسي', 'PR')}</span><span className="v">{h.pr ? `${fmtNum(h.pr.weight)}×${h.pr.reps}` : '—'}</span></div>
          <div className="tile"><span className="l">e1RM</span><span className="v">{h.best1rm ? fmtNum(h.best1rm, 0) : '—'}</span></div>
          <div className="tile"><span className="l">{t('التقدم', 'Progress')}</span><span className={`v ${delta > 0 ? 'good' : ''}`}>{delta > 0 ? '+' : ''}{fmtNum(delta)} kg</span></div>
        </div>
        {h.sessions.length > 0 ? (
          <Card title={t('التقدم مع الوقت', 'Progressive overload')}>
            <Seg value={metric} onChange={setMetric} options={[['top', t('أعلى وزن', 'Top weight')], ['e1rm', 'e1RM'], ['volume', t('الحجم', 'Volume')]]} />
            <div className="sp" />
            <LineChart data={pts} format={(v) => `${fmtNum(v)} kg`} />
          </Card>
        ) : <Empty glyph="◆">{t('لسه متسجلش التمرين ده.', 'Not logged yet.')}</Empty>}
        {h.sessions.length > 0 && (
          <Card title={t('السجل', 'History')}>
            <div className="list">
              {[...h.sessions].reverse().map((s) => (
                <div key={s.workoutId} className="li"><div className="grow"><div className="t">{fmtDate(s.date, lang)}</div><div className="s num">{s.sets.map((x) => `${fmtNum(x.weight)}×${x.reps}`).join('   ')}</div></div><span className="small num muted">{fmtNum(s.volume)}</span></div>
              ))}
            </div>
          </Card>
        )}
      </div>
      {edit && <ExerciseEditor ex={ex} onClose={() => setEdit(false)} />}
    </div>
  );
}

// ---------------- programs ----------------
function ProgramsTab() {
  const { t, lang } = useT();
  const [edit, setEdit] = useState<Program | null>(null);
  const programs = useLiveQuery(() => db.programs.toArray(), []) ?? [];
  const ex = useLiveQuery(() => db.exercises.toArray(), []) ?? [];
  const exMap = new Map(ex.map((e) => [e.id, e]));
  return (
    <div className="stack">
      <button className="btn block" onClick={() => setEdit({ id: uid('p'), name: '', days: [], active: true, createdAt: Date.now() })}><Icon name="plus" size={18} />{t('برنامج جديد', 'New program')}</button>
      {!programs.length && <Empty glyph="▦">{t('اعمل برنامج (Push / Pull / Legs مثلاً) وحدد أيامه.', 'Create a program (e.g. Push / Pull / Legs) and schedule its days.')}</Empty>}
      {programs.map((p) => (
        <Card key={p.id} title={<span style={{ color: 'var(--text)', fontWeight: 600, fontSize: 15 }}>{p.name}{!p.active && <span className="tag" style={{ marginInlineStart: 6 }}>{t('متوقف', 'paused')}</span>}</span>} action={<button className="link" onClick={() => setEdit(p)}>{t('تعديل', 'Edit')}</button>}>
          <div className="list">
            {p.days.map((d) => (
              <div className="li" key={d.id}><div className="grow"><div className="t">{d.name}</div><div className="s">{d.exercises.map((x) => (lang === 'ar' ? exMap.get(x.exerciseId)?.nameAr : exMap.get(x.exerciseId)?.name) + ` ${x.sets}×${x.reps}`).join(' · ')}</div></div>
                {d.weekday !== null && <span className="tag">{(lang === 'ar' ? WEEKDAYS_AR : WEEKDAYS_EN)[d.weekday]}</span>}</div>
            ))}
          </div>
        </Card>
      ))}
      {edit && <ProgramEditor program={edit} exercises={ex} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ProgramEditor({ program, exercises, onClose }: { program: Program; exercises: Exercise[]; onClose: () => void }) {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const [p, setP] = useState<Program>(JSON.parse(JSON.stringify(program)));
  const [pickFor, setPickFor] = useState<number | null>(null);
  const setDay = (i: number, d: ProgramDay) => setP({ ...p, days: p.days.map((x, j) => (j === i ? d : x)) });
  const exName = (id: string) => { const e = exercises.find((x) => x.id === id); return e ? (lang === 'ar' ? e.nameAr : e.name) : id; };
  return (
    <Sheet open onClose={onClose} title={t('البرنامج', 'Program')}
      footer={<div className="row">
        <button className="icon-btn" onClick={async () => { if (await confirm(t('تمسح البرنامج؟', 'Delete program?'))) { await deleteWithLog('programs', p.id, '🗑 program'); onClose(); } }} aria-label="delete"><Icon name="trash" /></button>
        <button className="btn primary grow" disabled={!p.name.trim()} onClick={async () => { await putWithLog('programs', p, `✎ ${p.name}`); onClose(); }}>{t('حفظ', 'Save')}</button></div>}>
      <input className="input" dir="auto" placeholder={t('اسم البرنامج', 'Program name')} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
      <div className="setting"><span className="grow">{t('نشط', 'Active')}</span><Toggle on={p.active} onChange={(v) => setP({ ...p, active: v })} /></div>
      {p.days.map((d, i) => (
        <div key={d.id} className="card flat tight">
          <div className="row">
            <input className="input grow" dir="auto" value={d.name} placeholder={t('اسم اليوم (Push…)', 'Day name (Push…)')} onChange={(e) => setDay(i, { ...d, name: e.target.value })} />
            <select className="select" style={{ width: 120 }} value={d.weekday ?? ''} onChange={(e) => setDay(i, { ...d, weekday: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">{t('أي يوم', 'Any day')}</option>
              {(lang === 'ar' ? WEEKDAYS_AR : WEEKDAYS_EN).map((w, k) => <option key={k} value={k}>{w}</option>)}
            </select>
            <button className="icon-btn" onClick={() => setP({ ...p, days: p.days.filter((_, j) => j !== i) })} aria-label="remove"><Icon name="close" size={16} /></button>
          </div>
          {d.exercises.map((x, k) => (
            <div key={k} className="row" style={{ marginTop: 8 }}>
              <span className="grow small ellipsis">{exName(x.exerciseId)}</span>
              {(['sets', 'reps', 'weight'] as const).map((f) => (
                <input key={f} className="input num" style={{ width: 58, height: 38, padding: '0 6px', textAlign: 'center' }} inputMode="decimal" aria-label={f} placeholder={f === 'sets' ? 'S' : f === 'reps' ? 'R' : 'kg'} value={x[f] ?? ''}
                  onChange={(e) => setDay(i, { ...d, exercises: d.exercises.map((y, m) => (m === k ? { ...y, [f]: e.target.value === '' ? null : Number(e.target.value) } : y)) })} />
              ))}
              <button className="icon-btn" style={{ width: 30 }} onClick={() => setDay(i, { ...d, exercises: d.exercises.filter((_, m) => m !== k) })} aria-label="remove"><Icon name="close" size={14} /></button>
            </div>
          ))}
          <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setPickFor(i)}><Icon name="plus" size={14} />{t('تمرين', 'Exercise')}</button>
        </div>
      ))}
      <button className="btn block" onClick={() => setP({ ...p, days: [...p.days, { id: uid('pd'), name: '', weekday: null, exercises: [] }] })}><Icon name="plus" size={16} />{t('يوم', 'Day')}</button>
      {pickFor !== null && <ExercisePicker onClose={() => setPickFor(null)} onPick={(e) => { const d = p.days[pickFor]; setDay(pickFor, { ...d, exercises: [...d.exercises, { exerciseId: e.id, sets: 3, reps: 10, weight: null, rest: e.defaultRest }] }); setPickFor(null); }} />}
    </Sheet>
  );
}

// ---------------- body ----------------
function BodyTab() {
  const { t, lang } = useT();
  const rows = useLiveQuery(() => db.body.orderBy('date').toArray(), []) ?? [];
  const d = useToday();
  const todayRow = rows.find((r) => r.date === d);
  const [f, setF] = useState<Partial<BodyMetric>>({});
  const vals = useMemo(() => ({ ...todayRow, ...f }), [todayRow, f]);
  const fields: [keyof BodyMetric, string, string][] = [['weight', t('الوزن', 'Weight'), 'kg'], ['waist', t('الوسط', 'Waist'), 'cm'], ['chest', t('الصدر', 'Chest'), 'cm'], ['arm', t('الدراع', 'Arm'), 'cm'], ['hips', t('الهيبس', 'Hips'), 'cm'], ['bodyFat', t('الدهون', 'Body fat'), '%']];
  const save = async () => {
    const row: BodyMetric = { id: todayRow?.id ?? uid('b'), date: d, ...todayRow, ...f } as BodyMetric;
    await putWithLog('body', row, '⚖ body');
    setF({});
    toast(t('اتسجل', 'Saved'));
  };
  const weights = rows.filter((r) => r.weight != null);
  return (
    <div className="stack">
      <Card title={t('قياسات النهارده', "Today's measurements")}>
        <div className="grid3">
          {fields.map(([k, l, u]) => (
            <Field key={k} label={`${l} (${u})`}><input className="input num" inputMode="decimal" value={(vals[k] as number | null | undefined) ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          ))}
        </div>
        <button className="btn primary block" style={{ marginTop: 12 }} disabled={!Object.keys(f).length} onClick={() => void save()}>{t('حفظ', 'Save')}</button>
        <div className="tiny muted" style={{ marginTop: 8 }}>{t('أو قول «وزني 82 كيلو»', 'Or say "my weight is 82 kg"')}</div>
      </Card>
      {weights.length > 1 && (
        <Card title={t('الوزن', 'Body weight')} action={<span className="small num dim">{fmtNum(weights[weights.length - 1].weight!)} kg</span>}>
          <LineChart data={weights.slice(-60).map((r) => ({ label: r.date.slice(8) + '/' + r.date.slice(5, 7), tip: fmtDate(r.date, lang), value: r.weight! }))} format={(v) => `${fmtNum(v, 1)} kg`} />
        </Card>
      )}
      {rows.length > 0 && (
        <Card title={t('السجل', 'Log')}>
          <div className="list">
            {[...rows].reverse().slice(0, 30).map((r) => (
              <div className="li" key={r.id}><div className="grow"><div className="t">{fmtDate(r.date, lang)}</div>
                <div className="s num">{fields.filter(([k]) => r[k] != null).map(([k, l, u]) => `${l} ${fmtNum(r[k] as number, 1)}${u}`).join(' · ')}</div></div>
                <button className="icon-btn" onClick={() => void deleteWithLog('body', r.id, '🗑 body')} aria-label="delete"><Icon name="trash" size={16} /></button></div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
