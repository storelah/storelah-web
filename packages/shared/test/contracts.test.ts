import assert from "node:assert/strict";
import { test } from "node:test";

import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import {
  CONTRACTS,
  type CaptureView,
  type ComponentDataResponse,
  type ContractName,
  type MeResponse,
  type OverviewDataResponse,
  type PageFilter as PageFilterSchema,
  type QueryOf,
  type QuotaUsage,
  type RequestOf,
  type TablePage as TablePageSchema,
} from "../src/api/contracts";
import {
  ApiError,
  classifyStatus,
  errorMessage,
  PRERELEASE_MESSAGE,
  SIGN_IN_MESSAGE,
  ValidationFailure,
} from "../src/api/errors";
import { routes } from "../src/api/routes";
import type { CaptureResponse, MeDTO, QuotaUsageDTO } from "../src/domain/dto";
import type { ComponentDataByType, OverviewData, SingleComponentData, TablePage } from "../src/records/component-data";
import type { PageFilter } from "../src/records/filters";
import type { ComponentType } from "../src/registry/components";

const at = "2026-10-15T03:41:28.123Z";
const day = "2026-10-15";
const uuid = "0b7f6a52-3c1d-4e8f-9a0b-1c2d3e4f5a6b";
const field = {
  id: uuid,
  key: "amount",
  label: "Amount",
  type: "currency",
  options: {},
  required: false,
  description: "",
  position: 0,
};
const app = {
  id: uuid,
  slug: "spending",
  name: "Spending",
  description: "",
  color: null,
  themed: false,
  icon: null,
  iconColor: null,
  createdAt: at,
};
const collection = {
  id: uuid,
  appId: uuid,
  key: "expenses",
  label: "Expenses",
  description: "",
  dateFieldKey: "date",
  recordCount: 12,
  position: 0,
  createdAt: at,
  fields: [field],
};
const capture = {
  id: uuid,
  kind: "text",
  transcript: "nasi lemak, five ringgit",
  status: "saved",
  stage: null,
  collectionId: uuid,
  recordIds: [uuid],
  error: null,
  appId: uuid,
  updatedAt: at,
  createdAt: at,
};
const template = {
  slug: "spending",
  name: "Spending",
  description: "",
  goodFor: "",
  story: "",
  examples: [],
  category: "money",
  starter: true,
  color: "blue",
  icon: null,
  iconColor: null,
  authorName: "Storelah",
  isDefault: true,
  isMine: false,
  status: "published",
  adoptCount: 4,
  collections: 1,
  components: 3,
  componentTypes: ["table"],
  createdAt: at,
  updatedAt: at,
  publishedAt: at,
};
const page = { rows: [{ id: uuid, seq: 1, data: { amount: 5 }, source: "form" }], nextCursor: null };
const filters = [{ collectionId: uuid, collection: "expenses", field: "category", kind: "select", values: ["food"] }];

