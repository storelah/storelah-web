/**
 * The audio formats a voice capture can arrive in, shared by the browser (the upload's file name) and the server (the
 * stored object's key and content type). The browser uploads what MediaRecorder recorded, untouched: WebM/Opus on
 * Chrome and Android, MP4/AAC on Safari, Ogg/Opus on Firefox. WAV and MP3 are what older entries (and the scripts) use.
 * The server re-encodes every one of them to Ogg/Opus for speech-to-text (src/lib/audio/transcode.ts).
 */
export type AudioMime = "audio/wav" | "audio/mpeg" | "audio/webm" | "audio/mp4" | "audio/ogg";

const EXTENSIONS: Record<AudioMime, string> = {
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

/** A blob's type ("audio/webm;codecs=opus", "video/mp4", "audio/x-wav") as one of ours; null for anything else. */
export function audioMimeOf(type: string | null | undefined): AudioMime | null {
  const base = (type ?? "").split(";")[0].trim().toLowerCase();
  if (base === "audio/wav" || base === "audio/x-wav" || base === "audio/wave" || base === "audio/vnd.wave") return "audio/wav";
  if (base === "audio/mpeg" || base === "audio/mp3") return "audio/mpeg";
  if (base === "audio/webm" || base === "video/webm") return "audio/webm";
  if (base === "audio/mp4" || base === "audio/x-m4a" || base === "audio/aac" || base === "video/mp4") return "audio/mp4";
  if (base === "audio/ogg" || base === "application/ogg") return "audio/ogg";
  return null;
}

/** The file extension a stored capture gets for its format. */
export const extensionOf = (mime: AudioMime) => EXTENSIONS[mime];

/** A stored capture's format, read from its key's extension (captures stored before this were all .wav or .mp3). */
export function mimeOfKey(key: string): AudioMime {
  const ext = key.slice(key.lastIndexOf(".") + 1).toLowerCase();
  const hit = (Object.entries(EXTENSIONS) as [AudioMime, string][]).find(([, e]) => e === ext);
  return hit ? hit[0] : "audio/wav";
}
