/**
 * What the agent is doing, as the record button's activity ring shows it (src/components/ActivityRing.tsx), in pure
 * rules shared by the page and the voice agent (no React, no network, no LiveKit), so they are tested alone
 * (agent/tests/activity.test.ts).
 *
 * The ring is a read-only status display, not a menu: one wedge per activity, every activity going on highlighted at
 * once (thinking while reading the person's data lights both), and a short live line in the middle.
 *
 *   recording ──────────────────────────────▶ Listening
 *   capture job stage (captures.stage) ─────▶ captureActivity()   transcribing/understanding/filing → Thinking,
 *                                                                  extracting/saving → Saving, each with its own line
 *   voice agent (`agent.activity` stream) ──▶ voiceActivity()     Thinking / Reading / Saving / Fixing / Replying
 *                                        └──▶ ringView() picks or merges them; the dock fades it out when done
 *
 * The agent side publishes its activity through an ActivityTracker: begin/end pairs (and level-triggered `set`) that
 * may overlap, each activity held on screen at least `minHoldMs` so a 20 ms DB read does not flicker.
 */
import { topTwoCaption, type IntentLike } from "./handoff";

/** The ring's wedges, clockwise from the top. */
export const ACTIVITIES = ["listening", "thinking", "reading", "saving", "replying", "fixing"] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Wedge names (also what screen readers hear). */
export const ACTIVITY_LABEL: Record<Activity, string> = {
  listening: "Listening",
  thinking: "Thinking",
  reading: "Reading your data",
  saving: "Saving",
  replying: "Replying",
  fixing: "Fixing an entry",
};

/** The radial menu's numeric item id of each activity (its position + 1). */
export const activityId = (a: Activity) => ACTIVITIES.indexOf(a) + 1;

/** Known activities only, once each, in wedge order. */
export function sortActivities(list: readonly string[]): Activity[] {
  const set = new Set(list);
  return ACTIVITIES.filter((a) => set.has(a));
}

/** Optional detail per activity: the table being read or saved to. */
export type ActivityDetails = Partial<Record<Activity, string>>;

/**
 * The centre line for a set of activities: the most telling one wins (replying, then fixing, saving, reading, thinking,
 * listening). "Saving to Expenses", "Reading Expenses…", "Thinking…".
 */
export function activityLabel(active: readonly Activity[], details: ActivityDetails = {}): string {
  const has = (a: Activity) => active.includes(a);
  if (has("replying")) return "Replying";
  if (has("fixing")) return details.fixing ?? "Fixing your entry…";
  if (has("saving")) return details.saving ? `Saving to ${details.saving}` : "Saving…";
  if (has("reading")) return details.reading ? `Reading ${details.reading}…` : "Reading your data…";
  if (has("thinking")) return details.thinking ?? "Thinking…";
  if (has("listening")) return "Listening";
  return "";
}

/** One state of the ring. `done`: the work is over (a steady highlight, no pulse), about to fade out. */
export type ActivityView = { active: Activity[]; label: string; done?: boolean };

// ---------- A capture on its way (the record button's queue) ----------

/**
 * A capture job's step as GET /api/captures/:id reports it (captures.stage). The job writes each step as it STARTS:
 * transcribing → understanding (the intent) → filing (which app and table) → extracting → saving, or → handing_off.
 * "deciding" and "handed_off" are the names an older job wrote; they are still read.
 */
export type CaptureStep = "transcribing" | "understanding" | "filing" | "extracting" | "saving" | "handing_off" | "deciding" | "handed_off";
/** What a step is working on (GET /api/captures/:id `stageDetail`): the table and app it is filing in or saving to. */
export type StageDetail = { table?: string | null; app?: string | null };

/** What the ring reads of a capture card (src/lib/audio/capture-queue.ts). */
export type CaptureLike = {
  state: "sending" | "thinking" | "filed" | "failed" | "handed_off";
  /** Voice captures are uploaded; typed ones are sent. */
  kind?: "voice" | "text";
  stage?: CaptureStep | null;
  stageDetail?: StageDetail | null;
  intent?: (IntentLike & { handoff: boolean }) | null;
  /** Where it was filed ("Expenses"), once it was. */
  savedTo?: string | null;
};

/** "Expenses": the table a step names, else its app. */
const placeOf = (d: StageDetail | null | undefined) => d?.table || d?.app || null;

