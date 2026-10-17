// The Logs header's "i" (web LogsIconsHelp): a key to the marks a row can lead with, drawn with the very marks the rows
// use (marks.tsx STATUS through Tile, and an app's own icon), in the order they matter, in a sheet like an entry's
// (app/capture/legend.tsx). Kept beside marks.tsx so the two stay in step.
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon } from "@/features/apps/AppIcon";
import { HeaderButton } from "@/features/shell/headers";
import { LINKS } from "@/lib/links";
import { SheetClose } from "@/ui/SheetClose";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { Tile } from "./LogRow";
import { STATUS } from "./marks";

type Item = { key: string; mark: ReactNode; title: string; text: string };

const tile = (status: keyof typeof STATUS) => <Tile icon={STATUS[status].icon} tone={STATUS[status].tone} />;

/** The marks in the order they matter. Built on render: the marks read styles declared below. */
export const legendItems = (): Item[] => [
  {
    key: "saved",
    mark: <AppIcon app={{ slug: "money", name: "Money", icon: null }} size={40} />,
    title: "Saved",
    text: "The icon is the app it went into. Tap it and View stored data to see what was saved.",
  },
  {
    key: "needs_confirmation",
    mark: tile("needs_confirmation"),
    title: "Needs you",
    text:
      "Not saved yet: we weren’t sure which app it goes in. Tap it and pick one. " +
      "A few ask for a missing detail instead.",
  },
  {
    key: "failed",
    mark: tile("failed"),
    title: "Not saved",
    text: "Nothing in it could become an entry, for example nothing was heard or it matched none of your apps.",
  },
  {
    key: "processing",
    mark: tile("processing"),
    title: "Working on it",
    text: "Still being sorted. It updates by itself.",
  },
  { key: "discarded", mark: tile("discarded"), title: "Discarded", text: "You chose not to save it." },
  {
    key: "saved-gone",
    mark: tile("saved"),
    title: "Saved, app since deleted",
    text: "It was saved, but the app it went into no longer exists.",
  },
  {
    key: "unread",
    mark: (
      <View style={styles.dotBox}>
        <View style={styles.dot} />
      </View>
    ),
    title: "Blue dot",
    text: "New since your last visit.",
  },
];

/** The key itself, as the legend sheet's content. */
export function LogsLegend({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + SPACE.lg }]}
      testID="logs-legend"
    >
      <View style={styles.head}>
        <Text variant="heading" style={styles.shrink}>
          {label("What these icons mean")}
        </Text>
        <SheetClose onPress={onClose} testID="logs-legend-close" />
      </View>
      {legendItems().map((it) => (
        <View
          key={it.key}
          accessible
          accessibilityLabel={`${it.title}. ${it.text}`}
          testID={`logs-legend-${it.key}`}
          style={styles.item}
        >
          {it.mark}
          <View style={styles.itemText}>
            <Text variant="label">{it.title}</Text>
            <Text variant="body" tone="ink2">
              {it.text}
            </Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

/** The "i" in the Logs header, beside the gear. */
export function LegendButton() {
  const router = useRouter();
  return (
    <HeaderButton
      icon="info"
      label="What these icons mean"
      onPress={() => router.push(LINKS.logsLegend)}
      testID="logs-legend-button"
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: COLORS.bg },
  content: { paddingHorizontal: SPACE.lg - 4, paddingTop: SPACE.lg, gap: SPACE.md },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingBottom: SPACE.xs },
  shrink: { flex: 1 },
  item: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.md - 2 },
  itemText: { flex: 1, gap: 2 },
  dotBox: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.data },
});