// One per contract: the mapped type makes a missing route a type error, and RequestOf / QueryOf type each request and
// query (a route without a body or query takes none).
const FIXTURES: { [K in ContractName]: { request?: RequestOf<K>; query?: QueryOf<K>; response: unknown } } = {
  authGet: { response: { session: { id: "s" }, user: { id: "u" } } },
  authPost: { request: { provider: "google", callbackURL: "/" }, response: { url: "https://accounts.google.com" } },
  prereleasePass: { request: { code: "early" }, response: { ok: true, next: "/apps" } },
  waitlist: { request: { email: "a@b.co" }, response: { ok: true, alreadyJoined: false } },
  activity: { request: { seconds: 60 }, response: null },
  appPatch: { request: { color: "red", name: "Money" }, response: { ok: true } },
  appDelete: { request: { name: "Spending" }, response: { ok: true } },
  componentOrder: { request: { ids: [uuid] }, response: { ok: true } },
  designView: {
    request: { request: "spend by week" },
    response: { kind: "blocks", title: "Weekly", config: {}, preview: {}, example: false, collection },
  },
  saveView: { request: { title: "Weekly", config: { collection: "expenses" } }, response: { id: uuid } },
  build: { request: { id: uuid, message: { id: "m1", role: "user", parts: [] } }, response: { type: "text-delta" } },
  capture: {
    request: { text: "kopi, two fifty", key: "abcdefgh12" },
    response: { captureId: uuid, status: "processing", duplicate: false },
  },
  captureWarm: { response: null },
  captureGet: { response: { capture, stage: null, transcript: "nasi lemak" } },
  captureAction: {
    request: { action: "confirm", entries: [{ amount: 5 }] },
    response: { ok: true, recordIds: [uuid], collectionId: uuid, entries: [{ amount: 5 }], fields: [field] },
  },
  captureEvents: { response: { capture } },
  captureAudio: { response: new Uint8Array([82, 73, 70, 70]) },
  captures: {
    query: { cursor: "abc", app: uuid },
    response: {
      rows: [
        {
          ...capture,
          appName: "Spending",
          appSlug: "spending",
          appIcon: "wallet",
          appIconColor: null,
          collectionLabel: "Expenses",
        },
      ],
      nextCursor: null,
      now: at,
    },
  },
  notifications: {
    query: { cursor: "abc" },
    response: {
      rows: [
        {
          type: "capture",
          ...capture,
          appName: "Spending",
          appSlug: "spending",
          appIcon: "wallet",
          appIconColor: null,
          collectionLabel: "Expenses",
        },
        {
          type: "notice",
          id: uuid,
          kind: "row_added",
          appId: uuid,
          appName: "Expenses",
          appSlug: "expenses",
          appIcon: null,
          appIconColor: null,
          recordId: uuid,
          what: "Salary",
          amount: 330_000,
          reason: null,
          date: "2026-11-25",
          shownAt: at,
          text: "RM 3,300 Salary added",
        },
      ],
      nextCursor: null,
      now: at,
      unsaved: 0,
    },
  },
  records: { request: { collectionId: uuid, data: { amount: 5 } }, response: { ok: true, id: uuid } },
  recordsRestore: { request: { batchId: uuid }, response: { restored: 2 } },
  recordGet: {
    response: {
      collectionId: uuid,
      row: { id: uuid, seq: 1, data: { amount: 5 }, source: "form", createdAt: at, updatedAt: at },
    },
  },
  recordUpdate: { request: { data: { status: "paid" } }, response: { ok: true, id: uuid } },
  collectionRows: {
    query: { cursor: "x", f: ["category:food"], period: "this_month", sort: "amount:desc" },
    response: { ...page, matched: 2 },
  },
  recordsDelete: { request: { ids: [uuid] }, response: { batchId: uuid, count: 1 } },
  fieldAdd: { request: { label: "Tip", type: "currency", currency: "MYR" }, response: { ok: true, field } },
  fieldRemove: { response: { ok: true, key: "tip", removedComponents: [], clearedRecords: 3 } },
  fieldContext: { request: { description: "Tip left on top of the bill" }, response: { ok: true, field } },
  componentRows: { query: { f: ["category:food"] }, response: page },
  componentUpcoming: {
    query: { after: uuid },
    response: {
      rows: [{ id: uuid, title: "TNB", date: "2026-10-17", time: null, status: "unpaid", overdue: false, total: 3 }],
      nextCursor: uuid,
    },
  },
  componentDelete: { response: { ok: true } },
  templates: { query: { detail: "1" }, response: { templates: [{ ...template, spec: {} }], mine: [] } },
  templateCreate: { request: { appSlug: "spending" }, response: { template, warnings: [], skipped: [] } },
  template: { response: { template: { ...template, spec: {} }, warnings: [] } },
  templateDelete: { response: { ok: true } },
  templateAdopt: { response: { slug: "spending-2", name: "Spending" } },
  templateSetup: {
    request: { answers: { salary: 3300, payday: 25, commitments: [], keep: 20 }, clientKey: "setup-3f9c1e20" },
    response: { slug: "finance", name: "Expenses" },
  },
  templatePublish: { response: { template } },
  templateUnpublish: { response: { template: { ...template, status: "draft", publishedAt: null } } },
  models: {
    response: {
      models: ["qwen3.8-max"],
      default: "qwen3.8-max",
      quotas: [{ id: "qwen3.8-max", used: 1, left: 9, exhausted: false }],
    },
  },
  livekitToken: { request: { captureId: uuid }, response: { url: "wss://lk", token: "jwt", room: "r1" } },
  me: {
    response: {
      signedIn: true,
      admitted: true,
      gate: true,
      user: { id: "u", name: "Jie", email: "j@x.co", image: null, role: "user" },
      readOnly: false,
      usage: [{ quota: "build", label: "App builds", used: 1, limit: 20, resetsAt: at }],
      aiConsentAt: null,
      tourSeenAt: null,
      expensesOfferedAt: null,
    },
  },
  meConsent: { response: { ok: true } },
  meTour: { response: { ok: true } },
  meExpensesOffer: { response: { ok: true } },
  deleteUser: { request: {}, response: { success: true } },
  apps: { response: { apps: [{ ...app, collections: [collection] }] } },
  app: {
    response: {
      app,
      collections: [collection],
      components: [{ id: uuid, type: "table", version: 1, title: "Entries", config: {}, position: 0, valid: true }],
      theme: { name: null, chart: ["#000"], tokens: { accent: "#000" } },
      views: ["overview", "data", "recordings", "structure"],
      today: day,
    },
  },
  appSpec: { response: { spec: { collections: [] }, warnings: [], skipped: [] } },
  appData: {
    query: { f: ["category:food"] },
    response: {
      components: {
        [uuid]: { ok: true, data: { value: 5, previous: null } },
        x: { ok: false, error: "Unknown collection x" },
      },
      today: day,
      filters,
    },
  },
  componentData: { response: { type: "form", version: 1, data: null, today: day, filters: [] } },
  collectionSummary: {
    response: {
      total: 4,
      pending: [{ captureId: uuid, transcript: "teh" }],
      today: { rows: [{ id: uuid, seq: 4, data: { amount: 2 }, source: "voice" }], sum: 2 },
    },
  },
  conversations: { response: { conversations: [{ id: uuid, title: "Gym log", updatedAt: at }] } },
  conversation: {
    response: { id: uuid, title: "Gym log", templateSlug: null, messages: [{ id: "m1", role: "user" }] },
  },
  connections: {
    response: {
      connections: [
        {
          clientId: "https://claude.ai/oauth/claude-code-client-metadata",
          name: "Claude Code",
          host: "claude.ai",
          allows: ["Read your apps and entries"],
          connectedAt: at,
          lastUsedAt: null,
        },
      ],
      activity: [
        {
          id: uuid,
          clientName: "Claude Code",
          tool: "list_apps",
          what: "Looked at your apps",
          appSlug: null,
          ok: true,
          at,
        },
      ],
    },
  },
  connectionDisconnect: {
    request: { clientId: "https://claude.ai/oauth/claude-code-client-metadata" },
    response: { disconnected: true },
  },
  connectionActivityClear: { response: { cleared: 3 } },
  money: {
    response: {
      facts: {
        today: day,
        state: {
          firstStart: "2026-09-25",
          setupOn: "2026-09-25",
          paydays: [{ from: "2026-09-25", day: 25, sourceId: uuid, anchors: [] }],
          moved: {},
        },
        sources: [
          {
            id: uuid,
            name: "Salary",
            day: 25,
            startsPayMonth: true,
            steps: [{ from: "2026-09-25", amount: 330_000 }],
            until: null,
            nextNatural: "2026-10-25",
          },
        ],
        moneyIn: [{ id: uuid, what: "Salary", amount: 330_000, date: "2026-09-25" }],
        spending: [{ date: day, amount: 1400 }],
        commitments: [{ id: uuid, what: "Rent", amount: 75_000, day: "last", from: "2026-09-25", until: null }],
        plan: [{ id: uuid, from: "2026-09-25", keep: 20 }],
        postings: [{ recordId: uuid, sourceId: uuid, natural: "2026-09-25", kind: "repeat", of: null }],
        trashed: { commitments: [], plan: [] },
      },
    },
  },
  numbers: {
    request: { command: { kind: "newAmount", sourceId: uuid, from: "2026-10-25", amount: 350_000 } },
    response: { ok: true, changed: true },
  },
  homeNow: {
    response: {
      day: "2026-11-15",
      entries: [
        {
          id: `${uuid}:overdue:${uuid}`,
          appSlug: "todo",
          appName: "To-do",
          emoji: "📝",
          rule: "overdue",
          kind: "overdue",
          when: "13 Nov",
          late: true,
          subject: "Fix the login bug on Android",
          detail: "Work",
          recordId: uuid,
          collectionId: uuid,
          doneField: "done",
        },
      ],
      cards: [
        { appSlug: "todo", appName: "To-do", templateSlug: "todo", figure: "4", caption: "due today", pill: "1 overdue" },
        { appSlug: "gym", appName: "Gym", templateSlug: null, figure: null, caption: null, pill: null },
      ],
    },
  },
};

