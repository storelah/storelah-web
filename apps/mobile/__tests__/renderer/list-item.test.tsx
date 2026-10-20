// The list parts every list view draws (renderer/ListItem.tsx): badges as soft tints in the tone of the row's due day,
// readable on the page and on the dark band.
import { render, screen } from "@testing-library/react-native";

import { contrast } from "@storelah/shared/theme/palettes";

import { Badge, dueTone, ListHeader } from "@/renderer/ListItem";
import { badgeLook, COLORS, DARK_INK, DarkInkProvider, HOME, type BadgeTone } from "@/ui/tokens";

/** `rgba(r, g, b, a)` laid over a `#rrggbb` ground, as `#rrggbb`. */
function over(tint: string, ground: string): string {
  const [r, g, b, a] = tint.match(/[\d.]+/g)!.map(Number);
  const base = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
  const mixed = [r, g, b].map((c, i) => Math.round(c * a + base[i] * (1 - a)));
  return `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

const TONES: BadgeTone[] = ["bad", "today", "neutral"];

describe("badgeLook", () => {
  it("reads at 4.5:1 on its own tint, on the page's tiles and on the dark card", () => {
    for (const tone of TONES) {
      const light = badgeLook(tone, lightInk());
      for (const ground of [COLORS.bg, COLORS.surface])
        expect(contrast(light.text, over(light.bg, ground))).toBeGreaterThanOrEqual(4.5);
      const dark = badgeLook(tone, DARK_INK);
      expect(contrast(dark.text, over(dark.bg, HOME.card))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("maps a due day's tone: late red, today blue, the rest grey", () => {
    expect([dueTone("bad"), dueTone("warn"), dueTone("neutral")]).toEqual(["bad", "today", "neutral"]);
  });
});

/** The page's ink, as useInk gives it outside any provider. */
function lightInk() {
  let ink: Parameters<typeof badgeLook>[1] | null = null;
  function Probe() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ink = require("@/ui/tokens").useInk();
    return null;
  }
  render(<Probe />);
  return ink!;
}

describe("Badge and ListHeader", () => {
  it("draw one line each, on the page and on the band", () => {
    render(
      <>
        <ListHeader title="Due next" summary="1 overdue" tone="bad" />
        <Badge tone="bad">2d overdue</Badge>
        <DarkInkProvider>
          <Badge tone="today">Today</Badge>
        </DarkInkProvider>
      </>,
    );
    expect(screen.getByRole("header")).toHaveTextContent("Due next");
    expect(screen.getByText("2d overdue").props.numberOfLines).toBe(1);
    expect(screen.getByText("Today")).toHaveStyle({ color: HOME.active });
  });
});
