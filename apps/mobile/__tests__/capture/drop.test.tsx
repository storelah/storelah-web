// A capture lands in its poster on Home's Shelf (board v92, round 69): the toss's arc (fly.ts arcOf, arcAt), the chip
// tossed from the card into the poster's figure while the card fades, the poster's bounce and the row marked to open into
// place as it lands (round 94, no colour), Reduce Motion's fade with no toss, and the old flight anywhere but the Shelf.
import { act, render } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { useDrops } from "@/features/capture/DropChip";
import { ARC_END_SCALE, ARC_RISE, BOUNCE_MS, BOUNCE_SCALE, LIFT_SCALE, arcAt, arcOf } from "@/features/capture/fly";
import { JobCardStack, chipTitle, shelfPoster } from "@/features/capture/JobCardStack";
import { FINISH_MS } from "@/features/capture/progress";
import { nextBinTargetId, useBinTargets } from "@/store/bin-targets";
import { FILED_REST_MS } from "@/store/dock";
import { useHomeStore } from "@/store/home";
import { ROW_IN_WINDOW_MS, rowInOf, useRowIn } from "@/store/row-in";

const CARD = { x: 20, y: 600, width: 350, height: 90 };
jest.mock("@/ui/measure", () => ({
  measureInWindow: jest.fn(async () => ({ x: 20, y: 600, width: 350, height: 90 })),
}));

const card = (c: Partial<CaptureCard>): CaptureCard =>
  ({
    key: "k",
    kind: "voice",
    heard: "call the dentist today at 4pm",
    state: "filed",
    createdAt: 0,
    late: false,
    stage: "saving",
    stageDetail: { appSlug: "todo" },
    result: {
      capture: { recordIds: ["rec-1"], entries: [{ what: "Call the dentist" }] },
      collection: { appSlug: "todo", label: "Personal", fields: [{ key: "what", type: "text" }] },
    },
    ...c,
  }) as unknown as CaptureCard;

const pulse = () => ({ get: () => 1, set: jest.fn() }) as unknown as Reanimated.SharedValue<number>;
const FIGURE = { x: 36, y: 380, width: 120, height: 70 };
const poster = () => ({
  id: nextBinTargetId(),
  rect: { x: 20, y: 160, width: 209, height: 297 },
  kind: "poster" as const,
  aim: FIGURE,
  pulse: pulse(),
  measure: jest.fn(),
});

