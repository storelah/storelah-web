// A sheet's close button: the small round grey "x" at the top right of every formSheet (the held sheet, an entry's
// detail, the Notifications entry). 30pt drawn, 44pt to touch (PressableScale grows the hit area).
import { StyleSheet } from "react-native";

import { Icon } from "./Icon";
import { PressableScale } from "./Pressable";
import { onDark, useInk } from "./tokens";

const SIZE = 30;

export function SheetClose({
  onPress,
  testID,
  accessibilityHint,
}: {
  onPress: () => void;
  testID: string;
  /** What closing leaves behind, when that is not obvious ("Leaves it waiting in Notifications"). */
  accessibilityHint?: string;
}) {
  // On a dark sheet (an entry's detail) the raised grey, as the page's grey is on a light one.
  const ink = useInk();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Close"
      accessibilityHint={accessibilityHint}
      testID={testID}
      style={[styles.close, { backgroundColor: onDark(ink) ? ink.surface2 : ink.surface }]}
    >
      <Icon name="close" size={14} tone="ink2" strokeWidth={2} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  close: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
