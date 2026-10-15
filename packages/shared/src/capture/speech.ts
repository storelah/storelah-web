/**
 * The pure half of the voice agent's free text-to-speech (AGENT_TTS=browser): sentence splitting, a per-sentence
 * language guess (Malay or English) and voice ranking. No Web Speech API here: the web's BrowserSpeaker
 * (src/components/voice/browser-speech.ts) and the Expo app's speaker each map their platform's voices to VoiceOption
 * and do the speaking.
 */

export type SpeechLang = "en" | "ms";
/** A voice as the platform lists it: `uri` identifies it (voiceURI on the web), `local` when it runs on the device. */
export type VoiceOption = { uri: string; name: string; lang: string; local: boolean };
export type VoiceChoice = Record<SpeechLang, string | null>;
export type BrowserSpeechSettings = { voices: VoiceChoice; echoGuard: boolean };
export type SpeechSample = {
  id: number;
  text: string;
  lang: SpeechLang;
  voice: string;
  latencyMs: number | null;
  error?: string;
};

export const DEFAULT_SPEECH_SETTINGS: BrowserSpeechSettings = { voices: { en: null, ms: null }, echoGuard: true };

/**
 * The middle of the measured start latencies (text ready → speech started; the upper middle of an even count), or
 * null before any line has started.
 */
export function medianLatency(samples: SpeechSample[]): number | null {
  const latencies = samples
    .map((s) => s.latencyMs)
    .filter((n): n is number => n != null)
    .sort((a, b) => a - b);
  return latencies.length ? latencies[Math.floor(latencies.length / 2)] : null;
}

/** Stored settings (JSON) read back; anything missing or unreadable falls back to the defaults. */
export function readSpeechSettings(raw: string | null | undefined): BrowserSpeechSettings {
  if (!raw) return DEFAULT_SPEECH_SETTINGS;
  try {
    const s = JSON.parse(raw) as Partial<BrowserSpeechSettings>;
    return { voices: { en: s.voices?.en ?? null, ms: s.voices?.ms ?? null }, echoGuard: s.echoGuard ?? true };
  } catch {
    return DEFAULT_SPEECH_SETTINGS;
  }
}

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
const NOVELTY =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy)\b/i;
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

/** The region of a locale ("en-MY" → "my"), to prefer voices from it; null when it names none. */
export const regionOf = (locale: string | null | undefined) => locale?.split("-")[1]?.toLowerCase() ?? null;

/**
 * The voice for `lang`: the chosen one when it is still offered, else the best ranked. `region` (lower case, e.g.
 * "my", from the device's locale) breaks ties toward voices from it.
 */
export function pickVoice(
  all: VoiceOption[],
  lang: SpeechLang,
  chosen: string | null,
  region: string | null = null,
): VoiceOption | null {
  const options = voicesFor(all, lang);
  if (chosen) {
    const v = options.find((o) => o.uri === chosen);
    if (v) return v;
  }
  return options.slice().sort((a, b) => score(b, lang, region) - score(a, lang, region))[0] ?? null;
}
