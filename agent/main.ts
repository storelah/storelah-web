/**
 * The voice ingestion agent's worker (LiveKit Agents, Node).
 *
 *   pnpm agent:dev             worker in development mode (debug logs), registers with LIVEKIT_URL
 *   pnpm agent:start           production mode
 *   pnpm agent:download-files  fetches the turn-detector model files (silero ships its ONNX model in the package)
 *
 * The worker registers under AGENT_NAME with explicit dispatch only: it never joins a room by itself. The Next.js token
 * route (src/app/api/livekit/token) mints the user's token with a RoomAgentDispatch whose metadata is
 * `DispatchMetadata {tenantId, userId, purpose}`; the token is server-signed, so the tenant can be trusted here, and the
 * user's participant identity is their userId (the only identity allowed to call the RPC methods).
 *
 * Start order: join the room, register the RPC methods at once (they wait for readiness, agent/livekit/rpc.ts), load the
 * schema and start the session, then resolve readiness and set the `ingest.ready` attribute. A "voice" session (the
 * /voice page) then says "Ready." and hears the user whenever they speak (VAD turns); a "capture_reply" session (the
 * record button's voice channel) says nothing, so the first thing heard is the acknowledgement of the capture the page
 * sends, and is push-to-talk: it hears only while the user holds the mic (voice.turn_start / voice.turn_end,
 * agent/session/push-to-talk.ts), so its own voice from a loudspeaker can never interrupt it.
 *
 * Process model: the SDK forks one child per job running `job_proc_lazy_main.js`, which `import()`s THIS file (the
 * `agent` path below) and calls the default export. `child_process.fork` inherits `process.execArgv`, i.e. tsx's
 * `--import` loader, and the env (TSX_TSCONFIG_PATH from `--tsconfig`), so the child loads .ts and resolves `@/` paths
 * the same way the parent does. `cli.runApp` is only called when this file is the entry script, so the child (whose
 * argv[1] is the SDK's job runner) never starts a second CLI.
 */
import "dotenv/config";
import { AgentSession, ServerOptions, cli, defineAgent, type JobContext, type JobProcess, type VAD } from "@livekit/agents";
import * as livekit from "@livekit/agents-plugin-livekit";
import * as silero from "@livekit/agents-plugin-silero";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { agentConfig, vadOptions } from "./config";
import { READY_ATTRIBUTE, TTS_MODE_ATTRIBUTE, type DispatchMetadata } from "./contracts";
import { SchemaCache } from "./db/schema";
import { createActivityPublisher } from "./livekit/activity";
import { greetingFor, parseDispatchMetadata } from "./livekit/dispatch";
import { Readiness } from "./livekit/readiness";
import { registerIngestRpc, type IngestDeps } from "./livekit/rpc";
import { buildInstructions } from "./llm/instructions";
import { QwenLLM } from "./llm/qwen-llm";
import { buildTools } from "./llm/tools";
import { qwenSTT } from "./speech";
import { createTTS } from "./speech/select";
import { IngestAgent } from "./session/ingest-agent";
import { fromSession, isPushToTalk, PushToTalk, sessionTurnHandling } from "./session/push-to-talk";
import { vocabularyOf } from "./session/turn-filter";
import { SessionState } from "./session/state";
import { ttsUsageOf } from "./speech/phrase-cache";
import { ConversationMeter } from "./usage/meter";

type ProcData = { vad?: VAD };

