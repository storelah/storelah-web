import assert from "node:assert/strict";
import { test } from "node:test";

import { clientIp } from "../src/http/client-ip";
import { bearerChallenge, inBandAuthBody, isChatGptClient, rateLimitedBody } from "../src/mcp/challenge";
import { clientView, hostOf, scopeWords, UNNAMED_CLIENT } from "../src/mcp/client-view";
import {
  activityApp,
  claudeConnections,
  claudeConnectUrl,
  CONNECT_COPY,
  connectionMoment,
  connectionWhen,
  TOOL_WORDS,
} from "../src/mcp/connected-ais";
import { mcpResourceUrl, OAUTH_SCOPES, SCOPE_READ, SCOPE_WRITE } from "../src/mcp/scopes";

test("the MCP resource is the public origin plus /mcp, and offline_access is spelled out", () => {
  assert.equal(mcpResourceUrl("https://storelah.com/"), "https://storelah.com/mcp");
  assert.equal(mcpResourceUrl("http://localhost:3100"), "http://localhost:3100/mcp");
  assert.deepEqual(OAUTH_SCOPES, [SCOPE_READ, SCOPE_WRITE, "offline_access"]);
});

test("hostOf reads the hostname of an absolute URL without WHATWG URL", () => {
  assert.equal(hostOf("https://claude.ai/oauth/claude-code-client-metadata"), "claude.ai");
  assert.equal(hostOf("http://127.0.0.1:53682/callback"), "127.0.0.1");
  assert.equal(hostOf("https://User:pw@ChatGPT.com/x?y#z"), "chatgpt.com");
  assert.equal(hostOf("http://[::1]:8787/cb"), "[::1]");
  assert.equal(hostOf("cursor://anysphere.cursor-retrieval/oauth/callback"), "anysphere.cursor-retrieval");
  for (const bad of [null, undefined, "", "not a url", "/relative/path"]) assert.equal(hostOf(bad), null);
});

test("a client is named by its metadata host, else by where its codes go; scopes in the person's words", () => {
  assert.deepEqual(
    clientView({
      clientId: "https://claude.ai/oauth/claude-code-client-metadata",
      name: "Claude Code",
      clientDiscoveryId: "cimd",
    }),
    {
      name: "Claude Code",
      host: "claude.ai",
      discovered: true,
    },
  );
  assert.deepEqual(
    clientView({
      clientId: "abc",
      name: " ",
      clientDiscoveryId: null,
      redirectUris: ["https://www.cursor.com/agents/mcp/oauth/callback"],
    }),
    {
      name: UNNAMED_CLIENT,
      host: "www.cursor.com",
      discovered: false,
    },
  );
  assert.equal(
    clientView(
      { clientId: "abc", name: "Cursor", clientDiscoveryId: null, redirectUris: ["https://a.example/cb"] },
      "http://localhost:8787/callback",
    ).host,
    "localhost",
  );
  assert.deepEqual(scopeWords(["data:read", "data:write", "offline_access"]), [
    "Read your apps and entries",
    "Add, change and delete entries",
  ]);
  assert.deepEqual(scopeWords(["offline_access"]), []);
});

test("ChatGPT's in-band challenge: its client ids, the challenge string, single and batch bodies", () => {
  assert.ok(isChatGptClient("https://chatgpt.com/oauth/client.json"));
  assert.ok(isChatGptClient("https://chatgpt.com/oauth/codex/abc_1/client.json"));
  assert.ok(!isChatGptClient("https://chatgpt.com.evil.example/oauth/client.json"));
  const c = bearerChallenge(
    "https://s.example/.well-known/oauth-protected-resource/mcp",
    "insufficient_scope",
    'Needs "write".',
    "data:read data:write",
  );
  assert.equal(
    c,
    'Bearer resource_metadata="https://s.example/.well-known/oauth-protected-resource/mcp", error="insufficient_scope", error_description="Needs write.", scope="data:read data:write"',
  );
  const isWrite = (m: { params?: { name?: unknown } }) => m.params?.name === "add_entry";
  assert.deepEqual(
    inBandAuthBody({ id: 7, method: "tools/call", params: { name: "add_entry" } }, isWrite, "No.", [c], true),
    {
      jsonrpc: "2.0",
      id: 7,
      result: {
        content: [{ type: "text", text: "No." }],
        _meta: { "mcp/www_authenticate": [c] },
        isError: true,
        resultType: "complete",
      },
    },
  );
  const batch = inBandAuthBody(
    [
      { id: 1, method: "tools/call", params: { name: "add_entry" } },
      { id: 2, method: "ping" },
      { method: "notifications/initialized" },
    ],
    isWrite,
    "No.",
    [c],
    false,
  ) as { id: number; error?: unknown }[];
  assert.deepEqual(
    batch.map((x) => [x.id, "error" in x]),
    [
      [1, false],
      [2, true],
    ],
  );
  assert.deepEqual(rateLimitedBody({ error: "Slow down.", retryAfter: 12 }), {
    jsonrpc: "2.0",
    error: { code: -32000, message: "Slow down.", data: { retryAfter: 12 } },
    id: null,
  });
});

