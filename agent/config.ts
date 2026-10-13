/**
 * Voice agent configuration. Every threshold and timeout comes from the environment so it can be tuned from the eval
 * report without a code change. Read once per process; `agentConfig()` is cheap to call repeatedly.
 */
import { env } from "@/lib/env";

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${raw}".`);
  return n;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

export type RouterThresholds = {
  /** Minimum probability of the chosen table. */
  table: number;
  /** Minimum gap between the chosen table and the runner-up. */
  margin: number;
  /** Minimum probability for a select-field label to be used (below it the field is left empty). */
  label: number;
  /** Minimum probability for the intent answer; below it ingest-looking input clarifies, the rest goes to the LLM. */
  intent: number;
  /** Minimum probability for a pick among parsed candidates (e.g. which number is the amount). */
  pick: number;
};

/** Who turns the agent's text into speech. "browser" = no server TTS: the page speaks with the Web Speech API. */
export const TTS_PROVIDERS = ["qwen", "kokoro", "chatterbox", "browser"] as const;
export type TtsProvider = (typeof TTS_PROVIDERS)[number];

export type AgentConfig = {
  agentName: string;
  thresholds: RouterThresholds;
  /** Hard budget for awaiting the Jev answer in onUserTurnCompleted. */
  jevTimeoutMs: number;
  jevModel: string;
  /** Treat the first currency field of a table as required (the schema marks no field required today). */
  requireAmount: boolean;
  timeZone: string;
  /** How many previous turns are sent to Jev as context. */
  historyTurns: number;
  turnLogPath: string;
  ttsProvider: TtsProvider;
  /**
   * Speech-to-text gating (agent/speech/qwen-stt.ts, "Gating"): DashScope bills realtime ASR per second of audio sent,
   * so audio is sent only while the local VAD hears speech, with a pre-roll before it and a hangover after it.
   */
  sttGate: { enabled: boolean; prerollMs: number; hangoverMs: number };
  /**
   * Cost guards (agent/session/limits.ts): a session ends after `maxSessionMs` in all, or `idleMs` without the person
   * speaking or tapping. 0 switches either off.
   */
  maxSessionMs: number;
  idleMs: number;
  /** Kokoro-82M on DeepInfra (OpenAI-compatible speech endpoint). */
  kokoro: () => { apiKey: string; baseUrl: string; model: string; voice: string };
  /** Self-hosted Chatterbox Multilingual server (infra/chatterbox). */
  chatterbox: () => { url: string; language: string; voice: string | null };
  livekit: () => { url: string; apiKey: string; apiSecret: string };
  qwen: () => { apiKey: string; baseUrl: string; llmModel: string; asrModel: string; ttsModel: string; ttsVoice: string };
};

export function agentConfig(): AgentConfig {
  return {
    agentName: process.env.AGENT_NAME || "ingest-agent",
    thresholds: {
      table: num("AGENT_T_TABLE", 0.6),
      margin: num("AGENT_T_MARGIN", 0.2),
      label: num("AGENT_T_LABEL", 0.5),
      intent: num("AGENT_T_INTENT", 0.5),
      pick: num("AGENT_T_PICK", 0.6),
    },
    jevTimeoutMs: num("AGENT_JEV_TIMEOUT_MS", 800),
    jevModel: process.env.AGENT_JEV_MODEL || "jev-1.13.0",
    requireAmount: bool("AGENT_REQUIRE_AMOUNT", true),
    timeZone: process.env.AGENT_TIME_ZONE || "Asia/Kuala_Lumpur",
    historyTurns: num("AGENT_HISTORY_TURNS", 3),
    turnLogPath: process.env.AGENT_TURN_LOG || ".agent-logs/turns.jsonl",
    ttsProvider: ttsProvider(),
    sttGate: {
      enabled: bool("AGENT_STT_GATE", true),
      prerollMs: num("AGENT_STT_PREROLL_MS", 500),
      hangoverMs: num("AGENT_STT_HANGOVER_MS", 800),
    },
    maxSessionMs: num("AGENT_MAX_SESSION_MS", 10 * 60_000),
    idleMs: num("AGENT_IDLE_MS", 2 * 60_000),
    kokoro: () => {
      const apiKey = process.env.DEEPINFRA_API_KEY;
      if (!apiKey) throw new Error("Missing DEEPINFRA_API_KEY (needed for AGENT_TTS=kokoro).");
      return {
        apiKey,
        baseUrl: (process.env.DEEPINFRA_BASE_URL || "https://api.deepinfra.com/v1/openai").replace(/\/$/, ""),
        model: process.env.KOKORO_MODEL || "hexgrad/Kokoro-82M",
        voice: process.env.KOKORO_VOICE || "af_heart",
      };
    },
    chatterbox: () => ({
      url: (process.env.CHATTERBOX_URL || "http://127.0.0.1:8004").replace(/\/$/, ""),
      language: process.env.CHATTERBOX_LANGUAGE || "en",
      voice: process.env.CHATTERBOX_VOICE || null,
    }),
    livekit: () => {
      const url = process.env.LIVEKIT_URL;
      const apiKey = process.env.LIVEKIT_API_KEY;
      const apiSecret = process.env.LIVEKIT_API_SECRET;
      if (!url || !apiKey || !apiSecret) throw new Error("Missing LIVEKIT_URL, LIVEKIT_API_KEY or LIVEKIT_API_SECRET.");
      return { url, apiKey, apiSecret };
    },
    qwen: () => {
      const d = env.dashscope();
      return {
        apiKey: d.apiKey,
        baseUrl: d.baseUrl,
        llmModel: process.env.QWEN_AGENT_LLM || d.extractModel,
        asrModel: process.env.QWEN_REALTIME_ASR_MODEL || "qwen3-asr-flash-realtime",
        ttsModel: process.env.QWEN_TTS_MODEL || "qwen3-tts-flash-realtime",
        ttsVoice: process.env.QWEN_TTS_VOICE || "Cherry",
      };
    },
  };
}

function ttsProvider(): TtsProvider {
  const raw = (process.env.AGENT_TTS || "qwen").trim().toLowerCase();
  if (!(TTS_PROVIDERS as readonly string[]).includes(raw)) throw new Error(`AGENT_TTS must be one of ${TTS_PROVIDERS.join(", ")}, got "${raw}".`);
  return raw as TtsProvider;
}
