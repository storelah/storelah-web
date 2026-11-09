// Settings on a fixed template (`poc.html` settingsView, tdSettingsView): "Change your numbers" and what it was made from.
// An app of lists (To-do) also lists each with how many to-dos it holds, and whether Claude is connected. The app's
// structure is the template's, so there are no column tools; rename and delete stay.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { listsOf } from "@storelah/shared/templates/data-view";

import { useClaudeConnected } from "@/features/app/ConnectSheet";
import { useNumbersDraft } from "@/features/numbers/draft";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useTemplate } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { DeleteApp } from "./DeleteApp";
import { identityHref } from "./IdentityEditor";

function Row({
  label,
  value,
  onPress,
  last = false,
  testID,
}: {
  label: string;
  value: string;
  onPress?: () => void;
  last?: boolean;
  testID: string;
}) {
  const body = (
    <>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.right}>
        <Text style={styles.words} numberOfLines={1}>
          {value}
        </Text>
        {onPress ? <Icon name="chevronRight" size={18} tone="ink3" /> : null}
      </View>
    </>
  );
  const style = [styles.row, last ? null : styles.line];
  return onPress ? (
    <PressableScale
      onPress={onPress}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      style={style}
      testID={testID}
    >
      {body}
    </PressableScale>
  ) : (
    <View style={style} accessible accessibilityLabel={`${label}, ${value}`} testID={testID}>
      {body}
    </View>
  );
}

export function TemplateSettings({ bundle, canEdit }: { bundle: AppBundle; canEdit: boolean }) {
  const router = useRouter();
  const { app } = bundle;
  const slug = app.templateSlug ?? "";
  const template = useTemplate(slug);
  const hasEngine = !!(app.config as { engine?: unknown } | null | undefined)?.engine;
  // Its row is there from the start, so nothing under it moves when the template's name comes.
  const madeFrom = app.templateSlug ? (template.data ? `${template.data.template.name} template` : "") : null;
  // To-do's lists, in their order, each with how many it holds.
  const lists = listsOf(app.config).flatMap((key) => bundle.collections.filter((c) => c.key === key));
  const claude = useClaudeConnected(lists.length > 0);
  return (
    <View style={styles.view} testID="template-settings">
      {canEdit && hasEngine ? (
        <PressableScale
          onPress={() => {
            useNumbersDraft.getState().comeFrom("structure");
            router.push(LINKS.numbers(app.slug));
          }}
          accessibilityRole="button"
          accessibilityLabel="Change your numbers"
          style={styles.change}
          testID="settings-change"
        >
          <Text style={styles.changeWords}>Change your numbers</Text>
        </PressableScale>
      ) : null}
      <View style={styles.list}>
        {lists.map((c) => (
          <Row
            key={c.key}
            label={c.label}
            value={`${c.recordCount ?? 0} ${c.recordCount === 1 ? "to-do" : "to-dos"}`}
            testID={`settings-list-${c.key}`}
          />
        ))}
        {lists.length ? (
          <Row label="Claude" value={claude.length ? "Connected" : "Not connected"} testID="settings-claude" />
        ) : null}
        {madeFrom !== null ? (
          <Row label="Made from" value={madeFrom} last={!canEdit} testID="settings-made-from" />
        ) : null}
        {canEdit ? (
          <Row
            label="Name"
            value={app.name}
            onPress={() => router.push(identityHref(app.slug))}
            last
            testID="structure-identity"
          />
        ) : null}
      </View>
      {canEdit ? <DeleteApp app={app} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  view: { gap: 16 },
  change: {
    height: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink,
  },
  changeWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24, color: COLORS.bg },
  list: { borderRadius: 20, paddingHorizontal: 16, backgroundColor: COLORS.surface },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  line: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  label: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: COLORS.ink },
  right: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  words: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: SECONDARY_TEXT },
});
