// A sticker (board round 60, `.stk.ph-stk`): Phosphor Regular's line, 24 pt with its 1.5 pt stroke, in the brand's ink on
// a 44 pt disc of the brand's tint, the same for every template in both schemes (board v110 settingsView and
// tdSettingsView; the Fluent stickers in each app's tones are gone). Settings' tiles draw it. It renders the markup through
// react-native-svg's SvgXml, as BrandMarks does the wordmark. Still, and always hidden from screen readers: the words
// beside it say what it is.
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { useTheme, useThemedStyles, type ThemeLook } from "./tokens";

/**
 * The art: Phosphor Regular (MIT, github.com/phosphor-icons/core `raw/regular`; noticed in Settings › Licences) on its
 * 256 grid with a 16 stroke: the board's `PH` word for word, and Phosphor's Puzzle Piece for a template the board has
 * no tiles for.
 */
export const STICKERS = {
  /** Spending (Phosphor's Shopping Bag). */
  bags: '<rect x="32" y="48" width="192" height="160" rx="8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M168,88a40,40,0,0,1-80,0" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** Additional income (Gift). */
  gift: '<rect x="32" y="80" width="192" height="48" rx="8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M208,128v72a8,8,0,0,1-8,8H56a8,8,0,0,1-8-8V128" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><line x1="128" y1="80" x2="128" y2="208" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M176.79,31.21c9.34,9.34,9.89,25.06,0,33.82C159.88,80,128,80,128,80s0-31.88,15-48.79C151.73,21.32,167.45,21.87,176.79,31.21Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M79.21,31.21c-9.34,9.34-9.89,25.06,0,33.82C96.12,80,128,80,128,80s0-31.88-15-48.79C104.27,21.32,88.55,21.87,79.21,31.21Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** Monthly salary (Briefcase). */
  briefcase:
    '<rect x="32" y="64" width="192" height="144" rx="8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M168,64V48a16,16,0,0,0-16-16H104A16,16,0,0,0,88,48V64" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M224,118.31A191.09,191.09,0,0,1,128,144a191.14,191.14,0,0,1-96-25.68" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><line x1="112" y1="112" x2="144" y2="112" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** Commitments (House). */
  house:
    '<path d="M104,216V152h48v64h64V120a8,8,0,0,0-2.34-5.66l-80-80a8,8,0,0,0-11.32,0l-80,80A8,8,0,0,0,40,120v96Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** Planned savings (Piggy Bank). */
  jar: '<circle cx="180" cy="116" r="12"/><line x1="112" y1="72" x2="152" y2="72" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><line x1="216" y1="40" x2="144" y2="40" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M8,144a24,24,0,0,1,24-24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M220.34,96H224a16,16,0,0,1,16,16v32a16,16,0,0,1-16,16h-8l-18.1,50.69a8,8,0,0,1-7.54,5.31H177.64a8,8,0,0,1-7.54-5.31L166.29,200H97.71L93.9,210.69A8,8,0,0,1,86.36,216H73.64a8,8,0,0,1-7.54-5.31L53,174a79.7,79.7,0,0,1-21-54h0a80,80,0,0,1,80-80h32a80,80,0,0,1,73.44,48.22,82.22,82.22,0,0,1,2.9,7.78" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** To-do's Work (Laptop). */
  laptop:
    '<path d="M40,176V72A16,16,0,0,1,56,56H200a16,16,0,0,1,16,16V176" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M24,176H232a0,0,0,0,1,0,0v16a16,16,0,0,1-16,16H40a16,16,0,0,1-16-16V176A0,0,0,0,1,24,176Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><line x1="144" y1="88" x2="112" y2="88" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** To-do's Personal (Plant). */
  plant:
    '<path d="M138.54,149.46C106.62,96.25,149.18,43.05,239.63,48.37,245,138.82,191.75,181.38,138.54,149.46Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M88.47,160.47c22.8-38-7.6-76-72.21-72.21C12.46,152.87,50.47,183.27,88.47,160.47Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><line x1="56" y1="128" x2="120" y2="192" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/><path d="M200,88l-61.25,61.25A64,64,0,0,0,120,194.51V224" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
  /** Any other template's add tile (Puzzle Piece). */
  puzzle:
    '<path d="M64,216a8,8,0,0,1-8-8V165.31a28,28,0,1,1,0-50.62V72a8,8,0,0,1,8-8h46.69a28,28,0,1,1,50.61,0H208a8,8,0,0,1,8,8v42.69a28,28,0,1,0,0,50.62V208a8,8,0,0,1-8,8Z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="16"/>',
} as const;

export type StickerId = keyof typeof STICKERS;

/** The disc and the line in it (`.stk.ph-stk`: 44; `.ph-stk svg`: 24, so the 16 stroke on 256 draws 1.5). */
export const STICKER_SIZE = { disc: 44, glyph: 24 } as const;

/** A sticker's markup in `ink`. The root's fill is the ink too, for the piggy bank's eye, Phosphor's one filled shape. */
export function stickerXml(id: StickerId, ink: string): string {
  const body = STICKERS[id].replace(/currentColor/g, ink);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="${ink}">${body}</svg>`;
}

export function Sticker({ id, testID }: { id: StickerId; testID?: string }) {
  const { brandInk } = useTheme();
  const themed = useThemedStyles(makeThemed);
  const xml = useMemo(() => stickerXml(id, brandInk), [id, brandInk]);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      pointerEvents="none"
      style={[styles.disc, themed.disc]}
      testID={testID}
    >
      <SvgXml xml={xml} width={STICKER_SIZE.glyph} height={STICKER_SIZE.glyph} />
    </View>
  );
}

const styles = StyleSheet.create({
  disc: {
    width: STICKER_SIZE.disc,
    height: STICKER_SIZE.disc,
    borderRadius: STICKER_SIZE.disc / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});

// Colour only, one set per scheme: the brand's tint (`--brand-tint`: #e6f3ff, dark #0e2c4a).
const makeThemed = (t: ThemeLook) => StyleSheet.create({ disc: { backgroundColor: t.brandTint } });