export default defineAgent<ProcData>({
  /** Once per job process, before any job: the VAD model is loaded here so a session never waits for it. */
  prewarm: async (proc: JobProcess<ProcData>) => {
    proc.userData.vad = await silero.VAD.load(vadOptions(agentConfig()));
  },

  entry: async (ctx: JobContext<ProcData>) => {
    const meta = parseDispatchMetadata(ctx.job.metadata);
    if (!meta) {
      // Only the token route dispatches this agent; anything else (a manual `lk dispatch`, a stale client) is refused.
      console.warn(`[agent] job ${ctx.job.id} refused: missing or invalid dispatch metadata`);
      ctx.shutdown("invalid dispatch metadata");
      return;
    }

    await ctx.connect();
    const joinedAt = Date.now();
    // The page calls ingest.submit_text as soon as this participant appears: the methods exist from now on and wait
    // for the session (an unregistered method would be answered UNSUPPORTED_METHOD and the capture lost).
    const ready = new Readiness<IngestDeps>();
    registerIngestRpc(ctx.room, ready, () => new Set([meta.userId]));
    try {
      await startSession(ctx, meta, joinedAt, ready);
    } catch (e) {
      ready.fail(e as Error);
      throw e;
    }
  },
});

/** Everything after joining: schema, models, session. Resolves `ready` once RPCs can act, then greets (or not). */
async function startSession(ctx: JobContext<ProcData>, meta: DispatchMetadata, joinedAt: number, ready: Readiness<IngestDeps>): Promise<void> {
  const cfg = agentConfig();
  const sessionId = `${ctx.room.name ?? "room"}:${ctx.job.id}`;
  // Tells the page who speaks: with "browser" it reads the transcription aloud itself. Sent while the schema loads, and
  // awaited before session.start so it is on the participant before the first line.
  const ttsAttribute = ctx.room.localParticipant
    ?.setAttributes({ [TTS_MODE_ATTRIBUTE]: cfg.ttsProvider })
    .catch((e: Error) => console.warn(`[agent] tts attribute not set: ${e.message}`));
  const schema = await SchemaCache.create(meta.tenantId, cfg);
  const snapshot = schema.current();
  console.log(
    `[agent] session ${sessionId} tenant ${meta.tenantId} (${meta.purpose ?? "voice"}, ${isPushToTalk(meta.purpose) ? "push-to-talk" : "VAD turns"}): ${snapshot.tables.length} tables (schema ${snapshot.version})`,
  );

  const state = new SessionState(cfg, meta.tenantId, meta.userId, sessionId, ctx.room, schema);
  state.joinedAt = joinedAt;
  // What the agent is doing (Thinking, Reading, Saving, Fixing, Replying), on the `agent.activity` text stream.
  const activity = createActivityPublisher(ctx.room);
  state.activity = activity;
  const tools = buildTools({ tenantId: meta.tenantId, schema: () => schema.current(), timeZone: cfg.timeZone, activity });
  const agent = new IngestAgent(state, { instructions: buildInstructions(snapshot, cfg.timeZone), tools });

  const q = cfg.qwen();
  const vad = ctx.proc.userData.vad ?? (await silero.VAD.load(vadOptions(cfg)));
  // Vocabulary is passed at construction: updateVocabulary reopens the ASR session, so it is only used on later changes.
  // The gate shares the session's Silero instance (each STT stream opens its own VAD stream on it) so the STT sends
  // DashScope only speech plus a little padding instead of every second of the open microphone.
  const g = cfg.sttGate;
  const stt = qwenSTT({
    vocabulary: vocabularyOf(snapshot),
    vocabularyMaxChars: cfg.sttVocabularyMaxChars,
    gate: g.enabled ? { vad, prerollMs: g.prerollMs, hangoverMs: g.hangoverMs, activationThreshold: cfg.vad.activationThreshold } : null,
  });
  // Echo and noise filter on every transcript before the framework sees it (agent/session/turn-filter.ts).
  stt.transcriptFilter = (text, final) => agent.screenHeard(text, final);
  stt.onVocabularyEcho = (heard, kept) => agent.vocabularyEcho(heard, kept);
  const tts = createTTS();
  console.log(`[agent] tts: ${cfg.ttsProvider}`);
  // Every billed call of this session is logged under one conversation id (agent/usage/meter.ts).
  const ttsCounters = ttsUsageOf(tts);
  const meter = new ConversationMeter({
    sessionId,
    room: ctx.room.name ?? null,
    userId: meta.userId,
    tenantId: meta.tenantId,
    stt,
    tts: tts && ttsCounters ? { total: ttsCounters.total, model: tts.model, provider: tts.provider } : null,
    ttsProvider: cfg.ttsProvider,
  });
  state.meter = meter;
  // Latency (agent/usage/meter.ts): each turn as the turn log writes it, the ASR's end-of-speech → final, and each
  // synthesis' first audio, as timing samples into the usage rollup (no cost).
  state.turnLog.onWrite = (l) => meter.turnTimed(l);
  stt.onFinalLatency = (ms) => meter.step("asr.final", ms);
  if (ttsCounters) ttsCounters.onFirstAudio = (ms, source) => meter.step(source === "cache" ? "tts.first_audio.cached" : "tts.first_audio", ms);
  console.log(`[agent] conversation ${meter.id}`);
  const session = new AgentSession({
    stt,
    llm: new QwenLLM(q, { onUsage: (u) => meter.llm(u), activity }),
    ...(tts ? { tts } : {}),
    vad,
    // The /voice page: the turn detector ends turns and VAD interrupts. A capture-reply channel: push-to-talk, manual
    // turns committed by the voice.turn_start / voice.turn_end RPCs (agent/session/push-to-talk.ts).
    turnHandling: sessionTurnHandling(meta.purpose, cfg, () => new livekit.turnDetector.MultilingualModel()),
  });
  // Push-to-talk: input audio off until the first hold, so nothing (the agent's own voice included) is heard before.
  const ptt = isPushToTalk(meta.purpose)
    ? new PushToTalk(fromSession(session), { activity, hold: (on) => agent.echo.hold(on) })
    : null;
  ptt?.init();
  agent.pushToTalk = ptt;

  ctx.addShutdownCallback(async () => {
    ptt?.dispose();
    activity.dispose();
    state.turnLog.flush();
    // Logs the last speech counters, flushes the usage queue (this job process's own) and writes the final summary.
    await meter.close();
  });
  meter.start();

  await ttsAttribute;
  // No TTS (AGENT_TTS=browser): the room audio output must be off. With it on, say() throws "trying to generate speech
  // from text without a TTS model" and LLM replies try to run a TTS node. With it off, AgentActivity forwards every
  // say() and LLM reply straight to the `lk.transcription` text stream (no TranscriptionSynchronizer, which only exists
  // when there is an audio output), and the agent state goes speaking → listening as soon as the text is sent.
  await session.start({
    agent,
    room: ctx.room,
    inputOptions: { participantIdentity: meta.userId },
    ...(tts ? {} : { outputOptions: { audioEnabled: false, transcriptionEnabled: true } }),
  });
  agent.attach(session);
  // The RPC methods can act from here; calls that came in earlier run now. The attribute tells the page to send.
  ready.resolve({ state, agent, ptt });
  meter.step("voice.agent_ready", Date.now() - joinedAt);
  console.log(`[agent] ready ${Date.now() - joinedAt} ms after joining`);
  void ctx.room.localParticipant?.setAttributes({ [READY_ATTRIBUTE]: "1" }).catch((e: Error) => console.warn(`[agent] ready attribute not set: ${e.message}`));
  tts?.prewarm();
  // A table created or renamed in the web app mid-session: new prompt table list and new STT vocabulary.
  schema.onChange((next) => {
    console.log(`[agent] schema changed to ${next.version}: ${next.tables.length} tables`);
    stt.updateVocabulary(vocabularyOf(next));
    agent.updateInstructions(buildInstructions(next, cfg.timeZone)).catch((e: Error) => console.warn(`[agent] instructions update failed: ${e.message}`));
  });
  // A capture-reply channel greets with nothing: its first audio is the capture's acknowledgement (agent/session/handoff.ts).
  const greeting = greetingFor(meta.purpose);
  if (greeting) {
    meter.spoken(greeting);
    session.say(greeting, { allowInterruptions: true, addToChatCtx: false });
  }
}

/** True when this file is the script node was started with (not when the SDK's job runner imports it). */
function isEntryScript(): boolean {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryScript()) {
  cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: agentConfig().agentName }));
}

