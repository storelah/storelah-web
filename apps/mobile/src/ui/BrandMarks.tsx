// Storelah's avatar and the verified badge, drawn from the shapes in @storelah/shared/brand/marks (the web's
// src/components/Brand.tsx draws the same): a template card credits Storelah's own templates with both.
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import {
  AVATAR_CIRCLE,
  AVATAR_GLYPH,
  AVATAR_GLYPH_TRANSFORM,
  BADGE_CHECK,
  BADGE_CHECK_WIDTH,
  BADGE_PATH,
  MARK_VIEWBOX,
} from "@storelah/shared/brand/marks";

import { COLORS } from "./tokens";

/** The wordmark's "s" in white on brand blue, a clean circle. Decorative: the name beside it says who it is. */
export function StorelahAvatar({ size = 20, testID }: { size?: number; testID?: string }) {
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" testID={testID}>
      <Svg width={size} height={size} viewBox={MARK_VIEWBOX}>
        <Circle cx={AVATAR_CIRCLE.cx} cy={AVATAR_CIRCLE.cy} r={AVATAR_CIRCLE.r} fill={COLORS.brand} />
        <Path d={AVATAR_GLYPH} transform={AVATAR_GLYPH_TRANSFORM} fill={COLORS.bg} />
      </Svg>
    </View>
  );
}

/** The blue scalloped badge with a white check that follows Storelah's name on its official templates. */
export function VerifiedBadge({ size = 14, testID }: { size?: number; testID?: string }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Verified" testID={testID}>
      <Svg width={size} height={size} viewBox={MARK_VIEWBOX}>
        <Path d={BADGE_PATH} fill={COLORS.brand} />
        <Path
          d={BADGE_CHECK}
          fill="none"
          stroke={COLORS.bg}
          strokeWidth={BADGE_CHECK_WIDTH}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}
