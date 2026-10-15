/**
 * STT gating: silence never reaches DashScope, the pre-roll is flushed on speech start, the hangover is sent, speech
 * that resumes during the hangover continues seamlessly, transcript times stay on the stream clock although audio was
 * skipped, and the sent/received counters add up. No network: a fake VAD and a fake socket.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { ReadableStream } from "node:stream/web";
import { setTimeout as sleep } from "node:timers/promises";
import { initializeLogger, stt, VADEventType, type VADEvent } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import type { WebSocket } from "ws";
import { QwenRealtimeSTT, SttGate, type Chunk, type GateVAD } from "../speech/qwen-stt";

initializeLogger({ pretty: false, level: "fatal" });

const RATE = 16_000;
/** The stream's chunk size: 50 ms. */
const CHUNK = RATE / 20;
const ms = (n: number) => (n * RATE) / 1000;

const chunkAt = (i: number): Chunk => ({ at: i * CHUNK, pcm: Buffer.alloc(CHUNK * 2, i % 256) });
const vad = (type: VADEventType, probability = 0, speaking = false) => ({ type, probability, speaking });

/** Pushes chunks i..j-1 and returns the indexes the gate let through (including a flushed pre-roll). */
function pushRange(g: SttGate, from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i < to; i++) out.push(...g.push(chunkAt(i)).map((c) => c.at / CHUNK));
  return out;
}

test("gate: silence is held, never sent", () => {
  const g = new SttGate(RATE, { prerollMs: 500, hangoverMs: 800 });
  assert.deepEqual(pushRange(g, 0, 200), []);
});

test("gate: START_OF_SPEECH flushes the last pre-roll (oldest first), then audio streams live", () => {
  const g = new SttGate(RATE, { prerollMs: 500, hangoverMs: 800 });
  pushRange(g, 0, 40); // 2 s of quiet
  const flushed = g.onVad(vad(VADEventType.START_OF_SPEECH, 0.9, true), 40 * CHUNK).map((c) => c.at / CHUNK);
  assert.deepEqual(flushed, [30, 31, 32, 33, 34, 35, 36, 37, 38, 39]); // 10 × 50 ms = 500 ms
  assert.deepEqual(pushRange(g, 40, 45), [40, 41, 42, 43, 44]);
});

test("gate: a voiced window without START (a click) opens nothing", () => {
  const g = new SttGate(RATE, { prerollMs: 500, hangoverMs: 800 });
  pushRange(g, 0, 10);
  g.onVad(vad(VADEventType.INFERENCE_DONE, 0.9, false), 10 * CHUNK);
  assert.deepEqual(pushRange(g, 10, 20), []);
});

test("gate: hangover is measured from the last voiced window, then the gate closes", () => {
  const g = new SttGate(RATE, { prerollMs: 500, hangoverMs: 800 });
  pushRange(g, 0, 10);
  g.onVad(vad(VADEventType.START_OF_SPEECH, 0.9, true), 10 * CHUNK);
  pushRange(g, 10, 30);
  g.onVad(vad(VADEventType.INFERENCE_DONE, 0.9, true), 30 * CHUNK); // last voiced at 1.5 s
  pushRange(g, 30, 41);
  g.onVad(vad(VADEventType.INFERENCE_DONE, 0.1, true), 41 * CHUNK); // quiet windows don't move it
  g.onVad(vad(VADEventType.END_OF_SPEECH, 0.1, false), 41 * CHUNK);
  // 800 ms after 1.5 s = 2.3 s = chunk 46: 41..45 still sent, 46 on held.
  assert.deepEqual(pushRange(g, 41, 60), [41, 42, 43, 44, 45]);
});

test("gate: speech resuming during the hangover continues without a gap or a re-flush", () => {
  const g = new SttGate(RATE, { prerollMs: 500, hangoverMs: 800 });
  g.onVad(vad(VADEventType.START_OF_SPEECH, 0.9, true), 0);
  pushRange(g, 0, 10);
  g.onVad(vad(VADEventType.END_OF_SPEECH, 0.1, false), 10 * CHUNK);
  assert.deepEqual(pushRange(g, 10, 14), [10, 11, 12, 13]); // inside the hangover
  assert.deepEqual(g.onVad(vad(VADEventType.START_OF_SPEECH, 0.9, true), 14 * CHUNK), []); // nothing held to flush
  assert.deepEqual(pushRange(g, 14, 40), Array.from({ length: 26 }, (_, i) => 14 + i)); // speaking: never closes
});

test("gate: an utterance the server still hears keeps audio flowing past the hangover, bounded", () => {
  let serverSpeaking = true;
  const g = new SttGate(RATE, { prerollMs: 500, hangoverMs: 800 }, () => serverSpeaking);
  g.onVad(vad(VADEventType.START_OF_SPEECH, 0.9, true), 0);
  g.onVad(vad(VADEventType.END_OF_SPEECH, 0.1, false), 0);
  assert.equal(pushRange(g, 0, 50).length, 50); // 2.5 s: past the 800 ms hangover because the server is mid-utterance
  serverSpeaking = false;
  assert.deepEqual(pushRange(g, 50, 60), []);
  serverSpeaking = true;
  // Reopened: the held pre-roll (50..59) goes first, then live audio until hangover + 5 s = 5.8 s = chunk 116.
  const sent = pushRange(g, 60, 200);
  assert.deepEqual(sent, Array.from({ length: 116 - 50 }, (_, i) => 50 + i));
});

