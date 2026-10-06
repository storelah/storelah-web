/**
 * Free text-to-speech for AGENT_TTS=browser: the agent publishes no audio, only its lines as `lk.transcription` text,
 * and this reads them aloud with the Web Speech API (speechSynthesis).
 *
 * - Streaming: an LLM reply arrives as deltas; each complete sentence is queued as soon as it is complete, so the first
 *   sentence plays while the rest is still being generated. The tail is queued when the segment's stream closes.
 * - Language: per sentence, Malay when it reads as Malay (a small word list), else English; a sentence with no signal
 *   keeps the segment's previous language. Each language has its own voice, "auto" or picked by the person.
 * - Latency: per utterance, from the moment its text was ready (or the previous utterance ended, if it had to wait) to
 *   the utterance's `start` event.
 *
 * Not React: useVoiceRoom owns one instance and mirrors its state through the callbacks.
 */

export type SpeechLang = "en" | "ms";
export type VoiceOption = { uri: string; name: string; lang: string; local: boolean };
export type VoiceChoice = Record<SpeechLang, string | null>;
export type BrowserSpeechSettings = { voices: VoiceChoice; echoGuard: boolean };
export type SpeechSample = { id: number; text: string; lang: SpeechLang; voice: string; latencyMs: number | null; error?: string };

const STORAGE_KEY = "voice.browserSpeech";
const DEFAULT_SETTINGS: BrowserSpeechSettings = { voices: { en: null, ms: null }, echoGuard: true };

/** Common Malay words that do not appear in English sentences; "ringgit" and app names are left out on purpose. */
const MALAY_WORDS = new Set(
  "saya aku awak anda kamu dia kami kita mereka yang dan untuk dengan dalam ke dari pada ini itu sudah dah belum tidak tak bukan ada tiada boleh nak mahu hendak akan sedang telah berapa apa siapa mana bila kenapa bagaimana macam mana hari minggu bulan tahun semalam esok pagi petang malam baik terima kasih sama tolong simpan disimpan dimasukkan rekod jadual makan minum beli belanja duit harga jumlah lagi juga sahaja saja atau tetapi tapi kalau jika sebab kerana sini situ sana".split(
    " ",
  ),
);

export function guessLang(text: string): SpeechLang | null {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return null;
  const hits = words.filter((w) => MALAY_WORDS.has(w)).length;
  if (hits === 0) return words.length >= 3 ? "en" : null;
  return hits >= 2 || hits / words.length >= 0.25 ? "ms" : "en";
}

/** Complete sentences at the front of `buffer` (end punctuation followed by whitespace, or a newline) and the rest. */
export function splitSentences(buffer: string): { done: string[]; rest: string } {
  const done: string[] = [];
  const re = /[.!?…]+["')\]]*\s+|\n+/g;
  let start = 0;
  for (let m = re.exec(buffer); m; m = re.exec(buffer)) {
    const end = m.index + m[0].length;
    const sentence = buffer.slice(start, end).trim();
    if (sentence) done.push(sentence);
    start = end;
  }
  return { done, rest: buffer.slice(start) };
}

/** macOS novelty and Eloquence voices: listed as en-US, but not what anyone wants reading their entries back. */
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy)\b/i;
const ELOQUENCE = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;

function langOf(v: { lang: string }): string {
  return v.lang.replace("_", "-").toLowerCase();
}

export function voicesFor(all: VoiceOption[], lang: SpeechLang): VoiceOption[] {
  return all.filter((v) => langOf(v).startsWith(lang) && !NOVELTY.test(v.name));
}

/** Higher is better: enhanced/premium local voices, then Google's network voices, then any other local voice. */
function score(v: VoiceOption, lang: SpeechLang, preferredRegion: string | null): number {
  let s = 0;
  if (/premium|enhanced|neural|natural|siri/i.test(v.name)) s += 4;
  if (/google/i.test(v.name)) s += 2;
  if (v.local) s += 1;
  if (ELOQUENCE.test(v.name)) s -= 3;
  const l = langOf(v);
  if (lang === "ms" && l === "ms-my") s += 1;
  if (preferredRegion && l.endsWith(`-${preferredRegion}`)) s += 1;
  return s;
}

export function pickVoice(all: VoiceOption[], lang: SpeechLang, chosen: string | null): VoiceOption | null {
  const options = voicesFor(all, lang);
  if (chosen) {
    const v = options.find((o) => o.uri === chosen);
    if (v) return v;
  }
  const region = typeof navigator !== "undefined" ? (navigator.language.split("-")[1]?.toLowerCase() ?? null) : null;
  return options.slice().sort((a, b) => score(b, lang, region) - score(a, lang, region))[0] ?? null;
}

export function loadSettings(): BrowserSpeechSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw) as Partial<BrowserSpeechSettings>;
    return { voices: { en: s.voices?.en ?? null, ms: s.voices?.ms ?? null }, echoGuard: s.echoGuard ?? true };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: BrowserSpeechSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {}
}

type Callbacks = {
  speaking: (on: boolean) => void;
  sample: (s: SpeechSample) => void;
  voices: (list: VoiceOption[]) => void;
};

type Segment = { buf: string; lang: SpeechLang };