const errorsOf = (schema: TSchema, v: unknown) =>
  [...Value.Errors(schema, v)].map((e) => `${e.path} ${e.message}`).join("; ");

test("every contract names a method, a path, a request (or null for none) and a response", () => {
  for (const [name, k] of Object.entries(CONTRACTS)) {
    assert.match(k.method, /^(GET|POST|PUT|PATCH|DELETE)$/, name);
    assert.match(k.path, /^\/api\//, name);
    assert.ok("request" in k, `${name}: request must be a schema or null`);
    assert.ok(k.response, `${name}: response`);
    if (k.method === "GET") assert.equal(k.request, null, `${name}: a GET has no body`);
  }
  assert.ok(Object.keys(CONTRACTS).length >= 46);
});

test("one fixture of each route passes its schemas", () => {
  for (const name of Object.keys(CONTRACTS) as ContractName[]) {
    const k: { request: TSchema | null; query?: TSchema; response: TSchema } = CONTRACTS[name];
    const f = FIXTURES[name];
    if (k.request) assert.ok(Value.Check(k.request, f.request), `${name} request: ${errorsOf(k.request, f.request)}`);
    else assert.equal(f.request, undefined, `${name} has no request body`);
    if (k.query) assert.ok(Value.Check(k.query, f.query ?? {}), `${name} query: ${errorsOf(k.query, f.query)}`);
    assert.ok(Value.Check(k.response, f.response), `${name} response: ${errorsOf(k.response, f.response)}`);
  }
});

test("timestamps are ISO strings, days are YYYY-MM-DD", () => {
  const me = FIXTURES.me.response as { usage: { resetsAt: unknown }[] };
  for (const bad of [new Date(at), "15/10/2026", "2026-10-15"]) {
    const v = { ...me, usage: [{ ...me.usage[0], resetsAt: bad }] };
    assert.equal(Value.Check(CONTRACTS.me.response, v), false, String(bad));
  }
  assert.ok(
    Value.Check(CONTRACTS.conversations.response, {
      conversations: [{ id: "c", title: "", updatedAt: "2026-10-15T11:41:28+08:00" }],
    }),
  );
  assert.equal(Value.Check(CONTRACTS.appData.response, { components: {}, today: at, filters: [] }), false);
});

test("the id-list and action checks match the routes", () => {
  const order = CONTRACTS.componentOrder.request;
  assert.equal(Value.Check(order, { ids: [] }), false);
  assert.equal(Value.Check(order, { ids: ["not-a-uuid"] }), false);
  assert.equal(Value.Check(order, { ids: Array.from({ length: 201 }, () => uuid) }), false);
  assert.equal(Value.Check(order, {}), false);
  const del = CONTRACTS.recordsDelete.request;
  assert.ok(Value.Check(del, { ids: Array.from({ length: 500 }, () => uuid) }));
  assert.equal(Value.Check(del, { ids: [] }), false);
  assert.equal(Value.Check(del, { ids: Array.from({ length: 501 }, () => uuid) }), false);
  assert.equal(Value.Check(del, { ids: [uuid, "not-a-uuid"] }), false);
  const action = CONTRACTS.captureAction.request;
  assert.ok(Value.Check(action, { action: "discard" }));
  assert.equal(Value.Check(action, { action: "save" }), false);
  assert.equal(Value.Check(action, {}), false);
  // An edit may move the entry to another table, named by its id, as the route checks it.
  const edit = CONTRACTS.recordUpdate.request;
  assert.ok(Value.Check(edit, { data: {}, collectionId: uuid }));
  assert.equal(Value.Check(edit, { data: {}, collectionId: "personal" }), false);
});

test("error bodies and the client error map", () => {
  assert.ok(Value.Check(ApiError, { error: "Slow down.", retryAfter: 30, quota: true }));
  for (const v of [
    { ok: false, errors: ["Fill in at least one field."] },
    { ok: false, error: "Column not found." },
    { error: "x", errors: ["x"] },
  ]) {
    assert.ok(Value.Check(ValidationFailure, v));
  }
  assert.equal(classifyStatus(401, { error: SIGN_IN_MESSAGE }), "signIn");
  assert.equal(classifyStatus(403, { error: PRERELEASE_MESSAGE }), "invite");
  assert.equal(classifyStatus(403, { error: "Read-only." }), "readOnly");
  assert.equal(classifyStatus(409, { error: "A reply is still running." }), "conflict");
  assert.equal(classifyStatus(429, { error: "Too many tries. Wait a few minutes." }), "limited");
  assert.equal(classifyStatus(503, null), "retry");
  assert.equal(classifyStatus(400, { error: "That code isn't right." }), "error");
  assert.equal(errorMessage({ error: "That code isn't right." }), "That code isn't right.");
  assert.equal(errorMessage({ ok: false, errors: ["Fill in at least one field."] }), "Fill in at least one field.");
  assert.equal(errorMessage("<html>", "Offline"), "Offline");
});

test("route builders", () => {
  assert.equal(
    routes.appData("my app", { f: ["category:food", "paid:true"] }),
    "/api/apps/my%20app/data?f=category%3Afood&f=paid%3Atrue",
  );
  assert.equal(routes.captureEvents(uuid), `/api/captures/${uuid}/events`);
  assert.equal(routes.captures({ cursor: null, app: uuid }), `/api/captures?app=${uuid}`);
  assert.equal(routes.notifications({ cursor: "abc" }), "/api/notifications?cursor=abc");
  assert.equal(routes.componentRows("c1", { cursor: "n", f: [] }), "/api/components/c1/rows?cursor=n");
  assert.equal(
    routes.collectionRows("c1", {
      cursor: "n",
      q: "nasi",
      f: ["category:food", "paid:true"],
      period: "this_month",
      sort: "amount:desc",
    }),
    "/api/collections/c1/rows?cursor=n&q=nasi&f=category%3Afood&f=paid%3Atrue&period=this_month&sort=amount%3Adesc",
  );
  assert.equal(
    routes.collectionRows("c1", { order: "added", q: null, period: null, sort: null, f: [] }),
    "/api/collections/c1/rows?order=added",
  );
  assert.equal(routes.templates({ detail: true }), "/api/templates?detail=1");
  assert.equal(routes.auth("/get-session"), "/api/auth/get-session");
});

test("component data covers every component type", () => {
  const keys: Same<keyof ComponentDataByType, ComponentType> = true;
  const single: SingleComponentData<"goal"> = {
    type: "goal",
    version: 1,
    data: { value: 3, pace: 0.5 },
    today: day,
    filters: [],
  };
  const overview: OverviewData = {
    components: { a: { ok: true, data: null }, b: { ok: false, error: "x" } },
    today: day,
    filters: [],
  };
  assert.ok(keys);
  assert.ok(Value.Check(CONTRACTS.componentData.response, single));
  assert.ok(Value.Check(CONTRACTS.appData.response, overview));
});

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// Compile-time guards: `pnpm -F @storelah/shared typecheck` fails as soon as a wire DTO and its schema drift apart.
type Assignable<A, B> = [A] extends [B] ? true : false;
export const dtoMatchesSchema: [
  Assignable<MeDTO, Static<typeof MeResponse>>,
  Assignable<CaptureResponse, Static<typeof CaptureView>>,
  Assignable<TablePage, Static<typeof TablePageSchema>>,
  Assignable<PageFilter, Static<typeof PageFilterSchema>>,
  Assignable<OverviewData, Static<typeof OverviewDataResponse>>,
  Assignable<SingleComponentData, Static<typeof ComponentDataResponse>>,
  Assignable<QuotaUsageDTO, Static<typeof QuotaUsage>>,
] = [true, true, true, true, true, true, true];

// RequestOf and QueryOf resolve to the schema's type, or `undefined` for a route without a body or query.
export const requestOfWorks: [
  Same<RequestOf<"recordsDelete">, { ids: string[] }>,
  Same<RequestOf<"deleteUser">, { callbackURL?: string }>,
  Same<RequestOf<"me">, undefined>,
  Same<QueryOf<"captures">, { cursor?: string; app?: string }>,
  Same<QueryOf<"appData">, { f?: string[] }>,
  Same<QueryOf<"me">, undefined>,
] = [true, true, true, true, true, true];

test("a capture may carry the entry it changes, and its view the change made (round 76)", () => {
  assert.ok(Value.Check(CONTRACTS.capture.request, { text: "make it 15", recordId: "5b0d3c1e-7a3f-4d55-9c1b-2f6e8a9b0c11" }));
  const view = {
    capture: { id: "c1", kind: "voice", transcript: "make it 15", status: "saved", stage: null, collectionId: null, recordIds: [], error: null, appId: null, updatedAt: "2026-12-01T00:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z" },
    outcome: "changed",
    changed: { recordId: "r1", name: "Chicken rice", collectionId: "t1", table: "Expenses", app: "Expenses", appSlug: "expenses", before: { amount: 12 }, after: { amount: 15 }, applied: true },
  };
  assert.ok(Value.Check(CONTRACTS.captureGet.response, view));
});
