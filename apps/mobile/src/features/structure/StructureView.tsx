// The app page's Settings view (web SchemaEditor + PublishTemplateSection + DeleteAppSection on the Structure tab):
// the app's name, every table with its columns (add and remove them), the components built on them with
// whether each still checks out, then sharing the app as a template and deleting it. A read-only session sees the
// structure without the controls that change it.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import type { AppBundle } from "@/lib/api/queries/apps";
import { Card } from "@/ui/Card";
import { Chip } from "@/ui/Chip";
import { ListRow, ListSection } from "@/ui/ListRow";
import { label } from "@/ui/copy";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { CollectionSchema } from "./CollectionSchema";
import { DeleteApp } from "./DeleteApp";
import { identityHref } from "./IdentityEditor";
import { PublishTemplateSection } from "./PublishTemplate";

/** The app's name, opening the rename sheet. */
function IdentityRow({ app }: { app: AppBundle["app"] }) {
  const router = useRouter();
  return (
    <ListSection icons={false}>
      <ListRow
        title="Name"
        subtitle={app.name}
        onPress={() => router.push(identityHref(app.slug))}
        accessibilityHint="Renames the app"
        testID="structure-identity"
      />
    </ListSection>
  );
}

function Components({ components }: { components: AppBundle["components"] }) {
  if (components.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text variant="heading">{label("Components")}</Text>
      <Card style={styles.list}>
        {components.map((c, i) => {
          const valid = c.valid !== false;
          return (
            <View key={c.id}>
              {i > 0 ? <View style={styles.divider} /> : null}
              <View style={styles.component} testID={`component-${c.id}`}>
                <View style={styles.grow}>
                  <Text numberOfLines={2}>{c.title}</Text>
                  <Text variant="caption" tone="ink2">
                    {`${c.type} · v${c.version}`}
                  </Text>
                  {!valid && c.errors?.length ? (
                    <Text variant="caption" tone="bad" testID={`component-${c.id}-errors`}>
                      {c.errors.join("; ")}
                    </Text>
                  ) : null}
                </View>
                <Chip tone={valid ? "ok" : "bad"}>{valid ? "Valid" : "Invalid"}</Chip>
              </View>
            </View>
          );
        })}
      </Card>
    </View>
  );
}

export function StructureView({ bundle, canEdit }: { bundle: AppBundle; canEdit: boolean }) {
  return (
    <View style={styles.view} testID="structure-view">
      {canEdit ? <IdentityRow app={bundle.app} /> : null}
      <Text tone="ink2">
        How this app is put together. It was set up for you from your description, so there is usually nothing to change
        here.
      </Text>
      {bundle.collections.length === 0 ? (
        <Text tone="ink2">This app has no tables yet.</Text>
      ) : (
        bundle.collections.map((c) => <CollectionSchema key={c.id} collection={c} bundle={bundle} editable={canEdit} />)
      )}
      <Components components={bundle.components} />
      {canEdit ? (
        <>
          <PublishTemplateSection slug={bundle.app.slug} />
          <DeleteApp app={bundle.app} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  view: { gap: SPACE.lg },
  section: { gap: SPACE.sm },
  grow: { flex: 1, minWidth: 0 },
  list: { paddingVertical: SPACE.xs },
  component: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 52, paddingVertical: SPACE.sm },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.line },
});
