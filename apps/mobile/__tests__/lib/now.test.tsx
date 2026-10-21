// useNow (src/lib/now.ts): the due badges read a clock that ticks on the minute's turn, reads again when the app comes
// back to the front, and lets go of its timer and listener when it leaves. Drawn through the upcoming card with no
// pinned ctx.now, as on a phone. The app's zone is Kuala Lumpur (UTC+8): 06:20Z is 14:20 there.
import { act, render, renderHook, screen, within } from "@testing-library/react-native";
import { AppState, type AppStateStatus, StyleSheet } from "react-native";

import type { ConfigOf } from "@storelah/shared/registry/components";

import { useNow } from "@/lib/now";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { badgeLook, useInk, type BadgeTone } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));

const config: ConfigOf<"upcoming"> = { collection: "tasks", dateField: "due", titleField: "title" };
const col = {
  key: "tasks",
  label: "Tasks",
  createdAt: "2026-10-01T00:00:00Z",
  fields: [
    { key: "title", label: "Title", type: "text", options: {} },
    { key: "due", label: "Due", type: "date", options: {} },
  ],
} as unknown as Collection;

const ctx: RenderCtx<ConfigOf<"upcoming">> = {
  componentId: "c1",
  slug: "tasks",
  title: "Next up",
  config,
  col,
  today: "2026-10-21",
  colors: undefined,
  field: (k) => (k ? col.fields.find((f) => f.key === k) : undefined),
  filters: [],
  f: [],
};

const task = (date: string, time: string | null) => ({
  id: "t",
  title: "Call the bank",
  date,
  time,
  status: null,
  overdue: false,
  total: 1,
});

function draw(rows: unknown[]) {
  const { Render } = VIEWS.upcoming as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
  return render(<Render data={rows} ctx={ctx} />);
}

/** The badge's words and colour, read off the row. */
function badge(label: string) {
  const text = within(screen.getByTestId("upcoming-t")).getByText(label);
  return StyleSheet.flatten(text.props.style).color as string;
}

// The page's ink, read once before anything is drawn (a renderHook later would take `screen` over).
let ink: ReturnType<typeof useInk>;
beforeAll(() => {
  const { result, unmount } = renderHook(() => useInk());
  ink = result.current;
  unmount();
});
const toneColor = (tone: BadgeTone) => badgeLook(tone, ink).text;

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("useNow", () => {
  it("turns a to-do due at 15:00 from 40m left in amber to late in red once 15:00 passes", () => {
    // 14:20:30, half a minute into the minute: the first tick is at 14:21:00 sharp.
    jest.useFakeTimers({ now: new Date("2026-10-21T06:20:30Z") });
    draw([task("2026-10-21", "15:00")]);
    expect(badge("40m left")).toBe(toneColor("soon"));
    expect(screen.queryByText("1 overdue")).toBeNull();

    act(() => jest.advanceTimersByTime(30_000));
    expect(screen.getByText("39m left")).toBeOnTheScreen();

    // To 15:02.
    act(() => jest.advanceTimersByTime(41 * 60_000));
    expect(badge("2m ago")).toBe(toneColor("bad"));
    expect(screen.getByText("1 overdue")).toBeOnTheScreen();
  });

  it("rolls a date-only to-do over at midnight: Today, then 1d ago", () => {
    jest.useFakeTimers({ now: new Date("2026-10-21T15:59:10Z") }); // 23:59:10
    draw([task("2026-10-21", null)]);
    expect(badge("Today")).toBe(toneColor("soon"));

    act(() => jest.advanceTimersByTime(50_000)); // 00:00:00 on the 22nd
    expect(badge("1d ago")).toBe(toneColor("bad"));
  });

  it("reads the clock again when the app comes back to the front", () => {
    const listeners: ((s: AppStateStatus) => void)[] = [];
    const remove = jest.fn();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, cb) => {
      listeners.push(cb as (s: AppStateStatus) => void);
      return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    jest.useFakeTimers({ now: new Date("2026-10-21T06:20:00Z") });
    const { result, unmount } = renderHook(() => useNow());
    expect(result.current).toBe("2026-10-21T14:20");

    // Asleep in the background for an hour and a half: no timer ran.
    jest.setSystemTime(new Date("2026-10-21T07:50:00Z"));
    act(() => listeners.forEach((l) => l("active")));
    expect(result.current).toBe("2026-10-21T15:50");

    unmount();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });
});
