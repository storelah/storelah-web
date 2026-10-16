import { Storage } from "expo-sqlite/kv-store";

import type { OutboxItem } from "@storelah/shared/capture/outbox-core";
import type { CaptureQueueDeps, UploadReply } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { createOutboxStore, outboxKey } from "@/features/capture/outbox-store";
import { createMobileQueue, onCaptureChanged } from "@/features/capture/queue";
import { getCapture, uploadCapture } from "@/features/capture/transport";
import { onAuthLost } from "@/lib/api/client";
import { usePendingStore } from "@/store/pending";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: () => "better-auth.session_token=abc" } }));

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const item = (key: string, over: Partial<OutboxItem> = {}): OutboxItem => ({
  key,
  kind: "text",
  text: "nasi lemak",
  createdAt: 1,
  state: "pending",
  attempts: 0,
  nextAttemptAt: 1,
  leaseUntil: 0,
  ...over,
});

describe("outbox store", () => {
  it("keeps one list per user, updates in place and wipes only that user's", async () => {
    const a = createOutboxStore("user-a");
    const b = createOutboxStore("user-b");
    await a.put(item("k1"));
    await a.put(item("k2"));
    await b.put(item("k3"));
    expect((await a.all()).map((i) => i.key)).toEqual(["k1", "k2"]);
    expect((await b.all()).map((i) => i.key)).toEqual(["k3"]);

    expect(await a.update("k1", (cur) => ({ ...cur, state: "uploaded", captureId: "c1" }))).toMatchObject({
      state: "uploaded",
    });
    // Declined: the item as it was. Missing: null.
    expect(await a.update("k2", () => null)).toMatchObject({ key: "k2", state: "pending" });
    expect(await a.update("nope", (cur) => cur)).toBeNull();
    expect(await a.pendingCount()).toBe(1);

    await a.delete("k2");
    expect((await a.all()).map((i) => i.key)).toEqual(["k1"]);
    await a.wipe();
    expect(await a.all()).toEqual([]);
    expect(await b.all()).toHaveLength(1);
  });

  it("never writes audio bytes into the list", async () => {
    const s = createOutboxStore("user-a");
    await s.put(item("k1", { kind: "voice", text: undefined, audio: new ArrayBuffer(8) }));
    const raw = JSON.parse((await Storage.getItem(outboxKey("user-a"))) ?? "[]") as OutboxItem[];
    expect(raw[0].audio).toBeUndefined();
  });
});

describe("mobile capture queue", () => {
  afterEach(() => usePendingStore.getState().clear());

  function setup() {
    const uploads: OutboxItem[] = [];
    let push: ((data: string) => void) | null = null;
    const transport: CaptureQueueDeps["transport"] = {
      upload: jest.fn(async (i: OutboxItem): Promise<UploadReply> => {
        uploads.push(i);
        return { status: 202, json: { captureId: "cap-1" } };
      }),
      get: jest.fn(async () => ({ status: 200, view: null })),
    };
    const follow: CaptureQueueDeps["follow"] = {
      open: (_id, on) => {
        push = on.message;
        return () => {};
      },
    };
    const clock: CaptureQueueDeps["clock"] = {
      now: () => 1_000,
      sleep: () => new Promise(() => {}),
      online: () => new Promise(() => {}),
      visible: async () => {},
    };
    const made = createMobileQueue("user-a", {
      transport,
      follow,
      clock,
      randomBytes: (n) => new Uint8Array(n).fill(7),
    });
    return { ...made, uploads, send: (view: unknown) => push?.(JSON.stringify(view)) };
  }

  const view = (over: Partial<CaptureResponse> & { status?: string }): CaptureResponse =>
    ({
      capture: {
        id: "cap-1",
        status: over.status ?? "processing",
        transcript: "nasi lemak",
        entries: [],
        decision: {},
      },
      ...over,
    }) as unknown as CaptureResponse;

  it("stores a typed entry, sends it scoped to the app, follows it to saved", async () => {
    const { queue, store, uploads, send } = setup();
    const events: boolean[] = [];
    const off = onCaptureChanged((d) => events.push(d.final));

    await queue.submit({ kind: "text", text: "nasi lemak", appId: "app-1" });
    await flush();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ kind: "text", text: "nasi lemak", appId: "app-1" });
    expect(uploads[0].key).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(queue.snapshot()[0]).toMatchObject({ state: "thinking", captureId: "cap-1" });
    expect((await store.all())[0]).toMatchObject({ state: "uploaded", captureId: "cap-1" });

    send(view({ stage: "routed", stageDetail: { app: "Money", table: "Expenses", collectionId: "col-1" } }));
    await flush();
    expect(queue.snapshot()[0]).toMatchObject({ state: "filed", routed: true });
    expect(queue.pending()).toEqual([{ captureId: "cap-1", collectionId: "col-1", heard: "nasi lemak" }]);

    send(view({ status: "saved", collection: { id: "col-1" } as CaptureResponse["collection"] }));
    await flush();
    expect(await store.all()).toEqual([]);
    expect(queue.pending()).toEqual([]);
    expect(events).toEqual([false, true]);
    off();
  });
});

