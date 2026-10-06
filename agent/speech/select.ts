/**
 * The one place that picks the agent's text-to-speech, from AGENT_TTS (see agent/config.ts). Every server provider is a
 * LiveKit `tts.TTS`, so the session and the bench treat them alike. "browser" returns null: the session then has no
 * audio output and the web page speaks the agent's transcript with the Web Speech API.
 */
import type { tts } from "@livekit/agents";
import { agentConfig, type TtsProvider } from "../config";
import { chatterboxTTS } from "./chatterbox";
import { qwenTTS } from "./index";
import { kokoroTTS } from "./kokoro-deepinfra";
import { withPhraseCache } from "./phrase-cache";

/**
 * Every server provider is wrapped in the phrase cache (agent/speech/phrase-cache.ts): TTS is billed per character and
 * most spoken lines repeat, so repeats are played from cached audio instead of being synthesised again.
 */
export function createTTS(provider: TtsProvider = agentConfig().ttsProvider): tts.TTS | null {
  const inner = createProviderTTS(provider);
  return inner ? withPhraseCache(inner) : null;
}

/** The bare provider, without the cache: for benchmarks, where a cached repeat would hide the provider's latency. */
export function createProviderTTS(provider: TtsProvider): tts.TTS | null {
  switch (provider) {
    case "qwen":
      return qwenTTS();
    case "kokoro":
      return kokoroTTS();
    case "chatterbox":
      return chatterboxTTS();
    case "browser":
      return null;
  }
}