test("gate: failOpen sends the pre-roll and everything after", () => {
  const g = new SttGate(RATE, { prerollMs: 100, hangoverMs: 800 });
  pushRange(g, 0, 10);
  assert.deepEqual(g.failOpen().map((c) => c.at / CHUNK), [8, 9]);
  assert.deepEqual(pushRange(g, 10, 12), [10, 11]);
});

// ---- the stream end to end, with a fake VAD and a fake DashScope socket ----

/** Speaks just enough of the realtime protocol: session.update → session.updated, session.finish → session.finished. */
class FakeWs extends EventEmitter {
  readyState = 1;
  sent: { type: string; audio?: string }[] = [];

  send(data: string) {
    const ev = JSON.parse(data) as { type: string; audio?: string };
    this.sent.push(ev);
    if (ev.type === "session.update") setImmediate(() => this.serverSend({ type: "session.updated" }));
    if (ev.type === "session.finish") setImmediate(() => this.serverSend({ type: "session.finished" }));
  }

  serverSend(ev: Record<string, unknown>) {
    this.emit("message", Buffer.from(JSON.stringify(ev)));
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close", 1000, Buffer.from(""));
  }

  /** Samples of audio appended so far. */
  get sentSamples(): number {
    return this.sent.filter((e) => e.type === "input_audio_buffer.append").reduce((n, e) => n + Buffer.from(e.audio!, "base64").byteLength / 2, 0);
  }
}

/** A VAD whose events the test emits; it counts the samples the STT fed it so events can be placed on the stream clock. */
class FakeVAD implements GateVAD {
  samples = 0;
  private events: VADEvent[] = [];
  private wake: (() => void) | null = null;
  private ended = false;

  emit(type: VADEventType, probability: number, speaking: boolean) {
    this.events.push({ type, probability, speaking, samplesIndex: 0, timestamp: 0, speechDuration: 0, silenceDuration: 0, frames: [], inferenceDuration: 0, rawAccumulatedSilence: 0, rawAccumulatedSpeech: 0 });
    this.wake?.();
  }

  stream() {
    const events = this.iterate();
    return {
      updateInputStream: (s: ReadableStream<AudioFrame>) => {
        void (async () => {
          for await (const f of s) this.samples += f.samplesPerChannel;
        })();
      },
      close: () => {
        this.ended = true;
        this.wake?.();
      },
      [Symbol.asyncIterator]: () => events,
    };
  }

  private async *iterate(): AsyncGenerator<VADEvent> {
    while (true) {
      const ev = this.events.shift();
      if (ev) {
        yield ev;
        continue;
      }
      if (this.ended) return;
      await new Promise<void>((r) => (this.wake = r));
    }
  }
}

async function until(cond: () => boolean, what: string) {
  for (let i = 0; i < 2_000 && !cond(); i++) await sleep(1);
  assert.ok(cond(), `timed out waiting for ${what}`);
}

function setup(withGate: boolean) {
  const ws = new FakeWs();
  const fakeVad = new FakeVAD();
  const sttImpl = new QwenRealtimeSTT({
    apiKey: "test",
    baseUrl: "https://example.invalid",
    model: "qwen3-asr-flash-realtime",
    gate: withGate ? { vad: fakeVad, prerollMs: 500, hangoverMs: 800 } : null,
    connect: async () => ws as unknown as WebSocket,
  });
  const stream = sttImpl.stream();
  const events: stt.SpeechEvent[] = [];
  const reading = (async () => {
    for await (const ev of stream) events.push(ev);
  })();
  /** Pushes `sec` seconds of 10 ms frames and waits until the VAD has seen them. */
  const feed = async (sec: number, level: number) => {
    const n = Math.round(sec * 100);
    for (let i = 0; i < n; i++) stream.pushFrame(new AudioFrame(new Int16Array(RATE / 100).fill(level), RATE, 1, RATE / 100));
    const target = fakeVad.samples + n * (RATE / 100);
    if (withGate) await until(() => fakeVad.samples >= target, "the VAD to see the audio");
    else await sleep(20);
  };
  /**
   * A transcript time on the stream clock. livekit's mainTask adds the wall time between two Date.now() calls to
   * startTimeOffset, which is 1 ms whenever a millisecond tick falls between them (a busy runner), so times are
   * compared without it.
   */
  const clock = (t: number) => t - stream.startTimeOffset;
  return { ws, fakeVad, sttImpl, stream, events, reading, feed, clock };
}

