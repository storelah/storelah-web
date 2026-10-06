/**
 * Qwen speech for the voice agent: realtime STT and TTS adapters over DashScope's realtime WebSockets. The factories
 * fill key, endpoint, models and voice from `agentConfig().qwen()` (env), so the worker only passes what differs.
 */
import { agentConfig } from "../config";
import { QwenRealtimeSTT, type QwenSTTOptions } from "./qwen-stt";
import { QwenRealtimeTTS, type QwenTTSOptions } from "./qwen-tts";

export { QwenRealtimeSTT, QwenSpeechStream, type QwenSTTOptions } from "./qwen-stt";
export { QwenRealtimeTTS, type QwenTTSOptions } from "./qwen-tts";

/** Streaming STT; `vocabulary` (app and table names) can also be changed later with `updateVocabulary`. */
export function qwenSTT(opts: Partial<QwenSTTOptions> = {}): QwenRealtimeSTT {
  const q = agentConfig().qwen();
  return new QwenRealtimeSTT({ apiKey: q.apiKey, baseUrl: q.baseUrl, model: q.asrModel, ...opts });
}

/** Streaming TTS with a warm, reused session; call `prewarm()` when the agent joins so the first reply skips the handshake. */
export function qwenTTS(opts: Partial<QwenTTSOptions> = {}): QwenRealtimeTTS {
  const q = agentConfig().qwen();
  return new QwenRealtimeTTS({ apiKey: q.apiKey, baseUrl: q.baseUrl, model: q.ttsModel, voice: q.ttsVoice, ...opts });
}
