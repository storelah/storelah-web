/**
 * The capture queue (packages/shared/src/capture/queue-core.ts) on a fake store, transport, event stream and clock:
 * every card state (sending, waiting offline / limited / signed out, thinking, routed then filed, held, filed, failed,
 * NEEDS_NOTICE, discarded, each ending read as its Notifications row), resume of what the outbox still holds, expiry,
 * the stream-to-poll fallback and pending rows.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCaptureQueue, MAX_STREAMS, NEEDS_NOTICE, ownedStore, STREAM_SILENCE_MS, type CaptureQueueDeps, type CaptureLook, type UploadReply } from "../src/capture/queue-core";
import { unsavedOf } from "../src/capture/capture-stage";
import { MAX_AGE_MS, newItem, type OutboxItem } from "../src/capture/outbox-core";
import type { CaptureResponse } from "../src/domain/dto";
import { notificationOf } from "../src/logs/notification";

const T0 = 1_700_000_000_000;
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

function view(
  status: string,
  extra: Partial<CaptureResponse> & { transcript?: string; decision?: Record<string, unknown>; error?: string; collectionId?: string } = {},
): CaptureResponse {
  const { transcript = "nasi lemak five ringgit", decision = {}, error = null, collectionId = null, ...rest } = extra;
  return { capture: { id: "c1", status, transcript, decision, error, collectionId } as unknown as CaptureResponse["capture"], ...rest };
}

/**
 * `items`: an outbox shared with another setup (one browser); `owner`: the signed-in user it is read as (ownedStore);
 * `byte`: what its random keys are made of, so two setups on one outbox make different keys.
 */
function setup(opts: { stream?: boolean; items?: Map<string, OutboxItem>; owner?: string; byte?: number } = {}) {
  let now = T0;
  const timers: { at: number; resolve: () => void }[] = [];
  let onlineWaiters: (() => void)[] = [];
  const items = opts.items ?? new Map<string, OutboxItem>();
  const uploads: UploadReply[] = [];
  const looks: CaptureLook[] = [];
  const events: boolean[] = [];
  const streams: { id: string; message: (d: string) => void; error: (closed: boolean) => void; closed: boolean }[] = [];
  let woken = 0;
  let sent = 0;
  let gets = 0;
  const store: CaptureQueueDeps["store"] = {
    all: async () => [...items.values()],
    put: async (i) => void items.set(i.key, i),
    update: async (key, fn) => {
      const cur = items.get(key);
      if (!cur) return null;
      const next = fn(cur);
      if (!next) return cur;
      items.set(key, next);
      return next;
    },
    delete: async (key) => void items.delete(key),
  };
  const q = createCaptureQueue({
    store: opts.owner ? ownedStore(store, opts.owner) : store,
    transport: {
      upload: async () => {
        sent++;
        return uploads.shift() ?? { status: 0, json: null };
      },
      get: async () => {
        gets++;
        const look = looks.shift();
        if (!look) throw new Error("offline");
        return look;
      },
    },
    follow: {
      open(id, on) {
        if (opts.stream === false) return null;
        const s = { id, ...on, closed: false };
        streams.push(s);
        return () => void (s.closed = true);
      },
    },
    emit: (e) => events.push(e.final),
    clock: {
      now: () => now,
      sleep: (ms) => new Promise<void>((resolve) => timers.push({ at: now + ms, resolve })),
      online: () => new Promise<void>((resolve) => onlineWaiters.push(resolve)),
      visible: async () => {},
    },
    randomBytes: (n) => new Uint8Array(n).fill(opts.byte ?? 7),
    wake: () => void woken++,
  });
  const advance = async (ms: number) => {
    const end = now + ms;
    await flush();
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = Math.max(now, t.at);
      t.resolve();
      await flush();
    }
    now = end;
    await flush();
  };
  const goOnline = async () => {
    const w = onlineWaiters;
    onlineWaiters = [];
    w.forEach((r) => r());
    await flush();
  };
  const card = () => q.snapshot()[0];
  const push = async (v: CaptureResponse, i = streams.length - 1) => {
    streams[i].message(JSON.stringify(v));
    await flush();
  };
  return { q, items, uploads, looks, events, streams, advance, goOnline, card, push, counts: () => ({ woken, sent, gets }), setNow: (t: number) => (now = t) };
}

const accepted: UploadReply = { status: 202, json: { captureId: "c1" } };

