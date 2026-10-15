// The phone's voice for the agent when it publishes no audio (AGENT_TTS=browser, the web's browser-speech.ts): the
// agent's `lk.transcription` text is read aloud with expo-speech. Streaming, language and voice choice come from the
// shared pure half (@storelah/shared/capture/speech): each complete sentence is queued as soon as it is complete, per
// sentence Malay or English, each language with its own voice ("automatic" or the person's pick, kept in kv).
//
// Not React: useVoiceRoom owns one instance and mirrors its state through the callbacks. `speaking` drives the echo
// guard there (the published mic is muted while this speaks).
import * as Speech from "expo-speech";

import {
  DEFAULT_SPEECH_SETTINGS,
  guessLang,
  pickVoice,
  readSpeechSettings,
  regionOf,
  splitSentences,
  type BrowserSpeechSettings,
  type SpeechLang,
  type SpeechSample,
  type VoiceOption,
} from "@storelah/shared/capture/speech";

import { kv } from "@/lib/kv";

type Callbacks = {
  speaking: (on: boolean) => void;
  sample: (s: SpeechSample) => void;
  voices: (list: VoiceOption[]) => void;
};

type Segment = { buf: string; lang: SpeechLang };

/** The settings kept on this device; anything missing or unreadable falls back to the defaults (echo guard on). */
export function loadSpeechSettings(): BrowserSpeechSettings {
  try {
    const stored = kv.get("storelah:voiceSpeech");
    return stored ? readSpeechSettings(JSON.stringify(stored)) : DEFAULT_SPEECH_SETTINGS;
  } catch {
    return DEFAULT_SPEECH_SETTINGS;
  }
}

function saveSpeechSettings(s: BrowserSpeechSettings) {
  try {
    kv.set("storelah:voiceSpeech", s);
  } catch {}
}

/** A device voice as the shared ranking reads it; "Enhanced" goes into the name, where the ranking looks for it. */
export function toVoiceOption(v: Speech.Voice): VoiceOption {
  const enhanced = v.quality === Speech.VoiceQuality.Enhanced && !/enhanced|premium/i.test(v.name);
  return { uri: v.identifier, name: enhanced ? `${v.name} (Enhanced)` : v.name, lang: v.language, local: true };
}

const now = () => Date.now();

/**
 * The phone's region ("my" on an en-MY phone), or null when its locale names none. Voices from it win a tie, both
 * when NativeSpeaker picks the voice to speak with and in the picker's "Automatic" row, so the two always agree.
 */
export const DEVICE_REGION = regionOf(Intl.DateTimeFormat().resolvedOptions().locale);

export class NativeSpeaker {
  settings: BrowserSpeechSettings = DEFAULT_SPEECH_SETTINGS;
  #voices: VoiceOption[] = [];
  #segments = new Map<string, Segment>();
  /** Segments cut off by a barge-in: their remaining deltas are dropped. */
  #cancelled = new Set<string>();
  /** Utterances queued or playing, by sample id. */
  #live = new Set<number>();
  #lastEndAt = 0;
  #seq = 0;
  #started = false;

  constructor(
    private readonly on: Callbacks,
    private readonly region: string | null = DEVICE_REGION,
  ) {}

  /** Loads the settings and the device's voices. Idempotent. */
  init(): void {
    if (this.#started) return;
    this.#started = true;
    this.settings = loadSpeechSettings();
    Speech.getAvailableVoicesAsync()
      .then((list) => {
        this.#voices = list.map(toVoiceOption);
        this.on.voices(this.#voices);
      })
      .catch(() => {});
  }

  get voices(): VoiceOption[] {
    return this.#voices;
  }

  get speaking(): boolean {
    return this.#live.size > 0;
  }

  setVoice(lang: SpeechLang, uri: string | null): void {
    this.settings = { ...this.settings, voices: { ...this.settings.voices, [lang]: uri } };
    saveSpeechSettings(this.settings);
  }

  setEchoGuard(on: boolean): void {
    this.settings = { ...this.settings, echoGuard: on };
    saveSpeechSettings(this.settings);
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
    for (const id of this.#segments.keys()) this.#cancelled.add(id);
    this.#segments.clear();
    const wasSpeaking = this.#live.size > 0;
    this.#live.clear();
    void Speech.stop().catch(() => {});
    if (wasSpeaking) this.on.speaking(false);
  }

  #speak(seg: Segment, text: string): void {
    seg.lang = guessLang(text) ?? seg.lang;
    const lang = seg.lang;
    const voice = pickVoice(this.#voices, lang, this.settings.voices[lang], this.region);
    const readyAt = now();
    const id = ++this.#seq;
    const sample: SpeechSample = { id, text, lang, voice: voice?.name ?? "default", latencyMs: null };
    const finish = (error?: string) => {
      this.#lastEndAt = now();
      if (!this.#live.delete(id)) return;
      if (error) this.on.sample({ ...sample, error });
      if (this.#live.size === 0) this.on.speaking(false);
    };
    const first = this.#live.size === 0;
    this.#live.add(id);
    if (first) this.on.speaking(true);
    Speech.speak(text, {
      language: voice?.lang ?? (lang === "ms" ? "ms-MY" : "en-US"),
      ...(voice ? { voice: voice.uri } : {}),
      onStart: () => {
        sample.latencyMs = Math.max(0, now() - Math.max(readyAt, this.#lastEndAt));
        this.on.sample({ ...sample });
      },
      onDone: () => finish(),
      onStopped: () => finish(),
      onError: (e: Error) => finish(e.message),
    });
  }
}
