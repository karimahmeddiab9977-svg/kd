import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { assistant } from '../engine/assistant';
import { getSettings, setSetting } from '../lib/settings';
import { onDeviceStatus, stt, STT_ERRORS, type OnDeviceStatus } from './stt';
import { loadVoices, pickVoice, speak, stopSpeaking } from './tts';
import { confirmDialog } from '../ui/kit';

export type VoiceState = 'idle' | 'listening' | 'processing' | 'speaking';

interface VoiceCtx {
  state: VoiceState;
  partial: string;
  level: number;
  open: boolean;
  mode: 'on-device' | 'network' | 'none' | 'unknown';
  setOpen: (v: boolean) => void;
  listen: () => Promise<void>;
  stop: () => void;
  cancel: () => void;
  sendText: (t: string) => Promise<void>;
  error: string | null;
}
const Ctx = createContext<VoiceCtx | null>(null);
export const useVoice = () => useContext(Ctx)!;

export function useConversation() {
  return useSyncExternalStore((f) => assistant.subscribe(f), () => assistant.history);
}

export function VoiceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<VoiceState>('idle');
  const [partial, setPartial] = useState('');
  const [level, setLevel] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<VoiceCtx['mode']>('unknown');
  const busy = useRef(false);
  const viaVoice = useRef(false);
  const odCache = useRef<Record<string, OnDeviceStatus>>({});

  useEffect(() => { loadVoices(); }, []);

  const respond = useCallback(async (text: string, fromVoice: boolean) => {
    setState('processing');
    setPartial('');
    try {
      const { reply, tone } = await assistant.handle(text, { source: fromVoice ? 'voice' : 'text' });
      const s = await getSettings();
      if (s.voiceReplies && reply) {
        const lang = s.replyLang === 'ar' ? 'ar-EG' : 'en-US';
        await loadVoices();
        const voice = pickVoice(lang, s.voiceName || undefined);
        // Never let a non-Arabic voice read Arabic text (it comes out as gibberish): reply in text only and say why.
        if (s.replyLang === 'ar' && !(voice && voice.lang.toLowerCase().startsWith('ar'))) {
          setError(s.uiLang === 'ar'
            ? 'مفيش صوت عربي على موبايلك، فـ KD بيرد كتابة بس. عشان يتكلم: إعدادات أندرويد ← تحويل النص إلى كلام ← محرك Google ← تثبيت بيانات الصوت ← العربية.'
            : 'No Arabic voice on this phone, so KD replies in text only. To hear it: Android Settings → Text-to-speech → Google engine → Install voice data → Arabic.');
        } else {
          setState('speaking');
          await speak(reply, { lang, rate: s.speechRate, voiceName: s.voiceName || undefined });
        }
      }
      setState('idle');
      // hands-free follow-up: when KD asked a question after a spoken command, listen again
      if (fromVoice && tone === 'ask') setTimeout(() => { void listenRef.current(); }, 250);
    } catch (e) {
      console.error(e);
      setState('idle');
    }
  }, []);

  const listen = useCallback(async () => {
    if (busy.current) return;
    setError(null);
    setOpen(true);
    stopSpeaking();
    if (!stt.isSupported()) { setMode('none'); setError(lang(STT_ERRORS.unsupported)); return; }
    const s = await getSettings();
    const lang0 = s.speechLang;
    let st = odCache.current[lang0];
    if (!st) { st = await onDeviceStatus(lang0); odCache.current[lang0] = st; }
    const onDevice = s.preferOnDevice && st === 'available';
    if (!onDevice && !s.speechConsentAt) {
      const ar = s.uiLang === 'ar';
      const ok = await confirmDialog({
        title: ar ? 'إذن خدمة التعرف على الصوت' : 'Speech recognition permission',
        body: ar
          ? `التعرف على الكلام على الجهاز نفسه ${st === 'downloadable' ? 'محتاج تنزيل حزمة اللغة (من الإعدادات)' : 'مش متاح للغة دي على موبايلك'}. لو سمحت، Chrome هيبعت صوتك وقت التسجيل بس لخدمة Google للتعرف على الكلام عشان يحوله لنص. KD نفسه مش بيسجل ولا بيرفع أي تسجيلات، وبياناتك بتفضل على جهازك. تقدر دايماً تكتب بدل ما تتكلم.`
          : `On-device recognition ${st === 'downloadable' ? 'needs the language pack (Settings)' : 'is not available for this language on your device'}. If you allow it, Chrome sends your voice — only while recording — to Google's speech service to convert it to text. KD itself never stores or uploads recordings; your data stays on the device. You can always type instead.`,
        okText: ar ? 'اسمح' : 'Allow', cancelText: ar ? 'هكتب بدلها' : "I'll type",
      });
      if (!ok) { setMode('none'); return; }
      await setSetting('speechConsentAt', Date.now());
    }
    setMode(onDevice ? 'on-device' : 'network');
    busy.current = true;
    viaVoice.current = true;
    setPartial('');
    setState('listening');
    let got = false;
    stt.start({ lang: lang0, onDevice }, {
      onPartial: (t) => setPartial(t),
      onActivity: (l) => setLevel(l),
      onFinal: (t) => { got = true; busy.current = false; void respond(t, true); },
      onError: (code) => {
        if (code === 'no-speech' || code === 'aborted') return;
        setError(lang(STT_ERRORS[code] ?? { ar: `خطأ في التعرف على الصوت (${code})`, en: `Speech error (${code})` }));
        if ((code === 'language-not-supported') && onDevice) odCache.current[lang0] = 'unavailable';
      },
      onEnd: () => { busy.current = false; setLevel(0); if (!got) setState((x) => (x === 'listening' ? 'idle' : x)); },
    });
    function lang(b: { ar: string; en: string }) { return s.uiLang === 'ar' ? b.ar : b.en; }
  }, [respond]);
  const listenRef = useRef(listen);
  listenRef.current = listen;

  const stop = useCallback(() => { stt.stop(); }, []);
  const cancel = useCallback(() => { stt.abort(); busy.current = false; stopSpeaking(); setPartial(''); setLevel(0); setState('idle'); }, []);
  const sendText = useCallback(async (t: string) => { viaVoice.current = false; await respond(t, false); }, [respond]);

  return <Ctx.Provider value={{ state, partial, level, open, setOpen, listen, stop, cancel, sendText, error, mode }}>{children}</Ctx.Provider>;
}
