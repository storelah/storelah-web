// What "Remind me" hides (store/up-next.ts): each item until its time, kept in kv so a restart keeps it hidden, what
// has run out dropped; Undo shows it again.
import { kv } from "@/lib/kv";
import { useUpNextHidden } from "@/store/up-next";

beforeEach(() => useUpNextHidden.setState({ hidden: {} }));

test("hides an item for its minutes from now, and keeps it in kv", () => {
  const now = Date.parse("2026-11-15T09:41:00+08:00");
  useUpNextHidden.getState().hide("todo:call", 10, now);
  expect(useUpNextHidden.getState().hidden).toEqual({ "todo:call": now + 10 * 60_000 });
  expect(kv.get("storelah:upNextHidden")).toEqual({ "todo:call": now + 10 * 60_000 });
});

test("drops what has run out as another is hidden", () => {
  const now = Date.parse("2026-11-15T09:41:00+08:00");
  useUpNextHidden.getState().hide("a", 10, now);
  useUpNextHidden.getState().hide("b", 60, now + 11 * 60_000);
  expect(Object.keys(useUpNextHidden.getState().hidden)).toEqual(["b"]);
});

test("Undo shows it again", () => {
  useUpNextHidden.getState().hide("todo:call", 30);
  useUpNextHidden.getState().unhide("todo:call");
  expect(useUpNextHidden.getState().hidden).toEqual({});
  expect(kv.get("storelah:upNextHidden")).toEqual({});
});

test("sign-out's clear hides nothing, here or in kv", () => {
  useUpNextHidden.getState().hide("todo:call", 30);
  useUpNextHidden.getState().clear();
  expect(useUpNextHidden.getState().hidden).toEqual({});
  expect(kv.get("storelah:upNextHidden")).toBeNull();
});
