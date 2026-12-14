// Speech-to-text adapter. The app talks to the STTEngine interface, so other engines
// (e.g. a native wrapper or a self-hosted Whisper endpoint) can be added without touching the UI.
//
// Current engine: the browser Web Speech API.
//  • Chrome 139+ can run recognition ON-DEVICE (processLocally) when the language pack is installed.
//  • Otherwise Chrome sends the audio to Google's speech service. KD only uses that mode after you
//    explicitly allow it (Settings → Voice), and tells you which mode is active.

export type STTError = 'not-allowed' | 'no-speech' | 'audio-capture' | 'network' | 'aborted' | 'language-not-supported' | 'service-not-allowed' | 'unsupported' | 'on-device-unavailable' | string;

export interface STTCallbacks {
  onStart?: () => void;
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onActivity?: (level: number) => void; // 0..1 — derived from recognition events, not a mic meter
  onError: (code: STTError) => void;
  onEnd: () => void;
}
export interface STTOptions { lang: string; onDevice: boolean }

export interface STTEngine {
  readonly id: string;
  isSupported(): boolean;
  start(opts: STTOptions, cb: STTCallbacks): void;
  stop(): void;   // finish and deliver what was heard
  abort(): void;  // discard
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const SR: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;

export type OnDeviceStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unknown';

/** Chrome 139+: ask whether on-device recognition exists for this language. */
export async function onDeviceStatus(lang: string): Promise<OnDeviceStatus> {
  if (!SR || typeof SR.available !== 'function') return 'unknown';
  try { return (await SR.available({ langs: [lang], processLocally: true })) as OnDeviceStatus; } catch { return 'unknown'; }
}
export async function installOnDevice(lang: string): Promise<boolean> {
  if (!SR || typeof SR.install !== 'function') return false;
  try { return !!(await SR.install({ langs: [lang], processLocally: true })); } catch { return false; }
}

export class WebSpeechSTT implements STTEngine {
  readonly id = 'webspeech';
  private rec: any = null;
  private finalText = '';
  private delivered = false;

  isSupported() { return !!SR; }

  start(opts: STTOptions, cb: STTCallbacks) {
    if (!SR) { cb.onError('unsupported'); cb.onEnd(); return; }
    this.abort();
    const rec = new SR();
    this.rec = rec;
    this.finalText = '';
    this.delivered = false;
    rec.lang = opts.lang;
    rec.interimResults = true;
    rec.continuous = false; // push-to-talk; Android Chrome is unreliable in continuous mode
    rec.maxAlternatives = 1;
    if (opts.onDevice && 'processLocally' in rec) rec.processLocally = true;

    rec.onstart = () => cb.onStart?.();
    rec.onsoundstart = () => cb.onActivity?.(0.4);
    rec.onspeechstart = () => cb.onActivity?.(0.8);
    rec.onspeechend = () => cb.onActivity?.(0.1);
    rec.onresult = (e: any) => {
      let interim = '';
      let fin = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) fin += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      if (fin.trim()) this.finalText = fin.trim();
      cb.onActivity?.(0.6 + Math.random() * 0.4);
      cb.onPartial?.((this.finalText + ' ' + interim).trim());
    };
    rec.onerror = (e: any) => {
      if (e.error === 'aborted') return;
      cb.onError(e.error);
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.rec = null;
      if (!this.delivered && this.finalText) { this.delivered = true; cb.onFinal(this.finalText); }
      cb.onEnd();
    };
    try { rec.start(); } catch (err) { cb.onError(String(err)); cb.onEnd(); }
  }

  stop() { try { this.rec?.stop(); } catch { /* noop */ } }
  abort() {
    const r = this.rec;
    this.rec = null;
    this.delivered = true;
    try { r?.abort(); } catch { /* noop */ }
  }
}

export const stt: STTEngine = new WebSpeechSTT();

export const STT_ERRORS: Record<string, { ar: string; en: string }> = {
  'not-allowed': { ar: 'إذن الميكروفون مرفوض. افتح إعدادات الموقع في Chrome واسمح بالميكروفون.', en: 'Microphone permission denied. Allow it in Chrome site settings.' },
  'service-not-allowed': { ar: 'خدمة التعرف على الصوت مش متاحة في المتصفح ده.', en: 'Speech service is not allowed in this browser.' },
  'no-speech': { ar: 'مسمعتش حاجة. جرب تاني.', en: "I didn't hear anything. Try again." },
  'audio-capture': { ar: 'مش قادر أوصل للميكروفون.', en: "Can't access the microphone." },
  'network': { ar: 'التعرف على الصوت محتاج نت في الوضع ده. اكتب بدل ما تتكلم، أو نزّل اللغة على الجهاز.', en: 'Speech recognition needs a connection in this mode. Type instead, or install the on-device language.' },
  'language-not-supported': { ar: 'اللغة دي مش متاحة للتعرف على الصوت على الجهاز ده.', en: 'This language is not supported for recognition on this device.' },
  'unsupported': { ar: 'المتصفح ده مبيدعمش التعرف على الصوت. استخدم Chrome على أندرويد، أو اكتب.', en: "This browser doesn't support speech recognition. Use Chrome on Android, or type." },
};
