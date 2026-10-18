/**
 * The decision model's distribution over the places an entry could go, as one bar of segments (web Distribution.tsx,
 * the Expo app's held sheet and Notifications detail draw it the same way): largest first, small or surplus options merged into
 * "other" (the chosen one never is), and `tableChoices` naming the tables a held entry offers.
 */

export const NONE_LABEL = "none of these";
export const OTHER_LABEL = "other";

/** Options below this share, or past the first MAX_SEGMENTS, are merged into "other" so every segment stays legible. */
export const MIN_SHARE = 0.05;
export const MAX_SEGMENTS = 4;

export type Segment = {
  label: string;
  /** Its share of the bar, 0..1 (the segments sum to 1). */
  share: number;
  /** Its share in whole percent, as the legend prints it. */
  percent: number;
  picked: boolean;
  /** A named option a tap can choose (not "none of these" or "other"); only when the bar is pickable. */
  pickable: boolean;
};

/**
 * The bar's segments, or null when there is nothing to compare (fewer than two options with a share: the level was
 * not asked). `pickable` keeps every named option (each can be tapped), however small.
 */
export function distributionSegments(
  probabilities: Record<string, number> | undefined,
  chosen: string | null,
  pickable = false,
): Segment[] | null {
  const all = Object.entries(probabilities ?? {})
    .filter(([, p]) => Number.isFinite(p) && p > 0)
    .sort(([, pa], [, pb]) => pb - pa);
  if (all.length < 2) return null;
  const isChosen = (label: string) => label === chosen || (label === NONE_LABEL && chosen === null);
  const named = (label: string) => label !== NONE_LABEL && label !== OTHER_LABEL;
  const kept = all.filter(
    ([label, p], i) => isChosen(label) || (p >= MIN_SHARE && i < MAX_SEGMENTS) || (pickable && named(label)),
  );
  const rest = all.filter((e) => !kept.includes(e)).reduce((sum, [, p]) => sum + p, 0);
  const raw = [...kept.map(([label, p]) => ({ label, p })), ...(rest > 0 ? [{ label: OTHER_LABEL, p: rest }] : [])];
  const total = raw.reduce((sum, x) => sum + x.p, 0);
  return raw.map(({ label, p }) => ({
    label,
    share: p / total,
    percent: Math.round((p / total) * 100),
    picked: isChosen(label),
    pickable: pickable && named(label),
  }));
}

export type TableOption = { collectionId: string; app: string; table: string; p: number };

/**
 * Tables offered for a held entry, as the bar's input: each named by its app ("App › Table" when one app offers two),
 * the probability left over shown as "other" so the shares stay true (38% stays 38%, not 55% of two). `idOf` maps a
 * picked label back to its collection.
 */
export function tableChoices(options: TableOption[]) {
  const dup = (app: string) => options.filter((o) => o.app === app).length > 1;
  const labelOf = (o: TableOption) => (o.app && !dup(o.app) ? o.app : `${o.app ? `${o.app} › ` : ""}${o.table}`);
  const probabilities: Record<string, number> = Object.fromEntries(options.map((o) => [labelOf(o), o.p]));
  const rest = 1 - options.reduce((sum, o) => sum + o.p, 0);
  if (rest > 0.005) probabilities[OTHER_LABEL] = rest;
  return {
    probabilities,
    label: (collectionId: string | null | undefined) => {
      const o = options.find((x) => x.collectionId === collectionId);
      return o ? labelOf(o) : null;
    },
    idOf: (label: string) => options.find((o) => labelOf(o) === label)?.collectionId ?? null,
  };
}
