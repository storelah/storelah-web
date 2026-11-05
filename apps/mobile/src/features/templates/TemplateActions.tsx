// What the reader can do with a template (web src/app/(app)/templates/[slug]/TemplateActions.tsx): "Use Template", a
// new app exactly like it, then straight to that app. A read-only session does not get it. A template with setup has
// none here: its way in is setup, from the page's foot.
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { failureText } from "@/lib/api/client";
import { useAdoptTemplate } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { SPACE } from "@/ui/tokens";

export function TemplateActions({ slug }: { slug: string }) {
  const router = useRouter();
  const adopt = useAdoptTemplate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await adopt.mutateAsync(slug);
      haptic.success();
      // The template screens close and the new app opens in the Apps tab.
      router.dismissTo(LINKS.app(made.slug));
    } catch (e) {
      haptic.error();
      setError(failureText(e));
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <Button
        label="Use Template"
        onPress={() => void run()}
        loading={busy}
        accessibilityHint="Makes a new app exactly like it"
        testID="template-adopt"
      />
      {error ? <Banner tone="bad" title="That did not work" message={error} testID="template-action-error" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: SPACE.sm },
});