test("queue: a typed entry is sending at once, thinking once accepted, then filed and forgotten", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "kopi two fifty" });
  assert.equal(t.q.snapshot().length, 1);
  assert.equal(t.card().state, "sending");
  assert.equal(t.card().heard, "kopi two fifty");
  await t.advance(0);
  assert.equal(t.card().state, "thinking");
  assert.equal(t.card().captureId, "c1");
  assert.equal(t.items.get(t.card().key)?.state, "uploaded");
  assert.deepEqual(t.events, [false]);
  assert.ok(t.q.isFollowing("c1"));
  await t.push(view("processing", { stage: "understanding", transcript: "kopi two fifty" }));
  assert.equal(t.card().stage, "understanding");
  await t.push(view("saved", { collection: { id: "col", key: "k", label: "Spend", appSlug: "money", appName: "Money", fields: [] } }));
  assert.equal(t.card().state, "filed");
  assert.equal(t.card().result?.capture.status, "saved");
  assert.equal(t.items.size, 0);
  assert.deepEqual(t.events, [false, true]);
  assert.equal(t.streams[0].closed, true);
  assert.ok(!t.q.isFollowing("c1"));
});

function uploads(t: ReturnType<typeof setup>, ...r: UploadReply[]) {
  t.uploads.push(...r);
}

test("queue: a voice entry stores its audio before sending, the card states it as sending", async () => {
  const t = setup();
  await t.q.submit({ kind: "voice", audio: { arrayBuffer: async () => new ArrayBuffer(10), type: "" } });
  assert.equal(t.card().state, "sending");
  const stored = [...t.items.values()][0];
  assert.equal(stored.kind, "voice");
  assert.equal(stored.mime, "audio/wav");
  assert.equal(stored.audio?.byteLength, 10);
  assert.ok(stored.leaseUntil > T0);
  assert.equal(t.counts().woken, 1);
});

test("queue: a recording in a file is stored by its path, never read into the outbox", async () => {
  const t = setup();
  let sent: OutboxItem | undefined;
  const original = t.items.set.bind(t.items);
  t.items.set = (k, v) => ((sent ??= v), original(k, v));
  await t.q.submit({ kind: "voice", file: { uri: "file:///rec.wav", type: "audio/wav" }, appId: "app-1" });
  const stored = sent!;
  assert.equal(stored.kind, "voice");
  assert.equal(stored.audioUri, "file:///rec.wav");
  assert.equal(stored.audio, undefined);
  assert.equal(stored.mime, "audio/wav");
  assert.equal(stored.appId, "app-1");
  await t.advance(0);
  uploads(t, accepted);
  await t.goOnline();
  const after = [...t.items.values()][0];
  assert.equal(after.state, "uploaded");
  assert.equal(after.audioUri, undefined);
});

test("queue: offline waits and retries, the connection coming back sends it at once", async () => {
  const t = setup();
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  assert.equal(t.card().state, "sending");
  assert.equal(t.card().waiting, "offline");
  assert.equal(t.card().error, "No connection.");
  assert.equal(t.counts().woken, 2);
  uploads(t, accepted);
  await t.goOnline();
  assert.equal(t.card().state, "thinking");
  assert.equal(t.card().waiting, undefined);
  assert.equal(t.counts().sent, 2);
});

test("queue: over the rate limit waits out Retry-After even when online", async () => {
  const t = setup();
  uploads(t, { status: 429, json: { error: "Slow down." }, retryAfter: "30" });
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  assert.equal(t.card().waiting, "limited");
  assert.equal(t.card().error, "Slow down.");
  uploads(t, accepted);
  await t.goOnline();
  await t.advance(29_000);
  assert.equal(t.counts().sent, 1);
  await t.advance(1_000);
  assert.equal(t.counts().sent, 2);
  assert.equal(t.card().state, "thinking");
});

test("queue: refused for the week's quota, the card says so (quota), and loses it once accepted", async () => {
  const t = setup();
  uploads(t, { status: 429, json: { error: "Weekly limit.", quota: true }, retryAfter: "30" });
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  assert.equal(t.card().waiting, "limited");
  assert.equal(t.card().quota, true);
  uploads(t, accepted);
  await t.advance(30_000);
  assert.equal(t.card().state, "thinking");
  assert.equal(t.card().quota, undefined);
  assert.equal(t.card().late, undefined);
});

