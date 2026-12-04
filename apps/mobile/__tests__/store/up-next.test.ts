// What Done hides (store/up-next.ts): each item until the day is over, kept in kv so a restart keeps it hidden, what has
// run out dropped; Undo shows it again. And the apps "Show items from" leaves out.
import { kv } from "@/lib/kv";
import { endOfDay, useUpNextHidden } from "@/store/up-next";

beforeEach(() => useUpNextHidden.setState({ hidden: {}, off: {} }));

test("keeps what Done hid in kv", () => {
  const now = new Date(2026, 10, 15, 9, 41).getTime();
  useUpNextHidden.getState().clearToday("todo:call", now);
  expect(kv.get("storelah:upNextHidden")).toEqual({ "todo:call": new Date(2026, 10, 16).getTime() });
});

test("drops what has run out as another is hidden", () => {
  useUpNextHidden.getState().clearToday("a", new Date(2026, 10, 15, 9, 41).getTime());
  useUpNextHidden.getState().clearToday("b", new Date(2026, 10, 16, 9, 41).getTime());
  expect(Object.keys(useUpNextHidden.getState().hidden)).toEqual(["b"]);
});

test("Undo shows it again", () => {
  useUpNextHidden.getState().clearToday("todo:call");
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
  useUpNextHidden.getState().clearToday("todo:call");
  useUpNextHidden.getState().setOff({ todo: true });
  useUpNextHidden.getState().clear();
  expect(useUpNextHidden.getState()).toMatchObject({ hidden: {}, off: {} });
  expect(kv.get("storelah:upNextHidden")).toBeNull();
  expect(kv.get("storelah:upNextOff")).toBeNull();
});
