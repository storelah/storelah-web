"use client";

/**
 * Live, on-device transcript while the user holds the mic, via the browser's
 * Web Speech API (Chrome, Edge, Safari). It is only a preview: the saved entry
 * is transcribed again on the server by Qwen3-ASR from the recorded audio.
 * Returns null where the API does not exist (e.g. Firefox).
 */
type Alternative = { transcript: string };
type Result = { isFinal: boolean; 0: Alternative };
type ResultEvent = { resultIndex: number; results: ArrayLike<Result> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ResultEvent) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

export type LiveTranscript = { stop: () => void };

export function startLiveTranscript(onText: (text: string) => void): LiveTranscript | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.lang = navigator.language || "en-US";
  rec.continuous = true;
  rec.interimResults = true;

  let finalText = "";
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    onText((finalText + interim).trim());
  };
  // A preview failing (no network, permission) must never block the real recording.
  rec.onerror = () => undefined;

  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    stop: () => {
      try {
        rec.abort();
      } catch {}
    },
  };
}
