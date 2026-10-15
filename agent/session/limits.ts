/**
 * How long one voice session may run: every open session streams the microphone to a paid realtime speech-to-text
 * model and keeps an agent job busy, so a session ends by itself after AGENT_MAX_SESSION_MS in all (default 10
 * minutes), or after AGENT_IDLE_MS without the person speaking or tapping (default 2 minutes). The worker
 * (agent/main.ts) says a short closing line and closes the room when `onEnd` fires. Timers are injectable for tests
 * (agent/tests/session-limits.test.ts).
 */

export type SessionEndReason = "max_duration" | "idle";

export type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const realTimers: Timers = {
  set: (fn, ms) => {
    const t = setTimeout(fn, ms);
    // Never keeps the job process alive by itself.
    t.unref?.();
    return t;
  },
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** The closing line said before the room closes. */
export const endLine = (reason: SessionEndReason) =>
  reason === "idle" ? "I haven't heard anything for a while, so I'm closing this session. Tap the mic to start again." : "This session has reached its time limit. Tap the mic to start a new one.";

export class SessionLimits {
  #max: unknown = null;
  #idle: unknown = null;
  #ended = false;

  constructor(
    private readonly opts: { maxMs: number; idleMs: number; onEnd: (reason: SessionEndReason) => void; timers?: Timers },
  ) {}

  private get timers() {
    return this.opts.timers ?? realTimers;
  }

  /** Starts both clocks. A limit of 0 or less is off. */
  start(): void {
    if (this.opts.maxMs > 0) this.#max = this.timers.set(() => this.#end("max_duration"), this.opts.maxMs);
    this.activity();
  }

  /** The person spoke or tapped: the idle clock starts again. */
  activity(): void {
    if (this.#ended || this.opts.idleMs <= 0) return;
    if (this.#idle !== null) this.timers.clear(this.#idle);
    this.#idle = this.timers.set(() => this.#end("idle"), this.opts.idleMs);
  }

  /** Stops both clocks (the session closed for another reason). */
  stop(): void {
    this.#ended = true;
    if (this.#max !== null) this.timers.clear(this.#max);
    if (this.#idle !== null) this.timers.clear(this.#idle);
    this.#max = this.#idle = null;
  }

  get ended(): boolean {
    return this.#ended;
  }

  #end(reason: SessionEndReason) {
    if (this.#ended) return;
    this.stop();
    this.opts.onEnd(reason);
  }
}
