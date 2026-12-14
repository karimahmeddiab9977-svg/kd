import { db } from '../db/db';
import { useLiveQuery, useT } from '../ui/hooks';
import { Empty, TopBar, toast, useConfirm } from '../ui/kit';
import { Icon } from '../ui/Icon';

export function HistoryScreen() {
  const { t, lang } = useT();
  const confirm = useConfirm();
  const log = useLiveQuery(() => db.actionLog.orderBy('at').reverse().limit(200).toArray(), []) ?? [];
  const lastUndoable = log.find((e) => !e.undone && e.changes.length);
  const undo = async () => {
    if (!lastUndoable) return;
    if (!(await confirm(t('تتراجع عن آخر حاجة؟', 'Undo the last action?'), lastUndoable.utterance, false))) return;
    await db.transaction('rw', db.tables, async () => {
      for (const c of [...lastUndoable.changes].reverse()) {
        if (c.before === null) await db.table(c.table).delete(c.id);
        else await db.table(c.table).put(c.before);
      }
      await db.actionLog.update(lastUndoable.id, { undone: true });
    });
    toast(t('اتلغت', 'Undone'));
  };
  return (
    <div className="screen">
      <TopBar title={t('سجل الأوامر', 'Action history')} back="/more" right={lastUndoable && <button className="btn sm" onClick={() => void undo()}><Icon name="undo" size={15} />{t('تراجع', 'Undo')}</button>} />
      {!log.length && <Empty glyph="↺">{t('لسه مفيش أوامر.', 'No actions yet.')}</Empty>}
      <div className="card flat tight list">
        {log.map((e) => (
          <div key={e.id} className="li" style={{ alignItems: 'flex-start', opacity: e.undone ? 0.45 : 1 }}>
            <span className="tiny muted" style={{ width: 44, paddingTop: 3 }}>{new Date(e.at).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
            <div className="grow">
              <div className="t" dir="auto">{e.via === 'manual' ? '✋ ' : e.via === 'cloud' ? '☁ ' : '🎙 '}{e.utterance}</div>
              {e.reply && <div className="s" dir="auto">{e.reply}</div>}
              <div className="tiny muted">{new Date(e.at).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB')} · {e.changes.length} {t('تغيير', 'changes')}{e.undone ? ` · ${t('اتلغى', 'undone')}` : ''}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
