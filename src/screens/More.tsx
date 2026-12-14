import { useT } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { TopBar } from '../ui/kit';

export function More() {
  const { t } = useT();
  const items: [string, string, string, string][] = [
    ['#/habits', 'habits', t('العادات', 'Habits'), t('الستريك والالتزام اليومي', 'Streaks & daily check-ins')],
    ['#/goals', 'target', t('الأهداف', 'Goals'), t('تقدمك نحو أهدافك', 'Progress toward your goals')],
    ['#/calendar', 'calendar', t('التقويم', 'Calendar'), t('المهام والجيم والمواعيد والأقساط', 'Tasks, gym, events, payments')],
    ['#/reports', 'report', t('التقارير', 'Reports'), t('مراجعة الأسبوع والشهر', 'Weekly & monthly review')],
    ['#/history', 'history', t('سجل الأوامر', 'Action history'), t('كل حاجة KD عملها، مع إمكانية التراجع', 'Everything KD did, with undo')],
    ['#/settings', 'settings', t('الإعدادات', 'Settings'), t('الصوت، الثيم، النسخ الاحتياطي، الخصوصية', 'Voice, theme, backup, privacy')],
  ];
  return (
    <div className="screen">
      <TopBar title={t('المزيد', 'More')} />
      <div className="card flat list">
        {items.map(([h, i, l, s]) => (
          <a key={h} className="li" href={h} style={{ textDecoration: 'none' }}>
            <span className="icon-btn filled"><Icon name={i} size={20} /></span>
            <div className="grow"><div className="t">{l}</div><div className="s">{s}</div></div>
            <Icon name="chevron" size={16} className="muted" style={{ transform: document.dir === 'rtl' ? 'scaleX(-1)' : undefined }} />
          </a>
        ))}
      </div>
    </div>
  );
}
