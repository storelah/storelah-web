// A blocks card whose tree holds a block this build can't draw: its summary, bound to the server's figures (ringgit),
// with the over caption when over.
import { render, screen } from "@testing-library/react-native";

// The views index reaches the API client through the form view; the session cookie is stubbed.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { UPDATE_FOR_CARD } from "@/renderer/views/blocks";

const col = { id: "c1", key: "expenses", label: "Spending", fields: [] } as unknown as Collection;
const config = {
  key: "daily_spending",
  collection: "expenses",
  summary: {
    figure: "$now.left",
    format: "rmShort",
    caption: "left today",
    overIf: "$now.over",
    overCaption: "over today",
  },
  tree: { b: "card", id: "card", kids: [{ b: "tomorrowsBlock", id: "new" }] },
} as const;
const ctx = {
  componentId: "k1",
  slug: "finance",
  title: "Daily spending",
  config,
  col,
  today: "2026-11-15",
  field: () => undefined,
  filters: [],
  f: [],
} as unknown as RenderCtx<never>;

const Blocks = VIEWS.blocks.Render as unknown as (p: { data: unknown; ctx: unknown }) => React.ReactElement;

test("draws the summary figure and caption", () => {
  render(<Blocks data={{ now: { left: 21, over: false }, reads: {} }} ctx={ctx} />);
  expect(screen.getByTestId("blocks-figure")).toHaveTextContent("RM 21");
  expect(screen.getByTestId("blocks-caption")).toHaveTextContent("left today");
  expect(screen.getByText(UPDATE_FOR_CARD)).toBeTruthy();
});

test("over today shows the size of the overspend", () => {
  render(<Blocks data={{ now: { left: -24.5, over: true }, reads: {} }} ctx={ctx} />);
  expect(screen.getByTestId("blocks-figure")).toHaveTextContent("RM 24.50");
  expect(screen.getByTestId("blocks-caption")).toHaveTextContent("over today");
});
