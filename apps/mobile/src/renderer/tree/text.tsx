// `text`: a line of words with its holes filled and `**` drawn bold, when its condition holds.
import { fillText, holds } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { FONTS, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";
import { useCardText, useToneColor } from "./look";

export function TextBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const card = useCardText();
  const tone = useToneColor();
  const bold = useThemedStyles(makeBold);
  if (node.if !== undefined && !holds(node.if, scope)) return null;
  const style = card[node.style as "body" | "caption" | "eyebrow"] ?? card.body;
  const color = node.tone ? tone(node.tone) : style.color;
  return (
    <Text style={[style, { color }]} tabular>
      {fillText(String(node.text ?? ""), scope).map((s, i) => (
        <Text key={i} style={s.bold ? bold.bold : { fontFamily: style.fontFamily, color }}>
          {s.text}
        </Text>
      ))}
    </Text>
  );
}

// A bold run, SemiBold in the page's ink of the scheme drawn.
const makeBold = (t: ThemeLook) => ({ bold: { fontFamily: FONTS.semibold, color: t.ink.ink } });
