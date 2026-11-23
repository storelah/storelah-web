// What Later and Done hide (store/up-next.ts): each item until its time, kept in kv so a restart keeps it hidden, what
// has run out dropped; Undo shows it again. And the apps "Show items from" leaves out.
import { kv } from "@/lib/kv";
import { endOfDay, useUpNextHidden } from "@/store/up-next";

beforeEach(() => useUpNextHidden.setState({ hidden: {}, off: {} }));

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

test("Done on an alert hides it until the day is over, on the phone's clock", () => {
  const now = new Date(2026, 10, 15, 9, 41).getTime();
  useUpNextHidden.getState().clearToday("finance:plan", now);
  expect(useUpNextHidden.getState().hidden["finance:plan"]).toBe(new Date(2026, 10, 16).getTime());
  expect(endOfDay(new Date(2026, 10, 15, 23, 59).getTime())).toBe(new Date(2026, 10, 16).getTime());
});

test("keeps the apps Show items from leaves out, in kv", () => {
  useUpNextHidden.getState().setOff({ todo: true });
  expect(useUpNextHidden.getState().off).toEqual({ todo: true });
  expect(kv.get("storelah:upNextOff")).toEqual({ todo: true });
});

test("sign-out's clear hides and leaves out nothing, here or in kv", () => {
  useUpNextHidden.getState().hide("todo:call", 30);
  useUpNextHidden.getState().setOff({ todo: true });
  useUpNextHidden.getState().clear();
  expect(useUpNextHidden.getState()).toMatchObject({ hidden: {}, off: {} });
  expect(kv.get("storelah:upNextHidden")).toBeNull();
  expect(kv.get("storelah:upNextOff")).toBeNull();
});