test("stream with gate: only speech + pre-roll + hangover is sent; times map back to the stream clock; counters", async () => {
  const { ws, fakeVad, sttImpl, stream, events, reading, feed, clock } = setup(true);
  await until(() => ws.sent.some((e) => e.type === "session.update"), "the session to open");
  await feed(2, 0); // 2 s of quiet: nothing sent
  assert.equal(ws.sentSamples, 0);

  fakeVad.emit(VADEventType.START_OF_SPEECH, 0.9, true); // speech start detected at stream 2.0 s
  await until(() => ws.sentSamples === ms(500), "the pre-roll flush");
  await feed(1, 1000); // 1 s of speech (2.0 → 3.0 s), voiced to the end
  fakeVad.emit(VADEventType.INFERENCE_DONE, 0.9, true);
  await sleep(5);
  fakeVad.emit(VADEventType.END_OF_SPEECH, 0.1, false);
  await feed(3, 0); // trailing quiet: 800 ms hangover sent, the rest not
  assert.equal(ws.sentSamples, ms(500 + 1000 + 800));

  // The server's times count only what it received: its 500 ms (after the pre-roll) is stream 2.0 s, 1500 ms is 3.0 s.
  ws.serverSend({ type: "input_audio_buffer.speech_started", item_id: "a", audio_start_ms: 500 });
  ws.serverSend({ type: "input_audio_buffer.speech_stopped", item_id: "a", audio_end_ms: 1500 });
  ws.serverSend({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "saved forty", language: "en" });
  await until(() => events.some((e) => e.type === stt.SpeechEventType.FINAL_TRANSCRIPT), "the final");

  // A second utterance after a long gap: its times must include the skipped audio.
  await feed(5, 0);
  fakeVad.emit(VADEventType.START_OF_SPEECH, 0.9, true); // at stream 11.0 s
  await until(() => ws.sentSamples === ms(2300 + 500), "the second pre-roll");
  await feed(0.5, 1000);
  fakeVad.emit(VADEventType.INFERENCE_DONE, 0.9, true);
  await sleep(5);
  fakeVad.emit(VADEventType.END_OF_SPEECH, 0.1, false);
  await feed(2, 0);
  // Second run on the server: sent 2300 ms before it; its pre-roll covers stream 10.5–11.0 s.
  ws.serverSend({ type: "input_audio_buffer.speech_started", item_id: "b", audio_start_ms: 2300 + 500 });
  ws.serverSend({ type: "input_audio_buffer.speech_stopped", item_id: "b", audio_end_ms: 2300 + 1000 });
  ws.serverSend({ type: "conversation.item.input_audio_transcription.completed", item_id: "b", transcript: "undo that", language: "en" });
  await until(() => events.filter((e) => e.type === stt.SpeechEventType.FINAL_TRANSCRIPT).length === 2, "the second final");

  stream.endInput();
  await reading;
  const finals = events.filter((e) => e.type === stt.SpeechEventType.FINAL_TRANSCRIPT).map((e) => e.alternatives![0]!);
  assert.equal(finals[0]!.text, "saved forty");
  assert.ok(Math.abs(clock(finals[0]!.startTime) - 2.0) < 1e-6, `start ${finals[0]!.startTime}`);
  assert.ok(Math.abs(clock(finals[0]!.endTime) - 3.0) < 1e-6, `end ${finals[0]!.endTime}`);
  assert.equal(finals[1]!.text, "undo that");
  assert.ok(Math.abs(clock(finals[1]!.startTime) - 11.0) < 1e-6, `start ${finals[1]!.startTime}`);
  assert.ok(Math.abs(clock(finals[1]!.endTime) - 11.5) < 1e-6, `end ${finals[1]!.endTime}`);

  // Received: 2 + 1 + 3 + 5 + 0.5 + 2 = 13.5 s; sent: 2.3 + (0.5 + 0.5 + 0.8) = 4.1 s.
  assert.deepEqual(stream.audioUsage, { receivedSec: 13.5, sentSec: 4.1 });
  assert.equal(ws.sentSamples / RATE, 4.1);
  assert.deepEqual(sttImpl.audioUsage, { receivedSec: 13.5, sentSec: 4.1 });
  await sttImpl.close();
});

test("stream without gate: everything is sent, times unchanged", async () => {
  const { ws, sttImpl, stream, events, reading, feed, clock } = setup(false);
  await until(() => ws.sent.some((e) => e.type === "session.update"), "the session to open");
  await feed(3, 0);
  await until(() => ws.sentSamples === ms(3000), "all audio to be sent");
  ws.serverSend({ type: "input_audio_buffer.speech_started", item_id: "a", audio_start_ms: 1200 });
  ws.serverSend({ type: "input_audio_buffer.speech_stopped", item_id: "a", audio_end_ms: 2000 });
  ws.serverSend({ type: "conversation.item.input_audio_transcription.completed", item_id: "a", transcript: "hello", language: "en" });
  stream.endInput();
  await reading;
  const final = events.find((e) => e.type === stt.SpeechEventType.FINAL_TRANSCRIPT)!.alternatives![0]!;
  assert.ok(Math.abs(clock(final.startTime) - 1.2) < 1e-6 && Math.abs(clock(final.endTime) - 2.0) < 1e-6, `${final.startTime} ${final.endTime}`);
  assert.deepEqual(stream.audioUsage, { receivedSec: 3, sentSec: 3 });
  await sttImpl.close();
});
