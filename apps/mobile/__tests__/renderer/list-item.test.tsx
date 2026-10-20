// The list parts every list view draws (renderer/ListItem.tsx): badges as soft tints in the tone of the row's due badge,
// readable on the page and on the dark band.
import { render, screen } from "@testing-library/react-native";

import { contrast } from "@storelah/shared/theme/palettes";

import { CardTitle } from "@/renderer/CardParts";
import { Badge, COMPACT_ROW_HEIGHT, dueTone, ListItem, ROW_PAD } from "@/renderer/ListItem";
import { badgeLook, COLORS, DARK_INK, DarkInkProvider, HOME, TEXT, type BadgeTone } from "@/ui/tokens";

/** `rgba(r, g, b, a)` laid over a `#rrggbb` ground, as `#rrggbb`. */
function over(tint: string, ground: string): string {
  const [r, g, b, a] = tint.match(/[\d.]+/g)!.map(Number);
  const base = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
  const mixed = [r, g, b].map((c, i) => Math.round(c * a + base[i] * (1 - a)));
  return `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

const TONES: BadgeTone[] = ["bad", "soon", "neutral"];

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

  it("maps a due badge's tone: late red, within the day amber, later grey", () => {
    expect([dueTone("late"), dueTone("soon"), dueTone("later")]).toEqual(["bad", "soon", "neutral"]);
  });

  it("draws the amber as a dark amber on the page and a bright one on the band", () => {
    expect(badgeLook("soon", lightInk()).text).toBe("#a14a07");
    expect(badgeLook("soon", DARK_INK).text).toBe("#fbbf24");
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

describe("Badge and the card's head", () => {
  it("draw one line each, on the page and on the band; the head's title in the cardTitle role", () => {
    render(
      <>
        <CardTitle title="Due next" hint="1 overdue" />
        <Badge tone="bad">2d ago</Badge>
        <DarkInkProvider>
          <Badge tone="soon">Today</Badge>
        </DarkInkProvider>
      </>,
    );
    expect(screen.getByRole("header")).toHaveTextContent("Due next");
    expect(screen.getByRole("header")).toHaveStyle(TEXT.cardTitle);
    expect(screen.getByText("2d ago").props.numberOfLines).toBe(1);
    expect(screen.getByText("Today")).toHaveStyle({ color: DARK_INK.warn });
  });
});

describe("ListItem", () => {
  it("draws every compact row as tall as a two-line one, with or without its second line", () => {
    expect(COMPACT_ROW_HEIGHT).toBe(ROW_PAD.compact * 2 + 22 + 2 + 16);
    render(
      <>
        <ListItem title="Coffee" secondary="08:12" pad="compact" accessibilityLabel="Coffee" rowTestID="two" />
        <ListItem title="Lunch" pad="compact" accessibilityLabel="Lunch" rowTestID="one" />
        <ListItem title="Rent" accessibilityLabel="Rent" rowTestID="regular" />
      </>,
    );
    expect(screen.getByTestId("two")).toHaveStyle({ minHeight: COMPACT_ROW_HEIGHT });
    expect(screen.getByTestId("one")).toHaveStyle({ minHeight: COMPACT_ROW_HEIGHT });
    expect(screen.getByTestId("regular")).not.toHaveStyle({ minHeight: COMPACT_ROW_HEIGHT });
  });
});
