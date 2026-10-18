/**
 * The AudioWorklet processor behind the capture recorder (src/lib/audio/recorder.ts). It hands the microphone's raw
 * Float32 samples to the page in ~4096-frame batches, so the recording is never squeezed through a lossy codec. A
 * "flush" message sends whatever is still batched, then answers "flushed". It writes nothing to its output (silence).
 *
 * The source ships inside the bundle and is loaded from a Blob URL, not fetched from public/: adding the module then
 * costs no network round trip, so the recorder can wait for it before it opens the microphone (and so never hears the
 * microphone before it can keep what it hears). Plain JavaScript in a string: a worklet runs in its own global scope,
 * so it cannot be bundled with the page.
 */
export const PCM_WORKLET_PROCESSOR = "pcm-capture";

export const PCM_WORKLET_SOURCE = `
const BATCH = 4096;

class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(BATCH);
    this.n = 0;
    this.port.onmessage = () => {
      this.flush();
      this.port.postMessage("flushed");
    };
  }

  flush() {
    if (this.n === 0) return;
    const out = this.buf.slice(0, this.n);
    this.port.postMessage(out, [out.buffer]);
    this.n = 0;
  }

  process(inputs) {
    // The node downmixes to one channel (channelCount 1, explicit), so the first channel is the whole input.
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const k = Math.min(ch.length - i, BATCH - this.n);
        this.buf.set(ch.subarray(i, i + k), this.n);
        this.n += k;
        i += k;
        if (this.n === BATCH) this.flush();
      }
    }
    return true;
  }
}

registerProcessor(${JSON.stringify(PCM_WORKLET_PROCESSOR)}, PcmCapture);
`;

let url: string | undefined;

/** A Blob URL for the processor, made once per page (it is never revoked: every recording's AudioContext adds it). */
export function pcmWorkletUrl(): string {
  url ??= URL.createObjectURL(new Blob([PCM_WORKLET_SOURCE], { type: "text/javascript" }));
  return url;
}
