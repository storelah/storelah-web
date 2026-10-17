// What a voice session changes on the server reaches the query cache (as the capture dock's `invalidateRecords` and the
// held sheet's settle do): each entry the agent saves, confirms, edits, undoes or moves refetches its collection's rows
// and summary, the apps (their bundles, data and components) and Notifications. Voice is pushed over the tabs, so the Apps grid
// and an open app page stay mounted beneath it and would otherwise show the old entries on return. Bursts are thinned to
// one invalidate per collection per second (the last change in a burst is never dropped), and the end of the session
// refetches the apps once more.
//
// Plain TypeScript: useVoiceRoom starts one per session.
import type { QueryClient } from "@tanstack/react-query";

import type { IngestEvent } from "@storelah/shared/voice/contracts";

import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";

import type { VoiceState } from "./session";

/** At most one invalidate per key (a collection, Notifications) in this window. */
export const SYNC_INTERVAL_MS = 1000;

/** Stands for "a collection not known here": every collection is refetched. */
const ANY = "*";

/** The same entry, as `mergeEvent` matches it: by record, else by turn. */
function sameEntry(a: IngestEvent, b: IngestEvent): boolean {
  return (a.record_id != null && a.record_id === b.record_id) || a.turn_id === b.turn_id;
}

function unchanged(a: IngestEvent, b: IngestEvent): boolean {
  return (
    a.status === b.status &&
    a.record_id === b.record_id &&
    a.collection_id === b.collection_id &&
    JSON.stringify(a.fields) === JSON.stringify(b.fields)
  );
}

/**
 * The collections whose entries an event changed (`ANY` when it names none), or none while the entry is still waiting
 * on the person. A move changes both its old collection (from the entry's last event, else every collection) and its new.
 */
export function changedCollections(event: IngestEvent, before?: IngestEvent): string[] {
  const own = event.collection_id ?? ANY;
  switch (event.status) {
    case "saved":
    case "confirmed":
    case "updated":
      return event.record_id ? [own] : [];
    case "undone":
      return [own];
    case "moved": {
      const old = before ? (before.collection_id ?? ANY) : ANY;
      return old === own ? [own] : [old, own];
    }
    default:
      return [];
  }
}

/** The events that are new or changed since `prev`, each with the entry's last event before it. */
export function eventChanges(
  prev: readonly IngestEvent[],
  next: readonly IngestEvent[],
): { event: IngestEvent; before?: IngestEvent }[] {
  const out: { event: IngestEvent; before?: IngestEvent }[] = [];
  for (const event of next) {
    if (prev.includes(event)) continue;
    const before = prev.find((p) => sameEntry(p, event));
    if (before && unchanged(before, event)) continue;
    out.push({ event, before });
  }
  return out;
}

/** Runs each key's work at once, then at most once per `wait`: a call inside the window runs at its end. */
class Throttle {
  #last = new Map<string, number>();
  #pending = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>();

  constructor(private readonly wait: number) {}

  run(key: string, fn: () => void) {
    if (this.#pending.has(key)) {
      this.#pending.get(key)!.run = fn;
      return;
    }
    const since = Date.now() - (this.#last.get(key) ?? -Infinity);
    if (since >= this.wait) {
      this.#last.set(key, Date.now());
      fn();
      return;
    }
    const timer = setTimeout(() => this.#fire(key), this.wait - since);
    this.#pending.set(key, { timer, run: fn });
  }

  #fire(key: string) {
    const p = this.#pending.get(key);
    if (!p) return;
    this.#pending.delete(key);
    this.#last.set(key, Date.now());
    p.run();
  }

  /** Runs whatever is waiting now. */
  flush() {
    for (const [key, p] of [...this.#pending]) {
      clearTimeout(p.timer);
      this.#fire(key);
    }
  }
}

type Source = { subscribe: (cb: () => void) => () => void; getSnapshot: () => Pick<VoiceState, "phase" | "events"> };

/**
 * Follows a session's ingest events into the cache until the returned stop, which runs anything still waiting (and,
 * when the session was live, refetches the apps as its end does).
 */
export function syncVoiceSession(session: Source, client: QueryClient, wait = SYNC_INTERVAL_MS): () => void {
  const throttle = new Throttle(wait);
  let seen = session.getSnapshot();
  let live = seen.phase === "connected";

  const ended = () => {
    live = false;
    throttle.flush();
    void client.invalidateQueries({ queryKey: qk.apps });
  };

  const unsubscribe = session.subscribe(() => {
    const next = session.getSnapshot();
    const prev = seen;
    seen = next;
    if (next.events !== prev.events) {
      const changes = eventChanges(prev.events, next.events);
      for (const { event, before } of changes) {
        for (const id of changedCollections(event, before))
          throttle.run(`records:${id}`, () => void invalidateRecords(client, id === ANY ? undefined : id));
      }
      // The agent keeps a Notifications row for every entry, the ones it asks about too.
      if (changes.length) throttle.run("captures", () => void client.invalidateQueries({ queryKey: qk.captureLogs }));
    }
    if (next.phase === "connected") live = true;
    else if (live && next.phase === "idle") ended();
  });

  return () => {
    unsubscribe();
    if (live) ended();
    else throttle.flush();
  };
}
