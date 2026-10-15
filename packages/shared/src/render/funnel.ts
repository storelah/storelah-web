/** The pure half of a funnel (web: FunnelComponent.tsx): its band colours, each stage's share and the conversion hint. */
import type { SeriesPoint } from "../records/component-data";
import { mixHex } from "../theme/chart";

/** A point's figure (destructured: `.value` reads as a shared value to the app's lint). */
const figure = ({ value }: Pick<SeriesPoint, "value">) => value;

/** Room per stage: a funnel of many stages grows taller instead of squashing its labels. */
export const FUNNEL_STAGE_HEIGHT = 44;

/**
 * A #rrggbb colour mixed with white, keeping `keep` (0..1) of it. A solid tint rather than opacity, which the band's
 * label would inherit. Any other colour notation is returned as it is.
 */
export const funnelTint = (color: string, keep: number) => mixHex(color, "#ffffff", keep);

/**
 * Band `i` of `count`: one data colour fading stage by stage, so the funnel reads as one flow, not as unrelated
 * categories. On a colour card, white at falling strengths instead.
 */
export function funnelBandColor(i: number, count: number, color: string, onColor: boolean): string {
  const keep = 1 - (0.6 * i) / Math.max(1, count - 1);
  return onColor ? `rgba(255,255,255,${(0.3 + 0.65 * keep).toFixed(2)})` : funnelTint(color, keep);
}

/** A stage's share of the first stage, or a dash when the first is empty. */
export const funnelShare = (v: number, first: number) => (first > 0 ? `${Math.round((v / first) * 100)}%` : "–");

/** The card's hint: how many of the first stage reach the last ("40% reach Won"), or nothing for a single stage. */
export function funnelConversion(stages: Pick<SeriesPoint, "label" | "value">[]): string | undefined {
  const first = stages[0] ? figure(stages[0]) : 0;
  const last = stages[stages.length - 1];
  return stages.length > 1 && first > 0 ? `${funnelShare(figure(last), first)} reach ${last.label}` : undefined;
}
