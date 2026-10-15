/**
 * Server side: a capture's recording as Microsoft speech-to-text takes it. OpenRouter's mai-transcribe-2 accepts WAV,
 * MP3, FLAC and Ogg/Opus, and rejects what browsers record (WebM/Opus, MP4/AAC) with a 400, even a WebM stream copied
 * into Ogg without re-encoding. So every recording is re-encoded with ffmpeg to Ogg/Opus, mono, 32 kbps: 50-110 ms,
 * and ~10x smaller than WAV to send (measured 2026-10-14: a 13 s clip is 52 KB as Ogg against 553 KB as WAV, with the
 * same transcript). 32 kbps rather than the 24 kbps measured, to keep a margin on quality: the browser's recording is
 * already lossy, and the bytes saved would not be noticed.
 *
 * ffmpeg comes from the system (Railway installs it, railpack.json); FFMPEG_PATH overrides the binary. The input is
 * written to a temporary file because Safari's MP4 cannot always be read from a pipe (its index may sit at the end).
 * When ffmpeg is missing or fails, WAV and MP3 are sent as they are (accepted as is); anything else cannot be sent.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AudioMime } from "./formats";

/** The audio as it is sent: its bytes and OpenRouter's `input_audio.format`. */
export type PreparedAudio = { data: Buffer; format: "ogg" | "wav" | "mp3"; ms: number; transcoded: boolean; error?: string };

const OPUS_BITRATE = "32k";
const TIMEOUT_MS = 10_000;

/** Re-encodes `audio` to Ogg/Opus for speech-to-text, or hands WAV/MP3 over unchanged when that is impossible. */
export async function prepareAudio(audio: Buffer, mime: AudioMime): Promise<PreparedAudio> {
  const started = Date.now();
  try {
    const data = await toOggOpus(audio);
    return { data, format: "ogg", ms: Date.now() - started, transcoded: true };
  } catch (e) {
    const error = (e as Error).message.slice(0, 200);
    if (mime === "audio/wav" || mime === "audio/mpeg") {
      console.warn(`[stt] ffmpeg could not re-encode the capture, sending it as ${mime}: ${error}`);
      return { data: audio, format: mime === "audio/wav" ? "wav" : "mp3", ms: Date.now() - started, transcoded: false, error };
    }
    throw new Error(`The recording (${mime}) could not be converted for speech-to-text: ${error}`);
  }
}

/** ffmpeg: any input -> Ogg/Opus mono at OPUS_BITRATE, on stdout. */
export async function toOggOpus(audio: Buffer): Promise<Buffer> {
  const input = join(tmpdir(), `capture-${randomUUID()}`);
  await writeFile(input, audio);
  try {
    return await run(process.env.FFMPEG_PATH || "ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin",
      "-i", input,
      "-vn", "-ac", "1", "-c:a", "libopus", "-b:a", OPUS_BITRATE,
      "-f", "ogg", "pipe:1",
    ]);
  } finally {
    void rm(input, { force: true }).catch(() => undefined);
  }
}

function run(bin: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], signal: AbortSignal.timeout(TIMEOUT_MS) });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", reject);
    child.on("close", (code) => {
      const data = Buffer.concat(out);
      if (code === 0 && data.length > 0) return resolve(data);
      reject(new Error(`ffmpeg exited ${code}: ${Buffer.concat(err).toString().trim().slice(-200) || "no output"}`));
    });
  });
}
