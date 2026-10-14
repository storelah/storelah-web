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

import {
  DEFAULT_SPEECH_SETTINGS as DEFAULT_SETTINGS,
  guessLang,
  pickVoice as pickVoiceIn,
  readSpeechSettings,
  regionOf,
  splitSentences,
  type BrowserSpeechSettings,
  type SpeechLang,
  type SpeechSample,
  type VoiceOption,
} from "@storelah/shared/capture/speech";

// The pure half (types, language guess, sentence splitting, voice ranking) lives in the shared package; the panel and
// useVoiceRoom import it from here.
export { guessLang, splitSentences, voicesFor } from "@storelah/shared/capture/speech";
export type { BrowserSpeechSettings, SpeechLang, SpeechSample, VoiceChoice, VoiceOption } from "@storelah/shared/capture/speech";

const STORAGE_KEY = "voice.browserSpeech";

/** The voice for `lang`, preferring the browser locale's region on a tie. */
export function pickVoice(all: VoiceOption[], lang: SpeechLang, chosen: string | null): VoiceOption | null {
  return pickVoiceIn(all, lang, chosen, typeof navigator !== "undefined" ? regionOf(navigator.language) : null);
}

export function loadSettings(): BrowserSpeechSettings {
  try {
    return readSpeechSettings(window.localStorage.getItem(STORAGE_KEY));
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
