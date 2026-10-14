/**
 * The voice ingestion agent's worker (LiveKit Agents, Node).
 *
 *   pnpm agent:dev             worker in development mode (debug logs), registers with LIVEKIT_URL
 *   pnpm agent:start           production mode
 *   pnpm agent:download-files  fetches the turn-detector model files (silero ships its ONNX model in the package)
 *
 * The worker registers under AGENT_NAME with explicit dispatch only: it never joins a room by itself. The Next.js token
 * route (src/app/api/livekit/token) mints the user's token with a RoomAgentDispatch whose metadata is
 * `DispatchMetadata {tenantId, userId}`; the token is server-signed, so the tenant can be trusted here, and the user's
 * participant identity is their userId (the only identity allowed to call the RPC methods).
 *
 * Process model: the SDK forks one child per job running `job_proc_lazy_main.js`, which `import()`s THIS file (the
 * `agent` path below) and calls the default export. `child_process.fork` inherits `process.execArgv`, i.e. tsx's
 * `--import` loader, and the env (TSX_TSCONFIG_PATH from `--tsconfig`), so the child loads .ts and resolves `@/` paths
 * the same way the parent does. `cli.runApp` is only called when this file is the entry script, so the child (whose
 * argv[1] is the SDK's job runner) never starts a second CLI.
 */
import "dotenv/config";
import { AgentSession, ServerOptions, cli, defineAgent, voice, type JobContext, type JobProcess, type VAD } from "@livekit/agents";
import * as livekit from "@livekit/agents-plugin-livekit";
import * as silero from "@livekit/agents-plugin-silero";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { agentConfig } from "./config";
import { TTS_MODE_ATTRIBUTE, type DispatchMetadata } from "./contracts";
import { SchemaCache } from "./db/schema";
import { UUID_RE } from "./db/uuid";
import { registerIngestRpc } from "./livekit/rpc";
import { buildInstructions } from "./llm/instructions";
import { QwenLLM } from "./llm/qwen-llm";
import { buildTools } from "./llm/tools";
import { qwenSTT } from "./speech";
import { createTTS } from "./speech/select";
import { loadHeldCapture } from "./session/held";
import { IngestAgent } from "./session/ingest-agent";
import { endLine, SessionLimits } from "./session/limits";
import { ingestEvent, publishIngestEvent } from "./livekit/events";
import { SessionState } from "./session/state";
import { ttsUsageOf } from "./speech/phrase-cache";
import { ConversationMeter } from "./usage/meter";

type ProcData = { vad?: VAD };

function parseMetadata(raw: string | undefined): DispatchMetadata | null {
  try {
    const m = JSON.parse(raw || "") as Partial<DispatchMetadata>;
    if (typeof m.tenantId === "string" && UUID_RE.test(m.tenantId) && typeof m.userId === "string" && m.userId.length > 0 && m.userId.length <= 200) {
      const captureId = typeof m.captureId === "string" && UUID_RE.test(m.captureId) ? m.captureId : undefined;
      return { tenantId: m.tenantId, userId: m.userId, ...(captureId ? { captureId } : {}) };
    }
  } catch {}
  return null;
}

