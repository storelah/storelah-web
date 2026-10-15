/**
 * The card look shared by the display components (summary_card, chart, goal, streak, leaderboard, funnel, heatmap,
 * burndown, calendar, upcoming, kanban): one optional key, added within v1 (additive, no version bump), spread into
 * each schema's properties. `color` fills the card with the app palette's strong tone and draws everything inside in
 * white (src/components/renderer/color-card.tsx), like a block view's `look: hero`.
 *
 * A leaf module: no imports from the other registry files, so any of them can spread it without an import cycle.
 */
import { Type } from "@sinclair/typebox";

export const CARD_LOOKS = ["plain", "color"] as const;

export const CARD_PROPS = {
  card: Type.Optional(
    Type.Union(
      CARD_LOOKS.map((v) => Type.Literal(v)),
      {
        description:
          "plain (default): a white card. color: the card filled with the app's colour, white text; only for the 1 or 2 headline cards of the page (the number or goal they check most), never for every card.",
      },
    ),
  ),
};

export type CardLook = (typeof CARD_LOOKS)[number];