export class BrowserSpeaker {
  settings: BrowserSpeechSettings = DEFAULT_SETTINGS;
  #voices: VoiceOption[] = [];
  #raw = new Map<string, SpeechSynthesisVoice>();
  #segments = new Map<string, Segment>();
  /** Segments cut off by a barge-in: their remaining deltas are dropped. */
  #cancelled = new Set<string>();
  /** Utterances in flight; also keeps them referenced (Chrome drops `end` events of garbage-collected utterances). */
  #live = new Set<SpeechSynthesisUtterance>();
  #lastEndAt = 0;
  #seq = 0;
  #started = false;

  constructor(private readonly on: Callbacks) {}

  static supported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  }

  /** Loads settings and the voice list (Chrome fills it asynchronously, hence `voiceschanged`). Idempotent. */
  init(): void {
    if (this.#started || !BrowserSpeaker.supported()) return;
    this.#started = true;
    this.settings = loadSettings();
    const read = () => {
      const list = window.speechSynthesis.getVoices();
      this.#raw = new Map(list.map((v) => [v.voiceURI, v]));
      this.#voices = list.map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService }));
      this.on.voices(this.#voices);
    };
    read();
    window.speechSynthesis.addEventListener("voiceschanged", read);
  }

  get voices(): VoiceOption[] {
    return this.#voices;
  }

  setVoice(lang: SpeechLang, uri: string | null): void {
    this.settings = { ...this.settings, voices: { ...this.settings.voices, [lang]: uri } };
    saveSettings(this.settings);
  }

  setEchoGuard(on: boolean): void {
    this.settings = { ...this.settings, echoGuard: on };
    saveSettings(this.settings);
  }

  /**
   * Must run synchronously inside a click: Safari (macOS and iOS) only lets a page speak after it has spoken from a
   * user gesture once. A silent empty utterance unlocks it for the rest of the page's life.
   */
  prime(): void {
    if (!BrowserSpeaker.supported()) return;
    this.init();
    const u = new SpeechSynthesisUtterance("");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  }

  /** A delta of the agent segment `id`; complete sentences are spoken at once. */
  feed(id: string, chunk: string): void {
    if (this.#cancelled.has(id)) return;
    const seg = this.#segments.get(id) ?? { buf: "", lang: "en" as SpeechLang };
    this.#segments.set(id, seg);
    seg.buf += chunk;
    const { done, rest } = splitSentences(seg.buf);
    seg.buf = rest;
    for (const s of done) this.#speak(seg, s);
  }

  /** The segment's stream closed: speak what is left. */
  end(id: string): void {
    const seg = this.#segments.get(id);
    this.#segments.delete(id);
    if (this.#cancelled.delete(id) || !seg) return;
    const rest = seg.buf.trim();
    if (rest) this.#speak(seg, rest);
  }

  /** Barge-in or teardown: stop speaking, drop the queue and whatever the open segments still send. */
  cancel(): void {
    if (!BrowserSpeaker.supported()) return;
    for (const id of this.#segments.keys()) this.#cancelled.add(id);
    this.#segments.clear();
    const wasSpeaking = this.#live.size > 0;
    this.#live.clear();
    window.speechSynthesis.cancel();
    if (wasSpeaking) this.on.speaking(false);
  }

  get speaking(): boolean {
    return this.#live.size > 0;
  }

  #speak(seg: Segment, text: string): void {
    if (!BrowserSpeaker.supported()) return;
    seg.lang = guessLang(text) ?? seg.lang;
    const lang = seg.lang;
    const voice = pickVoice(this.#voices, lang, this.settings.voices[lang]);
    const u = new SpeechSynthesisUtterance(text);
    const raw = voice ? this.#raw.get(voice.uri) : undefined;
    if (raw) u.voice = raw;
    u.lang = raw?.lang ?? (lang === "ms" ? "ms-MY" : "en-US");
    const readyAt = performance.now();
    const id = ++this.#seq;
    const sample: SpeechSample = { id, text, lang, voice: raw?.name ?? "default", latencyMs: null };
    u.onstart = () => {
      sample.latencyMs = Math.round(performance.now() - Math.max(readyAt, this.#lastEndAt));
      console.debug(`[speech] start #${id} ${sample.latencyMs}ms ${lang} "${sample.voice}": ${text}`);
      this.on.sample({ ...sample });
    };
    const finish = (error?: string) => {
      this.#lastEndAt = performance.now();
      if (!this.#live.delete(u)) return;
      if (error) this.on.sample({ ...sample, error });
      if (this.#live.size === 0) this.on.speaking(false);
    };
    u.onend = () => {
      console.debug(`[speech] end #${id}`);
      finish();
    };
    u.onerror = (e) => {
      // "interrupted" / "canceled" are our own cancel(); anything else is worth showing.
      const quiet = e.error === "interrupted" || e.error === "canceled";
      if (!quiet) console.warn(`[speech] error #${id}: ${e.error}`);
      finish(quiet ? undefined : e.error);
    };
    const first = this.#live.size === 0;
    this.#live.add(u);
    if (first) this.on.speaking(true);
    // A queue left paused (Chrome after a tab switch) never starts the next utterance.
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(u);
  }
}