export default defineAgent<ProcData>({
  /** Once per job process, before any job: the VAD model is loaded here so a session never waits for it. */
  prewarm: async (proc: JobProcess<ProcData>) => {
    proc.userData.vad = await silero.VAD.load();
  },

  entry: async (ctx: JobContext<ProcData>) => {
    const cfg = agentConfig();
    const meta = parseMetadata(ctx.job.metadata);
    if (!meta) {
      // Only the token route dispatches this agent; anything else (a manual `lk dispatch`, a stale client) is refused.
      console.warn(`[agent] job ${ctx.job.id} refused: missing or invalid dispatch metadata`);
      ctx.shutdown("invalid dispatch metadata");
      return;
    }

    await ctx.connect();
    const sessionId = `${ctx.room.name ?? "room"}:${ctx.job.id}`;
    const schema = await SchemaCache.create(meta.tenantId, cfg);
    const snapshot = schema.current();
    console.log(`[agent] session ${sessionId} tenant ${meta.tenantId}: ${snapshot.tables.length} tables (schema ${snapshot.version})`);

    const state = new SessionState(cfg, meta.tenantId, meta.userId, sessionId, ctx.room, schema);
    const tools = buildTools({ tenantId: meta.tenantId, schema: () => schema.current(), timeZone: cfg.timeZone });
    const agent = new IngestAgent(state, { instructions: buildInstructions(snapshot, cfg.timeZone), tools });

    const q = cfg.qwen();
    const vocabularyOf = (s: typeof snapshot) => [...new Set(s.tables.flatMap((t) => [t.app.name, t.label]))];
    const vad = ctx.proc.userData.vad ?? (await silero.VAD.load());
    // Vocabulary is passed at construction: updateVocabulary reopens the ASR session, so it is only used on later changes.
    // The gate shares the session's Silero instance (each STT stream opens its own VAD stream on it) so the STT sends
    // DashScope only speech plus a little padding instead of every second of the open microphone.
    const g = cfg.sttGate;
    const stt = qwenSTT({ vocabulary: vocabularyOf(snapshot), gate: g.enabled ? { vad, prerollMs: g.prerollMs, hangoverMs: g.hangoverMs } : null });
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
      llm: new QwenLLM(q, { onUsage: (u) => meter.llm(u) }),
      ...(tts ? { tts } : {}),
      vad,
      turnHandling: {
        turnDetection: new livekit.turnDetector.MultilingualModel(),
        // "adaptive" interruption calls LiveKit Cloud's inference gateway, which a self-hosted server does not have.
        interruption: { mode: "vad" },
        // The LLM starts on the transcript before the turn is confirmed; reused for LLM turns, cancelled on the
        // deterministic routes (IngestAgent.discardPreemptive).
        preemptiveGeneration: { enabled: true },
      },
    });

    ctx.addShutdownCallback(async () => {
      state.turnLog.flush();
      // Logs the last speech counters, flushes the usage queue (this job process's own) and writes the final summary.
      await meter.close();
    });
    meter.start();

    // Tells the page who speaks: with "browser" it reads the transcription aloud itself. Set before session.start so it
    // is on the participant before the first line ("Ready.") is sent.
    await ctx.room.localParticipant?.setAttributes({ [TTS_MODE_ATTRIBUTE]: cfg.ttsProvider });
    // No TTS (AGENT_TTS=browser): the room audio output must be off. With it on, say() throws "trying to generate speech
    // from text without a TTS model" and LLM replies try to run a TTS node. With it off, AgentActivity forwards every
    // say() and LLM reply straight to the `lk.transcription` text stream (no TranscriptionSynchronizer, which only exists
    // when there is an audio output), and the agent state goes speaking → listening as soon as the text is sent.
    await session.start({
      agent,
      room: ctx.room,
      // The person leaving on purpose (closing the session, the tab) closes the session (closeOnDisconnect, the
      // default) and, with deleteRoomOnClose, deletes the room, which ends this job at once and lets the token route
      // (src/app/api/livekit/token/route.ts) start a new session. A network drop does not close it: the room stays for
      // a reconnect, and the idle limit below ends it if nobody comes back.
      inputOptions: { participantIdentity: meta.userId, deleteRoomOnClose: true },
      ...(tts ? {} : { outputOptions: { audioEnabled: false, transcriptionEnabled: true } }),
    });
    agent.attach(session);
    // Cost guards: the session ends by itself after AGENT_MAX_SESSION_MS, or AGENT_IDLE_MS without the person speaking
    // or tapping (agent/session/limits.ts). It says why, then deletes the room, which disconnects the page and ends
    // this job (the shutdown callback above writes the meter's final summary).
    const limits = new SessionLimits({
      maxMs: cfg.maxSessionMs,
      idleMs: cfg.idleMs,
      onEnd: (reason) => {
        void (async () => {
          console.log(`[agent] session ${sessionId} ending: ${reason}`);
          const line = endLine(reason);
          meter.spoken(line);
          try {
            const said = session.say(line, { allowInterruptions: false, addToChatCtx: false });
            await Promise.race([said.waitForPlayout(), new Promise((r) => setTimeout(r, 8_000))]);
          } catch (e) {
            console.warn(`[agent] closing line not said: ${(e as Error).message}`);
          }
          await ctx.deleteRoom().catch((e: Error) => console.warn(`[agent] room not deleted: ${e.message}`));
          ctx.shutdown(reason);
        })();
      },
    });
    state.onActivity = () => limits.activity();
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      if (ev.newState === "speaking") limits.activity();
    });
    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, () => limits.activity());
    ctx.addShutdownCallback(async () => limits.stop());
    limits.start();
    registerIngestRpc(ctx.room, state, agent, () => new Set([meta.userId]));
    tts?.prewarm();
    // A table created or renamed in the web app mid-session: new prompt table list and new STT vocabulary.
    schema.onChange((next) => {
      console.log(`[agent] schema changed to ${next.version}: ${next.tables.length} tables`);
      stt.updateVocabulary(vocabularyOf(next));
      agent.updateInstructions(buildInstructions(next, cfg.timeZone)).catch((e: Error) => console.warn(`[agent] instructions update failed: ${e.message}`));
    });
    // Opened on a held capture (the record button's drawer): it is the open question, and the first line asks it.
    const held = meta.captureId ? await loadHeldCapture(meta.tenantId, meta.captureId, schema.current()).catch((e: Error) => (console.warn(`[agent] held capture ${meta.captureId}: ${e.message}`), null)) : null;
    // The token route creates the room, and so dispatches this job, before the browser joins. The opening event and
    // line reach only the participants already in the room, so they wait for the person. If nobody joins, the idle
    // limit above deletes the room, which ends this wait.
    try {
      await ctx.waitForParticipant(meta.userId);
    } catch (e) {
      console.log(`[agent] session ${sessionId}: nobody joined (${(e as Error).message})`);
      return;
    }
    if (held) {
      state.pending = held.pending;
      state.focus = meta.captureId!;
      state.pushHistory("user", held.pending.transcript);
      state.pushHistory("agent", held.pending.question);
      const { pending, table, data, alternatives } = held;
      publishIngestEvent(ctx.room, ingestEvent({ status: "needs_clarification", turnId: pending.turnId, table, fields: data, confidence: alternatives[0]?.probability ?? null, alternatives, said: pending.question }));
    }
    const first = held?.pending.question ?? "Ready.";
    meter.spoken(first);
    session.say(first, { allowInterruptions: true, addToChatCtx: false });
  },
});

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

