import { useState } from 'react';
import { db } from '../db/db';
import type { Account, AccountType, RecurringPayment, Transaction, TxKind } from '../db/types';
import { navigate, useLiveQuery, useSettings, useT, useToday } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Bar, Card, Chips, Empty, Field, Seg, Sheet, Toggle, TopBar, useConfirm, toast } from '../ui/kit';
import { BarChart, HBars } from '../ui/charts';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, catIcon, catLabel } from '../lib/categories';
import { addMonths, endOfMonth, MONTHS_AR, MONTHS_EN, startOfMonth, today } from '../lib/dates';
import { fmtDate, fmtMoney, fmtNum } from '../lib/format';
import { accountBalances, budgetLevel, dailySpending, monthlyTotals } from '../lib/stats';
import { deleteWithLog, logManual, putWithLog } from '../lib/domain';
import { uid } from '../lib/ids';
import { setSetting } from '../lib/settings';

type Tab = '' | 'tx' | 'budgets' | 'recurring' | 'accounts';
const CURRENCIES = ['EGP', 'USD', 'EUR', 'SAR', 'AED'];
const SAVINGS_KEY = '__savings';

export function Finance({ sub }: { sub: string }) {
  const { t } = useT();
  const tab = (['', 'tx', 'budgets', 'recurring', 'accounts'].includes(sub) ? sub : '') as Tab;
  const [edit, setEdit] = useState<Transaction | null>(null);
  const s = useSettings();
  const blank = (): Transaction => ({ id: uid('t'), kind: 'expense', amount: 0, currency: s.currency, category: 'food', accountId: s.defaultAccount, note: '', date: today(), createdAt: Date.now(), source: 'manual' });
  return (
    <div className="screen">
      <TopBar title={t('الفلوس', 'Finance')} right={<button className="fab-add" onClick={() => setEdit(blank())} aria-label={t('عملية جديدة', 'New transaction')}><Icon name="plus" /></button>} />
      <Seg<Tab> value={tab} onChange={(v) => navigate('/finance' + (v ? '/' + v : ''))} options={[['', t('نظرة عامة', 'Overview')], ['tx', t('العمليات', 'Transactions')], ['budgets', t('الميزانية', 'Budgets')], ['recurring', t('الأقساط', 'Recurring')], ['accounts', t('الحسابات', 'Accounts')]]} />
      <div className="sp" />
      {tab === '' && <Overview />}
      {tab === 'tx' && <TxList onEdit={setEdit} />}
      {tab === 'budgets' && <Budgets />}
      {tab === 'recurring' && <Recurring />}
      {tab === 'accounts' && <Accounts />}
      {edit && <TxEditor tx={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Overview() {
  const { t, lang } = useT();
  const s = useSettings();
  const d = useToday();
  const [ref, setRef] = useState(startOfMonth(d));
  const cur = s.currency;
  const data = useLiveQuery(async () => {
    const from = startOfMonth(ref), to = endOfMonth(ref);
    const txs = await db.transactions.where('date').between(from, to, true, true).toArray();
    const budgets = await db.budgets.toArray();
    const daily = await dailySpending(from, to > d ? (ref <= d ? d : to) : to);
    const months = await monthlyTotals(6, ref);
    const yearTx = await db.transactions.where('date').between(ref.slice(0, 4) + '-01-01', ref.slice(0, 4) + '-12-31', true, true).toArray();
    return { txs, budgets, daily, months, yearTx };
  }, [ref, d, cur]);
  if (!data) return null;
  const inCur = data.txs.filter((x) => x.currency === cur);
  const exp = inCur.filter((x) => x.kind === 'expense').reduce((a, x) => a + x.amount, 0);
  const inc = inCur.filter((x) => x.kind === 'income').reduce((a, x) => a + x.amount, 0);
  const other = data.txs.filter((x) => x.currency !== cur && x.kind === 'expense');
  const byCat: Record<string, number> = {};
  for (const x of inCur) if (x.kind === 'expense') byCat[x.category] = (byCat[x.category] ?? 0) + x.amount;
  const total = data.budgets.find((b) => b.category === '*');
  const savingsTarget = data.budgets.find((b) => b.category === SAVINGS_KEY);
  const isCurMonth = ref === startOfMonth(d);
  const pace = isCurMonth ? Number(d.slice(8)) / Number(endOfMonth(d).slice(8)) : 1;
  const yExp = data.yearTx.filter((x) => x.kind === 'expense' && x.currency === cur).reduce((a, x) => a + x.amount, 0);
  const yInc = data.yearTx.filter((x) => x.kind === 'income' && x.currency === cur).reduce((a, x) => a + x.amount, 0);
  const monthsWithData = new Set(data.yearTx.map((x) => x.date.slice(0, 7))).size || 1;
  const prevMonth = data.months[data.months.length - 2];
  const mName = (k: string) => (lang === 'ar' ? MONTHS_AR : MONTHS_EN)[Number(k.slice(5, 7)) - 1];
  const M = (v: number) => fmtMoney(v, cur, lang);

  return (
    <div className="stack">
      <div className="row between">
        <button className="icon-btn" onClick={() => setRef(addMonths(ref, -1))} aria-label="previous month"><Icon name={lang === 'ar' ? 'chevron' : 'chevronL'} /></button>
        <div className="h2">{mName(ref)} {ref.slice(0, 4)}</div>
        <button className="icon-btn" onClick={() => setRef(addMonths(ref, 1))} disabled={isCurMonth} style={{ opacity: isCurMonth ? 0.3 : 1 }} aria-label="next month"><Icon name={lang === 'ar' ? 'chevronL' : 'chevron'} /></button>
      </div>
      <Card>
        <div className="h3">{t('مصاريف الشهر', 'Spent this month')}</div>
        <div className="big" style={{ margin: '6px 0 4px' }}>{fmtNum(exp)} <span style={{ fontSize: 18 }} className="muted">{cur}</span></div>
        {prevMonth && prevMonth.expense > 0 && <div className="small muted">{exp > prevMonth.expense ? '▲' : '▼'} {Math.abs(Math.round((exp / prevMonth.expense - 1) * 100))}% {t('عن الشهر اللي فات', 'vs last month')}</div>}
        {other.length > 0 && <div className="small muted">+ {Object.entries(other.reduce<Record<string, number>>((a, x) => ({ ...a, [x.currency]: (a[x.currency] ?? 0) + x.amount }), {})).map(([c, v]) => fmtMoney(v, c, lang)).join(' · ')}</div>}
        {total && (
          <div style={{ marginTop: 14 }}>
            <div className="row between small" style={{ marginBottom: 6 }}>
              <span>{t('الميزانية', 'Budget')} <span className="num">{M(total.limit)}</span></span>
              <BudgetStatus ratio={exp / total.limit} pace={pace} />
            </div>
            <Bar value={exp} max={total.limit} level={budgetLevel(exp / total.limit)} />
            <div className="tiny muted" style={{ marginTop: 6 }}>{total.limit - exp >= 0 ? `${t('فاضل', 'Remaining')} ${M(total.limit - exp)}` : `${t('عديت بـ', 'Over by')} ${M(exp - total.limit)}`}{isCurMonth && ` · ${t('عدى', 'Month elapsed')} ${Math.round(pace * 100)}% ${t('من الشهر', '')}`}</div>
          </div>
        )}
      </Card>
      <div className="grid3">
        <div className="tile"><span className="l">{t('الدخل', 'Income')}</span><span className="v" style={{ fontSize: 16 }}>{fmtNum(inc)}</span></div>
        <div className="tile"><span className="l">{t('التوفير', 'Saved')}</span><span className={`v ${inc - exp < 0 ? 'bad' : ''}`} style={{ fontSize: 16 }}>{fmtNum(inc - exp)}</span></div>
        <div className="tile"><span className="l">{t('نسبة التوفير', 'Savings rate')}</span><span className="v" style={{ fontSize: 16 }}>{inc > 0 ? Math.round(((inc - exp) / inc) * 100) + '%' : '—'}</span></div>
      </div>
      {savingsTarget && (
        <Card title={t('هدف التوفير الشهري', 'Monthly savings target')} action={<span className="small num dim">{M(Math.max(0, inc - exp))} / {M(savingsTarget.limit)}</span>}>
          <Bar value={Math.max(0, inc - exp)} max={savingsTarget.limit} />
        </Card>
      )}
      <Card title={t('حسب التصنيف', 'By category')}>
        {Object.keys(byCat).length === 0 ? <div className="small muted">{t('مفيش مصاريف الشهر ده.', 'No expenses this month.')}</div> : (
          <HBars format={(v) => fmtNum(v)} rows={Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
            const b = data.budgets.find((x) => x.category === k);
            return { label: `${catIcon(k)}  ${catLabel(k, lang)}`, value: v, sub: b ? `/ ${fmtNum(b.limit)}` : undefined, level: b ? budgetLevel(v / b.limit) : undefined };
          })} />
        )}
      </Card>
      <Card title={t('الصرف اليومي', 'Daily spending')}>
        <BarChart data={data.daily.map((x) => ({ label: String(Number(x.date.slice(8))), value: x.value, tip: fmtDate(x.date, lang, false) }))} showEvery={5} format={(v) => fmtNum(v)} />
      </Card>
      <Card title={t('آخر 6 شهور', 'Last 6 months')}>
        <BarChart data={data.months.map((x) => ({ label: mName(x.month).slice(0, lang === 'ar' ? 6 : 3), value: x.expense, tip: `${mName(x.month)} — ${t('دخل', 'income')} ${fmtNum(x.income)}`, dim: x.month !== ref.slice(0, 7) }))} format={(v) => fmtNum(v)} />
      </Card>
      <Card title={`${t('سنة', 'Year')} ${ref.slice(0, 4)}`}>
        <div className="grid3">
          <div><div className="tiny muted">{t('مصاريف', 'Spent')}</div><div className="num">{fmtNum(yExp)}</div></div>
          <div><div className="tiny muted">{t('دخل', 'Income')}</div><div className="num">{fmtNum(yInc)}</div></div>
          <div><div className="tiny muted">{t('متوسط/شهر', 'Avg/month')}</div><div className="num">{fmtNum(yExp / monthsWithData, 0)}</div></div>
        </div>
      </Card>
    </div>
  );
}

function BudgetStatus({ ratio, pace }: { ratio: number; pace: number }) {
  const { t } = useT();
  const lvl = budgetLevel(ratio);
  if (lvl === 'over') return <span className="status bad"><Icon name="warn" size={12} />{t('عديت الميزانية', 'Over budget')}</span>;
  if (lvl === 'near') return <span className="status warn"><Icon name="warn" size={12} />{t('قربت تخلص', 'Approaching limit')}</span>;
  if (ratio > pace + 0.1) return <span className="status warn">{t('صرفك أسرع من المعتاد', 'Spending ahead of pace')}</span>;
  return <span className="status good"><Icon name="check" size={12} />{t('تمام', 'On track')}</span>;
}

function TxList({ onEdit }: { onEdit: (t: Transaction) => void }) {
  const { t, lang } = useT();
  const [kind, setKind] = useState<'all' | TxKind>('all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(100);
  const txs = useLiveQuery(() => db.transactions.orderBy('date').reverse().toArray(), []) ?? [];
  const acc = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const list = txs.filter((x) => (kind === 'all' || x.kind === kind) && (!q || (x.note + ' ' + catLabel(x.category, 'ar') + ' ' + catLabel(x.category, 'en') + ' ' + x.amount).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  const groups = new Map<string, Transaction[]>();
  for (const x of list.slice(0, limit)) groups.set(x.date, [...(groups.get(x.date) ?? []), x]);
  return (
    <div className="stack">
      <Seg value={kind} onChange={setKind} options={[['all', t('الكل', 'All')], ['expense', t('مصاريف', 'Expenses')], ['income', t('دخل', 'Income')], ['transfer', t('تحويلات', 'Transfers')]]} />
      <input className="input" dir="auto" placeholder={t('دور…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} />
      {!list.length && <Empty glyph="◎">{t('مفيش عمليات. قول «صرفت 100 جنيه أكل».', 'No transactions. Say "spent 100 on food".')}</Empty>}
      {[...groups.entries()].map(([d, xs]) => (
        <div key={d}>
          <div className="group-h row between"><span>{fmtDate(d, lang)}</span><span className="num">{fmtNum(xs.filter((x) => x.kind === 'expense').reduce((a, x) => a + x.amount, 0))}</span></div>
          <div className="card flat tight list">
            {xs.map((x) => (
              <button key={x.id} className="li btnlike" onClick={() => onEdit(x)}>
                <span style={{ width: 28, textAlign: 'center', color: 'var(--text-2)' }}>{x.kind === 'transfer' ? '⇄' : catIcon(x.category)}</span>
                <div className="grow"><div className="t ellipsis">{x.note || catLabel(x.category, lang)}</div><div className="s">{catLabel(x.category, lang)}{x.accountId ? ' · ' + (acc.find((a) => a.id === x.accountId)?.name ?? '') : ''}{x.source === 'voice' ? ' · 🎙' : ''}</div></div>
                <span className={`num ${x.kind === 'income' ? 'good' : ''}`}>{x.kind === 'income' ? '+' : x.kind === 'expense' ? '−' : ''}{fmtMoney(x.amount, x.currency, lang)}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {list.length > limit && <button className="btn block" onClick={() => setLimit(limit + 200)}>{t('اعرض أكتر', 'Show more')}</button>}
    </div>
  );
}

function TxEditor({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const [x, setX] = useState<Transaction>(tx);
  const [amt, setAmt] = useState(tx.amount ? String(tx.amount) : '');
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? [];
  const isNew = tx.amount === 0;
  const cats = x.kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const save = async () => {
    const amount = Number(amt.replace(/[^\d.]/g, ''));
    if (!amount || amount <= 0) return;
    await putWithLog('transactions', { ...x, amount, category: x.kind === 'transfer' ? 'transfer' : x.category }, `${x.kind === 'income' ? '+' : '−'}${amount} ${x.note}`);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={isNew ? t('عملية جديدة', 'New transaction') : t('تعديل', 'Edit')}
      footer={<div className="row">
        {!isNew && <button className="icon-btn" onClick={async () => { if (await confirm(t('تمسح العملية دي؟', 'Delete this transaction?'))) { await deleteWithLog('transactions', x.id, `🗑 ${x.amount}`); onClose(); } }} aria-label="delete"><Icon name="trash" /></button>}
        <button className="btn primary grow" onClick={() => void save()}>{t('حفظ', 'Save')}</button></div>}>
      <Seg value={x.kind} onChange={(k) => setX({ ...x, kind: k, category: k === 'income' ? 'salary' : k === 'expense' ? 'food' : 'transfer' })} options={[['expense', t('مصروف', 'Expense')], ['income', t('دخل', 'Income')], ['transfer', t('تحويل', 'Transfer')]]} />
      <div className="row">
        <input className="input grow num" style={{ fontSize: 24, height: 58 }} inputMode="decimal" autoFocus={isNew} placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <select className="select" style={{ width: 96, height: 58 }} value={x.currency} onChange={(e) => setX({ ...x, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {x.kind !== 'transfer' && <Field label={t('التصنيف', 'Category')}><Chips value={x.category} onChange={(v) => setX({ ...x, category: v })} options={cats.map((c) => [c.key, `${c.icon} ${lang === 'ar' ? c.ar : c.en}`] as [string, string])} /></Field>}
      <div className="grid2">
        <Field label={x.kind === 'transfer' ? t('من', 'From') : t('الحساب', 'Account')}>
          <select className="select" value={x.accountId ?? ''} onChange={(e) => setX({ ...x, accountId: e.target.value || null })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </Field>
        {x.kind === 'transfer' ? (
          <Field label={t('إلى', 'To')}><select className="select" value={x.toAccountId ?? ''} onChange={(e) => setX({ ...x, toAccountId: e.target.value || null })}><option value="">—</option>{accounts.filter((a) => a.id !== x.accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        ) : <Field label={t('التاريخ', 'Date')}><input type="date" className="input" value={x.date} onChange={(e) => setX({ ...x, date: e.target.value })} /></Field>}
      </div>
      {x.kind === 'transfer' && <Field label={t('التاريخ', 'Date')}><input type="date" className="input" value={x.date} onChange={(e) => setX({ ...x, date: e.target.value })} /></Field>}
      <Field label={t('ملاحظة', 'Note')}><input className="input" dir="auto" value={x.note} onChange={(e) => setX({ ...x, note: e.target.value })} /></Field>
    </Sheet>
  );
}

function Budgets() {
  const { t, lang } = useT();
  const s = useSettings();
  const d = useToday();
  const budgets = useLiveQuery(() => db.budgets.toArray(), []) ?? [];
  const spent = useLiveQuery(async () => {
    const txs = await db.transactions.where('date').between(startOfMonth(d), endOfMonth(d), true, true).filter((x) => x.kind === 'expense' && x.currency === s.currency).toArray();
    const m: Record<string, number> = { '*': 0 };
    for (const x of txs) { m[x.category] = (m[x.category] ?? 0) + x.amount; m['*'] += x.amount; }
    return m;
  }, [d, s.currency]) ?? {};
  const setLimit = async (category: string, value: string) => {
    const ex = budgets.find((b) => b.category === category);
    const n = Number(value);
    if (!value || !n) { if (ex) await deleteWithLog('budgets', ex.id, '− budget'); return; }
    await putWithLog('budgets', { id: ex?.id ?? uid('bg'), category, limit: n }, `budget ${category}`);
  };
  const row = (key: string, label: string) => {
    const b = budgets.find((x) => x.category === key);
    const sp = spent[key] ?? 0;
    return (
      <div key={key} style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
        <div className="row">
          <span className="grow">{label}</span>
          <input className="input num" style={{ width: 120, height: 40, textAlign: 'center' }} inputMode="numeric" placeholder={t('بدون حد', 'No limit')} defaultValue={b?.limit ?? ''} onBlur={(e) => void setLimit(key, e.target.value)} aria-label={label} />
        </div>
        {b && key !== SAVINGS_KEY && <div style={{ marginTop: 8 }}><Bar value={sp} max={b.limit} level={budgetLevel(sp / b.limit)} /><div className="tiny muted num" style={{ marginTop: 4 }}>{fmtNum(sp)} / {fmtNum(b.limit)}</div></div>}
      </div>
    );
  };
  return (
    <div className="stack">
      <Card title={t('حدود الشهر', 'Monthly limits')}>
        {row('*', t('إجمالي المصاريف', 'Total spending'))}
        {row(SAVINGS_KEY, t('هدف التوفير', 'Savings target'))}
      </Card>
      <Card title={t('حسب التصنيف', 'Category budgets')}>
        {EXPENSE_CATEGORIES.map((c) => row(c.key, `${c.icon}  ${lang === 'ar' ? c.ar : c.en}`))}
      </Card>
      <div className="small muted">{t('بيظهرلك تحذير لما توصل 80% ولما تعدي الحد — في الصفحة وفي رد KD الصوتي.', 'You get a warning at 80% and when over — on screen and in KD voice replies.')}</div>
    </div>
  );
}

function Recurring() {
  const { t, lang } = useT();
  const s = useSettings();
  const [edit, setEdit] = useState<RecurringPayment | null>(null);
  const items = useLiveQuery(() => db.recurring.toArray(), []) ?? [];
  const d = today();
  const pay = async (r: RecurringPayment) => {
    const tx: Transaction = { id: uid('t'), kind: 'expense', amount: r.amount, currency: s.currency, category: r.category, accountId: r.accountId ?? s.defaultAccount, note: r.title, date: d, createdAt: Date.now(), source: 'recurring', recurringId: r.id };
    const paidCount = r.paidCount + 1;
    await db.transactions.add(tx);
    await db.recurring.update(r.id, { paidCount, lastPaidMonth: d.slice(0, 7), active: !(r.installment && r.totalCount !== null && paidCount >= r.totalCount) });
    await logManual(`✓ ${r.title}`, [{ table: 'transactions', id: tx.id, before: null }, { table: 'recurring', id: r.id, before: r }]);
    toast(t('اتسجل الدفع', 'Payment recorded'));
  };
  const monthly = items.filter((r) => r.active).reduce((a, r) => a + r.amount, 0);
  return (
    <div className="stack">
      <div className="row between"><div><div className="h3">{t('الالتزامات الشهرية', 'Monthly obligations')}</div><div className="h2 num">{fmtMoney(monthly, s.currency, lang)}</div></div>
        <button className="btn sm" onClick={() => setEdit({ id: uid('r'), title: '', amount: 0, category: 'installments', accountId: s.defaultAccount, dayOfMonth: Number(d.slice(8)), installment: true, totalCount: 12, paidCount: 0, lastPaidMonth: null, active: true, createdAt: Date.now() })}><Icon name="plus" size={15} />{t('أضف', 'Add')}</button></div>
      {!items.length && <Empty glyph="▥">{t('ضيف أقساطك واشتراكاتك عشان تظهر في التقويم ويتحسب المتبقي.', 'Add installments & subscriptions to track them and see them on the calendar.')}</Empty>}
      {items.map((r) => {
        const paidThisMonth = r.lastPaidMonth === d.slice(0, 7);
        return (
          <Card key={r.id}>
            <div className="row between">
              <button className="grow" style={{ textAlign: 'start' }} onClick={() => setEdit(r)}>
                <div className="h2">{r.title}{!r.active && <span className="tag" style={{ marginInlineStart: 6 }}>{r.installment && r.totalCount && r.paidCount >= r.totalCount ? t('خلص', 'Completed') : t('متوقف', 'Paused')}</span>}</div>
                <div className="small muted">{fmtMoney(r.amount, s.currency, lang)} · {t('يوم', 'day')} {r.dayOfMonth} {t('كل شهر', 'monthly')}</div>
              </button>
              {r.active && (paidThisMonth ? <span className="status good"><Icon name="check" size={12} />{t('اتدفع', 'Paid')}</span> : <button className="btn sm primary" onClick={() => void pay(r)}>{t('دفعت', 'Pay')}</button>)}
            </div>
            {r.installment && r.totalCount ? (
              <div style={{ marginTop: 10 }}><Bar value={r.paidCount} max={r.totalCount} /><div className="tiny muted" style={{ marginTop: 4 }}><bdi className="num">{r.paidCount}/{r.totalCount}</bdi> · {t('متبقي', 'remaining')} <bdi className="num">{fmtMoney((r.totalCount - r.paidCount) * r.amount, s.currency, lang)}</bdi></div></div>
            ) : null}
          </Card>
        );
      })}
      {edit && <RecurringEditor r={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function RecurringEditor({ r, onClose }: { r: RecurringPayment; onClose: () => void }) {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const [x, setX] = useState(r);
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  return (
    <Sheet open onClose={onClose} title={t('قسط / اشتراك', 'Installment / subscription')}
      footer={<div className="row">
        <button className="icon-btn" onClick={async () => { if (await confirm(t('تمسحه؟', 'Delete?'))) { await deleteWithLog('recurring', x.id, '🗑 recurring'); onClose(); } }} aria-label="delete"><Icon name="trash" /></button>
        <button className="btn primary grow" disabled={!x.title.trim() || !x.amount} onClick={async () => { await putWithLog('recurring', x, `✎ ${x.title}`); onClose(); }}>{t('حفظ', 'Save')}</button></div>}>
      <input className="input" dir="auto" placeholder={t('الاسم (قسط العربية)', 'Name (car installment)')} value={x.title} onChange={(e) => setX({ ...x, title: e.target.value })} />
      <div className="grid2">
        <Field label={t('المبلغ', 'Amount')}><input className="input num" inputMode="decimal" value={x.amount || ''} onChange={(e) => setX({ ...x, amount: Number(e.target.value) || 0 })} /></Field>
        <Field label={t('يوم الدفع', 'Due day')}><input className="input num" inputMode="numeric" value={x.dayOfMonth} onChange={(e) => setX({ ...x, dayOfMonth: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} /></Field>
      </div>
      <Field label={t('التصنيف', 'Category')}><Chips value={x.category} onChange={(v) => setX({ ...x, category: v })} options={EXPENSE_CATEGORIES.map((c) => [c.key, lang === 'ar' ? c.ar : c.en] as [string, string])} /></Field>
      <Field label={t('الحساب', 'Account')}><select className="select" value={x.accountId ?? ''} onChange={(e) => setX({ ...x, accountId: e.target.value || null })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
      <div className="setting"><span className="grow">{t('قسط بعدد محدد', 'Fixed number of installments')}</span><Toggle on={x.installment} onChange={(v) => setX({ ...x, installment: v, totalCount: v ? x.totalCount ?? 12 : null })} /></div>
      {x.installment && (
        <div className="grid2">
          <Field label={t('عدد الأقساط', 'Total installments')}><input className="input num" inputMode="numeric" value={x.totalCount ?? ''} onChange={(e) => setX({ ...x, totalCount: Number(e.target.value) || null })} /></Field>
          <Field label={t('اتدفع منهم', 'Already paid')}><input className="input num" inputMode="numeric" value={x.paidCount} onChange={(e) => setX({ ...x, paidCount: Number(e.target.value) || 0 })} /></Field>
        </div>
      )}
      <div className="setting"><span className="grow">{t('نشط', 'Active')}</span><Toggle on={x.active} onChange={(v) => setX({ ...x, active: v })} /></div>
    </Sheet>
  );
}

function Accounts() {
  const { t, lang } = useT();
  const s = useSettings();
  const [edit, setEdit] = useState<Account | null>(null);
  const bals = useLiveQuery(() => accountBalances(), []) ?? [];
  const types: [AccountType, string][] = [['cash', t('كاش', 'Cash')], ['bank', t('بنك', 'Bank')], ['credit', t('كريدت كارد', 'Credit card')], ['other', t('أخرى', 'Other')]];
  return (
    <div className="stack">
      <div className="card flat tight list">
        {bals.map((a) => (
          <button key={a.id} className="li btnlike" onClick={() => setEdit(a)}>
            <div className="grow"><div className="t">{a.name}{s.defaultAccount === a.id && <span className="tag" style={{ marginInlineStart: 6 }}>{t('افتراضي', 'default')}</span>}</div><div className="s">{types.find((x) => x[0] === a.type)?.[1]}</div></div>
            <span className={`num ${a.balance < 0 ? 'bad' : ''}`}>{fmtMoney(a.balance, a.currency, lang)}</span>
          </button>
        ))}
      </div>
      <button className="btn block" onClick={() => setEdit({ id: uid('acc'), name: '', type: 'bank', currency: s.currency, openingBalance: 0 })}><Icon name="plus" size={16} />{t('حساب جديد', 'New account')}</button>
      <div className="small muted">{t('الرصيد = الرصيد الافتتاحي + الدخل − المصاريف المسجلة على الحساب.', 'Balance = opening balance + income − expenses recorded on the account.')}</div>
      {edit && (
        <Sheet open onClose={() => setEdit(null)} title={t('الحساب', 'Account')} footer={<div className="row">
          <button className="btn grow" onClick={async () => { await setSetting('defaultAccount', edit.id); toast(t('بقى الافتراضي', 'Set as default')); }}>{t('خليه افتراضي', 'Make default')}</button>
          <button className="btn primary grow" disabled={!edit.name.trim()} onClick={async () => { const { balance: _b, ...rest } = edit as Account & { balance?: number }; void _b; await putWithLog('accounts', rest, `✎ ${edit.name}`); setEdit(null); }}>{t('حفظ', 'Save')}</button></div>}>
          <input className="input" dir="auto" placeholder={t('اسم الحساب', 'Account name')} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <Chips value={edit.type} onChange={(v) => setEdit({ ...edit, type: v })} options={types} />
          <div className="grid2">
            <Field label={t('رصيد افتتاحي', 'Opening balance')}><input className="input num" inputMode="decimal" value={edit.openingBalance} onChange={(e) => setEdit({ ...edit, openingBalance: Number(e.target.value) || 0 })} /></Field>
            <Field label={t('العملة', 'Currency')}><select className="select" value={edit.currency} onChange={(e) => setEdit({ ...edit, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          </div>
          <div className="setting"><span className="grow">{t('مؤرشف', 'Archived')}</span><Toggle on={!!edit.archived} onChange={(v) => setEdit({ ...edit, archived: v })} /></div>
        </Sheet>
      )}
    </div>
  );
}