/**
 * The step in words, saying what the system is actually doing (never a guess ahead of it): "Working out what you said",
 * "Understanding what you want", "Filing in Expenses", "Filling in the details", "Saving to Expenses",
 * "Handing over to the assistant".
 */
export function stepView(stage: CaptureStep | null | undefined, detail?: StageDetail | null): ActivityView {
  const place = placeOf(detail);
  switch (stage) {
    case "transcribing":
      return { active: ["thinking"], label: "Working out what you said" };
    case "understanding":
    case "deciding":
      return { active: ["thinking"], label: "Understanding what you want" };
    case "filing":
      return { active: ["thinking"], label: place ? `Filing in ${place}` : "Choosing where it goes" };
    case "extracting":
      return { active: ["saving"], label: "Filling in the details" };
    case "saving":
      return { active: ["saving"], label: place ? `Saving to ${place}` : "Saving" };
    case "handing_off":
    case "handed_off":
      return HANDING_OFF;
    default:
      return { active: ["thinking"], label: "Working on it" };
  }
}

const HANDING_OFF: ActivityView = { active: ["thinking"], label: "Handing over to the assistant" };

/** The ring (and the capture card's loader) for a capture the server is working on, from its card state and step. */
export function captureActivity(c: CaptureLike): ActivityView {
  switch (c.state) {
    case "sending":
      return { active: ["thinking"], label: c.kind === "text" ? "Sending" : "Uploading" };
    case "filed": {
      const place = c.savedTo || placeOf(c.stageDetail);
      return { active: ["saving"], label: place ? `Saved to ${place}` : "Saved", done: true };
    }
    case "failed":
      return { active: [], label: "Not saved", done: true };
    case "handed_off":
      return HANDING_OFF;
    default:
      // The intent asked for the assistant before the row was final: on its way there, not being saved (an entry plus a
      // question still being filled in or saved says so).
      if (c.intent?.handoff && c.stage !== "extracting" && c.stage !== "saving" && c.stage !== "filing") return HANDING_OFF;
      return stepView(c.stage, c.stageDetail);
  }
}

// ---------- The voice agent ----------

/** `agent.activity` (agent/contracts.ts AgentActivityEvent), as the page received it. */
export type ActivityEventLike = { active: readonly string[]; label: string };
export type AgentStateLike = "initializing" | "idle" | "listening" | "thinking" | "speaking" | null;

/**
 * The ring while the voice channel is open: the agent's own `agent.activity` events when it sends them, else its
 * `lk.agent.state` (thinking → Thinking, speaking → Replying). The page's own speech (AGENT_TTS=browser) is Replying.
 */
export function voiceActivity(v: {
  connecting: boolean;
  agentJoined: boolean;
  agentState: AgentStateLike;
  event: ActivityEventLike | null;
  browserSpeaking: boolean;
}): ActivityView {
  if (v.connecting || !v.agentJoined) return { active: ["thinking"], label: "Connecting…" };
  let active: Activity[];
  let label: string;
  if (v.event) {
    active = sortActivities(v.event.active);
    label = v.event.label;
  } else {
    active = v.agentState === "thinking" ? ["thinking"] : v.agentState === "speaking" ? ["replying"] : [];
    label = activityLabel(active);
  }
  if (v.browserSpeaking && !active.includes("replying")) {
    active = sortActivities([...active, "replying"]);
    label = activityLabel(active);
  }
  return { active, label: label || activityLabel(active) };
}

// ---------- The ring ----------

export type RingView = ActivityView & { caption: string | null };

/**
 * What the ring shows now, or null when it is closed. Recording wins (Listening); then the voice channel (merged with
 * a capture still being saved, e.g. an entry plus a question: Saving + Thinking); then the capture on its way.
 * `caption`: the intent split ("Question 82% · Entry 14%") once the intent model has answered.
 */
export function ringView(input: { recording: boolean; capture: CaptureLike | null; voice: ActivityView | null }): RingView | null {
  const { recording, capture, voice } = input;
  const caption = capture?.intent ? topTwoCaption(capture.intent.probabilities) || null : null;
  if (recording) return { active: ["listening"], label: "Listening", caption: null };
  if (voice) {
    const job = capture && capture.state === "thinking" ? captureActivity(capture) : null;
    const saving = job && job.active.includes("saving") ? job : null;
    const active = sortActivities([...voice.active, ...(saving?.active ?? [])]);
    const quiet = voice.active.length === 0 || voice.label === "Connecting…";
    return { active, label: saving && quiet ? saving.label : voice.label || activityLabel(active), caption };
  }
  if (capture) return { ...captureActivity(capture), caption };
  return null;
}