beforeEach(() => {
  useHomeStore.setState({ focused: true, appsPage: true, glide: null });
  useDrops.setState({ drops: [] });
  useRowIn.setState({ marked: {} });
});
afterEach(() => {
  useBinTargets.setState({ targets: {} });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("the toss's arc", () => {
  it("starts where the chip is and ends in the target, its top above both", () => {
    for (const [dx, dy] of [
      [-200, -300],
      [150, -40],
      [0, 120],
    ]) {
      const arc = arcOf(dx, dy);
      expect(arc.top).toBeLessThanOrEqual(Math.min(0, dy) - ARC_RISE);
      expect(arcAt(arc, 0).x).toBeCloseTo(0, 6);
      expect(arcAt(arc, 0).y).toBeCloseTo(0, 6);
      expect(arcAt(arc, 1).x).toBeCloseTo(dx, 6);
      expect(arcAt(arc, 1).y).toBeCloseTo(dy, 6);
      // Its highest point is the arc's top, inside the flight.
      const ys = Array.from({ length: 101 }, (_, i) => arcAt(arc, i / 100).y);
      expect(Math.min(...ys)).toBeCloseTo(arc.top, 0);
    }
  });

  it("keeps its size for the first half, shrinks to a third going in and fades over the last fifth", () => {
    const arc = arcOf(-100, -300);
    expect(arcAt(arc, 0.3)).toMatchObject({ scale: LIFT_SCALE, opacity: 1 });
    expect(arcAt(arc, 0.75).scale).toBeCloseTo((LIFT_SCALE + ARC_END_SCALE) / 2, 6);
    expect(arcAt(arc, 0.9).opacity).toBeCloseTo(0.5, 6);
    expect(arcAt(arc, 1).scale).toBeCloseTo(ARC_END_SCALE, 6);
    expect(arcAt(arc, 1).opacity).toBeCloseTo(0, 6);
  });
});

describe("landing in the poster", () => {
  const restThenMove = async () => {
    act(() => jest.advanceTimersByTime(FINISH_MS));
    await act(async () => {
      jest.advanceTimersByTime(FILED_REST_MS);
    });
  };

  it("only on the Shelf with Home in front, and only into a poster", () => {
    const target = poster();
    useBinTargets.setState({ targets: { todo: target } });
    expect(shelfPoster("todo")).toBe(target);
    useHomeStore.setState({ appsPage: false });
    expect(shelfPoster("todo")).toBeNull();
    useHomeStore.setState({ appsPage: true, focused: false });
    expect(shelfPoster("todo")).toBeNull();
    useHomeStore.setState({ focused: true });
    useBinTargets.setState({ targets: { todo: { ...target, kind: undefined } } });
    expect(shelfPoster("todo")).toBeNull();
  });

  it("names the chip by the saved entry, else by what was said", () => {
    expect(chipTitle(card({}))).toBe("Call the dentist");
    expect(chipTitle(card({ result: undefined }))).toBe("call the dentist today at 4pm");
  });

  it("tosses the entry's chip from the card's words into the poster's figure, the card fading; it lands with a bounce and its row opens", async () => {
    jest.useFakeTimers();
    const target = poster();
    useBinTargets.setState({ targets: { todo: target } });
    const timing = jest.spyOn(Reanimated, "withTiming");
    const onDismiss = jest.fn();
    render(<JobCardStack cards={[card({ key: "drop-1" })]} onDismiss={onDismiss} />);
    await restThenMove();
    const [drop] = useDrops.getState().drops;
    expect(drop).toMatchObject({ key: "drop-1", title: "Call the dentist", to: FIGURE });
    // Lifted off where the card's words sit (16 in from its corner).
    expect(drop.from).toMatchObject({ x: CARD.x + 16, y: CARD.y + 16 });
    // The card fades where it is, sinking 8 and shrinking to .96 in 200 ms.
    expect(timing).toHaveBeenCalledWith(8, expect.objectContaining({ duration: 200 }));
    expect(timing).toHaveBeenCalledWith(0.96, expect.objectContaining({ duration: 200 }));
    expect(useRowIn.getState().marked).toEqual({});

    act(() => drop.onLand());
    // The poster bounces: 1.04 at 40% of 420 ms, then back.
    expect(target.pulse.set).toHaveBeenCalledTimes(1);
    expect(timing).toHaveBeenCalledWith(BOUNCE_SCALE, expect.objectContaining({ duration: BOUNCE_MS * 0.4 }));
    // The new row opens into place as it leads Recently added.
    expect(useRowIn.getState().marked).toEqual({ "rec-1": { at: expect.any(Number), how: "open", spent: [] } });
  });

  it("under Reduce Motion: no toss and no bounce, the card fades and the row is marked (RowIn just shows it)", async () => {
    jest.useFakeTimers();
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const target = poster();
    useBinTargets.setState({ targets: { todo: target } });
    render(<JobCardStack cards={[card({ key: "drop-2" })]} onDismiss={jest.fn()} />);
    act(() => jest.advanceTimersByTime(0));
    await act(async () => {
      jest.advanceTimersByTime(FILED_REST_MS + 1);
    });
    expect(useDrops.getState().drops).toEqual([]);
    expect(target.pulse.set).not.toHaveBeenCalled();
    expect(Object.keys(useRowIn.getState().marked)).toEqual(["rec-1"]);
  });

  it("flies as before when Home isn't on the Shelf", async () => {
    jest.useFakeTimers();
    useHomeStore.setState({ focused: false });
    useBinTargets.setState({ targets: { todo: poster() } });
    render(<JobCardStack cards={[card({ key: "drop-3" })]} onDismiss={jest.fn()} />);
    await restThenMove();
    expect(useDrops.getState().drops).toEqual([]);
  });
});

describe("the row coming in", () => {
  it("is offered while its landing is recent, once in each place", () => {
    const mark = { at: 1_000, how: "open", spent: [] } as const;
    expect(rowInOf({ a: mark }, "a", "recent", 1_000 + ROW_IN_WINDOW_MS)).toBe(mark);
    expect(rowInOf({ a: mark }, "a", "recent", 1_001 + ROW_IN_WINDOW_MS)).toBeNull();
    expect(rowInOf({}, "a", "recent", 0)).toBeNull();
    expect(rowInOf({ a: { ...mark, spent: ["data"] } }, "a", "recent", 1_000)).toMatchObject({ how: "open" });
    expect(rowInOf({ a: { ...mark, spent: ["data"] } }, "a", "data", 1_000)).toBeNull();
  });
});

describe("landing on the Shelf", () => {
  it("brings Home back to the Shelf and asks the shelf to glide, once per capture", () => {
    useHomeStore.setState({ appsPage: false, slug: "todo", glide: null });
    useHomeStore.getState().landOn("todo");
    expect(useHomeStore.getState()).toMatchObject({ appsPage: true, glide: { slug: "todo", seq: 1 } });
    useHomeStore.getState().landOn("todo");
    expect(useHomeStore.getState().glide?.seq).toBe(2);
  });
});
