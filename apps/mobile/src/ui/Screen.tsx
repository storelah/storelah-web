import { ScrollView, StyleSheet, View, type ScrollViewProps } from "react-native";

import { COLORS, SPACE } from "./tokens";

export type ScreenProps = ScrollViewProps & {
  /** false for a screen that lays out its own list (a FlashList) instead of scrolling as one page. */
  scroll?: boolean;
};

/**
 * A screen body on the white canvas. Scrolling screens inset their content under the native header and home
 * indicator automatically, so no SafeAreaView is needed beneath a native Stack header.
 */
export function Screen({ scroll = true, children, contentContainerStyle, style, ...rest }: ScreenProps) {
  if (!scroll) return <View style={[styles.root, style]}>{children}</View>;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      {...rest}
      style={[styles.root, style]}
      contentContainerStyle={[styles.content, contentContainerStyle]}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACE.md, gap: SPACE.md },
});