/** How long the ring stays on its last state ("Saved to Expenses") before it fades out. */
export const RING_LINGER_MS = 1200;

// ---------- The agent's tracker ----------

export type TrackerTimers = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (t: unknown) => void;
};

const realTimers: TrackerTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
};

/** Activities shorter than this still show for this long, so a fast DB read or a short line does not flicker. */
export const MIN_HOLD_MS = 250;

/**
 * The set of activities going on, from overlapping begin/end pairs. `onChange` gets the sorted set and its centre line
 * whenever either changes (never twice for the same state). An activity ended before `minHoldMs` is kept that long; one
 * begun again meanwhile simply carries on.
 */
export class ActivityTracker {
  readonly #onChange: (active: Activity[], label: string) => void;
  readonly #minHold: number;
  readonly #t: TrackerTimers;
  readonly #count = new Map<Activity, number>();
  readonly #since = new Map<Activity, number>();
  readonly #linger = new Map<Activity, unknown>();
  readonly #details: ActivityDetails = {};
  readonly #levels = new Map<Activity, () => void>();
  #last = "";
  #disposed = false;

  constructor(onChange: (active: Activity[], label: string) => void, opts: { minHoldMs?: number; timers?: TrackerTimers } = {}) {
    this.#onChange = onChange;
    this.#minHold = opts.minHoldMs ?? MIN_HOLD_MS;
    this.#t = opts.timers ?? realTimers;
  }

  /** Activities on screen now, in wedge order. */
  get active(): Activity[] {
    return ACTIVITIES.filter((a) => (this.#count.get(a) ?? 0) > 0 || this.#linger.has(a));
  }

  get label(): string {
    return activityLabel(this.active, this.#details);
  }

  /** Starts an activity (optionally naming its table); the returned function ends it (only once). */
  begin(a: Activity, detail?: string): () => void {
    const n = this.#count.get(a) ?? 0;
    this.#count.set(a, n + 1);
    const lingering = this.#linger.get(a);
    if (lingering !== undefined) {
      this.#t.clearTimeout(lingering);
      this.#linger.delete(a);
    } else if (n === 0) {
      this.#since.set(a, this.#t.now());
    }
    if (detail !== undefined) this.#details[a] = detail;
    this.#emit();
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.#end(a);
    };
  }

  /** Runs `fn` as this activity. */
  async during<T>(a: Activity, fn: () => Promise<T>, detail?: string): Promise<T> {
    const end = this.begin(a, detail);
    try {
      return await fn();
    } finally {
      end();
    }
  }

  /** Level-triggered: on until set off (the agent's speaking state, say). Repeated calls with the same value do nothing. */
  set(a: Activity, on: boolean, detail?: string): void {
    const end = this.#levels.get(a);
    if (on && !end) this.#levels.set(a, this.begin(a, detail));
    else if (!on && end) {
      this.#levels.delete(a);
      end();
    }
  }

  /** Drops everything (the session ended): pending timers are cleared and nothing more is reported. */
  dispose(): void {
    for (const t of this.#linger.values()) this.#t.clearTimeout(t);
    this.#linger.clear();
    this.#count.clear();
    this.#levels.clear();
    this.#disposed = true;
  }

  #end(a: Activity) {
    const n = (this.#count.get(a) ?? 0) - 1;
    if (n > 0) {
      this.#count.set(a, n);
      return;
    }
    this.#count.delete(a);
    const held = this.#t.now() - (this.#since.get(a) ?? 0);
    if (held >= this.#minHold) {
      this.#drop(a);
      return;
    }
    this.#linger.set(
      a,
      this.#t.setTimeout(() => {
        this.#linger.delete(a);
        this.#drop(a);
      }, this.#minHold - held),
    );
  }

  #drop(a: Activity) {
    this.#since.delete(a);
    delete this.#details[a];
    this.#emit();
  }

  #emit() {
    if (this.#disposed) return;
    const active = this.active;
    const label = activityLabel(active, this.#details);
    const key = `${active.join(",")}|${label}`;
    if (key === this.#last) return;
    this.#last = key;
    this.#onChange(active, label);
  }
}
