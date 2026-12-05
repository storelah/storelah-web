// A template's table (renderer/blocks/TemplateGrid.tsx, board v103 `.ltable`) in both schemes: the head's grey strip and
// its words, the rows on the page with their hairlines, the pinned cell in ink, the others in ink-2, and a yes as a
// tick in the app's own colour (`--c-spent`: To-do's orange, its peach in dark).
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

import type { TableColumn, TableRowModel } from "@storelah/shared/templates/data-view";

import { swipeClaim, TemplateGrid } from "@/renderer/blocks/TemplateGrid";
import { setAppearance } from "@/ui/appearance";
import { lookInk, LookProvider, THEME, ThemeInkProvider, TODO_LOOK } from "@/ui/tokens";

const columns: TableColumn[] = [
  { label: "What", right: false, tick: false },
  { label: "Done", right: false, tick: true },
];
const rows: TableRowModel[] = [{ id: "r1", seq: 1, cells: ["Call Mum", "Yes"], said: "Call Mum, done", app: false }];

// The real shared value (the jest mock's has no get), as Home's test makes its meter.
const { makeMutable } = jest.requireActual<typeof import("react-native-reanimated")>("react-native-reanimated");

const draw = () =>
  render(
    <ThemeInkProvider>
      <LookProvider look={TODO_LOOK}>
        <TemplateGrid
          columns={columns}
          rows={rows}
          widths={[160, 56]}
          scrollY={makeMutable(0)}
          topInset={0}
          swipe={null}
          loading={false}
          empty={null}
          onRowPress={jest.fn()}
          testID="table"
        />
      </LookProvider>
    </ThemeInkProvider>,
  );

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

afterEach(() => act(() => setAppearance("system")));

it.each(["light", "dark"] as const)("draws its head, rows and cells in %s", (scheme) => {
  act(() => setAppearance(scheme));
  draw();
  const t = THEME[scheme];
  const hidden = { includeHiddenElements: true };
  expect(screen.getByText("Call Mum")).toHaveStyle({ color: t.ink.ink });
  expect(screen.getAllByText("What", hidden)[0]).toHaveStyle({ color: t.secondaryText });
  expect(flat(screen.getByTestId("table-row-1").props.style).backgroundColor).toBe(t.ink.bg);
  // The tick in To-do's own colour as the scheme draws it.
  const ticks = screen.UNSAFE_root.findAll((n) => n.props.stroke === lookInk(TODO_LOOK, scheme).accent);
  expect(ticks.length).toBeGreaterThan(0);
});

// Round 93's simulator check: on Expenses' wide table the first left swipe on a row scrolled the table sideways and
// only a second one showed Delete. A drag on a row that swipes is the row's on the first try; the table's sideways
// scroll takes what the row doesn't claim, and drags on the head.
describe("which drag a row claims", () => {
  it("is a left drag on a row that swipes, wherever the table's sideways scroll stands", () => {
    expect(swipeClaim(-12, 2, 1, -1, true)).toBe("row");
  });

  it("waits through a small move, and leaves a mostly vertical one to the page", () => {
    expect(swipeClaim(-6, 3, 1, -1, true)).toBe("wait");
    expect(swipeClaim(-9, 14, 1, -1, true)).toBe("pass");
  });

  it("leaves a right drag, a row that doesn't swipe and a row beside an open one to the table", () => {
    expect(swipeClaim(12, 0, 1, -1, true)).toBe("pass");
    expect(swipeClaim(-12, 0, 1, -1, false)).toBe("pass");
    expect(swipeClaim(-12, 0, 1, 3, true)).toBe("pass");
  });

  it("takes either way on the row that rests open, to close it", () => {
    expect(swipeClaim(12, 0, 3, 3, true)).toBe("row");
    expect(swipeClaim(-12, 0, 3, 3, true)).toBe("row");
  });
});

describe("a swiped row", () => {
  const wide: TableColumn[] = [
    { label: "What", right: false, tick: false },
    { label: "Amount (RM)", right: true, tick: false },
    { label: "Category", right: false, tick: false },
    { label: "Date", right: false, tick: false },
  ];
  const spend: TableRowModel = {
    id: "s1",
    seq: 1,
    cells: ["Kopi", "3.50", "Food", "15 Nov 2026"],
    said: "Kopi",
    app: false,
  };

  it("keeps its pinned cell where it is: only the cells under it slide, so its name stays drawn", async () => {
    render(
      <ThemeInkProvider>
        <LookProvider look={TODO_LOOK}>
          <TemplateGrid
            columns={wide}
            rows={[spend]}
            widths={[170, 110, 120, 140]}
            scrollY={makeMutable(0)}
            topInset={0}
            swipe={{ word: "Delete", can: () => true, onPress: jest.fn() }}
            loading={false}
            empty={null}
            onRowPress={jest.fn()}
            testID="table"
          />
        </LookProvider>
      </ThemeInkProvider>,
    );
    // The table is wider than the screen and its rows take a left drag: its head drags it sideways instead, as the
    // board's head scrolls with its table.
    expect(getByGestureTestId("table-head-drag")).toBeDefined();
    // A left drag on the row: the touch lands on it (the claim itself is swipeClaim's), then the row follows.
    const pan = getByGestureTestId("table-swipe");
    const { onTouchesDown } = (pan as unknown as { handlers: { onTouchesDown: (e: object) => void } }).handlers;
    act(() => onTouchesDown({ changedTouches: [{ absoluteX: 300, absoluteY: 120, x: 300, y: 20 }] }));
    await act(async () =>
      fireGestureHandler(pan, [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: -20 },
        { state: State.ACTIVE, translationX: -100 },
        { state: State.END, translationX: -100 },
      ]),
    );
    await waitFor(() => expect(screen.getByTestId("table-delete")).toBeOnTheScreen());
    const halves = screen.UNSAFE_root.findAll((n) => n.props.row === spend && "slide" in n.props);
    const half = (from: number) => halves.find((n) => n.props.from === from)?.props.slide;
    expect(halves).toHaveLength(2);
    expect(half(0)).toBeNull();
    expect(half(1)).not.toBeNull();
  });
});
