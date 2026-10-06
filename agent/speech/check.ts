/**
 * Live check of the Qwen speech adapters against DashScope (needs DASHSCOPE_API_KEY). Usage: pnpm agent:speech-check
 *
 * 1. TTS: a cold one-shot synthesis (connect + session + first audio), a warm one on the pooled session, and a
 *    streamed multi-sentence reply; prints time to first audio for each and writes .agent-logs/tts-check.wav.
 * 2. STT: plays that WAV into the streaming STT in real time (10 ms frames at 24 kHz, as LiveKit would deliver them),
 *    twice with a pause between, changes the vocabulary after the first final (exercises the session switch in the
 *    pause), prints interims and finals with their delay after the end of the clip, then runs one-shot `recognize()`.
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { initializeLogger, stt as sttNs, tts as ttsNs } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { qwenSTT, qwenTTS } from "./index";
import { agentConfig } from "../config";

const OUT = ".agent-logs/tts-check.wav";
const SENTENCE = "Saved forty ringgit to Expenses. Okay, dah simpan RM12 untuk nasi lemak dalam Work Tasks.";
const STREAM_PARTS = ["Got it. ", "Your last three ", "expenses add up to ", "ninety two ringgit. ", "Anything else?"];

function wav(pcm: Int16Array, sampleRate: number): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Drains a TTS stream; returns ms to the first frame, all samples, and the sample rate. */
async function drain(stream: AsyncIterable<ttsNs.SynthesizedAudio | typeof ttsNs.SynthesizeStream.END_OF_STREAM>, t0: number) {
  let first = -1;
  const chunks: Int16Array[] = [];
  let rate = 0;
  for await (const ev of stream) {
    if (ev === ttsNs.SynthesizeStream.END_OF_STREAM) break;
    if (first < 0) first = Date.now() - t0;
    chunks.push(ev.frame.data);
    rate = ev.frame.sampleRate;
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const pcm = new Int16Array(total);
  let off = 0;
  for (const c of chunks) {
    pcm.set(c, off);
    off += c.length;
  }
  return { firstMs: first, ms: Date.now() - t0, pcm, rate };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function checkTTS() {
  const tts = qwenTTS();
  console.log(`TTS ${tts.model} voice ${tts.voice} @ ${tts.sampleRate} Hz`);

  let t0 = Date.now();
  const cold = await drain(tts.synthesize(SENTENCE), t0);
  console.log(`  cold synthesize: first audio ${cold.firstMs} ms (includes connect + session), done ${cold.ms} ms, ${(cold.pcm.length / cold.rate).toFixed(2)} s audio`);

  t0 = Date.now();
  const warm = await drain(tts.synthesize("Saved 12 to Groceries."), t0);
  console.log(`  warm synthesize: first audio ${warm.firstMs} ms, done ${warm.ms} ms, ${(warm.pcm.length / warm.rate).toFixed(2)} s audio`);

  t0 = Date.now();
  const stream = tts.stream();
  void (async () => {
    for (const p of STREAM_PARTS) {
      stream.pushText(p);
      await sleep(60); // LLM-like token pacing
    }
    stream.endInput();
  })();
  const streamed = await drain(stream, t0);
  console.log(`  streamed reply:  first audio ${streamed.firstMs} ms after first text, done ${streamed.ms} ms, ${(streamed.pcm.length / streamed.rate).toFixed(2)} s audio`);

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, wav(cold.pcm, cold.rate));
  console.log(`  wrote ${OUT}`);
  await tts.close();
  return cold;
}

async function checkSTT(audio: { pcm: Int16Array; rate: number }) {
  const stt = qwenSTT({ vocabulary: ["Expenses", "Work Tasks"] });
  console.log(`\nSTT ${stt.model} (vocabulary: ${stt.vocabulary.join(", ")})`);
  stt.on("error", (e) => console.log("  stt error:", e.error.message));
  const stream = stt.stream();
  const frameSamples = audio.rate / 100; // 10 ms, LiveKit's frame size
  const speechMs = ((audio.pcm.length * 2) / audio.rate) * 1000;
  const t0 = Date.now();
  let speechEndAt = 0;
  let rotated = false;

  const feed = (async () => {
    // The clip, 2.5 s of quiet (long enough for the vocabulary switch), the clip again, 1.5 s for the server VAD.
    const gap = new Int16Array(audio.rate * 2.5);
    const tail = new Int16Array(audio.rate * 1.5);
    const all = new Int16Array(audio.pcm.length * 2 + gap.length + tail.length);
    all.set(audio.pcm, 0);
    all.set(audio.pcm, audio.pcm.length + gap.length);
    const lastSpeech = audio.pcm.length * 2 + gap.length;
    const total = Math.ceil(all.length / frameSamples);
    for (let i = 0; i < total; i++) {
      const start = i * frameSamples;
      const chunk = all.slice(start, start + frameSamples);
      const data = chunk.length === frameSamples ? chunk : Int16Array.from({ length: frameSamples }, (_, k) => chunk[k] ?? 0);
      stream.pushFrame(new AudioFrame(data, audio.rate, 1, frameSamples));
      if ((start < audio.pcm.length && start + frameSamples >= audio.pcm.length) || (start < lastSpeech && start + frameSamples >= lastSpeech)) speechEndAt = Date.now();
      const due = t0 + (i + 1) * 10;
      const wait = due - Date.now();
      if (wait > 0) await sleep(wait);
    }
    stream.endInput();
  })();

  let firstInterim = -1;
  for await (const ev of stream) {
    const at = Date.now() - t0;
    const alt = ev.alternatives?.[0];
    switch (ev.type) {
      case sttNs.SpeechEventType.START_OF_SPEECH:
        console.log(`  [${at} ms] start of speech`);
        break;
      case sttNs.SpeechEventType.INTERIM_TRANSCRIPT:
        if (firstInterim < 0) {
          firstInterim = at;
          console.log(`  [${at} ms] first interim: "${alt?.text}"`);
        }
        break;
      case sttNs.SpeechEventType.FINAL_TRANSCRIPT: {
        const after = speechEndAt ? ` (${Date.now() - speechEndAt} ms after audio end)` : "";
        console.log(`  [${at} ms] FINAL "${alt?.text}" lang=${alt?.language} t=${alt?.startTime.toFixed(2)}-${alt?.endTime.toFixed(2)} s${after}`);
        if (!rotated) {
          rotated = true;
          stt.updateVocabulary(["Expenses", "Work Tasks", "Groceries"]);
          console.log(`  [${at} ms] vocabulary updated -> session switches at the next pause`);
        }
        break;
      }
      case sttNs.SpeechEventType.END_OF_SPEECH:
        console.log(`  [${at} ms] end of speech`);
        break;
      case sttNs.SpeechEventType.RECOGNITION_USAGE:
        console.log(`  [${at} ms] usage ${ev.recognitionUsage?.audioDuration}s audio, ${ev.recognitionUsage?.inputTokens ?? "?"} in / ${ev.recognitionUsage?.outputTokens ?? "?"} out tokens`);
        break;
    }
  }
  await feed;
  console.log(`  speech ${Math.round(speechMs)} ms; stream closed ${Date.now() - t0} ms after start`);

  const t1 = Date.now();
  const frames: AudioFrame[] = [new AudioFrame(audio.pcm, audio.rate, 1, audio.pcm.length)];
  const one = await stt.recognize(frames);
  console.log(`  recognize() one-shot: "${one.alternatives?.[0].text}" lang=${one.alternatives?.[0].language} in ${Date.now() - t1} ms`);
  await stt.close();
}

async function main() {
  initializeLogger({ pretty: true, level: "info" });
  const q = agentConfig().qwen();
  console.log(`DashScope ${q.baseUrl} | ASR ${q.asrModel} | TTS ${q.ttsModel}/${q.ttsVoice}`);
  const audio = await checkTTS();
  await checkSTT(audio);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
