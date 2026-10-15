import { StyleSheet, View } from "react-native";

import type { ResponseOf } from "@storelah/shared/api/contracts";

import { ListRow, ListSection } from "@/ui/ListRow";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

type Template = ResponseOf<"templates">["mine"][number];

export function templateStatus(t: Pick<Template, "status" | "adoptCount">): string {
  if (t.status === "draft") return "Draft";
  return t.adoptCount > 0 ? `Published · adopted ${t.adoptCount}×` : "Published";
}

/**
 * The templates made from the user's apps, drafts included. The rows are informational until T43 builds the template
 * screens (publish, unpublish, delete): a web page would open without the app's session and land on the sign-in wall.
 */
export function YourTemplates({ templates }: { templates: Template[] }) {
  if (templates.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text variant="heading">Your Templates</Text>
      <ListSection icons={false}>
        {templates.map((t) => (
          <ListRow key={t.slug} title={t.name} value={templateStatus(t)} testID={`template-${t.slug}`} />
        ))}
      </ListSection>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.sm },
});
