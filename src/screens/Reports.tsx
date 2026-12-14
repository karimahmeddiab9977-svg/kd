import { useState } from 'react';
import { useLiveQuery, useSettings, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Bar, Card, Seg, TopBar } from '../ui/kit';
import { HBars } from '../ui/charts';
import { buildReport, reportSpeech } from '../engine/reports';
import { addDays, addMonths } from '../lib/dates';
import { fmtDate, fmtMoney, fmtNum } from '../lib/format';
import { catLabel } from '../lib/categories';
import { speak } from '../voice/tts';

export function Reports() {
  const { t, lang } = useT();
  const s = useSettings();
  const d = useToday();
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [offset, setOffset] = useState(0);
  const ref = period === 'week' ? addDays(d, -7 * offset) : addMonths(d, -offset);
  const r = useLiveQuery(() => buildReport(period, ref), [period, ref]);
  const M = (v: number) => fmtMoney(v, r?.finance.currency ?? 'EGP', lang);
  const delta = (a: number, b: number) => (b > 0 ? Math.round((a / b - 1) * 100) : null);
  return (
    <div className="screen">
      <TopBar title={t('التقارير', 'Reports')} back="/more"
        right={r && <button className="icon-btn filled" aria-label={t('اقرا التقرير', 'Read aloud')} onClick={() => void speak(reportSpeech(r, s.replyLang), { lang: s.replyLang === 'ar' ? 'ar-EG' : 'en-US', rate: s.speechRate, voiceName: s.voiceName || undefined })}><Icon name="play" size={16} /></button>} />
      <Seg value={period} onChange={(v) => { setPeriod(v); setOffset(0); }} options={[['week', t('أسبوعي', 'Weekly')], ['month', t('شهري', 'Monthly')]]} />
      {r && (
        <div className="stack" style={{ marginTop: 14 }}>
          <div className="row between">
            <button className="icon-btn" onClick={() => setOffset(offset + 1)} aria-label="previous"><Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} /></button>
            <span className="small">{fmtDate(r.from, lang, false, false)} – {fmtDate(r.to, lang, false, false)}</span>
            <button className="icon-btn" disabled={offset === 0} style={{ opacity: offset === 0 ? 0.3 : 1 }} onClick={() => setOffset(offset - 1)} aria-label="next"><Icon name={lang === 'ar' ? 'chevronL' : 'chevron'} /></button>
          </div>
          <Card><p style={{ margin: 0, lineHeight: 1.8 }} dir="auto">{reportSpeech(r, lang)}</p></Card>
          {r.attention.length > 0 && (
            <Card title={t('محتاج انتباه', 'Needs attention')}>
              {r.attention.map((a, i) => <div key={i} className="row small" style={{ padding: '4px 0' }}><Icon name="warn" size={15} className="warn" />{lang === 'ar' ? a.ar : a.en}</div>)}
            </Card>
          )}
          <Card title={t('الإنتاجية', 'Productivity')}>
            <div className="grid3">
              <div className="tile"><span className="l">{t('اتعملت', 'Completed')}</span><span className="v">{r.tasks.completed}</span></div>
              <div className="tile"><span className="l">{t('متأخرة', 'Overdue')}</span><span className={`v ${r.tasks.overdue ? 'bad' : ''}`}>{r.tasks.overdue}</span></div>
              <div className="tile"><span className="l">{t('الإنتاجية', 'Rate')}</span><span className="v">{Math.round(r.tasks.productivity * 100)}%</span></div>
            </div>
          </Card>
          <Card title={t('اللياقة', 'Fitness')}>
            <div className="grid3">
              <div className="tile"><span className="l">{t('أيام تمرين', 'Workouts')}</span><span className="v">{r.fitness.workouts}</span><span className="tiny muted">{t('قبلها', 'prev')} {r.fitness.prevWorkouts}</span></div>
              <div className="tile"><span className="l">{t('تمارين', 'Exercises')}</span><span className="v">{r.fitness.exercises}</span><span className="tiny muted">{r.fitness.sets} {t('مجموعة', 'sets')}</span></div>
              <div className="tile"><span className="l">{t('الحجم', 'Volume')}</span><span className="v">{fmtNum(r.fitness.volume / 1000, 1)}t</span>{delta(r.fitness.volume, r.fitness.prevVolume) !== null && <span className="tiny muted">{delta(r.fitness.volume, r.fitness.prevVolume)! >= 0 ? '▲' : '▼'} {Math.abs(delta(r.fitness.volume, r.fitness.prevVolume)!)}%</span>}</div>
            </div>
          </Card>
          <Card title={t('الفلوس', 'Finance')}>
            <div className="grid2">
              <div className="tile"><span className="l">{t('المصاريف', 'Spent')}</span><span className="v">{M(r.finance.expense)}</span>{delta(r.finance.expense, r.finance.prevExpense) !== null && <span className="tiny muted">{delta(r.finance.expense, r.finance.prevExpense)! >= 0 ? '▲' : '▼'} {Math.abs(delta(r.finance.expense, r.finance.prevExpense)!)}% {t('عن اللي قبلها', 'vs prev')}</span>}</div>
              <div className="tile"><span className="l">{t('الدخل', 'Income')}</span><span className="v">{M(r.finance.income)}</span></div>
            </div>
            {r.finance.byCat.length > 0 && <><div className="sp" /><HBars format={(v) => fmtNum(v)} rows={r.finance.byCat.slice(0, 6).map(([k, v]) => ({ label: catLabel(k, lang), value: v }))} /></>}
            {r.finance.biggest.length > 0 && (
              <><div className="h3" style={{ margin: '16px 0 6px' }}>{t('أكبر مصاريف', 'Biggest expenses')}</div>
                <div className="list">{r.finance.biggest.map((b, i) => <div key={i} className="li" style={{ minHeight: 40 }}><span className="grow">{b.note || catLabel(b.category, lang)} <span className="muted small">· {fmtDate(b.date, lang, false)}</span></span><span className="num">{M(b.amount)}</span></div>)}</div></>
            )}
          </Card>
          {r.habits.length > 0 && (
            <Card title={t('العادات', 'Habits')}>
              {r.habits.map((h) => (
                <div key={h.name} style={{ padding: '6px 0' }}>
                  <div className="row between small"><span>{h.name}</span><span className="muted"><bdi className="num">{Math.round(h.rate * 100)}%</bdi> · {t('أحسن ستريك', 'best')} <span className="num">{h.best}</span> · {t('فاتك', 'missed')} <span className="num">{h.missed}</span></span></div>
                  <Bar value={h.rate} max={1} />
                </div>
              ))}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
