import { Redirect, Stack } from "expo-router";

import { BackToTabs, HEADER_MATERIAL } from "@/features/shell/headers";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useStackMotion } from "@/ui/motion";
import { sheet, sheetDetentHaptics } from "@/ui/sheet";
import { COLORS } from "@/ui/tokens";

// Build is pushed over the tabs from the "+" on Apps, so the tab bar and the capture dock are not on screen while a
// template is picked or the builder is talked to. A template's preview and the model list open over it as sheets, the
// same sheets as the rest of the app's (ui/sheet.ts).
// A screen past the first, opened cold (a deep link) or pushed from outside the stack with `withAnchor`, keeps the
// first screen below it, so its back button leads somewhere.
export const unstable_settings = { anchor: "index" };

export default function BuildLayout() {
  const { state } = useSession();
  const motion = useStackMotion();
  // Outside (tabs), so it repeats the tabs' gate: wait while /api/me loads (a cold deep link such as
  // storelah://build?c=), and send a lost session back through app/index.tsx.
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <Stack
      screenOptions={{
        ...HEADER_MATERIAL,
        ...motion,
        contentStyle: { backgroundColor: COLORS.bg },
        headerBackButtonDisplayMode: "minimal",
      }}
      screenListeners={sheetDetentHaptics}
    >
      <Stack.Screen
        name="index"
        options={{ title: "Build", headerLargeTitleEnabled: true, headerLeft: () => <BackToTabs /> }}
      />
      <Stack.Screen name="preview/[slug]" options={{ ...sheet([1]), headerShown: false }} />
      <Stack.Screen name="model" options={{ ...sheet([0.6, 1]), headerShown: false }} />
    </Stack>
  );
}
