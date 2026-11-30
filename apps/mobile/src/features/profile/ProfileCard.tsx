import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import type { MeResponse } from "@storelah/shared/api/contracts";

import { Card } from "@/ui/Card";
import { Text } from "@/ui/Text";
import { SPACE, cardLook, useInk } from "@/ui/tokens";

const AVATAR = 64;

/** Who is signed in. The account itself lives with Google; this only shows it. */
export function ProfileCard({ user }: { user: Pick<MeResponse["user"], "name" | "email" | "image"> }) {
  const inset = cardLook(useInk()).inset;
  return (
    <Card
      style={styles.card}
      testID="profile-card"
      accessible
      accessibilityLabel={`Signed in as ${user.name}, ${user.email}`}
    >
      {user.image ? (
        <Image source={{ uri: user.image }} style={styles.avatar} contentFit="cover" accessible={false} />
      ) : (
        <View style={[styles.avatar, { backgroundColor: inset }]} testID="profile-initial">
          <Text variant="heading" tone="ink2">
            {/* The email's first letter when the name is blank (as Home's profile button). */}
            {(user.name.trim() || user.email).slice(0, 1).toUpperCase()}
          </Text>
        </View>
      )}
      <View style={styles.text}>
        <Text variant="heading" numberOfLines={1}>
          {user.name}
        </Text>
        <Text variant="caption" numberOfLines={1}>
          {user.email}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, gap: 2 },
});
