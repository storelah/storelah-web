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
 * apart (founder, round 75), and Admin stays on the web. Drawn as the board's account Settings (v127 `SCREENS.acct`,
 * `.acp`): grey grouped cards with no edge or shadow, rows with no icon, sections' titles in 600 20/26.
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
        <ListSection grouped>
          {/* The first open's guide points at it: "Tap Connected AIs" (features/onboarding/spots.tsx). */}
          <TourSpot key="connected-ais" name="cais">
            <ListRow
              title="Connected AIs"
              subtitle="Ask Claude or ChatGPT about what you keep here"
              onPress={() => router.push(LINKS.connectedAis)}
              testID="settings-connected-ais"
            />
          </TourSpot>
          <ListRow
            title="Templates"
            subtitle="Whole apps to start from"
            onPress={() => router.push(LINKS.templates)}
            testID="settings-templates"
          />
        </ListSection>
        <ListSection grouped>
          <AppearanceRow />
        </ListSection>
        <ListSection grouped>
          <ListRow title="Privacy Policy" accessibilityRole="link" onPress={openPrivacyPolicy} />
          <ListRow title="Licences" onPress={() => router.push(LICENCES)} testID="settings-licences" />
          <ListRow
            title="Sign Out"
            value={signingOut ? "Signing Out…" : undefined}
            accessory="none"
            busy={signingOut}
            onPress={onSignOut}
            testID="settings-sign-out"
          />
        </ListSection>
        {me && !me.readOnly ? (
          // Board v127: "Delete Account" alone in its grey card, plain red words, no chevron (acRow with no `.x`).
          <ListSection grouped>
            <ListRow
              title="Delete Account"
              destructive
              accessory="none"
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
  // Its head 4 under the status bar, PageHead's own 4 (board v127: `.tpl` starts at the bar's foot and `.topbar.tpl-hd`
  // adds 4 down), so no top padding (Screen's content has 16 on every side); its cards 16 apart (`.acp` gap 16).
  content: { gap: SPACE.md, paddingTop: 0 },
});
