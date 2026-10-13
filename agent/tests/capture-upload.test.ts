/**
 * What POST /api/capture takes (src/lib/ingest/upload.ts): the format decided from the bytes (not the MIME type), the
 * recording's length from its header, the size cap, and the capped body reader.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAudio, MAX_AUDIO_SECONDS, MAX_UPLOAD_BYTES, mp3Seconds, readCapped, sniffAudio, wavSeconds } from "@/lib/ingest/upload";

/** A PCM WAV like the recorder's (mono, 16-bit) of `seconds` at `rate` Hz; `dataSize` overrides the header's size. */
function wav(seconds: number, rate = 16000, dataSize?: number): Uint8Array {
  const bytes = Math.round(seconds * rate) * 2;
  const b = new Uint8Array(44 + bytes);
  const v = new DataView(b.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, dataSize ?? bytes, true);
  return b;
}

/** An MP3 of `bytes` bytes: an optional ID3v2 tag, then MPEG-1 Layer III frames at 128 kbit/s. */
function mp3(bytes: number, id3 = true): Uint8Array {
  const b = new Uint8Array(bytes);
  let at = 0;
  if (id3) {
    b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 20], 0); // "ID3" v2.4, a 20-byte tag
    at = 30;
  }
  b.set([0xff, 0xfb, 0x90, 0x00], at);
  return b;
}

test("the format comes from the bytes", () => {
  assert.equal(sniffAudio(wav(1)), "wav");
  assert.equal(sniffAudio(mp3(4096)), "mp3");
  assert.equal(sniffAudio(mp3(4096, false)), "mp3");
  assert.equal(sniffAudio(new TextEncoder().encode("<html><script>alert(1)</script></html>")), null);
  assert.equal(sniffAudio(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null); // PNG
  assert.equal(sniffAudio(new Uint8Array(0)), null);
});

test("a WAV's length is read from its header", () => {
  assert.equal(wavSeconds(wav(3)), 3);
  assert.equal(wavSeconds(wav(120)), 120);
  assert.equal(wavSeconds(wav(10, 8000)), 10);
  // A streaming encoder's placeholder size: what is really there counts.
  assert.equal(wavSeconds(wav(2, 16000, 0xffffffff)), 2);
  assert.equal(wavSeconds(wav(2, 16000, 0)), 2);
  // RIFF/WAVE with no fmt chunk: unreadable.
  const broken = wav(1);
  broken.set([0x6a, 0x75, 0x6e, 0x6b], 12); // "junk" instead of "fmt "
  assert.equal(wavSeconds(broken), null);
});

test("an MP3's length is estimated from its first frame", () => {
  const s = mp3Seconds(mp3(160_000));
  assert.ok(s !== null && Math.abs(s - 10) < 0.01, String(s));
  assert.equal(mp3Seconds(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0])), null);
});

test("the recorder's longest take is accepted", () => {
  const r = checkAudio(wav(120));
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual([r.format, r.mime, r.seconds], ["wav", "audio/wav", 120]);
  assert.ok(wav(120).length < MAX_UPLOAD_BYTES);
});

test("too long, too large, not audio or empty is refused with its status", () => {
  const long = checkAudio(wav(MAX_AUDIO_SECONDS + 1));
  assert.deepEqual(long.ok ? null : long.status, 413);
  // Small but long: a low sample rate fits under the size cap and is still refused for its length.
  const slow = checkAudio(wav(200, 8000));
  assert.deepEqual(slow.ok ? null : slow.status, 413);
  const longMp3 = checkAudio(mp3(2_500_000));
  assert.deepEqual(longMp3.ok ? null : longMp3.status, 413);
  const big = checkAudio(new Uint8Array(MAX_UPLOAD_BYTES + 1));
  assert.deepEqual(big.ok ? null : big.status, 413);
  const html = checkAudio(new TextEncoder().encode("<html></html>"));
  assert.deepEqual(html.ok ? null : html.status, 415);
  const empty = checkAudio(new Uint8Array(0));
  assert.deepEqual(empty.ok ? null : empty.status, 400);
  assert.equal(checkAudio(mp3(160_000)).ok, true);
});

const streamOf = (chunks: number[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const n of chunks) c.enqueue(new Uint8Array(n));
      c.close();
    },
  });
const post = (body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/capture", { method: "POST", body, headers, duplex: "half" } as RequestInit);

test("the body is read up to the cap and no further", async () => {
  assert.equal((await readCapped(post(streamOf([1000, 1000])), 4096))?.length, 2000);
  // No Content-Length (a chunked upload): refused as soon as the bytes pass the cap.
  assert.equal(await readCapped(post(streamOf([3000, 3000, 3000])), 4096), null);
  // A Content-Length over the cap is refused before reading.
  assert.equal(await readCapped(post(new Uint8Array(10), { "content-length": "999999" }), 4096), null);
});
