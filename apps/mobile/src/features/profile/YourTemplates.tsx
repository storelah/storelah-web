import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import type { ResponseOf } from "@storelah/shared/api/contracts";

import { LINKS } from "@/lib/links";
import { ListRow, ListSection } from "@/ui/ListRow";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

type Template = ResponseOf<"templates">["mine"][number];

export function templateStatus(t: Pick<Template, "status" | "adoptCount">): string {
  if (t.status === "draft") return "Draft";
  return t.adoptCount > 0 ? `Published · adopted ${t.adoptCount}×` : "Published";
}

/**
 * The templates made from the user's apps, drafts included. Each opens its template page, where its author publishes,
 * unpublishes or deletes it.
 */
export function YourTemplates({ templates }: { templates: Template[] }) {
  const router = useRouter();
  if (templates.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text variant="heading">{label("Your Templates")}</Text>
      <ListSection icons={false}>
        {templates.map((t) => (
          <ListRow
            key={t.slug}
            title={t.name}
            verbatim
            value={templateStatus(t)}
            // With the gallery below it, so the template page's back button leads there (app/templates/_layout.tsx).
            onPress={() => router.push(LINKS.template(t.slug), { withAnchor: true })}
            testID={`template-${t.slug}`}
          />
        ))}
      </ListSection>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.sm },
});
