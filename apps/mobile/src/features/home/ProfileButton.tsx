// Home's way into Settings, at the right of the wordmark's row (founder, 30 Nov: the profile button is "critical", and
// it takes Ask AI's place; the web has the same place as its Profile tab). The signed-in person's picture in a 44 pt
// circle, or their first initial on the soft grey when they have none; while /api/me loads, the grey circle alone.
// It opens Settings, where Connected AIs now is the one place to connect an AI.
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { useMe } from "@/lib/api/queries/me";
import { LINKS } from "@/lib/links";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { useShelfInk } from "@/ui/tokens";

/** The circle: the row's 44 pt (the touch target too). */
export const PROFILE_BUTTON = 44;

export function ProfileButton() {
  const router = useRouter();
  const ink = useShelfInk();
  const user = useMe().data?.user;
  return (
    <PressableScale
      onPress={() => router.push(LINKS.settings)}
      accessibilityRole="button"
      accessibilityLabel={user ? `Settings, signed in as ${user.name}` : "Settings"}
      style={[styles.button, { backgroundColor: ink.surface }]}
      testID="home-profile"
    >
      {user?.image ? (
        <Image
          source={{ uri: user.image }}
          style={styles.face}
          contentFit="cover"
          accessible={false}
          testID="home-profile-image"
        />
      ) : user ? (
        <View style={styles.face} testID="home-profile-initial">
          <Text variant="headline" style={{ color: ink.ink }}>
            {user.name.slice(0, 1).toUpperCase()}
          </Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    width: PROFILE_BUTTON,
    height: PROFILE_BUTTON,
    borderRadius: PROFILE_BUTTON / 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  face: { width: PROFILE_BUTTON, height: PROFILE_BUTTON, alignItems: "center", justifyContent: "center" },
});