test("queue: one held back on an earlier visit is sent quietly once its time comes, then reported late", async () => {
  const t = setup();
  const held: OutboxItem = { ...newItem({ kind: "text", text: "lim" }, "k-lim", T0), limitedUntil: T0 + 10_000, error: "Weekly limit." };
  t.items.set(held.key, held);
  await t.q.resume();
  await t.advance(9_000);
  assert.equal(t.q.snapshot().length, 0);
  uploads(t, accepted);
  await t.advance(1_000);
  assert.equal(t.card().state, "thinking");
  assert.equal(t.card().late, true);
});

test("queue: signed out keeps the entry and stops; rejected fails and drops it", async () => {
  const t = setup();
  uploads(t, { status: 401, json: { error: "Sign in." } });
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(60_000);
  assert.equal(t.card().waiting, "signed-out");
  assert.equal(t.counts().sent, 1);
  assert.equal(t.items.size, 1);

  const r = setup();
  uploads(r, { status: 400, json: { error: "Too long." } });
  await r.q.submit({ kind: "text", text: "x" });
  await r.advance(0);
  assert.equal(r.card().state, "failed");
  assert.equal(r.card().error, "Too long.");
  assert.equal(r.items.size, 0);
});

test("queue: an entry left unsent by one account is never shown or sent under the next one on the same outbox", async () => {
  const outbox = new Map<string, OutboxItem>();
  const a = setup({ items: outbox, owner: "user-a" });
  uploads(a, { status: 401, json: { error: "Sign in." } });
  await a.q.submit({ kind: "text", text: "Outbox leak probe" });
  await a.advance(0);
  assert.equal(a.card().waiting, "signed-out");
  const [kept] = [...outbox.values()];
  assert.equal(kept.owner, "user-a");

  // Another account signs in on this browser: A's entry is neither sent, shown, expired nor deleted for them.
  const b = setup({ items: outbox, owner: "user-b", byte: 8 });
  uploads(b, accepted);
  await b.q.resume();
  await b.advance(60_000);
  assert.equal(b.counts().sent, 0);
  assert.deepEqual(b.q.snapshot(), []);
  assert.equal(outbox.get(kept.key)?.state, "pending");
  // B's own entry is B's.
  await b.q.submit({ kind: "text", text: "mine" });
  assert.equal([...outbox.values()].find((i) => i.text === "mine")?.owner, "user-b");

  // A signs in again: it goes out then.
  const again = setup({ items: outbox, owner: "user-a" });
  uploads(again, accepted);
  await again.q.resume();
  await again.advance(0);
  assert.equal(again.counts().sent, 1);
  assert.equal(again.card().heard, "Outbox leak probe");
  assert.equal(again.card().state, "thinking");
});

test("queue: an outbox entry stored before owners were recorded is still sent by whoever is signed in", async () => {
  const outbox = new Map<string, OutboxItem>([["legacy-key", newItem({ kind: "text", text: "old" }, "legacy-key", T0)]]);
  const t = setup({ items: outbox, owner: "user-a" });
  uploads(t, accepted);
  await t.q.resume();
  await t.advance(0);
  assert.equal(t.counts().sent, 1);
});

test("queue: routed keeps the card working and adds a pending row; it is filed only when the save lands", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  await t.push(view("processing", { stage: "routed", stageDetail: { table: "Spend", app: "Money", appSlug: "money", collectionId: "col" } }));
  assert.equal(t.card().state, "thinking");
  assert.equal(t.card().stage, "routed");
  assert.deepEqual(t.q.pending(), [{ captureId: "c1", collectionId: "col", heard: "nasi lemak five ringgit" }]);
  await t.push(view("processing", { stage: "saving", stageDetail: { collectionId: "col" } }));
  assert.equal(t.card().state, "thinking");
  assert.equal(t.card().stage, "saving");
  await t.push(view("saved", { collection: { id: "col", key: "k", label: "Spend", appSlug: "money", appName: "Money", fields: [] } }));
  assert.deepEqual(t.q.pending(), []);
  assert.equal(t.q.snapshot().length, 1);
  assert.equal(t.card().state, "filed");
  assert.deepEqual(t.events, [false, true]);
});

