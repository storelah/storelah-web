import { useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TourSpot } from "@/features/onboarding/spots";
import { ProfileCard } from "@/features/profile/ProfileCard";
import { PageHead } from "@/features/shell/headers";
import { UsageQuotas } from "@/features/profile/UsageQuotas";
import { useMe } from "@/lib/api/queries/me";
import { LINKS } from "@/lib/links";
import { openPrivacyPolicy } from "@/lib/auth/privacy";
import { signOut } from "@/lib/auth/sign-out";
import { APPEARANCE_CHOICES, setAppearance, useAppearance, type AppearanceChoice } from "@/ui/appearance";
import { ListRow, ListSection } from "@/ui/ListRow";
import { PickMenu, type WindowRect } from "@/ui/Menu";
import { PortalScope } from "@/ui/Portal";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";
import { RADII, SPACE } from "@/ui/tokens";

const DELETE_ACCOUNT = "/settings/delete-account" as Href;
const LICENCES = "/settings/licences" as Href;

/**
 * Appearance: System, Light or Dark (ui/appearance.ts). The row shows the choice; a tap opens the app's pull-down of
 * choices (PickMenu, as a form's select) at the row's right edge, a tick on the chosen one.
 */
function AppearanceRow() {
  const choice = useAppearance();
  const row = useRef<View>(null);
  const [anchor, setAnchor] = useState<WindowRect | null>(null);
  const [open, setOpen] = useState(false);
  const shown = APPEARANCE_CHOICES.find(({ value }) => value === choice)?.label ?? "System";
  return (
    <View ref={row} collapsable={false}>
      <ListRow
        icon="palette"
        title="Appearance"
        value={shown}
        onPress={() => {
          setOpen(true);
          row.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
        }}
        testID="settings-appearance"
      />
      {open ? (
        <PickMenu
          anchor={anchor}
          label="Appearance"
          options={APPEARANCE_CHOICES}
          chosen={[choice]}
          onPick={(value) => setAppearance(value as AppearanceChoice)}
          onClose={() => {
            setOpen(false);
            setAnchor(null);
          }}
          testID="settings-appearance-menu"
        />
      ) : null}
    </View>
  );
}

/**
 * Settings (web src/app/(app)/profile/page.tsx): who is signed in, this week's quota, Connected AIs and the template
 * gallery, Appearance, then the privacy policy, the licences and signing out. The gallery is native (app/templates/*),
 * since a browser sheet would not carry the app's session. There is no Admin row: the website and the app are kept
 * apart (founder, round 75), and Admin stays on the web.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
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
    <PortalScope>
      {/* The page starts at the status bar's foot, as Notifications' does (round 93): it scrolls under the bar's solid
          strip (the stack's page colour, `poc.html` .sb-solid), never behind the clock. */}
      <Screen
        contentInsetAdjustmentBehavior="never"
        style={{ marginTop: insets.top }}
        contentContainerStyle={[styles.content, { paddingBottom: SPACE.md + insets.bottom }]}
        scrollIndicatorInsets={{ bottom: insets.bottom }}
        testID="settings-screen"
      >
        <PageHead title="Settings" testID="settings-head" />
        {me ? <ProfileCard user={me.user} /> : <Skeleton height={96} radius={RADII.lg} />}
        <UsageQuotas usage={me?.usage ?? []} />
        <ListSection>
          {/* The first open's guide points at it: "Tap Connected AIs" (features/onboarding/spots.tsx). */}
          <TourSpot key="connected-ais" name="cais">
            <ListRow
              icon="ai"
              title="Connected AIs"
              subtitle="Ask Claude or ChatGPT about what you keep here"
              onPress={() => router.push(LINKS.connectedAis)}
              testID="settings-connected-ais"
            />
          </TourSpot>
          <ListRow
            icon="apps"
            title="Templates"
            subtitle="Whole apps to start from"
            onPress={() => router.push(LINKS.templates)}
            testID="settings-templates"
          />
        </ListSection>
        <ListSection>
          <AppearanceRow />
        </ListSection>
        <ListSection>
          <ListRow icon="info" title="Privacy Policy" accessibilityRole="link" onPress={openPrivacyPolicy} />
          <ListRow icon="text" title="Licences" onPress={() => router.push(LICENCES)} testID="settings-licences" />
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
    </PortalScope>
  );
}

const styles = StyleSheet.create({
  // Its head 8 + 4 under the status bar, as Templates' (round 93).
  content: { gap: SPACE.lg, paddingTop: SPACE.sm },
});
