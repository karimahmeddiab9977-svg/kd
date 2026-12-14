import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { Logo } from '../ui/Logo';
import { useT } from '../ui/hooks';
import { useConversation, useVoice, type VoiceState } from './VoiceProvider';
import { assistant } from '../engine/assistant';

// Ribbon waveform (brand "acoustic system"): idle = flat line, listening = burgundy, processing = olive/taupe,
// responding = taupe + burgundy. Driven by recognition activity — the Web Speech API exposes no audio levels.
const RIBBONS = [
  { f: 2.6, s: 4.2, ph: 0, a: 1, d: 1.1 },
  { f: 3.4, s: -3.1, ph: 1.7, a: 0.8, d: 0.7 },
  { f: 1.8, s: 2.3, ph: 3.1, a: 0.62, d: 1.6 },
];
export function Waveform({ state, level }: { state: VoiceState; level: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const lvl = useRef(level);
  lvl.current = level;
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const paths = Array.from(svg.querySelectorAll('path'));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const W = 320, mid = 40, N = 72;
    let amp = 0, raf = 0;
    const t0 = performance.now();
    const draw = (now: number) => {
      const t = reduce ? 0.6 : (now - t0) / 1000;
      const target = state === 'listening' ? 0.3 + Math.min(1, lvl.current) * 0.7
        : state === 'speaking' ? 0.75 + 0.15 * Math.sin(t * 2.6)
        : state === 'processing' ? 0.32 + 0.12 * Math.sin(t * 1.8) : 0;
      amp = reduce ? target : amp + (target - amp) * 0.1;
      paths.forEach((p, k) => {
        const r = RIBBONS[k];
        const top: string[] = [], bot: string[] = [];
        for (let i = 0; i <= N; i++) {
          const u = (i / N) * 2 - 1;
          const env = Math.exp(-u * u * 3.4) * amp * 34 * r.a;
          const x = ((i / N) * W).toFixed(1);
          top.push(`${x},${(mid + Math.sin(u * r.f * Math.PI + t * r.s + r.ph) * env).toFixed(1)}`);
          bot.push(`${x},${(mid + Math.sin(u * r.f * Math.PI + t * r.s + r.ph + r.d) * env * 0.55).toFixed(1)}`);
        }
        p.setAttribute('d', `M${top.join('L')}L${bot.reverse().join('L')}Z`);
      });
      if (!reduce && (state !== 'idle' || amp > 0.002)) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [state]);
  return (
    <svg ref={ref} className={`wave ${state}`} viewBox="0 0 320 80" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="40" x2="320" y2="40" className="wave-base" />
      {RIBBONS.map((_, i) => <path key={i} className={`rb rb${i}`} />)}
    </svg>
  );
}

export function AssistantSheet() {
  const v = useVoice();
  const { t } = useT();
  const history = useConversation();
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [history.length, v.partial]);
  if (!v.open) return null;

  const label = { idle: t('جاهز', 'Ready'), listening: t('بسمعك…', 'Listening…'), processing: t('بفكر…', 'Thinking…'), speaking: t('بتكلم…', 'Speaking…') }[v.state];
  const close = () => { v.cancel(); v.setOpen(false); };
  const submit = async () => { const x = text.trim(); if (!x) return; setText(''); await v.sendText(x); };

  return (
    <div className="assistant" role="dialog" aria-label="KD assistant">
      <div className="assistant-h">
        <button className="icon-btn" onClick={close} aria-label={t('قفل', 'Close')}><Icon name="close" /></button>
        <Logo height={20} />
        <button className="icon-btn" onClick={() => assistant.clearHistory()} aria-label={t('مسح المحادثة', 'Clear conversation')} title={t('مسح المحادثة', 'Clear conversation')}><Icon name="trash" size={19} /></button>
      </div>
      <div className="convo">
        {history.length === 0 && (
          <div className="empty" style={{ marginTop: '12vh' }}>
            <div className="glyph">“</div>
            <div className="dim">{t('قول أي حاجة… مثلاً:', 'Say anything… for example:')}</div>
            <div className="col small muted" style={{ gap: 4 }}>
              <span>«صرفت 350 جنيه بنزين و200 غدا»</span>
              <span>«ضيف مهمة أكلم أحمد بكرة»</span>
              <span>«بدأت تمرين البنش»</span>
              <span>«صرفت كام الشهر ده؟»</span>
            </div>
          </div>
        )}
        {history.map((m) => (
          <div key={m.id} className={`bubble ${m.role} ${m.tone ?? ''}`} dir="auto">
            {m.text}
            {m.via === 'cloud' && <div className="via">☁ {t('اتفهمت بالذكاء الاصطناعي السحابي', 'understood via cloud AI')}</div>}
          </div>
        ))}
        {v.state === 'listening' && v.partial && <div className="bubble user" style={{ opacity: 0.6 }} dir="auto">{v.partial}</div>}
        <div ref={endRef} />
      </div>
      <div className="voice-dock">
        {v.error && <div className="small bad" style={{ textAlign: 'center' }}>{v.error}</div>}
        <div className="state-label"><span className={`state-dot ${v.state}`} />{label}
          {v.mode === 'on-device' && <span className="tag">{t('على الجهاز', 'on-device')}</span>}
          {v.mode === 'network' && v.state === 'listening' && <span className="tag">{t('خدمة صوت Google', 'Google speech')}</span>}
        </div>
        <Waveform state={v.state} level={v.level} />
        {typing ? (
          <form className="textbar" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <button type="button" className="icon-btn filled" onClick={() => setTyping(false)} aria-label={t('ميكروفون', 'Microphone')}><Icon name="mic" size={20} /></button>
            <input className="input grow" autoFocus dir="auto" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('اكتب لـ KD…', 'Type to KD…')} enterKeyHint="send" />
            <button className="fab-add" type="submit" aria-label={t('ابعت', 'Send')} disabled={v.state === 'processing'}><Icon name="send" size={19} /></button>
          </form>
        ) : (
          <div className="dock-row">
            <button className="icon-btn filled" onClick={v.cancel} aria-label={t('إلغاء', 'Cancel')} disabled={v.state === 'idle'} style={{ opacity: v.state === 'idle' ? 0.35 : 1 }}><Icon name="close" size={20} /></button>
            {v.state === 'listening' ? (
              <button className="mic-sm listening" onClick={v.stop} aria-label={t('وقف التسجيل', 'Stop recording')}><Icon name="stop" size={26} /></button>
            ) : v.state === 'processing' ? (
              <button className="mic-sm" disabled aria-label={t('بفكر', 'Processing')}><span className="spinner" style={{ borderTopColor: 'var(--on-ink)' }} /></button>
            ) : (
              <button className="mic-sm" onClick={() => void v.listen()} aria-label={t('اتكلم', 'Speak')}><Icon name="mic" size={28} /></button>
            )}
            <button className="icon-btn filled" onClick={() => { v.cancel(); setTyping(true); }} aria-label={t('اكتب', 'Type')}><Icon name="keyboard" size={20} /></button>
          </div>
        )}
      </div>
    </div>
  );
}