test("queue: routed then held for its details never says saved: the one card ends needing details", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  const key = t.card().key;
  await t.push(view("processing", { stage: "routed", stageDetail: { collectionId: "col" } }));
  assert.notEqual(t.card().state, "filed");
  await t.push(view("needs_confirmation", { decision: { unfilled: "amount" } }));
  assert.equal(t.q.snapshot().length, 1);
  const last = t.q.snapshot()[0];
  assert.equal(last.key, key);
  assert.equal(last.state, "failed");
  assert.equal(last.error, NEEDS_NOTICE);
  assert.equal(last.needs, "details");
  assert.equal(last.held, false);
  assert.deepEqual(t.q.pending(), []);
});

test("queue: routed then held for a number that reads two ways needs details, not a place", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  await t.push(view("processing", { stage: "routed", stageDetail: { collectionId: "col" } }));
  await t.push(view("needs_confirmation", { decision: { decimalsRecovered: [{ field: "amount", from: 1299, to: 12.99 }] }, collectionId: "col" }));
  const last = t.q.snapshot()[0];
  assert.equal(last.needs, "details");
  assert.equal(last.held, false);
  assert.deepEqual(unsavedOf(last), { state: "needs", text: "Add details" });
});

test("queue: held (not sure where it goes) and failed settle in place; recheck shows the settled outcome", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  await t.push(view("needs_confirmation"));
  assert.equal(t.card().state, "failed");
  assert.equal(t.card().held, true);
  assert.equal(t.card().needs, "choose");
  assert.equal(t.card().error, NEEDS_NOTICE);
  assert.doesNotMatch(t.card().error ?? "", /confirm|held/i);
  t.looks.push({ status: 200, view: view("confirmed") });
  await t.q.recheck(t.card().key);
  assert.equal(t.card().state, "filed");
  assert.equal(t.card().held, false);

  const f = setup();
  uploads(f, accepted);
  await f.q.submit({ kind: "text", text: "x" });
  await f.advance(0);
  await f.push(view("failed", { error: "Model down." }));
  assert.equal(f.card().state, "failed");
  assert.equal(f.card().error, "Model down.");
  assert.equal(f.card().needs, undefined);
});

test("queue: a held entry the person discards (in the held drawer, or from Notifications) reads Discarded, not as a failure", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  // The server keeps the held reason on the capture when it is discarded.
  const reason = "Not sure where this goes: Spend looks closest (40%). Check it and save, or pick another table.";
  await t.push(view("needs_confirmation", { error: reason }));
  assert.equal(t.card().needs, "choose");
  t.looks.push({ status: 200, view: view("discarded", { error: reason }) });
  await t.q.recheck(t.card().key);
  const c = t.card();
  assert.equal(c.state, "failed");
  assert.equal(c.discarded, true);
  assert.equal(c.needs, undefined);
  assert.equal(c.held, false);
  // Nothing more to say: not the held reason, not a failure's.
  assert.equal(c.error, undefined);
  assert.deepEqual(unsavedOf(c), { state: "discarded", text: "Discarded" });
});

test("queue: a card that ends without a save reads as its Notifications row: the same state and the same words", async () => {
  const spend = { id: "col", key: "k", label: "Spend", appSlug: "money", appName: "Money", fields: [] };
  const endings = [
    view("needs_confirmation"),
    view("needs_confirmation", { decision: { unfilled: "nothing_found" }, collectionId: "col", collection: spend }),
    // A number that reads two ways, held in the table it was routed to: its details, not where it goes.
    view("needs_confirmation", { decision: { decimalsRecovered: [{ field: "amount", from: 1299, to: 12.99 }] }, collectionId: "col", collection: spend }),
    view("discarded"),
    view("failed", { error: "Model down." }),
    // A status this client does not know yet.
    view("expired"),
  ];
  for (const v of endings) {
    const t = setup();
    uploads(t, accepted);
    await t.q.submit({ kind: "text", text: "x" });
    await t.advance(0);
    await t.push(v);
    const { capture, collection } = v;
    const row = notificationOf({ status: capture.status, appName: collection?.appName ?? null, collectionId: capture.collectionId, decision: capture.decision, entries: capture.entries });
    assert.deepEqual(unsavedOf(t.card()), { state: row.state, text: row.status }, capture.status);
  }
});

test("queue: a failure the server gave no reason for says only that it couldn't save", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  await t.push(view("failed"));
  assert.equal(t.card().state, "failed");
  assert.equal(t.card().error, undefined);
  assert.deepEqual(unsavedOf(t.card()), { state: "failed", text: "Couldn't save" });
});

