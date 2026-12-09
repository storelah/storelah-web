import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import type { MeResponse } from "@storelah/shared/api/contracts";

import { Card } from "@/ui/Card";
import { GROUPED_TYPE } from "@/ui/ListRow";
import { Text } from "@/ui/Text";
import { FONTS, useInk } from "@/ui/tokens";

const AVATAR = 64;

/**
 * Who is signed in. The account itself lives with Google; this only shows it. Board v127 `.ac-prof`: a grey grouped
 * card, the 64 avatar on `--surface-2` (its letter 600 22/28 in ink-2), 12 on the name (400 16/22) over the email
 * (13/18 in ink-3), 2 apart.
 */
export function ProfileCard({ user }: { user: Pick<MeResponse["user"], "name" | "email" | "image"> }) {
  const inset = useInk().surface2;
  return (
    <Card
      grouped
      style={styles.card}
      testID="profile-card"
      accessible
      accessibilityLabel={`Signed in as ${user.name}, ${user.email}`}
    >
      {user.image ? (
        <Image source={{ uri: user.image }} style={styles.avatar} contentFit="cover" accessible={false} />
      ) : (
        <View style={[styles.avatar, { backgroundColor: inset }]} testID="profile-initial">
          <Text variant="heading" tone="ink2" style={styles.initial}>
            {/* The email's first letter when the name is blank (as Home's profile button). */}
            {(user.name.trim() || user.email).slice(0, 1).toUpperCase()}
          </Text>
        </View>
      )}
      <View style={styles.text}>
        <Text variant="body" numberOfLines={1}>
          {user.name}
        </Text>
        <Text variant="caption" style={GROUPED_TYPE.small} numberOfLines={1}>
          {user.email}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  initial: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28 },
  text: { flex: 1, gap: 2 },
});
