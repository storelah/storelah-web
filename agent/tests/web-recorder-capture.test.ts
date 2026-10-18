/**
 * The web recorder (src/lib/audio/recorder.ts) end to end against a stand-in Web Audio graph: the real worklet source
 * (src/lib/audio/pcm-worklet.ts) runs in a sandbox behind a real MessageChannel, and the microphone delivers 128-frame
 * quanta from the moment getUserMedia resolves, as a live stream does. A quantum that arrives before the capture node
 * is connected is lost, so the test fails if any leading audio is dropped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { runInNewContext } from "node:vm";
import { WAV_FORMAT } from "@storelah/shared/capture/wav-format";
import { encodeWav, joinFrames } from "@/lib/audio/wav";

const RATE = WAV_FORMAT.sampleRate; // the stand-in microphone runs at the upload rate, so decoding is a straight copy
const QUANTUM = 128;
type Processor = { process: (inputs: Float32Array[][]) => boolean };

/** Installs the stand-in browser; `moduleDelayMs` is how long adding the worklet module takes. */
function fakeBrowser(moduleDelayMs: number) {
  const events: string[] = [];
  const emitted: Float32Array[] = [];
  const ports: MessagePort[] = [];
  let micOn = false;
  let enough: () => void = () => {};
  const heardEnough = new Promise<void>((r) => (enough = r));

  class Node {
    outputs = new Set<Node>();
    connect(n: Node) {
      this.outputs.add(n);
      return n;
    }
    disconnect(n?: Node) {
      if (n) this.outputs.delete(n);
      else this.outputs.clear();
    }
  }
  class WorkletNode extends Node {
    port: MessagePort;
    processor: Processor;
    constructor(ctx: Ctx, name: string) {
      super();
      const Proc = ctx.processors.get(name);
      assert.ok(Proc, `processor ${name} was registered before the node was made`);
      const { port1, port2 } = new MessageChannel();
      ports.push(port1, port2);
      this.port = port1;
      pendingPort = port2;
      this.processor = new Proc();
    }
  }
  let pendingPort: MessagePort | undefined;
  class AudioWorkletProcessor {
    port = pendingPort!;
  }
  class Ctx {
    state = "running";
    sampleRate = RATE;
    destination = new Node();
    processors = new Map<string, new () => Processor>();
    audioWorklet = {
      addModule: async (url: string) => {
        events.push("addModule");
        const source = await resolveObjectURL(url)!.text();
        await new Promise((r) => setTimeout(r, moduleDelayMs));
        runInNewContext(source, {
          AudioWorkletProcessor,
          Float32Array,
          Math,
          registerProcessor: (name: string, cls: new () => Processor) => this.processors.set(name, cls),
        });
        events.push("module ready");
      },
    };
    resume = async () => {};
    close = async () => {};
    createAnalyser = () => Object.assign(new Node(), { fftSize: 0, getFloatTimeDomainData: (a: Float32Array) => a.fill(0) });
    createMediaStreamSource = () => mic;
  }
  const mic = new Node();

  /** One quantum per macrotask while the microphone is on, delivered to whatever capture node is connected right then. */
  function talk(n = 0) {
    if (!micOn) return;
    // Exact 16-bit levels (as encodeWav scales them), so the comparison is not about rounding.
    const q = Float32Array.from({ length: QUANTUM }, (_, i) => {
      const s = Math.round(Math.sin((n * QUANTUM + i) / 7) * 20000);
      return s < 0 ? s / 0x8000 : s / 0x7fff;
    });
    emitted.push(q);
    for (const out of mic.outputs) if (out instanceof WorkletNode) out.processor.process([[q]]);
    if (emitted.length === 60) enough();
    setImmediate(() => talk(n + 1));
  }

  const g = globalThis as Record<string, unknown>;
  g.AudioContext = Ctx;
  g.AudioWorkletNode = WorkletNode;
  g.OfflineAudioContext = class {
    async decodeAudioData(data: ArrayBuffer) {
      const v = new DataView(data);
      assert.equal(v.getUint32(24, true), RATE);
      const pcm = Float32Array.from({ length: (data.byteLength - 44) / 2 }, (_, i) => {
        const s = v.getInt16(44 + i * 2, true);
        return s < 0 ? s / 0x8000 : s / 0x7fff;
      });
      return { sampleRate: RATE, numberOfChannels: 1, length: pcm.length, getChannelData: () => pcm };
    }
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          events.push("getUserMedia");
          micOn = true;
          setImmediate(talk);
          return { getTracks: () => [{ stop: () => (micOn = false) }] };
        },
      },
    },
  });

  return {
    events,
    emitted,
    heardEnough,
    hangUp: () => (micOn = false),
    close: () => ports.forEach((p) => p.close()),
  };
}

test("no leading samples are dropped when the worklet module loads slower than the microphone opens", async () => {
  const { startRecording } = await import("@/lib/audio/recorder");
  const env = fakeBrowser(40);
  try {
    const rec = await startRecording();
    await env.heardEnough;
    env.hangUp();
    const wav = new Uint8Array(await (await rec.stop()).arrayBuffer());
    assert.deepEqual(env.events, ["addModule", "module ready", "getUserMedia"]);
    assert.deepEqual(wav, encodeWav(joinFrames(env.emitted), RATE));
  } finally {
    env.close();
  }
});