test("clientIp: x-real-ip, else the last forwarded hop (the proxy's), never the client's own first hop", () => {
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  assert.equal(clientIp(h({ "x-real-ip": " 203.0.113.9 ", "x-forwarded-for": "1.1.1.1" })), "203.0.113.9");
  assert.equal(clientIp(h({ "x-forwarded-for": "6.6.6.6, 198.51.100.4" })), "198.51.100.4");
  assert.equal(clientIp(h({})), "unknown");
});

test("Connect Claude opens Claude's dialog with the server link encoded; every tool has words", () => {
  assert.equal(
    claudeConnectUrl("https://storelah.com/mcp"),
    "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=storelah&connectorUrl=https%3A%2F%2Fstorelah.com%2Fmcp",
  );
  for (const tool of [
    "list_apps",
    "describe_app",
    "query_entries",
    "aggregate_entries",
    "get_entry",
    "get_profile",
    "search",
    "fetch",
    "add_entry",
    "log_entry",
    "update_entry",
    "delete_entry",
    "change_numbers",
  ])
    assert.ok(TOOL_WORDS[tool], tool);
});

test("a connection's moment: today and yesterday with the time, else the day, with the year only when it isn't this one", () => {
  // 10:00Z is 6 pm in Asia/Kuala_Lumpur; 06:15Z is 2:15 pm.
  const now = new Date("2026-10-23T10:00:00.000Z");
  assert.equal(connectionMoment("2026-10-23T06:15:00.000Z", now), "Today, 2:15 pm");
  assert.equal(connectionMoment(new Date("2026-10-22T01:05:00.000Z"), now), "Yesterday, 9:05 am");
  // 23:30Z on the 21st is already the 22nd in Kuala Lumpur.
  assert.equal(connectionMoment("2026-10-21T23:30:00.000Z", now), "Yesterday, 7:30 am");
  assert.equal(connectionMoment("2026-10-02T06:15:00.000Z", now), "2 Oct");
  assert.equal(connectionMoment("2025-12-31T06:15:00.000Z", now), "31 Dec 2025");
});

test("a connection's dates read as one line in those words, from Date or ISO; a missing one says so", () => {
  const now = new Date("2026-10-23T10:00:00.000Z");
  assert.equal(
    connectionWhen({ connectedAt: "2026-10-02T06:15:00.000Z", lastUsedAt: new Date("2026-10-23T08:02:00.000Z") }, now),
    "Connected 2 Oct · Last used today, 4:02 pm",
  );
  assert.equal(
    connectionWhen({ connectedAt: "2026-10-22T06:15:00.000Z", lastUsedAt: null }, now),
    "Connected yesterday, 2:15 pm · Not used yet",
  );
  assert.equal(connectionWhen({ connectedAt: null, lastUsedAt: null }, now), "Connected · Not used yet");
});

test("an activity row names its app by name, else by slug, and no app as null", () => {
  const names = new Map([["money", "Money"]]);
  assert.equal(activityApp("money", names), "Money");
  assert.equal(activityApp("gone", names), "gone");
  assert.equal(activityApp(null, names), null);
});

test("the Connected AIs copy never names the protocol, and the phone says Connect Claude opens the web", () => {
  for (const [key, text] of Object.entries(CONNECT_COPY)) assert.doesNotMatch(text, /\bMCP\b/, key);
  assert.match(CONNECT_COPY.claudePhone, /on the web/);
  assert.match(CONNECT_COPY.activityNote, /90 days/);
});

test("Claude's connections are the ones named Claude or vouched for by claude.ai", () => {
  assert.deepEqual(claudeConnections(undefined), []);
  const list = [
    { clientId: "c1", name: "Claude", host: "claude.ai" },
    { clientId: "c2", name: "Claude Code", host: null },
    { clientId: "c3", name: "An AI app", host: "claude.ai" },
    { clientId: "c4", name: "An AI app", host: "eu.claude.ai" },
    { clientId: "c5", name: "ChatGPT", host: "chatgpt.com" },
    { clientId: "c6", name: "An AI app", host: "notclaude.ai" },
  ];
  assert.deepEqual(
    claudeConnections(list).map((c) => c.clientId),
    ["c1", "c2", "c3", "c4"],
  );
});
