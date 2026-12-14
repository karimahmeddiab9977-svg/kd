import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSettings, useT } from '../ui/hooks';
import { Icon } from '../ui/Icon';
import { Card, Seg, Toggle, TopBar, confirmDialog, toast } from '../ui/kit';
import { setSetting, type Settings } from '../lib/settings';
import { exportCSV, exportJSON, requestPersistence, restoreBackup, validateBackup, wipeAll } from '../lib/backup';
import { requestNotificationPermission } from '../lib/reminders';
import { installOnDevice, onDeviceStatus, stt, type OnDeviceStatus } from '../voice/stt';
import { loadVoices, speak } from '../voice/tts';
import { testCloud } from '../engine/cloud';
import { fmtDate } from '../lib/format';
import { toISODate } from '../lib/dates';
import { assistant } from '../engine/assistant';

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferredInstall: BIPEvent | null = null;
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e as BIPEvent; });

function Row({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return <div className="setting"><div className="grow"><div>{title}</div>{sub && <div className="tiny muted">{sub}</div>}</div>{children}</div>;
}

export function SettingsScreen() {
  const { t, lang } = useT();
  const s = useSettings();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => void setSetting(k, v);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [od, setOd] = useState<OnDeviceStatus>('unknown');
  const [mic, setMic] = useState<string>('');
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>('');
  const [cloudMsg, setCloudMsg] = useState('');
  const [standalone] = useState(() => matchMedia('(display-mode: standalone)').matches);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { void loadVoices().then(setVoices); }, []);
  useEffect(() => { void onDeviceStatus(s.speechLang).then(setOd); }, [s.speechLang]);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
    void navigator.storage?.estimate?.().then((e) => setUsage(`${((e.usage ?? 0) / 1024 / 1024).toFixed(1)} MB`));
    navigator.permissions?.query({ name: 'microphone' as PermissionName }).then((p) => { setMic(p.state); p.onchange = () => setMic(p.state); }).catch(() => setMic('unknown'));
  }, []);

  const replyVoices = voices.filter((v) => v.lang.startsWith(s.replyLang === 'ar' ? 'ar' : 'en'));
  const odLabel: Record<OnDeviceStatus, string> = {
    available: t('متاح على الجهاز ✓', 'Available on device ✓'), downloadable: t('ممكن يتنزل', 'Downloadable'), downloading: t('بيتنزل…', 'Downloading…'),
    unavailable: t('مش متاح للغة دي', 'Not available for this language'), unknown: t('المتصفح مبيدعمش التعرف على الجهاز', 'Browser has no on-device API'),
  };

  const testMic = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((x) => x.stop());
      setMic('granted');
      toast(t('الميكروفون شغال ✓', 'Microphone works ✓'));
    } catch (e) {
      setMic('denied');
      toast(t('الميكروفون مرفوض — اسمح بيه من إعدادات الموقع في Chrome', 'Microphone blocked — allow it in Chrome site settings'));
      console.warn(e);
    }
  };

  const enableCloud = async (v: boolean) => {
    if (!v) { set('cloudEnabled', false); return; }
    const ok = await confirmDialog({
      title: t('تفعيل الذكاء الاصطناعي السحابي؟', 'Enable cloud AI?'),
      body: t(
        'لما KD مايفهمش جملة (أو دايماً لو اخترت)، هيبعت لسيرفرك الوسيط: نص الجملة اللي قلتها (بأي رقم فيها)، التاريخ والساعة، آخر 6 سطور من المحادثة (والأرقام في ردود KD بتتشال)، وأسماء تمارينك وعاداتك وأهدافك وأقساطك ومهامك المفتوحة. مش هيبعت أي معاملات متسجلة، ولا أرصدة، ولا ميزانيات، ولا قياسات جسم، ولا تسجيلات صوت. السيرفر بيبعت ده لـ Claude من Anthropic. مفتاح الـ API بيفضل على السيرفر بتاعك بس.',
        'When KD does not understand a sentence (or always, if you choose), it sends to YOUR proxy server: the sentence you said (including any number in it), date/time, the last 6 conversation lines (numbers in KD\'s replies are masked), and the names of your exercises, habits, goals, recurring payments and open tasks. It never sends stored transactions, balances, budgets, body metrics or audio. Your proxy forwards this to Anthropic\'s Claude. The API key stays on your server only.'),
      okText: t('موافق، فعّل', 'I agree, enable'), cancelText: t('لا', 'No'),
    });
    if (!ok) return;
    await setSetting('cloudConsentAt', Date.now());
    await setSetting('cloudEnabled', true);
  };

  const importBackup = async (f: File) => {
    try {
      const json = JSON.parse(await f.text());
      if (!validateBackup(json)) { toast(t('الملف ده مش نسخة KD صالحة', 'Not a valid KD backup file')); return; }
      const n = Object.values(json.tables).reduce((a, r) => a + r.length, 0);
      const ok = await confirmDialog({ title: t('استرجاع النسخة؟', 'Restore backup?'), body: t(`ده هيستبدل كل بياناتك الحالية بـ ${n} سجل من نسخة ${json.exportedAt.slice(0, 10)}.`, `This replaces ALL current data with ${n} records from ${json.exportedAt.slice(0, 10)}.`), okText: t('استرجع', 'Restore'), cancelText: t('إلغاء', 'Cancel'), danger: true });
      if (!ok) return;
      await restoreBackup(json);
      assistant.clearHistory();
      toast(t('اتسترجعت ✓', 'Restored ✓'));
    } catch (e) {
      console.error(e);
      toast(t('فشل الاسترجاع — مفيش حاجة اتغيرت', 'Restore failed — nothing was changed'));
    }
  };

  const wipe = async () => {
    const word = t('امسح', 'DELETE');
    const ok = await confirmDialog({ title: t('مسح كل البيانات؟', 'Erase all data?'), body: t(`ده هيمسح كل حاجة على الجهاز ومش هينفع ترجعها إلا من نسخة احتياطية. اكتب «${word}» للتأكيد.`, `This erases everything on this device and cannot be undone without a backup. Type "${word}" to confirm.`), okText: t('امسح كل حاجة', 'Erase everything'), cancelText: t('إلغاء', 'Cancel'), danger: true, typed: word });
    if (!ok) return;
    await wipeAll();
    localStorage.clear();
    location.reload();
  };

  return (
    <div className="screen">
      <TopBar title={t('الإعدادات', 'Settings')} back="/more" />
      <div className="stack">
        {!standalone && (
          <Card title={t('تثبيت التطبيق', 'Install app')}>
            <div className="small dim" style={{ marginBottom: 10 }}>{t('على أندرويد: Chrome ← ⋮ ← «إضافة إلى الشاشة الرئيسية» / «تثبيت التطبيق».', 'On Android: Chrome → ⋮ → "Add to Home screen" / "Install app".')}</div>
            <button className="btn primary" onClick={async () => { if (deferredInstall) { await deferredInstall.prompt(); deferredInstall = null; } else toast(t('استخدم قائمة Chrome ⋮', 'Use the Chrome ⋮ menu')); }}><Icon name="download" size={16} />{t('ثبّت KD', 'Install KD')}</button>
          </Card>
        )}

        <Card title={t('الشكل واللغة', 'Appearance & language')}>
          <Row title={t('الثيم', 'Theme')}><Seg value={s.theme} onChange={(v) => set('theme', v)} options={[['dark', t('غامق', 'Dark')], ['light', t('فاتح', 'Light')], ['system', t('تلقائي', 'Auto')]]} /></Row>
          <Row title={t('لغة الواجهة', 'Interface language')}><Seg value={s.uiLang} onChange={(v) => set('uiLang', v)} options={[['ar', 'عربي'], ['en', 'English']]} /></Row>
        </Card>

        <Card title={t('الصوت', 'Voice')}>
          <Row title={t('لغة الكلام', 'Speech language')} sub={t('مصري بيفهم كمان كلام مخلوط بالإنجليزي', 'Egyptian Arabic also handles mixed English')}>
            <select className="select" style={{ width: 150 }} value={s.speechLang} onChange={(e) => set('speechLang', e.target.value as Settings['speechLang'])}>
              <option value="ar-EG">العربية (مصر)</option><option value="ar-SA">العربية (فصحى)</option><option value="en-US">English (US)</option>
            </select>
          </Row>
          <Row title={t('التعرف على الجهاز (خصوصية)', 'On-device recognition (private)')} sub={odLabel[od]}>
            {od === 'downloadable' ? <button className="btn sm" onClick={async () => { const ok = await installOnDevice(s.speechLang); toast(ok ? t('بدأ التنزيل', 'Download started') : t('مقدرش ينزل', 'Could not install')); setOd(await onDeviceStatus(s.speechLang)); }}>{t('نزّل', 'Install')}</button>
              : <Toggle on={s.preferOnDevice} onChange={(v) => set('preferOnDevice', v)} />}
          </Row>
          <Row title={t('خدمة الصوت في المتصفح', 'Browser speech service')} sub={s.speechConsentAt ? t(`مسموح من ${toISODate(new Date(s.speechConsentAt))} — الصوت بيتبعت لـ Google وقت التسجيل بس لو التعرف على الجهاز مش متاح`, `Allowed since ${toISODate(new Date(s.speechConsentAt))} — audio goes to Google only while recording, when on-device isn't available`) : t('مش مسموح — هيسألك أول مرة', 'Not allowed — KD will ask first')}>
            {s.speechConsentAt ? <button className="btn sm" onClick={() => set('speechConsentAt', null)}>{t('الغي الإذن', 'Revoke')}</button> : null}
          </Row>
          <Row title={t('الميكروفون', 'Microphone')} sub={!stt.isSupported() ? t('المتصفح ده مبيدعمش التعرف على الكلام', 'Speech recognition unsupported in this browser') : mic === 'granted' ? t('مسموح ✓', 'Allowed ✓') : mic === 'denied' ? t('مرفوض — من Chrome: ⋮ ← معلومات الموقع ← الأذونات', 'Blocked — Chrome: ⋮ → Site info → Permissions') : t('هيتطلب أول مرة', 'Will be requested')}>
            <button className="btn sm" onClick={() => void testMic()}>{t('اختبر', 'Test')}</button>
          </Row>
          <Row title={t('KD يرد بالصوت', 'Spoken replies')}><Toggle on={s.voiceReplies} onChange={(v) => set('voiceReplies', v)} /></Row>
          <Row title={t('لغة الرد', 'Reply language')}><Seg value={s.replyLang} onChange={(v) => set('replyLang', v)} options={[['ar', 'مصري'], ['en', 'English']]} /></Row>
          <Row title={t('سرعة الكلام', 'Speech speed')} sub={<span className="num">{s.speechRate.toFixed(1)}×</span>}>
            <input type="range" min={0.6} max={1.6} step={0.1} value={s.speechRate} onChange={(e) => set('speechRate', Number(e.target.value))} style={{ width: 130, accentColor: 'var(--ink)' }} aria-label="speech rate" />
          </Row>
          <Row title={t('الصوت', 'Voice')} sub={!replyVoices.length ? t('مفيش صوت عربي على الجهاز. نزّل «Google Text-to-speech» وبيانات العربي من إعدادات أندرويد.', 'No Arabic voice installed. Install Google Text-to-speech Arabic data in Android settings.') : undefined}>
            <select className="select" style={{ width: 150 }} value={s.voiceName} onChange={(e) => set('voiceName', e.target.value)}>
              <option value="">{t('تلقائي', 'Automatic')}</option>
              {replyVoices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
            </select>
          </Row>
          <button className="btn sm" onClick={() => void speak(s.replyLang === 'ar' ? 'تمام، سجلت 550 جنيه مصاريف.' : 'Done, logged 550 pounds in expenses.', { lang: s.replyLang === 'ar' ? 'ar-EG' : 'en-US', rate: s.speechRate, voiceName: s.voiceName || undefined })}><Icon name="play" size={14} />{t('جرب الصوت', 'Test voice')}</button>
        </Card>

        <Card title={t('العملة والوحدات', 'Currency & units')}>
          <Row title={t('العملة الأساسية', 'Base currency')} sub={t('الإجماليات بتتحسب بالعملة دي؛ العملات التانية بتظهر لوحدها', 'Totals use this currency; others are shown separately')}>
            <select className="select" style={{ width: 110 }} value={s.currency} onChange={(e) => set('currency', e.target.value)}>{['EGP', 'USD', 'EUR', 'SAR', 'AED'].map((c) => <option key={c}>{c}</option>)}</select>
          </Row>
          <Row title={t('الوزن', 'Weight')}><span className="dim">kg</span></Row>
          <Row title={t('القياسات', 'Measurements')}><span className="dim">cm</span></Row>
        </Card>

        <Card title={t('الإشعارات', 'Notifications')}>
          <Row title={t('إشعارات التنبيهات', 'Reminder notifications')} sub={t('بتشتغل والتطبيق مفتوح أو في الخلفية. للتنبيه المضمون والتطبيق مقفول، استخدم «أضف لتقويم الموبايل» من المهمة.', 'Fire while KD is open or backgrounded. For guaranteed alarms when closed, use "Add to phone calendar" on a task.')}>
            <Toggle on={s.notifications} onChange={async (v) => {
              if (v) { const p = await requestNotificationPermission(); if (p !== 'granted') { toast(t('الإذن اترفض', 'Permission denied')); return; } }
              set('notifications', v);
            }} />
          </Row>
        </Card>

        <Card title={t('ذكاء اصطناعي سحابي (اختياري)', 'Cloud AI (optional)')}>
          <div className="small dim" style={{ marginBottom: 8 }}>{t('KD بيفهم أغلب الأوامر من غير نت. السحابة بتساعد في الجمل الغريبة. محتاج سيرفر وسيط بتشغله إنت (موجود في مجلد server).', 'KD understands most commands offline. Cloud helps with unusual phrasing. Requires a small proxy server you run (see the server folder).')}</div>
          <Row title={t('تفعيل', 'Enabled')} sub={s.cloudConsentAt ? t(`الموافقة: ${fmtDate(toISODate(new Date(s.cloudConsentAt)), lang)}`, `Consent: ${fmtDate(toISODate(new Date(s.cloudConsentAt)), lang)}`) : undefined}><Toggle on={s.cloudEnabled} onChange={(v) => void enableCloud(v)} /></Row>
          {s.cloudEnabled && (
            <div className="col" style={{ paddingTop: 10 }}>
              <input className="input" dir="ltr" placeholder="https://your-proxy.example.com" value={s.cloudEndpoint} onChange={(e) => set('cloudEndpoint', e.target.value.trim())} />
              <input className="input" dir="ltr" type="password" placeholder={t('توكن السيرفر الوسيط (مش مفتاح Anthropic)', 'Proxy access token (NOT the Anthropic key)')} value={s.cloudToken} onChange={(e) => set('cloudToken', e.target.value.trim())} />
              <Seg value={s.cloudMode} onChange={(v) => set('cloudMode', v)} options={[['fallback', t('لما مايفهمش بس', 'Only when unsure')], ['always', t('دايماً', 'Always')]]} />
              <button className="btn sm" onClick={async () => { setCloudMsg('…'); try { setCloudMsg('✓ ' + (await testCloud())); } catch (e) { setCloudMsg('✗ ' + (e as Error).message); } }}>{t('اختبر الاتصال', 'Test connection')}</button>
              {cloudMsg && <div className="tiny muted" dir="ltr" style={{ wordBreak: 'break-all' }}>{cloudMsg}</div>}
            </div>
          )}
        </Card>

        <Card title={t('البيانات والنسخ الاحتياطي', 'Data & backup')}>
          <Row title={t('آخر نسخة احتياطية', 'Last backup')} sub={s.lastBackupAt ? fmtDate(toISODate(new Date(s.lastBackupAt)), lang) : t('ولا مرة', 'Never')}>
            <button className="btn sm primary" onClick={() => void exportJSON()}><Icon name="download" size={14} />JSON</button>
          </Row>
          <Row title={t('استرجاع نسخة', 'Restore backup')} sub={t('بيستبدل كل البيانات الحالية', 'Replaces all current data')}>
            <button className="btn sm" onClick={() => fileRef.current?.click()}><Icon name="upload" size={14} />{t('اختار ملف', 'Choose file')}</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importBackup(f); e.target.value = ''; }} />
          </Row>
          <Row title={t('تصدير CSV', 'Export CSV')} sub={t('لفتحه في Excel / Google Sheets', 'For Excel / Google Sheets')} />
          <div className="chips" style={{ paddingBottom: 8 }}>
            {([['transactions', t('المعاملات', 'Transactions')], ['tasks', t('المهام', 'Tasks')], ['sets', t('مجموعات الجيم', 'Workout sets')], ['body', t('الجسم', 'Body')], ['habitLogs', t('العادات', 'Habit logs')], ['goals', t('الأهداف', 'Goals')]] as const).map(([k, l]) => (
              <button key={k} className="chip" onClick={() => void exportCSV(k)}>{l}</button>
            ))}
          </div>
          <Row title={t('تذكير بالنسخ كل', 'Backup reminder every')}>
            <select className="select" style={{ width: 110 }} value={s.backupReminderDays} onChange={(e) => set('backupReminderDays', Number(e.target.value))}>
              {[3, 7, 14, 30].map((n) => <option key={n} value={n}>{n} {t('يوم', 'days')}</option>)}
            </select>
          </Row>
          <Row title={t('تخزين دائم', 'Persistent storage')} sub={persisted ? t('مفعل — المتصفح مش هيمسح بياناتك تلقائياً', 'On — the browser will not evict your data') : t('مش مفعل — ثبّت التطبيق وجرّب تاني', 'Off — install the app and try again')}>
            {!persisted && <button className="btn sm" onClick={async () => setPersisted(!!(await requestPersistence()))}>{t('فعّل', 'Enable')}</button>}
          </Row>
          <Row title={t('المساحة المستخدمة', 'Storage used')}><span className="num dim">{usage}</span></Row>
        </Card>

        <Card title={t('الخصوصية', 'Privacy')}>
          <div className="small dim" style={{ lineHeight: 1.8 }}>
            {t('• كل بياناتك متخزنة على الجهاز ده بس (IndexedDB). مفيش حساب ولا سيرفر.', '• All data is stored only on this device (IndexedDB). No account, no server.')}<br />
            {t('• KD مبيسجلش ولا بيحفظ صوتك.', '• KD never records or stores your audio.')}<br />
            {t('• الذكاء السحابي مقفول افتراضياً ومبيبعتش أي أرقام مالية.', '• Cloud AI is off by default and never sends financial figures.')}
          </div>
        </Card>

        <Card title={t('منطقة الخطر', 'Danger zone')}>
          <button className="btn danger block" onClick={() => void wipe()}><Icon name="trash" size={16} />{t('امسح كل البيانات', 'Erase all data')}</button>
        </Card>
        <div className="tiny muted" style={{ textAlign: 'center' }}>KD v1.0 · {t('محلي بالكامل', 'local-first')}</div>
      </div>
    </div>
  );
}
