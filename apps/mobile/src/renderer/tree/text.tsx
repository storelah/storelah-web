// `text`: a line of words with its holes filled and `**` drawn bold, when its condition holds.
import { fillText, holds } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { COLORS, FONTS } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";
import { CARD_TEXT, toneColor } from "./look";

export function TextBlock({ node }: BlockProps) {
  const scope = useBound(node);
  if (node.if !== undefined && !holds(node.if, scope)) return null;
  const style = CARD_TEXT[node.style as "body" | "caption" | "eyebrow"] ?? CARD_TEXT.body;
  const color = node.tone ? toneColor(node.tone) : style.color;
  return (
    <Text style={[style, { color }]} tabular>
      {fillText(String(node.text ?? ""), scope).map((s, i) => (
        <Text key={i} style={s.bold ? BOLD : { fontFamily: style.fontFamily, color }}>
          {s.text}
        </Text>
      ))}
    </Text>
  );
}

const BOLD = { fontFamily: FONTS.semibold, color: COLORS.ink };
