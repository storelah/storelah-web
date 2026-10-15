/**
 * The pure half of the voice agent's speech (packages/shared/src/capture/speech.ts): language guess, sentence splitting,
 * voice filtering and ranking, stored settings read back, and the start latency the voice panels show.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SPEECH_SETTINGS,
  guessLang,
  medianLatency,
  pickVoice,
  readSpeechSettings,
  regionOf,
  splitSentences,
  voicesFor,
  type SpeechSample,
  type VoiceOption,
} from "../src/capture/speech";

test("speech: Malay when it reads as Malay, English with enough words, else no signal", () => {
  assert.equal(guessLang("Saya sudah simpan rekod itu."), "ms");
  assert.equal(guessLang("I saved it to your expenses."), "en");
  assert.equal(guessLang("RM5"), null);
  assert.equal(guessLang("okay"), null);
});

test("speech: complete sentences come out, the tail waits", () => {
  assert.deepEqual(splitSentences("Saved it. How much was"), { done: ["Saved it."], rest: "How much was" });
  assert.deepEqual(splitSentences('He said "done!" Then\nnext'), { done: ['He said "done!"', "Then"], rest: "next" });
  assert.deepEqual(splitSentences("No end"), { done: [], rest: "No end" });
});

const v = (name: string, lang: string, local = true): VoiceOption => ({ uri: name, name, lang, local });
const voices = [
  v("Albert", "en-US"),
  v("Samantha", "en-US"),
  v("Karen (Enhanced)", "en-AU"),
  v("Google US English", "en-US", false),
  v("Eddy", "en-GB"),
  v("Amira", "ms_MY"),
  v("Moira", "en-MY"),
];

test("speech: voices for a language skip the novelty voices and read ms_MY as ms-MY", () => {
  assert.deepEqual(
    voicesFor(voices, "en").map((o) => o.name),
    ["Samantha", "Karen (Enhanced)", "Google US English", "Eddy", "Moira"],
  );
  assert.deepEqual(
    voicesFor(voices, "ms").map((o) => o.name),
    ["Amira"],
  );
});

test("speech: the chosen voice when still offered, else the best ranked, region breaking ties", () => {
  assert.equal(pickVoice(voices, "en", "Samantha")?.name, "Samantha");
  assert.equal(pickVoice(voices, "en", "Albert")?.name, "Karen (Enhanced)");
  assert.equal(pickVoice(voices, "en", null)?.name, "Karen (Enhanced)");
  assert.equal(pickVoice([v("Samantha", "en-US"), v("Moira", "en-MY")], "en", null, "my")?.name, "Moira");
  assert.equal(pickVoice([], "ms", null), null);
  assert.equal(regionOf("en-MY"), "my");
  assert.equal(regionOf("en"), null);
});

test("speech: stored settings read back, with defaults for anything missing or unreadable", () => {
  assert.deepEqual(readSpeechSettings(null), DEFAULT_SPEECH_SETTINGS);
  assert.deepEqual(readSpeechSettings("{bad"), DEFAULT_SPEECH_SETTINGS);
  assert.deepEqual(readSpeechSettings('{"voices":{"en":"x"},"echoGuard":false}'), {
    voices: { en: "x", ms: null },
    echoGuard: false,
  });
});

const sample = (id: number, latencyMs: number | null): SpeechSample => ({
  id,
  text: "Saved.",
  lang: "en",
  voice: "v",
  latencyMs,
});

test("speech: the median start latency skips lines that never started, and is null before any did", () => {
  assert.equal(medianLatency([]), null);
  assert.equal(medianLatency([sample(1, null)]), null);
  assert.equal(medianLatency([sample(1, 300), sample(2, null), sample(3, 100), sample(4, 200)]), 200);
  // An even count takes the upper middle.
  assert.equal(medianLatency([sample(1, 400), sample(2, 100)]), 400);
});
