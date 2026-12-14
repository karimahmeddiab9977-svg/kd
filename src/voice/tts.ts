// Text-to-speech adapter over the Web Speech synthesis API (voices are provided by the OS,
// e.g. Google TTS on Android — install "Arabic (Egypt)" voice data there for the best result).

export interface TTSOptions { lang: string; rate: number; voiceName?: string }

let voicesCache: SpeechSynthesisVoice[] = [];
export function ttsSupported() { return typeof window !== 'undefined' && 'speechSynthesis' in window; }

export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!ttsSupported()) return Promise.resolve([]);
  const v = speechSynthesis.getVoices();
  if (v.length) { voicesCache = v; return Promise.resolve(v); }
  return new Promise((res) => {
    const done = () => { voicesCache = speechSynthesis.getVoices(); res(voicesCache); };
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

export function pickVoice(lang: string, name?: string): SpeechSynthesisVoice | null {
  const vs = voicesCache.length ? voicesCache : (ttsSupported() ? speechSynthesis.getVoices() : []);
  if (name) { const v = vs.find((x) => x.name === name); if (v) return v; }
  const base = lang.split('-')[0];
  return vs.find((v) => v.lang.replace('_', '-') === lang) ?? vs.find((v) => v.lang.startsWith(base)) ?? null;
}

const clean = (t: string) => t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}«»]/gu, '').replace(/\s+/g, ' ').trim();

export function speak(text: string, o: TTSOptions): Promise<void> {
  if (!ttsSupported() || !text.trim()) return Promise.resolve();
  speechSynthesis.cancel();
  // Chrome cuts very long utterances; speak sentence by sentence.
  const parts = clean(text).split(/(?<=[.!؟?،:])\s+/).filter(Boolean);
  const voice = pickVoice(o.lang, o.voiceName);
  return new Promise((resolve) => {
    let i = 0;
    const next = () => {
      if (i >= parts.length) return resolve();
      const u = new SpeechSynthesisUtterance(parts[i++]);
      u.lang = voice?.lang ?? o.lang;
      if (voice) u.voice = voice;
      u.rate = o.rate;
      u.onend = next;
      u.onerror = () => resolve();
      speechSynthesis.speak(u);
    };
    next();
  });
}
export function stopSpeaking() { if (ttsSupported()) speechSynthesis.cancel(); }
