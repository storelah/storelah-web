// A one-line detail on tap (`poc.html` `#tip`): a dark bubble over the words that were tapped, or under them when there's
// no room above, in the ink with the page's colour for its words (`#tip`: `--ink` on `--bg`, so it flips in dark). One
// shows at a time, it doesn't take touches, and any touch on the page closes it.
import { useCallback, useState } from "react";
import { AccessibilityInfo, type LayoutChangeEvent, StyleSheet, View } from "react-native";

import { Portal, usePortalFrame } from "@/ui/Portal";
import { Text } from "@/ui/Text";
import { FONTS, TIP_SHADOW, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useTree } from "./bind";
import { treeStore, type TipAt } from "./store";

const MARGIN = 8;

/** Closes this app's tip. */
export const hideTip = (slug: string) => treeStore(slug).getState().setTip(null);

/** Shows `text` by a view, measured now. */
export function useTip(): (text: string, view: View | null, within?: { x: number; width: number }) => void {
  const { slug } = useTree();
  return useCallback(
    (text, view, within) => {
      view?.measureInWindow((x, y, width, height) => {
        const at = within ? { x: x + within.x, width: within.width } : { x, width };
        treeStore(slug)
          .getState()
          .setTip({ text, y, height, ...at });
        AccessibilityInfo.announceForAccessibility(text);
      });
    },
    [slug],
  );
}

/** Where a tip goes, in window coordinates. */
export function placeTip(tip: TipAt, size: { width: number; height: number }, screen: { width: number }) {
  const left = Math.max(MARGIN, Math.min(screen.width - size.width - MARGIN, tip.x + tip.width / 2 - size.width / 2));
  const above = tip.y - size.height - MARGIN;
  return { left, top: above >= MARGIN ? above : tip.y + tip.height + MARGIN };
}

function Bubble({ tip }: { tip: TipAt }) {
  const frame = usePortalFrame();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const themed = useThemedStyles(makeThemed);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ width, height });
  }, []);
  const at = size && frame ? placeTip(tip, size, frame) : null;
  return (
    <View
      pointerEvents="none"
      onLayout={onLayout}
      style={[
        styles.bubble,
        themed.bubble,
        at ? { left: at.left - (frame?.x ?? 0), top: at.top - (frame?.y ?? 0) } : styles.unplaced,
      ]}
      testID="tree-tip"
    >
      <Text style={[styles.words, themed.words]}>{tip.text}</Text>
    </View>
  );
}

/** This app's tip, on the page's floating layer. The page draws one, inside its PortalScope. */
export function TipHost({ slug }: { slug: string }) {
  const tip = treeStore(slug)((s) => s.tip);
  if (!tip) return null;
  return (
    <Portal>
      <Bubble key={`${tip.text}:${tip.x}:${tip.y}`} tip={tip} />
    </Portal>
  );
}

const styles = StyleSheet.create({
  bubble: {
    position: "absolute",
    maxWidth: 240,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    boxShadow: TIP_SHADOW,
  },
  unplaced: { left: 0, top: 0, opacity: 0 },
  words: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 21 },
});

// Colour only, one set per scheme (useThemedStyles): the ink's fill with the page's colour for the words.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    bubble: { backgroundColor: t.ink.ink },
    words: { color: t.ink.bg },
  });
