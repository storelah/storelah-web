/**
 * The text/event-stream parser (packages/shared/src/capture/sse.ts) against what GET /api/captures/:id/events sends
 * (`retry: 1000`, `data: <view>` per change, `: heartbeat`) and the edge cases of a streamed fetch: frames split across
 * chunks anywhere (inside a line, between CR and LF), CRLF and CR line ends, multi-line data, ids and named events.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSseParser, type SseEvent } from "../src/capture/sse";

function run(chunks: string[], end = true) {
  const events: SseEvent[] = [];
  const retries: number[] = [];
  const p = createSseParser(
    (e) => events.push(e),
    (ms) => retries.push(ms),
  );
  for (const c of chunks) p.feed(c);
  if (end) p.end();
  return { events, retries };
}

test("sse: the capture stream: retry, heartbeats and one event per data frame", () => {
  const { events, retries } = run([
    'retry: 1000\n\n: heartbeat\n\ndata: {"status":"processing"}\n\n: heartbeat\n\ndata: {"status":"saved"}\n\n',
  ]);
  assert.deepEqual(retries, [1000]);
  assert.deepEqual(events, [{ data: '{"status":"processing"}' }, { data: '{"status":"saved"}' }]);
});

test("sse: a frame split across chunks at every position gives the same events", () => {
  const stream = 'event: stage\nid: 7\ndata: {"a":1}\ndata: {"b":2}\n\n: heartbeat\n\ndata: done\n\n';
  const whole = run([stream]).events;
  assert.deepEqual(whole, [
    { event: "stage", id: "7", data: '{"a":1}\n{"b":2}' },
    { id: "7", data: "done" },
  ]);
  for (let i = 1; i < stream.length; i++)
    assert.deepEqual(run([stream.slice(0, i), stream.slice(i)]).events, whole, `split at ${i}`);
  assert.deepEqual(run([...stream]).events, whole, "one character at a time");
});

test("sse: CRLF and lone CR line ends, also with the CR and LF in different chunks", () => {
  assert.deepEqual(run(["data: one\r\n\r\ndata: two\r\rdata: three\r\n", "\r\n"]).events, [
    { data: "one" },
    { data: "two" },
    { data: "three" },
  ]);
  assert.deepEqual(run(["data: x\r", "\ndata: y\r", "\n\r", "\n"]).events, [{ data: "x\ny" }]);
});

test("sse: multi-line data, empty data and the one optional space after the colon", () => {
  assert.deepEqual(run(["data:a\ndata:  b\ndata\n\n"]).events, [{ data: "a\n b\n" }]);
  assert.deepEqual(run(["data:\n\n"]).events, [{ data: "" }]);
});

test("sse: comments, unknown fields and frames with no data dispatch nothing", () => {
  assert.deepEqual(run([": heartbeat\n\nevent: ping\n\nfoo: bar\n\nid: 3\n\n"]).events, []);
  // The id set by a data-less frame is still the last event id.
  assert.deepEqual(run(["id: 3\n\ndata: x\n\n"]).events, [{ id: "3", data: "x" }]);
});

test("sse: retry takes digits only", () => {
  assert.deepEqual(run(["retry: 2500\nretry: soon\nretry: -1\nretry:\n\n"]).retries, [2500]);
});

test("sse: an event not ended by a blank line is dropped at end(); without end() it waits", () => {
  assert.deepEqual(run(["data: whole\n\ndata: cut"]).events, [{ data: "whole" }]);
  assert.deepEqual(run(["data: partial\n"], false).events, []);
});

test("sse: a leading byte order mark is skipped", () => {
  assert.deepEqual(run(["﻿data: x\n\n"]).events, [{ data: "x" }]);
});
