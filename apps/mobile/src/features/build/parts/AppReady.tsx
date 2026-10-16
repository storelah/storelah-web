// The finished app at the end of a build (the build_app tool's result; web BuildChat.tsx AppReady + NewAppCard), drawn
// like a template card: a picture of its Overview from sample entries (TemplatePreview "thumb", never the person's
// data), then its icon, its name and what it stores, with "Open App", which closes Build onto it. The app is read as a
// template spec from GET /api/apps/:slug/spec. While that loads the card's shape holds its place; an app deleted since
// (a 404, e.g. an old conversation reopened) says so instead of offering a link to nowhere; any other failure falls
// back to the plain card the build's own result can draw. Under the drawn or plain card, the line that says AI made the
// app (./BuildDisclosure.tsx).
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { storesLine } from "@storelah/shared/templates/describe";

import { AppIcon } from "@/features/apps/AppIcon";
import { previewToday, specOf } from "@/features/templates/preview";
import { TemplatePreview, THUMB_ASPECT } from "@/features/templates/TemplatePreview";
import { ApiFailure } from "@/lib/api/client";
import { useAppSpec } from "@/lib/api/queries/apps";
import { LINKS } from "@/lib/links";
import { Button } from "@/ui/Button";
import { FADE_IN } from "@/ui/motion";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { BuildDisclosure } from "./BuildDisclosure";

export type BuiltTable = { label: string; fields: string[] };

function OpenApp({ slug, name, shrink = false }: { slug: string; name: string; shrink?: boolean }) {
  const router = useRouter();
  return (
    <Button
      label="Open App"
      accessibilityLabel={`Open ${name}`}
      onPress={() => router.dismissTo(LINKS.app(slug))}
      style={shrink ? styles.shrink : null}
      testID="app-ready-open"
    />
  );
}

/** The plain card: name, its tables in one line, "Open App". */
function PlainAppReady({ name, slug, tables }: { name: string; slug: string; tables: BuiltTable[] }) {
  const line = tables.map((t) => `${t.label}: ${t.fields.join(", ")}`).join(" · ");
  return (
    <View style={styles.card}>
      <View style={styles.plain} testID="app-ready-plain">
        <View style={styles.lines}>
          <Text variant="label">{name}</Text>
          {line ? (
            <Text variant="caption" tone="ink3">
              {line}
            </Text>
          ) : null}
        </View>
        <OpenApp slug={slug} name={name} />
      </View>
      <BuildDisclosure />
    </View>
  );
}

export function AppReady({ name, slug, tables = [] }: { name: string; slug: string; tables?: BuiltTable[] }) {
  const exported = useAppSpec(slug);
  const spec = exported.data ? specOf(exported.data) : null;

  if (exported.error instanceof ApiFailure && exported.error.status === 404) {
    return (
      <View style={styles.plain} testID="app-ready-missing">
        <View style={styles.lines}>
          <Text variant="label">{name}</Text>
          <Text variant="caption" tone="ink3">
            This app was deleted.
          </Text>
        </View>
      </View>
    );
  }
  if (exported.isPending) {
    return (
      <View
        style={styles.card}
        accessible
        accessibilityLabel={`${name}, loading`}
        accessibilityState={{ busy: true }}
        testID="app-ready-loading"
      >
        <View style={styles.frame}>
          <Skeleton height="100%" radius={RADII.lg} />
        </View>
        <View style={styles.meta}>
          <Skeleton width={36} height={36} radius={RADII.sm} />
          <View style={styles.lines}>
            <Text variant="label" numberOfLines={1}>
              {name}
            </Text>
            <Skeleton width="60%" height={12} />
          </View>
        </View>
      </View>
    );
  }
  if (!spec) return <PlainAppReady name={name} slug={slug} tables={tables} />;

  const app = spec.app;
  return (
    <Animated.View entering={FADE_IN} style={styles.card} testID="build-part-app">
      {/* No memoKey: an app's spec can change, unlike a published template's. */}
      <TemplatePreview spec={spec} today={previewToday()} variant="thumb" />
      <View style={styles.meta}>
        <AppIcon app={{ slug: app.slug, name: app.name, icon: app.icon ?? null }} size={36} />
        <View style={styles.lines} accessible accessibilityLabel={`${app.name}, stores ${storesLine(spec)}`}>
          <Text variant="label" numberOfLines={1}>
            {app.name}
          </Text>
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {`Stores ${storesLine(spec)}`}
          </Text>
        </View>
        <OpenApp slug={slug} name={app.name} shrink />
      </View>
      <BuildDisclosure />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACE.sm + SPACE.xs },
  frame: { width: "100%", aspectRatio: THUMB_ASPECT },
  meta: { flexDirection: "row", alignItems: "center", gap: SPACE.sm + SPACE.xs, paddingHorizontal: 2 },
  lines: { flex: 1, minWidth: 0, gap: 2 },
  shrink: { flexShrink: 0 },
  plain: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACE.sm + SPACE.xs,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
});