describe("a closed queue", () => {
  it("never sends again: a sender waking from its retry stops, keeps the entry, and announces nothing", async () => {
    let wake: () => void = () => {};
    const replies: UploadReply[] = [{ status: 0, json: null }];
    const upload = jest.fn(
      async (): Promise<UploadReply> => replies.shift() ?? { status: 202, json: { captureId: "c" } },
    );
    const made = createMobileQueue("user-close", {
      transport: { upload, get: jest.fn(async () => ({ status: 200, view: null })) },
      follow: { open: () => null },
      clock: {
        now: () => 1_000,
        sleep: () => new Promise<void>((resolve) => (wake = resolve)),
        online: () => new Promise(() => {}),
        visible: async () => {},
      },
      randomBytes: (n) => new Uint8Array(n).fill(9),
    });
    const events: boolean[] = [];
    const off = onCaptureChanged((d) => events.push(d.final));

    await made.queue.submit({ kind: "text", text: "nasi lemak" });
    await flush();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(made.queue.snapshot()[0]).toMatchObject({ state: "sending", waiting: "offline" });

    made.close();
    wake();
    await flush();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(made.queue.snapshot()[0]).toMatchObject({ state: "sending", waiting: "signed-out" });
    expect(await made.store.all()).toHaveLength(1);
    expect(events).toEqual([]);
    off();
    await made.store.wipe();
  });

  it("ends its open event streams and does not poll", async () => {
    let shut = 0;
    let push: ((data: string) => void) | null = null;
    const get = jest.fn(async () => ({ status: 200, view: null }));
    const made = createMobileQueue("user-close-2", {
      transport: { upload: jest.fn(async () => ({ status: 202, json: { captureId: "cap-9" } })), get },
      follow: {
        open: (_id, on) => {
          push = on.message;
          return () => void shut++;
        },
      },
      clock: {
        now: () => 1_000,
        sleep: () => new Promise(() => {}),
        online: () => new Promise(() => {}),
        visible: async () => {},
      },
      randomBytes: (n) => new Uint8Array(n).fill(3),
    });
    await made.queue.submit({ kind: "text", text: "teh tarik" });
    await flush();
    expect(push).not.toBeNull();
    made.close();
    await flush();
    expect(shut).toBe(1);
    expect(get).not.toHaveBeenCalled();
    await made.store.wipe();
  });
});

describe("uploadCapture", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("posts JSON {text, appId, key} with the cookie, x-client and x-capture-key", async () => {
    const fetchMock = jest.fn(
      async () => new Response(JSON.stringify({ captureId: "c9" }), { status: 202, headers: { "retry-after": "5" } }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const reply = await uploadCapture(item("key-12345", { appId: "app-1" }));
    expect(reply).toEqual({ status: 202, json: { captureId: "c9" }, retryAfter: "5" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/capture$/);
    const headers = init.headers as Headers;
    expect(headers.get("x-capture-key")).toBe("key-12345");
    expect(headers.get("x-client")).toBe("ios");
    expect(headers.get("cookie")).toBe("better-auth.session_token=abc");
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual({ text: "nasi lemak", appId: "app-1", key: "key-12345" });
  });

  it("ends the session on a 401 (as apiFetch does) and still hands the queue the answer", async () => {
    const lost = jest.fn();
    const off = onAuthLost(lost);
    globalThis.fetch = jest.fn(
      async () => new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 }),
    ) as unknown as typeof fetch;
    expect(await uploadCapture(item("key-12345"))).toEqual({
      status: 401,
      json: { error: "Sign in again." },
      retryAfter: null,
    });
    expect(await getCapture("cap-1")).toEqual({ status: 401, view: null });
    expect(lost).toHaveBeenCalledTimes(2);
    off();
  });

  it("leaves appId out when the dock has no app", async () => {
    const fetchMock = jest.fn(async () => new Response("{}", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await uploadCapture(item("key-12345"));
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({ text: "nasi lemak", key: "key-12345" });
  });
});
