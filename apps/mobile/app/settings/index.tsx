import { useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { StyleSheet } from "react-native";

import { Places } from "@/features/profile/Places";
import { ProfileCard } from "@/features/profile/ProfileCard";
import { UsageQuotas } from "@/features/profile/UsageQuotas";
import { YourTemplates } from "@/features/profile/YourTemplates";
import { useMe } from "@/lib/api/queries/me";
import { useTemplates } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { openPrivacyPolicy } from "@/lib/auth/privacy";
import { signOut } from "@/lib/auth/sign-out";
import { ListRow, ListSection } from "@/ui/ListRow";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";
import { RADII, SPACE } from "@/ui/tokens";

const DELETE_ACCOUNT = "/settings/delete-account" as Href;

/**
 * Settings (web src/app/(app)/profile/page.tsx): who is signed in, this week's quotas, Connected AIs, other places,
 * templates.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const { data: templates } = useTemplates();
  const [signingOut, setSigningOut] = useState(false);

  async function onSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(queryClient);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <Screen contentContainerStyle={styles.content} testID="settings-screen">
      {me ? <ProfileCard user={me.user} /> : <Skeleton height={96} radius={RADII.lg} />}
      <UsageQuotas usage={me?.usage ?? []} />
      <ListSection>
        <ListRow
          icon="ai"
          title="Connected AIs"
          subtitle="Let Claude, ChatGPT and others use your data"
          onPress={() => router.push(LINKS.connectedAis)}
          testID="settings-connected-ais"
        />
      </ListSection>
      <Places admin={me?.user.role === "admin" && !me.readOnly} />
      <YourTemplates templates={templates?.mine ?? []} />
      <ListSection>
        <ListRow icon="info" title="Privacy Policy" accessibilityRole="link" onPress={openPrivacyPolicy} />
        <ListRow
          icon="signOut"
          title="Sign Out"
          value={signingOut ? "Signing Out…" : undefined}
          accessory="none"
          busy={signingOut}
          onPress={onSignOut}
          testID="settings-sign-out"
        />
      </ListSection>
      {me && !me.readOnly ? (
        <ListSection>
          <ListRow
            icon="delete"
            title="Delete Account"
            destructive
            onPress={() => router.push(DELETE_ACCOUNT)}
            testID="settings-delete-account"
          />
        </ListSection>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: SPACE.lg },
});
