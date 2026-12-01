// Home following a capture (src/features/home/follow.ts, `poc.html` v70 micGlide): to the app once it is decided, for a
// capture made here and now, coming forward from a page pushed over Home or from Notifications.
import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { FOLLOW_WITHIN_MS, bringHomeForward, followSlug } from "@/features/home/follow";

const routed = { table: "Personal", app: "To-do", appSlug: "todo", collectionId: "col-1" };
const card = (over: Partial<CaptureCard>): CaptureCard => ({
  key: "c1",
  kind: "voice",
  heard: "call the dentist",
  state: "thinking",
  createdAt: 1_000,
  ...over,
});

describe("followSlug", () => {
  it("follows once the app is decided (the card's last stage), not before", () => {
    expect(followSlug(card({ state: "sending" }), 0, 2_000)).toBeNull();
    expect(followSlug(card({ stage: "transcribing" }), 0, 2_000)).toBeNull();
    expect(followSlug(card({ stage: "understanding" }), 0, 2_000)).toBeNull();
    // A held entry's closest table is no decision.
    expect(followSlug(card({ stage: "filing", stageDetail: routed }), 0, 2_000)).toBeNull();
    expect(followSlug(card({ stage: "routed", stageDetail: routed }), 0, 2_000)).toBe("todo");
    expect(followSlug(card({ stage: "saving", stageDetail: routed }), 0, 2_000)).toBe("todo");
  });

  it("follows a saved capture to the app it was saved in", () => {
    const saved = card({
      state: "filed",
      result: { collection: { appSlug: "expenses" } } as CaptureCard["result"],
    });
    expect(followSlug(saved, 0, 2_000)).toBe("expenses");
  });

  it("never follows one that ended without a save, one reported late, one from before, or one long sent", () => {
    expect(followSlug(card({ state: "failed", stage: "routed", stageDetail: routed }), 0, 2_000)).toBeNull();
    expect(followSlug(card({ stage: "routed", stageDetail: routed, late: true }), 0, 2_000)).toBeNull();
    expect(followSlug(card({ stage: "routed", stageDetail: routed }), 1_001, 2_000)).toBeNull();
    expect(followSlug(card({ stage: "routed", stageDetail: routed }), 0, 1_000 + FOLLOW_WITHIN_MS + 1)).toBeNull();
  });

  it("never follows a change (round 76): it runs to Saved where it is", () => {
    expect(followSlug(card({ stage: "saving", stageDetail: routed, recordId: "rec-1" }), 0, 2_000)).toBeNull();
    const changed = card({
      state: "filed",
      result: {
        collection: { appSlug: "expenses" },
        changed: { recordId: "rec-1" },
      } as unknown as CaptureCard["result"],
    });
    expect(followSlug(changed, 0, 2_000)).toBeNull();
  });

  it("has nothing to follow when the step names no app", () => {
    expect(followSlug(card({ stage: "routed", stageDetail: { table: "Personal" } }), 0, 2_000)).toBeNull();
  });
});

describe("bringHomeForward", () => {
  const nav = (o: { index?: number; shellFocused?: boolean; tab?: "apps" | "notifications" } = {}) => {
    const shell = { dispatch: jest.fn(), isFocused: () => o.shellFocused ?? true };
    const routes = [{ name: "apps" }, { name: "notifications" }];
    const tabs = {
      dispatch: jest.fn(),
      navigate: jest.fn(),
      getParent: () => shell,
      getState: () => ({ index: o.tab === "notifications" ? 1 : 0, routes }),
    };
    const home = { dispatch: jest.fn(), getState: () => ({ index: o.index ?? 0 }), getParent: () => tabs };
    return { home, tabs };
  };

  it("does nothing when Home is in front", () => {
    const { home, tabs } = nav({ index: 1 });
    expect(bringHomeForward(home, true)).toBe(true);
    expect(home.dispatch).not.toHaveBeenCalled();
    expect(tabs.navigate).not.toHaveBeenCalled();
  });

  it("pops a page pushed over Home and brings the Apps tab back", () => {
    const { home, tabs } = nav({ index: 1 });
    expect(bringHomeForward(home, false)).toBe(true);
    expect(home.dispatch).toHaveBeenCalledWith({ type: "POP_TO_TOP" });
    expect(tabs.navigate).toHaveBeenCalledWith("apps");
  });

  it("brings the Apps tab back with nothing to pop", () => {
    const { home, tabs } = nav({ index: 0 });
    expect(bringHomeForward(home, false)).toBe(true);
    expect(home.dispatch).not.toHaveBeenCalled();
    expect(tabs.navigate).toHaveBeenCalledWith("apps");
  });

  it("stays on Notifications (round 75): the capture said there stays there", () => {
    const { home, tabs } = nav({ index: 1, tab: "notifications" });
    expect(bringHomeForward(home, false)).toBe(false);
    expect(home.dispatch).not.toHaveBeenCalled();
    expect(tabs.navigate).not.toHaveBeenCalled();
  });

  it("stays put under a screen over the tabs (Settings, a sheet)", () => {
    const { home, tabs } = nav({ index: 1, shellFocused: false });
    expect(bringHomeForward(home, false)).toBe(false);
    expect(home.dispatch).not.toHaveBeenCalled();
    expect(tabs.navigate).not.toHaveBeenCalled();
  });
});
