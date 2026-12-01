import { ScrollView, StyleSheet, View, type ScrollViewProps } from "react-native";

import { SPACE, onDark, useInk } from "./tokens";

export type ScreenProps = ScrollViewProps & {
  /** false for a screen that lays out its own list (a FlashList) instead of scrolling as one page. */
  scroll?: boolean;
};

/**
 * A screen body on the ink's ground: the page in the app's scheme (ThemeInkProvider), or a ground's own; on a dark one
 * the scroll indicator turns white so it shows. Scrolling screens inset their content under the native header and home
 * indicator automatically, so no SafeAreaView is needed beneath a native Stack header.
 */
export function Screen({ scroll = true, children, contentContainerStyle, style, ...rest }: ScreenProps) {
  const ink = useInk();
  const ground = { backgroundColor: ink.bg };
  if (!scroll) return <View style={[styles.root, ground, style]}>{children}</View>;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      indicatorStyle={onDark(ink) ? "white" : "default"}
      {...rest}
      style={[styles.root, ground, style]}
      contentContainerStyle={[styles.content, contentContainerStyle]}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: SPACE.md, gap: SPACE.md },
});
