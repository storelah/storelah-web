// A tap detail's bubble: over the words tapped, under them when there's no room, and inside the screen; the ink's fill
// with the page's colour for its words, in either scheme (`#tip`: `--ink` on `--bg`).
import { act, render, screen as rendered } from "@testing-library/react-native";

import { placeTip, TipHost } from "@/renderer/tree/Tip";
import { resetTreeStores, treeStore } from "@/renderer/tree/store";
import { setAppearance, type Scheme } from "@/ui/appearance";
import { PortalScope } from "@/ui/Portal";
import { THEME } from "@/ui/tokens";

const screen = { width: 402 };
const size = { width: 100, height: 40 };
const at = (x: number, y: number) => ({ text: "x", x, y, width: 20, height: 10 });

test("sits centred over what was tapped", () => {
  expect(placeTip(at(200, 300), size, screen)).toEqual({ left: 160, top: 252 });
});

test("goes under it when there's no room above", () => {
  expect(placeTip(at(200, 20), size, screen)).toEqual({ left: 160, top: 38 });
});

test("stays inside the screen's sides", () => {
  expect(placeTip(at(0, 300), size, screen).left).toBe(8);
  expect(placeTip(at(390, 300), size, screen).left).toBe(294);
});

describe("the bubble", () => {
  afterEach(() => {
    act(() => setAppearance("system"));
    resetTreeStores();
  });

  it.each<Scheme>(["light", "dark"])("is the ink with the page's colour for its words in %s", (scheme) => {
    act(() => setAppearance(scheme));
    render(
      <PortalScope>
        <TipHost slug="tip-app" />
      </PortalScope>,
    );
    act(() =>
      treeStore("tip-app").getState().setTip({ text: "Plan was RM 254", x: 10, y: 300, width: 40, height: 20 }),
    );
    expect(rendered.getByTestId("tree-tip")).toHaveStyle({ backgroundColor: THEME[scheme].ink.ink });
    expect(rendered.getByText("Plan was RM 254")).toHaveStyle({ color: THEME[scheme].ink.bg });
  });
});
