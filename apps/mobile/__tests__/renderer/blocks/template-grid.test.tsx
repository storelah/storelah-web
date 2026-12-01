// A template's table (renderer/blocks/TemplateGrid.tsx, board v103 `.ltable`) in both schemes: the head's grey strip and
// its words, the rows on the page with their hairlines, the pinned cell in ink, the others in ink-2, and a yes as a
// tick in the app's own colour (`--c-spent`: To-do's orange, its peach in dark).
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import type { TableColumn, TableRowModel } from "@storelah/shared/templates/data-view";

import { TemplateGrid } from "@/renderer/blocks/TemplateGrid";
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
          swipes={false}
          loading={false}
          empty={null}
          onRowPress={jest.fn()}
          onDelete={jest.fn()}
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