test("queue: a stream silent for 3 s is given up for polling", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(0);
  t.looks.push({ status: 200, view: view("processing", { stage: "understanding" }) }, { status: 200, view: view("saved") });
  await t.advance(STREAM_SILENCE_MS - 1);
  assert.equal(t.counts().gets, 0);
  await t.advance(1);
  assert.equal(t.streams[0].closed, true);
  assert.equal(t.counts().gets, 1);
  assert.equal(t.card().stage, "understanding");
  await t.advance(450);
  assert.equal(t.card().state, "filed");
  assert.equal(t.items.size, 0);
});

test("queue: a message keeps the stream; a reconnect restarts the silence; closed for good falls back at once", async () => {
  const t = setup();
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  await t.advance(2_000);
  await t.push(view("processing", { stage: "understanding" }));
  await t.advance(5_000);
  assert.equal(t.streams[0].closed, false);
  t.streams[0].error(false);
  await t.advance(STREAM_SILENCE_MS);
  assert.equal(t.streams[0].closed, true);

  const c = setup();
  uploads(c, accepted);
  await c.q.submit({ kind: "text", text: "x" });
  await c.advance(0);
  c.looks.push({ status: 404, view: null });
  c.streams[0].error(true);
  await c.advance(0);
  assert.equal(c.card().state, "failed");
  assert.equal(c.card().error, "This entry is no longer there.");
});

test("queue: no stream polls; stream slots are capped at MAX_STREAMS", async () => {
  const t = setup({ stream: false });
  uploads(t, accepted);
  await t.q.submit({ kind: "text", text: "x" });
  t.looks.push({ status: 200, view: view("saved") });
  await t.advance(0);
  assert.equal(t.counts().gets, 1);
  assert.equal(t.card().state, "filed");

  const s = setup();
  const closes = Array.from({ length: MAX_STREAMS }, (_, i) => s.q.openCaptureStream(`c${i}`, { message: () => {}, giveUp: () => {} }));
  assert.ok(closes.every(Boolean));
  assert.equal(s.q.openCaptureStream("more", { message: () => {}, giveUp: () => {} }), null);
  closes[0]?.();
  assert.notEqual(s.q.openCaptureStream("more", { message: () => {}, giveUp: () => {} }), null);
});

test("queue: resume reports what the outbox holds: sent but unfinished, rejected, unsent, expired", async () => {
  const t = setup();
  const sentItem: OutboxItem = { ...newItem({ kind: "text", text: "sent" }, "k-sent", T0), state: "uploaded", captureId: "c9" };
  const rejected: OutboxItem = { ...newItem({ kind: "text", text: "bad" }, "k-bad", T0), state: "rejected", error: "Too long." };
  const unsent: OutboxItem = { ...newItem({ kind: "text", text: "new" }, "k-new", T0), nextAttemptAt: T0 + 60_000 };
  const old: OutboxItem = newItem({ kind: "text", text: "old" }, "k-old", T0 - MAX_AGE_MS - 1);
  const limited: OutboxItem = { ...newItem({ kind: "text", text: "lim" }, "k-lim", T0), limitedUntil: T0 + 10_000 };
  for (const i of [sentItem, rejected, unsent, old, limited]) t.items.set(i.key, i);
  uploads(t, { status: 202, json: { captureId: "c10" } });
  await t.q.resume();
  await t.advance(0);
  const by = (k: string) => t.q.snapshot().find((c) => c.key === k);
  assert.equal(by("k-sent")?.state, "thinking");
  assert.equal(by("k-sent")?.late, true);
  assert.equal(by("k-bad")?.state, "failed");
  assert.equal(by("k-bad")?.error, "Too long.");
  assert.equal(by("k-new")?.state, "thinking");
  // Held back by the server: kept, and quiet on a later visit (no card until it is sent).
  assert.equal(by("k-lim"), undefined);
  assert.ok(t.items.has("k-lim"));
  assert.equal(by("k-old"), undefined);
  assert.ok(!t.items.has("k-old") && !t.items.has("k-bad"));
  assert.equal(t.counts().sent, 1);
  // A second resume does not follow what is already followed.
  const opened = t.streams.length;
  await t.q.resume();
  await t.advance(0);
  assert.equal(t.streams.filter((s) => s.id === "c9").length, 1);
  assert.ok(t.streams.length >= opened);
  t.q.dismiss("k-bad");
  assert.equal(by("k-bad"), undefined);
});
