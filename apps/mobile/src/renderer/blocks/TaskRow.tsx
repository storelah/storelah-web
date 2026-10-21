// One to-do: a round checkbox, its title, and when it is due on the right, either as grey words (red when late) or as
// a tinted badge (Home's band). Ticking the box calls onToggle; without it the box is drawn but not pressable.
import { StyleSheet, View } from "react-native";

import { Badge } from "@/renderer/ListItem";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, useInk, WIDGET } from "@/ui/tokens";

import { badgeTone, type RowSize, type RowTone } from "./EntryRow";

export type TaskRowProps = {
  title: string;
  due?: { label: string; tone: RowTone };
  dueStyle: "text" | "badge";
  done: boolean;
  onToggle?: () => void;
  size: RowSize;
  divider?: boolean;
  testID?: string;
};

const T = WIDGET.task;

export function TaskRow({ title, due, dueStyle, done, onToggle, size, divider = false, testID }: TaskRowProps) {
  const ink = useInk();
  const box = T.check[size];
  const circle = (
    <View
      testID={done ? "task-check-on" : "task-check-off"}
      style={[
        styles.box,
        { width: box, height: box, borderRadius: box / 2 },
        done ? { backgroundColor: ink.ink } : { borderWidth: 1.5, borderColor: ink.ink3 },
      ]}
    >
      {done ? <Icon name="check" size={box - 6} strokeWidth={2.4} tone="onStrong" /> : null}
    </View>
  );
  return (
    <View style={[styles.row, { minHeight: T[size], gap: T.gap[size] }]} testID={testID ?? "task-row"}>
      {onToggle ? (
        <PressableScale
          onPress={onToggle}
          accessibilityRole="checkbox"
          accessibilityLabel={title}
          accessibilityState={{ checked: done }}
          haptic="selection"
          testID="task-toggle"
        >
          {circle}
        </PressableScale>
      ) : (
        <View accessible accessibilityRole="checkbox" accessibilityLabel={title} accessibilityState={{ checked: done, disabled: true }}>
          {circle}
        </View>
      )}
      <Text
        tone={done ? "ink3" : "ink"}
        style={[styles.title, done ? styles.struck : null]}
        numberOfLines={1}
        accessibilityLabel={due ? `${title}, ${due.label}` : title}
      >
        {title}
      </Text>
      {due ? (
        dueStyle === "badge" ? (
          <Badge tone={badgeTone(due.tone)} testID="task-due">
            {due.label}
          </Badge>
        ) : (
          <Text
            tabular
            style={[GLANCE_TEXT.line, { color: due.tone === "bad" ? ink.bad : ink.ink3 }]}
            numberOfLines={1}
            testID="task-due"
          >
            {due.label}
          </Text>
        )
      ) : null}
      {divider ? <View pointerEvents="none" testID="row-divider" style={[styles.divider, { backgroundColor: ink.line }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  box: { alignItems: "center", justifyContent: "center" },
  title: { flex: 1, minWidth: 0 },
  struck: { textDecorationLine: "line-through" },
  divider: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1 },
});
