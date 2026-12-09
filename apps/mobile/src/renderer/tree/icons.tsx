// The cards' small marks and control icons, drawn from the prototype's own paths (`poc.html`, `I` and `signOf`).
import type { ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { COLORS, useTheme } from "@/ui/tokens";

import { useToneColor } from "./look";

/** `stroke`: a line other than the glyph's own (the v88 calendars' arrows draw theirs at 1.25). */
type GlyphProps = { size?: number; color?: string; stroke?: number };

/** A glyph in `color`, or the page's ink of the scheme drawn. */
function Glyph({ size, width, color, children }: { size: number; width: number; color?: string; children: ReactNode }) {
  const ink = useTheme().ink.ink;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? ink}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

export const BackGlyph = ({ size = 20, color, stroke = 2 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M15 6s-6 4.42-6 6 6 6 6 6" />
  </Glyph>
);

/** Back to today (board round 53, `tdBackIcon`, Lucide's undo-2, ISC): a turning arrow. */
export const BackToTodayGlyph = ({ size = 18, color, stroke = 2 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M9 14 4 9l5-5" />
    <Path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Glyph>
);

export const ChevronRightGlyph = ({ size = 20, color, stroke = 1.7 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M9 6s6 4.42 6 6-6 6-6 6" />
  </Glyph>
);

export const ChevronDownGlyph = ({ size = 14, color }: GlyphProps) => (
  <Glyph size={size} width={2} color={color}>
    <Path d="M6 9s4.42 6 6 6 6-6 6-6" />
  </Glyph>
);

/**
 * The speak button's wave (`poc.html` TD_WAVE): four rounded bars, filled, in a box tight round them. `drawing`: in the
 * whole 100-unit drawing they come from instead, as the dock's mic draws them (`.orb .lens svg`), a hair low of centre.
 */
export function WaveGlyph({ size = 28, color, drawing = false }: GlyphProps & { drawing?: boolean }) {
  const quiet = useTheme().ink.ink3;
  return (
    <Svg width={size} height={size} viewBox={drawing ? "0 0 100 100" : "27 31 44 44"} fill={color ?? quiet}>
      <Rect x={28.5} y={41} width={8} height={18} rx={4} />
      <Rect x={39.5} y={33} width={8} height={30} rx={4} />
      <Rect x={50.5} y={32} width={8} height={42} rx={4} />
      <Rect x={61.5} y={38} width={8} height={24} rx={4} />
    </Svg>
  );
}

export const TickGlyph = ({ size = 14, color }: GlyphProps) => (
  <Glyph size={size} width={2.6} color={color}>
    <Path d="M5 12.5 10 17 19 7" />
  </Glyph>
);

/** The week's tree button: a list and its branches, grouping it by list (`poc.html` v70 `I.tree`). */
export const TreeGlyph = ({ size = 18, color }: GlyphProps) => (
  <Glyph size={size} width={1.8} color={color}>
    <Path d="M4 5h16M10 12h10M10 19h10M6 5v14M6 12h2M6 19h2" />
  </Glyph>
);

export const InfoGlyph = ({ size = 18, color }: GlyphProps) => (
  <Glyph size={size} width={1.8} color={color}>
    <Circle cx={12} cy={12} r={9} />
    <Path d="M12 11v5.2M12 7.6v.2" />
  </Glyph>
);

export const CloseGlyph = ({ size = 14, color }: GlyphProps) => (
  <Glyph size={size} width={2} color={color}>
    <Path d="M18 6 6 18M6 6l12 12" />
  </Glyph>
);

/** A preview's Expand (board round 93 `I.expand`, Lucide's maximize-2, ISC): Close's size and stroke. */
export const ExpandGlyph = ({ size = 16, color }: GlyphProps) => (
  <Glyph size={size} width={2} color={color}>
    <Path d="M15 3h6v6M21 3l-7 7M3 21l7-7M9 21H3v-6" />
  </Glyph>
);

/** A row's delete (board round 96 `I.trash`, Lucide's trash-2, lucide-static 1.88.0, ISC). `size` 20 in a
 * Commitments row; the round 97 preview and editor draw it at 16 in the over-limit red. */
export const TrashGlyph = ({ size = 20, color, stroke = 1.7 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </Glyph>
);

/** "+ Add a commitment" (board round 96 `I.plusCircle`): a plus in a ring, 22 at 1.8. */
export const PlusCircleGlyph = ({ size = 22, color, stroke = 1.8 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Circle cx={12} cy={12} r={9.25} />
    <Path d="M12 8v8M8 12h8" />
  </Glyph>
);

export const EyeGlyph = ({ size = 20, color, off }: GlyphProps & { off?: boolean }) => (
  <Glyph size={size} width={1.7} color={color}>
    <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <Circle cx={12} cy={12} r={3} />
    {off ? <Path d="M4 4l16 16" /> : null}
  </Glyph>
);

/**
 * A filled rounded square (rx 4 on 16) with a white plus or minus: how the calendar marks money in, a commitment and
 * spending (`poc.html` v69 signOf; `.sign path` white on its fill in both schemes).
 */
export function Sign({ tone, plus, size = 13 }: { tone: unknown; plus: boolean; size?: number }) {
  const toneColor = useToneColor();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={plus ? "plus" : "minus"}>
      <Svg width={size} height={size} viewBox="0 0 16 16">
        <Rect width={16} height={16} rx={4} fill={toneColor(tone)} />
        <Path
          d={`M4.5 8h7${plus ? "M8 4.5v7" : ""}`}
          fill="none"
          stroke={COLORS.accentInk}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

// A note's format bar (board round 97 RT_BTNS: Lucide 1.89.0's bold, italic, underline and list, ISC), 18 at stroke 2.

export const BoldGlyph = ({ size = 18, color, stroke = 2 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />
  </Glyph>
);

export const ItalicGlyph = ({ size = 18, color, stroke = 2 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M19 4h-9" />
    <Path d="M14 20H5" />
    <Path d="M15 4 9 20" />
  </Glyph>
);

export const UnderlineGlyph = ({ size = 18, color, stroke = 2 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M6 4v6a6 6 0 0 0 12 0V4" />
    <Path d="M4 20h16" />
  </Glyph>
);

export const BulletListGlyph = ({ size = 18, color, stroke = 2 }: GlyphProps) => (
  <Glyph size={size} width={stroke} color={color}>
    <Path d="M3 5h.01" />
    <Path d="M3 12h.01" />
    <Path d="M3 19h.01" />
    <Path d="M8 5h13" />
    <Path d="M8 12h13" />
    <Path d="M8 19h13" />
  </Glyph>
);
