// A view the builder designed for an app (the design_view tool's result; web BuildChat.tsx with ViewPreview): the card
// drawn with the data the design route sent, where it is drawn from, the AI disclosure and "Add to Overview" (all
// ../../design/ViewPreview.tsx), then a way into the app it was made for, as the web's "Open <app>" link.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import type { DesignViewOutput } from "@storelah/shared/build/tools";

import { ViewPreview } from "@/features/design/ViewPreview";
import { LINKS } from "@/lib/links";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { FADE_IN } from "@/ui/motion";
import { SPACE } from "@/ui/tokens";

export function DesignView({ view }: { view: DesignViewOutput }) {
  const router = useRouter();
  // The app's name is shown as it was given; only the copy around it follows the platform's case.
  const openLabel = view.appName ? label`Open ${view.appName}` : label("Open the App");
  return (
    <Animated.View entering={FADE_IN} style={styles.root} testID="build-part-view">
      <ViewPreview view={view} slug={view.slug} />
      {view.kind === "blocks" ? (
        <View style={styles.open}>
          <Button
            label={openLabel}
            verbatim
            variant="ghost"
            onPress={() => router.dismissTo(LINKS.app(view.slug))}
            testID="view-open-app"
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { gap: SPACE.xs },
  open: { alignItems: "flex-start" },
});
