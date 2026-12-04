// The tree's cards in the app's scheme (Settings › Appearance; board v103's dark `:root`): the big figure and its
// yellow underline, the pay month's sentence and its chips, its sheet's figures and tiles, and the card's own grey, each
// drawn from the theme in light and dark. The yellow underline is Radix yellow 9 in both (round 77).
import { act, fireEvent, screen } from "@testing-library/react-native";

import { DAILY_SPENDING, PAY_MONTH, TODAY_CARD } from "@storelah/shared/templates/expenses";

import { setAppearance, type Scheme } from "@/ui/appearance";
import { EXPENSES_LOOK, lookInk, THEME, YELLOW_9 } from "@/ui/tokens";

import { drawCard, NOW, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/features/numbers/StartSheet", () => ({ StartSheet: () => null }));

afterEach(() => act(() => setAppearance("system")));

describe.each<Scheme>(["light", "dark"])("in %s", (scheme) => {
  const t = THEME[scheme];

  test("Today's figure in the page's ink on the card's grey, its caption in ink-3, red once over", () => {
    act(() => setAppearance(scheme));
    drawCard(TODAY_CARD.config, { ...TODAY_DATA, now: NOW });
    expect(screen.getByTestId("left-figure")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByText("left today")).toHaveStyle({ color: t.secondaryText });
    expect(screen.getAllByTestId(/^card-/)[0]).toHaveStyle({ backgroundColor: t.ink.surface });
    drawCard(TODAY_CARD.config, { ...TODAY_DATA, now: { ...NOW, left: -24, over: true, overBy: 24 } });
    expect(screen.getByTestId("left-figure")).toHaveStyle({ color: t.over });
  });

  test("below plan, Daily spending's figure keeps the ink over the same yellow underline", () => {
    act(() => setAppearance(scheme));
    drawCard(DAILY_SPENDING.config, { ...TODAY_DATA, now: NOW });
    expect(screen.getByTestId("rate-warn")).toHaveStyle({ backgroundColor: YELLOW_9 });
    expect(screen.getByTestId("rate-figure")).toHaveStyle({ color: t.ink.ink });
  });

  test("the pay month's sentence: its words in ink, its chips on the soft grey, the amount in Expenses' ink", () => {
    act(() => setAppearance(scheme));
    drawCard(PAY_MONTH.config, { ...TODAY_DATA, now: NOW });
    expect(screen.getByText("This pay month")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByTestId("say-plain")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByTestId("say-accent")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByText("RM 806")).toHaveStyle({ color: lookInk(EXPENSES_LOOK, scheme).accentInk });
    expect(screen.getByTestId("say-line")).toHaveStyle({ color: t.ink.ink });
  });

  test("its sheet's figures and tiles: ink, ink-3 notes, the hairline and the tiles' grey", () => {
    act(() => setAppearance(scheme));
    drawCard(PAY_MONTH.config, { ...TODAY_DATA, now: NOW });
    fireEvent.press(screen.getByTestId("say-accent"));
    expect(screen.getByTestId("key-Spent")).toHaveStyle({ borderBottomColor: t.ink.line });
    expect(screen.getByText("Spent")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByText("So far this pay month")).toHaveStyle({ color: t.secondaryText });
    expect(screen.getByTestId("tile-Now a day")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByText("Now a day")).toHaveStyle({ color: t.secondaryText });
    // Money in is shown until its eye hides it (round 87); hidden, its bar is the hairline's grey.
    fireEvent.press(screen.getByLabelText("Hide the amount"));
    expect(screen.getByLabelText("Amount hidden")).toHaveStyle({ backgroundColor: t.ink.line });
  });
});
