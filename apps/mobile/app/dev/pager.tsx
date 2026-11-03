import { Redirect } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Pager } from "@/ui/Pager";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

const PAGES = [120, 320, 60, 220, 180];

/**
 * The pager alone, on pages of different heights (template foundation, PR 20): dev builds only, at storelah://dev/pager.
 * Swipe to follow the finger, "Glide to last" for a jump across pages. Its height should ease and nothing should stutter.
 */
export default function PagerFixture() {
  const { top } = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <View style={[styles.screen, { paddingTop: top + SPACE.md }]}>
      <Text variant="heading">Page {index + 1}</Text>
      <Pager
        testID="pager-fixture"
        count={PAGES.length}
        index={index}
        onSwipe={setIndex}
        bleed={SPACE.md}
        renderPage={(at, { near, height }) => (
          <Card style={{ height: near ? PAGES[at] : height }}>
            <Text>{near ? `Page ${at + 1}, ${PAGES[at]} pt` : ""}</Text>
          </Card>
        )}
      />
      <Button label="Glide to last" onPress={() => setIndex(PAGES.length - 1)} />
      <Button label="Glide to first" onPress={() => setIndex(0)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: SPACE.md, gap: SPACE.md },
});
