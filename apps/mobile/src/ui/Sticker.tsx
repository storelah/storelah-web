// A Fluent Emoji Flat sticker (MIT, Microsoft; @storelah/shared/brand/stickers holds the art and its notice), recoloured
// to the app's tones: Home's Add tile, Settings' tiles, the messages' bell and the capture card's stages. It renders
// the shared markup through react-native-svg's SvgXml, as BrandMarks does the wordmark. Flat and still, and always
// hidden from screen readers: the words beside it say what it is.
import { useMemo } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { SvgXml } from "react-native-svg";

import { stickerTones, stickerXml, type StickerId, type StickerTones } from "@storelah/shared/brand/stickers";

import { useSchemed } from "./tokens";

export type { StickerId, StickerTones } from "@storelah/shared/brand/stickers";

const SCHEME_TONES = { light: stickerTones("light"), dark: stickerTones("dark") };

export type StickerProps = {
  id: StickerId;
  /** Its width and height, in pt (the board's Settings tiles: 56). */
  size?: number;
  /** Tones over the scheme's own (an app's ramp, say); by name. */
  tones?: StickerTones;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function Sticker({ id, size = 56, tones, style, testID }: StickerProps) {
  const scheme = useSchemed(SCHEME_TONES);
  const xml = useMemo(() => stickerXml(id, tones ? { ...scheme, ...tones } : scheme), [id, scheme, tones]);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      pointerEvents="none"
      style={[{ width: size, height: size }, style]}
      testID={testID}
    >
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}
